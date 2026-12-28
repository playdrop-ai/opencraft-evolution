/** Draws a net of triangles over a field: coarse boxes first, fine points only where they matter. */
import { add, dot, len, lerp, mixV, mul, sub, type RGB, type V3 } from './math';
import type { Field } from './field';

export interface Net { points: V3[]; tris: [number, number, number][] }

/** Naive surface nets. `h` is the size of one cell. Empty space is skipped in blocks of eight cells. */
export function castNet(field: Field, h: number): Net {
  const [lo, hi] = field.bounds(h * 2.5);
  // Keep the middle plane on the grid so left and right match.
  const half = Math.ceil(Math.max(-lo[0], hi[0]) / h);
  const nx = half * 2 + 1, ny = Math.ceil((hi[1] - lo[1]) / h) + 1, nz = Math.ceil((hi[2] - lo[2]) / h) + 1;
  const ox = -half * h, oy = lo[1], oz = lo[2];
  const grid = new Float32Array(nx * ny * nz).fill(1);
  const id = (x: number, y: number, z: number): number => x + nx * (y + ny * z);
  const B = 8, live = new Uint8Array(Math.ceil(nx / B) * Math.ceil(ny / B) * Math.ceil(nz / B));
  const bx = Math.ceil(nx / B), by = Math.ceil(ny / B), diag = h * B * 0.87 + h * 1.5;
  for (let cz = 0; cz < nz; cz += B) for (let cy = 0; cy < ny; cy += B) for (let cx = 0; cx < nx; cx += B) {
    const x = ox + (cx + B / 2) * h, y = oy + (cy + B / 2) * h, z = oz + (cz + B / 2) * h;
    const near = field.near(x, y, z, diag * 1.3);
    if (!near.length) continue;
    const d = field.at(x, y, z, near);
    if (Math.abs(d) > diag * 1.6) {
      if (d < 0) for (let k = cz; k < Math.min(nz, cz + B); k++) for (let j = cy; j < Math.min(ny, cy + B); j++) for (let i = cx; i < Math.min(nx, cx + B); i++) grid[id(i, j, k)] = -1;
      continue;
    }
    live[cx / B + bx * (cy / B + by * (cz / B))] = 1;
    for (let k = cz; k < Math.min(nz, cz + B); k++) for (let j = cy; j < Math.min(ny, cy + B); j++) for (let i = cx; i < Math.min(nx, cx + B); i++) {
      grid[id(i, j, k)] = field.at(ox + i * h, oy + j * h, oz + k * h, near);
    }
  }
  const points: V3[] = [], tris: [number, number, number][] = [];
  const cell = new Int32Array(nx * ny * nz).fill(-1);
  const E: [number, number, number, number, number, number][] = [];
  for (let a = 0; a < 8; a++) for (let axis = 0; axis < 3; axis++) if (!(a >> axis & 1)) {
    const b = a | 1 << axis;
    E.push([a & 1, a >> 1 & 1, a >> 2 & 1, b & 1, b >> 1 & 1, b >> 2 & 1]);
  }
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const bi = (i / B | 0) + bx * ((j / B | 0) + by * (k / B | 0));
    if (!live[bi] && !live[((i + 1) / B | 0) + bx * (((j + 1) / B | 0) + by * ((k + 1) / B | 0))]) {
      // A cell can straddle two blocks; only skip when all its corners agree.
      const s = grid[id(i, j, k)] < 0;
      if (s === grid[id(i + 1, j, k)] < 0 && s === grid[id(i, j + 1, k)] < 0 && s === grid[id(i, j, k + 1)] < 0 && s === grid[id(i + 1, j + 1, k + 1)] < 0) continue;
    }
    let n = 0, sx = 0, sy = 0, sz = 0;
    for (const e of E) {
      const a = grid[id(i + e[0], j + e[1], k + e[2])], b = grid[id(i + e[3], j + e[4], k + e[5])];
      if (a < 0 === b < 0) continue;
      const t = a / (a - b);
      sx += lerp(e[0], e[3], t); sy += lerp(e[1], e[4], t); sz += lerp(e[2], e[5], t); n++;
    }
    if (!n) continue;
    cell[id(i, j, k)] = points.length;
    points.push([ox + (i + sx / n) * h, oy + (j + sy / n) * h, oz + (k + sz / n) * h]);
  }
  const quad = (a: number, b: number, c: number, d: number, out: boolean): void => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    // Split along the shorter diagonal.
    const p = len(sub(points[a], points[c])) <= len(sub(points[b], points[d]));
    if (out) p ? tris.push([a, b, c], [a, c, d]) : tris.push([a, b, d], [b, c, d]);
    else p ? tris.push([a, c, b], [a, d, c]) : tris.push([a, d, b], [b, d, c]);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = grid[id(i, j, k)] < 0;
    if (s !== grid[id(i + 1, j, k)] < 0) quad(cell[id(i, j - 1, k - 1)], cell[id(i, j, k - 1)], cell[id(i, j, k)], cell[id(i, j - 1, k)], s);
    if (s !== grid[id(i, j + 1, k)] < 0) quad(cell[id(i - 1, j, k - 1)], cell[id(i - 1, j, k)], cell[id(i, j, k)], cell[id(i, j, k - 1)], s);
    if (s !== grid[id(i, j, k + 1)] < 0) quad(cell[id(i - 1, j - 1, k)], cell[id(i, j - 1, k)], cell[id(i, j, k)], cell[id(i - 1, j, k)], s);
  }
  return { points, tris };
}

