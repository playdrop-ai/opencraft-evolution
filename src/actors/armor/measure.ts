/** Takes the measure of a body: how wide and how deep it is at every height of its trunk and along every limb, clothes and all. */
import { dot, mix, type Axis, type V3, type Weigh } from "./smith";

export interface Figure {
  /** Corners of the body at rest, `stride` numbers each, and four bones with their pull for each. */
  spots: ArrayLike<number>; stride: number; bones: ArrayLike<number>; pull: ArrayLike<number>;
  names: readonly string[]; at: (bone: string) => V3; eye: V3; /** Hide of bones: next to nothing to go around. */ thin: boolean;
}
/** Half the depth and half the width of a slice, and where its middle lies. */
export interface Slice { mu: number; mv: number; hu: number; hv: number }
export interface Range { /** What it is at least: the measure of a slim person. */ hu: number; hv: number; /** No more than this many times as much: a hood or a braid does not count. */ most?: number }

/**
 * The bones a sheet follows, taken from the cloth under it: at every place along the axis what the body does there on the whole. All
 * around a slice moves alike, so a ring stays a ring, and nothing comes through it when a joint bends.
 */
export function follow(b: Figure, own: readonly string[], on: Axis, t0: number, t1: number, count = 8): Weigh {
  const { spots, stride, bones, pull, names } = b, mine = flags(b, own), n = names.length, sums = new Float64Array((count + 1) * n), corners = spots.length / stride, wide = (t1 - t0) / count, off = dot(on.o, on.a) + t0;
  for (let i = 0; i < corners; i++) {
    const j = i * 4; if (!(mine[bones[j]] && pull[j]) && !(mine[bones[j + 1]] && pull[j + 1]) && !(mine[bones[j + 2]] && pull[j + 2]) && !(mine[bones[j + 3]] && pull[j + 3])) continue;
    const s = i * stride, row = Math.round((spots[s] * on.a[0] + spots[s + 1] * on.a[1] + spots[s + 2] * on.a[2] - off) / wide); if (row < 0 || row > count) continue;
    for (let k = j; k < j + 4; k++) if (mine[bones[k]]) sums[row * n + bones[k]] += pull[k];
  }
  const shares = Array.from({ length: count + 1 }, (_, row) => { const own = sums.subarray(row * n, row * n + n), all = own.reduce((s, x) => s + x, 0); return all ? own.map((x) => x / all) : null; });
  const near = (row: number): Float64Array => { for (let d = 0; d <= count; d++) { const m = shares[row - d] ?? shares[row + d]; if (m) return m; } const only = new Float64Array(n); only[names.indexOf(own[0])] = 1; return only; };
  // Thousands of corners ask, so what two slices share is laid out once.
  const pairs = Array.from({ length: count }, (_, row) => { const a = near(row), c = near(row + 1); return names.flatMap((name, i) => (a[i] || c[i] ? [[name, a[i], c[i]] as const] : [])); });
  return (p) => {
    const x = Math.min(count, Math.max(0, (dot(p, on.a) - off) / wide)), row = Math.min(count - 1, Math.floor(x));
    return pairs[row].map(([bone, a, c]) => [bone, mix(a, c, x - row)] as const).sort((p, q) => q[1] - p[1]);
  };
}
/** Which bones are meant, by their numbers. */
const flags = (b: Figure, own: readonly string[]): Uint8Array => { const f = new Uint8Array(256); for (const name of own) { const at = b.names.indexOf(name); if (at >= 0) f[at] = 1; } return f; };

/** Points of the body that hang mostly on the given bones. */
export function pointsOf(b: Figure, own: readonly string[]): V3[] {
  const mine = flags(b, own), out: V3[] = [], count = b.spots.length / b.stride;
  for (let i = 0; i < count; i++) {
    let best = -1, bone = 0; for (let k = 0; k < 4; k++) if (b.pull[i * 4 + k] > best) { best = b.pull[i * 4 + k]; bone = b.bones[i * 4 + k]; }
    if (mine[bone]) out.push([b.spots[i * b.stride], b.spots[i * b.stride + 1], b.spots[i * b.stride + 2]]);
  }
  return out;
}

