/**
 * A trout for the Real look, fresh out of the water and off the fire. The other looks have three balls and three pills, which are a toy balloon a forearm before the eye.
 *
 * The hand holds it along its belly and the eye looks straight down on it, so a fish that swam in there would show nothing but its back. This one lies over on its side by `ROLL`
 * within the very solids that the hand feels: its skin is a millimetre or two off them wherever a finger can lie, and only the head, the stem of the tail and the fins are its own.
 * `a` is the way round it: 0 is the back, a quarter of a turn the flank that the eye sees, half a turn the belly.
 *
 * Runs in the mesh worker, so nothing may import three.js.
 */
import type { PolySink } from "../mesh/poly";
import { hash3, type Group } from "../sculpt/model";
import type { Prim, V3 } from "../sculpt/prims";
import { bell, boss, cloud, cross, film, less, lerp, mix, nowhere, part, plus, ramp, same, shade, sheet, skin, soft, TAU, unit, type Dip, type Draw, type P, type Tone } from "./brush";
import { FOOD, scored, SCORES, TORN } from "./grown";

const ROLL = (50 * Math.PI) / 180;
/** Half a turn each way, and how far from the back that is on either side. */
const wrap = (a: number): number => a - TAU * Math.round(a / TAU), off = (a: number): number => Math.abs(wrap(a));
/** Straight out of the fish on that side. */
const way = (a: number): P => [0, Math.cos(a - ROLL), -Math.sin(a - ROLL)];
/** Where its middle line lies at `x`, and half of how high and how wide the solids are there. */
function girth(x: number): { mid: number; high: number; wide: number } {
  const k = Math.sqrt(Math.max(1e-6, 1 - ((x - 0.027) / 0.127) ** 2)), b = Math.sqrt(Math.max(0, 1 - ((x - 0.029) / 0.115) ** 2)), top = 0.051 + 0.048 * k, low = Math.min(0.051 - 0.048 * k, 0.031 - 0.03 * b + 0.02 * soft(0.3, 0, b));
  return { mid: (top + low) / 2, high: (top - low) / 2, wide: 0.0358 * k };
}
/** How far its skin is from the middle line, before gills and knives. It has an edge along its back, is a little flat on its flank, pointed at its snout, and slim where the tail begins. */
function radius(x: number, a: number): number {
  const [, y, z] = way(a), g = girth(x), trunk = soft(-0.072, -0.03, x) * soft(0.14, 0.1, x);
  const full = (1 / Math.hypot(y / g.high, z / g.wide) + trunk * (0.0012 * bell(wrap(a), 0.42) - 0.0019 * Math.max(0, Math.sin(a)) ** 2)) * (1 - 0.17 * soft(0.095, 0.15, x));
  return lerp(full, 1 / Math.hypot(Math.cos(a) / 0.0162, Math.sin(a) / 0.0088), soft(-0.06, -0.089, x));
}
const place = (x: number, a: number, r: number): P => { const [, y, z] = way(a); return [x, girth(x).mid + y * r, z * r]; };
/** How far a place is from the fish, for shade. The solids have a fin and an eye where this one has a bare flank. */
const depth = (x: number, y: number, z: number): number => {
  const on = Math.min(0.153, Math.max(-0.094, x)), up = y - girth(on).mid, d = Math.hypot(up, z) - radius(on, Math.atan2(-z, up) + ROLL);
  return on === x ? d * 0.9 : Math.hypot(Math.max(d, 0), x - on);
};

/** The hind edge of the gill cover: it reaches furthest back at the middle of the flank, and runs forward under the throat. */
const gill = (a: number): number => 0.098 - 0.015 * bell(off(a) - 1.75, 0.75) + 0.012 * soft(2.4, 3.1, off(a)), GILL = 0.089;
const EYE = { x: 0.1215, a: 1.36 } as const;
/** The slit of the mouth, from the snout to below the eye. */
const mouth = (x: number): number => lerp(2.1, 1.7, (x - 0.119) / 0.034);
/** Half of how wide the knife's cut has opened there, as the pixels of the crust have it (`scored` in grown.ts). */
const opening = (n: number, l: number): number => SCORES.wide * (TORN[0] + TORN[1] * n + TORN[2] * n * n) * Math.max(0, 1 - (l / SCORES.long) ** 2) ** 0.75;
/** Where a cut is narrower than this share of its middle it is closed. */
const CLOSED = 0.4;

