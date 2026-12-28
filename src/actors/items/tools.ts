/**
 * Tools as a smith would make them. The grip is the origin, the haft runs up +Y and the working edge looks along +Z.
 * A forged socket, edge and contrasting wrapped grip carry the same identity
 * through the carved Voxel and continuous Real versions of each tool.
 */
import { STUFF } from "../../art/tiles/items";
import type { TierKey } from "../../content/items";
import { sheetBoxes } from "../models/kit";
import type { Group, Sheet, Substance } from "../sculpt/model";
import { ball, lathe, pill, plate, ring, slab, strand, type FlatBox, type Prim, type V2, type V3 } from "../sculpt/prims";

interface Head { body: string; edge: string; dark: string; sub: Substance; thick: number }
const MATTER: Record<TierKey, [Substance, number]> = { wood: ["wood", 1.3], stone: ["stone", 1.25], iron: ["metal", 1], gold: ["metal", 1], diamond: ["crystal", 1.05] };
const headOf = (made: TierKey): Head => { const s = STUFF[made], [sub, thick] = MATTER[made]; return { dark: s[1], body: s[2], edge: s[3], sub, thick }; };
const ASH = "#9a6a37", ASH_DARK = "#64492a", IRON = "#a9adb4", STRAP = "#5a3a24";
const FWD: V3 = [0, -90, 0];                                                  // local X of a plate becomes +Z
const v = (z: number, y: number, x = 0): V3 => [x, y, z];
const group = (name: string, color: string, sub: Substance, add: Prim[], more: Partial<Group> = {}): Group => ({ name, color, sub, exact: true, add, ...more });

/** A haft of ash: a little belly for the fist, a knob at its foot. */
const haft = (low: number, high: number, r = 0.0185): Group => group("haft", ASH, "wood", [...strand(0, [v(0.004, low), v(-0.005, low * 0.35), v(0.002, high * 0.5), v(0, high)], [r * 1.18, r, r * 0.95, r * 1.02]), ball(0, v(0.004, low), [r * 1.35, r * 0.9, r * 1.35])]);

// The player's wrist covers the middle of the grip. Keep the lower binding
// clear of the fist and the two loops just under the ferrule in view.
function binding(h: Head, neck: number): Group[] {
  const band = (y: number, r: number, half: number) =>
    lathe(0, v(0, y), [[r - 0.003, -half], [r, -half + 0.003], [r, half - 0.003], [r - 0.002, half]], undefined, 8);
  return [
    group("binding", "#492920", "leather", [band(0, 0.021, 0.138), band(neck - 0.069, 0.024, 0.038)]),
    group("wrap", "#995536", "leather", [0.084, 0.116, neck - 0.079, neck - 0.051].map((y) =>
      slab(0, v(0, y), [0.024, 0.007, 0.023], 0.006, [8, 0, 9]))),
    group("collar", h.dark, h.sub, [band(neck - 0.016, 0.031, 0.021)]),
    group("rim", h.edge, h.sub, [band(neck - 0.032, 0.032, 0.006), band(0.146, 0.023, 0.008)]),
  ];
}

function pin(h: Head, y: number): Group[] {
  const size = 0.042 * h.thick;
  return [
    group("socket", h.dark, h.sub, [slab(0, v(0, y), [size, 0.036, 0.046], 0.008)]),
    group("boss", h.edge, h.sub, [slab(0, v(0, y), [size + 0.004, 0.022, 0.022], 0.005, [45, 0, 0])]),
    group("pin", "#79432a", "wood", [slab(0, v(0, y), [size + 0.008, 0.01, 0.01], 0.003)]),
  ];
}

