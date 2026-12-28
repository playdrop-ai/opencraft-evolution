/**
 * One pose for one skeleton, shared by all four looks. Rest rotations are zero, so a pose is just one turn, one
 * shift and one stretch per bone. Animators are plain functions of an actor's view: same input, same pose.
 */
import type { ActionId } from "../../contract";
import type { Pace } from "../beasts/pace";
import type { BoneDef } from "../sculpt/model";
import type { V3 } from "../sculpt/prims";

export type Quat = [number, number, number, number];

export const mulQ = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const invQ = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
export function rotQ(q: Quat, v: V3): [number, number, number] {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
}
/** Radians, X first, then Y, then Z. */
export function eulerQ(x: number, y: number, z: number): Quat {
  const [sx, cx, sy, cy, sz, cz] = [Math.sin(x / 2), Math.cos(x / 2), Math.sin(y / 2), Math.cos(y / 2), Math.sin(z / 2), Math.cos(z / 2)];
  return mulQ(mulQ([0, 0, sz, cz], [0, sy, 0, cy]), [sx, 0, 0, cx]);
}
/** Shortest turn that takes direction a to direction b. */
export function betweenQ(a: V3, b: V3): Quat {
  const la = Math.hypot(...a) || 1, lb = Math.hypot(...b) || 1;
  const d = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb);
  if (d < -0.9999) return [0, 1, 0, 0];
  const x = (a[1] * b[2] - a[2] * b[1]) / (la * lb), y = (a[2] * b[0] - a[0] * b[2]) / (la * lb), z = (a[0] * b[1] - a[1] * b[0]) / (la * lb), w = 1 + d;
  const l = Math.hypot(x, y, z, w);
  return [x / l, y / l, z / l, w / l];
}

/** The turn that takes one pair of upright directions to another: `a` onto `x`, and `b` as near to `y` as that allows. */
export function frameQ(a: V3, b: V3, x: V3, y: V3): Quat {
  const q = betweenQ(a, x), c = rotQ(q, b), l = Math.hypot(...x) || 1, n: V3 = [x[0] / l, x[1] / l, x[2] / l];
  const s = n[0] * (c[1] * y[2] - c[2] * y[1]) + n[1] * (c[2] * y[0] - c[0] * y[2]) + n[2] * (c[0] * y[1] - c[1] * y[0]);
  const k = c[0] * y[0] + c[1] * y[1] + c[2] * y[2] - (c[0] * n[0] + c[1] * n[1] + c[2] * n[2]) * (y[0] * n[0] + y[1] * n[1] + y[2] * n[2]);
  const h = Math.atan2(s, k) / 2, sh = Math.sin(h);
  return mulQ([n[0] * sh, n[1] * sh, n[2] * sh, Math.cos(h)], q);
}

export class Pose {
  readonly n: number;
  rot: Quat[]; off: [number, number, number][]; size: [number, number, number][];
  constructor(readonly bones: readonly BoneDef[]) {
    this.n = bones.length;
    this.rot = bones.map(() => [0, 0, 0, 1]); this.off = bones.map(() => [0, 0, 0]); this.size = bones.map(() => [1, 1, 1]);
  }
  reset(): this {
    for (let i = 0; i < this.n; i++) { this.rot[i] = [0, 0, 0, 1]; this.off[i] = [0, 0, 0]; this.size[i] = [1, 1, 1]; }
    return this;
  }
  /** Adds a turn on top of what is there, in the parent's axes. */
  turn(b: number, x: number, y = 0, z = 0): this { this.rot[b] = mulQ(eulerQ(x, y, z), this.rot[b]); return this; }
  shift(b: number, x: number, y: number, z: number): this { const o = this.off[b]; o[0] += x; o[1] += y; o[2] += z; return this; }
  stretch(b: number, x: number, y = x, z = x): this { const s = this.size[b]; s[0] *= x; s[1] *= y; s[2] *= z; return this; }

