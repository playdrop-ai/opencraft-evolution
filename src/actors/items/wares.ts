/**
 * A bowl, what is cooked in it, and a book, for the Real look, where they lie a forearm before the eye. A bowl there is cut out of one piece of wood with a knife, and no lip that a
 * knife has left is a circle. A stew is a dark broth with fat on it and mushrooms that somebody has sliced. A book is boards under leather that has been wet, pressed, sewn and
 * carried about for years.
 *
 * All of it lies on the solids that a hand feels, a millimetre or two off them at the most where one can. Runs in the mesh worker, so nothing may import three.js.
 */
import type { PolySink } from "../mesh/poly";
import { hash3, type Group } from "../sculpt/model";
import type { Prim, V3 } from "../sculpt/prims";
import { bell, boss, cloud, cross, dot, film, lerp, less, mix, nowhere, part, plus, ramp, same, shade, sheet, skin, soft, TAU, unit, type Dip, type Draw, type P, type Tone } from "./brush";

const UP: V3 = [0, 1, 0];

// --- the bowl -------------------------------------------------------------------------------------------------------
/** Half of it, cut through the middle: how far out and how high, from under its foot over the lip to its floor. */
const WALL: readonly (readonly [r: number, y: number])[] = [[0.03, 0.0032], [0.0385, 0.0008], [0.0445, 0.0004], [0.0478, 0.0035], [0.05, 0.0095], [0.06, 0.0176], [0.0742, 0.0293], [0.0868, 0.0405], [0.0942, 0.055], [0.1, 0.0695], [0.1032, 0.0785], [0.1037, 0.0822],
  [0.1018, 0.0848], [0.0988, 0.0856], [0.0958, 0.0844], [0.0936, 0.0805], [0.0896, 0.0715], [0.0846, 0.061], [0.0705, 0.0478], [0.0515, 0.0352], [0.031, 0.0245]], LIP = 13;
/** It was round once. Wood dries more across its rings than along them. */
const warped = (a: number): number => 1 + 0.008 * Math.cos(2 * a + 1);
/** No knife goes round in one stroke: the lip rises and falls by a millimetre. */
const wavy = (a: number): number => 0.001 * Math.sin(2 * a + 0.7) + 0.0007 * Math.sin(3 * a + 2.1) + 0.0004 * Math.sin(7 * a);
/** Where the broth stands in it. */
const BROTH = 0.0712;
const WOOD: Tone = [148, 106, 66], SAP: Tone = [186, 146, 100], WORN: Tone = [126, 86, 52], FOOT: Tone = [92, 64, 42], STAIN: Tone = [92, 50, 28];
export function realBowl(wood: Prim, full: boolean): Group {
  return part("bowl", "wood", [wood], (out, fine, dip) => {
    const n = fine ? 48 : 16, some = fine ? WALL.map((_, i) => i) : [1, 3, 5, 7, 10, 12, LIP, 15, 17, 19], rings = some.map((i) => Array.from({ length: n }, (_, j): P => {
      const a = (j / n) * TAU, [r, y] = WALL[i], out = i > 3 && i < LIP - 1;
      // Sixteen strokes of the gouge round the outside, and in every row they begin elsewhere.
      const k = r * warped(a) - (fine && out ? 0.0007 * Math.cos(16 * a + i * 2.4) : 0); return [Math.sin(a) * k, y + wavy(a) * soft(0.045, 0.084, y), Math.cos(a) * k];
    }));
    skin(out, dip, [same([0, 0.0034, 0], n), ...rings, same([0, 0.0207, 0], n)], { tint: (i, j, p) => {
      const at = i === 0 ? 0 : i > some.length ? WALL.length : some[i - 1], a = (j / n) * TAU, grain = 1 + cloud([p[0], p[1] * 0.3, p[2]], 70, 4) * 0.22;
      // One side of it is from close under the bark, and paler. Hands have rubbed the lip, and what was in it has soaked in.
      const bare = mix(WOOD, SAP, 0.55 * soft(-0.1, 0.9, Math.cos(a - 2.1)) * soft(0.02, 0.06, p[1])), outer = mix(bare, FOOT, soft(0.02, 0.002, p[1])); if (at <= LIP - 2) return shade(outer, grain);
      if (at <= LIP + 1) return shade(mix(bare, SAP, 0.6), grain); return shade(mix(mix(bare, WORN, 0.7), STAIN, full ? soft(BROTH + 0.0085, BROTH + 0.001, p[1]) * 0.85 : 0.25 * soft(0.06, 0.03, p[1])), grain);
    } });
  });
}