/** A place on its skin, `more` metres off it. */
function skinAt(x: number, a: number, cooked: boolean, more = 0): P {
  const o = off(a), behind = x - gill(a), plate = soft(0.35, 0.8, o); let r = radius(x, a);
  r += plate * (behind >= 0 ? 0.0014 * bell(behind, 0.012) : -0.0018 * bell(behind, 0.0045));
  if (x > 0.105) {
    const m = (o - mouth(x)) * r; r -= 0.0012 * bell(Math.hypot(x - EYE.x, (o - EYE.a) * r), 0.0088);
    r += soft(0.116, 0.123, x) * (0.0006 * bell(m + 0.004, 0.003) - 0.0014 * bell(m, 0.0022));
  }
  if (cooked) {
    const [, y, z] = place(x, a, r), { q, deep } = scored(x, z), cut = deep * soft(0.062, 0.07, y), trunk = soft(-0.09, -0.06, x) * soft(0.15, 0.11, x);
    // The fire has raised it in blisters, and drawn the skin back from every cut.
    r += trunk * (cloud([x, y, z], 34, 5) * 0.0018 + cloud([x, y, z], 95, 9) * 0.0011) + cut * (0.0015 * bell(Math.abs(q) - 1.13, 0.17) - 0.0058 * soft(1.03, 0.98, Math.abs(q)));
  }
  return place(x, a, r + more);
}
const lookAt = (x: number, a: number, cooked: boolean): P => unit(cross(less(skinAt(x, a + 0.03, cooked), skinAt(x, a - 0.03, cooked)), less(skinAt(x - 0.0014, a, cooked), skinAt(x + 0.0014, a, cooked))));

/** Olive on the back, a band of rose along the flank and pearl below. */
const FRESH: readonly (readonly [number, Tone])[] = [[0, [48, 56, 42]], [0.2, [66, 74, 48]], [0.35, [108, 112, 74]], [0.44, [148, 134, 108]], [0.52, [178, 110, 104]], [0.6, [178, 142, 130]], [0.7, [180, 178, 166]], [0.85, [204, 200, 186]], [1, [212, 206, 192]]];
const ROAST: readonly (readonly [number, Tone])[] = [[0, [64, 38, 22]], [0.2, [100, 60, 30]], [0.42, [150, 94, 44]], [0.6, [176, 118, 60]], [0.8, [188, 136, 78]], [1, [172, 120, 66]]];
const CHAR: Tone = [34, 24, 18], ROSE: Tone = [184, 112, 102], CROWN: Tone = [58, 62, 46], SLIT: Tone = [84, 28, 26];
function fresh(p: P, a: number): Tone {
  const [x] = p, o = off(a), t = o / Math.PI + cloud(p, 24, 3) * 0.1 + cloud(p, 88, 7) * 0.05; let c = ramp(FRESH, t);
  c = mix(c, ROSE, 0.55 * soft(0.083, 0.096, x) * soft(0.124, 0.11, x) * bell(o - 1.75, 0.55)); c = mix(c, CROWN, soft(0.108, 0.136, x) * soft(1.75, 1.1, o) * 0.8);
  c = mix(c, SLIT, soft(0.35, 0.8, o) * soft(-0.0052, -0.0012, x - gill(a)) * (x < gill(a) ? 0.92 : 0));
  // Every scale throws back a little more or less than the one beside it.
  return shade(c, 1 + cloud(p, 520, 11) * 0.12);
}
function roast(p: P, a: number): Tone {
  const [x, y, z] = p, o = off(a), { q, deep } = scored(x, z), lip = deep * soft(0.06, 0.068, y) * soft(1.6, 1.15, Math.abs(q)), c = ramp(ROAST, o / Math.PI + cloud(p, 30, 3) * 0.16);
  const burnt = Math.max(soft(0.1, 0.36, cloud(p, 38, 13) + cloud(p, 105, 2) * 0.4 + 0.1 * soft(0.7, 0, o)), lip * 0.86, soft(0.126, 0.152, x) * 0.7, soft(-0.064, -0.092, x) * 0.72, x < gill(a) ? soft(0.35, 0.8, o) * soft(-0.0052, -0.0012, x - gill(a)) : 0);
  return mix(c, CHAR, burnt * 0.9);
}

