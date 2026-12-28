/**
 * What the world is made of, as sound. Each material answers four touches in its own way: how heavy it lands, what its
 * grains do, whether it rings, and how it falls apart. Loudness is set by ear weighting (see `finish`), so a pane and a
 * clod of earth are equally loud although their waves look nothing alike.
 */
import type { BlockDef } from "../content/blocks";
import { air, blank, bubble, creak, crumbs, dice, finish, hold, ring, seedOf, strike, swell, type Body, type Clip } from "./synth";

export type Family = BlockDef["family"];
export const FAMILIES: readonly Family[] = ["earth", "sand", "rock", "wood", "leaf", "plant", "seam", "glass", "cloth", "metal", "liquid"];
/** Turf and frozen turf belong to the earth family in the rules, but nobody would mistake them underfoot. */
export type Stuff = Family | "turf" | "frost";
/** A pumpkin and a cactus grow, but they are as hard as wood, and one can stand on them. A lily pad is a leaf. */
export const feltAs = (b: BlockDef): Family => (b.family === "plant" && b.solid ? (b.shape === "flat" ? "leaf" : "wood") : b.family);
export const STUFF: readonly Stuff[] = [...FAMILIES, "turf", "frost"];
/** `row` is a block set down in a run, twelve a second: a fingertip where `place` is a hand. */
export type Touch = "step" | "dig" | "break" | "place" | "row";
export const TOUCHES: readonly Touch[] = ["step", "dig", "break", "place", "row"];
/** Different takes of each sound, so feet and picks never sound like a machine. */
export const TAKES: Readonly<Record<Touch, number>> = { step: 5, dig: 4, break: 3, place: 3, row: 2 };
const RATE = 24000;
const SECONDS: Record<Touch, number> = { step: 0.21, dig: 0.24, break: 0.68, place: 0.27, row: 0.08 };
/** Loudest 0.4 s in LUFS. The mix is built on these: see THE MIX in director.ts. */
const LOUD: Record<Touch, number> = { step: -33.5, dig: -27.5, break: -22.5, place: -24.5, row: -33.5 };
/** Everything below this is taken from the blocks of a run, Hz. Twelve small thumps a second are a drill, twelve small knocks are not. */
const WEIGHTLESS = 260;

const STONE: Body = [[1, 0.6, 0.014], [1.72, 0.5, 0.01], [2.93, 0.34, 0.007], [4.36, 0.2, 0.004]];
const TIMBER: Body = [[1, 0.7, 0.042], [2.42, 0.72, 0.03], [4.1, 0.5, 0.018], [6.3, 0.28, 0.01]];
const SEAM: Body = [[1, 0.5, 0.15], [1.503, 0.34, 0.11], [2.32, 0.24, 0.08], [3.11, 0.12, 0.05]];
const GLASS: Body = [[1, 0.5, 0.08], [1.73, 0.4, 0.06], [2.66, 0.28, 0.045], [3.91, 0.14, 0.025]];
const IRON: Body = [[1, 0.5, 0.2], [2.32, 0.36, 0.16], [3.93, 0.24, 0.1], [5.1, 0.12, 0.06]];
const STALK: Body = [[1, 0.5, 0.005], [2.31, 0.4, 0.0035]];

interface Hand { o: Float32Array; r: () => number; /** Two values around 1, new each time. */ j: (spread?: number) => number }
type Hit = (h: Hand, at: number, a: number, touch: Touch) => void;
const thud = ({ o, j }: Hand, at: number, f: number, a: number, d = 0.03) => strike(o, RATE, { at, f: f * j(0.1), amp: a, decay: d, bend: 0.7, attack: 0.002 });

/**
 * Sand and leaves hiss, and nothing is heard as often as a step. Underfoot they are pitched this much lower than under a tool: a hiss at 5 kHz is what makes an
 * hour of walking tiring (sharpness, see tools/listen/hearing.ts).
 */