// --- the stew -------------------------------------------------------------------------------------------------------
/** A slice of a mushroom: where its middle lies, how far it leans up toward the eye and which way round it was dropped, degrees, and its size. */
interface Slice { at: V3; lean: number; turn: number; size: number; red: boolean }
const slice = (x: number, y: number, z: number, lean: number, turn: number, size: number, red = false): Slice => ({ at: [x, y, z], lean, turn, size, red });
/** The eye looks in over the side of the little finger, `TO_EYE`. On the other one the thumb lies on the lip, so nothing lies there. */
const SLICES = [slice(0.028, 0.0788, 0.014, 40, 9, 0.86), slice(-0.014, 0.0766, -0.032, 30, -29, 0.8), slice(0.051, 0.0746, -0.024, 19, 57, 0.72, true), slice(-0.034, 0.0788, 0.035, 43, -12, 0.86, true), slice(0.006, 0.0742, -0.064, 15, 138, 0.7), slice(0.021, 0.0748, 0.057, 21, -63, 0.76), slice(-0.006, 0.0764, 0.004, 22, 40, 0.72)] as const;
const BUTTONS = [[-0.05, -0.011, 0.0115], [0.067, 0.015, 0.0095]] as const, TO_EYE: V3 = [0.776, 0, -0.63];
/** Half of how wide a slice is, how high its cap stands, half of how thick it is, and how far down its foot reaches. */
const CAP = { wide: 0.024, high: 0.019, thick: 0.0024, foot: 0.0225 } as const;
/** The sides of a slice: right, up through its cap, and out of its cut face. */
function frameOf({ lean, turn }: Slice): { u: P; v: P; w: P } {
  const l = (lean * Math.PI) / 180, t = (turn * Math.PI) / 180, w = unit([TO_EYE[0] * Math.sin(l), Math.cos(l), TO_EYE[2] * Math.sin(l)]), up = unit(plus(TO_EYE, w, -dot(TO_EYE, w))), v0: P = [-up[0], -up[1], -up[2]], u0 = cross(v0, w);
  return { u: plus([u0[0] * Math.cos(t), u0[1] * Math.cos(t), u0[2] * Math.cos(t)], v0, Math.sin(t)), v: plus([v0[0] * Math.cos(t), v0[1] * Math.cos(t), v0[2] * Math.cos(t)], u0, -Math.sin(t)), w };
}
/** How far a place is from the broth and from what stands out of it, for shade. */
const fromStew = (() => {
  const all = SLICES.map((s) => ({ s, ...frameOf(s) })), pool = (x: number, y: number, z: number): number => BUTTONS.reduce((d, [a, b, r]) => Math.min(d, Math.hypot(x - a, y - BROTH + 0.002, z - b) - r), Math.max(y - BROTH, Math.hypot(x, z) - 0.0893));
  return (x: number, y: number, z: number): number => all.reduce((d, { s, u, v, w }) => { const p = less([x, y, z], s.at), over = (k: number, half: number): number => Math.max(Math.abs(k) / s.size - half, 0); return Math.min(d, Math.hypot(over(dot(p, u), CAP.wide * 0.86), over(dot(p, v), CAP.high * 0.9), over(dot(p, w), CAP.thick * 0.7)) * s.size - 0.0005); }, pool(x, y, z));
})();
const CREAM: Tone = [212, 188, 146], SOAKED: Tone = [186, 142, 88], GILLS: Tone = [70, 46, 34], PEEL: Tone = [104, 68, 42], RED: Tone = [146, 46, 36];
/** `peel` draws what is left of its skin, and otherwise its cut faces and its stem. */
function cut(out: PolySink, dip: Dip, fine: boolean, s: Slice, nth: number, peel: boolean): void {
  const { u, v, w } = frameOf(s), { wide, high, thick, foot } = CAP, n = fine ? 10 : 5, turns = Array.from({ length: n + 1 }, (_, j) => (-102 + (204 * j) / n) * (Math.PI / 180));
  // It has gone soft in the pot, and is no longer flat.
  const put = (a: number, b: number, c: number): P => { const bow = 0.0026 * (a / wide) ** 2 * (nth % 2 ? 1 : -1) + 0.0011 * Math.sin((b / high) * 2 + nth); return plus(plus(plus(s.at, u, a * s.size), v, b * s.size), w, (c + bow) * s.size); };
  /** `swell`: how far it stands out more than that, except at both ends. */
  const round = (share: number, c: number, swell = 0): P[] => turns.map((t) => { const k = share + swell * soft(1.78, 1.1, Math.abs(t)); return put(wide * k * Math.sin(t), high * k * Math.cos(t) * (1 + 0.05 * Math.sin(3 * t + nth)), c); });
  /** From the gills outward: where they end, where they begin, and the meat of the cap. */
  const face = (c: number): P[][] => [turns.map((t) => put(wide * 0.7 * Math.sin(t), high * (0.28 * Math.cos(t) - 0.17), c * 0.8)), turns.map((t) => put(wide * 0.8 * Math.sin(t), high * 0.3 * Math.cos(t), c)), ...(fine ? [round(0.93, c)] : []), round(1, c * 0.7)];
  const wet = (c: Tone, p: P): Tone => shade(mix(c, SOAKED, 0.75 * soft(0.007, 0, p[1] - BROTH)), 1 + cloud(p, 160, nth) * 0.16), rind = s.red ? RED : PEEL;
  if (peel) { sheet(out, dip, [round(1, thick * 0.7), ...(fine ? [round(1, 0, 0.03)] : []), round(1, -thick * 0.7)], (_, __, p) => shade(rind, 1 + cloud(p, 120, 5) * 0.3)); return; }
  const tones = fine ? [GILLS, mix(CREAM, SOAKED, 0.55), CREAM, mix(CREAM, rind, 0.55)] : [GILLS, SOAKED, mix(CREAM, rind, 0.25)], front = face(thick), back = face(-thick);
  sheet(out, dip, front, (i, _, p) => wet(tones[i], p)); if (!fine) return;
  sheet(out, dip, back, (i, _, p) => wet(tones[i], p), -1); sheet(out, dip, [back[0], front[0]], (_, __, p) => wet(GILLS, p));
  // The two ends of the cap, below which there is nothing but the stem between them.
  for (const [j, side] of [[n, 1], [0, -1]] as const) sheet(out, dip, [back, front].map((net) => net.map((row) => row[j])), (_, i, p) => wet(tones[i], p), side);
  // The stem begins within the meat of the cap, and stands out of the cut a little below it.
  const ring = (b: number, half: number, over = 0.0004): P[] => Array.from({ length: 8 }, (_, j) => { const a = (j / 8) * TAU, c = Math.cos(a), d = Math.sin(a); return put(half * Math.sign(c) * Math.abs(c) ** 0.6, b, (thick + over) * Math.sign(d) * Math.abs(d) ** 0.6); });
  skin(out, dip, [ring(high * 0.36, 0.0068, -0.0003), ring(-0.004, 0.0058), ring(-foot * 0.72, 0.006), ring(-foot * 0.97, 0.0074), same(put(0, -foot, 0), 8)], { tint: (i, _, p) => wet(i > 2 ? SOAKED : [204, 178, 136], p) });
}
/** The broth itself, with a little fat on it. */
const broth: Draw = (out, fine, dip) => {
  const n = fine ? 36 : 14, on = fine ? [[0.0905, 0.0017], [0.0888, 0.0007], [0.0862, 0], [0.079, 0], [0.069, 0], [0.057, 0], [0.044, 0], [0.031, 0], [0.018, 0]] : [[0.0905, 0.001], [0.08, 0], [0.045, 0]];
  const rings = on.map(([r, up]) => Array.from({ length: n }, (_, j): P => { const a = (j / n) * TAU, k = r * warped(a), x = Math.sin(a) * k, z = Math.cos(a) * k; return [x, BROTH + up + (fine ? cloud([x, 0, z], 62, 3) * 0.0011 + cloud([x, 0, z], 170, 8) * 0.0005 : 0), z]; }));
  const deep = (p: P): Tone => ramp([[0, [82, 42, 20]], [0.45, [122, 66, 28]], [0.75, [150, 86, 36]], [1, [176, 112, 52]]], 0.42 + cloud(p, 26, 6) * 0.9 + cloud(p, 78, 2) * 0.45 - 0.3 * soft(0.07, 0.09, Math.hypot(p[0], p[2])));
  skin(out, dip, [...rings, same([0, BROTH, 0], n)], { tint: (_, __, p) => deep(p) }); if (!fine) return;
  // Fat swims in eyes, large ones beside small ones.
  for (let i = 0; i < 13; i++) { const luck = (k: number): number => hash3(i, k, 37), a = luck(1) * TAU, r = 0.018 + 0.064 * Math.sqrt(luck(2)), far = 0.0016 + 0.0034 * luck(3) ** 2, gold: Tone = [196, 130, 54]; boss(out, dip, [Math.sin(a) * r, BROTH + 0.0004, Math.cos(a) * r], UP, [[far, 0, [150, 88, 36]], [far * 0.76, 0.0006, gold], [0, 0.0008, [186, 118, 46]]], 7, (t) => 1 + 0.12 * Math.sin(2 * t + i)); }
};
/** `solids`: those of the soup, of two caps and of two crumbs, as every look has them. */
export function realStew([soup, caps, bits]: readonly (readonly Prim[])[]): Group[] {
  return [
    // It speaks for all that is in the bowl, as its solid alone is as wide: nobody asks a part whose solids lie too far off (`wholeField` in mesh/field.ts).
    part("soup", "crystal", soup, broth, { whole: fromStew }),
    part("caps", "crystal", caps, (out, fine, dip) => {
      for (const [i, s] of SLICES.entries()) cut(out, dip, fine, s, i, true);
      // Two small ones went in whole.
      for (const [x, z, r] of BUTTONS) boss(out, dip, [x, BROTH - 0.002, z], UP, [[r * 0.96, 0, SOAKED], [r, r * 0.42, PEEL], [r * 0.82, r * 0.82, [128, 84, 50]], [r * 0.45, r * 1.06, [140, 96, 60]], [0, r * 1.1, [144, 100, 64]]], fine ? 12 : 6, (t) => 1 + 0.05 * Math.sin(2 * t + r * 900));
      // Something green, chopped. It is wet as all the rest.
      if (fine) for (let i = 0; i < 18; i++) { const luck = (k: number): number => hash3(i, k, 71), a = luck(1) * TAU, r = 0.012 + 0.07 * Math.sqrt(luck(2)), t = luck(3) * TAU, l = 0.0016 + 0.0016 * luck(4), at: P = [Math.sin(a) * r, BROTH + 0.0011, Math.cos(a) * r], d: P = [Math.sin(t) * l, 0, Math.cos(t) * l], e: P = [-d[2] * 0.55, 0, d[0] * 0.55]; sheet(out, dip, [-1, 0, 1].map((k) => [-1, 1].map((q): P => plus(plus(plus(at, d, k), e, q * (k ? 0.7 : 1)), UP, k ? 0 : 0.0006))), () => (i % 3 ? [70, 98, 42] : [104, 126, 62])); }
    }, { whole: nowhere }),
    part("bits", "hide", bits, (out, fine, dip) => { for (const [i, s] of SLICES.entries()) cut(out, dip, fine, s, i, false); }, { whole: nowhere }),
  ];
}