  /** Turn and place of a bone in the actor's own space, from the parts set so far. */
  global(b: number): { q: Quat; p: [number, number, number] } {
    const { parent, at } = this.bones[b], o = this.off[b];
    if (parent < 0) return { q: this.rot[b], p: [at[0] + o[0], at[1] + o[1], at[2] + o[2]] };
    const up = this.global(parent), pa = this.bones[parent].at, s = this.size[parent];
    const v = rotQ(up.q, [(at[0] - pa[0] + o[0]) * s[0], (at[1] - pa[1] + o[1]) * s[1], (at[2] - pa[2] + o[2]) * s[2]]);
    return { q: mulQ(up.q, this.rot[b]), p: [up.p[0] + v[0], up.p[1] + v[1], up.p[2] + v[2]] };
  }
  /** Set a bone so that it ends up with this turn in the actor's own space. */
  setGlobal(b: number, q: Quat): this {
    const { parent } = this.bones[b];
    this.rot[b] = parent < 0 ? q : mulQ(invQ(this.global(parent).q), q);
    return this;
  }
  /**
   * Two-bone reach: puts the third bone of the chain at `target` (actor space) and bends the middle joint toward `pole`.
   * Targets out of range are pulled in, so limbs never stretch.
   */
  reach(upper: number, lower: number, end: number, target: V3, pole: V3): this {
    const s = this.global(upper).p, A = this.bones[upper].at, B = this.bones[lower].at, C = this.bones[end].at;
    const r1: V3 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], r2: V3 = [C[0] - B[0], C[1] - B[1], C[2] - B[2]];
    const l1 = Math.hypot(...r1), l2 = Math.hypot(...r2);
    let dx = target[0] - s[0], dy = target[1] - s[1], dz = target[2] - s[2];
    const far = Math.hypot(dx, dy, dz) || 1e-6, len = Math.min(Math.max(far, Math.abs(l1 - l2) + 0.01), (l1 + l2) * 0.998);
    dx /= far; dy /= far; dz /= far;
    const a = (l1 * l1 - l2 * l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const k = pole[0] * dx + pole[1] * dy + pole[2] * dz;
    let px = pole[0] - dx * k, py = pole[1] - dy * k, pz = pole[2] - dz * k;
    const pl = Math.hypot(px, py, pz) || 1; px /= pl; py /= pl; pz /= pl;
    const e: V3 = [dx * a + px * h, dy * a + py * h, dz * a + pz * h];
    this.setGlobal(upper, betweenQ(r1, e));
    this.setGlobal(lower, betweenQ(r2, [dx * len - e[0], dy * len - e[1], dz * len - e[2]]));
    return this;
  }

  copy(o: Pose): this {
    for (let i = 0; i < this.n; i++) { this.rot[i] = [...o.rot[i]]; this.off[i] = [...o.off[i]]; this.size[i] = [...o.size[i]]; }
    return this;
  }
  /** Moves this pose toward another. 0 keeps it, 1 becomes the other. */
  mix(o: Pose, t: number): this {
    if (t <= 0) return this;
    for (let i = 0; i < this.n; i++) {
      const a = this.rot[i], b = o.rot[i], s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
      let l = 0;
      for (let k = 0; k < 4; k++) { a[k] += (b[k] * s - a[k]) * t; l += a[k] * a[k]; }
      l = Math.sqrt(l) || 1; for (let k = 0; k < 4; k++) a[k] /= l;
      for (let k = 0; k < 3; k++) { this.off[i][k] += (o.off[i][k] - this.off[i][k]) * t; this.size[i][k] += (o.size[i][k] - this.size[i][k]) * t; }
    }
    return this;
  }

