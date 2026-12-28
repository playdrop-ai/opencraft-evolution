/** The land as one body: slopes run even, nothing goes too far, digging leaves the hill around it alone. */
import { describe, expect, it } from "vitest";
import { BLOCK } from "../src/content/blocks";
import { World } from "../src/world";
import { BODY_MOST, Body, STILL, countsOf, depthOf, goesOf, looksOf, pack } from "../src/world/body";
import { CELLS, Chunk, ChunkStore, topsOf } from "../src/world/chunks";
import type { EditStore } from "../src/world/edits";
import { LightEngine } from "../src/world/light";
import { MATTER } from "../src/world/matter";
import type { WorldRegionMesh } from "../src/world/mesher";
import { GROUND_WORDS } from "../src/world/skin";
import { Streamer } from "../src/world/streamer";

/** A lit store of chunks around region 0,0. */
function lab(fill: (x: number, y: number, z: number) => number, height = 60): ChunkStore {
  const store = new ChunkStore(), light = new LightEngine(store);
  for (let cz = -1; cz <= 2; cz++) for (let cx = -1; cx <= 2; cx++) {
    const blocks = new Uint16Array(CELLS); for (let y = 0; y < height; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) blocks[(y << 8) | (z << 4) | x] = fill(cx * 16 + x, y, cz * 16 + z);
    const c = new Chunk(cx, cz, blocks, new Uint16Array(CELLS), topsOf(blocks)); store.add(c); light.addChunk(c);
  }
  return store;
}
interface Inside { store: ChunkStore; edits: EditStore }

