/**
 * What grows and what is baked, for the Real look, where it lies in one's own hand a forearm before the eye. A lathe makes a toy of an apple there, and three balls on
 * a loaf are three balls. So a fruit has five lobes and a hollow for its stalk, bread is cut into and has torn open there, a root is pinched by rings and grows hair,
 * and a sheaf is straw and bearded ears under twisted twine.
 *
 * Only the skin is new. Every solid keeps the shape that a hand feels, that shade is worked out from and that the other looks draw: see `drawnAs`. No skin that a hand
 * lies on is more than two or three millimetres of the sculpt off that, but where it is cut inward. Runs in the mesh worker, so nothing may import three.js.
 */
import type { PolySink } from "../mesh/poly";
import { hash3, noise3, type Paint } from "../sculpt/model";
import type { Prim, V3 } from "../sculpt/prims";

type P = [number, number, number];
const TAU = Math.PI * 2;
const clamp = (x: number): number => Math.min(1, Math.max(0, x)), lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** 0 at `a`, 1 at `b`, whichever of them is larger. */
const soft = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const bell = (x: number, wide: number): number => Math.exp(-((x / wide) ** 2));
const less = (a: V3, b: V3): P => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], plus = (a: V3, b: V3, k = 1): P => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const times = (a: V3, k: number): P => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: V3, b: V3): P => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3): P => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** Triangles this long and longer are for a thing some steps away: there the small things are left out. */
const FAR = 0.015;

/**
 * Which food a corner is part of, for the pixels that draw its peel, its crust or its skin (`draw/food.ts`). It travels where Toon keeps the distance to a seam. Real has
 * no seams, and everything else has 255 there.
 */
export const FOOD = { fruit: 1, crust: 2, root: 3 } as const;
export type Food = (typeof FOOD)[keyof typeof FOOD];
/**
 * What a board says there, for the pixels that draw its wood (`draw/wear.ts`): it is no haft, and has no foot that stands in the mud. Only parts that Real alone draws may say it. To
 * Toon a number as low as this is a seam, and it would lay brass over all of it.
 */
export const BOARD = 4;
/** Tells every corner that is drawn into `out` what it is part of. */
const telling = (out: PolySink, what: number): PolySink => { const told = out as PolySink & { seam?(at: number, share: number): void }; return { vertex: (...v) => { const at = out.vertex(...v); told.seam?.(at, what / 255); return at; }, tri: (a, b, c) => out.tri(a, b, c) }; };
/** The same solid with the same skin, that says what it is. */
export const tagged = (solid: Prim, what: number): Prim => ({ ...solid, exact: (out, detail) => solid.exact(telling(out, what), detail) });
type Draw = (out: PolySink, fine: boolean) => void;
/** Gives solids another skin and leaves them as they are in all else. The first one draws for all of them. */
export function drawnAs(solids: readonly Prim[], draw: Draw, food?: Food): Prim[] {
  return solids.map((p, i) => ({ ...p, exact: (out: PolySink, detail: number): void => {
    if (!i) draw(food === undefined ? out : telling(out, food), detail <= FAR);
  } }));
}

/**
 * Draws rings of points as one soft skin. Each ring goes round from u to v, where u x v leads on to the next one, and closes on itself. A ring that is a single point
 * is an end.
 */