const UNDERFOOT = 0.68;
/** One contact with each material. Steps, digs and settling pieces are built from these. */
const HIT: Record<Stuff, Hit> = {
  // Heavy and damp: a dull push with a few soft crumbs.
  earth: (h, at, a) => { thud(h, at, 108, 0.55 * a); air(h.o, RATE, h.r, { at, amp: 1.2 * a, length: 0.1, from: 620 * h.j(), to: 240, q: 0.6 }); crumbs(h.o, RATE, h.r, { at: at + 0.006, length: 0.1, count: 18, amp: 0.8 * a, low: 380, high: 2000 * h.j(), ring: 1.3 }); },
  // The same ground with a coat of threads on it: the brush of the blades leads, the push follows.
  turf: (h, at, a) => { air(h.o, RATE, h.r, { at, amp: 0.34 * a, length: 0.14, from: 2900 * h.j(), to: 1700, q: 0.7, shape: hold(0.2, 0.7), flutter: 0.5 }); crumbs(h.o, RATE, h.r, { at, length: 0.12, count: 18, amp: 0.42 * a, low: 700, high: 4200, ring: 1.2, fall: 2, swell: 0.12 }); thud(h, at + 0.01, 98, 0.36 * a); air(h.o, RATE, h.r, { at: at + 0.008, amp: 0.4 * a, length: 0.08, from: 330, to: 170, q: 0.6 }); },
  // Packed grains that squeak against each other as they give.
  frost: (h, at, a) => { crumbs(h.o, RATE, h.r, { at, length: 0.15, count: 64, amp: 0.7 * a, low: 750, high: 3300 * h.j(), ring: 3.2, fall: 1.3, swell: 0.22 }); air(h.o, RATE, h.r, { at: at + 0.01, amp: 0.4 * a, length: 0.12, from: 950 * h.j(), to: 1500, q: 2.6, shape: hold(0.3, 0.5), flutter: 0.9 }); thud(h, at, 105, 0.25 * a); },
  // No weight at all, only a dry spreading rush.
  sand: (h, at, a, touch) => { const k = touch === "step" ? UNDERFOOT : 1; air(h.o, RATE, h.r, { at, amp: 0.8 * a, length: 0.15, from: 3900 * k * h.j(), to: 2300 * k, q: 0.5, shape: hold(0.12, 0.8), flutter: 0.2 }); crumbs(h.o, RATE, h.r, { at, length: 0.14, count: 50, amp: 0.4 * a, low: 2200 * k, high: 7400 * k, ring: 1.3, fall: 2, swell: 0.1 }); air(h.o, RATE, h.r, { at, amp: 0.3 * a, length: 0.07, from: 520, to: 260 }); },
  // Short dry clack and a little grit.
  rock: (h, at, a, touch) => { ring(h.o, RATE, h.r, { at, f: (touch === "step" ? 760 : 1020) * h.j(0.16), amp: 0.9 * a, body: STONE, loose: 0.08 }); air(h.o, RATE, h.r, { at, amp: 0.5 * a, length: 0.018, from: 2600, q: 0.5 }); crumbs(h.o, RATE, h.r, { at: at + 0.004, length: 0.09, count: 12, amp: 0.4 * a, low: 1700, high: 6200, ring: 2 }); thud(h, at, 150, 0.35 * a, 0.018); },
  // A hollow knock with three clear partials.
  wood: (h, at, a, touch) => { ring(h.o, RATE, h.r, { at, f: (touch === "step" ? 196 : 228) * h.j(0.1), amp: a, body: TIMBER, loose: 0.05 }); air(h.o, RATE, h.r, { at, amp: 0.7 * a, length: 0.018, from: 1500 * h.j(), q: 0.6 }); },
  leaf: (h, at, a, touch) => { const k = touch === "step" ? UNDERFOOT : 1; crumbs(h.o, RATE, h.r, { at, length: 0.17, count: 42, amp: 0.7 * a, low: 1900 * k, high: 7800 * k, ring: 1.5, fall: 1.4, swell: 0.15 }); air(h.o, RATE, h.r, { at, amp: 0.3 * a, length: 0.17, from: 4300 * k * h.j(), to: 3000 * k, q: 0.6, shape: swell, flutter: 0.9 }); },
  // A stalk snaps, then its blades brush past.
  plant: (h, at, a) => { ring(h.o, RATE, h.r, { at, f: 1380 * h.j(0.3), amp: 0.8 * a, body: STALK }); air(h.o, RATE, h.r, { at: at + 0.008, amp: 0.34 * a, length: 0.13, from: 2500 * h.j(), to: 4200, q: 0.9, shape: hold(0.3, 0.6), flutter: 0.4 }); crumbs(h.o, RATE, h.r, { at: at + 0.01, length: 0.1, count: 9, amp: 0.4 * a, low: 1200, high: 5200, ring: 1.6 }); },
  // Stone in front, something that rings behind it. Underfoot the ring has to carry the difference to bare rock alone, so there it is
  // louder than the stone, and all of it lies above 1 kHz where the smallest loudspeaker plays.
  seam: (h, at, a, touch) => { const step = touch === "step"; HIT.rock(h, at, (step ? 0.5 : 0.8) * a, touch); ring(h.o, RATE, h.r, { at: at + 0.002, f: 1480 * h.j(0.05), amp: (step ? 0.4 : 0.24) * a, body: SEAM, loose: 0.015, attack: 0.002 }); },
  glass: (h, at, a) => { ring(h.o, RATE, h.r, { at, f: 1980 * h.j(0.08), amp: 0.55 * a, body: GLASS, attack: 0.001 }); air(h.o, RATE, h.r, { at, amp: 0.16 * a, length: 0.012, from: 4200, q: 0.6 }); thud(h, at, 230, 0.25 * a, 0.012); },
  // Soft, round, over at once.
  cloth: (h, at, a) => { air(h.o, RATE, h.r, { at, amp: a, length: 0.09, from: 640 * h.j(), to: 260, q: 0.55, shape: hold(0.08, 0.8) }); air(h.o, RATE, h.r, { at: at + 0.03, amp: 0.16 * a, length: 0.1, from: 1900, to: 1100, q: 0.8, shape: swell }); thud(h, at, 118, 0.4 * a, 0.02); },
  metal: (h, at, a, touch) => { ring(h.o, RATE, h.r, { at, f: 592 * h.j(0.05), amp: 0.6 * a, body: touch === "step" ? IRON.map(([f, g, d]) => [f, g, d * 0.35] as const) : IRON, loose: 0.012, attack: 0.0015 }); air(h.o, RATE, h.r, { at, amp: 0.25 * a, length: 0.014, from: 2300, q: 0.6 }); thud(h, at, 170, 0.35 * a, 0.02); },
  liquid: (h, at, a) => { air(h.o, RATE, h.r, { at, amp: 0.5 * a, length: 0.17, from: 620 * h.j(), to: 1250, q: 0.8, shape: hold(0.25, 0.6), flutter: 0.5 }); for (let i = 0; i < 4; i++) bubble(h.o, RATE, at + 0.02 + h.r() * 0.12, 420 + h.r() * 900, 0.4 * a * (0.4 + h.r() * 0.6)); },
};

