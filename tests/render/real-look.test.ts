/** What the Real style promises about its look and its cost, as far as numbers can tell without a graphics card. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as THREE from "three/webgpu";
import type { FrameView } from "../../src/contract";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { EFFORT, effortFor } from "../../src/render/styles/real/bounce";
import { CUT, TALL, billows } from "../../src/render/styles/real/clouds";
import { DEEP, SHELF } from "../../src/render/styles/real/fluids";
import { Grass, PLAIN, tuftInSnow, type GrassDeps } from "../../src/render/styles/real/grass";
import { Leaves, type LeafDeps } from "../../src/render/styles/real/leaves";
import { mapsOf } from "../../src/render/styles/real/shadows";
import { SNOW } from "../../src/render/styles/real/surface";
import { View } from "../../src/render/styles/real/view";

const eye = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 230);
/** Looking down over the land from its middle. */
function frame(): FrameView {
  eye.position.set(16, 50, 30); eye.rotation.set(-0.35, 0, 0, "YXZ"); eye.updateMatrixWorld();
  return { camera: { x: 16, y: 50, z: 30, yaw: 0, pitch: -0.35, fov: 70 }, actors: [], drops: [] } as unknown as FrameView;
}
const tile = (): THREE.DataTexture => new THREE.DataTexture(new Uint8Array(4), 1, 1);
const triangles = (m: THREE.Mesh): number => { const g = m.geometry as THREE.InstancedBufferGeometry; return (g.index!.count / 3) * g.instanceCount; };
const places = (m: THREE.Mesh): number => (m.geometry as THREE.InstancedBufferGeometry).instanceCount;

/** Turf of one kind on every block of four plots, at height 47. */
function lawn(kind: number): GrassDeps["growth"] {
  const plots = new Map<string, unknown>();
  for (const [px, pz] of [[0, 0], [0, -32]]) {
    const turf: number[] = [];
    for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) turf.push(x | (z << 5) | (47 << 10) | (kind << 18), 0, 0, 0);
    plots.set(`${px},${pz}`, { x: px, z: pz, turf: new Uint32Array(turf), leaves: new Uint32Array(0) });
  }
  return { plots, version: 1 } as unknown as GrassDeps["growth"];
}
function grass(kind: number): Grass {
  const g = new Grass({ nodes: new FrameUniforms().nodes, looks: { ramp: tile(), numbers: tile(), mean: new Float32Array(8) }, noise: tile(), growth: lawn(kind) }, profileFor("high", false));
  g.update(frame(), eye); return g;
}

describe("what Real spends on growth", () => {
  it("draws blades past a dozen steps as one triangle each", () => {
    const [near, far] = grass(1).meshes, per = (m: THREE.Mesh): number => triangles(m) / places(m);
    expect(places(near)).toBeGreaterThan(0); expect(places(far)).toBeGreaterThan(0);
    expect(per(far) * 3).toBe(per(near)); expect(PLAIN).toBeLessThanOrEqual(15);
  });
  it("leaves snow smooth: only a few tufts stand through it", () => {
    const count = (kind: number): number => grass(kind).meshes.reduce((n, m) => n + places(m), 0);
    expect(count(3)).toBeGreaterThan(0); expect(count(3)).toBeLessThan(count(1) * 0.08);
    let some = 0; for (let x = 0; x < 100; x++) for (let z = 0; z < 100; z++) if (tuftInSnow(x, z)) some++;
    expect(some / 10000).toBeGreaterThan(0.1); expect(some / 10000).toBeLessThan(0.25);
  });
  it("draws leaves as flat cards from afar", () => {
    const crown: number[] = [];
    for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) crown.push(x | (z << 5) | (46 << 10) | (2 << 17), 0);
    const growth = { version: 1, plots: new Map([[0, 0], [0, -32]].map(([x, z]) => [`${x},${z}`, { x, z, turf: new Uint32Array(0), leaves: new Uint32Array(crown) }])) } as unknown as LeafDeps["growth"];
    const l = new Leaves({ nodes: new FrameUniforms().nodes, looks: { ramp: tile(), numbers: tile(), mean: new Float32Array(8) }, noise: tile(), atlas: { detail: tile(), relief: tile() }, sky: {}, growth } as unknown as LeafDeps, profileFor("high", false));
    l.update(frame(), eye);
    const [near, far] = l.meshes;
    expect(places(near)).toBeGreaterThan(0); expect(places(far)).toBeGreaterThan(0);
    expect(triangles(far) / places(far)).toBe(2); expect(triangles(near) / places(near)).toBe(8);
  });
  it("shares one material between near and far, so no pipeline is built in play", () => {
    const [near, far] = grass(1).meshes;
    expect(far.material).toBe(near.material);
    expect(Object.keys(far.geometry.attributes).sort()).toEqual(Object.keys(near.geometry.attributes).sort());
  });
  it("draws less land twice on a phone than on a desk", () => {
    const phone = mapsOf(profileFor("high", true)), desk = mapsOf(profileFor("high", false));
    expect(phone.near.radius).toBeLessThanOrEqual(14); expect(desk.near.radius).toBe(20);
  });
  it("looks for bounced light less once a place is lit, whatever happens in it, and half as much on medium settings", () => {
    expect(effortFor(false, true)).toEqual(EFFORT.first); expect(effortFor(true, true)).toEqual(EFFORT.kept); expect(effortFor(true, false)).toEqual(EFFORT.kept.map((n) => n / 2));
    EFFORT.kept.forEach((n, i) => { expect(n).toBeLessThanOrEqual(EFFORT.first[i] * 0.6); });
  });
});