function skin(out: PolySink, rings: readonly (readonly P[])[]): void {
  const last = rings.length - 1, n = rings[0].length, end = rings.map((ring) => ring.every((p) => p.every((v, k) => v === ring[0][k])));
  const ids = rings.map((ring, i) => {
    const on = rings[Math.min(last, i + 1)], back = rings[Math.max(0, i - 1)];
    if (!end[i]) return ring.map((p, j) => out.vertex(...p, ...unit(cross(less(ring[(j + 1) % n], ring[(j + n - 1) % n]), less(on[j], back[j]))), 0, false));
    // It looks where the faces around it look: up out of a hollow, and out of a tip.
    let way: P = [0, 0, 0]; for (let j = 0; j < n; j++) { const k = (j + 1) % n; way = plus(way, i ? cross(less(back[k], back[j]), less(ring[0], back[j])) : cross(less(on[k], ring[0]), less(on[j], ring[0]))); }
    const id = out.vertex(...ring[0], ...unit(way), 0, false); return ring.map(() => id);
  });
  for (let i = 0; i < last; i++) for (let j = 0; j < n; j++) {
    const k = (j + 1) % n; if (!end[i]) out.tri(ids[i][j], ids[i][k], ids[i + 1][k]); if (!end[i + 1]) out.tri(ids[i][j], ids[i + 1][k], ids[i + 1][j]);
  }
}
/** A smooth way through places. They lie at 0, 1, 2 and so on. */
function along(on: readonly V3[], t: number): P {
  // The last place itself, to the last digit: there a skin closes in one point.
  const last = on.length - 1; if (t >= last) return [...on[last]];
  const k = Math.max(0, Math.floor(t)), u = t - k, [a, b, c, d] = [on[Math.max(0, k - 1)], on[k], on[k + 1], on[Math.min(last, k + 2)]];
  return [0, 1, 2].map((i) => b[i] + 0.5 * u * (c[i] - a[i] + u * (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i] + u * (3 * (b[i] - c[i]) + d[i] - a[i])))) as P;
}
const steps = (n: number): number[] => Array.from({ length: n + 1 }, (_, i) => i / n);
/** A stalk, a kernel, a cord: round about a line through places, `thick` by the share of the way along it, with an end at both ends. `press` pushes its side in and out. */
function stalk(out: PolySink, on: readonly V3[], ts: readonly number[], around: number, thick: (t: number) => number, press: (angle: number, t: number) => number = () => 1): void {
  const at = (t: number): P => along(on, clamp(t) * (on.length - 1)), way = (t: number): P => unit(less(at(t + 0.01), at(t - 0.01)));
  const first = way(0); let u = unit(cross(first, Math.abs(first[1]) > 0.8 ? [0, 0, 1] : [0, 1, 0]));
  const rings = ts.map((t) => {
    // The ring turns no more than the line does.
    const to = way(t), c = at(t), r = thick(t); u = unit(plus(u, to, -dot(u, to))); const v = cross(to, u);
    return Array.from({ length: around }, (_, j): P => { const a = (j / around) * TAU, k = r * press(a, t); return plus(plus(c, u, Math.cos(a) * k), v, Math.sin(a) * k); });
  });
  const tip = (t: number, s: number): P[] => { const p = plus(at(t), way(t), s * thick(t) * 0.7); return Array.from({ length: around }, (): P => [...p]); };
  skin(out, [tip(ts[0], -1), ...rings, tip(ts[ts.length - 1], 1)]);
}
/** A leaflet or a bristle from its foot to its tip, seen from both sides. `side` is half of how wide it is, `fold` how far its two halves are bent up. */
function blade(out: PolySink, foot: V3, tip: V3, side: V3, fold: V3 = [0, 0, 0]): void {
  const mid = plus(plus(foot, less(tip, foot), 0.42), fold);
  for (const [a, b, c] of [[foot, plus(mid, side), tip], [foot, tip, plus(mid, side, -1)]] as const) {
    const n = unit(cross(less(b, a), less(c, a)));
    for (const s of [1, -1]) { const [i, j, k] = [a, b, c].map((p) => out.vertex(p[0], p[1], p[2], n[0] * s, n[1] * s, n[2] * s, 0, false)); if (s > 0) out.tri(i, j, k); else out.tri(i, k, j); }
  }
}

type Tone = readonly [number, number, number];
/** Between two paints, in steps of four, so that a thing brings some dozens of colours along and not thousands. */
const tone = (a: Tone, b: Tone, t: number, by = 1): string => `#${a.map((v, k) => Math.min(252, Math.max(0, Math.round((lerp(v, b[k], clamp(t)) * by) / 4) * 4)).toString(16).padStart(2, "0")).join("")}`;
const cloud = (x: number, y: number, z: number, f: number, seed = 0): number => noise3(x * f + seed, y * f + seed, z * f + seed) - 0.5;

// --- the apple ------------------------------------------------------------------------------------------------------
/** Half an apple, cut through the core: how far out and how high, from its dry end below over the cheek and the shoulder down into the hollow of the stalk. */
const HALF: readonly V3[] = ([[0, 0.0145], [0.0075, 0.0125], [0.0165, 0.0065], [0.0265, 0.0018], [0.038, 0.0004], [0.0505, 0.005], [0.0635, 0.0175], [0.0735, 0.0355], [0.0788, 0.0555], [0.0782, 0.0735], [0.0712, 0.0895], [0.0592, 0.1032],
  [0.0455, 0.1096], [0.0335, 0.1108], [0.0235, 0.106], [0.0155, 0.0975], [0.009, 0.0895], [0.004, 0.0855], [0, 0.0845]] as const).map(([r, y]) => [r, y, 0]);