function pickaxe(h: Head): Group[] {
  const arm = (s: number): V2[] => [[0, 0.518], [0.1 * s, 0.51], [0.19 * s, 0.47], [0.262 * s, 0.4], [0.282 * s, 0.368], [0.24 * s, 0.395], [0.165 * s, 0.426], [0.09 * s, 0.442], [0, 0.451]], both = [...arm(1), ...arm(-1).slice(1, -1).reverse()];
  return [haft(-0.17, 0.528), ...binding(h, 0.451), group("head", h.body, h.sub, [plate(0, [0, 0, 0], both, 0.04 * h.thick, { rot: FWD, bevel: 0.009 })]), ...pin(h, 0.483),
    group("tips", h.edge, h.sub, [1, -1].map((s) => plate(0, [0, 0, 0], [[0.2 * s, 0.4615], [0.266 * s, 0.4], [0.292 * s, 0.355], [0.235 * s, 0.391], [0.19 * s, 0.42]], 0.03 * h.thick, { rot: FWD, bevel: 0.012, sharp: true })))];
}
function axe(h: Head): Group[] {
  return [haft(-0.17, 0.51), ...binding(h, 0.421), group("head", h.body, h.sub, [plate(0, [0, 0, 0], [[-0.05, 0.42], [-0.05, 0.478], [0.03, 0.482], [0.085, 0.505], [0.15, 0.535], [0.165, 0.45], [0.15, 0.345], [0.09, 0.395], [0.03, 0.415]], 0.04 * h.thick, { rot: FWD, bevel: 0.008 })]),
    ...pin(h, 0.45),
    group("edge", h.edge, h.sub, [plate(0, [0, 0, 0], [[0.135, 0.547], [0.17, 0.545], [0.19, 0.45], [0.17, 0.325], [0.135, 0.34], [0.15, 0.45]], 0.032 * h.thick, { rot: FWD, bevel: 0.014, sharp: true })])];
}
function shovel(h: Head): Group[] {
  const leaf: V2[] = [[-0.072, 0.4], [-0.05, 0.42], [0, 0.428], [0.05, 0.42], [0.072, 0.4], [0.078, 0.52], [0.07, 0.61], [0.04, 0.665], [0, 0.69], [-0.04, 0.665], [-0.07, 0.61], [-0.078, 0.52]];
  return [haft(-0.3, 0.44), ...binding(h, 0.408), group("head", h.body, h.sub, [plate(0, [0, 0, 0.004], leaf, 0.016 * h.thick, { bevel: 0.006 })]), group("neck", h.dark, h.sub, [pill(0, [0, 0.35, 0], [0, 0.47, 0.006], 0.023, 0.017), pill(0, [0, 0.47, 0.008], [0, 0.6, 0.008], 0.013, 0.005)]),
    group("edge", h.edge, h.sub, [plate(0, [0, 0, 0.004], [[-0.07, 0.61], [-0.04, 0.665], [0, 0.69], [0.04, 0.665], [0.07, 0.61], [0.045, 0.69], [0, 0.72], [-0.045, 0.69]], 0.014 * h.thick, { bevel: 0.01, sharp: true })])];
}
function hoe(h: Head): Group[] {
  return [haft(-0.24, 0.5), ...binding(h, 0.46), group("neck", h.dark, h.sub, [slab(0, [0, 0.482, 0], [0.025 * h.thick, 0.024, 0.03], 0.006), pill(0, v(0.02, 0.485), v(0.105, 0.478), 0.013 * h.thick, 0.011)]),
    group("head", h.body, h.sub, [plate(0, [0, 0.475, 0.115], [[-0.062, -0.105], [0.062, -0.105], [0.07, 0], [0.04, 0.02], [-0.04, 0.02], [-0.07, 0]], 0.013 * h.thick, { rot: [14, 0, 0], bevel: 0.005 })]),
    group("edge", h.edge, h.sub, [plate(0, [0, 0.475, 0.115], [[-0.063, -0.09], [0.063, -0.09], [0.06, -0.122], [-0.06, -0.122]], 0.011 * h.thick, { rot: [14, 0, 0], bevel: 0.012, sharp: true })])];
}
function sword(h: Head): Group[] {
  const w = 0.042, long: V2[] = [[-w, 0.1], [w, 0.1], [w * 0.94, 0.66], [w * 0.7, 0.75], [0, 0.835], [-w * 0.7, 0.75], [-w * 0.94, 0.66]];
  return [group("grip", STRAP, "leather", [lathe(0, [0, -0.085, 0], [[0.0145, 0], [0.0165, 0.04], [0.015, 0.09], [0.0165, 0.13], [0.0155, 0.165]])]),
    group("bands", "#3f2817", "leather", [-0.055, -0.022, 0.011, 0.044].map((y) => ring(0, v(0, y), 0.0155, 0.0028))),
    group("hilt", h.dark, h.sub, [slab(0, [0, 0.09, 0], [0.017 * h.thick, 0.0135, 0.088], 0.006), ball(0, v(-0.088, 0.09), [0.018, 0.018, 0.016]), ball(0, v(0.088, 0.09), [0.018, 0.018, 0.016]), ball(0, v(0, -0.1), [0.024, 0.022, 0.024])]),
    group("guard", h.edge, h.sub, [1, -1].map((s) => pill(0, v(0.063 * s, 0.09), v(0.123 * s, 0.116), 0.015, 0.009))),
    group("pommel", h.edge, h.sub, [slab(0, v(0, -0.103), [0.02, 0.019, 0.02], 0.006, [45, 0, 45])]),
    // The edges run down to nothing on both sides; the middle carries a ridge.
    group("blade", h.edge, h.sub, [plate(0, [0, 0, 0], long, 0.017 * h.thick, { rot: FWD, bevel: 0.022, sharp: true })]),
    group("ridge", h.body, h.sub, [plate(0, [0, 0, 0], [[-0.019, 0.1], [0.019, 0.1], [0.011, 0.62], [0, 0.72], [-0.011, 0.62]], 0.0215 * h.thick, { rot: FWD, bevel: 0.006 })]),
    group("rain guard", h.dark, h.sub, [slab(0, v(0, 0.118), [0.027, 0.038, 0.038], 0.008, [45, 0, 0])]),
    group("inlay", h.edge, h.sub, [slab(0, v(0, 0.118), [0.032, 0.018, 0.018], 0.004, [45, 0, 0])])];
}
export const TIERED = { pickaxe, axe, shovel, hoe, sword } as const;
export const tiered = (kind: keyof typeof TIERED, made: TierKey): Group[] => TIERED[kind](headOf(made));