/** Where a ring crosses the fish on each side of it. `follow`: how much of the bow of the gill cover it has. */
type Line = (a: number) => number;
const line = (x: number, follow = 0): Line => (a) => x + follow * (gill(a) - GILL);
/** A ring that keeps to a cut of the knife, `q` halves of it off its middle. */
const beside = (n: number, q: number): Line => (a) => {
  const { cos, sin, apart } = SCORES, wide = (l: number): number => Math.max(opening(n, l), opening(n, 0) * CLOSED); let x = (n * apart) / cos;
  for (let k = 0; k < 5; k++) { const [, , z] = place(x, a, radius(x, a)), l = z / cos; x = (n * apart + q * wide(l + (q * wide(l) * sin) / cos) + z * sin) / cos; } return x;
};
const between = (from: Line, to: Line, n: number): Line[] => Array.from({ length: n }, (_, i): Line => (a) => lerp(from(a), to(a), (i + 1) / (n + 1)));
const HEAD: readonly Line[] = ([[0.1525, 0], [0.1495, 0], [0.145, 0], [0.1395, 0], [0.1335, 0], [0.127, 0.05], [0.1205, 0.15], [0.114, 0.35], [0.1075, 0.6], [0.101, 0.85], [GILL + 0.0045, 1], [GILL + 0.0003, 1], [GILL - 0.0009, 1], [GILL - 0.0045, 1], [GILL - 0.009, 0.8]] as const).map(([x, f]) => line(x, f));
const STEM: readonly Line[] = [-0.066, -0.0705, -0.075, -0.0795, -0.084, -0.0885, -0.0935].map((x) => line(x));
const WHOLE: readonly Line[] = [...HEAD, line(0.0765, 0.5), line(0.0725, 0.25), line(0.0685, 0.1), ...Array.from({ length: 31 }, (_, i) => line(0.0645 - i * 0.0041)), ...STEM];
const CUT = [1.5, 1.13, 0.97, -0.97, -1.13, -1.5] as const;
const SCORED: readonly Line[] = (() => {
  const all = [...HEAD], to = (next: Line, n: number): void => { all.push(...between(all[all.length - 1], next, n), next); };
  for (const [k, n] of [1, 0, -1].entries()) { to(beside(n, CUT[0]), k ? 2 : 3); all.push(...CUT.slice(1).map((q) => beside(n, q))); } to(line(-0.0885), 1); all.push(line(-0.0935)); return all;
})();
const SOME: readonly Line[] = [0.148, 0.135, 0.12, 0.104, 0.09, 0.07, 0.045, 0.02, -0.005, -0.03, -0.055, -0.075, -0.09].map((x) => line(x));
/** Close together where the eye sees it, and far apart where it lies on the palm. */
const ROUND = [...Array.from({ length: 26 }, (_, i) => -0.5 + i * 0.1212), ...Array.from({ length: 8 }, (_, i) => 2.651 + i * 0.3916)], FEW = Array.from({ length: 12 }, (_, i) => (i / 12) * TAU);

const body = (cooked: boolean): Draw => (out, fine, dip) => {
  const turns = fine ? ROUND : FEW, xs = (fine ? (cooked ? SCORED : WHOLE) : SOME).map((at) => turns.map(at)), APART = 0.0009;
  // No ring runs through another, however the gill and a cut come together.
  turns.forEach((_, j) => { for (let i = xs.length - 2; i >= 0; i--) xs[i][j] = Math.max(xs[i][j], xs[i + 1][j] + APART); for (let i = 1; i < xs.length; i++) xs[i][j] = Math.min(xs[i][j], xs[i - 1][j] - APART); });
  const n = turns.length, snout: P = [0.154, girth(0.154).mid, 0], root: P = [-0.0995, girth(-0.0978).mid, 0], cap = turns.map((a) => place(-0.0978, a, 1 / Math.hypot(Math.cos(a) / 0.015, Math.sin(a) / 0.0022)));
  // Scales lie in rows like tiles: every second corner leans on toward the tail and those around it back, and that is what breaks up the light on wet ones.
  const leaning = (i: number, j: number): readonly [number, number] => {
    const x = xs[Math.min(xs.length - 1, Math.max(0, i - 1))][j], much = soft(0.087, 0.07, x) * soft(-0.094, -0.07, x) * soft(2.75, 2, off(turns[j]));
    return cooked ? [(hash3(i, j, 3) - 0.5) * 0.16, (hash3(i, j, 8) - 0.5) * 0.16] : [((i + j) % 2 ? 0.125 : -0.125) * much, 0];
  };
  skin(out, dip, [same(snout, n), ...xs.map((row) => row.map((x, j) => skinAt(x, turns[j], cooked && fine))), cap, same(root, n)], { tint: (_, j, p) => (cooked ? roast : fresh)(p, turns[j]), lean: fine ? leaning : undefined, tiled: fine && !cooked });
};