/** Five seeds, five lobes: they stand out below, where the flower was, and once more round the hollow. No side is like another, for one of them had the sun. */
function cheek(a: number, t: number): P {
  const [r, y] = along(HALF, t), wide = r / 0.08, crown = soft(0.082, 0.111, y), sole = soft(0.034, 0.004, y), five = Math.cos(5 * a + 0.6) * (0.8 + 0.2 * Math.cos(a + 2)), sun = Math.cos(a - 0.9);
  const k = r * (1 + five * (0.011 + 0.017 * crown + 0.038 * sole) + 0.015 * sun + 0.011 * Math.cos(2 * a + 0.4) + (noise3(Math.sin(a) * 2 + 5, y * 32, Math.cos(a) * 2 + 5) - 0.5) * 0.016);
  return [Math.sin(a) * k, y + wide * (crown * (five * 0.0021 + sun * 0.0026) + sole * (1 + five) * 0.0009), Math.cos(a) * k];
}
export const peel = (solid: Prim): Prim[] => drawnAs([solid], (out, fine) => {
  const rows = fine ? 32 : 14, around = fine ? 40 : 15; skin(out, steps(rows).map((s) => Array.from({ length: around }, (_, j) => cheek((j / around) * TAU, s * (HALF.length - 1)))));
}, FOOD.fruit);
/** Red where the sun was and yellow green where a leaf lay on it, round the stalk and below. The pixels read from this how ripe a place is, and streak it. */
const RIPE: Tone = [149, 57, 49], UNRIPE: Tone = [188, 168, 92];
export const ripened: Paint = (x, y, z) => {
  const r = Math.hypot(x, z), hollow = y > 0.06 ? soft(0.043, 0.014, r) : 0;
  return tone(UNRIPE, RIPE, 0.8 + 0.24 * Math.cos(Math.atan2(x, z) - 0.9) - hollow * 0.62 - soft(0.034, 0.004, y) * 0.4 + cloud(x, y, z, 21, 40) * 0.75);
};
/** The stalk is as thin as a match, bent by the weight it carried, and ends in the knot by which it hung. */
export const stem = (solid: Prim): Prim[] => drawnAs([solid], (out, fine) => stalk(out, [[0, 0.083, 0], [0.0008, 0.099, 0.0002], [0.0042, 0.119, 0.0014], [0.0092, 0.1345, 0.003], [0.0126, 0.1435, 0.0042]], fine ? [0, 0.12, 0.3, 0.5, 0.7, 0.84, 0.92, 1] : [0, 0.5, 1], fine ? 8 : 5,
  (t) => 0.0029 + 0.0016 * soft(0.2, 0, t) + 0.0022 * soft(0.78, 0.96, t), (a, t) => 1 + 0.1 * Math.cos(3 * a + t * 5)));
/**
 * Its leaf comes out of the stalk and lies along the flat one that the other looks draw: it is as long and looks the same way, or that one would throw its shade on it. It is
 * bent back toward its tip and hollow along the middle, with a wavy rim. `vein` draws the rib in it instead.
 */
export const leaf = (solid: Prim, vein: boolean): Prim[] => drawnAs([solid], (out, fine) => {
  const FACE: V3 = [0.16, -0.3, 0.94], spine = (t: number): P => plus(plus([0.0066, 0.1265, 0.0022], [0.052, 0.0243, 0.0008], t), FACE, 0.0032 * Math.sin(Math.PI * t) - 0.002 * t * t);
  if (vein) { stalk(out, steps(4).map((t) => plus(spine(t * 0.94), FACE, 0.0003)), steps(fine ? 6 : 2), 4, (t) => 0.0011 * (1 - 0.7 * t)); return; }
  const side: P = unit([0.44, -0.83, -0.34]), across = fine ? [-1, -0.62, -0.24, 0, 0.24, 0.62, 1] : [-1, 0, 1], ts = steps(fine ? 11 : 4);
  const net = ts.map((t) => {
    const on = unit(less(spine(t + 0.01), spine(t - 0.01))), up = unit(cross(side, on)), wide = 0.0152 * Math.sin(Math.PI * Math.min(1, t * 0.97 + 0.03) ** 0.82) ** 0.85;
    return across.map((s) => plus(plus(spine(t), side, s * wide * (1 + 0.05 * Math.sin(t * 34 + s))), up, wide * (0.22 * s * s + 0.07 * Math.sin(t * 19 + s * 2) * Math.abs(s))));
  });
  for (const s of [1, -1]) {
    const ids = net.map((row, i) => row.map((p, j) => {
      const n = unit(cross(less(row[Math.min(row.length - 1, j + 1)], row[Math.max(0, j - 1)]), less(net[Math.min(net.length - 1, i + 1)][j], net[Math.max(0, i - 1)][j]))); return out.vertex(...plus(p, n, s * 0.0004), n[0] * s, n[1] * s, n[2] * s, 0, false);
    }));
    for (let i = 0; i < net.length - 1; i++) for (let j = 0; j < across.length - 1; j++) { const [a, b, c, d] = [ids[i][j], ids[i][j + 1], ids[i + 1][j], ids[i + 1][j + 1]]; if (s > 0) { out.tri(a, b, d); out.tri(a, d, c); } else { out.tri(a, d, b); out.tri(a, c, d); } }
  }
});
export const foliage = (dark: Tone, light: Tone): Paint => (x, y, z) => tone(dark, light, 0.5 + cloud(x, y, z, 46, 9) * 1.1 + cloud(x, y, z, 150, 3) * 0.5);