/** How round a slice is: 2 is an ellipse, more has corners. */
export const ROUND = 2.5;
/** Way from the middle of a slice to its edge at an angle. */
export const reach = (s: Slice, f: number, round = ROUND): number => (Math.abs(Math.cos(f) / s.hu) ** round + Math.abs(Math.sin(f) / s.hv) ** round) ** (-1 / round);

/** Slices of a limb, smoothed along it: ask for any place between `t0` and `t1`. */
export function slices(points: readonly V3[], on: Axis, t0: number, t1: number, least: Range, count = 12): (t: number) => Slice {
  const wide = (t1 - t0) / count, raw: Slice[] = [], { o, a, u: U, v: V } = on, w = [dot(o, a) + t0, dot(o, U), dot(o, V)];
  /** Least and most along both sides in every slice, and how many points are in it. A slice looks a little beyond its neighbours. */
  const lo = new Float64Array(count * 2 + 2).fill(1e9), hi = new Float64Array(count * 2 + 2).fill(-1e9), any = new Uint32Array(count + 1), REACH = 1.2;
  const spots = points.map((p): V3 => [(dot(p, a) - w[0]) / wide, dot(p, U) - w[1], dot(p, V) - w[2]]);
  for (const [x, u, v] of spots) for (let n = Math.max(0, Math.ceil(x - REACH)); n <= Math.min(count, x + REACH); n++) { const i = n * 2; any[n]++; if (u < lo[i]) lo[i] = u; if (u > hi[i]) hi[i] = u; if (v < lo[i + 1]) lo[i + 1] = v; if (v > hi[i + 1]) hi[i + 1] = v; }
  for (let n = 0; n <= count; n++) {
    const [u0, v0, u1, v1] = [lo[n * 2], lo[n * 2 + 1], hi[n * 2], hi[n * 2 + 1]];
    const most = least.most ?? 1.7, half = (lo: number, hi: number, min: number) => Math.min(min * most, Math.max(min, (hi - lo) / 2));
    // Where next to nothing of the body is, the slim measure stands around the axis.
    raw.push(any[n] < 3 ? { mu: 0, mv: 0, hu: least.hu, hv: least.hv } : { mu: (u0 + u1) / 2, mv: (v0 + v1) / 2, hu: half(u0, u1, least.hu), hv: half(v0, v1, least.hv) });
  }
  const even = raw.map((_, n) => { const a = raw[Math.max(0, n - 1)], b = raw[n], c = raw[Math.min(count, n + 1)], of = (k: keyof Slice, top = false) => { const m = (a[k] + 2 * b[k] + c[k]) / 4; return top ? Math.max(m, b[k]) : m; }; return { mu: of("mu"), mv: of("mv"), hu: of("hu", true), hv: of("hv", true) }; });
  // An oval through the outermost points still cuts off what lies between them. Let it out until all but a few are inside.
  const ease = even.map(() => 1);
  for (const [x, U, V] of spots) {
    if (x < -0.6 || x > count + 0.6) continue;
    for (let n = Math.max(0, Math.floor(x)); n <= Math.min(count, Math.ceil(x)); n++) { const e = even[n], u = U - e.mu, v = V - e.mv, d = Math.hypot(u, v); if (d) ease[n] = Math.max(ease[n], Math.min(1.28, ((Math.abs(u) / e.hu) ** 2.2 + (Math.abs(v) / e.hv) ** 2.2) ** (1 / 2.2))); }
  }
  even.forEach((e, n) => { const k = Math.max(ease[n], ((ease[n - 1] ?? 1) + (ease[n + 1] ?? 1)) / 2); e.hu *= k; e.hv *= k; });
  return (t) => { const x = Math.min(count, Math.max(0, (t - t0) / wide)), n = Math.min(count - 1, Math.floor(x)), k = x - n, a = even[n], b = even[n + 1]; return { mu: mix(a.mu, b.mu, k), mv: mix(a.mv, b.mv, k), hu: mix(a.hu, b.hu, k), hv: mix(a.hv, b.hv, k) }; };
}