/** Where the string of a bow at rest crosses the arrow, and how far apart its ends are. */
export const STRING_AT = -0.155;
const TIP = 0.52;
/** Where the string is tied, the upper end first. */
export const NOCKS: readonly [V3, V3] = [[0, TIP - 0.012, -0.13], [0, 0.012 - TIP, -0.13]];
/** Bones of a bow: the wood, the middle of the string, the arrow on it, which is as small as nothing until somebody draws, and the halves of the string. */
export const BOW_BONES = [{ name: "item", parent: -1, at: [0, 0, 0] as const }, { name: "string", parent: 0, at: [0, 0, STRING_AT] as const }, { name: "arrow", parent: 1, at: [0, 0, STRING_AT] as const }, { name: "upper", parent: 0, at: NOCKS[0] }, { name: "lower", parent: 0, at: NOCKS[1] }];
export function bow(): Group[] {
  const limb = (s: number): Prim[] => strand(0, [v(0.012, 0.07 * s), v(0.03, 0.2 * s), v(-0.015, 0.36 * s), v(-0.1, 0.475 * s), v(-0.125, TIP * s)], [0.0175, 0.0165, 0.0135, 0.0105, 0.0085]);
  return [group("wood", "#8a5f34", "wood", [...limb(1), ...limb(-1)], { exact: false, blend: 0.006 }), group("grip", STRAP, "leather", [pill(0, v(0.01, -0.075), v(0.01, 0.075), 0.0205)]),
    group("nocks", "#d8cfb4", "wood", [1, -1].map((s) => pill(0, v(-0.125, (TIP - 0.02) * s), v(-0.135, (TIP + 0.022) * s), 0.0095, 0.005))),
    group("string", "#e4e1d8", "straw", NOCKS.map((n, i) => pill(3 + i, n, v(STRING_AT, 0), 0.0032))),
    ...arrowGroups(2, STRING_AT),
    // The cut-out bow of the Pixel look gets an arrow of the same texels.
    { name: "arrow-px", color: "#8a6735", sub: "wood", add: [], looks: ["pixel"], px: [bar(0, 10.4, "#8a6735"), bar(10.4, 11.8, "#8b8e95"), bar(-0.2, 2, "#e9e6de", 1.5)] }];
}
/** A piece of an arrow in texels of a drawing in the hand, along +Z from its notch. */
const bar = (from: number, to: number, color: string, wide = 0.5): FlatBox => { const t = 0.054; return { bone: 2, c: [0, 0, STRING_AT + ((from + to) / 2) * t], h: [t * 0.5, t * wide, ((to - from) / 2) * t], m: [1, 0, 0, 0, 1, 0, 0, 0, 1], color }; };
/** An arrow along +Z with its notch at `z`. */
export function arrowGroups(bone: number, z: number, point = "#9a9da3", feather = "#e9e6de", glow = 0): Group[] {
  const on = (d: number, x = 0, y = 0): V3 => [x, y, z + d];
  return [group("shaft", "#a68148", "wood", [pill(bone, on(0), on(0.66), 0.0065)]), group("point", point, glow ? "crystal" : "stone", [plate(bone, on(0.655), [[-0.022, 0], [0, 0.018], [0.022, 0], [0, 0.085]], 0.012, { rot: [90, 0, 0], bevel: 0.01, sharp: true })], { glow }),
    group("feathers", feather, "fur", [0, 120, 240].map((a) => plate(bone, on(0.02), [[0, 0.02], [0.03, 0], [0.03, 0.09], [0, 0.13]], 0.003, { rot: [90, 0, a] })))];
}