// --- the loaf -------------------------------------------------------------------------------------------------------
const TURN = (32 * Math.PI) / 180;
/**
 * Three cuts with a blade before the loaf went into the oven. `x cos - z sin` runs across them and `x sin + z cos` along them; they lie `apart` across and are each moved on
 * by `shift`. `long` and `wide` are half of a cut. The oven tore them open into lenses: see `opening`. The pixels draw their borders from the same numbers.
 */
export const SCORES = { cos: Math.cos(TURN), sin: Math.sin(TURN), apart: 0.06 * Math.cos(TURN), shift: 0.06 * Math.sin(TURN), long: 0.046, wide: 0.0132, deep: 0.0088 } as const;
/** How much wider the middle cut has torn than those beside it: these for 1, n and n x n, where n is -1, 0 or 1. */
export const TORN = [1.08, 0.03, -0.1] as const;
/** Half of how wide a cut has opened there, and how much of its depth it has. */
function opening(n: number, l: number): { wide: number; deep: number } { const lens = Math.max(0, 1 - (l / SCORES.long) ** 2); return { wide: SCORES.wide * (TORN[0] + TORN[1] * n + TORN[2] * n * n) * lens ** 0.75, deep: Math.sqrt(lens) }; }
/** Where a place on the crust lies in the nearest cut: across it, -1 and 1 being its borders, and how deep the cut is there. */
export function scored(x: number, z: number): { q: number; deep: number } {
  const across = x * SCORES.cos - z * SCORES.sin, n = Math.max(-1, Math.min(1, Math.round(across / SCORES.apart))), { wide, deep } = opening(n, x * SCORES.sin + z * SCORES.cos - n * SCORES.shift); return { q: (across - n * SCORES.apart) / Math.max(wide, 1e-4), deep };
}
/** The dough is one body: where its two solids meet it runs from one into the other. `cuts` are what the other looks lay on it. They are not drawn, but a hand still feels them. */
export function crust(dough: readonly [Prim, Prim], cuts: readonly Prim[]): Prim[] {
  const SMOOTH = 0.012, body = (x: number, y: number, z: number): number => { const a = dough[0].d(x, y, z), b = dough[1].d(x, y, z), h = Math.max(SMOOTH - Math.abs(a - b), 0) / SMOOTH; return Math.min(a, b) - h * h * SMOOTH * 0.25; };
  const CORE = 0.04, edge = (to: (r: number) => P): P => { let lo = 0, hi = 0.15; for (let i = 0; i < 16; i++) { const r = (lo + hi) / 2; if (body(...to(r)) < 0) lo = r; else hi = r; } return to((lo + hi) / 2); };
  /** Presses the crust in where it was cut. One side of a cut stands up as a thin lip that leans over it, and from there its floor rises to the other. */
  const pressed = (p: P): P => {
    const E = 0.0004, [x, y, z] = p, n = unit([body(x + E, y, z) - body(x - E, y, z), body(x, y + E, z) - body(x, y - E, z), body(x, y, z + E) - body(x, y, z - E)]), { q, deep } = scored(x, z), top = deep * soft(0.054, 0.07, y);
    const lip = top * bell(q + 1.12, 0.24), floor = -SCORES.deep * top * soft(-1.04, -0.78, q) * (1 - 0.86 * soft(-0.35, 1, q)) * soft(1.24, 1, q), heave = (cloud(x, y, z, 27, 13) * 0.0034 + cloud(x, y, z, 74, 5) * 0.0012) * soft(0, 0.02, y);
    const o = plus(p, n, floor + lip * 0.0027 + top * bell(q - 1.3, 0.3) * 0.0008 + heave); return [o[0] + lip * 0.0021 * SCORES.cos, o[1], o[2] - lip * 0.0021 * SCORES.sin];
  };
  return drawnAs([...dough, ...cuts], (out, fine) => {
    // Rings lie in the way of the cuts and follow their borders, so that few of them are enough for a sharp one. Each says how far along the loaf it is by how far it is aside.
    type Ring = (z: number) => number;
    const row = (n: number, q: number): Ring => (z) => {
      const near = z / SCORES.cos, open = (l: number): number => { const o = opening(n, l).wide, whole = opening(n, 0).wide; return Math.max(o, whole * lerp(0.4, 1, soft(SCORES.long, SCORES.long * 1.6, Math.abs(l)))); };
      return (n * SCORES.apart + q * open(near + (q * open(near) * SCORES.sin) / SCORES.cos)) / SCORES.cos + (z * SCORES.sin) / SCORES.cos;
    };
    const qs = fine ? [-1.42, -1.14, -1, -0.8, -0.42, 0.1, 0.6, 1, 1.24, 1.46] : [-1.2, -0.7, 0.3, 1.2], cut = [-1, 0, 1].map((n) => qs.map((q) => row(n, q))), between = (a: Ring, b: Ring, t: number): Ring => (z) => lerp(a(z), b(z), t);
    const poles = [-1, 1].map((s) => edge((r) => [s * r, CORE, 0])), ends = fine ? [0.24, 0.45, 0.63, 0.78, 0.9, 0.97] : [0.5, 0.85];
    const rings: Ring[] = [...[...ends].reverse().map((g) => between(cut[0][0], () => poles[0][0], g)), ...cut[0], between(cut[0][qs.length - 1], cut[1][0], 0.5), ...cut[1], between(cut[1][qs.length - 1], cut[2][0], 0.5), ...cut[2], ...ends.map((g) => between(cut[2][qs.length - 1], () => poles[1][0], g))];
    const half = fine ? [6, 12, 18, 24, 30, 36, 42, 48, 55, 64, 75, 88, 103, 118, 131, 144, 161] : [30, 60, 100, 140], angles = [0, ...half, 180, ...[...half].reverse().map((a) => 360 - a)].map((a) => (a * Math.PI) / 180), pole = (p: P): P[] => angles.map((): P => [...p]);
    skin(out, [pole(poles[0]), ...rings.map((x) => angles.map((a) => pressed(edge((r) => { const z = Math.sin(a) * r; return [x(z), CORE + Math.cos(a) * r, z]; })))), pole(poles[1])]);
  }, FOOD.crust);
}
const GOLDEN: Tone = [184, 121, 58], BAKED: Tone = [112, 60, 26];
/** The oven browns what is highest and what is thin first. */
export const baked: Paint = (x, y, z) => tone(GOLDEN, BAKED, 0.14 + 0.42 * soft(0.036, 0.094, y) + 0.3 * soft(0.088, 0.126, Math.abs(x)) + 0.42 * soft(0.01, 0, y) + cloud(x, y, z, 24, 31) * 0.9 + cloud(x, y, z, 78, 17) * 0.4);