// --- the book -------------------------------------------------------------------------------------------------------
const TOP = 0.056, BED = 0.044, HINGE = -0.0705;
/** Two lines pressed into the wet leather all round, as far from the edge as a thumb is wide: the sides of each that look to the back and to the front edge, and how far up and down they go. */
const LINES = [[-0.0585, 0.072, 0.097], [-0.053, 0.067, 0.092]] as const;
/** How far inside of such a line a place lies. */
const inside = ([from, to, up]: (typeof LINES)[number], x: number, z: number): number => Math.min(x - from, to - x, up - Math.abs(z));
/** The leather of the front board over its flat: grooves, the joint in which it opens, a fold beside that, and a panel that stands up a little within the lines. */
const pressed = (x: number, z: number): number => -0.0011 * (bell(inside(LINES[0], x, z), 0.0011) + bell(inside(LINES[1], x, z), 0.0011)) - 0.0026 * bell(x - HINGE, 0.0036) - 0.0007 * bell(x + 0.0635, 0.0016) + 0.0009 * soft(0.002, 0.014, inside(LINES[1], x, z)) + cloud([x, 0, z], 44, 12) * 0.0007;
/** Where the front board has its corners, from its front edge to its back, and how high its leather runs between them. Whatever lies on it has to bend where it does. */
const COLUMNS = [0.0815, 0.0765, 0.0735, LINES[0][1], 0.0705, 0.0685, LINES[1][1], 0.0655, 0.058, 0.047, 0.035, 0.023, 0.011, -0.001, -0.013, -0.024, -0.034, -0.044, -0.0515, LINES[1][0], -0.0545, -0.057, LINES[0][0], -0.06, -0.0635, -0.067, HINGE, -0.0735, -0.0765, -0.079] as const;
const lying = (x: number, z: number): number => { const i = Math.max(1, COLUMNS.findIndex((c) => c <= x)), a = COLUMNS[i - 1], b = COLUMNS[i]; return lerp(pressed(a, z), pressed(b, z), (x - a) / (b - a)); };
const HIDE: Tone = [94, 46, 34], DEEP: Tone = [42, 20, 16], RUBBED: Tone = [160, 104, 70], DARK: Tone = [70, 32, 26];
/** What years do to it: dark in the grooves, uneven where hands were, and rubbed to the raw hide along edges and at corners. `edge`: how far from the nearest one. */
const aged = (p: P, low: number, edge: number): Tone => {
  const worn = soft(0.0075, 0, edge + cloud(p, 95, 6) * 0.006), base = mix(mix(HIDE, DARK, 0.5 + cloud(p, 22, 9) * 1.3), RUBBED, 0.18 * soft(0.1, 0.4, cloud(p, 60, 3))); return shade(mix(mix(base, RUBBED, worn * 0.85), DEEP, low), 1 + cloud(p, 260, 2) * 0.12);
};
const board: Draw = (out, fine, dip) => {
  const EDGE = 0.085, END = 0.11, [a, b] = LINES, xs = fine ? COLUMNS : [0.08, 0.03, -0.03, -0.079];
  const half = fine ? [0.013, 0.026, 0.039, 0.052, 0.064, 0.075, 0.084, 0.0905, b[2], 0.0935, 0.0955, a[2], 0.0985, 0.1015, 0.1065] : [0.06, 0.1065], zs = [...[...half].reverse().map((z) => -z), 0, ...half];
  // Round its edge, over the top from the front edge to the back, and home below. `in`: how far it is drawn in at both ends.
  const ring = (z: number, into: number): P[] => { const e = EDGE - into, y = (v: number): number => lerp((TOP + BED) / 2, v, 1 - into * 180); return [[e - 0.0012, y(BED + 0.0007), z], [e, y(BED + 0.003), z], [e, y(TOP - 0.003), z], [e - 0.0012, y(TOP - 0.0007), z], ...xs.map((x): P => [x, y(TOP + (fine ? pressed(x, z) : 0)), z]), [-0.0797, y(TOP - 0.0035), z], [-0.0797, y(BED + 0.002), z], [-0.078, y(BED), z], [-0.03, y(BED), z], [0.03, y(BED), z]]; };
  const rings = [ring(-END, 0.0012), ring(0.0012 - END, 0), ...zs.map((z) => ring(z, 0)), ring(END - 0.0012, 0), ring(END, 0.0012)], n = rings[0].length;
  skin(out, dip, [same([0.002, 0.05, -END], n), ...rings, same([0.002, 0.05, END], n)], { tint: (_, __, p) => { const [x, y, z] = p, low = y > 0.05 ? Math.min(1, Math.max(0, -pressed(x, z) - 0.0002) * 800) : 0.4; return aged(p, low * 0.8, Math.min(EDGE - x, END - Math.abs(z), x < -0.06 ? 1 : x + 0.09)); } });
};
/** The board behind, which lies on the palm, and the back, which goes round over the cords that the sheets are sewn to. */
const CORDS = [-0.078, -0.028, 0.028, 0.078] as const;
const binding: Draw = (out, fine, dip) => {
  const under = (z: number, into: number): P[] => [[0.0838, 0.0007, z], [0.085, 0.003, z], [0.085, 0.009, z], [0.0838, 0.0113, z], [0.03, 0.012, z], [-0.03, 0.012, z], [-0.0785, 0.012, z], [-0.0797, 0.009, z], [-0.0797, 0.003, z], [-0.0785, 0, z], [-0.03, 0, z], [0.03, 0, z]].map(([x, y, k]): P => [x * (1 - into * 6), lerp(y, 0.006, into * 180), k]);
  const flat = [-0.11, -0.1088, -0.1, -0.06, -0.02, 0.02, 0.06, 0.1, 0.1088, 0.11], leaf = flat.map((z) => under(z, Math.abs(z) === 0.11 ? 0.0012 : 0)); skin(out, dip, [same([0, 0.006, -0.11], 12), ...leaf, same([0, 0.006, 0.11], 12)], { tint: (_, __, p) => aged(p, 0.2, Math.min(0.085 - p[0], 0.11 - Math.abs(p[2]))) });
  const BACK: readonly (readonly [number, number])[] = [[-0.0735, 0.0535], [-0.0788, 0.0557], [-0.0838, 0.0535], [-0.0862, 0.0465], [-0.087, 0.0375], [-0.0872, 0.028], [-0.087, 0.0185], [-0.0862, 0.0095], [-0.0838, 0.0025], [-0.0788, 0.0003], [-0.0735, 0.0025]];
  const zs = fine ? [...CORDS.flatMap((c) => [c - 0.0062, c - 0.0032, c, c + 0.0032, c + 0.0062]), -0.106, -0.096, -0.053, 0, 0.053, 0.096, 0.106].sort((a, b) => a - b) : [-0.1, 0, 0.1], raised = (z: number): number => (fine ? Math.max(...CORDS.map((c) => bell(z - c, 0.0033))) : 0);
  const round = (z: number, into: number): P[] => BACK.map(([x, y]): P => [lerp(x, -0.0735, into) - 0.0015 * raised(z) * soft(-0.0735, -0.084, x), lerp(lerp(y, 0.028, into * 0.12), 0.028, -0.02 * raised(z)), z]);
  skin(out, dip, [same([-0.0765, 0.028, -0.11], 11), round(-0.1098, 0.35), round(-0.1085, 0), ...zs.map((z) => round(z, 0)), round(0.1085, 0), round(0.1098, 0.35), same([-0.0765, 0.028, 0.11], 11)], { tint: (_, __, p) => { const up = raised(p[2]); return aged(p, 0.55 * (up > 0.02 && up < 0.5 ? 1 : 0), up > 0.8 ? 0.0035 : 0.11 - Math.abs(p[2])); } });
};
/** A lozenge of leather laid on the middle, folds that run out of the joint, and the tongue that holds the book shut. */
const laidOn: Draw = (out, _, dip) => {
  const lozenge = (t: number): number => { const c = Math.abs(Math.cos(t)), s = Math.abs(Math.sin(t)); return 1 / (c / 1 + s / 0.7) / (1 + 0.24 * Math.sin(2 * t) ** 2); }, y = TOP + 0.0012;
  boss(out, dip, [0.007, y, 0], UP, [[0.0445, -0.0004, DEEP], [0.0435, 0.0009, RUBBED], [0.0395, 0.0012, HIDE], [0.0375, 0.0003, DEEP], [0.0355, 0.0011, mix(HIDE, RUBBED, 0.3)], [0.016, 0.0017, HIDE], [0, 0.0019, DARK]], 28, lozenge, [0, 0, 1]);
  for (const [i, [z, long, bent]] of ([[-0.081, 0.018, 0.006], [-0.052, 0.027, -0.007], [-0.017, 0.015, 0.004], [0.019, 0.024, 0.008], [0.058, 0.019, -0.004], [0.084, 0.022, -0.008]] as const).entries()) {
    const from = -0.0655, ts = [0, ...COLUMNS.filter((x) => x > from + 0.0006 && x < from + long - 0.0006).map((x) => (x - from) / long).reverse(), 1];
    // A fold in leather: a dark line with a lip on both sides that is rubbed pale. It goes down into every groove that it crosses.
    sheet(out, dip, ts.map((t) => [-1, -0.35, 0, 0.35, 1].map((q): P => { const x = from + long * t, at = z + bent * t * t + 0.0008 * Math.sin(t * 9 + i) + q * 0.0021 * (1 - 0.91 * t); return [x, TOP + lying(x, at) + 0.00025 + (q && Math.abs(q) < 1 ? 0.0005 * (1 - 0.8 * t) : 0), at]; })), (k, j, p) => (j === 2 ? mix(DEEP, HIDE, ts[k] * 0.8) : j % 2 ? mix(RUBBED, HIDE, 0.35 + ts[k] / 2) : aged(p, 0, 1)));
  }
  // It comes up from under the clasp and over the edge of the board. The last two of each: which way is up on it there.
  const tongue = [[0.0855, 0.0505, 0.0095, 1, 0], [0.0853, 0.0543, 0.0098, 0.92, 0.38], [0.0836, 0.056, 0.0098, 0.38, 0.92], [0.078, TOP, 0.0098, 0, 1], [0.068, TOP, 0.0095, 0, 1], [0.058, TOP, 0.009, 0, 1], [0.052, TOP, 0.0072, 0, 1], [0.0485, TOP - 0.0006, 0.0035, 0, 1]] as const, tip = tongue.length - 1;
  sheet(out, dip, tongue.map(([x, y, half, nx, ny]) => [1, 1, 0.8, 0, -0.8, -1, -1].map((q, j): P => { const h = j === 0 || j === 6 ? -0.001 : Math.abs(q) === 1 ? 0.0014 : 0.0021; return [x + nx * h, y + ny * h, q * half]; })), (i, j, p) => (j === 0 || j === 6 ? DEEP : j === 1 || j === 5 || i === tip ? RUBBED : aged(p, 0.15, 1)));
};
/** Sheets: their edges lie not quite one over the other, and are browner outside than within. */
const sheets: Draw = (out, fine, dip) => {
  const rows = fine ? 17 : 4, side = fine ? 6 : 2, ring = (i: number): P[] => {
    const t = i / (rows - 1), y = lerp(0.0115, 0.0445, t), step = fine ? (i % 2 ? 0.0006 : -0.0003) + (hash3(i, 1, 9) - 0.5) * 0.0006 : 0, x1 = 0.0805 + step - 0.0036 * (1 - (2 * t - 1) ** 2), z1 = 0.1084 + step, along = (from: number, to: number): number[] => Array.from({ length: side }, (_, k) => lerp(from, to, k / side));
    const wave = (k: number): number => (fine ? cloud([k, y * 0.4, 0], 38, 5) * 0.0011 : 0);
    return [...along(-0.076, x1).map((x): P => [x, y + wave(x), z1]), ...along(z1, -z1).map((z): P => [x1, y + wave(z + 1), z]), ...along(x1, -0.076).map((x): P => [x, y + wave(x + 2), -z1]), [-0.076, y, -z1]];
  }, rings = Array.from({ length: rows }, (_, i) => ring(i)), n = rings[0].length;
  skin(out, dip, [same([0, 0.0115, 0], n), ...rings, same([0, 0.0445, 0], n)], { tint: (i, _, p) => shade(mix(mix([222, 206, 168], [150, 122, 84], i % 2 ? 0 : 0.62), [168, 128, 82], 0.5 * soft(0.05, 0.4, cloud(p, 48, 3)) + 0.25 * soft(0.0095, 0.0165, Math.abs(p[1] - 0.028))), 1 + cloud(p, 300, 1) * 0.1) });
};
const BRASS: Tone = [178, 136, 66], POLISHED: Tone = [214, 174, 98];
const fittings = (clasp: Prim): Draw => (out, fine, dip) => {
  dip(BRASS); clasp.exact(out, fine ? 0.0133 : 0.034); if (!fine) return;
  // Corners of thin brass, bent over the edge of each board and held by a pin.
  for (const [top, foot, face] of [[TOP + 0.0011, BED, 1], [-0.0011, 0.012, -1]] as const) for (const s of [1, -1] as const) {
    // Along both edges of the board, and back from one end to the other in a bow. At its ends it is still as wide as `END`.
    const X = 0.0862, Z = 0.1112, LEG = 0.026, END = 0.0042, n = 8, legs = Array.from({ length: n + 1 }, (_, j): P => { const t = (j / n) * 2; return t < 1 ? [X - LEG * (1 - t), top, s * Z] : [X, top, s * (Z - LEG * (t - 1))]; }), arc = legs.map((_, j): P => { const t = j / n, bow = 0.0045 * Math.sin(Math.PI * t) + 0.0012 * Math.sin(3 * Math.PI * t) ** 2; return [X - lerp(LEG, END, t) + bow, top, s * (Z - lerp(END, LEG, t) + bow)]; });
    const rim = [legs[0], ...arc, legs[n]], low = rim.map(([x, , z]): P => [x - 0.0004, top - 0.0011 * face, z - 0.0004 * s]), inner = arc.map((p, j) => plus(p, less(legs[j], p), 0.16)), home = legs.map(([x, , z]): P => [x, foot, z]), look = s * face > 0 ? -1 : 1;
    sheet(out, dip, [low, rim], () => shade(BRASS, 0.7), look); sheet(out, dip, [arc, inner, legs], (i) => (i ? BRASS : POLISHED), look); sheet(out, dip, [legs, home], (i) => (i ? shade(BRASS, 0.8) : POLISHED), look);
    boss(out, dip, [X - 0.0064, top, s * (Z - 0.0064)], [0, face, 0], [[0.0024, 0, shade(BRASS, 0.55)], [0.002, 0.0009, POLISHED], [0, 0.0014, POLISHED]], 7);
  }
  boss(out, dip, [0.0605, TOP + 0.002, 0], UP, [[0.0048, 0, shade(BRASS, 0.5)], [0.0044, 0.0012, BRASS], [0.0026, 0.0024, POLISHED], [0, 0.0028, POLISHED]], 10);
};
/** Waxed thread along the joint, every stitch of it sunk at both ends, and a ribbon that marks a page. */
const thread: Draw = (out, fine, dip) => {
  if (!fine) return; const LINEN: Tone = [190, 164, 118];
  for (let i = 0; i < 21; i++) { const z = -0.095 + i * 0.0095, x = -0.0612 + (hash3(i, 1, 4) - 0.5) * 0.0006, y = TOP - 0.0003; sheet(out, dip, [[0.0031, -0.0004, 0.2], [0.0016, 0.0008, 1], [-0.0016, 0.0008, 1], [-0.0031, -0.0004, 0.2]].map(([d, up, wide]) => [-0.0009, 0, 0.0009].map((q): P => [x + q * wide, y + up * (q ? 0.45 : 1.1), z + d])), (k) => (k % 3 ? LINEN : shade(LINEN, 0.6))); }
  film(out, dip, [[-0.099, 0.0335], [-0.1085, 0.0332], [-0.1135, 0.0312], [-0.1175, 0.027], [-0.1205, 0.0215], [-0.1225, 0.016]].map(([z, y], i) => [-0.0034, 0.0034].map((q): P => [0.021 + q + i * i * 0.0002, y + (q > 0 ? 0.0006 : 0), z])), () => 0.0002, (i) => shade([58, 78, 58], 1 - 0.05 * i));
};
/** `solids`: both boards and the back, the sheets, and the clasp, as every look has them. */
export function realBook([[front, behind, back], [block], [clasp]]: readonly (readonly Prim[])[]): Group[] {
  return [part("cover", "leather", [front, behind], (out, fine, dip) => { board(out, fine, dip); binding(out, fine, dip); if (fine) laidOn(out, fine, dip); }), part("pages", "paper", [block], sheets), part("thread", "cloth", [back], thread), part("clasp", "metal", [clasp], fittings(clasp))];
}