describe("the land as one body", () => {
  it("packs a corner and reads it again", () => {
    for (let i = 0; i < 300; i++) {
      const a = Math.sin(i * 1.7), b = Math.cos(i * 0.9), c = Math.sin(i * 0.43 + 1), l = Math.hypot(a, b, c), go = [Math.sin(i) * 0.46, Math.cos(i * 2.1) * 0.46, Math.sin(i * 3.3) * 0.46], w = pack(go[0], go[1], go[2], a, b, c, (i % 8) / 7);
      goesOf(w).forEach((v, k) => expect(Math.abs(v - go[k])).toBeLessThanOrEqual(0.04)); expect(countsOf(w)).toBeCloseTo((i % 8) / 7, 9);
      const n = looksOf(w); expect((n[0] * a + n[1] * b + n[2] * c) / l).toBeGreaterThan(0.999);
    }
    expect(depthOf(0.5)).toBeCloseTo(0, 2); expect(depthOf(0.8413)).toBeCloseTo(1.5, 1); expect(depthOf(0.1587)).toBeCloseTo(-1.5, 1);
  });

  it("is worked out only for a look that draws it, and made up for as soon as one does", () => {
    const run = (bent: boolean[]): Map<string, WorldRegionMesh>[] => {
      const got: Map<string, WorldRegionMesh>[] = [], now = new Map<string, WorldRegionMesh>(), order: string[] = [];
      const s = new Streamer((m) => { if (m.t === "region") { now.set(`${m.mesh.rx},${m.mesh.rz}`, m.mesh); order.push(`${m.mesh.rx},${m.mesh.rz}`); } });
      s.handle({ t: "form", bent: bent[0] }); s.handle({ t: "start", seed: 7, edits: null }); s.handle({ t: "focus", x: 10, z: 10, radius: 24, keep: 48, dx: 0, dz: 0 }); while (s.step()); got.push(new Map(now));
      for (const b of bent.slice(1)) { order.length = 0; s.handle({ t: "form", bent: b }); while (s.step()); got.push(new Map(now)); if (b) { expect(new Set(order).size).toBe(order.length); expect(order[0]).toBe("0,0"); } else expect(order).toEqual([]); }
      return got;
    };
    const [whole] = run([true]), [flat, later, still] = run([false, true, false]);
    expect(flat.size).toBe(whole.size); let moved = 0;
    for (const [key, a] of whole) {
      const b = flat.get(key)!, c = later.get(key)!; expect(c.skin.ground).toEqual(a.skin.ground); expect(c.skin.plants).toEqual(a.skin.plants); expect(still.get(key)).toBe(c);
      for (const part of ["opaque", "cutout", "glass", "liquid"] as const) expect(b[part].data).toEqual(a[part].data);
      expect(b.skin.ground.length).toBe(a.skin.ground.length);
      for (let i = 0; i < b.skin.ground.length; i += GROUND_WORDS) for (let k = 8; k < 12; k++) { expect(b.skin.ground[i + k]).toBe(STILL); if (a.skin.ground[i + k] !== STILL) moved++; }
    }
    expect(moved).toBeGreaterThan(1000);
  });

  it("turns even stairs of earth into an even slope, and leaves level ground level", () => {
    for (const run of [1, 2, 3]) {
      const body = new Body(); body.begin(lab((x, y) => (y <= 14 + Math.floor((x + 32) / run) * (run === 1 ? 0.5 : 1) ? BLOCK.dirt : 0)), null, 0, 0, 58); const rest: number[] = [];
      for (let x = 6; x < 26; x++) for (let z = 4; z < 28; z += 3) {
        const top = Math.floor(14 + Math.floor((x + 32) / run) * (run === 1 ? 0.5 : 1)) + 1, w = body.corner(x, top, z), g = goesOf(w); expect(countsOf(w)).toBe(1);
        const slope = run === 1 ? 0.5 : 1 / run; rest.push(top + g[1] - (x + g[0]) * slope);
      }
      const mean = rest.reduce((a, b) => a + b, 0) / rest.length; for (const v of rest) expect(Math.abs(v - mean)).toBeLessThan(0.42);
      const spread = Math.sqrt(rest.reduce((a, b) => a + (b - mean) ** 2, 0) / rest.length); expect(spread).toBeLessThan(0.2);
    }
    const flat = new Body(); flat.begin(lab((_x, y) => (y < 20 ? BLOCK.dirt : 0)), null, 0, 0, 20);
    for (let x = 0; x <= 32; x++) { const w = flat.corner(x, 20, 9), g = goesOf(w); expect(countsOf(w)).toBe(1); expect(Math.hypot(...g)).toBeLessThan(0.16); expect(looksOf(w)[1]).toBeGreaterThan(0.98); }
  });

  it("moves no corner farther than half a block, holds still beside what was built, and agrees across regions", () => {
    const world = new World(7), a = new Body(), b = new Body(), { store, edits } = world as unknown as Inside; world.load(32, 16, 4);
    let y0 = 120; while (!MATTER[world.get(30, y0, 16) & 1023]) y0--;
    for (let y = y0 + 1; y < y0 + 4; y++) world.setBlock(30, y, 16, BLOCK.oak_planks);
    a.begin(store, edits, 0, 0, 110); b.begin(store, edits, 1, 0, 110); let moved = 0;
    for (let y = 1; y < 110; y++) for (let z = 0; z <= 32; z++) {
      const p = a.corner(32, y, z); expect(p).toBe(b.corner(0, y, z));
      for (const x of [0, 7, 15, 30, 32]) { const g = goesOf(a.corner(x, y, z)); if (Math.hypot(...g) > 0.05) moved++; for (const v of g) expect(Math.abs(v)).toBeLessThanOrEqual(BODY_MOST); }
    }
    expect(moved).toBeGreaterThan(200); expect(countsOf(a.corner(30, y0 + 1, 16))).toBe(0); expect(countsOf(a.corner(31, y0 + 1, 17))).toBe(0);
  });

  it("a hole does not dent the hill around it, and what is kept between two builds is right", () => {
    const world = new World(7), kept = new Body(), fresh = new Body(), { store, edits } = world as unknown as Inside; world.load(16, 16, 4);
    let y0 = 120; while (!MATTER[world.get(16, y0, 16) & 1023]) y0--;
    kept.begin(store, edits, 0, 0, 100); const before = new Map<string, number>(), at = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((k) => [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [0, 1, 2, 3, 4, 5, 6, 7].map((j) => [12 + i, y0 - 4 + k, 12 + j])));
    for (const [x, y, z] of at) before.set(`${x},${y},${z}`, kept.corner(x, y, z));
    world.setBlock(16, y0, 16, 0); world.setBlock(16, y0 - 1, 16, 0);
    kept.begin(store, edits, 0, 0, 100); fresh.begin(store, edits, 0, 0, 100); expect(kept.tally).toEqual({ begun: 2, kept: 1 });
    for (const [x, y, z] of at) { const w = kept.corner(x, y, z); expect(w).toBe(fresh.corner(x, y, z)); if (Math.max(Math.abs(x - 16.5), Math.abs(z - 16.5)) > 2) expect(goesOf(w)).toEqual(goesOf(before.get(`${x},${y},${z}`)!)); }
    for (const [x, z] of [[16, 16], [17, 16], [16, 17], [17, 17]]) expect(countsOf(kept.corner(x, y0, z))).toBe(0);
  });

  it("the skin carries it for lit ground only, and a side has the corners of its neighbours", () => {
    const world = new World(7); world.load(16, 16, 4); const { skin } = world.meshRegion(0, 0), corners = new Map<string, number>(); let whole = 0, dark = 0;
    for (let i = 0; i < skin.ground.length; i += GROUND_WORDS) {
      const w = skin.ground[i], cell = [w & 31, (w >>> 10) & 255, (w >>> 5) & 31], f = (w >>> 18) & 7, axis = f >> 1, up = f & 1 ? 0 : 1;
      [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], k) => {
        const p = cell.map((c, j) => c + (j === axis ? up : axis === 0 ? (j === 2 ? u : v) : axis === 1 ? (j === 0 ? u : v) : j === 0 ? u : v)), key = p.join(), word = skin.ground[i + 8 + k];
        if (countsOf(word) > 0) { if (i < skin.open * GROUND_WORDS) whole++; const had = corners.get(key); if (had !== undefined) expect(word, key).toBe(had); corners.set(key, word); } else if (i >= skin.open * GROUND_WORDS) dark++;
      });
    }
    expect(whole).toBeGreaterThan(3000); expect(dark).toBeGreaterThan(1000);
  });
});