// --- the carrot -----------------------------------------------------------------------------------------------------
/** Half a root: how far out and how high, from its tail to where the leaves come out. */
const TAPER: readonly V3[] = ([[0, 0], [0.0022, 0.0012], [0.0045, 0.009], [0.0085, 0.0205], [0.0128, 0.0335], [0.0172, 0.048], [0.0208, 0.0645], [0.0247, 0.082], [0.0278, 0.1], [0.0307, 0.118], [0.0352, 0.1365], [0.0386, 0.1535], [0.0402, 0.171], [0.0396, 0.186],
  [0.0358, 0.1965], [0.0275, 0.2035], [0.0175, 0.2055], [0.0105, 0.2035], [0, 0.2025]] as const).map(([r, y]) => [r, y, 0]);
/** Where the soil has pinched it: at which place of `TAPER`, on which side, how far round to either side, how deep. */
const PINCHED = [[5, 0.6, 1.3, 0.7], [5.85, 3.4, 1.8, 1], [6.7, 1.9, 1.2, 0.8], [7.6, 5.1, 1.6, 1], [8.45, 0.2, 2, 1.1], [9.3, 2.8, 1.3, 0.8], [10.2, 4.4, 1.7, 1.25], [11.05, 1.2, 1.5, 1], [11.9, 3.7, 1.9, 1.15], [12.7, 5.6, 1.4, 0.9]] as const;
function flank(a: number, t: number, pinch: number, beside: number): P {
  const ring = PINCHED[pinch]; let deep = 0;
  if (ring) { const off = Math.abs(((a - ring[1] + Math.PI * 3) % TAU) - Math.PI); t += 0.055 * Math.sin(a + pinch * 2.1) + 0.03 * Math.sin(3 * a + pinch); deep = soft(ring[2], ring[2] * 0.45, off) * ring[3] * (beside ? -0.0003 : 0.0012); }
  const [r, y] = along(TAPER, t), grown = soft(0, 0.03, y), k = r * (1 + (noise3(Math.sin(a) * 1.6 + 7, y * 29, Math.cos(a) * 1.6 + 7) - 0.5) * 0.1 * grown + 0.02 * Math.cos(2 * a + y * 21)) - Math.min(deep, r * 0.2);
  // It went round a stone or two on its way down.
  const bent = grown * soft(0.2, 0.15, y) * 0.0021; return [Math.sin(a) * k + bent * Math.sin(y * 24 + 0.5), y, Math.cos(a) * k + bent * Math.sin(y * 31 + 2)];
}
export const root = (solids: readonly Prim[]): Prim[] => drawnAs(solids, (out, fine) => {
  const around = fine ? 22 : 10, ring = (t: number, pinch = -1, beside = 0): P[] => Array.from({ length: around }, (_, j) => flank((j / around) * TAU, t, pinch, beside)), IN = 0.115;
  skin(out, fine ? [...[0, 0.5, 1, 1.5, 2, 2.6, 3.2, 3.8, 4.4].map((t) => ring(t)), ...PINCHED.flatMap(([t], i) => [ring(t - IN, i, 1), ring(t, i), ring(t + IN, i, 1), ...(i < PINCHED.length - 1 ? [ring((t + PINCHED[i + 1][0]) / 2)] : [])]), ...[13.1, 13.6, 14.1, 14.6, 15.1, 15.7, 16.4, 17.2, 18].map((t) => ring(t))]
    : [0, 1, 2.5, 4, 6, 8, 10, 12, 13.5, 14.5, 15.5, 17, 18].map((t) => ring(t)));
}, FOOD.root);
/** The hairs it drank with. A fire takes them first. */
export const hairs = (solids: readonly Prim[]): Prim[] => drawnAs(solids, (out, fine) => {
  for (let i = 0; i < (fine ? 9 : 2); i++) {
    const luck = (n: number): number => hash3(i, n, 23), a = luck(1) * TAU, on = flank(a, i < 4 ? 2 + luck(2) * 2.4 : 8.6 + luck(2) * 4, -1, 0), o: P = [Math.sin(a), 0, Math.cos(a)], long = 0.008 + luck(3) * 0.009, turn = (luck(4) - 0.5) * 1.2;
    stalk(out, [plus(on, o, -0.001), plus(on, [o[0], -0.35, o[2]], long * 0.5), plus(on, [o[0] + turn * o[2], -1.1, o[2] - turn * o[0]], long)], [0, 0.5, 1], 3, (t) => 0.0006 - 0.0004 * t);
  }
});
/** Orange all the way through, deeper below. The shoulders stood in the light and are green and brown. Fire turns it dark where it is thin. */
export const rooted = (roast: boolean): Paint => {
  const [dark, light]: [Tone, Tone] = roast ? [[104, 42, 20], [168, 78, 30]] : [[178, 84, 34], [212, 120, 56]], [neck, much]: [Tone, number] = roast ? [[70, 34, 20], 0.75] : [[112, 98, 44], 0.7];
  return (x, y, z) => { const k = clamp(0.5 + cloud(x, y, z, 30, 21) * 1.1 + cloud(x, y * 2.4, z, 85, 11) * 0.5 - (roast ? soft(0.05, 0.01, y) * 0.5 : 0)), up = soft(0.187, 0.2035, y + cloud(x, y, z, 90, 2) * 0.012) * much; return tone(dark.map((v, i) => lerp(v, light[i], k)) as unknown as Tone, neck, up); };
};
/** What is left of older leaves: a ring of stubs. */
export const stubs = (solid: Prim): Prim[] => drawnAs([solid], (out, fine) => {
  for (let i = 0; i < (fine ? 8 : 4); i++) { const luck = (n: number): number => hash3(i, n, 41), a = (i + luck(1) * 0.6) * (TAU / 8) * (fine ? 1 : 2), r = 0.0085 + luck(2) * 0.003, high = 0.009 + luck(3) * 0.01, on = (k: number, y: number): P => [Math.sin(a) * k, y, Math.cos(a) * k]; stalk(out, [on(r * 0.8, 0.2005), on(r, 0.2035 + high * 0.5), on(r * 1.25, 0.2035 + high)], [0, 0.6, 1], 5, (t) => 0.0027 - 0.0009 * t); }
});
/**
 * Five stalks that come out of the root side by side and arch over, each feathered with leaves that are feathered themselves. `at` is the line of each as the solids have it,
 * from the crown to the tip. Those begin in a crown that is not drawn here, a little above the root.
 */
