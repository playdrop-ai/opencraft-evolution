import { describe, expect, it } from "vitest";
import { makeState, type BlockState } from "../src/contract";
import { BLOCK, BLOCKS } from "../src/content/blocks";
import { V_HEAD, V_OPEN, V_UPPER, V_WALL, World, liquidState, withFacing } from "../src/world";
import { CELLS, Chunk, ChunkStore, topsOf } from "../src/world/chunks";
import { LightEngine } from "../src/world/light";
import { Mesher, type WorldRegionMesh } from "../src/world/mesher";
import type { WorldBucket } from "../src/world/quads";
import { collisionBoxes, linksAt, modelOf } from "../src/world/shapes";

// Tiny hand-made worlds, so quads can be counted by hand.

/** A lit store of chunks -1..2 on both axes: region 0,0 and the ring it needs. */
function lab(fill: (x: number, y: number, z: number) => BlockState, height = 24): ChunkStore {
  const store = new ChunkStore(), light = new LightEngine(store);
  for (let cz = -1; cz <= 2; cz++) for (let cx = -1; cx <= 2; cx++) {
    const blocks = new Uint16Array(CELLS);
    for (let y = 0; y < height; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) blocks[(y << 8) | (z << 4) | x] = fill(cx * 16 + x, y, cz * 16 + z);
    const c = new Chunk(cx, cz, blocks, new Uint16Array(CELLS), topsOf(blocks));
    store.add(c); light.addChunk(c);
  }
  return store;
}
const meshOf = (store: ChunkStore): WorldRegionMesh => new Mesher().build(store, 0, 0, 1);

interface Vertex { x: number; y: number; z: number; state: number; face: number; ao: number; sway: number; corner: number; light: number; exposed: number; material: number; u: number; v: number }
/** Reads a bucket back exactly as the comment in src/contract.ts describes it. */
function quadsOf(b: WorldBucket): Vertex[][] {
  const out: Vertex[][] = [];
  for (let q = 0; q < b.quads; q++) {
    const quad: Vertex[] = [];
    for (let c = 0; c < 4; c++) {
      const [w0, w1, w2, w3] = b.data.subarray((q * 4 + c) * 4, (q * 4 + c) * 4 + 4);
      quad.push({
        x: (w0 & 1023) / 16, z: ((w0 >>> 10) & 1023) / 16, y: (w0 >>> 20) / 16,
        state: w1 & 0xffff, face: (w1 >>> 16) & 7, ao: (w1 >>> 19) & 3, sway: (w1 >>> 21) & 1, corner: (w1 >>> 22) & 3,
        light: w2 & 0xffff, exposed: (w2 >>> 16) & 15, material: (w2 >>> 20) & 15, u: (w3 & 0xffff) / 16, v: (w3 >>> 16) / 16,
      });
    }
    out.push(quad);
  }
  return out;
}
const NORMALS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

const B = BLOCK, OPEN = 0xf000;
/** Flat ground of one block at y 0-3 with something on top of it. */
const ground = (extra: (x: number, y: number, z: number) => number = () => 0, floor = B.stone) =>
  lab((x, y, z) => (y < 4 ? floor : extra(x, y, z)));
const only = (px: number, py: number, pz: number, state: number) => (x: number, y: number, z: number): number => (x === px && y === py && z === pz ? state : 0);

