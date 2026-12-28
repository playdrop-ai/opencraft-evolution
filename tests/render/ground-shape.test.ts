/** What the shaped ground of the Real look promises: no crack, never far from the true cubes, crisp where something was built. */
import { describe, expect, it } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { Footing } from "../../src/render/styles/real/ground/footing";
import { CUT, WHOLE, hillsAt, shapeAt } from "../../src/render/styles/real/ground/shape";
import { World } from "../../src/world";
import { MATTER } from "../../src/world/matter";
import { GROUND_WORDS, HERE } from "../../src/world/skin";

// A corner of four regions in open land, away from what stands at the start of the game.
const world = new World(7), X = 96, Z = 96;
world.load(X, Z, 4);
// Something built, a pit, a pillar and a loose stair, all close to a border of regions.
const top = (x: number, z: number): number => { let y = 120; while (!MATTER[world.get(x, y, z) & 1023]) y--; return y; };
const plank = BLOCK.oak_planks, y0 = top(X + 2, Z + 6);
for (let dx = 0; dx < 3; dx++) for (let dy = 0; dy < 2; dy++) world.setBlock(X + 1 + dx, y0 + dy, Z + 6, plank);
// Level ground beside them.
for (let dx = 0; dx < 3; dx++) for (let dy = -2; dy < 4; dy++) world.setBlock(X + 1 + dx, y0 + dy, Z + 7, dy > 0 ? 0 : BLOCK.dirt);
for (let dy = 0; dy < 3; dy++) world.setBlock(X, top(X, Z + 1), Z + 1, 0);
const y1 = top(X - 3, Z - 2); for (let dy = 1; dy < 4; dy++) world.setBlock(X - 3, y1 + dy, Z - 2, BLOCK.stone);
const regions = [[3, 3], [2, 3], [3, 2], [2, 2]].map(([rx, rz]) => ({ rx, rz, skin: world.meshRegion(rx, rz).skin }));
const NORMAL = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

