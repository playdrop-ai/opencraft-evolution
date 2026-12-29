/**
 * The first draw of a shader that no cache knows takes a graphics card 50 to 250 ms. A style that warms behind another
 * one is therefore drawn in pieces, each through before the next, and it counts as ready only after the last of them.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it, vi } from "vitest";
import type { StyleId } from "../../src/contract";
import { profileFor } from "../../src/render/core/quality";
import { StyleManager } from "../../src/render/core/style-manager";
import { inPieces, throughWith } from "../../src/render/core/warmup";
import { workDone } from "../../src/render/core/work-clock";
import { SurfaceAtlas } from "../../src/render/styles/real/atlas";
import type { RenderContext, StyleRenderer } from "../../src/render/types";

const named = (name: string, visible = true): THREE.Material => { const m = new THREE.MeshBasicNodeMaterial(); m.name = name; m.visible = visible; return m; };
/** A graphics card that notes what it is given and needs a moment for it. */
function card(live = true, ms = 0) {
  const log: string[] = [], pace = { live, breathe: async () => { log.push("frame"); }, finished: async () => { await new Promise((r) => setTimeout(r, ms)); log.push("through"); } };
  return { log, pace };
}

describe("a warm-up behind a picture", () => {
  it("draws one material at a time and waits for each", async () => {
    const { log, pace } = card(), all = [named("stone"), named("leaf"), named("spare", false)];
    await inPieces(pace, all, () => log.push(all.filter((m) => m.visible).map((m) => m.name).join() || "passes"));
    // What was hidden before stays hidden, and nothing stays hidden after.
    expect(log).toEqual(["frame", "passes", "through", "frame", "stone", "through", "frame", "leaf", "through", "frame", "passes", "through"]);
    expect(all.map((m) => m.visible)).toEqual([true, true, false]);
  });
  it.each([["webgpu", false, [0, 1, 2, 4, 1, 2]], ["webgpu", true, [0, 1, 2, 2, 1, 2, 2]], ["webgl2", false, [0, ...Array(10).fill(1)]]] as const)(
    "paces %s warm-up on mobile=%s and returns to single draws after a slow frame",
    async (backend, mobile, expected) => {
      const materials = Array.from({ length: 10 }, (_, i) => named(String(i)));
      let now = 0, fences = 0;
      const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
      const sizes: number[] = [], order: string[] = [], completed: number[] = [];
      const pace = { live: true, caps: { backend, mobile }, breathe: async () => {}, finished: async () => { fences++; } };
      try {
        await inPieces(pace, materials, () => {
          const names = materials.filter(m => m.visible).map(m => m.name);
          sizes.push(names.length);
          order.push(...names);
          now += sizes.length === 4 ? 16 : 1;
        }, (p) => { expect(fences).toBe(sizes.length); completed.push(p); });
      } finally { clock.mockRestore(); }
      expect(sizes).toEqual(expected);
      expect(completed).toEqual(sizes.map((_, i) =>
        (1 + sizes.slice(0, i + 1).reduce((a, b) => a + b, 0)) / (materials.length + 1)));
      expect(order).toEqual(materials.map(m => m.name));
      expect(fences).toBe(sizes.length);
      expect(materials.every(m => m.visible)).toBe(true);
    });
  it("gives the materials back when a draw fails", async () => {
    const all = [named("stone")];
    await expect(inPieces(card().pace, all, () => { throw new Error("gone"); })).rejects.toThrow("gone");
    expect(all[0].visible).toBe(true);
  });
  it("calls a style ready only when the graphics card is through with it", async () => {
    let open: () => void = () => undefined; const gate = new Promise<void>((done) => { open = done; }), drawn: string[] = [];
    const ctx = { live: true, finished: () => gate, caps: { mobile: false }, nodes: { resolution: { value: new THREE.Vector2() } }, renderer: {}, breathe: async () => undefined, quality: profileFor("high", false) } as unknown as RenderContext;
    const style = (id: StyleId) => (): StyleRenderer => ({ id, output: { depth: false, samples: 1, hdr: false }, scene: new THREE.Scene(), create: async () => undefined, warm: async () => undefined, resize: () => undefined, dispose: () => undefined, objectMaterial: () => named("x"), render: () => { drawn.push(id); } }) as unknown as StyleRenderer;
    const manager = new StyleManager(ctx, { set() {}, present() {} } as never, { loaders: { pixel: async () => style("pixel"), toon: async () => style("toon") } });
    manager.resize(64, 64, 1); await manager.start("pixel");
    manager.render({ camera: { x: 0, y: 60, z: 0, yaw: 0, pitch: 0, fov: 70 }, actors: [], drops: [], target: null, dt: 1 / 60 } as never);
    const ready = manager.prepare("toon"); await new Promise((r) => setTimeout(r, 20));
    expect(drawn).toContain("toon"); expect(manager.status("toon").state).toBe("warming");
    open(); await ready; expect(manager.status("toon").state).toBe("ready");
  });
  it("goes on when the graphics context is lost, with or without a fence to look at", async () => {
    const gl = (fence: unknown) => ({ SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, SIGNALED: 3, fenceSync: () => fence, flush: () => undefined, isContextLost: () => true, getSyncParameter: () => null, deleteSync: () => undefined });
    for (const fence of [null, {}]) {
      const renderer = { backend: { gl: gl(fence) } } as unknown as THREE.WebGPURenderer;
      const over = await Promise.race([throughWith({ live: true, breathe: async () => undefined, finished: () => workDone(renderer) }).then(() => "on"), new Promise((r) => setTimeout(() => r("stuck"), 500))]);
      expect(over).toBe("on");
    }
  });
});

describe("the textures of Real", () => {
  async function bake(live: boolean, ms: number) {
    const { log, pace } = card(live, ms), built = new Set<unknown>(), early: string[] = [], order: string[] = [];
    const renderer = { autoClear: true, getRenderTarget: () => null, setRenderTarget: () => undefined, render: (q: THREE.QuadMesh) => { log.push("draw"); order.push(`draw ${(q.material as THREE.Material).name}`); if (!built.has(q)) early.push((q.material as THREE.Material).name); } };
    const ctx = { ...pace, renderer, compile: async (list: unknown[]) => { for (const q of list) order.push(`build ${((q as THREE.QuadMesh).material as THREE.Material).name}`); await Promise.resolve(); for (const q of list) built.add(q); } } as unknown as RenderContext;
    await new SurfaceAtlas(8, 1).bake(ctx, () => undefined);
    return { early, order, row: Math.max(...log.join(" ").split("frame").map((part) => part.split("draw").length - 1)), detail: log.join(" ").split("frame").slice(1, 20).map((part) => part.split("draw").length - 1) };
  }
  // Seen in pictures: built ahead, the shader of the relief drew nothing, and every stone in Real came out flat.
  it("are built ahead, all but the relief, which has to be built by its first draw", async () => {
    const { early, order } = await bake(true, 0);
    expect(new Set(early)).toEqual(new Set(["bake-relief"]));
    expect(order.filter((x) => x.startsWith("build")).length).toBeGreaterThan(20);
    expect(order).not.toContain("build bake-relief");
  });
  it("have a frame each while their shaders are new to the card, and share one afterwards", async () => {
    expect(Math.max(...(await bake(true, 15)).detail)).toBe(1);
    expect(Math.max(...(await bake(false, 15)).detail)).toBeGreaterThan(3);
  }, 60000);
});
