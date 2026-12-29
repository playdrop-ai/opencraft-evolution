/**
 * The bracer before one's own eyes, in the Real look. What friends see is bent around a slim sleeve and follows its cloth. One's own sleeve is wider and lies in
 * folds, and at arm's length a rivet is as large as a coin. So this one is a second bracer, drawn for its owner alone: measured on that sleeve, of overlapping
 * plates with straps, buckles and round rivets. It hangs on the forearm and nothing else, for metal does not bend, and it ends before the cloth starts to
 * turn with the hand or to fold at the elbow.
 */
import { add, cross, mix, step, STRAP, STUD, Suit, type Axis, type Rim, type V3, type Weigh } from "./smith";
import { pointsOf, reach, slices, type Figure } from "./measure";
import type { Cut } from "./plates";

const UP: V3 = [0, 1, 0], ROUND = 2.2, PI = Math.PI;
/** Where it begins and ends, in shares of the way from elbow to wrist. */
export const SPAN = { from: 0.235, to: 0.865 } as const;
/** Air between the widest fold and the plate, metres. */
const AIR = 0.0035;
/** Straps, along the plate, and half their width. */
const STRAPS = [0.3, 0.68] as const, HALF = 0.0078;
/**
 * The middle of what an eye sees of a forearm that holds something, by the angle round it: measured over tools, torch, lantern and shield, it is this far from the
 * underside on both arms, mirrored. Ridge and buckles are laid out from there, in radians toward the back of the arm.
 */
const facing = (s: 1 | -1): number => PI - s * 1.2;
const RIDGE = 0.12, BUCKLE = -0.4, END = { from: -0.28, to: 0.64 } as const, LOOP = 0.32;
const away = (f: number, from: number): number => { const d = Math.abs(((f - from) % (2 * PI) + 2 * PI) % (2 * PI)); return Math.min(d, 2 * PI - d); };

/** A straight line through values, let out until none of them lies beyond it. */
function over(ts: readonly number[], vs: readonly number[]): (t: number) => number {
  const n = ts.length, mt = ts.reduce((a, b) => a + b, 0) / n, mv = vs.reduce((a, b) => a + b, 0) / n, down = ts.reduce((s, t) => s + (t - mt) ** 2, 0), slope = ts.reduce((s, t, i) => s + (t - mt) * (vs[i] - mv), 0) / down;
  const rest = Math.max(...vs.map((v, i) => v - mv - slope * (ts[i] - mt))); return (t) => mv + slope * (t - mt) + rest;
}

/** `b` is the body and `own` its arms as their owner sees them, in the same rest pose. */
export function* ownBracers(suit: Suit, b: Figure, own: Figure, cut: Cut): Generator<void> {
  suit.own = true; suit.coarse = false; suit.piece = 1;
  for (const side of ["L", "R"] as const) { yield* bracer(suit, b, own, cut, side); yield; }
  suit.own = false;
}

