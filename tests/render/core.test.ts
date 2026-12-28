import { describe, expect, it } from "vitest";
import * as THREE from "three/webgpu";
import { BLOCK, BLOCKS } from "../../src/content/blocks";
import type { MeshBucket, RegionMesh, StyleId } from "../../src/contract";
import { DynamicResolution, FramePacer, outputSize, profileFor } from "../../src/render/core/quality";
import { StyleManager } from "../../src/render/core/style-manager";
import { REGION_SIZE, TerrainStore, viewCounts } from "../../src/render/core/terrain";
import { SyntheticWorld } from "../../src/render/core/dev/synthetic";
import type { RenderContext, StyleRenderer } from "../../src/render/types";

const empty = (): MeshBucket => ({ data: new Uint32Array(0), index: new Uint32Array(0), quads: 0 });
/** Flat upward quads of one block, each 4 blocks wide, at the given corners. */
function quads(list: { x: number; y: number; z: number; block: number }[]): MeshBucket {
  const data: number[] = [], index: number[] = [];
  list.forEach(({ x, y, z, block }, i) => {
    for (const [a, b] of [[0, 0], [0, 4], [4, 4], [4, 0]]) data.push((((x + a) * 16) | (((z + b) * 16) << 10) | ((y * 16) << 20)) >>> 0, block | (2 << 16), 0xf000, 0);
    index.push(...[0, 1, 2, 0, 2, 3].map((k) => k + i * 4));
  });
  return { data: new Uint32Array(data), index: new Uint32Array(index), quads: list.length };
}
const region = (rx: number, rz: number, version = 1, over: Partial<RegionMesh> = {}): RegionMesh =>
  ({ rx, rz, version, minY: 0, maxY: 64, opaque: quads([{ x: 0, y: 40, z: 0, block: BLOCK.dirt }]), cutout: empty(), glass: empty(), liquid: empty(), ...over });

function eye(x: number, y: number, z: number, yaw = 0): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 230);
  c.position.set(x, y, z); c.rotation.set(0, yaw, 0, "YXZ"); c.updateMatrixWorld(); c.updateProjectionMatrix();
  return c;
}
const material = new THREE.MeshBasicNodeMaterial();
const shown = (scene: THREE.Scene): THREE.Mesh[] => { const out: THREE.Mesh[] = []; scene.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.visible) out.push(o as THREE.Mesh); }); return out; };

describe("output size", () => {
  const desktop = profileFor("high", false), phone = profileFor("medium", true);
  it("never goes above 1920 x 1080 on desktop or 1280 x 720 on phones", () => {
    for (const [w, h, dpr] of [[2560, 1440, 2], [1920, 1080, 1], [3440, 1440, 1], [900, 1600, 2]]) {
      const a = outputSize(w, h, dpr, desktop), b = outputSize(w, h, dpr, phone);
      expect(Math.max(a.width, a.height)).toBeLessThanOrEqual(1920); expect(Math.min(a.width, a.height)).toBeLessThanOrEqual(1080);
      expect(Math.max(b.width, b.height)).toBeLessThanOrEqual(1280); expect(Math.min(b.width, b.height)).toBeLessThanOrEqual(720);
      expect(a.width / a.height).toBeCloseTo(w / h, 1);
    }
  });
  it("does not enlarge a small window", () => expect(outputSize(800, 450, 1, desktop)).toEqual({ width: 800, height: 450 }));
});

describe("frame pacing", () => {
  it("lets 60 of 120 display frames through at a 60 cap, and 30 at a 30 cap", () => {
    for (const cap of [60, 30]) {
      const pacer = new FramePacer(cap);
      let n = 0;
      for (let i = 0; i < 120; i++) if (pacer.due(1000 + (i * 1000) / 120)) n++;
      expect(Math.abs(n - cap)).toBeLessThanOrEqual(1);
    }
  });
});

describe("dynamic resolution", () => {
  it("steps down while frames are late, stops at the floor and then reports that it is starved", () => {
    const r = new DynamicResolution(0.7, 16.7);
    for (let i = 0; i < 45 * 3; i++) r.sample(24);
    expect(r.scale).toBeCloseTo(0.7);
    expect(r.starved).toBe(0);
    for (let i = 0; i < 45 * 4; i++) r.sample(24);
    expect(r.scale).toBeCloseTo(0.7);
    expect(r.starved).toBe(4);
  });
  it("climbs back after a calm spell and ignores one long hitch", () => {
    const r = new DynamicResolution(0.7, 16.7);
    for (let i = 0; i < 45; i++) r.sample(24);
    expect(r.scale).toBeCloseTo(0.9);
    expect(r.sample(900)).toBe(false);
    for (let i = 0; i < 60 * 12; i++) r.sample(16.7);
    expect(r.scale).toBe(1);
  });
});

