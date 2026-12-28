/** What follows when the quality steps in play, and Toon's lamps and thin things. Shaders are written without a graphics card. */
import { describe, expect, it } from "vitest";
import * as THREE from "three/webgpu";
import { CHUNK, makeState, type WorldView } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { float, normalWorld, positionWorld, uniform, vec4 } from "../../src/render/core/tsl";
import { Crowns } from "../../src/render/styles/toon/crown";
import { TurfLeaves } from "../../src/render/styles/toon/grass";
import { Halos } from "../../src/render/styles/toon/halo";
import { ToonLight } from "../../src/render/styles/toon/light";
import { ToonObjects } from "../../src/render/styles/toon/objects";
import { WorldScan, type Lamp, type Tuft } from "../../src/render/styles/toon/scan";
import type { ToonKit } from "../../src/render/styles/toon/terrain";
import { VoxelPost } from "../../src/render/styles/voxel/post";
import { decodeTerrain } from "../../src/render/core/decode";

const canvas = { width: 1, height: 1, style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null };
/** The fragment shader three writes for a material. */
function shader(m: THREE.Material): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const renderer = new THREE.WebGPURenderer({ canvas } as any) as any, mesh = new THREE.Mesh(new THREE.PlaneGeometry(), m), b = renderer.backend.createNodeBuilder(mesh, renderer);
  // Without this three leaves the whole shadow out of the text.
  renderer.shadowMap.enabled = true; renderer.hasFeature = () => true; renderer.hasCompatibility = () => true;
  b.scene = new THREE.Scene(); b.material = b.context.material = m; b.camera = new THREE.PerspectiveCamera();
  b.build();
  return b.fragmentShader as string;
}
const nodes = new FrameUniforms().nodes, blank = (): THREE.DataTexture => new THREE.DataTexture(new Uint8Array(4), 1, 1);
const kitOf = (light: ToonLight): ToonKit => ({ nodes, light, vertex: decodeTerrain(), palette: blank(), marks: blank(), pictures: blank(), tuftEnd: uniform(0), lean: true }) as unknown as ToonKit;
const lit = (tier: "low" | "medium" | "high", phone: boolean): ToonLight => { const l = new ToonLight(nodes, 0); l.setQuality(profileFor(tier, phone)); return l; };

describe("Toon's shadows when the quality steps", () => {
  const seen = (l: ToonLight): string => { const m = new THREE.NodeMaterial(); m.fragmentNode = vec4(l.visibility(positionWorld, normalWorld, float(1)), 0, 0, 1); return shader(m); };
  it("have their lookup in the shader even where a tier starts without them, so raising it builds nothing", () => {
    expect(seen(lit("low", true))).toMatch(/textureSampleCompare/);
  });
  it("write the same shader for every size of map: the width of a texel is a number the style can change", () => {
    const plain = (s: string): string => s.replace(/NodeBuffer_\d+/g, "NodeBuffer");
    // Medium and low on a desktop share the filter and differ in the size of the map, 2048 and 1024.
    const small = seen(lit("low", false));
    expect(small).toMatch(/textureSampleCompare/);
    expect(plain(small)).toBe(plain(seen(lit("medium", false))));
  });
});