/** What is left of an outline between two upright cuts. */
function sawn(line: readonly V2[], x0: number, x1: number): V2[] {
  const cut = (from: readonly V2[], x: number, s: number): V2[] => from.flatMap((p, i) => { const q = from[(i + 1) % from.length], a = (p[0] - x) * s >= 0, b = (q[0] - x) * s >= 0, k = (x - p[0]) / (q[0] - p[0]), at: V2 = [x, p[1] + (q[1] - p[1]) * k]; return a ? (b ? [p] : [p, at]) : b ? [at] : []; });
  return cut(cut(line, x0, 1), x1, -1);
}
export function shield(): Group[] {
  const board: V2[] = [[-0.23, 0.32], [0.23, 0.32], [0.235, 0.02], [0.19, -0.16], [0.1, -0.29], [0, -0.35], [-0.1, -0.29], [-0.19, -0.16], [-0.235, 0.02]], rim = board.map(([x, y]): V3 => [x * 1.01, y * 1.01, 0]);
  return [...[-0.155, 0, 0.155].map((x, i) => group(`plank${i}`, i === 1 ? "#93693a" : "#84592f", "wood", [plate(0, [0, 0, 0.02], sawn(board, x - 0.0765, x + 0.0765), 0.026, { bevel: 0.004 })])),
    group("rim", IRON, "metal", [...strand(0, [...rim, rim[0], rim[1]].map(([x, y]): V3 => [x, y, 0.02]), 0.0165)]), group("boss", IRON, "metal", [ball(0, [0, 0.03, 0.044], [0.075, 0.075, 0.034]), ...[[-0.2, 0.28], [0.2, 0.28], [-0.2, 0], [0.2, 0], [0, -0.3]].map(([x, y]) => ball(0, [x, y, 0.034], [0.014, 0.014, 0.01]))]),
    group("straps", STRAP, "leather", [slab(0, [0, 0.1, -0.012], [0.14, 0.018, 0.005], 0.004), slab(0, [0, -0.06, -0.012], [0.13, 0.018, 0.005], 0.004)])];
}
export function shears(): Group[] {
  const half = (s: number): Prim[] => [plate(0, [0.004 * s, 0.05, 0], [[-0.012, 0], [0.016, 0.02], [0.012, 0.17], [0, 0.23], [-0.014, 0.08]], 0.007, { rot: [0, -90 + 180 * (s < 0 ? 1 : 0), 7 * s], bevel: 0.006, sharp: true })];
  return [group("blades", STUFF.iron[3], "metal", [...half(1), ...half(-1)]), group("pin", STUFF.iron[1], "metal", [ball(0, [0, 0.06, 0], [0.016, 0.012, 0.012])]), group("rings", "#8c2f28", "leather", [1, -1].map((s) => ring(0, [0, -0.015, 0.036 * s], 0.032, 0.009, [0, 0, 90])))];
}
export function flintAndSteel(): Group[] {
  return [group("steel", STUFF.iron[2], "metal", strand(0, [[-0.03, 0.02, 0.05], [-0.075, 0.03, 0.03], [-0.085, 0.09, 0.02], [-0.06, 0.14, 0.02], [0.03, 0.145, 0.02]], [0.012, 0.014, 0.015, 0.014, 0.011])),
    group("flint", "#2f3238", "stone", [lathe(0, [0.045, 0, 0.0], [[0.025, 0], [0.052, 0.03], [0.04, 0.085], [0.012, 0.115]], [12, 30, -16], 6)])];
}
export function grapple(): Group[] {
  const claw = (deg: number): Prim[] => { const a = (deg * Math.PI) / 180, at = (r: number, y: number): V3 => [Math.sin(a) * r, y, Math.cos(a) * r]; return strand(0, [at(0.01, 0.2), at(0.05, 0.215), at(0.098, 0.26), at(0.088, 0.33)], [0.013, 0.0125, 0.0105, 0.004]); };
  return [group("shank", STUFF.iron[1], "metal", [pill(0, [0, 0.02, 0], [0, 0.22, 0], 0.0135), ring(0, [0, 0, 0], 0.026, 0.008, [90, 0, 0])]), group("claws", STUFF.iron[2], "metal", [0, 120, 240].flatMap(claw)),
    group("rope", "#bb9a62", "straw", [-0.05, -0.028, -0.006].map((y, i) => ring(0, [0, y - 0.03, 0], 0.058 - i * 0.004, 0.0125, [i * 5 - 5, 0, 4 - i * 4])))];
}
/** Split cane with two red whippings and a brass reel that sits underneath the grip. */
export const ROD_TIP: V3 = [0, 0.766, 0.064];
export function rod(): Group[] {
  const brass = "#dc9e4b", spindle: V3 = [0, 0.132, 0.073], axle: V3 = [0, 0, 90];
  return [
    group("cane", "#d7a965", "wood", [
      ...strand(0, [[0, 0.06, 0], [0, 0.38, 0.008], [0, 0.61, 0.024], ROD_TIP], [0.021, 0.015, 0.012, 0.009]),
    ]),
    group("cork", ASH_DARK, "wood", [pill(0, [0, -0.145, 0], [0, 0.085, 0], 0.026)]),
    group("whipping", "#ac3228", "cloth", [
      ring(0, [0, 0.25, 0.005], 0.017, 0.007), ring(0, [0, 0.267, 0.005], 0.017, 0.007),
      ring(0, [0, 0.573, 0.022], 0.014, 0.006), ring(0, [0, 0.588, 0.023], 0.014, 0.006),
    ]),
    group("fittings", brass, "metal", [
      ring(0, [0, -0.14, 0], 0.023, 0.008), ring(0, [0, 0.082, 0], 0.023, 0.007),
      pill(0, [0, 0.132, 0], spindle, 0.012), ring(0, ROD_TIP, 0.014, 0.007, axle),
      ...[-0.027, 0.027].map((x) => ring(0, [x, spindle[1], spindle[2]], 0.045, 0.01, axle)),
      pill(0, [-0.055, 0.1, 0.073], [-0.033, 0.1, 0.073], 0.011),
    ]),
    group("line", "#f4e9c7", "straw", [
      ball(0, spindle, [0.034, 0.043, 0.043]),
      ...strand(0, [[0, 0.16, 0.089], [0, 0.37, 0.044], [0, 0.59, 0.052], ROD_TIP], [0.004, 0.003, 0.003, 0.003]),
    ]),
  ];
}

