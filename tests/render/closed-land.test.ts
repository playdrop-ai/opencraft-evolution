/** No sky between merged faces: every solid corner reaches a hair over its neighbour, in the right direction and never too far. */
import * as THREE from "three/webgpu";
import { expect, it } from "vitest";
import { BLOCK, BLOCKS } from "../../src/content/blocks";
import { FAR_CORNERS, HAIR, decodeTerrain } from "../../src/render/core/decode";
import { vec4 } from "../../src/render/core/tsl";
import { CELLS, Chunk, ChunkStore, topsOf } from "../../src/world/chunks";
import { LightEngine } from "../../src/world/light";
import { Mesher } from "../../src/world/mesher";
import { shaderText } from "./shader-text";

/** Along which of x, y, z the shader lets u and v run on each face. */
const ALONG = { u: [2, 2, 0, 0, 0, 0], v: [1, 1, 2, 2, 1, 1] };

it("the far corners of a quad are the ones the mesh lists as far, on all six faces", () => {
  // Steps, a roof on posts and a crown of leaves, meshed by the game's own mesher.
  const leaf = BLOCKS.find((b) => b.family === "leaf")!.id, store = new ChunkStore(), light = new LightEngine(store), faces = new Set<number>();
  for (let cz = -1; cz <= 2; cz++) for (let cx = -1; cx <= 2; cx++) {
    const blocks = new Uint16Array(CELLS);
    for (let y = 0; y < 20; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      blocks[(y << 8) | (z << 4) | x] = y < 4 + (((x >> 2) + (z >> 2)) % 3) ? BLOCK.stone : y === 12 && z > 5 ? BLOCK.grass_block : y > 14 && y < 18 && x > 9 ? leaf : 0;
    }
    const chunk = new Chunk(cx, cz, blocks, new Uint16Array(CELLS), topsOf(blocks));
    store.add(chunk); light.addChunk(chunk);
  }
  const mesh = new Mesher().build(store, 0, 0, 1);
  for (const { data, quads } of [mesh.opaque, mesh.cutout]) for (let q = 0; q < quads * 16; q += 16) {
    const at = [0, 1, 2, 3].map((c) => { const w = data[q + c * 4]; return [w & 1023, w >>> 20, (w >>> 10) & 1023]; }), turn = [0, 1, 2, 3].map((c) => (data[q + c * 4 + 1] >>> 22) & 3), face = (data[q + 1] >>> 16) & 7;
    if (face > 5) continue;
    faces.add(face);
    for (const side of ["u", "v"] as const) {
      const axis = ALONG[side][face], middle = at.reduce((sum, p) => sum + p[axis] / 4, 0), far = FAR_CORNERS[side] as readonly number[];
      at.forEach((p, c) => { if ((far.includes(turn[c]) ? p[axis] > middle : p[axis] < middle) === false) throw new Error(`face ${face}, corner ${turn[c]} along ${side}`); });
    }
  }
  expect([...faces].sort()).toEqual([0, 1, 2, 3, 4, 5]);
});

it("the hair is wider than what rounding opens and far narrower than a pixel, near and far", () => {
  const rows = { desk: 1080, phone: 592 }, slope = Math.tan((35 * Math.PI) / 180);
  for (const metres of [2, 10, 40, 144]) {
    const hair = HAIR.least + HAIR.perBlock * metres, pixel = (n: number) => (2 * slope * metres) / n;
    expect(hair / pixel(rows.phone)).toBeGreaterThan(1 / 32);          // graphics cards place corners on a grid of 1/256
    expect(hair / pixel(rows.desk)).toBeLessThan(0.25);
  }
});

it("the shader moves solid corners by the distance to the eye, and leaves plants, liquids and glass alone", () => {
  const v = decodeTerrain(), m = new THREE.NodeMaterial();
  m.positionNode = v.position; m.fragmentNode = vec4(1, 1, 1, 1);
  const text = shaderText(m).vertex, main = text.slice(text.lastIndexOf("main"));
  // Worked out for every corner and not inside a branch, where only some corners would get it.
  const before = main.slice(0, main.indexOf("cameraPosition"));
  expect(before.split("{").length - before.split("}").length).toBe(1);
  expect(text).toContain("cameraPosition");
  expect(text).toContain("0.00015");
  const through = BLOCKS.filter((x) => x.shape === "liquid" || x.bucket === "glass").map((x) => x.id);
  expect(through.length).toBeGreaterThan(1);
  for (const id of [...through, 3]) expect(text, `block or face group ${id}`).toMatch(new RegExp(`== (i32\\( )?${id}(i|\\b)`));
  expect(text).not.toMatch(new RegExp(`== (i32\\( )?${BLOCK.cobblestone}(i|\\b)`));
});
