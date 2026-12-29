/** Styles that fail, styles that warm, and what is left of them. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three/webgpu";
import type { StyleId } from "../../src/contract";
import { profileFor } from "../../src/render/core/quality";
import { StyleManager } from "../../src/render/core/style-manager";
import type { QualityProfile, RenderContext, SceneLayer, StyleRenderer } from "../../src/render/types";

beforeEach(() => { vi.useFakeTimers(); vi.spyOn(console, "error").mockImplementation(() => undefined); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

function setup(mobile = false, webglProgress?: number[]) {
  const sizes: Record<string, number[]> = {}, disposed: string[] = [], tiers: Record<string, string> = {}, views = { alive: 0 }, attached = new Set<string>(), told: string[] = [];
  const wrong = { files: 0, create: 0, warm: 0 }, gate: { open?: Promise<void> } = {}, live = { quality: profileFor("high", false) as QualityProfile };
  const ctx = {
    caps: { mobile, backend: webglProgress ? "webgl2" : "webgpu" }, nodes: { resolution: { value: new THREE.Vector2() } }, renderer: {}, breathe: async () => undefined, get quality() { return live.quality; },
    terrain: { createView: () => { views.alive++; let gone = false; return { dispose: () => { if (!gone) { gone = true; views.alive--; } } }; } },
  } as unknown as RenderContext;
  const style = (id: StyleId) => (): StyleRenderer => {
    let made = false, view: { dispose(): void } | null = null;
    return {
      id, output: { depth: false, samples: 1, hdr: false }, scene: new THREE.Scene(),
      async create(c: RenderContext) { tiers[id] = c.quality.tier; view = c.terrain.createView({} as never); if (id === "toon") { await gate.open; if (wrong.create-- > 0) throw new Error("no pipeline"); } made = true; },
      async warm(report: (p: number) => void) {
        if (id === "toon" && wrong.warm-- > 0) throw new Error("no pipeline");
        report(1);
      },
      resize: (w: number) => { (sizes[id] ??= []).push(w); }, setQuality: (q: QualityProfile) => { if (!made) throw new Error("not there yet"); tiers[id] = q.tier; },
      render: () => undefined, objectMaterial: () => new THREE.MeshBasicNodeMaterial(), dispose: () => { disposed.push(id); if (!made) throw new Error("nothing there"); view?.dispose(); },
    } as unknown as StyleRenderer;
  };
  let asked = 0;
  const manager = new StyleManager(ctx, { set() {}, present() {} } as never, {
    loaders: { ...(webglProgress && { real: async () => style("real") }), pixel: async () => style("pixel"), voxel: async () => style("voxel"), toon: async () => { asked++; if (wrong.files-- > 0) throw new TypeError("Failed to fetch"); return style("toon"); } },
    onStatus: (s) => {
      told.push(`${s.id} ${s.state}`);
      if (s.id === "real") webglProgress?.push(s.progress);
    },
  });
  manager.addLayer({ attach: (s: StyleRenderer) => { attached.add(s.id); }, update() {}, detach: (id: StyleId) => { attached.delete(id); } } as unknown as SceneLayer);
  manager.resize(1920, 1080, 1);
  return { manager, sizes, disposed, tiers, views, attached, told, wrong, gate, live, asked: () => asked };
}
const frame = { camera: { x: 0, y: 60, z: 0, yaw: 0, pitch: 0, fov: 70 }, actors: [], drops: [], target: null, dt: 1 / 60 } as never;
const settle = (ms = 10000) => vi.advanceTimersByTimeAsync(ms);

describe("loading Real on WebGL 2", () => {
  it("keeps room for deferred compilation only on a switch and reaches 100% once", async () => {
    const cold: number[] = [], a = setup(true, cold);
    await a.manager.start("real");
    expect(cold.at(-2)).toBeCloseTo(0.95);
    expect(cold.at(-1)).toBe(1);
    const steps: number[] = [], b = setup(true, steps);
    await b.manager.start("pixel");
    await b.manager.prepare("real");
    expect(steps.at(-3)).toBeGreaterThan(0.50);
    expect(steps.at(-3)).toBeLessThan(0.65);
    expect(steps.at(-2)).toBeCloseTo(0.99);
    expect(steps.at(-1)).toBe(1);
    expect(steps.filter(p => p === 1)).toHaveLength(1);
    expect(steps).toEqual([...steps].sort((x, y) => x - y));
  });
});

describe("a style that fails", () => {
  it("is asked for again when its files do not arrive", async () => {
    const { manager, wrong, asked } = setup();
    await manager.start("pixel");
    wrong.files = 3;
    manager.request("toon");
    await settle();
    expect([asked(), manager.active, manager.status("toon").state]).toEqual([4, "toon", "ready"]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it.each(["files", "create", "warm"] as const)("can be picked again after its %s went wrong, and leaves nothing behind", async (what) => {
    const { manager, wrong, views, attached } = setup();
    await manager.start("pixel");
    const before = views.alive;
    wrong[what] = what === "files" ? 4 : 1;
    expect(manager.request("toon")).toBe(false);
    await settle();
    expect([manager.active, manager.pending, manager.status("toon").state]).toEqual(["pixel", null, "failed"]);
    expect(manager.errorOf("toon")).toMatch(/fetch|pipeline/);
    expect([views.alive, [...attached]]).toEqual([before, ["pixel"]]);
    expect(manager.get("toon")).toBeUndefined();

    manager.request("toon");
    expect(manager.status("toon").state).toBe("warming");
    await settle();
    expect([manager.active, manager.status("toon").state, manager.errorOf("toon")]).toEqual(["toon", "ready", undefined]);
    expect(views.alive).toBe(before + 1);
  });

  it("does not hold up the styles after it", async () => {
    const { manager, wrong } = setup();
    await manager.start("pixel");
    wrong.create = 1;
    const wait = manager.warmRest(); await settle(); await wait;
    expect([manager.status("toon").state, manager.status("voxel").state]).toEqual(["failed", "ready"]);
  });
});

describe("a style that warms behind another one", () => {
  it("selecting the active style cancels a late switch, including after on-demand preparation", async () => {
    const { manager, gate, asked } = setup();
    await manager.start("pixel");
    await manager.warmRest(false);
    expect(asked()).toBe(0);
    expect(manager.status("voxel").state).toBe("unloaded");
    let done!: () => void;
    gate.open = new Promise<void>((resolve) => { done = resolve; });
    manager.request("toon");
    expect(manager.pending).toBe("toon");
    manager.request("pixel");
    await settle(10);
    expect(manager.warming).toBe(true);
    done(); await settle();
    expect(manager.warming).toBe(false);
    expect(manager.pending).toBeNull();
    expect(manager.active).toBe("pixel");
    expect(manager.status("toon").state).toBe("ready");
  });
  it("hears of a tier that changed while it was being made", async () => {
    const { manager, live, gate, tiers } = setup();
    await manager.start("pixel");
    let go = () => undefined as void;
    gate.open = new Promise<void>((done) => { go = done; });
    manager.request("toon"); await settle(10);
    live.quality = profileFor("low", false); manager.qualityChanged();
    expect(tiers).toEqual({ pixel: "low", toon: "high" });
    go(); await settle();
    expect(tiers).toEqual({ pixel: "low", toon: "low" });
  });

  it("retires temporary phone looks only after the wipe, and can rebuild them", async () => {
    const { manager, attached, views, disposed, told } = setup(true);
    await manager.start("pixel");
    await manager.prepare("voxel");
    manager.request("voxel");
    for (let i = 0; i < 25; i++) manager.render(frame);
    manager.request("pixel");
    manager.retireOnPhone(["pixel", "voxel"]);
    manager.render(frame);
    expect(disposed).toEqual([]);
    for (let i = 0; i < 25; i++) manager.render(frame);
    expect([manager.active, disposed, [...attached], views.alive]).toEqual(["pixel", ["voxel"], ["pixel"], 1]);
    expect(told.at(-1)).toBe("voxel unloaded");
    manager.request("voxel"); await settle();
    expect([manager.active, views.alive]).toEqual(["voxel", 2]);
  });

  it("respects a fresh request for a temporary phone look before retirement", async () => {
    const { manager, disposed } = setup(true);
    await manager.start("pixel");
    await manager.prepare("voxel");
    manager.retireOnPhone(["voxel"]);
    manager.request("voxel"); manager.request("pixel");
    for (let i = 0; i < 25; i++) manager.render(frame);
    expect(disposed).toEqual([]);
  });

  it("works small, gives its pictures back, and is full size on screen", async () => {
    const { manager, sizes } = setup();
    await manager.start("pixel");
    expect(sizes.pixel).toEqual([1920]);                   // the first one is alone and starts at full size
    manager.render(frame);
    const wait = manager.warmRest(); await settle(); await wait;
    for (const id of ["voxel", "toon"]) expect(sizes[id]).toEqual([240, 1]);
    manager.resize(1280, 720, 1);
    expect(sizes.voxel).toEqual([240, 1]);                 // still asleep
    expect(manager.request("voxel")).toBe(true);
    expect(sizes.voxel).toEqual([240, 1, 1280]);
  });
});

describe("a style manager whose device is gone", () => {
  it("starts nothing, says nothing and clears away what comes late", async () => {
    const { manager, gate, told, views, disposed } = setup();
    await manager.start("pixel"); await manager.prepare("voxel");
    let go = () => undefined as void;
    gate.open = new Promise<void>((done) => { go = done; });
    manager.request("toon"); await settle(10);
    manager.dispose();
    const said = told.length;
    go(); await settle();
    expect(told.length).toBe(said);
    expect(console.error).not.toHaveBeenCalled();
    expect([views.alive, [...disposed].sort()]).toEqual([0, ["pixel", "toon", "voxel"]]);
    expect(manager.request("voxel")).toBe(false);          // warm a moment ago, gone now
    await expect(manager.prepare("voxel")).rejects.toThrow();
    manager.resize(100, 100, 1); manager.qualityChanged();
  });
});