export const fronds = (solids: readonly Prim[], stalks: readonly { at: (t: number) => V3; turn: number }[]): Prim[] => drawnAs(solids, (out, fine) => {
  for (const [i, { at, turn }] of stalks.entries()) {
    const wide: V3 = [Math.cos(turn), 0, -Math.sin(turn)], PAIRS = fine ? 7 : 3;
    stalk(out, [[Math.sin(turn) * 0.0035, 0.1995, Math.cos(turn) * 0.0035], ...steps(6).slice(1).map(at)], steps(fine ? 8 : 3), fine ? 5 : 3, (t) => 0.0027 - 0.0019 * t);
    const feather = (from: V3, to: V3, up: V3, size: number, pairs: readonly number[]): void => {
      const d = less(to, from), on = unit(d), side = unit(cross(up, on));
      for (const t of pairs) for (const s of [-1, 1]) { const foot = plus(from, d, t), way = unit(plus(plus(on, side, s * 0.9), up, 0.25)); blade(out, foot, plus(foot, way, size * (1.15 - t * 0.5)), times(unit(cross(up, way)), size * 0.17), times(up, size * 0.07)); }
      // A stalk of its own holds it to the larger one, for a blade begins as a point.
      if (fine) stalk(out, [from, plus(from, d, 0.4)], [0, 1], 3, (t) => 0.0009 - 0.0004 * t);
      blade(out, from, to, times(side, size * 0.13), times(up, size * 0.05));
    };
    for (let p = 0; p < PAIRS; p++) for (const s of [-1, 1]) {
      const luck = (n: number): number => hash3(i * 16 + p, n + s, 29), t = 0.3 + (0.66 * (p + luck(1) * 0.4)) / PAIRS, from = at(t), on = unit(less(at(t + 0.02), at(t - 0.02))), up = unit(cross(on, wide)), long = 0.029 * (1 - (0.6 * p) / PAIRS) * (0.82 + luck(2) * 0.36);
      feather(from, plus(from, unit(plus(plus(times(wide, s * 0.88), on, 0.6), up, (luck(3) - 0.35) * 0.5)), long), up, long * 0.42, fine ? [0.34, 0.58, 0.8] : [0.6]);
    }
    const end = at(0.96), on = unit(less(at(1), at(0.94))); feather(end, plus(end, on, 0.014), unit(cross(on, wide)), 0.007, [0.3, 0.6]);
  }
});

