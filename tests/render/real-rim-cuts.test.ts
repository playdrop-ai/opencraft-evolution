/** What time takes from a block in Real (`rim-cuts.ts`): only ever away, never a crack, the same on the graphics card as in plain numbers. */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import { describe, expect, it } from "vitest";
import { RIM_CUT, cutRim, cutRimAt } from "../../src/render/styles/real/rim-cuts";
import { shaderText } from "./shader-text";
import { CpuCompute } from "./wgsl-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
type V3 = [number, number, number];
/** Rows of the finest net of the ground. */
const ROWS = [0, 3, 7, 18, 32, 46, 57, 61, 64].map((x) => x / 64);
const NORMAL = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;
const roll = (seed: number): (() => number) => { let s = seed >>> 0; return () => { s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0; const t = Math.imul(s ^ (s >>> 13), 3266489917) >>> 0; return ((t ^ (t >>> 16)) >>> 0) / 4294967296; }; };

/** A small piece of land: which cells are full, and how worn, how brittle and how wet each lattice corner is. */
interface Land { full(x: number, y: number, z: number): boolean; soft(x: number, y: number, z: number): number; split(x: number, y: number, z: number): number; wet?(x: number, y: number, z: number): number }
interface Point { cell: V3; inside: V3; axis: number; sign: number; full: number; soft: number; split: number; beds: number; wet: number; flat: V3 }
/** A point of a side, with everything the record of that side would tell about it. */
function pointOf(land: Land, cell: V3, face: number, s: number, r: number): Point {
  const n = NORMAL[face], axis = face >> 1, inside = n.map((v, k) => (k === axis ? Math.max(v, 0) : k === (axis === 0 ? 2 : 0) ? s : r)) as V3; let full = 0;
  for (let i = 0; i < 27; i++) if (land.full(cell[0] + (i % 3) - 1, cell[1] + (Math.floor(i / 3) % 3) - 1, cell[2] + Math.floor(i / 9) - 1)) full |= 1 << i;
  const at = (f: (x: number, y: number, z: number) => number): number => { let sum = 0; for (let c = 0; c < 8; c++) { const o = [c & 1, (c >> 1) & 1, c >> 2], w = o.reduce((a, q, k) => a * (q ? inside[k] : 1 - inside[k]), 1); if (w) sum += w * f(cell[0] + o[0], cell[1] + o[1], cell[2] + o[2]); } return sum; };
  return { cell, inside, axis, sign: n[axis], full, soft: at(land.soft), split: at(land.split), beds: at((x, y, z) => +(land.split(x, y, z) === MATTERS.sandstone)), wet: land.wet ? at(land.wet) : 0, flat: cell.map((c, k) => c + inside[k]) as V3 };
}
function* sidesOf(land: Land, from: V3, size: number): Generator<[V3, number]> { for (let i = 0; i < size ** 3; i++) { const c: V3 = [from[0] + (i % size), from[1] + (Math.floor(i / size) % size), from[2] + Math.floor(i / size ** 2)]; if (land.full(...c)) for (let f = 0; f < 6; f++) if (!land.full(c[0] + NORMAL[f][0], c[1] + NORMAL[f][1], c[2] + NORMAL[f][2])) yield [c, f]; } }
const MATTERS = { sand: 0, soil: 1 / 3, sandstone: 2 / 3, rock: 1 } as const, even = (split: number, soft = 1): Pick<Land, "soft" | "split"> => ({ soft: () => soft, split: () => split });
/** Land with no order at all: every second cell or so, another wear at every corner. */
function wild(seed: number, density: number): Land { const pick = (k: number) => (x: number, y: number, z: number): number => roll(Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791) ^ Math.imul(seed * 8 + k, 2654435761))(), a = pick(0), b = pick(1), c = pick(2), d = pick(3); return { full: (x, y, z) => a(x, y, z) < density, soft: (x, y, z) => Math.floor(b(x, y, z) * 8) / 7, split: (x, y, z) => Math.floor(c(x, y, z) * 4) / 3, wet: (x, y, z) => +(d(x, y, z) < 0.15) }; }

