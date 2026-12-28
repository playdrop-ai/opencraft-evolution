/** What actors cost: lighter cubes a few steps away and on phones, no meshes nobody looks at, and small uploads. */
import * as THREE from "three/webgpu";
import { textureLoad, ivec2, uniform } from "three/tsl";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActorView, FrameView } from "../../src/contract";
import { ActorLayer } from "../../src/actors/draw/layer";
import { PosePalette, WIDTH } from "../../src/actors/draw/palette";
import { CUBE } from "../../src/actors/mesh/build";
import { Forge } from "../../src/actors/mesh/forge";
import { makeMesh, sculptOf } from "../../src/actors/mesh/make";
import { BAKED, bodyMesh, serveHerd } from "./herd";
import { mockRenderer } from "./hands-gl";

vi.setConfig({ testTimeout: 90_000 });
afterEach(async () => { vi.restoreAllMocks(); await new Promise<void>((done) => setTimeout(done, 0)); });

describe("voxel things", () => {
  it("are cubes in the baked bodies as well: most edges of a mesh are one cube long", () => {
    // Animals and dangers have two sizes: the far level is made of cubes twice as large.
    for (const kind of BAKED) for (const [detail, of] of [[0, 1], [1, 1], [2, 2]] as const) {
      const cube = sculptOf(kind).voxel * of, { position: p, index } = bodyMesh(kind, "voxel", detail).solid; let one = 0;
      for (let i = 0; i < index.length; i++) { const a = index[i] * 3, b = index[i % 3 === 2 ? i - 2 : i + 1] * 3; if (Math.abs(Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]) / cube - 1) < 0.15) one++; }
      expect(one / index.length, `${kind} ${detail}`).toBeGreaterThan(0.6);
    }
  });
  it("tells the shader how large the cubes of each level are", () => {
    // Faces of cubes lie on the grid, so every plane of a mesh is a whole number of cubes away from the origin.
    for (const detail of [0, 1, 2] as const) {
      const d = makeMesh("item:bread", "voxel", detail).solid, s = sculptOf("item:bread").voxel * CUBE[detail];
      let worst = 0; for (const v of d.position) worst = Math.max(worst, Math.abs(v / s - Math.round(v / s)));
      expect(worst, `level ${detail}`).toBeLessThan(0.01);
    }
  });
});

describe("the pose texture", () => {
  it("is sent whole once and then only as far down as it is used", async () => {
    const { renderer, pictures } = await mockRenderer(), p = new PosePalette(56), camera = new THREE.PerspectiveCamera(); camera.position.z = 5;
    const m = new THREE.MeshBasicNodeMaterial(); m.colorNode = textureLoad(p.texture, ivec2(0, 0)) as never;
    const scene = new THREE.Scene(); scene.add(new THREE.Mesh(new THREE.PlaneGeometry(), m));
    const frame = (bodies: number, bones = 20) => { p.begin(); for (let i = 0; i < bodies; i++) p.take(bones); p.end(); pictures.length = 0; renderer.render(scene, camera); return pictures.filter(([w]) => w === WIDTH); };
    expect(frame(1)).toEqual([[WIDTH, 56]]);
    expect(frame(1)).toEqual([[WIDTH, 1]]);
    const cost = PosePalette.cost(20);
    expect(frame(12)).toEqual([[WIDTH, Math.ceil((12 * cost) / WIDTH)]]);
    expect(frame(1000)).toEqual([[WIDTH, Math.ceil((Math.floor((WIDTH * 56) / cost) * cost) / WIDTH)]]);
    expect(frame(0)).toEqual([]);
    // A lost device is answered with a new renderer, which has to get all of it once more.
    p.renew(); expect(frame(1)).toEqual([[WIDTH, 56]]); expect(frame(1)).toEqual([[WIDTH, 1]]);
  });
});

describe("what is built ahead", () => {
  const quality = (tier: "low" | "high", mobile: boolean) => ({ tier, mobile, viewDistance: 96, shadowDistance: 36 });
  const setup = (q: ReturnType<typeof quality>) => {
    const orders: string[] = [];
    vi.spyOn(Forge.prototype, "build").mockImplementation((key, _look, detail, rank) => { orders.push(`${key}|${detail}|${rank}`); return new Promise(() => {}); });
    // The body files are asked for and never come.
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    const layer = new ActorLayer({ localId: 1, worker: false }), context = { nodes: { time: uniform(0) } as never, lightAt: (_x: number, _y: number, _z: number, out?: THREE.Vector4) => out ?? new THREE.Vector4(1, 0, 0, 0), quality: q };
    layer.attach({ id: "toon", objectMaterial: () => new THREE.MeshBasicNodeMaterial() }, new THREE.Group(), context);
    return { layer, orders };
  };
  const people = (id: number, z: number, more: Partial<ActorView> = {}): ActorView => ({ id, kind: "maker", x: 0, y: 0, z, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, action: "idle", actionTime: 1, stride: 0, held: null, tint: 0.5, hurt: 0, ...more });
  const view = (time: number, actors: ActorView[], held: string | null): FrameView => ({ time, dt: 1 / 60, dayPhase: 0.25, daylight: 1, hush: 0, camera: { x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0, fov: 70 }, actors, drops: [], held, firstPerson: true } as unknown as FrameView);
  afterEach(() => { vi.unstubAllGlobals(); });

  it("leaves out the finest level on phones, and never sculpts a person", () => {
    const { orders } = setup(quality("high", true));
    expect(orders.filter((o) => /\|0\|/.test(o))).toEqual([]); expect(orders.filter((o) => /^(maker|zombie|skeleton|hands)/.test(o))).toEqual([]);
    expect(setup(quality("high", false)).orders.every((o) => Number(o.split("|")[2]) >= 2)).toBe(true);
  });
  it("draws nobody and throws nothing while no body has come yet", () => {
    const { layer } = setup(quality("low", true));
    for (let t = 1; t < 5; t++) layer.update("toon", view(t, [people(1, 0), people(2, -3), people(3, -5, { kind: "zombie", burning: true } as Partial<ActorView>)], null));
    expect(layer.people.stats?.near ?? 0).toBe(0);
  });
  it("fetches the animals of the look on screen once, and the small pictures of their coats on phones", async () => {
    for (const mobile of [true, false]) {
      vi.unstubAllGlobals(); const files = serveHerd(), layer = new ActorLayer({ localId: 1, worker: false });
      vi.spyOn(Forge.prototype, "build").mockImplementation(async () => makeMesh("glint", "pixel", 0));
      vi.spyOn(layer.people, "ready").mockResolvedValue(undefined);   // people come from files of their own: see people-stage.test.ts
      const context = { nodes: { time: uniform(0) } as never, lightAt: (_x: number, _y: number, _z: number, out?: THREE.Vector4) => out ?? new THREE.Vector4(1, 0, 0, 0), quality: quality("high", mobile) };
      layer.attach({ id: "real", objectMaterial: () => new THREE.MeshBasicNodeMaterial() }, new THREE.Group(), context);
      await layer.ready("real");
      expect(files.filter((f) => f.startsWith("herd")).sort()).toEqual(["herd-lean-small.webp", mobile ? "herd-paint-small.webp" : "herd-paint.webp", "herd-real.bin"]);
      layer.dispose(); vi.restoreAllMocks();
    }
  });
});
