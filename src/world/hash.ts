/**
 * Integer hashing and lattice noise. Everything here is exact in IEEE doubles (only + - * / and Math.imul), so the
 * same seed gives the same world in every browser and in Node.
 */

/** 32-bit hash of a lattice point. */
export function hash2(seed: number, x: number, z: number): number {
  let h = (seed ^ Math.imul(x, 0x27d4eb2d) ^ Math.imul(z, 0x165667b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
export function hash3(seed: number, x: number, y: number, z: number): number {
  return hash2(seed ^ Math.imul(y, 0x9e3779b1), x, z);
}
/** 0 to just under 1. */
export const unit = (h: number): number => h / 4294967296;
export const rand2 = (seed: number, x: number, z: number): number => unit(hash2(seed, x, z));
export const rand3 = (seed: number, x: number, y: number, z: number): number => unit(hash3(seed, x, y, z));

/** Turns any number or text into a 32-bit seed. */
export function seedOf(value: number | string): number {
  if (typeof value === "number") return value | 0;
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 0x01000193);
  return h | 0;
}

/** Small sequential generator for one feature's private choices. */
export class Rng {
  private n = 0;
  constructor(private readonly seed: number) {}
  next(): number { return unit(hash2(this.seed, ++this.n, 0x51ed)); }
  range(lo: number, hi: number): number { return lo + (hi - lo) * this.next(); }
  int(lo: number, hi: number): number { return lo + Math.floor(this.next() * (hi - lo + 1)); }
}

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
/** Smooth 0..1 ramp; also accepts lo > hi for a falling ramp. */
export function ramp(lo: number, hi: number, v: number): number {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Eight fixed directions of equal length, looked up instead of branched to. Four axis-heavy pairs instead of pure axes avoid the grid look. */
const X2 = Float64Array.from([0.383, -0.383, 0.383, -0.383, 0.924, -0.924, 0.924, -0.924]), Z2 = Float64Array.from([0.924, 0.924, -0.924, -0.924, 0.383, 0.383, -0.383, -0.383]);
/** Smooth 2D noise, roughly -1..1. */
export function noise2(seed: number, x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fade(fx), v = fade(fz);
  const ha = hash2(seed, ix, iz) & 7, hb = hash2(seed, ix + 1, iz) & 7, hc = hash2(seed, ix, iz + 1) & 7, hd = hash2(seed, ix + 1, iz + 1) & 7;
  const a = fx * X2[ha] + fz * Z2[ha], b = (fx - 1) * X2[hb] + fz * Z2[hb];
  const c = fx * X2[hc] + (fz - 1) * Z2[hc], d = (fx - 1) * X2[hd] + (fz - 1) * Z2[hd];
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 1.5;
}
/** Three octaves, roughly -1..1. */
export function fbm2(seed: number, x: number, z: number): number {
  return (noise2(seed, x, z) + 0.5 * noise2(seed + 101, x * 2.03, z * 2.03) + 0.25 * noise2(seed + 211, x * 4.1, z * 4.1)) * 0.62;
}

/** The twelve middles of the edges of a cube, looked up in the same way. */
const X3 = Float64Array.from([1, 1, -1, -1, 1, 1, -1, -1, 0, 0, 0, 0]), Y3 = Float64Array.from([1, -1, 1, -1, 0, 0, 0, 0, 1, 1, -1, -1]), Z3 = Float64Array.from([0, 0, 0, 0, 1, -1, 1, -1, 1, -1, 1, -1]);
/** One edge of a cell of the noise along x, from the two lattice points at its ends. */
function edge3(seed: number, ix: number, iz: number, x: number, y: number, z: number, u: number): number {
  const h = hash2(seed, ix, iz) % 12, k = hash2(seed, ix + 1, iz) % 12, a = x * X3[h] + y * Y3[h] + z * Z3[h];
  return a + ((x - 1) * X3[k] + y * Y3[k] + z * Z3[k] - a) * u;
}
/** Smooth 3D noise, roughly -1..1. */
export function noise3(seed: number, x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz, u = fade(fx), v = fade(fy);
  const s0 = seed ^ Math.imul(iy, 0x9e3779b1), s1 = seed ^ Math.imul(iy + 1, 0x9e3779b1);
  const x00 = edge3(s0, ix, iz, fx, fy, fz, u), x10 = edge3(s1, ix, iz, fx, fy - 1, fz, u), x01 = edge3(s0, ix, iz + 1, fx, fy, fz - 1, u), x11 = edge3(s1, ix, iz + 1, fx, fy - 1, fz - 1, u);
  const near = x00 + (x10 - x00) * v, far = x01 + (x11 - x01) * v;
  return near + (far - near) * fade(fz);
}

/** Angle around a centre as 0..4 without trigonometry, whose last digits differ between engines. */
export function turn(dx: number, dz: number): number {
  const s = Math.abs(dx) + Math.abs(dz);
  if (s === 0) return 0;
  const p = dx / s;
  return dz >= 0 ? 1 - p : 3 + p;
}

/** 64-bit running hash kept as two 32-bit lanes, printed as 16 hex digits. */
export class Hash64 {
  private a = 0x6a09e667 | 0;
  private b = 0xbb67ae85 | 0;
  add(value: number): this {
    this.a = Math.imul(this.a ^ value, 0x9e3779b1);
    this.a ^= this.a >>> 15;
    this.b = Math.imul(this.b ^ value ^ (this.a << 7), 0xc2b2ae35);
    this.b ^= this.b >>> 13;
    return this;
  }
  addAll(values: ArrayLike<number>): this {
    for (let i = 0; i < values.length; i++) this.add(values[i]);
    return this;
  }
  toString(): string {
    const hex = (n: number): string => (n >>> 0).toString(16).padStart(8, "0");
    let a = this.a, b = this.b;
    a = Math.imul(a ^ (b >>> 16), 0x85ebca6b); b = Math.imul(b ^ (a >>> 13), 0x27d4eb2d);
    return hex(a ^ (a >>> 16)) + hex(b ^ (b >>> 15));
  }
}
