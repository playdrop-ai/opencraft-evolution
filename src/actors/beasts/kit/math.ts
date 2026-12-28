/** Small vector, colour and noise helpers shared by every animal. No three.js, no state. */
export type V3 = [number, number, number];
export type RGB = [number, number, number];

export const clamp = (v: number, a = 0, b = 1): number => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** 0 below a, 1 above b, eased in between. Also works with a > b. */
export const step = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const ease = (t: number): number => { const u = clamp(t); return u * u * (3 - 2 * u); };
export const rad = Math.PI / 180;

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const mixV = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const flipX = (a: V3): V3 => [-a[0], a[1], a[2]];

/** Rotates v by Euler degrees in XYZ order (x first). */
export function turn(v: V3, e: V3): V3 {
  let [x, y, z] = v;
  let c = Math.cos(e[0] * rad), s = Math.sin(e[0] * rad);
  [y, z] = [y * c - z * s, y * s + z * c];
  c = Math.cos(e[1] * rad); s = Math.sin(e[1] * rad);
  [x, z] = [x * c + z * s, -x * s + z * c];
  c = Math.cos(e[2] * rad); s = Math.sin(e[2] * rad);
  [x, y] = [x * c - y * s, x * s + y * c];
  return [x, y, z];
}

/** Point at t (0..1) on a smooth curve through the points. */
export function along(path: V3[], t: number): V3 {
  if (path.length === 1) return path[0];
  const f = clamp(t) * (path.length - 1), i = Math.min(path.length - 2, Math.floor(f)), u = f - i;
  const p1 = path[i], p2 = path[i + 1], p0 = path[i - 1] ?? sub(mul(p1, 2), p2), p3 = path[i + 2] ?? sub(mul(p2, 2), p1);
  const out: V3 = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    out[k] = 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * u + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u * u
      + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * u * u * u);
  }
  return out;
}
/** Value at t (0..1) in a list of numbers spread evenly. */
export function at(list: readonly number[], t: number): number {
  const f = clamp(t) * (list.length - 1), i = Math.min(list.length - 2, Math.floor(f));
  return list.length === 1 ? list[0] : lerp(list[i], list[i + 1], f - i);
}

/** Seeded random numbers in 0..1. The same seed always gives the same animal. */
export function random(seed: number): () => number {
  let a = (Math.floor(seed) ^ 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const hash = (x: number, y: number, z: number): number => {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 2147483647 - 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Smooth value noise, 0..1. */
export function noise(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const c = (a: number, b: number, d: number): number => hash(ix + a, iy + b, iz + d);
  return lerp(lerp(lerp(c(0, 0, 0), c(1, 0, 0), ux), lerp(c(0, 1, 0), c(1, 1, 0), ux), uy),
    lerp(lerp(c(0, 0, 1), c(1, 0, 1), ux), lerp(c(0, 1, 1), c(1, 1, 1), ux), uy), uz);
}
/** Several octaves of noise, 0..1. */
export function clouds(p: V3, scale: number, octaves = 3): number {
  let sum = 0, amp = 0.5, total = 0, f = scale;
  for (let i = 0; i < octaves; i++) { sum += amp * noise(p[0] * f + i * 17.3, p[1] * f - i * 9.1, p[2] * f + i * 5.7); total += amp; amp *= 0.5; f *= 2.03; }
  return sum / total;
}
/** Distance to the nearest and second nearest random point, and an id for the nearest. For spots, scales and cracks. */
export function cells(p: V3, scale: number, jitter = 0.9): { near: number; next: number; id: number; at: V3 } {
  const x = p[0] * scale, y = p[1] * scale, z = p[2] * scale;
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let near = 9, next = 9, id = 0, best: V3 = [0, 0, 0];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
    const cx = ix + a, cy = iy + b, cz = iz + c;
    const px = cx + 0.5 + (hash(cx, cy, cz) - 0.5) * jitter, py = cy + 0.5 + (hash(cx + 71, cy, cz) - 0.5) * jitter;
    const pz = cz + 0.5 + (hash(cx, cy + 53, cz) - 0.5) * jitter;
    const d = Math.hypot(px - x, py - y, pz - z);
    if (d < near) { next = near; near = d; id = hash(cx, cy, cz + 131); best = [px / scale, py / scale, pz / scale]; } else if (d < next) next = d;
  }
  return { near: near / scale, next: next / scale, id, at: best };
}

const parsed = new Map<string, RGB>();
/** "#rrggbb" to 0..1 sRGB. */
export function hex(color: string): RGB {
  let c = parsed.get(color);
  if (!c) {
    const n = parseInt(color.slice(1), 16);
    if (!/^#[0-9a-f]{6}$/i.test(color)) throw new RangeError('Colour must be #rrggbb: ' + color);
    parsed.set(color, c = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]);
  }
  return [c[0], c[1], c[2]];
}
export type Ink = string | RGB;
export const rgb = (c: Ink): RGB => typeof c === 'string' ? hex(c) : c;
export const mix = (a: Ink, b: Ink, t: number): RGB => { const p = rgb(a), q = rgb(b), u = clamp(t); return [lerp(p[0], q[0], u), lerp(p[1], q[1], u), lerp(p[2], q[2], u)]; };
export const shade = (a: Ink, f: number): RGB => { const p = rgb(a); return [clamp(p[0] * f), clamp(p[1] * f), clamp(p[2] * f)]; };
export const linear = (c: number): number => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