/** Every point of every open side: stays in its block, moves only inward, and meets the same point of every other side. */
function check(land: Land, from: V3, size: number, rows: readonly number[]): { points: number; shared: number; moved: number; most: number } {
  const seen = new Map<string, { by: V3; who: string }>(), got = { points: 0, shared: 0, moved: 0, most: 0 };
  for (const [cell, face] of sidesOf(land, from, size)) for (const s of rows) for (const r of rows) {
    const p = pointOf(land, cell, face, s, r), { move, out } = cutRimAt(p), who = `side ${face} of ${cell} at ${s}, ${r}`; got.points++;
    for (let k = 0; k < 3; k++) {
      const at = p.inside[k] + move[k], mid = p.inside[k] - 0.5;
      if (!(at >= 0 && at <= 1)) throw new Error(`Outside of its block: ${who}`);
      if (!(Math.abs(move[k]) <= RIM_CUT) || move[k] * mid > 1e-12) throw new Error(`Moved ${move} away from the middle or too far: ${who}`);
      got.most = Math.max(got.most, Math.abs(move[k]));
    }
    // Where a piece breaks off most steeply 0.13 is left.
    if (Math.abs(Math.hypot(...out) - 1) > 1e-9 || out[p.axis] * p.sign < 0.1) throw new Error(`The way out turns away from its side (${out}): ${who}`);
    if (Math.hypot(...move) > 0.004) got.moved++;
    const key = p.flat.map((x, k) => (x - from[k]).toFixed(5)).join(), had = seen.get(key);
    if (had) { got.shared++; if (move.some((x, k) => Math.abs(x - had.by[k]) > 1e-9)) throw new Error(`Crack between ${who} (${move}) and ${had.who} (${had.by})`); } else seen.set(key, { by: move, who });
  }
  return got;
}