/** How each thing gives way. The first tenth of a second says that it broke, the rest says what it was. */
const BREAK: Record<Stuff, (h: Hand) => void> = {
  earth: (h) => { HIT.earth(h, 0, 1, "break"); HIT.earth(h, 0.07 * h.j(), 0.6, "break"); crumbs(h.o, RATE, h.r, { at: 0.08, length: 0.48, count: 46, amp: 0.6, low: 260, high: 2200, ring: 1.4, fall: 2.6 }); thud(h, 0.2 * h.j(0.4), 84, 0.3); },
  turf: (h) => { air(h.o, RATE, h.r, { amp: 0.5, length: 0.2, from: 1500, to: 3400, q: 1, shape: hold(0.3, 0.4), flutter: 0.9 }); HIT.earth(h, 0.05, 1, "break"); crumbs(h.o, RATE, h.r, { at: 0.1, length: 0.45, count: 42, amp: 0.5, low: 320, high: 3600, ring: 1.3, fall: 2.6 }); },
  frost: (h) => { HIT.frost(h, 0, 1, "break"); HIT.earth(h, 0.05, 0.7, "break"); crumbs(h.o, RATE, h.r, { at: 0.12, length: 0.42, count: 50, amp: 0.5, low: 900, high: 4400, ring: 2.6, fall: 2.4 }); },
  sand: (h) => { HIT.sand(h, 0, 1, "break"); air(h.o, RATE, h.r, { at: 0.06, amp: 0.6, length: 0.55, from: 3300, to: 1900, q: 0.6, shape: (t) => Math.min(1, t * 9) * (1 - t) ** 1.6, flutter: 0.35 }); crumbs(h.o, RATE, h.r, { at: 0.08, length: 0.5, count: 90, amp: 0.3, low: 2000, high: 7000, ring: 1.3, fall: 2 }); },
  rock: (h) => { for (let i = 0; i < 3; i++) HIT.rock(h, i * 0.014 * h.j(0.6), 1 - i * 0.2, "break"); thud(h, 0.004, 92, 0.9, 0.05); crumbs(h.o, RATE, h.r, { at: 0.03, length: 0.5, count: 44, amp: 0.5, low: 900, high: 5200, ring: 2.4, fall: 2.8 }); for (let i = 0; i < 6; i++) ring(h.o, RATE, h.r, { at: 0.09 + i * 0.075 * h.j(0.7), f: 640 + h.r() * 900, amp: 0.5 * 0.72 ** i, body: STONE, loose: 0.1 }); },
  wood: (h) => { creak(h.o, RATE, h.r, { length: 0.07, from: 190, to: 90, amp: 0.45, f: 900 * h.j(), body: STALK, shape: () => 1 }); HIT.wood(h, 0.05, 1, "break"); ring(h.o, RATE, h.r, { at: 0.055, f: 1650 * h.j(), amp: 0.5, body: STALK }); HIT.wood(h, 0.17 * h.j(), 0.5, "break"); HIT.wood(h, 0.3 * h.j(), 0.28, "step"); crumbs(h.o, RATE, h.r, { at: 0.06, length: 0.36, count: 20, amp: 0.4, low: 800, high: 3600, ring: 3 }); },
  leaf: (h) => { HIT.leaf(h, 0, 1, "break"); crumbs(h.o, RATE, h.r, { at: 0.05, length: 0.58, count: 80, amp: 0.55, low: 1700, high: 7600, ring: 1.6, fall: 1.7 }); air(h.o, RATE, h.r, { at: 0.03, amp: 0.3, length: 0.55, from: 4600, to: 2600, q: 0.7, shape: hold(0.15, 0.8), flutter: 1.2 }); },
  plant: (h) => { HIT.plant(h, 0, 1, "break"); HIT.plant(h, 0.05 * h.j(), 0.6, "break"); air(h.o, RATE, h.r, { at: 0.05, amp: 0.3, length: 0.35, from: 3600, to: 1900, q: 0.8, shape: hold(0.2, 0.8), flutter: 0.8 }); },
  seam: (h) => { BREAK.rock(h); for (let i = 0; i < 5; i++) ring(h.o, RATE, h.r, { at: 0.02 + i * 0.08 * h.j(0.6), f: [1480, 1865, 2217, 2794, 3320][Math.floor(h.r() * 5)], amp: 0.42 * 0.8 ** i, body: SEAM, loose: 0.01, attack: 0.002 }); },
  // Shards: many small bright rings that fall and settle. Kept low in the highs, because panes break often.
  glass: (h) => { HIT.glass(h, 0, 0.9, "break"); air(h.o, RATE, h.r, { amp: 0.4, length: 0.05, from: 3400, q: 0.6 }); for (let i = 0; i < 26; i++) { const t = h.r() ** 1.6; ring(h.o, RATE, h.r, { at: 0.015 + t * 0.5, f: 2100 + h.r() * 3600, amp: 0.34 * (1 - t) * (0.4 + h.r()), body: [[1, 0.6, 0.03], [1.61, 0.4, 0.02]], attack: 0.0015 }); } },
  cloth: (h) => { HIT.cloth(h, 0, 1, "break"); air(h.o, RATE, h.r, { at: 0.03, amp: 0.5, length: 0.3, from: 1500, to: 480, q: 0.8, shape: hold(0.15, 0.7), flutter: 1.3 }); HIT.cloth(h, 0.24 * h.j(), 0.45, "break"); },
  metal: (h) => { HIT.metal(h, 0, 1, "break"); HIT.metal(h, 0.09 * h.j(), 0.5, "break"); HIT.metal(h, 0.21 * h.j(), 0.28, "break"); },
  liquid: (h) => { air(h.o, RATE, h.r, { amp: 0.8, length: 0.4, from: 700, to: 1500, q: 0.6, shape: hold(0.1, 0.8), flutter: 0.6 }); for (let i = 0; i < 12; i++) bubble(h.o, RATE, 0.03 + h.r() * 0.45, 340 + h.r() * 900, 0.4 * h.r()); },
};