  /**
   * Writes one 3x4 matrix per bone (rows, 12 floats) that takes rest-pose points straight to the world.
   * `place` is the actor's position, `spin` its turn, `zoom` its overall size.
   */
  write(out: Float32Array, at: number, place: V3, spin: Quat, zoom = 1): void {
    const M = scratch;
    for (let i = 0; i < this.n; i++) {
      const { parent, at: r } = this.bones[i], [x, y, z, w] = this.rot[i], s = this.size[i], o = this.off[i];
      const l = [
        (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y - z * w) * s[1], 2 * (x * z + y * w) * s[2], 0,
        2 * (x * y + z * w) * s[0], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z - x * w) * s[2], 0,
        2 * (x * z - y * w) * s[0], 2 * (y * z + x * w) * s[1], (1 - 2 * (x * x + y * y)) * s[2], 0,
      ];
      let p: ArrayLike<number>, po = 0;
      if (parent < 0) { p = base(place, spin, zoom); l[3] = r[0] + o[0]; l[7] = r[1] + o[1]; l[11] = r[2] + o[2]; }
      else { p = M; po = parent * 12; const pa = this.bones[parent].at; l[3] = r[0] - pa[0] + o[0]; l[7] = r[1] - pa[1] + o[1]; l[11] = r[2] - pa[2] + o[2]; }
      for (let a = 0; a < 3; a++) for (let c = 0; c < 4; c++)
        M[i * 12 + a * 4 + c] = p[po + a * 4] * l[c] + p[po + a * 4 + 1] * l[4 + c] + p[po + a * 4 + 2] * l[8 + c] + (c === 3 ? p[po + a * 4 + 3] : 0);
    }
    // Fold in the rest offset so that the shader multiplies rest-pose points directly.
    for (let i = 0; i < this.n; i++) {
      const r = this.bones[i].at;
      for (let a = 0; a < 3; a++) {
        const q = i * 12 + a * 4, k = at + q;
        out[k] = M[q]; out[k + 1] = M[q + 1]; out[k + 2] = M[q + 2];
        out[k + 3] = M[q + 3] - M[q] * r[0] - M[q + 1] * r[1] - M[q + 2] * r[2];
      }
    }
  }
}
const scratch = new Float64Array(12 * 64);
function base(p: V3, [x, y, z, w]: Quat, s: number): number[] {
  return [
    (1 - 2 * (y * y + z * z)) * s, 2 * (x * y - z * w) * s, 2 * (x * z + y * w) * s, p[0],
    2 * (x * y + z * w) * s, (1 - 2 * (x * x + z * z)) * s, 2 * (y * z - x * w) * s, p[1],
    2 * (x * z - y * w) * s, 2 * (y * z + x * w) * s, (1 - 2 * (x * x + y * y)) * s, p[2],
  ];
}

/** What an animator may know: only things that come from an ActorView. */
export interface Beat {
  action: ActionId;
  /** Seconds in this action. */
  t: number;
  /** Metres walked. */
  stride: number;
  /** Metres per second over the ground, and upward. */
  speed: number; rise: number;
  pitch: number;
  hurt: number;
  tint: number;
  /** A gentle creature that has noticed the viewer: how far to turn the head from straight ahead (radians, right hand rule, nose down is positive) and how attentive it is, 0..1. Only the picture knows about it. */
  regard?: { yaw: number; pitch: number; k: number };
  /** Not grown yet. */
  young?: boolean;
  /** What it did just before, for a move that swings on into the next one. */
  after?: string;
  /** For animals: steps added up from frame to frame. Only the picture knows about it. */
  pace?: Pace;
}
export type Animator = (p: Pose, b: Beat) => void;

export const TAU = Math.PI * 2;
export const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export const ease = (t: number) => { const c = clamp01(t); return c * c * (3 - 2 * c); };
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Rises over `up` seconds, holds, and falls again over `down` seconds before `end`. */
export const pulse = (t: number, up: number, end: number, down: number) => Math.min(ease(t / up), ease((end - t) / down));
/** A small habit that comes back every `every` seconds: 0, then up to 1 and back, starting at `from` and lasting `length`. */
export const spell = (t: number, every: number, from: number, length: number, soft = 0.35): number => pulse((t % every) - from, soft, length, soft);
/** Values at times, eased between: keys are [time, value]. */
export function track(t: number, keys: readonly (readonly [number, number])[]): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (t < keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], ease((t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0])));
  return keys[keys.length - 1][1];
}
