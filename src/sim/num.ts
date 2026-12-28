/**
 * Portable maths. Engines may round Math.sin, cos and atan2 differently, which would split two players' worlds,
 * so the simulation uses only + - * /, Math.floor and Math.sqrt, which are exact everywhere.
 *
 * Direction convention for the whole simulation: yaw 0 looks along -Z, positive yaw turns left (toward -X),
 * positive pitch looks up.
 */
export const PI = 3.141592653589793;
export const TAU = 6.283185307179586;

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const approach = (v: number, goal: number, step: number) => (v < goal ? Math.min(goal, v + step) : Math.max(goal, v - step));
export const smooth = (lo: number, hi: number, v: number) => { const t = clamp((v - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t); };
export const len2 = (x: number, z: number) => Math.sqrt(x * x + z * z);
export const len3 = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);

export function sin(a: number): number {
  let x = a - TAU * Math.floor(a / TAU + 0.5);              // -PI..PI
  if (x > PI / 2) x = PI - x; else if (x < -PI / 2) x = -PI - x;
  const q = x * x;
  return x * (1 - q / 6 * (1 - q / 20 * (1 - q / 42 * (1 - q / 72 * (1 - q / 110 * (1 - q / 156))))));
}
export const cos = (a: number) => sin(a + PI / 2);

/** Angle of (x, y) in -PI..PI. */
export function atan2(y: number, x: number): number {
  if (x === 0 && y === 0) return 0;
  const ax = Math.abs(x), ay = Math.abs(y);
  let t = Math.min(ax, ay) / Math.max(ax, ay);              // 0..1
  t = t / (1 + Math.sqrt(1 + t * t));                       // halve the angle twice so the short series is enough
  t = t / (1 + Math.sqrt(1 + t * t));
  const q = t * t;
  let a = 4 * t * (1 - q * (1 / 3 - q * (1 / 5 - q * (1 / 7 - q * (1 / 9 - q / 11)))));
  if (ay > ax) a = PI / 2 - a;
  if (x < 0) a = PI - a;
  return y < 0 ? -a : a;
}
/** Yaw that looks along (dx, dz). */
export const yawTo = (dx: number, dz: number) => atan2(-dx, -dz);
export const wrap = (a: number) => a - TAU * Math.floor(a / TAU + 0.5);
export const turn = (from: number, to: number, step: number) => wrap(from + clamp(wrap(to - from), -step, step));

/** Small seeded generator whose whole state is one number, so it saves and hashes easily. */
export class Rng {
  constructor(public state: number) { this.state = state >>> 0; }
  next(): number {
    this.state = (this.state + 0x9e3779b9) >>> 0;
    let z = this.state;
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
    return ((z ^ (z >>> 15)) >>> 0) / 4294967296;
  }
  range(lo: number, hi: number): number { return lo + (hi - lo) * this.next(); }
  /** Whole number from lo to hi, both included. */
  int(lo: number, hi: number): number { return lo + Math.floor(this.next() * (hi - lo + 1)); }
  chance(p: number): boolean { return this.next() < p; }
}

/** Order-sensitive 64-bit digest built from two 32-bit lanes. */
export class Digest {
  private a = 0x811c9dc5; private b = 0x5bd1e995;
  private view = new DataView(new ArrayBuffer(8));
  word(v: number): void {
    this.a = Math.imul(this.a ^ v, 0x01000193) >>> 0; this.a ^= this.a >>> 15;
    this.b = Math.imul(this.b ^ v, 0x85ebca6b) >>> 0; this.b ^= this.b >>> 13;
  }
  num(v: number): void { this.view.setFloat64(0, v === 0 ? 0 : v); this.word(this.view.getInt32(0)); this.word(this.view.getInt32(4)); }
  text(s: string): void { this.word(s.length); for (let i = 0; i < s.length; i++) this.word(s.charCodeAt(i)); }
  /** Any JSON-like value. Object keys are read in insertion order, which the simulation keeps fixed. */
  any(v: unknown): void {
    if (typeof v === "number") this.num(v);
    else if (typeof v === "string") this.text(v);
    else if (typeof v === "boolean") this.word(v ? 1 : 2);
    else if (Array.isArray(v)) { this.word(v.length); for (const e of v) this.any(e); }
    else if (v && typeof v === "object") for (const [k, e] of Object.entries(v)) { if (e === undefined) continue; this.text(k); this.any(e); }
    else this.word(3);
  }
  hex(): string { return (this.a >>> 0).toString(16).padStart(8, "0") + (this.b >>> 0).toString(16).padStart(8, "0"); }
}