export const materialKey = (stuff: string, touch: Touch, take: number) => `m.${stuff}.${touch}.${take}`;
export function renderMaterial(stuff: Stuff, touch: Touch, take: number): Clip {
  const o = blank(SECONDS[touch], RATE), r = dice(seedOf(`${stuff}.${touch}`) + take * 7919), j = (spread = 0.2) => 1 + (r() - 0.5) * spread, h: Hand = { o, r, j };
  if (touch === "break") BREAK[stuff](h);
  else if (touch === "dig") HIT[stuff](h, 0, 1, touch);
  // One touch and no settling: the next block is already on its way. Pitched as underfoot, where hissing things are lower.
  else if (touch === "row") HIT[stuff](h, 0, 1, "step");
  // Heel, then toe.
  else if (touch === "step") { HIT[stuff](h, 0, 1, touch); HIT[stuff](h, 0.052 * j(0.5), 0.42 * j(0.4), touch); }
  // Set down with a little weight, then it settles.
  else { HIT[stuff](h, 0, 1, touch); if (stuff !== "leaf" && stuff !== "plant" && stuff !== "glass") thud(h, 0.002, 126, 0.36, 0.03); HIT[stuff](h, 0.085 * j(0.3), 0.26, "step"); }
  return { rate: RATE, data: finish(o, RATE, LOUD[touch], { tail: 0.05, floor: touch === "row" ? WEIGHTLESS : undefined }) };
}