describe("mesh", () => {
  it("draws a flat region as one quad", () => {
    const m = meshOf(ground());
    expect(m.opaque.quads).toBe(1);
    expect([m.cutout.quads, m.glass.quads, m.liquid.quads]).toEqual([0, 0, 0]);
    const [q] = quadsOf(m.opaque);
    expect(q.map((v) => [v.x, v.y, v.z])).toEqual([[0, 4, 0], [32, 4, 0], [32, 4, 32], [0, 4, 32]]);
    expect(q.map((v) => [v.u, v.v])).toEqual([[0, 0], [32, 0], [32, 32], [0, 32]]);
    expect(q.map((v) => v.corner)).toEqual([0, 1, 2, 3]);
    for (const v of q) expect(v).toMatchObject({ state: B.stone, face: 2, ao: 3, light: OPEN, exposed: 0, material: 0, sway: 0 });
    expect([m.minY, m.maxY]).toEqual([4, 4]);
  });

  it("draws a floating cube as six fully exposed quads", () => {
    const m = meshOf(lab(only(10, 12, 10, B.sandstone)));
    expect(m.opaque.quads).toBe(6);
    for (const q of quadsOf(m.opaque)) for (const v of q) expect([v.exposed, v.material]).toEqual([15, 0]);
    expect([m.minY, m.maxY]).toEqual([12, 13]);
  });

  it("shades the four corners around a block and splits the floor there", () => {
    const m = meshOf(ground(only(10, 4, 10, B.stone))), quads = quadsOf(m.opaque), tops = quads.filter((q) => q[0].face === 2 && q[0].y === 4);
    const cell = (x: number, z: number) => tops.find((q) => q[0].x <= x && q[2].x > x && q[0].z <= z && q[2].z > z)!;
    expect(cell(9, 10).map((v) => v.ao)).toEqual([3, 2, 2, 3]);    // beside the block, on its -x side
    expect(cell(9, 9).map((v) => v.ao)).toEqual([3, 3, 2, 3]);     // diagonal
    expect(cell(25, 25).map((v) => v.ao)).toEqual([3, 3, 3, 3]);
    // The floor is covered exactly once.
    expect(tops.reduce((s, q) => s + (q[2].x - q[0].x) * (q[2].z - q[0].z), 0)).toBe(32 * 32 - 1);
  });

  it("seals the cut face of a path against slightly lower farmland", () => {
    const m = meshOf(lab((x, y) => y < 3 ? B.stone : y === 3 ? (x < 16 ? B.dirt : B.farmland) : 0));
    const tops = quadsOf(m.opaque).filter((q) => q[0].face === 2);
    expect(tops.find((q) => q[2].x === 16)![0]).toMatchObject({ exposed: 0, material: 2 });
    expect(tops.find((q) => q[0].x === 16)![0]).toMatchObject({ exposed: 0, material: 1 });
  });

  it("marks where a surface ends and where the material changes", () => {
    // Ground meets sand at x = 16; a pit opens at x 4.
    const m = meshOf(lab((x, y, z) => (y < 4 && !(x === 4 && y === 3 && z === 4) ? (x < 16 ? B.stone : B.sand) : 0)));
    const at = (x: number, z: number) => quadsOf(m.opaque).find((q) => q[0].face === 2 && q[0].y === 4 && q[0].x <= x && q[2].x > x && q[0].z <= z && q[2].z > z)![0];
    expect(at(15, 20)).toMatchObject({ exposed: 0, material: 2 });
    expect(at(16, 20)).toMatchObject({ exposed: 0, material: 1 });
    expect(at(3, 4)).toMatchObject({ exposed: 2, material: 0 });
    expect(at(4, 5)).toMatchObject({ exposed: 4, material: 0 });
    // Two kinds of rock are two materials; two states of one block are not. A border row keeps its own quad.
    const rocks = meshOf(lab((x, y) => (y < 4 ? (x < 16 ? B.stone : B.red_sandstone) : 0)));
    expect(rocks.opaque.quads).toBe(4);
    expect(quadsOf(rocks.opaque).map((q) => q[0].material).sort()).toEqual([0, 0, 1, 2]);
    // Where a wall of another block stands on the floor, the floor edge is a seam as well.
    const wall = meshOf(ground((x) => (x === 20 ? B.sandstone : 0)));
    const foot = quadsOf(wall.opaque).find((q) => q[0].face === 2 && q[0].y === 4 && q[1].x === 20)!;
    expect(foot[0]).toMatchObject({ exposed: 0, material: 2 });
  });

  it("winds every triangle outward, for every shape", () => {
    const states = BLOCKS.filter((b) => b.id !== 0 && !["plant", "crop", "ladder"].includes(b.shape)).map((b) => b.id);
    states.push(...[0, 1, 2, 3].map((f) => withFacing(B.torch, f as 0 | 1 | 2 | 3, V_WALL)));
    const m = meshOf(ground((x, y, z) => (y === 5 && x % 3 === 1 && z % 3 === 1 ? states[(Math.floor(x / 3) + 11 * Math.floor(z / 3) + 1100) % states.length] : 0)));
    let checked = 0;
    for (const b of [m.opaque, m.cutout, m.glass, m.liquid]) {
      const quads = quadsOf(b);
      expect(b.index.length).toBe(b.quads * 6);
      for (let i = 0; i < b.index.length; i += 3) {
        const [p, q, r] = [0, 1, 2].map((k) => { const n = b.index[i + k]; return quads[n >> 2][n & 3]; });
        const a = [q.x - p.x, q.y - p.y, q.z - p.z], c = [r.x - p.x, r.y - p.y, r.z - p.z], n = NORMALS[p.face];
        const dot = (a[1] * c[2] - a[2] * c[1]) * n[0] + (a[2] * c[0] - a[0] * c[2]) * n[1] + (a[0] * c[1] - a[1] * c[0]) * n[2];
        expect(dot).toBeGreaterThan(0); checked++;
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it("counts quads for each shape", () => {
    const base = meshOf(ground()).opaque.quads;
    // Raised one cell so nothing touches the floor or changes its shading by contact.
    const count = (state: number): number => { const m = meshOf(lab(only(10, 12, 10, state))); return m.opaque.quads + m.cutout.quads + m.glass.quads + m.liquid.quads; };
    expect(base).toBe(1);
    expect(count(B.oak_slab)).toBe(6);
    expect(count(makeState(B.oak_slab, V_UPPER))).toBe(6);
    expect(count(B.oak_stairs)).toBe(11);                         // the step stands on the slab: nobody sees it from below
    expect(count(B.white_wool)).toBe(6);
    expect(count(B.poppy)).toBe(2);
    expect(count(B.wheat)).toBe(4);
    expect(count(B.lily_pad)).toBe(1);
    expect(count(B.ladder)).toBe(1);
    expect(count(B.oak_door)).toBe(6);
    expect(count(B.oak_fence)).toBe(6);
    expect(count(B.cobblestone_wall)).toBe(6);
    expect(count(B.cactus)).toBe(6);
    expect(count(B.torch)).toBe(6);
    expect(count(B.snow_layer)).toBe(5);                           // nobody looks at one from below
    expect(count(B.farmland)).toBe(5);
    expect(count(B.chest)).toBe(6 + 5);                            // the latch hides its back
    expect(count(B.water)).toBe(6);
    for (const b of BLOCKS) if (b.id !== 0) expect(count(b.id), b.key).toBeGreaterThan(0);
  });

  it("joins panes and drops the inner faces of leaves and still water", () => {
    const run = (n: number, state: number) => meshOf(lab((x, y, z) => (y === 12 && z === 10 && x >= 10 && x < 10 + n ? state : 0)));
    const panes = (m: WorldRegionMesh) => [m.opaque, m.cutout, m.glass].flatMap(quadsOf);
    expect(panes(run(1, B.glass_pane)).length).toBe(22);           // post and four arms, nothing where they touch
    const pair = panes(run(2, B.glass_pane));
    expect(pair.filter((q) => q[0].face < 2 && q[0].x === 11).length).toBe(0);
    // Five in a row: two ends, and four sides whose first and last cells carry an exposed edge the middle lacks.
    expect(run(5, B.oak_leaves).cutout.quads).toBe(2 + 4 * 3);
    // A lake: one merged surface, no walls against the ground.
    const lake = meshOf(lab((x, y) => (y < 4 ? B.stone : y === 4 ? B.water : 0)));
    expect(lake.liquid.quads).toBe(1);
    expect(quadsOf(lake.liquid)[0][0].y).toBe(4 + 14 / 16);
  });

  it("makes a wall of panes one sheet: no hidden faces inside, no edges where post and arms meet, open ends", () => {
    for (const id of [B.glass_pane, B.iron_bars]) {
      const m = meshOf(lab((x, y, z) => (y === 12 && z === 10 && x >= 10 && x < 13 ? id : 0))), quads = [m.opaque, m.cutout, m.glass].flatMap(quadsOf);
      const at = (f: number, q: Vertex[]): [number, number] => { const k = f < 2 ? "z" : "x"; return [Math.min(...q.map((v) => v[k])), Math.max(...q.map((v) => v[k]))]; };
      // Seen from the front: from the first post to the last one without a gap, and edges only at the two ends.
      const front = quads.filter((q) => q[0].face === 4).sort((a, b) => at(4, a)[0] - at(4, b)[0]);
      expect(front.length).toBe(7);
      front.forEach((q, i) => {
        if (i) expect(at(4, q)[0]).toBe(at(4, front[i - 1])[1]);
        expect(q[0].exposed & 3, `piece ${i} of ${BLOCKS[id].key}`).toBe(i === 0 ? 1 : i === 6 ? 2 : 0);
        expect(q[0].exposed & 12).toBe(12);
      });
      // The narrow ends: one at each end of the wall, two sixteenths wide, open on both sides. None in between.
      const ends = quads.filter((q) => q[0].face < 2);
      expect(ends.map((q) => q[0].x).sort((a, b) => a - b)).toEqual([10 + 7 / 16, 12 + 9 / 16]);
      for (const q of ends) { expect(at(0, q)).toEqual([10 + 7 / 16, 10 + 9 / 16]); expect(q[0].exposed & 3).toBe(3); }
    }
  });

  it("leaves out only faces that nobody can see: every point just outside a drawn face is empty, every bare one is drawn", () => {
    for (const b of BLOCKS.filter((d) => ["pane", "rail", "stair", "door", "gate", "hatch", "station", "lamp"].includes(d.shape))) for (let v = 0; v < (b.shape === "gate" || b.shape === "hatch" ? 8 : 4); v++) {
      const state = withFacing(b.id, (v & 3) as 0 | 1 | 2 | 3, v & 4), m = meshOf(lab(only(10, 12, 10, state))), parts = modelOf(state, 0), all = [m.opaque, m.cutout, m.glass].flatMap(quadsOf);
      const inside = (x: number, y: number, z: number, from: number, to: number): boolean => parts.parts.slice(from, to).some((p) => x > p[0] && x < p[3] && y > p[1] && y < p[4] && z > p[2] && z < p[5]);
      parts.parts.forEach((p, i) => NORMALS.forEach((n, face) => {
        const axis = n.findIndex((k) => k !== 0), plane = n[axis] > 0 ? p[axis + 3] : p[axis], still = i < parts.swayFrom, range: [number, number] = still ? [0, parts.swayFrom] : [parts.swayFrom, 99];
        let bare = false;
        const [ua, va] = [0, 1, 2].filter((k) => k !== axis);
        for (let u = p[ua] + 0.5; u < p[ua + 3]; u++) for (let v = p[va] + 0.5; v < p[va + 3]; v++) { const c = [0, 0, 0]; c[axis] = plane + n[axis] * 0.25; c[ua] = u; c[va] = v; if (!inside(c[0], c[1], c[2], ...range)) bare = true; }
        const drawn = all.some((q) => q[0].face === face && [0, 1, 2].every((k) => { const vs = q.map((v) => ([v.x, v.y, v.z][k] - [10, 12, 10][k]) * 16); return k === axis ? vs[0] === plane : Math.min(...vs) === p[k] && Math.max(...vs) === p[k + 3]; }));
        if (bare) expect(drawn, `${b.key} part ${i} face ${face}`).toBe(true);
      }));
    }
  });

  it("puts sixteen texels on every metre and turns no texture upside down", () => {
    const states = BLOCKS.filter((b) => b.id !== 0).flatMap((b) => [b.id, ...(b.shape === "torch" ? [withFacing(b.id, 0, V_WALL), withFacing(b.id, 2, V_WALL)] : b.shape === "bed" ? [withFacing(b.id, 3, V_HEAD)] : [])]);
    for (const state of states) {
      const m = meshOf(lab(only(10, 12, 10, state))), key = BLOCKS[state & 1023].key;
      for (const q of [m.opaque, m.cutout, m.glass, m.liquid].flatMap(quadsOf)) {
        const face = q[0].face, [a, b, c, d] = q;
        // From the first corner u alone grows to the second, and v alone to the fourth.
        expect([b.v - a.v, d.u - a.u, c.u - b.u, c.v - d.v], key).toEqual([0, 0, 0, 0]);
        expect(b.u, key).toBeGreaterThan(a.u); expect(d.v, key).toBeGreaterThan(a.v);
        if (face === 6) {
          // A card of a plant shows its whole picture, foot down. Two that cross are a little wider than the block.
          expect([b.u - a.u, d.v - a.v, d.y - a.y, a.u % 1, a.v % 1], key).toEqual([1, 1, 1, 0, 0]);
          continue;
        }
        if (state >>> 10 && BLOCKS[state & 1023].shape === "torch") {
          // The same strip of the picture as on the floor, two texels wide and ten high, though it hangs elsewhere.
          for (const v of q) { expect(v.u % 1, key).toSatisfy((n: number) => n === 7 / 16 || n === 9 / 16); if (face !== 2 && face !== 3) expect(v.v - 12, key).toSatisfy((n: number) => n === 0 || n === 10 / 16); }
          continue;
        }
        if (face === 2 || face === 3) { expect([a.u - a.x, a.v - a.z, c.u - c.x, c.v - c.z], key).toEqual([0, 0, 0, 0]); continue; }
        expect(d.y, key).toBeGreaterThan(a.y);
        for (const v of q) expect([v.u - (face < 2 ? v.z : v.x), v.v - v.y], key).toEqual([0, 0]);
      }
    }
  });

  it("leans a wall torch away from its wall, and stands a floor torch upright", () => {
    const at = (state: number, high: boolean): number => { const q = quadsOf(meshOf(lab(only(10, 12, 10, state))).cutout).flat().concat(quadsOf(meshOf(lab(only(10, 12, 10, state))).opaque).flat()), ys = q.map((v) => v.y), y = high ? Math.max(...ys) : Math.min(...ys), xs = q.filter((v) => v.y === y).map((v) => v.x); return (Math.min(...xs) + Math.max(...xs)) / 2 - 10; };
    expect([at(B.torch, false), at(B.torch, true)]).toEqual([0.5, 0.5]);
    const wall = withFacing(B.torch, 0, V_WALL);
    expect(at(wall, false)).toBe(1 / 16); expect(at(wall, true)).toBe(5 / 16);
  });

  it("joins fences and walls to what stands beside them, and runs a straight wall without posts", () => {
    const row = (id: number, n: number) => { const m = meshOf(lab((x, y, z) => (y === 12 && z === 10 && x >= 10 && x < 10 + n ? id : 0))); return [m.opaque, m.cutout].flatMap(quadsOf); };
    const ends = (quads: Vertex[][]) => { const xs = quads.flat().map((v) => v.x); return [Math.min(...xs), Math.max(...xs)]; };
    expect(ends(row(B.oak_fence, 1))).toEqual([10 + 6 / 16, 10 + 10 / 16]);
    expect(ends(row(B.oak_fence, 3))).toEqual([10 + 6 / 16, 12 + 10 / 16]);
    // The middle of three walls is a plain stretch: nothing in it is as high as a post.
    const high = row(B.cobblestone_wall, 3).filter((q) => q[0].face === 2 && q[0].y === 13).map((q) => q[0].x);
    expect(high.sort((a, b) => a - b)).toEqual([10 + 4 / 16, 12 + 4 / 16]);
  });

  it("turns stairs around corners: a quarter of the step outside, three quarters inside, the same to see and to stand on", () => {
    const DX = [1, -1, 0, 0], DZ = [0, 0, 1, -1], AT = [10, 12, 10] as const, stair = (f: number, up = 0) => withFacing(B.oak_stairs, f as 0, up);
    /** Share of the cell that is full where the step is, seen, touched and by quarter: +X+Z, +X-Z, -X+Z, -X-Z. */
    const step = (near: [side: number, state: number][], f: number, up = 0) => {
      const fill = (x: number, y: number, z: number): number => (y !== 12 ? 0 : x === AT[0] && z === AT[2] ? stair(f, up) : near.find(([side]) => x === AT[0] + DX[side] && z === AT[2] + DZ[side])?.[1] ?? 0);
      const y0 = up ? 0 : 0.5, boxes = collisionBoxes(stair(f, up), linksAt(fill, ...AT, stair(f, up))), quarters = [[0.75, 0.75], [0.75, 0.25], [0.25, 0.75], [0.25, 0.25]].map(([x, z]) => +boxes.some((b) => b.y0 === y0 && b.y1 === y0 + 0.5 && x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1));
      const face = up ? 3 : 2, plane = up ? 12 : 13, seen = quadsOf(meshOf(lab(fill)).opaque).filter((q) => q[0].face === face && q[0].y === plane).reduce((a, q) => { const xs = q.map((v) => v.x), zs = q.map((v) => v.z), x0 = Math.min(...xs), z0 = Math.min(...zs); return x0 >= AT[0] && x0 < AT[0] + 1 && z0 >= AT[2] && z0 < AT[2] + 1 ? a + (Math.max(...xs) - x0) * (Math.max(...zs) - z0) : a; }, 0);
      expect(seen * 4, `what is seen, facing ${f}`).toBeCloseTo(quarters.reduce((a, b) => a + b, 0), 6); return quarters;
    };
    const side = (f: number): number[] => [[1, 1, 0, 0], [0, 0, 1, 1], [1, 0, 1, 0], [0, 1, 0, 1]][f], both = (a: number[], b: number[]) => a.map((v, i) => v & b[i]), either = (a: number[], b: number[]) => a.map((v, i) => v | b[i]);
    for (const up of [0, V_UPPER]) for (let f = 0; f < 4; f++) {
      expect(step([], f, up)).toEqual(side(f));
      for (const g of f < 2 ? [2, 3] : [0, 1]) {
        // The one before it, on its high side, turns it outward; the one behind it inward.
        expect(step([[f, stair(g, up)]], f, up), `outside ${f} ${g}`).toEqual(both(side(f), side(g)));
        expect(step([[f ^ 1, stair(g, up)]], f, up), `inside ${f} ${g}`).toEqual(either(side(f), side(g)));
        // Not for one of the other half, nor where a row goes on straight.
        expect(step([[f, stair(g, up ^ V_UPPER)]], f, up)).toEqual(side(f));
        expect(step([[f, stair(g, up)], [g ^ 1, stair(f, up)]], f, up)).toEqual(side(f)); expect(step([[f ^ 1, stair(g, up)], [g, stair(f, up)]], f, up)).toEqual(side(f));
      }
    }
  });

  it("merges snow and farmland like ground, a little higher or lower than a block", () => {
    const snow = meshOf(ground((x, y) => (y === 4 ? B.snow_layer : 0))), field = meshOf(lab((x, y) => (y < 3 ? B.dirt : y === 3 ? B.farmland : 0)));
    const [top, ...rest] = quadsOf(snow.opaque);
    expect(rest).toEqual([]);                                      // the ground under it is not drawn at all
    expect(top[0].y).toBe(4 + 2 / 16);
    expect(quadsOf(field.opaque).map((q) => q[0].y)).toEqual([3 + 15 / 16]);
  });

  it("keeps the surface visible through the gap below a ledge, including across a sloped pool", () => {
    for (const [id, level] of [[B.water, 0], [B.lava, 0], [B.water, 4]]) {
      const m = meshOf(ground((x, y, z) => {
        if (z !== 11 || x < 8 || x > 10) return 0;
        if (y === 5 && x === 10) return B.stone;
        return y === 4 ? liquidState(id, x === 10 ? level : 0) : 0;
      }));
      const tops = quadsOf(m.liquid).filter((q) => q[0].face === 2);
      // Looking along +x used to reveal the underside of the pool one block below.
      expect(tops.some((q) => q[0].x <= 10 && q[1].x >= 11)).toBe(true);
      const end = tops.flat().filter((v) => v.x === 11);
      expect(end.every((v) => v.y < 5 && v.y > 4)).toBe(true);
      if (level) expect(end[0].y).toBeLessThan(4 + 14 / 16);
    }
  });

  it("slopes flowing water between its levels", () => {
    const m = meshOf(ground((x, y, z) => (y === 4 && z >= 8 && z < 24 && x >= 8 && x < 16 ? liquidState(B.water, Math.max(0, x - 8)) : 0)));
    const tops = quadsOf(m.liquid).filter((q) => q[0].face === 2);
    expect(Math.max(...tops.flat().map((v) => v.y))).toBeCloseTo(4 + 14 / 16);
    expect(Math.min(...tops.flat().map((v) => v.y))).toBeLessThan(4.3);
  });

  it("lists faces that see the sky first and cave walls after them", () => {
    const m = meshOf(lab((x, y, z) => (y < 16 && !(y > 4 && y < 9 && x > 8 && x < 20 && z > 8 && z < 20) ? B.stone : 0)));
    expect(m.opaque.surfaceIndex).toBe(6);
    expect(m.opaque.index.length).toBe(m.opaque.quads * 6);
    expect(m.opaque.quads).toBeGreaterThan(6);
  });

  it("covers each visible block face of real land exactly once and stays inside the format", () => {
    const w = new World(7), m = w.meshRegion(-1, 0);
    let faces = 0;
    for (let y = 0; y < 128; y++) for (let z = 0; z < 32; z++) for (let x = -32; x < 0; x++) {
      const s = w.get(x, y, z), d = BLOCKS[s & 1023];
      if (s === 0 || d.shape !== "cube" || d.bucket !== "opaque") continue;
      for (const [dx, dy, dz] of NORMALS) { const o = BLOCKS[w.get(x + dx, y + dy, z + dz) & 1023]; if (o.id === 0 || o.shape !== "cube" || o.bucket !== "opaque") faces++; }
    }
    let area = 0;
    for (const q of quadsOf(m.opaque)) if (BLOCKS[q[0].state & 1023].shape === "cube") area += Math.max(q[2].u - q[0].u, 0) * (q[2].v - q[0].v);
    expect(area).toBe(faces);
    // Slopes, shading and edge masks leave little to merge outdoors; it must still never cost quads.
    expect(m.opaque.quads).toBeLessThan(faces);
    for (const b of [m.opaque, m.cutout, m.glass, m.liquid]) for (const q of quadsOf(b)) for (const v of q) if (v.x > 32 || v.z > 32 || v.y >= 128) throw new Error("vertex outside the region");
  });

  it("gives every block state boxes a body and an aiming ray can use", () => {
    const w = new World(3);
    w.load(0, 0, 1);
    const put = (state: number) => { w.setBlock(0, 100, 0, state); return w.boxesAt(0, 100, 0); };
    expect(put(B.stone)).toEqual([{ x0: 0, y0: 0, z0: 0, x1: 1, y1: 1, z1: 1 }]);
    expect(put(B.oak_slab)[0].y1).toBe(0.5);
    expect(put(makeState(B.oak_slab, V_UPPER))[0].y0).toBe(0.5);
    expect(put(withFacing(B.oak_stairs, 1))).toEqual([{ x0: 0, y0: 0, z0: 0, x1: 1, y1: 0.5, z1: 1 }, { x0: 0, y0: 0.5, z0: 0, x1: 0.5, y1: 1, z1: 1 }]);
    for (const none of [0, B.water, B.poppy, B.ladder, B.torch, B.snow_layer, B.wheat]) expect(put(none)).toEqual([]);
    expect(put(B.farmland)[0].y1).toBe(15 / 16);
    expect(put(B.cactus)).toEqual([{ x0: 1 / 16, y0: 0, z0: 1 / 16, x1: 15 / 16, y1: 1, z1: 15 / 16 }]);
    expect(put(withFacing(B.bed, 0))[0].y1).toBe(9 / 16);
    // Nobody jumps over a fence or a wall, though both look one block high.
    for (const high of [B.oak_fence, B.cobblestone_wall]) expect(Math.max(...put(high).map((b) => b.y1))).toBe(1.5);
    // A closed door blocks its side of the cell; opening it clears the way through.
    const closed = put(withFacing(B.oak_door, 0))[0], open = put(withFacing(B.oak_door, 0, V_OPEN))[0];
    expect([closed.x0, closed.z1 - closed.z0]).toEqual([13 / 16, 1]);
    expect([open.x1 - open.x0, open.z0]).toEqual([1, 13 / 16]);
    const aim = (state: number, y = 100.25) => { w.setBlock(0, 100, 0, state); return w.raycast(-3, y, 0.5, 1, 0, 0, 6); };
    expect(aim(B.stone)).toMatchObject({ x: 0, y: 100, z: 0, face: 1, distance: 3 });
    expect(aim(B.oak_slab, 100.75)).toBeNull();
    expect(aim(B.water)).toBeNull();
    expect(aim(B.poppy)!.distance).toBeCloseTo(3 + 3 / 16);
    expect(w.raycast(0.5, 103, 0.5, 0, -1, 0, 6)).toMatchObject({ face: 2, y: 100 });
  });
});