/** A fin from its foot to its tip, both from one end to the other (`u`). Its rays stand out of it, and it is torn a little between them. */
interface Fin { foot(u: number): P; tip(u: number): P; bend?: V3; rays: number; rows: readonly number[]; paint(u: number, t: number, ray: boolean): Tone }
function fin(out: PolySink, dip: Dip, { foot, tip, bend = [0, 0, 0], rays, rows, paint }: Fin): void {
  const u = (j: number): number => j / (rays - 1), last = rows.length - 1;
  film(out, dip, rows.map((t) => Array.from({ length: rays }, (_, j) => { const a = foot(u(j)); return plus(plus(a, less(tip(u(j)), a), t === 1 && j % 3 === 1 ? 0.94 : t), bend, t * t * (1 + 0.3 * Math.sin(u(j) * 9))); })),
    (i, j) => (i === last || j === 0 || j === rays - 1 ? 0.00012 : lerp(0.0011, 0.0003, rows[i]) * (j % 2 ? 1.5 : 0.5)), (i, j) => paint(u(j), rows[i], j % 2 === 1), (j) => (j % 2 ? 0.2 : -0.2));
}
const fins = (cooked: boolean): Draw => (out, fine, dip) => {
  const at = (x: number, a: number, more: number): P => skinAt(x, a, false, more), mid = girth(-0.0895).mid, few = (n: number): number => (fine ? n : Math.max(3, n >> 2)), rows = (...on: number[]): readonly number[] => (fine ? on : [0, 1]), shrunk = cooked ? 0.82 : 1;
  const burnt = (u: number, t: number, ray: boolean): Tone => mix(ray ? [92, 58, 32] : [58, 36, 22], [20, 16, 14], soft(0.35, 1, t + (hash3(Math.round(u * 40), 2, 5) - 0.5) * 0.4));
  // Those on the back and the tail are spotted like the back itself, and those below are the colour of amber with a white edge to the front.
  const dark = (u: number, t: number, ray: boolean): Tone => (t > 0.1 && t < 0.95 && hash3(Math.round(u * 40), Math.round(t * 10), 7) > 0.7 ? [36, 38, 30] : mix(ray ? [132, 126, 88] : [90, 92, 62], [126, 82, 68], soft(0.7, 1, t) * 0.7)), pale = (u: number, t: number, ray: boolean): Tone => mix(ray ? [206, 160, 126] : [176, 122, 96], [222, 214, 196], soft(0.16, 0, u) * soft(0.1, 0.4, t));
  const above = cooked ? burnt : dark, below = cooked ? burnt : pale;
  const tall = (from: number, to: number, high: number, low: number, back: number, rays: number, on: readonly number[]): void => fin(out, dip, { foot: (u) => at(lerp(from, to, u), 0, -0.0016), tip: (u) => plus(at(lerp(from, to, u) - back * shrunk, 0, 0), way(0.18), lerp(high, low, u) * shrunk), rays: few(rays), rows: rows(...on), paint: above });
  tall(0.034, -0.012, 0.019, 0.009, 0.014, 13, [0, 0.4, 0.75, 1]); if (fine) tall(-0.046, -0.054, 0.0062, 0.004, 0.01, 4, [0, 0.6, 1]);
  // Nothing holds the tail up any more: it lies over still further, and hangs.
  fin(out, dip, { foot: (u) => plus([-0.0895 - 0.0015 * Math.abs(2 * u - 1), mid, 0], way(0), 0.015 * (2 * u - 1)), tip: (u) => { const v = 2 * u - 1; return plus([lerp(-0.0895, -0.1485 + 0.015 * (1 - Math.abs(v) ** 1.6), shrunk), mid, 0], way(0.35), Math.sign(v) * Math.abs(v) ** 0.9 * 0.0355 * shrunk); }, bend: plus([0, 0, 0], way(Math.PI / 2), -0.006), rays: few(19), rows: rows(0, 0.22, 0.45, 0.68, 0.87, 1), paint: above });
  // All others are laid back along the body, where they do not come between it and a hand.
  if (fine) fin(out, dip, { foot: (u) => at(lerp(-0.03, -0.052, u), Math.PI, -0.0012), tip: (u) => at(lerp(-0.046, -0.066, u), Math.PI - 0.26, 0.0032 - 0.0016 * u), rays: 7, rows: [0, 0.55, 1], paint: below });
  for (const s of [1, -1]) {
    const free = s > 0 ? 1 : 0.3;
    if (fine) fin(out, dip, { foot: (u) => at(lerp(0.012, 0.004, u), s * lerp(2.64, 2.5, u), -0.0012), tip: (u) => at(lerp(-0.016, -0.01, u), s * lerp(2.74, 2.46, u), lerp(0.003, 0.0016, u) * free), rays: 5, rows: [0, 0.5, 1], paint: below });
    fin(out, dip, { foot: (u) => at(0.0775, s * lerp(2.16, 1.96, u), -0.0012), tip: (u) => at(lerp(0.047, 0.043, u), s * lerp(2.42, 1.86, u), lerp(0.003, 0.0052, u) * free), rays: few(8), rows: rows(0, 0.35, 0.7, 1), paint: below });
  }
};