function* bracer(suit: Suit, b: Figure, own: Figure, cut: Cut, side: "L" | "R"): Generator<void> {
  const s = side === "L" ? 1 : -1, face = facing(s), elbow = b.at(`forearm${side}`), hand = b.at(`hand${side}`), long = Math.abs(hand[0] - elbow[0]), on: Axis = { o: elbow, a: [s, 0, 0], u: UP, v: [0, 0, s] }, rigid: Weigh = () => [[`forearm${side}`, 1]];
  const t0 = long * SPAN.from, t1 = long * SPAN.to, fine = !suit.light;
  // One smooth cone around all folds: a plate that followed each of them would be cloth again.
  const cloth = pointsOf(own, [`forearm${side}`, `hand${side}`]).filter((p) => { const t = (p[0] - elbow[0]) * s; return t > t0 - 0.02 && t < t1 + 0.015; });
  const at = slices(cloth, on, t0, t1, { hu: 0.034, hv: 0.037, most: 2.6 }, 10), ts = Array.from({ length: 11 }, (_, i) => mix(t0, t1, i / 10)), cuts = ts.map(at), mean = (of: (i: number) => number): number => cuts.reduce((a, _, i) => a + of(i), 0) / cuts.length;
  const mu = mean((i) => cuts[i].mu), mv = mean((i) => cuts[i].mv), hu = over(ts, cuts.map((c) => c.hu + Math.abs(c.mu - mu))), hv = over(ts, cuts.map((c) => c.hv + Math.abs(c.mv - mv))), mid = (): readonly [number, number] => [mu, mv];
  yield;
  /** Skin of the main plate. It opens toward the elbow, and a flat ridge runs along it where a blow would land. */
  const skin = (t: number, f: number): number => { const k = (t - t0) / (t1 - t0); return reach({ mu, mv, hu: hu(t) + AIR, hv: hv(t) + AIR }, f, ROUND) + 0.0065 * step(0.3, 0, k) + 0.0022 * Math.exp(-((away(f, face + s * RIDGE) / 0.2) ** 2)) * step(0, 0.2, k) * step(1, 0.75, k); };
  const cols = fine ? 40 : 16, rim: Rim = { out: cut.rim.out * 0.85, deep: 0.0065 }, thin: Rim = { out: 0.0022, deep: 0.0034 }, band = (from: number, to: number, more: number, rows: number, low: Rim | undefined, high: Rim | undefined, open?: (s: number) => number) =>
    suit.loft({ on, mid, from: () => mix(t0, t1, from), to: () => mix(t0, t1, to), r: (t, f) => skin(t, f) + more, rows, cols, weigh: rigid, low, high, open });
  // The main plate runs under a second one at the elbow and under a cuff at the wrist, and is darker where it does.
  band(0.05, 0.96, 0, fine ? 14 : 5, undefined, undefined, (k) => 1 - 0.6 * Math.max(step(0.2, 0.1, k), step(0.8, 0.9, k)));
  const lame = band(0, 0.17, 0.0032, fine ? 3 : 2, rim, thin), wrist = band(0.83, 1, 0.0028, fine ? 3 : 2, thin, rim);
  yield;
  if (fine) for (const [on, count, k] of [[lame, 10, 0.55], [wrist, 12, 0.5]] as const) for (let i = 0; i < count; i++) suit.stud(on(k, (i + 0.5) / count * 2 * PI), 0.0034, rigid);
  for (const k of STRAPS) { strap(suit, on, mid, mix(t0, t1, k), skin, rigid, fine, (u) => face + s * u); yield; }
}

/** A strap around the plate, its loose end laid over it, and the buckle that holds both. `round` turns a way from the middle of what the eye sees into an angle. */
function strap(suit: Suit, on: Axis, mid: () => readonly [number, number], t: number, skin: (t: number, f: number) => number, weigh: Weigh, fine: boolean, round: (u: number) => number): void {
  const lip: Rim = { out: 0.0009, deep: 0.0032, sub: STRAP }, r = (more: number) => (q: number, f: number): number => skin(q, f) + more, belt = { on, mid, weigh, sub: STRAP, rows: fine ? 2 : 1, low: lip, high: lip };
  const arc = (a: number, b: number): readonly [number, number] => { const [p, q] = [round(a), round(b)]; return p < q ? [p, q] : [q, p]; };
  const ring = suit.loft({ ...belt, from: () => t - HALF, to: () => t + HALF, r: r(0.0026), cols: fine ? 32 : 14 });
  if (!fine) return;
  // The end comes out of the buckle and narrows to a tip.
  const last = round(END.to), tip = (f: number): number => (HALF - 0.0008) * mix(0.25, 1, step(0, 0.24, Math.abs(f - last)) ** 0.6);
  const tail = suit.loft({ ...belt, from: (f) => t - tip(f), to: (f) => t + tip(f), r: r(0.0049), arc: arc(END.from, END.to), cols: 9, sides: lip });
  for (const u of [-0.04, 0.16]) suit.stud(tail(0.5, round(u)), 0.0019, weigh);
  // A frame of four bars, bent a little less than the arm, and its pin.
  const m = ring(0.5, round(BUCKLE)), a: V3 = on.a, axes = [a, cross(m.n, a), m.n] as const, put = (x: number, y: number, up: number, size: V3): void => suit.block(add(add(add(m.p, a, x), axes[1], y), m.n, up), size, weigh, STUD, 0.0009, axes);
  const wide = HALF + 0.0028, tall = 0.0088, bar = 0.0017;
  for (const e of [1, -1]) { put(e * wide, 0, 0.0021, [bar, tall + bar, bar]); put(0, e * tall, 0.0024, [wide, bar, bar]); }
  put(0, 0, 0.0039, [0.0012, tall, 0.0011]);
  // The loop that keeps the end down.
  suit.loft({ ...belt, from: () => t - HALF - 0.0012, to: () => t + HALF + 0.0012, r: r(0.0066), arc: arc(LOOP, LOOP + 0.12), rows: 2, cols: 2, sides: lip });
}
