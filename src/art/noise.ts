/**
 * Tileable noise. Every function takes the period in lattice cells, so a pattern that spans one or two blocks
 * always meets itself at the edge. Results depend only on the arguments: no global state, no Math.random.
 */
export function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
export const rnd = (x: number, y: number, seed: number) => hash2(x, y, seed) / 4294967296;
export const wrap = (i: number, p: number) => { const m = i % p; return m < 0 ? m + p : m; };
export const fract = (x: number) => x - Math.floor(x);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (x: number, lo = 0, hi = 1) => (x < lo ? lo : x > hi ? hi : x);
export function smooth(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
/** Triangle wave 0..1..0 with period 1. */
export const tri = (x: number) => 1 - Math.abs(fract(x) * 2 - 1);

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Value noise, 0..1. */
export function vnoise(x: number, y: number, px: number, py: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = fade(x - ix), fy = fade(y - iy);
  const x0 = wrap(ix, px), x1 = wrap(ix + 1, px), y0 = wrap(iy, py), y1 = wrap(iy + 1, py);
  return mix(mix(rnd(x0, y0, seed), rnd(x1, y0, seed), fx), mix(rnd(x0, y1, seed), rnd(x1, y1, seed), fx), fy);
}

const GX = Float32Array.from({ length: 32 }, (_, i) => Math.cos((i / 32) * Math.PI * 2));
const GY = Float32Array.from({ length: 32 }, (_, i) => Math.sin((i / 32) * Math.PI * 2));
const grad = (ix: number, iy: number, seed: number, dx: number, dy: number) => {
  const g = hash2(ix, iy, seed) >>> 27;
  return GX[g] * dx + GY[g] * dy;
};
/** Gradient noise, roughly -1..1. Smoother than value noise, used to bend other patterns. */
export function gnoise(x: number, y: number, px: number, py: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const dx = x - ix, dy = y - iy, fx = fade(dx), fy = fade(dy);
  const x0 = wrap(ix, px), x1 = wrap(ix + 1, px), y0 = wrap(iy, py), y1 = wrap(iy + 1, py);
  const a = mix(grad(x0, y0, seed, dx, dy), grad(x1, y0, seed, dx - 1, dy), fx);
  const b = mix(grad(x0, y1, seed, dx, dy - 1), grad(x1, y1, seed, dx - 1, dy - 1), fx);
  return mix(a, b, fy) * 1.5;
}
/** Layered gradient noise, roughly -1..1. */
export function fbm(x: number, y: number, px: number, py: number, seed: number, octaves: number): number {
  let sum = 0, amp = 0.5;
  for (let o = 0; o < octaves; o++) {
    sum += amp * gnoise(x, y, px, py, seed + o * 17);
    x *= 2; y *= 2; px *= 2; py *= 2; amp *= 0.5;
  }
  return sum;
}

/** Result of the last `voronoi` call. One shared object, because this runs millions of times. */
export const cell = { f1: 0, f2: 0, edge: 0, dx: 0, dy: 0, ix: 0, iy: 0, id: 0 };
const PX = new Float64Array(15), PY = new Float64Array(15);
/**
 * Nearest jittered point. `edge` is the distance to the border with the next cell, in lattice units.
 * `stagger` shifts odd rows by that share of a cell, which gives brick-like or hexagon-like cells at low jitter.
 */
export function voronoi(x: number, y: number, px: number, py: number, seed: number, jitter: number, stagger = 0): void {
  const bx = Math.floor(x), by = Math.floor(y), reach = stagger ? 2 : 1;
  let f1 = 1e9, f2 = 1e9, best = 0, n = 0;
  for (let j = -1; j <= 1; j++) {
    const cy = by + j, wy = wrap(cy, py), shift = wy & 1 ? stagger : 0;
    for (let i = -reach; i <= reach; i++) {
      const cx = bx + i, wx = wrap(cx, px);
      const h = hash2(wx, wy, seed);
      const ox = cx + 0.5 + ((h & 0xffff) / 65536 - 0.5) * jitter + shift - x;
      const oy = cy + 0.5 + ((h >>> 16) / 65536 - 0.5) * jitter - y;
      PX[n] = ox; PY[n] = oy;
      const d = ox * ox + oy * oy;
      if (d < f1) { f2 = f1; f1 = d; best = n; cell.ix = wx; cell.iy = wy; } else if (d < f2) f2 = d;
      n++;
    }
  }
  const nx = PX[best], ny = PY[best];
  let edge = 1e9;
  for (let k = 0; k < n; k++) {
    if (k === best) continue;
    const ex = PX[k] - nx, ey = PY[k] - ny;
    const d = ((nx + PX[k]) * 0.5 * ex + (ny + PY[k]) * 0.5 * ey) / Math.sqrt(ex * ex + ey * ey);
    if (d < edge) edge = d;
  }
  cell.f1 = Math.sqrt(f1); cell.f2 = Math.sqrt(f2); cell.edge = edge;
  cell.dx = -nx; cell.dy = -ny; cell.id = rnd(cell.ix, cell.iy, seed + 977);
}
