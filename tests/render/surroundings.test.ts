import { describe, expect, it, vi } from "vitest";
import * as THREE from "three/webgpu";
import { BLOCK } from "../../src/content/blocks";
import { CHUNK, REGION, type FrameView, type MeshBucket, type RegionMesh, type StyleId, type WorldView, makeState } from "../../src/contract";
import { Backdrop } from "../../src/render/core/backdrop";
import { Surroundings, cameraOpen, eyeSky, landAround } from "../../src/render/core/surroundings";
import { TerrainStore, viewCounts } from "../../src/render/core/terrain";
import type { RenderContext, StyleRenderer } from "../../src/render/types";

const SIZE = REGION * CHUNK;
const at = (x: number, y: number, z: number) => ({ camera: { x, y, z, yaw: 0, pitch: 0, fov: 70 } }) as unknown as FrameView;
/** Ground up to y 50 everywhere. A world that streams has a `stream` method; the fixed charts of dev pages have none. */
const world = (streams: boolean) => ({ top: () => 50, isLoaded: () => true, ...(streams ? { stream() {} } : {}) }) as unknown as WorldView;

describe("land around the camera", () => {
  it("is the whole view when every region stands, and ends at the nearest missing one", () => {
    expect(landAround(10, 10, 144, () => true)).toBe(144);
    const gone = (rx: number, rz: number) => !(rx === 2 && rz === 0);
    expect(landAround(10, 10, 144, gone)).toBeCloseTo((2 * SIZE - 10) * 1.05);
  });
  it("never closes in on the player completely", () => expect(landAround(10, 10, 72, () => false)).toBe(28));
});

describe("surroundings", () => {
  it("knows a cave from a shady place under the sky", () => {
    const s = new Surroundings();
    s.update(at(0, 20, 0), world(true), 0, 144, () => true);
    expect(s.inside).toBe(true); expect(cameraOpen.value).toBe(0);
    s.reset(); s.update(at(0, 52, 0), world(true), 1, 144, () => true);
    expect(s.inside).toBe(false); expect(cameraOpen.value).toBe(1);
  });
  it("pulls the fog in while land is missing, but not in a world that is simply small", () => {
    const s = new Surroundings(), t = new Surroundings();
    s.update(at(0, 52, 0), world(true), 1, 144, (rx) => rx < 2);
    expect(s.reach).toBeCloseTo(2 * SIZE * 1.05);
    t.update(at(0, 52, 0), world(false), 1, 144, () => false);
    expect(t.reach).toBe(144);
  });
});

describe("buried faces", () => {
  it("are drawn to the full distance from inside a cave, and only nearby from outside", () => {
    const data: number[] = [], index: number[] = [];
    // One quad under the sky, one buried.
    for (let i = 0; i < 2; i++) {
      for (const [a, b] of [[0, 0], [0, 4], [4, 4], [4, 0]]) data.push((((8 + a) * 16) | (((8 + b) * 16) << 10) | ((40 * 16) << 20)) >>> 0, BLOCK.dirt | (2 << 16), 0xf000, 0);
      index.push(...[0, 1, 2, 0, 2, 3].map((k) => k + i * 4));
    }
    const bucket: MeshBucket = { data: new Uint32Array(data), index: new Uint32Array(index), quads: 2, surfaceIndex: 6 }, none: MeshBucket = { data: new Uint32Array(0), index: new Uint32Array(0), quads: 0 };
    const far: RegionMesh = { rx: 0, rz: -4, version: 1, minY: 0, maxY: 64, opaque: bucket, cutout: none, glass: none, liquid: none };
    const store = new TerrainStore(), scene = new THREE.Scene(), view = store.createView({ scene, materials: { opaque: new THREE.MeshBasicNodeMaterial() } });
    store.viewDistance = 144; store.setRegion(far);
    const eye = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 230); eye.position.set(10, 45, 0); eye.updateMatrixWorld(); eye.updateProjectionMatrix();
    view.cull(eye); expect(viewCounts(view).triangles).toBe(2);
    store.inside = true; view.cull(eye); expect(viewCounts(view).triangles).toBe(4);
  });
});