/** Wide cloth on a bent frame, as it is carried. Open over the head it is `wing`. */
export function glider(): Group[] {
  return [group("roll", "#b5402f", "cloth", [lathe(0, [0, -0.26, 0], [[0.02, 0], [0.05, 0.03], [0.058, 0.3], [0.05, 0.57], [0.018, 0.61]])]), group("lining", "#ecdfbe", "cloth", [ring(0, [0, -0.13, 0], 0.052, 0.012), ring(0, [0, 0.2, 0], 0.052, 0.012)]), group("poles", ASH_DARK, "wood", [pill(0, [0.022, -0.36, 0.01], [0.022, 0.46, 0.01], 0.011), pill(0, [-0.022, -0.36, -0.01], [-0.022, 0.46, -0.01], 0.011)])];
}
/** The glider in the air: origin at the bar the hands hold, nose along +Z. */
export function wing(): Group[] {
  const W = 1.12, at = (u: number, w: number): V3 => { const s = (u - 0.5) * 2, a = Math.abs(s); return [s * W, 0.5 - a * a * 0.2 + Math.sin(w * Math.PI) * 0.075 * (1 - a * 0.5) - w * 0.03, 0.62 - a * 0.62 - w * (0.86 - a * 0.42)]; };
  const cloth = (from: number, to: number, name: string, color: string, lining: string): Group => {
    const sheet: Sheet = { at: (u, w) => at(from + (to - from) * u, w), nu: 8, nv: 6, bones: () => [0, 0, 0], thick: 0.012, flutter: (_u, w) => w * w * 0.25 };
    return { name, color, lining, sub: "cloth", add: [], sheets: [sheet], px: sheetBoxes(sheet, 4, 5, [color], () => true, lining) };
  };
  const pole = (a: V3, b: V3, r = 0.0125): Prim => pill(0, a, b, r);
  return [cloth(0, 0.3, "left", "#b5402f", "#8f3426"), cloth(0.3, 0.7, "middle", "#ecdfbe", "#c9bb98"), cloth(0.7, 1, "right", "#b5402f", "#8f3426"),
    group("frame", ASH_DARK, "wood", [pole(at(0, 0), at(0.25, 0)), pole(at(0.25, 0), at(0.5, 0)), pole(at(0.5, 0), at(0.75, 0)), pole(at(0.75, 0), at(1, 0)), pole(at(0.5, 0), at(0.5, 1)), pole([-0.34, 0, 0], [0.34, 0, 0], 0.0155), pole([-0.3, 0, 0], at(0.36, 0.45)), pole([0.3, 0, 0], at(0.64, 0.45))], { px: [[at(0, 0), at(0.5, 0)], [at(0.5, 0), at(1, 0)], [at(0.5, 0), at(0.5, 1)], [[-0.34, 0, 0], [0.34, 0, 0]], [[-0.3, 0, 0], at(0.36, 0.45)], [[0.3, 0, 0], at(0.64, 0.45)]].flatMap(([a, b]) => pill(0, a as V3, b as V3, 0.022).boxes) })];
}