/** Eyes are built finer than all else (`mesh/build.ts`), so they are the same at every distance. */
const eyes = (cooked: boolean): Draw => (out, _, dip) => {
  // In the fire an eye goes white.
  const rings: readonly (readonly [number, number, Tone])[] = cooked ? [[0.0086, -0.0018, [58, 38, 24]], [0.007, 0.0006, [146, 126, 98]], [0.0046, 0.002, [204, 194, 166]], [0, 0.003, [220, 212, 188]]] : [[0.009, -0.0018, [44, 46, 36]], [0.0075, 0.0004, [54, 50, 38]], [0.0068, 0.0012, [160, 136, 72]], [0.0047, 0.0019, [194, 166, 92]], [0.004, 0.0021, [18, 18, 20]], [0, 0.0026, [12, 12, 14]]];
  for (const s of [1, -1]) boss(out, dip, skinAt(EYE.x, s * EYE.a, false), lookAt(EYE.x, s * EYE.a, false), rings, 10);
};

/** Black spots on the back and the flanks above the band, thickest toward the tail, and most of them where the eye sees them. None touches another. */
const SPOTS: readonly { x: number; a: number; r: number }[] = (() => {
  const all: { x: number; a: number; r: number }[] = [];
  for (let i = 0; i < 400 && all.length < 58; i++) {
    const luck = (n: number): number => hash3(i, n, 61), x = 0.132 - 0.218 * luck(1) ** 0.8, a = luck(4) < 0.18 ? lerp(-1.5, -0.7, luck(2)) : lerp(-0.7, 1.52, luck(2)), r = (0.0019 + 0.0017 * luck(3)) * (x > 0.095 ? 0.72 : 1);
    if ((x > 0.095 && off(a) > 0.95) || Math.abs(x - gill(a)) < 0.006 || all.some((s) => Math.hypot(s.x - x, (s.a - a) * 0.04) < (s.r + r) * 1.5)) continue; all.push({ x, a, r });
  }
  return all;
})();
/** What lies on the skin of a fresh one: its spots, the slit of its mouth, and water that has not run off yet. */
const marks: Draw = (out, fine, dip) => {
  // The slit has its corners where the skin has its rings, or it would run into that where the snout is round. Toward its end it is narrower than the faces of the skin, and lies higher.
  for (const s of [1, -1]) { const on = fine ? [0.1525, 0.1495, 0.145, 0.1395, 0.1335, 0.127, 0.1205] : [0.152, 0.12]; sheet(out, dip, on.map((x, i) => [-1, 1].map((k) => skinAt(x, s * mouth(x) + k * lerp(0.075, 0.02, i / (on.length - 1)), false, lerp(0.0006, 0.0011, i / (on.length - 1))))), () => [46, 34, 30]); }
  if (!fine) return;
  for (const [i, { x, a, r }] of SPOTS.entries()) { const p = skinAt(x, a, false), rim = fresh(p, a), ink = mix([26, 28, 24], rim, 0.08); boss(out, dip, p, lookAt(x, a, false), [[r * 1.25, 0.00022, rim], [r * 0.72, 0.00042, ink], [0, 0.0005, ink]], r > 0.0028 ? 6 : 5, (t) => 1 + 0.16 * Math.sin(2 * t + i) + 0.08 * Math.sin(3 * t + i * 2)); }
  for (let i = 0; i < 12; i++) { const luck = (n: number): number => hash3(i, n, 87), x = lerp(-0.05, 0.116, luck(1)), a = lerp(0.1, 2.3, luck(2)), r = 0.0013 + 0.0014 * luck(3), p = skinAt(x, a, false), c = shade(fresh(p, a), 0.9); boss(out, dip, p, lookAt(x, a, false), [[r, 0, c], [r * 0.74, r * 0.42, c], [0, r * 0.62, shade(c, 1.12)]], 5, (t) => 1 + 0.2 * Math.cos(t)); }
};

