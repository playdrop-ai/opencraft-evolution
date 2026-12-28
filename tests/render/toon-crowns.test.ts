/** Toon's far crowns: cushions out of the corners that are there anyway. Neighbours stay joined, no value is read that nobody set, and no other look sees any of it. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { FACES, NO_CROWN, crownCorner, farTile, type FarTile } from "../../src/render/core/far-tile";
import { decodeTerrain } from "../../src/render/core/decode";
import { profileFor } from "../../src/render/core/quality";
import { rememberNodeTypes } from "../../src/render/core/node-types";
import { float, uniform, varying, attribute, vec4 } from "../../src/render/core/tsl";
import { ToonLight } from "../../src/render/styles/toon/light";
import { ToonObjects } from "../../src/render/styles/toon/objects";
import { cutoutMaterial, type ToonKit } from "../../src/render/styles/toon/terrain";
import { World } from "../../src/world";
import { CELLS, Chunk, ChunkStore, topsOf } from "../../src/world/chunks";
import { LightEngine } from "../../src/world/light";
import { Mesher } from "../../src/world/mesher";
import { crownCode } from "../../src/world/quads";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";

rememberNodeTypes();
const nodes = new FrameUniforms().nodes;

/** The leaf corners of a small wood on stone, as the mesh packs them, and all its other corners. */
function wood(): { leaves: { at: string; crown: number }[]; rest: number[] } {
  const crown = (x: number, y: number, z: number, cx: number, cz: number, low: number): boolean => { const dx = Math.abs(x - cx), dz = Math.abs(z - cz); return y >= low && y < low + 2 ? dx < 3 && dz < 3 && dx + dz < 4 : y >= low + 2 && y < low + 4 && dx < 2 && dz < 2 && (y < low + 3 || dx + dz < 2); };
  const store = new ChunkStore(), light = new LightEngine(store);
  for (let cz = -1; cz <= 2; cz++) for (let cx = -1; cx <= 2; cx++) {
    const blocks = new Uint16Array(CELLS);
    for (let y = 0; y < 24; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) { const a = cx * 16 + x, b = cz * 16 + z; blocks[(y << 8) | (z << 4) | x] = y < 4 ? BLOCK.stone : [[8, 8, 9], [16, 20, 10], [21, 20, 11], [0, 14, 8]].some(([p, q, low]) => crown(a, y, b, p, q, low)) ? BLOCK.oak_leaves : 0; }
    const c = new Chunk(cx, cz, blocks, new Uint16Array(CELLS), topsOf(blocks)); store.add(c); light.addChunk(c);
  }
  const mesh = new Mesher().build(store, 0, 0, 1), { data, quads } = mesh.cutout, leaves = [];
  for (let v = 0; v < quads * 4; v++) leaves.push({ at: [(data[v * 4] & 1023) / 16, (data[v * 4] >>> 20) / 16, ((data[v * 4] >>> 10) & 1023) / 16].join(), crown: data[v * 4 + 1] >>> 24 });
  return { leaves, rest: Array.from({ length: mesh.opaque.quads * 4 }, (_, v) => mesh.opaque.data[v * 4 + 1] >>> 24) };
}
const cells = (...at: [number, number, number][]): number => crownCode[at.reduce<number>((n, [x, y, z]) => n | (1 << (x + y * 2 + z * 4)), 0)];
const read = (code: number): number[] => [(code & 3) - 1, ((code >> 2) & 3) - 1, ((code >> 4) & 3) - 1, code >> 6];