describe("Real after a switch of styles", () => {
  it("counts the first picture as a cut, also at the same place, so exposure is right at once", () => {
    const view = new View(), camera = new THREE.PerspectiveCamera(); camera.position.set(3, 50, 3); camera.updateMatrixWorld();
    view.update(camera, 640, 360, false); view.update(camera, 640, 360, false);
    expect(view.cut).toBe(false);
    view.forget(); view.update(camera, 640, 360, false);
    expect(view.cut).toBe(true);
  });
  it("forgets the last picture when it wakes", () => {
    const text = readFileSync(new URL("../../src/render/styles/real/index.ts", import.meta.url), "utf8");
    expect(text).toMatch(/post\.reset\(\);\s*(this\.)?view\.forget\(\)/);
  });
});

describe("Real's sky, lakes and snow", () => {
  it("fills more of the sky with heaps as the shared rule asks for more cloud, and never all or none of it", () => {
    const cut = (cover: number): number => CUT.most - (cover - CUT.from) * CUT.slope;
    for (let c = 0; c < 1; c += 0.1) expect(cut(c + 0.1)).toBeLessThan(cut(c));
    // The field of heaps lies between 0 and 1 with its middle at a half.
    expect(cut(0)).toBeLessThan(0.8); expect(cut(1)).toBeGreaterThan(0.25); expect(TALL).toBeGreaterThan(1.3);
  });
  it("has billows without a seam, so no cloud ends in a straight cut", () => {
    const { data, width: n } = billows().image as unknown as { data: Uint8Array; width: number }, at = (x: number, y: number, z: number): number => data[((z * n + y) * n + x) * 2];
    let inside = 0, across = 0; for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) { inside += Math.abs(at(20, a, b) - at(21, a, b)); across += Math.abs(at(n - 1, a, b) - at(0, a, b)); }
    expect(across / inside).toBeLessThan(1.5);
  });
  // Until version 2 the shelf was a bright turquoise that shone by itself. Clear water does not: it swallows light, red first, gives two or
  // three parts in a hundred back, and all other colour in it is the bed and the sky.
  it("has clear dark water: little light of its own, green over a shelf and darker over the deep", () => {
    const light = (c: readonly number[]): number => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
    expect(light(SHELF)).toBeLessThan(0.04); expect(light(SHELF)).toBeGreaterThan(light(DEEP) * 2); expect(SHELF[1]).toBeGreaterThan(SHELF[2]); expect(SHELF[1]).toBeGreaterThan(SHELF[0] * 2); expect(DEEP[0]).toBeLessThan(DEEP[2]);
  });
  it("keeps snow pale with a small spread of tone", () => { expect(SNOW.tone - SNOW.spread / 2).toBeGreaterThan(0.5); });
});