/** On which side of the fish the upper skin has this `z`. */
function sideOf(x: number, z: number): number { let lo = -1.45, hi = 1.45; for (let i = 0; i < 16; i++) { const b = (lo + hi) / 2; if (-radius(x, b + ROLL) * Math.sin(b) > z) lo = b; else hi = b; } return (lo + hi) / 2 + ROLL; }
/** The meat that shows in the three cuts. The pixels draw its flakes, as they draw the crumb of a loaf that was cut in the same places. */
const flesh: Draw = (out, fine, dip) => {
  const { cos, sin, apart, shift, long } = SCORES, reach = long * 0.84, rows = fine ? 12 : 4, qs = fine ? [-1, -0.62, -0.2, 0.2, 0.62, 1] : [-1, 0, 1];
  const spot = (n: number, q: number, l: number): readonly [x: number, a: number] => { const across = n * apart + q * opening(n, l) * 0.99, along = n * shift + l, x = across * cos + along * sin; return [x, sideOf(x, along * cos - across * sin)]; };
  /** How far a cut goes down on one side: a little below where the skin over it is whole again. */
  const down = (n: number, q: number, side: number): number => { let lo = 0, hi = reach; for (let i = 0; i < 14; i++) { const l = (lo + hi) / 2, [x, a] = spot(n, q, l * side); if (place(x, a, radius(x, a))[1] > 0.0575) lo = l; else hi = l; } return lo * side; };
  for (const n of [-1, 0, 1]) { const ends = qs.map((q) => [down(n, q, 1), down(n, q, -1)] as const); sheet(out, dip, Array.from({ length: rows + 1 }, (_, i) => qs.map((q, j): P => {
    const [x, a] = spot(n, q, lerp(...ends[j], i / rows)), p = place(x, a, radius(x, a));
    // Seen from some steps away the skin is not cut, and this lies on it.
    return fine ? place(x, a, radius(x, a) - 0.0046 + 0.0024 * (1 - q * q) + cloud(p, 210, 4) * 0.0011) : place(x, a, radius(x, a) + 0.0008);
  })), () => [196, 158, 110]); }
};

/** `solids`: those of the scales, the belly, the band, the fins and the eyes, as every look has them. */
export function realTrout(cooked: boolean, [scales, belly, band, blades, balls]: readonly (readonly Prim[])[]): Group[] {
  // Wet scales are as clear as glass. Roasted skin has the fine net of leather, and the dull shine of its own fat.
  return [part("scales", cooked ? "leather" : "crystal", [...scales, ...belly], body(cooked), { whole: depth }), cooked ? part("flesh", "hide", band, flesh, { whole: nowhere, food: FOOD.crust }) : part("marks", "crystal", band, marks, { whole: nowhere }),
    part("fins", cooked ? "hide" : "crystal", blades, fins(cooked), { whole: nowhere }), part("eyes", "eye", balls, eyes(cooked), { whole: nowhere })];
}