// --- the sheaf ------------------------------------------------------------------------------------------------------
/** A stalk of the sheaf as the solids have it: its foot, where the twine holds it, and its line above that by the height, up to its ear and through it. */
export interface Corn { foot: V3; tied: V3; at: (y: number) => V3; ear: number }
/** Its middle at a height. It is straight from its foot to the twine and from there to its ear, as the solids are: a fist closes on it there. */
const middle = ({ foot, tied, at, ear }: Corn, y: number): V3 => { const low = y < tied[1], top = ear - 0.014, [a, b] = low ? [foot, tied] : [tied, at(top)]; return y < top ? plus(a, less(b, a), (y - a[1]) / (b[1] - a[1])) : at(y); };
/** Where a stalk was thick there are three straws, turned about each other a little, with a knee where a leaf once came out. */
export const straws = (solids: readonly Prim[], corn: readonly Corn[]): Prim[] => drawnAs(solids, (out, fine) => {
  // Each bends where it is tied, so it has a ring there.
  const TIE = 2 / 7;
  for (const [i, one] of corn.entries()) for (let n = 0; n < 3; n++) {
    const { foot, tied, ear } = one, luck = (k: number): number => hash3(i, n, k + 7), from = foot[1] + luck(1) * 0.012, knee = 0.46 + luck(2) * 0.16;
    const off = (y: number): P => { const a = n * (TAU / 3) + i + y * 7, r = lerp(0.0055, 0.0014, soft(0.08, ear, y)); return plus(middle(one, y), [Math.cos(a) * r, 0, Math.sin(a) * r]); };
    stalk(out, steps(7).map((t) => off(t < TIE ? lerp(from, tied[1], t / TIE) : lerp(tied[1], ear + 0.004, (t - TIE) / (1 - TIE)))), fine ? [0, 0.16, TIE, knee - 0.03, knee, knee + 0.03, 0.8, 1] : [0, TIE, 1], fine ? 5 : 3, (t) => (0.0039 - 0.0015 * t) * (t === knee ? 1.28 : 1));
  }
});
/** The ears. Kernels sit in fours round each, two and two, and lean out. Every one ends in a bristle: `beard` draws those instead. */
export const ears = (solids: readonly Prim[], corn: readonly Corn[], beard: boolean): Prim[] => drawnAs(solids, (out, fine) => {
  const LEVELS = fine ? 8 : 4;
  for (const [i, { at, ear }] of corn.entries()) for (let j = 0; j <= LEVELS; j++) for (const s of j < LEVELS ? [-1, 1] : [0]) {
    const luck = (n: number): number => hash3(i * 32 + j, n, s + 5) - 0.5, y = ear - 0.078 + (j / LEVELS) * 0.106, a = i * 1.3 + (j % 2) * (Math.PI / 2) + luck(1) * 0.4, o: V3 = [Math.cos(a) * s, 0, Math.sin(a) * s], lean = 0.0104 * (1 - 0.45 * (j / LEVELS) ** 2) + luck(2) * 0.002, high = 0.0205 + luck(3) * 0.003;
    const foot = plus(at(y), o, 0.0018), belly = plus(at(y + high * 0.5), o, lean * 0.82), tip = plus(at(y + high), o, lean);
    if (!beard) stalk(out, [foot, belly, tip], fine ? [0.08, 0.42, 0.8] : [0.5], fine ? 5 : 3, (t) => 0.0052 * Math.sin(Math.PI * (0.1 + 0.82 * t)) ** 0.8);
    else { const far = plus(plus(at(y + high + 0.036 + luck(4) * 0.018), o, lean + 0.011), [luck(5) * 0.006, 0, luck(6) * 0.006]), side = unit(cross(less(far, tip), [Math.sin(a), 0.2, -Math.cos(a)])); blade(out, plus(tip, less(tip, belly), -0.2), far, times(side, 0.00085)); }
  }
});
/**
 * Where a cord lies that is pulled tight round the straw, at a height and on the side to which `a` points, 0 being +z. It rests on the stalks that stand out furthest there, sinks into
 * them a little, and goes straight from one to the next.
 */