/** Evens out the net, then pulls every point onto the surface. */
export function settle(net: Net, field: Field, h: number, rounds = 2, from = 0): void {
  const { points, tris } = net;
  for (let r = 0; r < rounds; r++) {
    const sum = points.map((): [number, number, number, number] => [0, 0, 0, 0]);
    for (const t of tris) for (let i = 0; i < 3; i++) {
      const s = sum[t[i]], p = points[t[(i + 1) % 3]];
      s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    }
    for (let i = from; i < points.length; i++) {
      const s = sum[i], p = points[i];
      if (!s[3]) continue;
      const near = field.near(p[0], p[1], p[2], h * 4), n = field.normal(p[0], p[1], p[2], h * 0.4, near);
      const move = sub([s[0] / s[3], s[1] / s[3], s[2] / s[3]], p);
      points[i] = add(p, mul(sub(move, mul(n, dot(move, n))), 0.5));
    }
  }
  for (let i = from; i < points.length; i++) pull(points, i, field, h);
}
function pull(points: V3[], i: number, field: Field, h: number): void {
  let p = points[i];
  const near = field.near(p[0], p[1], p[2], h * 4);
  for (let k = 0; k < 3; k++) {
    const d = field.at(p[0], p[1], p[2], near);
    if (Math.abs(d) < h * 0.01) break;
    p = add(p, mul(field.normal(p[0], p[1], p[2], h * 0.3, near), -Math.max(-h, Math.min(h, d)) * 0.9));
  }
  points[i] = p;
}

/** Splits edges without leaving holes. `cut` gives the place along the edge, 0..1, or -1 to leave it whole. */
export function split(points: V3[], tris: [number, number, number][], cut: (a: number, b: number) => number): { tris: [number, number, number][]; from: number[] } {
  const middle = new Map<number, number>(), out: [number, number, number][] = [], from: number[] = [], N = 4194304;
  const at = (a: number, b: number): number => {
    const lo = Math.min(a, b), hi = Math.max(a, b), key = lo * N + hi;
    let m = middle.get(key);
    if (m === undefined) {
      const t = cut(lo, hi);
      m = t > 0 && t < 1 ? points.length : -1;
      if (m >= 0) points.push(mixV(points[lo], points[hi], t));
      middle.set(key, m);
    }
    return m;
  };
  tris.forEach(([a, b, c], index) => {
    const ab = at(a, b), bc = at(b, c), ca = at(c, a), n = +(ab >= 0) + +(bc >= 0) + +(ca >= 0), start = out.length;
    if (n === 0) out.push([a, b, c]);
    else if (n === 3) out.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
    else {
      // Turn the triangle so the cut edges come first.
      let [p, q, r, pq, qr] = [a, b, c, ab, bc];
      if (n === 1) { if (bc >= 0) [p, q, r, pq] = [b, c, a, bc]; else if (ca >= 0) [p, q, r, pq] = [c, a, b, ca]; out.push([p, pq, r], [pq, q, r]); }
      else { if (ab < 0) [p, q, r, pq, qr] = [b, c, a, bc, ca]; else if (bc < 0) [p, q, r, pq, qr] = [c, a, b, ca, ab]; out.push([pq, q, qr], [p, pq, qr], [p, qr, r]); }
    }
    for (let k = start; k < out.length; k++) from.push(index);
  });
  return { tris: out, from };
}

/** Splits edges and pulls the new points onto the surface. */
export function refine(net: Net, field: Field, h: number, cut: (a: number, b: number) => number): void {
  const start = net.points.length;
  net.tris = split(net.points, net.tris, cut).tris;
  for (let i = start; i < net.points.length; i++) pull(net.points, i, field, h * 0.5);
}

const apart = (a: RGB, b: RGB): number => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
/** Where along an edge a marking begins: exactly on its border, or in the middle when a small spot lies between two like ends. */
export function border(p: V3, q: V3, a: RGB, b: RGB, color: (p: V3, t: number) => RGB, limit: number, small: number): number {
  const l = len(sub(q, p));
  if (l < small) return -1;
  if (apart(a, b) < limit) {
    if (l < small * 2) return -1;
    const m = color(mixV(p, q, 0.5), 0.5);
    return apart(m, a) > limit && apart(m, b) > limit ? 0.5 : -1;
  }
  let lo = 0, hi = 1;
  for (let i = 0; i < 6; i++) { const t = (lo + hi) / 2, m = color(mixV(p, q, t), t); if (apart(m, a) < apart(m, b)) lo = t; else hi = t; }
  // An edge that already ends at the border is not cut again: that would only make slivers.
  const t = (lo + hi) / 2;
  return t < 0.08 || t > 0.92 ? -1 : t;
}
export const differs = apart;