describe("the shape of the ground", () => {
  it("hills are smooth, repeatable and know their slope", () => {
    for (let i = 0; i < 200; i++) {
      const p = [i * 1.37 - 90, i * 0.61 - 20, 300 - i * 2.13], e = 1e-4, h = hillsAt(p[0], p[1], p[2]);
      expect(h[3]).toBeGreaterThanOrEqual(0); expect(h[3]).toBeLessThanOrEqual(1);
      expect((hillsAt(p[0] + e, p[1], p[2])[3] - h[3]) / e).toBeCloseTo(h[0], 1); expect((hillsAt(p[0], p[1] + e, p[2])[3] - h[3]) / e).toBeCloseTo(h[1], 1);
    }
  });

  for (const form of [0, 1]) it(`${form ? "grown land" : "cut blocks"}: sides that meet agree, also across regions, and stay near the cubes`, () => {
    const seen = new Map<string, number[]>(), most = form ? WHOLE : CUT, rows = [0, 0.125, 0.5, 0.875, 1]; let shared = 0, moved = 0, points = 0;
    for (const { rx, rz, skin } of regions) for (let i = 0; i < skin.open * GROUND_WORDS; i += GROUND_WORDS) {
      const w = skin.ground[i], cx = rx * 32 + (w & 31), cz = rz * 32 + ((w >>> 5) & 31);
      if (Math.abs(cx - X) > 12 || Math.abs(cz - Z) > 12) continue;
      const cell = [cx, (w >>> 10) & 255, cz], face = (w >>> 18) & 7, n = NORMAL[face], axis = face >> 1;
      for (const s of rows) for (const r of rows) {
        const flat = cell.map((c, k) => c + Math.max(n[k], 0) + (axis === 0 ? [0, r, s] : axis === 1 ? [s, 0, r] : [s, r, 0])[k]);
        const { place, out } = shapeAt(skin.ground, i, rx * 32, rz * 32, s, r, form), d = place.map((p, k) => p - flat[k]); points++;
        for (const x of d) expect(Math.abs(x)).toBeLessThanOrEqual(most + 1e-6);
        if (form === 0) for (let i = 0; i < 3; i++) {
          expect(place[i]).toBeGreaterThanOrEqual(cell[i] - 1e-6);
          expect(place[i]).toBeLessThanOrEqual(cell[i] + 1 + 1e-6);
        }
        expect(Math.hypot(...out)).toBeCloseTo(1, 5);
        if (Math.hypot(...d) > 0.01) moved++;
        if (![0, 1].includes(s) && ![0, 1].includes(r)) continue;
        // Only sides of the same body of ground share a point: where two blocks touch along an edge, each has its own.
        const key = flat.map((x) => x.toFixed(4)).join(), had = seen.get(key);
        if (!had) { seen.set(key, place); continue; }
        shared++; for (let k = 0; k < 3; k++) expect(place[k], `${key} side ${face}`).toBeCloseTo(had[k], 5);
      }
    }
    expect(shared).toBeGreaterThan(4000); expect(moved / points).toBeGreaterThan(form ? 0.6 : 0.2);
  });

  it("never leaves a cell or tears an edge in any arrangement of the eight blocks around a vertex", () => {
    const offsets = Array.from({ length: 8 }, (_, i) => [i & 1, (i >> 1) & 1, (i >> 2) & 1]);
    let vertices = 0, worn = 0;
    for (let mask = 1; mask < 255; mask++) {
      const seen = new Map<string, number[]>();
      for (const [i, cell] of offsets.entries()) {
        if (!(mask & (1 << i))) continue;
        const words = new Uint32Array(GROUND_WORDS);
        words[5] = 0x77777777;
        for (const [j, other] of offsets.entries()) if (mask & (1 << j)) {
          const [x, y, z] = other.map((a, k) => a - cell[k]);
          words[4] |= 1 << (13 + x + y * 3 + z * 9);
        }
        for (let axis = 0; axis < 3; axis++) {
          if (mask & (1 << (i ^ (1 << axis)))) continue;
          const face = axis * 2 + cell[axis];
          words[0] = HERE | cell[0] | (cell[2] << 5) | (cell[1] << 10) | (face << 18);
          const u = axis === 0 ? 2 : 0, v = axis === 1 ? 2 : 1;
          for (const [a, b] of [[0, 0], [0, 0.03125], [0.03125, 0], [0.5, 0], [0, 0.5]]) {
            const s = cell[u] ? a : 1 - a, r = cell[v] ? b : 1 - b;
            const flat = [1, 1, 1]; flat[u] = cell[u] + s; flat[v] = cell[v] + r;
            const { place } = shapeAt(words, 0, 0, 0, s, r, 0);
            const key = flat.join(), had = seen.get(key);
            for (let k = 0; k < 3; k++) {
              if (place[k] < cell[k] - 1e-6 || place[k] > cell[k] + 1 + 1e-6) throw new Error(`Outside mask ${mask}, face ${face} at ${key}`);
              if (had && Math.abs(place[k] - had[k]) > 1e-6) throw new Error(`Crack in mask ${mask}, face ${face} at ${key}`);
              if (Math.abs(place[k] - flat[k]) > 0.01) worn++;
            }
            seen.set(key, place); vertices++;
          }
        }
      }
    }
    expect(vertices).toBeGreaterThan(7_000); expect(worn).toBeGreaterThan(500);
  });

  it("feet stand on the ground that is drawn: walking up a hill in steps of a block, they rise without a jump", () => {
    const feet = new Footing({ stamp: 1, land: () => regions.map(({ rx, rz, skin }) => ({ key: `${rx},${rz}`, x: rx * 32, z: rz * 32, minY: 0, maxY: 256, version: 1, skin })) }), jumps: number[] = [], steps: number[] = [];
    for (let line = -20; line < 20; line += 3) {
      let was = 0, flat = 0;
      for (let k = 0; k < 160; k++) {
        const x = X - 20 + k / 4 + 0.05, z = Z + line + 0.4, y = top(Math.floor(x), Math.floor(z)) + 1, on = y + feet.under(x, y, z, 1);
        expect(Math.abs(on - y)).toBeLessThanOrEqual(WHOLE);
        if (k && Math.abs(y - flat) === 1) { steps.push(1); jumps.push(Math.abs(on - was)); }
        was = on; flat = y;
      }
    }
    // Where something was built or dug the step stays one.
    jumps.sort((a, b) => a - b); expect(steps.length).toBeGreaterThan(40); expect(jumps[jumps.length >> 1]).toBeLessThan(0.45);
    // In the air nothing is moved, and over no ground at all neither.
    const x = X + 8.5, z = Z + 8.5, y = top(X + 8, Z + 8) + 1; expect(feet.under(x, y + 1, z, 1)).toBe(0); expect(feet.under(5000, 40, 5000, 1)).toBe(0);
  });

  it("the shore reaches down to the water, and dips under it only where it laps out over it", () => {
    const far = new World(7); far.load(32, 0, 5); let wet = 0, lapped = 0, sunk = 0; const regions = [[1, -1], [1, 0], [0, 0]].map(([rx, rz]) => ({ rx, rz, skin: far.meshRegion(rx, rz).skin }));
    for (const { rx, rz, skin: s } of regions) for (let i = 0; i < s.open * GROUND_WORDS; i += GROUND_WORDS) {
      if (((s.ground[i] >>> 18) & 7) !== 2 || !(s.ground[i + 5] & 0x88888888)) continue;
      const x = rx * 32 + (s.ground[i] & 31), z = rz * 32 + ((s.ground[i] >>> 5) & 31), top = ((s.ground[i] >>> 10) & 255) + 1;
      for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const p = shapeAt(s.ground, i, rx * 32, rz * 32, a, b, 1).place, c = (a + 2 + b * 4) * 4; if (!((s.ground[i + 5] >>> c) & 8)) continue;
        wet++; const outside = Math.max(x - p[0], p[0] - x - 1, z - p[2], p[2] - z - 1); if (outside > 0.1) lapped++;
        expect(p[1]).toBeGreaterThanOrEqual(top - 0.3);
        // Water ends with its square. Whatever of the land lies lower than the water has to lie out there.
        if (p[1] < top - 0.125) { sunk++; expect(outside, `corner ${p}`).toBeGreaterThan(0.03); }
      }
    }
    expect(wet).toBeGreaterThan(20); expect(lapped / wet).toBeGreaterThan(0.4); expect(sunk / wet).toBeGreaterThan(0.4);
  });

  it("wears exposed rock more at the edge than at the centre with visible local variation", () => {
    const rock = new Uint32Array(GROUND_WORDS);
    rock[0] = HERE | (21 << 10) | (2 << 18);
    rock[4] = 1 << 13; rock[5] = 0x66666666; rock[7] = 0xffff << 10;
    const y = (x: number, u: number) => 22 - shapeAt(rock, 0, x, 0, u, 0.5, 0).place[1];
    const cuts = Array.from({ length: 64 }, (_, x) => y(x, 0));
    expect(Math.max(...cuts)).toBeGreaterThan(0.09);
    expect(Math.max(...cuts) - Math.min(...cuts)).toBeGreaterThan(0.055);
    expect(Math.max(...cuts)).toBeLessThanOrEqual(0.145001);
    for (let x = 0; x < 64; x++) expect(y(x, 0.5)).toBeLessThan(0.036);
  });

  it("a block next to planks keeps its plain edge there", () => {
    const { skin } = regions[0]; let looked = 0;
    for (let i = 0; i < skin.ground.length; i += GROUND_WORDS) {
      const w = skin.ground[i], x = w & 31, z = (w >>> 5) & 31, y = (w >>> 10) & 255, face = (w >>> 18) & 7;
      if (face !== 2 || z !== 7 || x !== 2 || Math.abs(y - y0) > 1) continue;
      looked++;
      for (const s of [0, 0.5, 1]) { const { place } = shapeAt(skin.ground, i, X, Z, s, 0, 1); [X + x + s, y + 1, Z + z].forEach((v, k) => expect(place[k]).toBeCloseTo(v, 9)); }
    }
    expect(looked).toBeGreaterThan(0);
  });
});