function tight(corn: readonly Corn[], a: number, y: number): P {
  const way: P = [Math.sin(a), 0, Math.cos(a)], at = corn.map((one) => middle(one, y)), far = at.map((p) => Math.exp(dot(p, way) * 260)), all = far.reduce((s, v) => s + v, 0);
  return plus(at.reduce<P>((s, p, i) => plus(s, p, far[i] / all), [0, 0, 0]), way, 0.0138);
}
/** Two yarns twisted into one, twice round the straw from the knot to the knot, and two ends that have come loose. */
export const twine = (solids: readonly Prim[], corn: readonly Corn[]): Prim[] => drawnAs(solids, (out, fine) => {
  const ply = (long: number) => (a: number, t: number): number => 1 + 0.17 * Math.cos(2 * (a - (t * long * TAU) / 0.023)), TURNS = 2, KNOT = 0.76, around = fine ? 6 : 4;
  // The knot is laid out on a cord 0.0268 from the middle, and goes to where the cord is. What goes round begins and ends in the heart of it.
  const to = less(tight(corn, KNOT, 0.0165), [Math.sin(KNOT) * 0.0268, 0.0165, Math.cos(KNOT) * 0.0268]), on = (...places: V3[]): P[] => places.map((p) => plus(p, to)), heart = on([0.02, 0.0185, 0.0265]), end = (t: number): number => 0.0042 + 0.0011 * soft(0.86, 1, t);
  stalk(out, [...heart, ...steps(fine ? 36 : 14).slice(1, -1).map((t) => tight(corn, KNOT + t * TURNS * TAU, lerp(0.0055, 0.0275, t))), ...heart], steps(fine ? 76 : 18), around, () => 0.006, ply(TURNS * TAU * 0.0235));
  if (!fine) return;
  stalk(out, on([0.0115, 0.021, 0.0265], [0.0215, 0.029, 0.0225], [0.0285, 0.0195, 0.0185], [0.0215, 0.0085, 0.0225], [0.0145, 0.0165, 0.0305], [0.0255, 0.0205, 0.0265]), steps(13), around, () => 0.0052, ply(0.07));
  stalk(out, on([0.0215, 0.0165, 0.0245], [0.0325, 0.0045, 0.0285], [0.0415, -0.0125, 0.0255], [0.0485, -0.0265, 0.0275]), steps(9), around, end, ply(0.055)); stalk(out, on([0.0205, 0.0145, 0.0255], [0.0245, -0.0025, 0.0315], [0.0225, -0.0175, 0.0305]), steps(6), around, end, ply(0.036));
});
/** Ripe corn: straw is grey gold and darker toward its foot, a kernel is browner than its bristle. */
export const ripe = (dark: Tone, light: Tone, fade = 0): Paint => (x, y, z) => tone(dark, light, 0.52 + cloud(x, y, z, 64, 19) * 1.2 + cloud(x, y, z, 210, 6) * 0.7 + soft(0.02, 0.2, y) * fade - soft(0, -0.07, y) * fade);