describe("Toon's far crowns", () => {
  it("know their corners: how bare each one is and which way the crown lies from it", () => {
    expect(read(cells([0, 0, 0]))).toEqual([-1, -1, -1, 3]); expect(read(cells([1, 0, 1]))).toEqual([1, -1, 1, 3]);
    expect(read(cells([0, 0, 0], [1, 0, 0]))).toEqual([0, -1, -1, 2]);                       // along an edge nothing moves lengthways
    expect(read(cells([0, 0, 0], [1, 0, 0], [0, 0, 1]))).toEqual([-1, -1, -1, 1]);           // where the outline of a tier steps in
    // A flat side, two cells that touch at a point, the foot of an upper tier, inside, and nothing at all stay where they are.
    for (const still of [cells([0, 0, 0], [1, 0, 0], [0, 0, 1], [1, 0, 1]), cells([0, 0, 0], [1, 1, 1]), cells([0, 0, 0], [1, 0, 0], [0, 0, 1], [1, 0, 1], [0, 1, 0]), crownCode[255], crownCode[0]]) expect(still).toBe(0);
  });
  it("stay closed: every face that meets a corner is told the same about it, and only leaves are told anything", () => {
    const { leaves, rest } = wood(), places = new Map<string, Set<number>>();
    for (const { at, crown } of leaves) places.set(at, (places.get(at) ?? new Set()).add(crown));
    for (const [at, told] of places) expect(told.size, at).toBe(1);
    const bare = [...places.values()].map((s) => [...s][0] >> 6), count = (n: number): number => bare.filter((b) => b === n).length;
    for (const n of [0, 1, 2, 3]) expect(count(n), `corners of kind ${n}`).toBeGreaterThan(10);
    expect(rest.length).toBeGreaterThan(0); expect(rest.every((c) => c === 0)).toBe(true);
  });
  it("have every value they read, in both languages, near and far", () => {
    const flat = (): THREE.DataTexture => { const t = new THREE.DataTexture(new Uint8Array(4), 1, 1); t.minFilter = t.magFilter = THREE.LinearFilter; return t; }, layers = (): THREE.DataArrayTexture => { const t = new THREE.DataArrayTexture(new Uint8Array(8), 1, 1, 2); t.minFilter = t.magFilter = THREE.LinearFilter; return t; };
    const words = (): THREE.DataTexture => { const t = new THREE.DataTexture(new Uint32Array(4), 1, 1, THREE.RGBAIntegerFormat, THREE.UnsignedIntType); t.internalFormat = "RGBA32UI"; return t; };
    for (const webgl of [false, true]) for (const phone of [false, true]) {
      const light = new ToonLight(nodes, 0); light.setQuality(profileFor("medium", phone));
      const kit = { nodes, light, vertex: decodeTerrain(), palette: words(), marks: layers(), pictures: layers(), cracks: flat(), lean: phone, crownEnd: uniform(84), tuftEnd: uniform(56) } as unknown as ToonKit;
      const { vertex, fragment } = shaderText(cutoutMaterial(kit), webgl); expect(readUnset(fragment), "leaf blocks").toEqual([]); expect(readUnset(vertex), "leaf blocks").toEqual([]);
      const terrain = new THREE.PlaneGeometry();
      terrain.setAttribute("tone", new THREE.BufferAttribute(new Uint8Array(16), 4, true));
      const far = shaderText(new ToonObjects(kit).material({ key: "far-land", rough: 1, colorNode: varying(attribute("tone", "vec4")).rgb, lightNode: vec4(float(1), 0, 0, 0) }), webgl, terrain);
      expect(readUnset(far.fragment), "far land").toEqual([]); expect(readUnset(far.vertex), "far land").toEqual([]); expect(far.vertex).toContain("254.5");
    }
  });
});

describe("the corners of a far crown", () => {
  const layout = new World(7).generator.layout, tiles = [[-2, 1], [0, 0], [3, -2], [-1, -3]].map(([x, z]) => farTile(layout, x, z));
  it("fit into the byte that no colour uses, every one with a number of its own", () => {
    const all = new Set<number>(); for (const sx of [-1, 0, 1]) for (const sz of [-1, 0, 1]) for (const up of [false, true]) for (let half = 0.5; half <= 7; half += 0.5) all.add(crownCorner(sx, sz, up, half));
    expect(all.size).toBe(9 * 2 * 14); expect(Math.min(...all)).toBe(0); expect(Math.max(...all)).toBeLessThan(NO_CROWN);
    expect(crownCorner(1, 1, true, 40)).toBeLessThan(NO_CROWN);
  });
  it("are marked on trees and on nothing else, and lie on the side of the crown that they name", () => {
    let crowns = 0;
    for (const t of tiles as Required<FarTile>[]) {
      expect(t.crowns.length).toBe(t.count * 4);
      for (let q = 0; q < t.count; q++) {
        const own = [...t.crowns.subarray(q * 4, q * 4 + 4)], none = own.filter((c) => c === NO_CROWN).length; expect([0, 4]).toContain(none); if (none) continue;
        crowns++; const face = t.from.findIndex((_, f) => q < t.from[f + 1]), p = [0, 1, 2, 3].map((v) => [...t.corners.subarray((q * 4 + v) * 3, (q * 4 + v) * 3 + 3)]), sx = own.map((c) => ((c % 18) % 3) - 1), up = own.map((c) => (c % 18 > 8 ? 1 : 0));
        if (FACES[face][1] === 1) expect(up).toEqual([1, 1, 1, 1]); else expect(up.filter(Boolean).length).toBe(2);
        for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { if (sx[i] < sx[j]) expect(p[i][0]).toBeLessThan(p[j][0]); if (up[i] < up[j]) expect(p[i][1]).toBeLessThan(p[j][1]); }
      }
    }
    expect(crowns).toBeGreaterThan(200);
  });
});