describe("backdrop", () => {
  it("is one mesh beyond the fog, level with the eye, and rises to the surface only underground", () => {
    const around = new Surroundings(), drop = new Backdrop(around), root = new THREE.Group();
    const style = { id: "real" as StyleId, objectMaterial: () => new THREE.MeshBasicNodeMaterial() } as unknown as StyleRenderer;
    drop.attach(style, root, { quality: { viewDistance: 144 }, world: world(true) } as unknown as RenderContext);
    const mesh = root.children[0] as THREE.Mesh, highest = () => { const p = mesh.geometry.getAttribute("position"); let m = -9; for (let i = 0; i < p.count; i++) m = Math.max(m, p.getY(i) * mesh.scale.y); return m; };
    around.inside = false; drop.update("real", at(0, 60, 0));
    expect(root.children).toHaveLength(1); expect(mesh.scale.x).toBeGreaterThan(144); expect(highest()).toBe(0);
    around.inside = true; drop.update("real", at(0, 20, 0));
    expect(20 + highest()).toBeCloseTo(47, 3);
    around.inside = false; drop.update("real", at(0, 60, 0));
    expect(highest()).toBe(0);
  });
  it("is rock behind the last cave wall, and sky for an eye under a roof high over the land", () => {
    const around = new Surroundings(), drop = new Backdrop(around), root = new THREE.Group();
    const style = { id: "real" as StyleId, objectMaterial: () => new THREE.MeshBasicNodeMaterial() } as unknown as StyleRenderer;
    drop.attach(style, root, { quality: { viewDistance: 144 }, world: world(true) } as unknown as RenderContext);
    const open = () => new Set((root.children[0] as THREE.Mesh).geometry.getAttribute("open").array);
    around.inside = true; drop.update("real", at(0, 20, 0)); expect([...open()], "in a cave").toEqual([0]);
    drop.update("real", at(0, 80, 0)); expect([...open()], "on a roofed balcony").toEqual([1]);
    drop.update("real", at(0, 20, 0)); around.inside = false; drop.update("real", at(0, 60, 0)); expect([...open()], "in the open").toEqual([1]);
  });
  it("closes behind the cave walls when the land arrives, though the eye stands still", () => {
    let clock = 5000, all = false; const now = vi.spyOn(performance, "now").mockImplementation(() => clock);
    try {
      const around = new Surroundings(), drop = new Backdrop(around), root = new THREE.Group();
      const style = { id: "real" as StyleId, objectMaterial: () => new THREE.MeshBasicNodeMaterial() } as unknown as StyleRenderer;
      const land = { top: () => 60, isLoaded: (x: number, z: number) => all || (x >= 0 && z >= 0 && x < SIZE && z < SIZE) } as unknown as WorldView;
      drop.attach(style, root, { quality: { viewDistance: 144 }, world: land } as unknown as RenderContext);
      const skies = () => [...(root.children[0] as THREE.Mesh).geometry.getAttribute("open").array].filter((v) => v > 0).length;
      around.inside = true; drop.update("real", at(2, 30, 2)); expect(skies(), "one region stands").toBeGreaterThan(0);
      all = true;
      for (let i = 0; i < 90; i++) { clock += 16; drop.update("real", at(2, 30, 2)); }
      expect(skies(), "all of it stands").toBe(0);
    } finally { now.mockRestore(); }
  });
});

describe("the light an eye stands in", () => {
  /** Ground up to and with `top`, a roof over all of it if there is one, daylight above the ground. */
  const land = (top: number, roof = Infinity): WorldView => ({ get: (_x: number, y: number) => (y <= top || y >= roof ? makeState(BLOCK.stone) : 0), light: (_x: number, y: number) => (y > top && roof === Infinity ? 15 << 12 : 0) }) as unknown as WorldView;
  it("is the day above it when a camera has only dipped into the turf", () => {
    expect(eyeSky(land(50), -11.4, 49.8, 20.6, 0)).toBe(1); expect(eyeSky(land(49), -11.4, 49.8, 20.6, 0.4), "what is measured counts first").toBe(0.4);
  });
  it("stays dark deep in the ground, in a dark cave and without a world", () => {
    expect(eyeSky(land(60), 0, 49.8, 0, 0)).toBe(0); expect(eyeSky(land(40, 54), 0, 49.8, 0, 0)).toBe(0); expect(eyeSky(land(49, 54), 0, 49.8, 0, 0)).toBe(0); expect(eyeSky(null, 0, 49.8, 0, 1)).toBe(1);
  });
});