// ---- Tools ---------------------------------------------------------------------------------------------------------
/** The other half of every dig: what the hand holds. It is laid over the sound of the material. */
export type Swing = "hand" | "pickaxe" | "axe" | "shovel" | "shears" | "hoe";
export const SWINGS: readonly Swing[] = ["hand", "pickaxe", "axe", "shovel", "shears", "hoe"];
export const SWING_TAKES = 2;
export const swingKey = (tool: Swing, take: number) => `t.${tool}.${take}`;
const SWING: Record<Swing, (h: Hand) => void> = {
  hand: (h) => { air(h.o, RATE, h.r, { amp: 1, length: 0.07, from: 700 * h.j(), to: 320, q: 0.6, shape: hold(0.1, 0.8) }); thud(h, 0, 140, 0.4, 0.015); },
  pickaxe: (h) => { ring(h.o, RATE, h.r, { f: 2210 * h.j(0.06), amp: 0.5, body: [[1, 0.5, 0.05], [1.51, 0.3, 0.035], [2.43, 0.2, 0.02]], attack: 0.0015 }); air(h.o, RATE, h.r, { amp: 0.25, length: 0.012, from: 3200, q: 0.6 }); },
  axe: (h) => { ring(h.o, RATE, h.r, { f: 330 * h.j(0.1), amp: 0.8, body: [[1, 1, 0.022], [2.9, 0.4, 0.012]] }); ring(h.o, RATE, h.r, { f: 1720, amp: 0.16, body: [[1, 1, 0.03]] }); air(h.o, RATE, h.r, { at: 0.004, amp: 0.4, length: 0.03, from: 2100, q: 0.7 }); },
  shovel: (h) => { air(h.o, RATE, h.r, { amp: 0.8, length: 0.15, from: 2500 * h.j(), to: 1250, q: 1.3, shape: hold(0.2, 0.7), flutter: 0.7 }); ring(h.o, RATE, h.r, { f: 930, amp: 0.14, body: [[1, 0.6, 0.05], [2.7, 0.3, 0.03]] }); },
// Two blades that close.
  shears: (h) => { air(h.o, RATE, h.r, { amp: 0.6, length: 0.07, from: 3000 * h.j(), to: 5200, q: 1.6, shape: hold(0.4, 0.5) }); ring(h.o, RATE, h.r, { at: 0.06, f: 3100 * h.j(0.06), amp: 0.3, body: [[1, 0.6, 0.03], [1.62, 0.4, 0.02]] }); },
  // A blade drawn through crumbs.
  hoe: (h) => { air(h.o, RATE, h.r, { amp: 0.7, length: 0.14, from: 1900 * h.j(), to: 900, q: 1.1, shape: hold(0.3, 0.6), flutter: 0.6 }); crumbs(h.o, RATE, h.r, { at: 0.03, length: 0.12, count: 16, amp: 0.4, low: 700, high: 3000, ring: 1.4, fall: 1.5 }); },
};
export function renderSwing(tool: Swing, take: number): Clip {
  const o = blank(0.2, RATE), r = dice(seedOf(`tool.${tool}`) + take * 7919), j = (spread = 0.2) => 1 + (r() - 0.5) * spread;
  SWING[tool]({ o, r, j });
  return { rate: RATE, data: finish(o, RATE, -31, { tail: 0.04 }) };
}