describe("terrain store", () => {
  it("culls by view and distance, and shares one geometry between views", () => {
    const store = new TerrainStore(), a = new THREE.Scene(), b = new THREE.Scene();
    store.viewDistance = 96;
    const one = store.createView({ scene: a, materials: { opaque: material } }), two = store.createView({ scene: b, materials: { opaque: material } });
    store.setRegion(region(0, -1)); store.setRegion(region(0, 1)); store.setRegion(region(0, -6));
    const camera = eye(2, 45, 4);                       // looks along -Z
    one.cull(camera); two.cull(camera);
    expect(shown(a).map((m) => m.position.z)).toEqual([-REGION_SIZE]);
    expect(shown(a)[0].geometry).toBe(shown(b)[0].geometry);
    expect(viewCounts(one)).toMatchObject({ draws: 1, triangles: 2 });
    one.cull(eye(2, 45, 4, Math.PI));
    expect(shown(a).map((m) => m.position.z)).toEqual([REGION_SIZE]);
  });
  it("has a mesh of every material in the scene before any land arrives, so that the first lake builds no pipeline", () => {
    const store = new TerrainStore(), scene = new THREE.Scene(), water = new THREE.Material();
    store.createView({ scene, materials: { opaque: material, liquid: water } });
    const found = new Set<unknown>(); scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) found.add((o as THREE.Mesh).material); });
    expect([...found]).toEqual([material, water]); expect(shown(scene)).toHaveLength(0);
  });
  it("keeps a newer region when an older one arrives late, and forgets removed ones", () => {
    const store = new TerrainStore(), scene = new THREE.Scene(), view = store.createView({ scene, materials: { opaque: material } });
    store.setRegion(region(0, -1, 5)); store.setRegion(region(0, -1, 4, { opaque: quads([{ x: 0, y: 40, z: 0, block: 1 }, { x: 8, y: 40, z: 0, block: 1 }]) }));
    view.cull(eye(2, 45, 4));
    expect(viewCounts(view).triangles).toBe(2);
    store.removeRegion(0, -1);
    view.cull(eye(2, 45, 4));
    expect(shown(scene)).toHaveLength(0);
    expect(store.regionCount).toBe(0);
  });
  it("drops small plants far away but keeps leaves, and tests each bucket by its own box", () => {
    const store = new TerrainStore(), scene = new THREE.Scene();
    store.viewDistance = 160;
    const view = store.createView({ scene, materials: { opaque: material, cutout: material } });
    const leaf = BLOCKS.find((b) => b.family === "leaf")!.id;
    const mixed = quads([{ x: 0, y: 41, z: 0, block: BLOCK.sugar_cane }, { x: 4, y: 44, z: 0, block: leaf }]);
    store.setRegion(region(0, -4, 1, { cutout: mixed }));
    view.cull(eye(2, 45, 40));
    expect(shown(scene).map((m) => m.geometry.drawRange.count)).toEqual([6, 6]);
    view.cull(eye(2, 45, -40));
    expect(shown(scene).map((m) => m.geometry.drawRange.count)).toEqual([6, 12]);
  });
  it("marks only casters when a view serves a shadow map", () => {
    const store = new TerrainStore(), scene = new THREE.Scene(), view = store.createView({ scene, materials: { opaque: material }, castShadow: { opaque: true } });
    store.setRegion(region(0, 0)); store.setRegion(region(6, 0));
    view.cull(eye(2, 45, 4), { center: { x: 2, y: 40, z: 2 }, radius: 30, direction: { x: 0.3, y: 0.9, z: 0.1 }, castersOnly: true });
    expect(shown(scene).map((m) => [m.position.x, m.layers.mask])).toEqual([[0, 2]]);
  });
  it("keeps a caster for the whole evening: its shadow may not go out while the sun sinks", () => {
    const store = new TerrainStore(), scene = new THREE.Scene(), view = store.createView({ scene, materials: { opaque: material }, castShadow: { opaque: true } });
    store.setRegion(region(0, 0));
    for (let away = 60.5; away < 90; away++) {
      const casts = Array.from({ length: 30 }, (_, i) => {
        const y = 0.35 - i * 0.01;
        view.cull(eye(2, 45, 4), { center: { x: -away, y: 41, z: 2 }, radius: 30, direction: { x: Math.sqrt(1 - y * y), y, z: 0 }, castersOnly: true });
        return shown(scene).length;
      });
      expect(new Set(casts).size, `${away} blocks: ${casts.join(" ")}`).toBe(1);
    }
  });
});