describe("what time takes from a block", () => {
  it("keeps every point in its block and every seam shut, in all arrangements of eight blocks and all matters", () => {
    let shared = 0, moved = 0, most = 0;
    for (let mask = 1; mask < 255; mask++) for (const [i, split] of Object.values(MATTERS).entries()) {
      const from: V3 = (mask + i) % 2 ? [mask * 3, 40 + i, -mask] : [-1000003 - mask, 7, 2000001 + i], got = check({ full: (x, y, z) => { const o = [x - from[0], y - from[1], z - from[2]]; return o.every((q) => q === 0 || q === 1) && ((mask >> (o[0] + o[1] * 2 + o[2] * 4)) & 1) === 1; }, ...even(split) }, from, 2, [0, 3 / 64, 18 / 64, 0.5, 57 / 64, 1]);
      shared += got.shared; moved += got.moved; most = Math.max(most, got.most);
    }
    expect(shared).toBeGreaterThan(100_000); expect(moved).toBeGreaterThan(100_000); expect(most).toBeGreaterThan(0.1);
  });
  it("does so in land without any order, where every corner is worn another way", () => {
    for (let seed = 0; seed < 12; seed++) { const got = check(wild(seed, [0.25, 0.5, 0.75][seed % 3]), seed % 2 ? [-3, 20, 900] : [1048571, 3, -1048580], 6, ROWS); expect(got.shared).toBeGreaterThan(1000); }
  });
  it("knows only the blocks next to it: an edit moves nothing two blocks away", () => {
    const land = wild(5, 0.5), at: V3 = [3, 3, 3], dug: Land = { ...land, full: (x, y, z) => (x === at[0] && y === at[1] && z === at[2] ? !land.full(x, y, z) : land.full(x, y, z)) }; let same = 0;
    for (const [cell, face] of sidesOf(land, [0, 0, 0], 7)) { if (Math.max(...cell.map((c, k) => Math.abs(c - at[k]))) < 2) continue; for (const [s, r] of [[0, 0.3], [0.1, 0.9], [1, 1]]) { expect(cutRimAt(pointOf(dug, cell, face, s, r)).move).toEqual(cutRimAt(pointOf(land, cell, face, s, r)).move); same++; } }
    expect(same).toBeGreaterThan(500); check(dug, [0, 0, 0], 7, ROWS);
  });
  it("folds no side over, in the nets of 8 and of 4 cells, and has no jump where a row of points slides onto an edge", () => {
    // Seen from the front, no triangle of a side may turn its back: that would be a fin. How wide such a lip is, in metres: `lip` anywhere, `broken` where a corner of a block stands free on all sides and three cuts meet.
    let lips = 0, lip = 0, broken = 0, where = "", triangles = 0, jump = 0, leaps = "";
    const lands: [Land, V3, number][] = [...Object.values(MATTERS).flatMap((split, i): [Land, V3, number][] => [
      [{ full: (x, _y, z) => x <= 0 && z <= 0, ...even(split) }, [0, i * 40, 0], 12], [{ full: (_x, y, z) => y <= 0 && z <= 0, ...even(split) }, [i * 40, 0, 0], 12], [{ full: (x, y, z) => ((x * 3 + y * 5 + z * 7) & 7) === 0, ...even(split) }, [i * 40, 10, -20], 6]]), ...[1, 2, 3, 4].map((seed): [Land, V3, number] => [wild(seed, 0.5), [seed * 50, 20, -seed], 5])];
    for (const [land, from, size] of lands) for (const [cell, face] of sidesOf(land, from, size)) {
      const axis = face >> 1, [a, b] = axis === 0 ? [2, 1] : axis === 1 ? [0, 2] : [0, 1], at = (s: number, r: number): V3 => { const p = pointOf(land, cell, face, s, r), { move } = cutRimAt(p); return p.inside.map((x, k) => x + move[k]) as V3; };
      for (const rows of [ROWS, [0, 7, 32, 57, 64].map((x) => x / 64)]) {
        const p = rows.map((r) => rows.map((s) => at(s, r))), n = rows.length;
        for (let j = 0; j + 1 < n; j++) for (let i = 0; i + 1 < n; i++) {
          const [q00, q10, q11, q01] = [p[j][i], p[j][i + 1], p[j + 1][i + 1], p[j + 1][i]], same = (i < (n - 1) / 2) === (j < (n - 1) / 2);
          for (const [q, r, t] of same ? [[q00, q10, q11], [q00, q11, q01]] : [[q00, q10, q01], [q10, q11, q01]]) { const area = ((r[a] - q[a]) * (t[b] - q[b]) - (r[b] - q[b]) * (t[a] - q[a])) / 2; triangles++; if (area > -1e-9) continue;
            const wide = (-2 * area) / Math.max(...[[q, r], [r, t], [t, q]].map(([x, y]) => Math.hypot(x[a] - y[a], x[b] - y[b]))), way = [0, 0, 0].map((_, k) => (k === axis ? NORMAL[face][k] : (k === a ? rows[i] + rows[i + 1] : rows[j] + rows[j + 1]) > 1 ? 1 : -1)), open = [1, 2, 3, 4, 5, 6, 7].every((c) => !land.full(...(cell.map((x, k) => x + ((c >> k) & 1) * way[k]) as V3)));
            if (wide > 0.002) lips++; if (open) broken = Math.max(broken, wide); else if (wide > lip) { lip = wide; where = `side ${face} of ${cell} at ${rows[i]}, ${rows[j]} of ${n} rows, split ${land.split(...cell)}`; }
          }
        }
      }
      // At the edges, and wherever the sum changes its way: 0.115 from a wall, 0.42 from an edge, in the middle.
      for (const [x, y] of [[0, 1e-4], [1, 1 - 1e-4], ...[0.115, 0.42, 0.5, 0.58, 0.885].map((x) => [x - 5e-5, x + 5e-5])]) for (const [s, r, s2, r2] of [[x, 0.3, y, 0.3], [x, 0.94, y, 0.94], [0.4, x, 0.4, y], [0.03, x, 0.03, y]]) { const x = at(s, r), y = at(s2, r2), d = Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); if (d > jump) { jump = d; leaps = `side ${face} of ${cell} at ${s}, ${r}, split ${land.split(...cell)}`; } }
    }
    expect(triangles).toBeGreaterThan(100_000); expect(jump, leaps).toBeLessThan(0.002); expect(lip, where).toBeLessThan(0.002); expect(broken).toBeLessThan(0.015); expect(lips / triangles).toBeLessThan(5e-4);
  });
  it("leaves alone what was made by hand, and hardly touches the open side of a cut block", () => {
    const one = { full: (x: number, y: number, z: number) => !x && !y && !z };
    for (const split of Object.values(MATTERS)) for (const s of ROWS) for (const r of ROWS) for (let face = 0; face < 6; face++) {
      expect(Math.hypot(...cutRimAt(pointOf({ ...one, ...even(split, 0) }, [0, 0, 0], face, s, r)).move)).toBe(0);
      if (split && Math.min(s, r, 1 - s, 1 - r) > 0.45) expect(Math.hypot(...cutRimAt(pointOf({ ...one, ...even(split) }, [0, 0, 0], face, s, r)).move)).toBeLessThan(0.07);
    }
  });

  it("breaks each matter in its own way, and no two pieces alike", () => {
    // A long ledge: how much its upper edge has lost, every eighth of a block, and how far its wall steps back.
    const lost = (split: number): number[] => Array.from({ length: 512 }, (_, i) => { const x = i / 8, c = Math.floor(x), p = pointOf({ full: (_x, y, z) => y <= 0 && z <= 0, ...even(split) }, [c, 0, 0], 4, x - c, 1), { move } = cutRimAt(p); return Math.hypot(...move); });
    const wall = (split: number): number[] => Array.from({ length: 256 }, (_, i) => -cutRimAt(pointOf({ full: (_x, _y, z) => z <= 0, ...even(split) }, [3, Math.floor(i / 8), 0], 4, 0.4, (i % 8) / 8)).move[2]);
    const mean = (a: number[]): number => a.reduce((s, x) => s + x, 0) / a.length, rough = (a: number[]): number => Math.sqrt(mean(a.map((x) => (x - mean(a)) ** 2))), sand = lost(MATTERS.sand), rock = lost(MATTERS.rock);
    // Rock keeps some of its edge sharp and loses pieces elsewhere. Sand gives way everywhere, evenly, and still is a block and no cushion.
    expect(Math.max(...sand)).toBeLessThan(0.085); expect(Math.min(...rock)).toBeLessThan(0.01); expect(Math.max(...rock)).toBeGreaterThan(0.11); expect(Math.min(...sand)).toBeGreaterThan(0.03); expect(rough(rock)).toBeGreaterThan(rough(sand) * 2);
    // No block repeats its neighbour.
    let alike = 0; for (let c = 1; c < 64; c++) if (Math.max(...Array.from({ length: 8 }, (_, k) => Math.abs(rock[c * 8 + k] - rock[c * 8 - 8 + k]))) < 0.004) alike++; expect(alike).toBeLessThan(4);
    // Sandstone lies in beds: its walls step back farther than soil's, and tops stay level away from every edge.
    expect(rough(wall(MATTERS.sandstone))).toBeGreaterThan(rough(wall(MATTERS.soil)) * 1.5);
    for (const split of Object.values(MATTERS)) for (const s of [0.4, 0.5, 0.6]) expect(cutRimAt(pointOf({ full: (_x, y) => y <= 0, ...even(split) }, [5, 0, 9], 2, s, 0.5)).move.every((v) => Math.abs(v) < 1e-12)).toBe(true);
  });
  it("tells only the sides at a corner that they meet at the foot of a wall, and lays only sandstone in beds", () => {
    const at = (cells: V3[], cell: V3, face: number, s: number, r: number, split: (x: number, y: number, z: number) => number = () => 1) => cutRimAt(pointOf({ full: (x, y, z) => cells.some((c) => c[0] === x && c[1] === y && c[2] === z), soft: () => 1, split }, cell, face, s, r));
    // Floor and wall: both know it. The top of a step whose edge ends at another block: it does not, nor does a wall with a higher block at its side.
    const foot: V3[] = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1]]; expect(at(foot, [0, 0, 0], 2, 1, 0.5).bend).toBe(1); expect(at(foot, [1, 1, 0], 1, 0.5, 0).bend).toBe(1);
    expect(at([[0, 0, 0], [0, 0, 1], [1, 0, 1]], [0, 0, 0], 2, 1, 1).bend).toBeLessThanOrEqual(0); expect(at([[0, 0, 0], [0, 0, 1], [0, 1, 1]], [0, 0, 0], 0, 1, 1).bend).toBeLessThanOrEqual(0);
    // A wall of soil on rock passes from 1/3 to 1 without a bed, a wall of sandstone has some.
    const deepest = (split: (x: number, y: number, z: number) => number): number => { let most = 0; for (let x = 0; x < 20; x++) for (let k = 0; k <= 16; k++) most = Math.max(most, -at([-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j): V3 => [x + i, j, 0])), [x, 0, 0], 4, 0.5, k / 16, split).move[2]); return most; };
    expect(deepest((_x, y) => (y > 0 ? 1 / 3 : 1))).toBeLessThan(0.038); expect(deepest(() => 2 / 3)).toBeGreaterThan(0.06);
  });
  it("tells the light the slope of bowls and beds that is there", () => {
    for (const split of Object.values(MATTERS)) {
      const wall = (x: number, y: number) => { const cx = Math.floor(x), cy = Math.floor(y); return cutRimAt(pointOf({ full: (_x, _y, z) => z <= 0, ...even(split) }, [cx, cy, 0], 4, x - cx, y - cy)); }, e = 1e-4; let wrong = 0, points = 0;
      for (let x = 0; x < 12; x += 1 / 16) for (let y = 0; y < 12; y += 0.043) {
        // Where a bowl or a bed ends the slope jumps. Everywhere else the way out is that of the drawn side.
        if (Math.min(x % 1, 1 - (x % 1), y % 1, 1 - (y % 1)) < 2 * e) continue; const { out } = wall(x, y), gx = (wall(x + e, y).move[2] - wall(x - e, y).move[2]) / (2 * e), gy = (wall(x, y + e).move[2] - wall(x, y - e).move[2]) / (2 * e), l = Math.hypot(gx, gy, 1); points++; if (Math.hypot(out[0] + gx / l, out[1] + gy / l, out[2] - 1 / l) > 0.02) wrong++;
      }
      expect(points).toBeGreaterThan(25_000); expect(wrong / points, `split ${split}`).toBeLessThan(0.02);
    }
  });
  it("is deepest at a row of points that every net has, so that the coarse nets of the shadows do not stand out in front of a chip", () => {
    // Along a ledge of rock: where a chip has its deepest place, and how much of it the net of 4 cells has not.
    const cast = [0, 7, 32, 57, 64].map((x) => x / 64), lost = (x: number): number => { const c = Math.min(199, Math.floor(x)), { move } = cutRimAt(pointOf({ full: (_x, y, z) => y <= 0 && z <= 0, ...even(MATTERS.rock) }, [c, 0, 0], 4, x - c, 1)); return Math.hypot(move[1], move[2]); };
    let deep = 0, astray = 0, proud = 0; for (let c = 0; c < 200; c++) for (let i = 0; i + 1 < cast.length; i++) { const [a, b] = [lost(c + cast[i]), lost(c + cast[i + 1])]; for (let k = 1; k < 16; k++) { const s = k / 16, d = lost(c + cast[i] + (cast[i + 1] - cast[i]) * s); if (d < 0.05) continue; deep++; const over = d - (a * (1 - s) + b * s); if (over > 0.02) astray++; proud = Math.max(proud, over); } }
    // With chips that are deepest anywhere it was one deep place in four.
    expect(deep).toBeGreaterThan(1000); expect(astray / deep).toBeLessThan(0.06); expect(proud).toBeLessThan(0.065);
  });
  it("lights a facet about as wide as it is, in the nets of 8 and of 4 cells", () => {
    // The top of a long ledge, which is level but for its edge. Between two rows of points the way out is a mean of theirs: a row that looks like the facet although it lies at its very end would tilt the level ground as far as the next row.
    const degrees = (v: readonly number[]): number => (Math.acos(Math.min(1, v[1] / Math.hypot(...v))) * 180) / Math.PI;
    const tilts = (split: number, rows: readonly number[]): { level: number; worn: number; told: number } => {
      const sum = { level: 0, levels: 0, worn: 0, told: 0, worns: 0 }, cut = (x: number, r: number) => { const c = Math.min(39, Math.max(0, Math.floor(x))); return cutRimAt(pointOf({ full: (_x, y, z) => y <= 0 && z <= 0, ...even(split) }, [c, 0, 0], 2, x - c, r)); }, at = (x: number, r: number): V3 => { const { move } = cut(x, r); return [x + move[0], 1 + move[1], r + move[2]]; };
      for (let block = 0; block < 40; block++) for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < rows.length; j++) {
        if (rows[j] < 0.49) continue; const net = [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]].map(([a, b]) => cut(block + rows[a], rows[b]).out), area = (rows[i + 1] - rows[i]) * (rows[j + 1] - rows[j]);
        for (const u of [0.2, 0.5, 0.8]) for (const v of [0.2, 0.5, 0.8]) {
          const x = block + rows[i] + (rows[i + 1] - rows[i]) * u, r = rows[j] + (rows[j + 1] - rows[j]) * v, e = 1e-3, [a, b, c, d] = [at(x - e, r), at(x + e, r), at(x, r - e), at(x, r + e)], p = b.map((q, k) => q - a[k]), q = d.map((w, k) => w - c[k]);
          const real = degrees([Math.abs(q[1] * p[2] - q[2] * p[1]), Math.abs(q[2] * p[0] - q[0] * p[2]), Math.abs(q[0] * p[1] - q[1] * p[0])]), shown = degrees([0, 1, 2].map((k) => (net[0][k] * (1 - u) + net[1][k] * u) * (1 - v) + (net[2][k] * (1 - u) + net[3][k] * u) * v));
          if (real < 1) { sum.level += shown * area; sum.levels += area; } else if (real > 20) { sum.worn += real * area; sum.told += shown * area; sum.worns += area; }
        }
      }
      return { level: sum.level / sum.levels, worn: sum.worn / sum.worns, told: sum.told / sum.worns };
    };
    // With every row looking like the facet at once the level ground leaned by 0.72, 0.51, 0.55 and 1.48 degrees. The facets themselves still have to catch the light.
    for (const [i, split] of Object.values(MATTERS).entries()) { const fine = tilts(split, ROWS), coarse = tilts(split, [0, 7, 32, 57, 64].map((x) => x / 64)); expect(fine.level, `split ${split}`).toBeLessThan([0.1, 0.3, 0.45, 0.95][i]); expect(coarse.level, `split ${split}`).toBeLessThan(3); expect(fine.told / fine.worn, `split ${split}`).toBeGreaterThan(0.65); expect(coarse.told / coarse.worn, `split ${split}`).toBeGreaterThan(0.6); }
  });
  it("is the same sum on the graphics card", () => {
    const { Fn, If, instanceIndex, storage, vec3, vec4 } = TSL as any, points: Point[] = [], random = roll(9);
    for (let seed = 20; seed < 26; seed++) { const land = wild(seed, 0.5), from: V3 = seed % 2 ? [-3, 20, 900] : [100003, 3, -100007]; for (const [cell, face] of sidesOf(land, from, 4)) for (let k = 0; k < 6; k++) points.push(pointOf(land, cell, face, ROWS[Math.floor(random() * 9)], ROWS[Math.floor(random() * 9)])); }
    const count = points.length, buffer = (array: Float32Array | Uint32Array, type: string, size: number): any => storage(new THREE.StorageBufferAttribute(array, size), type, count);
    const cell = new Float32Array(count * 4), inside = new Float32Array(count * 4), soft = new Float32Array(count * 4), full = new Uint32Array(count), a = new Float32Array(count * 4), b = new Float32Array(count * 4);
    points.forEach((p, i) => { cell.set([...p.cell, p.axis], i * 4); inside.set([...p.inside, p.sign], i * 4); soft.set([p.soft, p.split, p.wet, p.beds], i * 4); full[i] = p.full; });
    const C = buffer(cell, "vec4", 4), I = buffer(inside, "vec4", 4), S = buffer(soft, "vec4", 4), F = buffer(full, "uint", 1), A = buffer(a, "vec4", 4), B = buffer(b, "vec4", 4), cpu = new CpuCompute(); cpu.strict = true;
    cpu.compute(Fn(() => {
      const c = C.element(instanceIndex).toVar(), i = I.element(instanceIndex).toVar(), s = S.element(instanceIndex).toVar(), normal = vec3(0).toVar();
      If(c.w.lessThan(0.5), () => { normal.x.assign(i.w); }).ElseIf(c.w.lessThan(1.5), () => { normal.y.assign(i.w); }).Else(() => { normal.z.assign(i.w); });
      const cut = cutRim({ cell: c.xyz, inside: i.xyz, normal, full: F.element(instanceIndex), soft: s.x, split: s.y, wet: s.z, beds: s.w });
      A.element(instanceIndex).assign(vec4(cut.move, cut.bend)); B.element(instanceIndex).assign(vec4(cut.out, 0));
    })().compute(count, [1]));
    let moved = 0, far = 0, turned = 0;
    points.forEach((p, i) => { const want = cutRimAt(p); if (Math.hypot(...want.move) > 0.004) moved++; for (let k = 0; k < 3; k++) { far = Math.max(far, Math.abs(a[i * 4 + k] - want.move[k])); turned = Math.max(turned, Math.abs(b[i * 4 + k] - want.out[k])); } expect(a[i * 4 + 3]).toBeCloseTo(want.bend, 2); });
    expect(count).toBeGreaterThan(2000); expect(moved).toBeGreaterThan(400); expect(far).toBeLessThan(2e-5); expect(turned).toBeLessThan(0.02);
  });

  it("can be written for WebGL as well", () => {
    const { Fn, attribute, float, floor, positionGeometry, vec3 } = TSL as any, material = new THREE.MeshBasicNodeMaterial();
    material.positionNode = Fn(() => { const p = positionGeometry.toVar(), cut = cutRim({ cell: floor(p), inside: p.fract(), normal: vec3(0, 1, 0), full: attribute("full", "uint"), soft: float(1), split: float(1), beds: float(1), wet: float(0) }); return p.add(cut.move).add(cut.out.mul(cut.bend).mul(1e-6)); })();
    const g = new THREE.PlaneGeometry(); g.setAttribute("full", new THREE.BufferAttribute(new Uint32Array(4), 1));
    for (const webgl of [false, true]) { const { vertex } = shaderText(material, webgl, g); expect(vertex).toContain("rimChip"); expect(vertex).toContain("rimBowls"); expect(vertex).toContain("rimBed"); expect(vertex).not.toMatch(/undefined|NaN/); }
  });
});
