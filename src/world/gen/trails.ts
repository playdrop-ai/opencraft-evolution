/**
 * The old trails from the camp to the lamp towers. A trail looks for an easy way over the smooth land, round lakes and
 * steep slopes, and where it runs the ground is worn down or filled up to it, so that anybody can walk to every tower.
 */
import { SEA } from "../../contract";

export interface Trail { readonly count: number; readonly xs: Float32Array; readonly zs: Float32Array; /** Smooth height of the ground, as `Column.height`. */ readonly ys: Float32Array }

/** Blocks between two places the search looks at, and how far it may stray from the straight line. */
const STEP = 8, STRAY = 9;
/** Rise of one block along the way, at most: a body never has to jump twice in a row. */
export const RISE = 0.4;
/** The lowest a trail goes: a block over the water, where boards carry it. */
export const DRY = SEA + 1.5;

type Height = (x: number, z: number) => number;

export function layTrail(height: Height, x0: number, z0: number, y0: number, x1: number, z1: number, y1: number): Trail {
  const nodes = search(height, x0, z0, x1, z1), xs: number[] = [x0], zs: number[] = [z0];
  // Corners cut twice make a path somebody has walked.
  let line = nodes;
  for (let k = 0; k < 2; k++) {
    const next: [number, number][] = [line[0]];
    for (let i = 0; i + 1 < line.length; i++) { const [a, b] = line[i], [c, d] = line[i + 1]; next.push([a * 0.75 + c * 0.25, b * 0.75 + d * 0.25], [a * 0.25 + c * 0.75, b * 0.25 + d * 0.75]); }
    next.push(line[line.length - 1]); line = next;
  }
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], d = Math.sqrt((bx - ax) * (bx - ax) + (bz - az) * (bz - az)), n = Math.max(1, Math.round(d));
    for (let k = 1; k <= n; k++) { xs.push(ax + ((bx - ax) * k) / n); zs.push(az + ((bz - az) * k) / n); }
  }
  const n = xs.length, raw = xs.map((x, i) => Math.max(DRY, height(x, zs[i]))), ys = new Float32Array(n);
  for (let i = 0; i < n; i++) { let sum = 0, k = 0; for (let j = Math.max(0, i - 7); j <= Math.min(n - 1, i + 7); j++, k++) sum += raw[j]; ys[i] = sum / k; }
  // Down to what can be walked from both sides, then up again to where the two ends are.
  ys[0] = y0; ys[n - 1] = y1;
  for (let i = 1; i < n; i++) ys[i] = Math.min(ys[i], ys[i - 1] + RISE);
  for (let i = n - 2; i >= 0; i--) ys[i] = Math.min(ys[i], ys[i + 1] + RISE);
  for (let i = 0; i < n; i++) ys[i] = Math.max(ys[i], DRY, y0 - i * RISE, y1 - (n - 1 - i) * RISE);
  return { count: n, xs: Float32Array.from(xs), zs: Float32Array.from(zs), ys };
}

/** The cheapest way over a coarse grid: steep ground costs its square, water as much as a long way round. */
function search(height: Height, x0: number, z0: number, x1: number, z1: number): [number, number][] {
  const ox = Math.min(x0, x1) - STRAY * STEP, oz = Math.min(z0, z1) - STRAY * STEP;
  const w = Math.ceil((Math.abs(x1 - x0) + 2 * STRAY * STEP) / STEP) + 1, h = Math.ceil((Math.abs(z1 - z0) + 2 * STRAY * STEP) / STEP) + 1;
  const ys = new Float32Array(w * h).fill(-1), cost = new Float64Array(w * h).fill(Infinity), from = new Int32Array(w * h).fill(-1), done = new Uint8Array(w * h);
  const at = (x: number, z: number): number => Math.round((z - oz) / STEP) * w + Math.round((x - ox) / STEP);
  const high = (i: number): number => { if (ys[i] < 0) ys[i] = Math.max(0, height(ox + (i % w) * STEP, oz + Math.floor(i / w) * STEP)); return ys[i]; };
  const start = at(x0, z0), goal = at(x1, z1), open: number[] = [start];
  cost[start] = 0;
  const guess = (i: number): number => { const dx = (i % w) - (goal % w), dz = Math.floor(i / w) - Math.floor(goal / w); return Math.sqrt(dx * dx + dz * dz); };
  while (open.length > 0) {
    let k = 0, best = Infinity;
    for (let i = 0; i < open.length; i++) { const f = cost[open[i]] + guess(open[i]); if (f < best || (f === best && open[i] < open[k])) { best = f; k = i; } }
    const i = open[k]; open[k] = open[open.length - 1]; open.pop();
    if (i === goal) break;
    if (done[i]) continue;
    done[i] = 1;
    const x = i % w, z = Math.floor(i / w);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dz) || x + dx < 0 || x + dx >= w || z + dz < 0 || z + dz >= h) continue;
      const j = (z + dz) * w + x + dx, len = dx && dz ? Math.SQRT2 : 1;
      if (done[j]) continue;
      const slope = Math.abs(high(j) - high(i)) / (len * STEP), c = cost[i] + len * (1 + slope * slope * 14 + (high(j) < SEA + 0.5 ? 3.5 : 0));
      if (c < cost[j]) { cost[j] = c; from[j] = i; open.push(j); }
    }
  }
  const way: [number, number][] = [[x1, z1]];
  for (let i = from[goal]; i > 0 && i !== start; i = from[i]) way.push([ox + (i % w) * STEP, oz + Math.floor(i / w) * STEP]);
  way.push([x0, z0]);
  return way.reverse();
}