describe("synthetic world", () => {
  it("makes packed regions whose corners stay inside the region", () => {
    const world = new SyntheticWorld(7);
    const [rx, rz] = [...world.all()][0], mesh = world.mesh(rx, rz);
    expect(mesh.opaque.quads).toBeGreaterThan(100);
    for (let i = 0; i < mesh.opaque.data.length; i += 4) {
      const w = mesh.opaque.data[i];
      expect((w & 1023) <= 512 && ((w >>> 10) & 1023) <= 512).toBe(true);
    }
  });
});

describe("style manager", () => {
  const styleOf = (id: StyleId, log: string[], fail = false): StyleRenderer => ({
    id, output: { depth: false, samples: 1, hdr: false }, scene: new THREE.Scene(),
    create: async () => { if (fail) throw new Error("broken"); }, warm: async () => undefined, resize: () => undefined,
    render: (_f: unknown, out: { clip: unknown }) => { log.push(`${id}${out.clip ? " part" : ""}`); },
    objectMaterial: () => material, dispose: () => undefined,
  }) as unknown as StyleRenderer;
  const setup = (mobile: boolean) => {
    const log: string[] = [], done: [StyleId, number][] = [];
    const compositor = { set: () => undefined, present: () => undefined };
    const ctx = { caps: { mobile }, quality: profileFor("high", mobile), nodes: { resolution: { value: new THREE.Vector2() } }, renderer: {}, breathe: async () => undefined };
    const manager = new StyleManager(ctx as unknown as RenderContext, compositor as never, {
      loaders: { pixel: async () => () => styleOf("pixel", log), voxel: async () => () => styleOf("voxel", log), toon: async () => () => styleOf("toon", log, true) },
      onSwitched: (id, ms) => done.push([id, ms]),
    });
    manager.resize(320, 180, 1);
    return { manager, log, done };
  };
  const still = { camera: { x: 0, y: 60, z: 0, yaw: 0, pitch: 0, fov: 70 }, actors: [], drops: [], target: null }, frame = { ...still, dt: 1 / 60 } as never;

  it("wipes with two live halves on desktop, inside 0.3 seconds of frame time", async () => {
    const { manager, log, done } = setup(false);
    await manager.start("pixel");
    manager.render(frame);
    await manager.prepare("voxel");
    log.length = 0;
    expect(manager.request("voxel")).toBe(true);
    let frames = 0;
    while (manager.switching && frames < 60) { manager.render(frame); frames++; }
    expect(frames / 60).toBeLessThan(0.3);
    expect(log.filter((l) => l === "pixel part").length).toBeGreaterThan(8);
    expect(done[0][0]).toBe("voxel");
  });
  it("keeps the old picture frozen on phones", async () => {
    const { manager, log } = setup(true);
    await manager.start("pixel");
    await manager.prepare("voxel");
    log.length = 0;
    manager.request("voxel");
    for (let i = 0; i < 12; i++) manager.render({ ...still, dt: 1 / 30 } as never);
    expect(manager.switching).toBe(false);
    expect(log.some((l) => l.startsWith("pixel"))).toBe(false);
  });
  it("waits for a cold style, and stays on the old one when the new one is broken", async () => {
    const { manager } = setup(false), quiet = console.error;
    console.error = () => undefined;
    await manager.start("pixel");
    expect(manager.request("voxel")).toBe(false);
    expect(manager.pending).toBe("voxel");
    await manager.prepare("voxel"); await Promise.resolve(); await Promise.resolve();
    expect(manager.active).toBe("voxel");
    manager.request("toon");
    await manager.prepare("toon").catch(() => undefined); await Promise.resolve();
    console.error = quiet;
    expect(manager.active).toBe("voxel");
    expect(manager.status("toon").state).toBe("failed");
  });
});