describe("Toon's leaves when the quality steps", () => {
  const tufts: Tuft[] = Array.from({ length: 900 }, (_, i) => ({ x: i * 0.1, y: 40, z: 0, seed: 0.5, tall: 0, sky: 1, r: 0, g: 0, b: 0 }));
  it("get fewer at once, although the scan has nothing new, and more again", () => {
    const leaves = new TurfLeaves(kitOf(lit("high", false)), 800, true), count = (): number => (leaves.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount;
    leaves.tune(800, 56); leaves.sync(tufts, 1, 0, 0); expect(count()).toBe(800);
    leaves.tune(200, 28); leaves.sync(tufts, 1, 0, 0); expect(count()).toBe(200);
    leaves.tune(5000, 56); leaves.sync(tufts, 1, 0, 0); expect(count()).toBe(800);
  });
  it("are looked for as far and as densely as the tier wants", () => {
    const turf = makeState(BLOCK.grass_block), world = { isLoaded: () => true, top: () => 40, light: () => 0xf000, get: (_x: number, y: number) => (y === 40 ? turf : y < 40 ? makeState(BLOCK.dirt) : 0) } as unknown as WorldView;
    const scan = new WorldScan(16, 8, 56, 0.6), far = (): number => Math.max(0, ...scan.tufts.map((t) => Math.hypot(t.x - 8, t.z - 8)));
    for (let i = 0; i < 40; i++) scan.update(world, 8, 8, 50);
    const near = scan.tufts.length, reach = far();
    expect(near).toBeGreaterThan(0);
    (scan as unknown as { tune(r: number, d: number): void }).tune(40, 1.1);
    for (let i = 0; i < 40; i++) scan.update(world, 8, 8, 50);
    expect(scan.tufts.length).toBeGreaterThan(near * 2); expect(far()).toBeGreaterThan(reach + CHUNK / 2);
  });
});

describe("Toon's halos when there are more lamps than room", () => {
  const lamp = (x: number, y: number, z: number, size = 1.1): Lamp => ({ x, y, z, r: 1, g: 0.8, b: 0.5, size, seed: 0 }) as unknown as Lamp;
  const chosen = (h: Halos): number[][] => { const a = (h.mesh.geometry as THREE.InstancedBufferGeometry).getAttribute("haloAt"); return Array.from({ length: (h.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount }, (_, i) => [a.getX(i), a.getY(i), a.getZ(i)]); };
  const make = (room: number): Halos => new Halos(nodes, lit("high", false), room), world = { top: () => 60 };
  const row = Array.from({ length: 40 }, (_, i) => lamp(i * 4, 62, 0));
  it("go to the lamps near the player, also after a walk past lamps that all stay as they are", () => {
    const h = make(8);
    h.sync(row, 1, new THREE.Vector3(0, 62, 0), world);
    expect(Math.max(...chosen(h).map((c) => c[0]))).toBeLessThan(40);
    h.sync(row, 1, new THREE.Vector3(150, 62, 0), world);
    expect(chosen(h).length).toBe(8); expect(Math.min(...chosen(h).map((c) => c[0]))).toBeGreaterThan(110);
  });
  it("never leave out a lit Waylamp, however far", () => {
    const h = make(8);
    h.sync([...Array.from({ length: 12 }, (_, i) => lamp(i, 62, 0)), lamp(0, 70, 110, 5)], 1, new THREE.Vector3(0, 62, 0), world);
    expect(chosen(h)).toContainEqual([0, 70, 110]);
  });
  it("do not go to lamps in the caves underfoot while the player stands outside, and do when he is down there", () => {
    const caves = Array.from({ length: 8 }, (_, i) => lamp(i, 30, 2)), above = Array.from({ length: 8 }, (_, i) => lamp(40 + i, 62, 2)), h = make(8);
    h.sync([...caves, ...above], 1, new THREE.Vector3(0, 62, 0), world);
    expect(chosen(h).every((c) => c[1] === 62)).toBe(true);
    h.sync([...caves, ...above], 2, new THREE.Vector3(0, 31, 0), world);
    expect(chosen(h).every((c) => c[1] === 30)).toBe(true);
  });
  it("and crowns, far ones first, are put in order again after a walk", () => {
    const crowns = new Crowns(nodes, lit("high", false)), list = [{ x: 0, y: 60, z: 0, lit: true }, { x: 100, y: 60, z: 0, lit: true }] as unknown as Parameters<Crowns["sync"]>[0];
    const order = (): string => JSON.stringify(Object.values((crowns.mesh.geometry as THREE.InstancedBufferGeometry).attributes).filter((a) => (a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute).map((a) => Array.from(a.array)));
    crowns.sync(list, 1, 0, 0); const first = order();
    crowns.sync(list, 1, 1, 0); expect(order()).toBe(first);
    crowns.sync(list, 1, 100, 0); expect(order()).not.toBe(first);
  });
});

describe("thin and see-through things in Toon", () => {
  it("turn their normal to the eye once, not twice", () => {
    const text = shader(new ToonObjects(kitOf(lit("high", false))).material({ color: "#ffffff", opacity: 0.5, doubleSided: true }));
    // three writes its own turn as one factor; a second one would undo it on the far side.
    const uses = text.split("\n").filter((l) => /isFront\b/.test(l) && !/@builtin/.test(l));
    expect(uses.length, uses.join("\n")).toBe(1);
  });
});

describe("Voxel's film pass", () => {
  type Inner = { finish: Record<"full" | "plain", THREE.QuadMesh> };
  const solid = new THREE.RenderTarget(4, 4, { depthTexture: new THREE.DepthTexture(4, 4), type: THREE.HalfFloatType }), post = new VoxelPost(solid, nodes, true), text = (m: THREE.QuadMesh): string => shader(m.material as THREE.Material);
  const reads = (s: string): number => new Set(s.match(/var \w+ : texture_[a-z0-9_]+<?/g) ?? []).size;
  it("has a version for weak devices that reads the picture and nothing else", () => {
    const { finish } = post as unknown as Inner;
    expect(reads(text(finish.full))).toBeGreaterThanOrEqual(5); expect(reads(text(finish.plain))).toBe(1);
  });
  it("draws the one that the tier asks for, and builds both beforehand", async () => {
    const { finish } = post as unknown as Inner, drawn: string[] = [], built: THREE.Object3D[] = [];
    for (const k of ["full", "plain"] as const) finish[k].render = () => { drawn.push(k); };
    const renderer = { autoClear: true, setRenderTarget: () => undefined, clear: () => undefined, render: () => undefined } as unknown as THREE.WebGPURenderer;
    for (const q of [...(post as unknown as { downs: THREE.QuadMesh[] }).downs, (post as unknown as { around: THREE.QuadMesh }).around]) q.render = () => undefined;
    for (const on of [true, false, true]) { post.gather(renderer, new THREE.PerspectiveCamera(), on); post.draw(renderer); }
    expect(drawn).toEqual(["full", "plain", "full"]);
    await post.warm({ compile: async (o: THREE.Object3D[]) => { built.push(...o); } } as never, new THREE.RenderTarget(4, 4));
    expect(built).toContain(finish.full); expect(built).toContain(finish.plain);
  });
});