/** A stick with a burning head; the flame is alive. */
export function torch(): Group[] {
  const licks: [number, number, number, number][] = [[0, 0.33, 0.034, 0.12], [0.018, 0.32, 0.02, 0.075], [-0.017, 0.325, 0.021, 0.08]];
  return [group("stick", "#866437", "wood", [slab(0, [0, 0.09, 0], [0.0175, 0.21, 0.0175], 0.005)]), group("wrap", "#4a3626", "cloth", [slab(0, [0, 0.27, 0], [0.024, 0.04, 0.024], 0.009)]), group("coal", "#f08a1e", "ember", [ball(0, [0, 0.315, 0], [0.024, 0.016, 0.024])], { glow: 0.9 }),
    group("fire", "#ff9a2a", "ember", licks.map(([x, y, r, h]) => lathe(0, [x, y - 0.02, x * 0.6], [[r * 0.6, 0], [r, h * 0.22], [r * 0.62, h * 0.6], [0.001, h]])), { glow: 1, flutter: (_x, y) => Math.max(0, y - 0.32) * 5 }),
    group("heart", "#fff0a8", "ember", [lathe(0, [0, 0.315, 0.012], [[0.012, 0], [0.022, 0.025], [0.001, 0.075]]), lathe(0, [0, 0.315, -0.012], [[0.012, 0], [0.022, 0.025], [0.001, 0.075]])], { glow: 1, flutter: (_x, y) => Math.max(0, y - 0.32) * 4 })];
}
