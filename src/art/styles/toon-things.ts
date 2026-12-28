/**
 * Toon's own hand for everything one carries. Every thing is a few shapes laid over each other, and each shape has three
 * flat tones and one light edge on the side where the light comes from, the upper left. One dark line of even width runs
 * around the whole thing, and a thinner one where one part lies on another.
 *
 * The same list of parts is the picture in the bar and the pack (`paintThing`), the thing in the hand and the thing on the
 * ground (src/actors/mesh/painted.ts), and for plants the picture in the land (toon-built.ts). Places are texels of the
 * drawing the other looks use, and the outline keeps to that drawing within about one texel. Only the torch and the
 * lantern are drawn stouter, because they are too thin there to be read with a line around them.
 */
import { STUFF, type Stuff } from "../tiles/items";
import { all, blob, both, Canvas, cord, cut, less, oval, sickle, stroke, within, type Shape } from "./toon-shapes";

/** Shade, body, light, light edge. */
export type Tones = readonly [string, string, string, string];
export interface Mark { shape: Shape; color: string }
export interface Part {
  shape: Shape; tones: Tones;
  /** Texels from its front to its back. */
  thick: number;
  /** Painted on it, one over the other. */
  marks: readonly Mark[];
  /** How wide its dark side and its light edge are, in texels. */
  shade: number; edge: number;
  /** Hangs on another bone of the thing: 1 is the string of a bow, 2 the arrow on it, which no picture shows. */
  bone?: 1 | 2;
  /** Flickers above this row, the more the higher: flames. */
  sways?: number;
  /** What it is in the hand, where a thing as large as a bow would look clumsy with the strokes that a small picture needs. */
  held?: Part;
  /** A lump, not a plate: this many texels of its rim fall away to the side. A picture does not show it. */
  round?: number;
}
export const INK = "#2b1f24";
/** Width of the line around a thing and of the one between two of its parts, in texels. */
export const LINE = 0.46, SEAM = 0.24;
/** Room for that line around a picture. */
const AIR = 0.5;

type P = readonly [number, number];
interface How { thick?: number; marks?: readonly Mark[]; shade?: number; edge?: number; bone?: 1 | 2; sways?: number; held?: Shape }
export function part(shape: Shape, tones: Tones, { thick = 1.6, marks = [], shade = 0.95, edge = 0.42, bone, sways, held }: How = {}): Part {
  const D = Math.SQRT1_2, under: Mark[] = shade ? [{ shape: sickle(shape, -shade * D, -shade * D), color: tones[0] }] : [], over: Mark[] = edge ? [{ shape: sickle(shape, edge * D, edge * D), color: tones[3] }] : [];
  return { shape, tones, thick, shade, edge, bone, sways, held: held && part(held, tones, { thick, marks, shade: shade * 0.45, edge: edge * 0.5, bone, sways }), marks: [...under, ...marks.map((m) => ({ ...m, shape: both(shape, m.shape) })), ...over] };
}
export const mark = (shape: Shape, color: string): Mark => ({ shape, color });
const of = (s: Stuff): Tones => [s[1], s[2], s[3], s[4]];
export const box = (x0: number, y0: number, x1: number, y1: number): Shape => cut([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
/** Mirrored about the middle of the tile. */
const flip = (s: Shape): Shape => ({ box: [16 - s.box[2], s.box[1], 16 - s.box[0], s.box[3]], deep: (x, y) => s.deep(16 - x, y) });

/** Things with a haft lie along the diagonal: `t` runs from the lower left end up to the head, `s` to the upper left side. */
const frame = (x0: number, y0: number) => (t: number, s: number, sharp?: 1): readonly [number, number, 1?] => { const D = Math.SQRT1_2, x = x0 + (t - s) * D, y = y0 - (t + s) * D; return sharp ? [x, y, 1] : [x, y]; };
const H = frame(2.05, 14.95), S = frame(1.25, 14.75);
const HAFT: Tones = ["#5f4320", "#8a6735", "#a98349", "#c9a366"], GRIP: Tones = ["#4a2c1c", "#6e452b", "#8a5a38", "#a87449"];
const haft = (from: number, to: number, half = 0.88): Part => part(cut([H(from, -half), H(to, -half), H(to, half), H(from, half)]), HAFT, { thick: 1.7, shade: 0.75, edge: 0.4, marks: [mark(stroke(...pair(H(4, -0.1), H(7.6, 0.05)), 0.13), HAFT[0]), mark(stroke(...pair(H(8.4, 0.25), H(10.4, 0.15)), 0.12), HAFT[0])] });
const pair = (a: readonly [number, number, 1?], b: readonly [number, number, 1?]): [number, number, number, number] => [a[0], a[1], b[0], b[1]];

/** The warm binding and diamond-shaped rivet also appear on the forged tools. */
const wrapAt = (t: number, m: Tones): Part => part(
  cut([H(t - 2.2, -1.08), H(t, -1.08), H(t, 1.08), H(t - 2.2, 1.08)]), GRIP, {
    thick: 2.25, shade: 0.5, edge: 0.2,
    marks: [-1.65, -0.84].map((s) => mark(stroke(...pair(H(t + s - 0.28, 1.05), H(t + s + 0.28, -1.05)), 0.24, 0, 1, 1), GRIP[3]))
      .concat(mark(stroke(...pair(H(t - 0.2, -1.08), H(t - 0.2, 1.08)), 0.35), m[2])),
  });
const rivet = (t: number, m: Tones) => [
  mark(cut([H(t - 1.08, 0), H(t, -1.02), H(t + 1.08, 0), H(t, 1.02)]), m[0]),
  mark(cut([H(t - 0.68, 0), H(t, -0.62), H(t + 0.68, 0), H(t, 0.62)]), "#f7c96c"),
];

type ToolKind = "pickaxe" | "axe" | "shovel" | "hoe" | "sword";
const TOOLS: Record<ToolKind, (m: Tones, glint: string) => Part[]> = {
  pickaxe: (m, glint) => [
    haft(0, 15.4), wrapAt(12.2, m),
    part(blob([H(10.7, 7.35, 1), H(13.5, 4.6), H(15.1, 1.9), H(15.1, -1.9), H(13.5, -4.6), H(10.7, -7.35, 1), H(12, -4.1), H(12.7, -1.5), H(12.7, 1.5), H(12, 4.1)]), m, { thick: 2.4, shade: 1, edge: 0.5, marks: [mark(stroke(...pair(H(13.55, 4), H(14.6, 1.8)), 0.24, 0.1), glint)] }),
    part(cut([H(12.1, -1.45), H(15.9, -1.45), H(15.9, 1.45), H(12.1, 1.45)]), m, { thick: 3.2, shade: 0.8, edge: 0.45, marks: rivet(14, m) }),
  ],
  axe: (m, glint) => [
    haft(0, 15.9), wrapAt(9.7, m),
    part(blob([H(14.1, 0.9, 1), H(14, 3), H(15.4, 6.4, 1), H(12.6, 7.7), H(9.6, 7.5), H(7.1, 5.6, 1), H(9.7, 3), H(10, 0.9, 1)]), m, { thick: 1.9, shade: 0.9, edge: 0.5, marks: [mark(less(box(0, 0, 16, 16), blob([H(16, 0), H(14.6, 5), H(12.4, 6.2), H(9.9, 6.1), H(7.6, 4.8), H(6, 0)])), m[2]), mark(stroke(...pair(H(13.1, 6.9), H(10.6, 6.9)), 0.2, 0.1), glint)] }),
    part(cut([H(9.6, -2), H(14.4, -2), H(14.4, 1.5), H(9.6, 1.5)]), m, { thick: 3, shade: 0.9, edge: 0.45, marks: rivet(12, m) }),
  ],
  shovel: (m, glint) => [
    haft(0, 11.5), wrapAt(8.3, m),
    part(blob([H(10.1, 1.5), H(10.9, 2.95), H(13.9, 3.1), H(16.5, 2), H(17.7, 0), H(16.5, -2), H(13.9, -3.1), H(10.9, -2.95), H(10.1, -1.5)]), m, { thick: 1.6, shade: 1.1, edge: 0.5, marks: [mark(stroke(...pair(H(11.4, 0), H(15.2, 0)), 0.42), m[0]), mark(stroke(...pair(H(12.2, 2), H(15, 1.8)), 0.24, -0.1), glint)] }),
    part(cut([H(8.2, -1.25), H(11.9, -0.8), H(11.9, 0.8), H(8.2, 1.25)]), m, { thick: 2.6, shade: 0.7, edge: 0.4 }),
  ],
  hoe: (m, glint) => [
    haft(0, 15.8), wrapAt(11.6, m),
    part(blob([H(14.4, 0.6, 1), H(14.7, 2.6), H(13.6, 6.3), H(12, 7.5), H(10.4, 6.6, 1), H(11.5, 4.7), H(12.1, 2.6), H(11.9, 0.6, 1)]), m, { thick: 2, shade: 0.9, edge: 0.5, marks: [mark(stroke(...pair(H(13.8, 3), H(12.9, 5.9)), 0.22, 0.15), glint)] }),
    part(cut([H(11.4, -1.4), H(15, -1.4), H(15, 1.4), H(11.4, 1.4)]), m, { thick: 2.9, shade: 0.75, edge: 0.45 }),
  ],
  sword: (m, glint) => [
    part(cut([S(0.6, -0.8), S(5.2, -0.8), S(5.2, 0.8), S(0.6, 0.8)]), GRIP, { thick: 1.7, shade: 0.7, edge: 0.35, marks: [1.9, 3.1, 4.3].map((t) => mark(stroke(...pair(S(t - 0.25, 1), S(t + 0.25, -1)), 0.2, 0, 1, 1), GRIP[0])) }),
    part(cut([S(4.6, -1.3), S(17.9, -1.3), S(19.9, 0), S(17.9, 1.3), S(4.6, 1.3)]), m, { thick: 1.4, shade: 0, edge: 0.46, marks: [mark(cut([S(4, 0), S(19.9, 0), S(17.9, -2), S(4, -2)]), m[0]), mark(stroke(...pair(S(6.4, 0), S(16.4, 0)), 0.26, 0, 0.6, 0.2), m[2]), mark(stroke(...pair(S(14.6, 0.62), S(17.6, 0.62)), 0.2), glint)] }),
    part(blob([S(4.1, 4), S(5.3, 3.9), S(5.7, 1.4), S(5.7, -1.4), S(5.3, -3.9), S(4.1, -4), S(4.3, -1.4), S(4.3, 1.4)]), m, { thick: 2.6, shade: 0.7, edge: 0.4, marks: [mark(cut([S(4.32, 0), S(5, -1), S(5.65, 0), S(5, 1)]), "#f7c96c")] }),
    part(oval(...at(S(0.35, 0)), 1.12, 1.12), m, { thick: 2.4, shade: 0.7, edge: 0.4 }),
  ],
};
const at = (p: readonly [number, number, 1?]): [number, number] => [p[0], p[1]];

type ArmorKind = "helmet" | "chestplate" | "leggings" | "boots";
const ARMOR: Record<ArmorKind, (m: Tones, glint: string) => Part[]> = {
  helmet: (m, glint) => [
    part(blob([[2.5, 12.4, 1], [2.5, 6.9], [4.6, 4.3], [8, 3.5], [11.4, 4.3], [13.5, 6.9], [13.5, 12.4, 1], [10.8, 12.4, 1], [10.6, 9.4, 1], [5.4, 9.4, 1], [5.2, 12.4, 1]]), m, { thick: 3, shade: 1.2, edge: 0.5, marks: [mark(stroke(4.3, 6.8, 6.7, 4.9, 0.34, -0.3), glint)] }),
    part(blob([[2.5, 8.1, 1], [8, 7.6], [13.5, 8.1, 1], [13.5, 9.7, 1], [8, 9.3], [2.5, 9.7, 1]]), m, { thick: 3.9, shade: 0.55, edge: 0.4 }),
  ],
  chestplate: (m, glint) => [
    part(blob([[2.9, 1.9], [5.3, 1.9], [6.5, 3.4], [8, 4.1], [9.5, 3.4], [10.7, 1.9], [13.1, 1.9], [14.5, 3.4], [14.5, 7.1, 1], [12.2, 7.1, 1], [12.3, 14, 1], [8, 14.4], [3.7, 14, 1], [3.8, 7.1, 1], [1.5, 7.1, 1], [1.5, 3.4]]), m, { thick: 3, shade: 1.2, edge: 0.5,
      marks: [mark(stroke(8, 5, 8, 11.6, 0.3, 0, 0.7, 0.4), m[0]), mark(stroke(4.6, 8.7, 11.4, 8.7, 0.28, 0.9), m[0]), mark(box(0, 11.9, 16, 12.3), m[0]), mark(box(0, 12.3, 16, 13.2), m[2]), mark(stroke(4.9, 7.3, 5.1, 4.2, 0.34, 0.25), glint), mark(stroke(2.4, 5.8, 2.6, 4, 0.24, 0.1), glint)] }),
  ],
  leggings: (m, glint) => [
    part(blob([[2.9, 1.9, 1], [13.1, 1.9, 1], [13.6, 14.1, 1], [9.5, 14.1, 1], [9.2, 7.8], [8, 6.5], [6.8, 7.8], [6.5, 14.1, 1], [2.4, 14.1, 1]]), m, { thick: 2.6, shade: 1.1, edge: 0.5,
      marks: [mark(box(0, 9.6, 7.4, 10), m[0]), mark(box(8.6, 9.6, 16, 10), m[0]), mark(oval(4.5, 11, 1.1, 0.8), m[2]), mark(oval(11.4, 11, 1.1, 0.8), m[2]), mark(stroke(4.1, 8.4, 4.2, 5.4, 0.32, 0.15), glint)] }),
    part(cut([[2.7, 1.9], [13.3, 1.9], [13.4, 4], [2.6, 4]]), m, { thick: 3.3, shade: 0.6, edge: 0.4, marks: [mark(box(7.1, 2.4, 8.9, 3.6), glint)] }),
  ],
  boots: (m, glint) => [0, 1].flatMap((right) => {
    const f = (s: Shape): Shape => (right ? flip(s) : s);
    return [
      part(f(blob([[2.5, 5, 1], [5.9, 5, 1], [5.8, 9.4], [6.3, 11.2], [6.3, 14.1, 1], [0.6, 14.1, 1], [0.5, 12.3], [1.5, 11], [2.7, 10.4], [2.7, 8]])), m, { thick: 2.6, shade: 0.9, edge: 0.46, marks: [mark(box(0, 13, 16, 14.5), m[0]), mark(right ? stroke(11.2, 9.8, 11.2, 7.2, 0.28) : stroke(3.6, 9.8, 3.6, 7.2, 0.28), glint)] }),
      part(f(cut([[2.1, 4.6], [6.2, 4.6], [6.2, 6.4], [2.1, 6.4]])), m, { thick: 3.3, shade: 0.5, edge: 0.36 }),
    ];
  }),
};

/** A lump with broken faces: the outline, two dark faces and two light ones. */
const LUMP = [[5.4, 2.9], [9.7, 2.8], [12.3, 4.6], [13.9, 7], [13.6, 10.1], [11.3, 12], [8.9, 13.2], [5.2, 13.1], [2.5, 11.7], [1.9, 8.9], [2.3, 6.4], [3.6, 4.3]] as const satisfies readonly P[];
const coal = (m: Tones, grain: string): Part[] => [part(cut(LUMP), m, { thick: 7, shade: 1.3, edge: 0.45, marks: [
  mark(cut([[8.6, 7.6], [13.9, 7], [13.6, 10.1], [11.3, 12], [8.9, 13.2]]), m[0]), mark(cut([[5.4, 2.9], [9.7, 2.8], [8.6, 7.6], [4.6, 6.6]]), m[2]), mark(cut([[4.6, 6.6], [8.6, 7.6], [6, 10.2], [2.6, 8.9]]), m[1]),
  mark(stroke(4.6, 6.6, 8.6, 7.6, 0.16, 0, 0.8, 0.8), grain), mark(stroke(8.6, 7.6, 9.6, 3, 0.14, 0, 0.8, 0.5), grain), mark(stroke(8.6, 7.6, 8.8, 12.9, 0.12, 0, 0.8, 0.3), m[1]),
] })];
const NUGGETS = [[5.3, 5.6, 1.7, 1.3, -0.4], [9.8, 5, 1.5, 1.2, 0.3], [11.6, 8.4, 1.3, 1.5, 0.2], [7.7, 9, 1.9, 1.4, -0.2], [4.3, 9.6, 1.2, 1, 0.3], [9.8, 11.5, 1.2, 0.8, -0.3]] as const;
/** Ore as it falls out of the rock: metal that has grown in lumps. */
const raw = (m: Tones, speck: string): Part[] => [part(blob(LUMP), m, { thick: 7, shade: 1.4, edge: 0.45, marks: [
  ...NUGGETS.flatMap(([x, y, rx, ry, turn]) => [mark(oval(x + 0.28, y + 0.34, rx, ry, turn), m[0]), mark(oval(x, y, rx, ry, turn), m[2]), mark(stroke(x - rx * 0.6, y - ry * 0.05, x + rx * 0.2, y - ry * 0.55, 0.22, -0.15), m[3])]),
  mark(oval(12.2, 6, 0.42, 0.36), speck), mark(oval(6, 11.6, 0.45, 0.34), speck), mark(oval(7.6, 3.9, 0.4, 0.3), speck),
] })];
/** A bar from above one of its corners: a light top, a front and a dark end. */
const bar = (m: Tones, glint: string): Part[] => [part(cut([[8.2, 5.5], [13.7, 6.6], [13.9, 9.7], [8.9, 13.5], [2.9, 12.1], [2.4, 9]]), m, { thick: 3.6, shade: 0, edge: 0, marks: [
  mark(cut([[8.6, 10.3], [13.9, 6.5], [14.2, 9.8], [8.8, 13.8]]), m[0]), mark(cut([[2.2, 9], [8.2, 5.4], [13.9, 6.6], [8.6, 10.3]]), m[2]), mark(cut([[4.4, 8.75], [8.5, 6.4], [11.6, 7.05], [8.2, 9.4]]), m[1]),
  mark(stroke(2.4, 9.05, 8.6, 10.35, 0.2, 0, 0.8, 0.8), m[3]), mark(stroke(8.6, 10.35, 13.8, 6.65, 0.2, 0, 0.8, 0.8), m[3]), mark(stroke(4.6, 11.4, 6.6, 11.9, 0.24), glint),
] })];

const STEAK = blob([[5.6, 2.6], [9.3, 2.5], [12, 3.8], [14, 6.4], [14.3, 9.2], [12.9, 11.6], [10.6, 13.1], [7.8, 12.8], [4.8, 11.4], [2.2, 9.2], [1.6, 6.6], [2.9, 4]]);
const steak = (m: Tones, fat: Tones, bone: string): Part[] => [part(STEAK, fat, { thick: 2.6, shade: 0.9, edge: 0.4, marks: [
  mark(within(STEAK, 1), m[1]), mark(both(within(STEAK, 1), sickle(within(STEAK, 1), -0.8, -0.8)), m[0]), mark(stroke(4, 6.4, 7.4, 4.3, 0.5, -0.5), m[2]), mark(stroke(9.4, 11.1, 12, 9, 0.36, 0.4), m[2]),
  mark(oval(8.7, 8, 1.75, 1.35, 0.2), fat[1]), mark(oval(8.6, 7.9, 0.85, 0.65, 0.2), bone),
] })];
const BONE: Tones = ["#a99e86", "#e4dac2", "#f3ecda", "#fffaf0"];
const CHOP = blob([[7.4, 3.6], [10.4, 3.4], [12.8, 5], [13.4, 7.4], [11.8, 9.4], [9.6, 11.2], [6.6, 11.6], [3.7, 10.6], [2.5, 8.4], [3.4, 6.2], [5.2, 4.8]]);
const chop = (m: Tones, fat: string): Part[] => [
  part(blob([[8.6, 10], [10.6, 9.8], [12, 11.4], [12.3, 13.1], [10.8, 13.6], [9.7, 12.4]]), BONE, { thick: 1.6, shade: 0.5, edge: 0.36 }),
  part(CHOP, m, { thick: 2.8, shade: 1.2, edge: 0.42, marks: [mark(sickle(CHOP, 1.2, 0.9), fat), mark(stroke(5, 8.8, 8.2, 6, 0.4, -0.5), m[2]), mark(stroke(8.2, 9.8, 10.8, 7.9, 0.34, 0.4), m[2])] }),
];
/** A leg whose bone looks out at the lower left. */
const leg = (m: Tones, glint: string): Part[] => [
  part(all([cord([[5.8, 10.6], [3.1, 13]], 0.85), oval(2.2, 12.3, 1.15, 1), oval(3.4, 13.7, 1.1, 0.95)]), BONE, { thick: 1.8, shade: 0.6, edge: 0.36 }),
  part(blob([[8.4, 2.5], [11.3, 2.8], [12.9, 5], [12.5, 7.9], [10.4, 9.8], [7.5, 11.1], [4.9, 10.8], [3.7, 8.9], [4.4, 6.2], [6, 3.9]]), m, { thick: 3.6, shade: 1.3, edge: 0.45, marks: [mark(stroke(5.6, 7.6, 8.4, 4, 0.5, -0.5), m[2]), mark(stroke(6.2, 6, 7.4, 4.5, 0.24, -0.1), glint)] }),
];
/** A shoulder with its bone at the lower right. */
const shank = (m: Tones, fat: string, glint: string): Part[] => [
  part(all([cord([[9.4, 9.9], [12.8, 12.6]], 0.9), oval(13.8, 11.8, 1.1, 1), oval(12.8, 13.3, 1.1, 0.95)]), BONE, { thick: 1.8, shade: 0.6, edge: 0.36 }),
  part(blob([[3.2, 2.6], [6.6, 2.6], [9.6, 3.9], [11.8, 6.3], [12.2, 8.8], [10.4, 10.7], [7.4, 10.5], [4.4, 9.4], [2.5, 7.1], [1.7, 4.4]]), m, { thick: 3.4, shade: 1.2, edge: 0.45, marks: [mark(stroke(3.2, 5.6, 6, 3.7, 0.42, -0.4), fat), mark(stroke(4.6, 7.4, 7.4, 5, 0.34, -0.4), m[2]), mark(stroke(7, 4, 9, 5, 0.22, -0.1), glint)] }),
];

const PAIL: Tones = ["#7f838b", "#adb1b8", "#d5d8dc", "#f6f7f8"];
/** A pail with its handle down at the sides, and what is in it seen over the rim. */
const pail = (inside: Tones, glow = ""): Part[] => [
  part(blob([[2.6, 5.1, 1], [13.4, 5.1, 1], [12.1, 9.6], [11.1, 13], [8, 13.8], [4.9, 13], [3.9, 9.6]]), PAIL, { thick: 4.6, shade: 1.6, edge: 0.45, marks: [mark(stroke(3.7, 10, 12.3, 10, 0.34, -0.5, 1, 1), PAIL[0]), mark(stroke(5.2, 11.6, 4.6, 7.4, 0.42, -0.1), PAIL[3])] }),
  part(oval(8, 4.6, 5.9, 1.85), PAIL, { thick: 5.6, shade: 0.5, edge: 0.4 }),
  part(oval(8, 4.7, 4.75, 1.1), inside.map((c) => c + glow) as unknown as Tones, { thick: 5.9, shade: 0, edge: 0, marks: [mark(sickle(oval(8, 4.7, 4.75, 1.1), 0.1, 0.75), inside[0] + glow), mark(stroke(5.4, 4.9, 8.2, 5.2, 0.26, 0.15), inside[3] + glow)] }),
  part(cord([[2.1, 4.6], [1.5, 7], [2.2, 9.4], [3.6, 10.6]], 0.42), ["#565a63", "#7b7f88", "#9a9ea7", "#c2c6cd"], { thick: 1.2, shade: 0.3, edge: 0.24 }),
  part(cord([[13.9, 4.6], [14.5, 7], [13.8, 9.4], [12.4, 10.6]], 0.42), ["#565a63", "#7b7f88", "#9a9ea7", "#c2c6cd"], { thick: 1.2, shade: 0.3, edge: 0.24 }),
];
const BOWL: Tones = ["#5f4423", "#7f5f34", "#9f7b48", "#c9a56c"];
const bowl = (lid: Part[]): Part[] => [
  part(blob([[1.7, 7.4, 1], [14.3, 7.4, 1], [13.6, 10.2], [11.6, 12.6], [8, 13.7], [4.4, 12.6], [2.4, 10.2]]), BOWL, { thick: 5, shade: 1.4, edge: 0.42, marks: [mark(stroke(3.4, 9.4, 5.4, 11.9, 0.34, 0.4), BOWL[2])] }),
  ...lid,
];
const APPLE = blob([[4.8, 4.6], [7.4, 5.3], [9.6, 4.6], [12, 5.6], [12.8, 8.2], [11.9, 11.4], [9.8, 13.6], [7.6, 13.2], [5.4, 13.6], [3.2, 11.6], [2.2, 8.4], [2.9, 5.6]]);
const apple = (m: Tones, glint: string): Part[] => [
  part(cord([[7.6, 5.4], [7.9, 3.6], [8.6, 2.3]], 0.42), HAFT, { thick: 1, shade: 0.3, edge: 0.24 }),
  part(blob([[8.4, 3.4, 1], [9.6, 1.8], [12.1, 1.7, 1], [11, 3.4]]), ["#3f7a2c", "#5c9c3c", "#86c255", "#b4df7e"], { thick: 0.9, shade: 0.5, edge: 0.3 }),
  part(APPLE, m, { thick: 8.8, shade: 1.5, edge: 0.45, marks: [mark(stroke(6, 5.4, 9.2, 5.4, 0.34, 0.5), m[0]), mark(oval(4.9, 8, 0.85, 1.5, 0.2), m[2]), mark(oval(4.8, 7.3, 0.42, 0.72, 0.2), glint)] }),
];

/** An arrow lies like a tool: its head up at the right. */
const A = frame(2.6, 13.4);
const arrow = (m: Tones, feather: Tones): Part[] => [
  part(cut([A(0.4, -0.55), A(13, -0.55), A(13, 0.55), A(0.4, 0.55)]), HAFT, { thick: 1.1, shade: 0.45, edge: 0.3 }),
  part(blob([A(-0.6, 0.3, 1), A(-1.2, 2.2, 1), A(2.2, 2.2), A(4.2, 0.3, 1)]), feather, { thick: 0.8, shade: 0.5, edge: 0.36, marks: [mark(stroke(...pair(A(1.4, 0.4), A(0.4, 2.2)), 0.16), feather[0])] }),
  part(blob([A(-0.6, -0.3, 1), A(-1.2, -2.2, 1), A(2.2, -2.2), A(4.2, -0.3, 1)]), feather, { thick: 0.8, shade: 0.5, edge: 0.36, marks: [mark(stroke(...pair(A(1.4, -0.4), A(0.4, -2.2)), 0.16), feather[0])] }),
  part(cut([A(11, 2.9), A(15.6, 0), A(11, -2.9), A(12, 0)]), m, { thick: 1.8, shade: 0, edge: 0.42, marks: [mark(cut([A(10, 0), A(16, 0), A(11, -4)]), m[0])] }),
];

/** A shard of crystal: a light and a dark side from its tip down. */
const shard = (tip: P, wide: number, foot: P, m: Tones, thick: number): Part => {
  const [tx, ty] = tip, [fx, fy] = foot, h = fy - ty, neck = ty + Math.min(h * 0.34, wide * 1.9), k = (neck - ty) / h, cx = tx + (fx - tx) * k;
  const whole = cut([[tx, ty], [cx + wide, neck], [fx + wide * 0.86, fy], [fx - wide * 0.86, fy], [cx - wide, neck]]);
  return part(whole, m, { thick, shade: 0, edge: 0.4, marks: [mark(cut([[tx, ty], [cx + wide + 1, neck], [fx + wide + 1, fy], [fx + wide * 0.2, fy], [cx + wide * 0.2, neck]]), m[0]), mark(cut([[tx, ty], [cx + wide * 0.2, neck], [cx - wide * 0.35, neck]]), m[2])] });
};
const FLAME: Tones = ["#d9480f*9", "#ff8a1e*9", "#ffc845*9", "#ffe08a*9"];
const LEAF: Tones = ["#33691f~", "#4d8a30~", "#74b046~", "#a3d468~"], STEM: Tones = ["#3c6a28~", "#54873a~", "#78aa4c~", "#9cc968~"];
const leaf = (x0: number, y0: number, x1: number, y1: number, wide: number, bow: number, m: Tones, thick = 0.7): Part => {
  const s = stroke(x0, y0, x1, y1, wide, bow, 0.45, 0.02);
  return part(s, m, { thick, shade: 0.5, edge: 0.26 });
};
const stalk = (knots: Parameters<typeof cord>[0], wide: number, m: Tones = STEM, thick = 0.9): Part => part(cord(knots, wide), m, { thick, shade: 0.4, edge: 0.24 });
/** Petals around a heart. */
const petals = (x: number, y: number, n: number, far: number, rx: number, ry: number, m: Tones, from = 0): Part[] => Array.from({ length: n }, (_, i) => { const a = from + (i / n) * Math.PI * 2; return part(oval(x + Math.cos(a) * far, y + Math.sin(a) * far, rx, ry, a), m, { thick: 1 + (i % 2) * 0.24, shade: 0.55, edge: 0.3 }); });

// ---- What grows, and what is hung on a wall ------------------------------------------------------------------------
const BLADE: Tones = ["#3a6a28~", "#55903a~", "#7cba52~", "#a8dc74~"], DEEP: Tones = ["#264f22~", "#3a6e2e~", "#569142~", "#7db55c~"];
/** Blades that bow away from the middle of the foot. */
const tuft = (list: readonly (readonly [x0: number, x1: number, y1: number, bow: number, back?: 1])[]): Part[] => list.map(([x0, x1, y1, bow, back]) => part(stroke(x0, 16.4, x1, y1, 0.92, bow, 0.7, 0.03), back ? DEEP : BLADE, { thick: back ? 0.6 : 0.9, shade: 0.5, edge: 0.28 }));
const flower = (head: number): Part[] => [stalk([[7.4, 16.3], [7.7, 12.6], [7.5, head]], 0.46), leaf(7.4, 15.9, 3.2, 11.6, 0.95, 0.9, STEM), leaf(7.7, 15.9, 11.9, 11, 0.95, -0.9, STEM)];
const DARK_HEART: Tones = ["#171012", "#2a1a1c", "#4a3034", "#6e4d50"];
const bark = (t: Tones, knots: Parameters<typeof cord>[0], wide: number, thick = 1.4): Part => part(cord(knots, wide), t, { thick, shade: wide * 0.8, edge: 0.3 });
/** Leaves in one round heap. */
const heap = (x: number, y: number, r: number, m: Tones, thick: number): Part => {
  const s = all([oval(x, y, r, r * 0.86), ...[0, 1, 2, 3, 4, 5].map((i) => { const a = (i / 6) * Math.PI * 2 + x; return oval(x + Math.cos(a) * r * 0.72, y + Math.sin(a) * r * 0.62, r * 0.46, r * 0.4); })]);
  return part(s, m, { thick, shade: r * 0.6, edge: 0.32, marks: [mark(stroke(x - r * 0.55, y + r * 0.1, x + r * 0.15, y - r * 0.5, r * 0.17, -r * 0.18), m[2]), mark(stroke(x + r * 0.05, y + r * 0.42, x + r * 0.62, y - r * 0.02, r * 0.13, -r * 0.12), m[2])] });
};
/** Three canes from `top` to `foot`, with joints at heights of their own. In the land they run on into the next cell. */
export const canes = (top: number, foot: number): Part[] => { const m: Tones = ["#5f8a3e", "#84b259", "#a9d47d", "#d2f0a8"], ring: Tones = ["#3e6129", "#567f38", "#76a04e", "#9cc470"]; return [
  leaf(3.4, 5.4, 0.7, 1.8, 0.7, -0.4, LEAF), leaf(3.6, 12.6, 6.2, 9.2, 0.7, 0.4, LEAF), leaf(9.6, 6.6, 6.4, 4.4, 0.7, -0.4, LEAF), leaf(10.2, 11.8, 13, 8.4, 0.7, 0.4, LEAF),
  ...[[3, 1, 2.5, 9.5], [9.5, 1.35, 4.5, 10.5], [14, 1, 5.5, 11.5]].flatMap(([x, w, a, b]) => [part(box(x - w, top, x + w, foot), m, { thick: w * 2, shade: 0.6, edge: 0.34 }), ...[a, b].map((y) => part(box(x - w - 0.22, y - 0.42, x + w + 0.22, y + 0.42), ring, { thick: w * 2 + 0.6, shade: 0.3, edge: 0.2 }))]),
]; };
/** Strands with leaves to both sides. `runs` strands leave the cell at the foot and come back at the top. */
export const strands = (runs: boolean): Part[] => [[3, 0.4], [8, -0.5], [13, 0.5]].flatMap(([x, lean], n) => {
  const from = runs ? -1 : 0.7, to = runs ? 17 : 15.2 - (n === 1 ? 1.4 : 0), sway = (y: number): number => x + Math.sin((y / 16) * Math.PI * 2 + n * 2) * 0.8 * Math.sign(lean);
  return [stalk([from, 3, 7, 11, to].map((y) => [sway(y), y] as const), 0.3, DEEP, 0.6), ...Array.from({ length: 6 }, (_, k) => { const y = 1.7 + k * 2.55 + (n % 2) * 0.7, s = (k + n) % 2 ? 1 : -1, a = sway(y); return part(blob([[a, y - 0.5, 1], [a + s * 1.5, y - 1], [a + s * 2.5, y + 0.9, 1], [a + s * 1.3, y + 1.4], [a + s * 0.2, y + 0.8]]), k % 3 ? BLADE : LEAF, { thick: 0.9, shade: 0.5, edge: 0.28 }); })];
});
const RAIL: Tones = ["#654b29", "#94723f", "#b8945a", "#dcbc82"];
export const rungs = (top: number, foot: number): Part[] => [
  ...[2.9, 13.1].map((x) => part(box(x - 0.95, top, x + 0.95, foot), RAIL, { thick: 1.6, shade: 0.6, edge: 0.34 })),
  ...[2, 6, 10, 14].map((y) => part(cut([[1.1, y - 0.9], [14.9, y - 0.8], [14.9, y + 0.85], [1.1, y + 0.75]]), RAIL, { thick: 2.3, shade: 0.55, edge: 0.34, marks: [mark(oval(2.9, y, 0.34, 0.34), "#4d3a20"), mark(oval(13.1, y, 0.34, 0.34), "#4d3a20"), mark(stroke(5, y + 0.1, 9.4, y + 0.05, 0.13), RAIL[0])] })),
];
const IRON: Tones = ["#606266", "#94979d", "#b8bbc1", "#e2e4e8"];
/** Four bars, where the small drawing has them. On a block the rails lie at its ends, so that a tall grate has one at every joint. */
const BARS = [2, 6, 10, 14] as const;
export const grate = (from: number, to: number, side: number): Part[] => [
  ...BARS.map((x) => part(box(x - 0.72, from, x + 0.72, to), IRON, { thick: 1.4, shade: 0.5, edge: 0.32 })),
  ...(side > 0 ? [0.2, 15.9] : [3, 13.4]).map((y) => part(box(-side, y - 0.95, 16 + side, y + 0.75), IRON, { thick: 2, shade: 0.5, edge: 0.34, marks: BARS.map((x) => mark(oval(x, y - 0.1, 0.36, 0.36), IRON[0])) })),
];
const FRUIT: Tones = ["#98183a", "#d6354f", "#f0647a", "#ffb0bc"];
/** `stage` 0 to 3: a shoot, a bush, one in flower, one with fruit. */
function carrotBed(stage: number): Part[] {
  const leaves: Part[] = [];
  const height = [3.5, 4.6, 5.9, 6.5][stage], y = stage === 3 ? 14.3 : 16.15;
  const fresh: Tones = ["#447128", "#6caf30", "#99d350", "#cbec66"];
  for (const x of [4.5, 11.5]) {
    for (const side of [-1, 1]) {
      const span = side * (2.65 + stage * 0.31), top = y - height * (side > 0 ? 1.03 : 0.78);
      leaves.push(part(cut([[x, y], [x + span * 0.28, top + 0.2], [x + span, top],
        [x + span * 0.7, top + 0.95], [x + span * 0.8, top + 1], [x + span * 0.46, top + 1.4]]),
        side > 0 ? BLADE : fresh, { thick: 0.74, shade: 0.4, edge: 0.2 }));
    }
    leaves.push(part(blob([[x, y], [x - 1.1, y - height * 0.69], [x - 0.32, y - height], [x + 0.87, y - height * 0.77]]),
      fresh, { thick: 0.71, shade: 0.4, edge: 0.17 }));
    if (stage === 3) leaves.push(part(oval(x, 16.13, 2.15, 1.92), ["#ae3c1d", "#e4641e", "#ff9620", "#ffcd55"],
      { thick: 1, shade: 0.47, edge: 0.2, marks: [mark(oval(x - 0.75, 15.07, 0.63, 0.25), "#ffe37d")] }));
  }
  return leaves;
}

const bush = (stage: number): Part[] => {
  const wood: Tones = ["#46331f", "#6b4e33", "#8d6b48", "#b08c62"], twig = bark(wood, [[7.8, 16.2], [7.7, 14.4]], 0.7);
  if (!stage) return [twig, heap(5.6, 13, 1.9, DEEP, 1.4), heap(9.9, 13.2, 1.9, DEEP, 1.6), heap(7.6, 11.4, 2.1, BLADE, 2)];
  const green: Part[] = [twig, heap(3.5, 9.6, 2.5, DEEP, 1.4), heap(12.4, 9.8, 2.6, DEEP, 1.4), heap(6.8, 6.4, 2.6, DEEP, 1.8), heap(10.4, 7.4, 2.3, BLADE, 2.2), heap(4.6, 12.8, 2.5, BLADE, 2.2), heap(11.4, 13, 2.6, BLADE, 2.4), heap(7.7, 10.6, 2.9, BLADE, 3)];
  const spots = [[6.6, 5], [11, 6.6], [3, 8.9], [13.2, 9.4], [6.2, 9.8], [9.4, 10.6], [4.4, 12.6], [11.6, 12.8], [8, 13.2]] as const;
  return stage === 1 ? green : [...green, ...spots.filter((_, i) => stage > 2 || i % 2 === 0).map(([x, y]) => (stage > 2 ? part(oval(x, y, 1.02, 1.02), FRUIT, { thick: 3.8, shade: 0.5, edge: 0.28 }) : part(oval(x, y, 0.75, 0.7), ["#d7c7a0", "#f3ead0", "#fffaf0", "#ffffff"], { thick: 3.6, shade: 0.3, edge: 0.2 })))];
};
const TRUNK = { oak: ["#4a3420", "#6f5232", "#927047", "#b8945f"], birch: ["#a9a69b", "#dcd9d0", "#f1efe8", "#ffffff"], spruce: ["#38281b", "#573f2a", "#765739", "#9a7850"] } as const satisfies Record<string, Tones>;

/** A door of 16 by 32 texels, hung on the left, with its frame, what is set into it and its handle. `bold` widens its edges where it is shown small. */
export function doorOf(wood: "oak" | "birch" | "spruce", bold = 1): Part[] {
  const m = DOOR[wood], e = { shade: 0.6 * bold, edge: 0.34 * bold }, slab = box(0.36, 0.36, 15.64, 31.64), handle = part(blob([[12.5, 14, 1], [14.5, 14, 1], [14.3, 17.4], [13.5, 18.1], [12.7, 17.4]]), IRON, { thick: 3.4, ...e, edge: 0.3 * bold });
  const sunk = (x0: number, y0: number, x1: number, y1: number): Part => part(box(x0, y0, x1, y1), m, { thick: 2.5, ...e, marks: [mark(stroke(x0 + 1.1, y1 - 2, x0 + 1.1, y0 + (y1 - y0) * 0.5, 0.16 * bold), m[0])] });
  if (wood === "spruce") return [
    part(slab, m, { thick: 2, ...e, marks: [...[4, 8, 12].map((x) => mark(box(x - 0.2 * bold, 0, x + 0.2 * bold, 32), INK)), ...[4, 8, 12].map((x) => mark(box(x + 0.2 * bold, 0, x + 0.5 * bold, 32), m[2])), ...[[2, 9, 14], [6, 20, 26], [10, 8, 12], [14, 22, 27], [5.4, 9, 12], [9.6, 21, 24]].map(([x, a, b]) => mark(stroke(x, a, x + 0.2, b, 0.17 * bold), m[0]))] }),
    ...[4, 29].map((y) => part(blob([[-0.2, y - 1.2, 1], [10.6, y - 1.1, 1], [12.9, y], [10.6, y + 1.1, 1], [-0.2, y + 1.2, 1]]), IRON, { thick: 2.8, ...e, edge: 0.3 * bold, marks: [2.2, 9.8].map((x) => mark(oval(x, y, 0.45, 0.45), IRON[0])) })), handle];
  const panes = wood === "oak" ? [[3, 3, 7, 7.2], [9, 3, 13, 7.2], [3, 8.8, 7, 13], [9, 8.8, 13, 13]] : [[3, 3, 13, 6.4]];
  return [part(panes.reduce((s, [a, b, c, d]) => less(s, box(a, b, c, d)), slab), m, { thick: 2, ...e, shade: 0.45 * bold }),
    ...(wood === "oak" ? [sunk(2.6, 18.6, 7.2, 29.4), sunk(8.8, 18.6, 13.4, 29.4)] : [sunk(2.6, 8.8, 11.4, 14), sunk(2.6, 18.6, 13.4, 23.2), sunk(2.6, 24.8, 13.4, 29.4)]), handle];
}
const moved = (s: Shape, k: number, dx: number, dy: number): Shape => ({ box: [s.box[0] * k + dx, s.box[1] * k + dy, s.box[2] * k + dx, s.box[3] * k + dy], deep: (x, y) => s.deep((x - dx) / k, (y - dy) / k) * k });
/** Parts in another place and size. */
export const movedParts = (parts: readonly Part[], k: number, dx: number, dy: number): Part[] => parts.map((p) => ({ ...p, shape: moved(p.shape, k, dx, dy), shade: p.shade * k, edge: p.edge * k, marks: p.marks.map((m) => ({ ...m, shape: moved(m.shape, k, dx, dy) })) }));
const DOOR: Record<"oak" | "birch" | "spruce", Tones> = { oak: ["#77572f", "#a87f49", "#c39a60", "#ddb981"], birch: ["#ab9763", "#d6c390", "#e6d7aa", "#f8edcb"], spruce: ["#4d3820", "#73542f", "#8c6a40", "#ab8757"] };

/** Everything that has parts of its own. The names are those of the items, and of the drawings of plants. */
function carrot(roast: boolean): Part[] {
  const root: Tones = roast ? ["#823326", "#c8581b", "#e98e2a", "#ffc768"] : ["#b74923", "#ea6c1d", "#ff9f25", "#ffdc69"];
  const foliage: Tones = ["#2a692e", "#4d9634", "#86bd38", "#d1ec68"];
  return [
    part(roast ? cord([[10, 6], [12.6, 3.4]], 1.15) : all([
      blob([[9.1, 6.8], [7.5, 3.5], [8.9, 0.3], [10.8, 3.6], [10.5, 5.3]]),
      blob([[9.6, 6.3], [11.1, 2.2], [14.6, 0.4], [13.8, 3.5], [11.1, 5.9]]),
      blob([[9.6, 6.4], [12.7, 4.4], [15.8, 5.1], [13.7, 7.1], [10.2, 7.6]]),
    ]), roast ? root : foliage, { thick: 1.3, shade: 0.64, edge: 0.3 }),
    part(blob([[1.3, 14.9], [3.4, 10.1], [6.6, 5.2], [9, 4], [11.6, 5.5], [12.1, 8.3], [9.7, 10.6], [4.7, 13.3]]),
      root, { thick: 2.35, shade: 0.72, edge: 0.38, marks: [
        mark(cord([[5.2, 9], [7.4, 5.9], [8.5, 5.6]], 0.51), root[3]),
        ...[[5.2, 7.5], [8.6, 9.9], [3.6, 10.6]].map(([x, y]) => mark(cord([[x, y], [x + 1.6, y + 1.3]], roast ? 0.61 : 0.36), root[0])),
      ] }),
  ];
}

/** The same speckled trout on the line and after a turn in the furnace. */
function trout(body: Tones, fin: Tones, streak: string, belly: string): Part[] {
  return [
    part(all([
      blob([[2.7, 11.3], [1.2, 9.8], [1, 12.2], [1.1, 14.8], [4.7, 13], [7, 12.8], [4.7, 10.1]]),
      cut([[5.9, 7.7], [5.7, 4.5], [9.4, 3.8], [10, 7]]),
      cut([[7.2, 8.7], [10, 9.8], [9.5, 6.3]]),
    ]), fin, { thick: 1.35, shade: 0.56, edge: 0.32 }),
    part(blob([[2.8, 11.3], [5.5, 6.5], [8.2, 3], [11.2, 1.8], [13.8, 2.1], [14.4, 4.1], [13.4, 6.3], [9.8, 8.2], [4, 12.5]]), body, {
      thick: 2.6, shade: 0.68, edge: 0.38, marks: [
        mark(cord([[3.8, 11.9], [8.3, 8.1], [12.1, 6.2], [14.4, 4.2]], 0.74), belly),
        mark(cord([[4.2, 10.5], [7.6, 6.8], [10.5, 5]], 0.4), streak),
        mark(oval(12.5, 3.6, 0.8, 0.8), "#fffde3"), mark(oval(12.6, 3.6, 0.47, 0.47), INK),
        ...[[7, 5.8], [8.5, 4.5], [9.7, 4], [8.6, 5.5]].map(([x, y]) => mark(oval(x, y, 0.23, 0.23), body[0])),
      ],
    }),
  ];
}

const THINGS: Record<string, () => Part[]> = {
  carrot: () => carrot(false), roast_carrot: () => carrot(true),
  raw_trout: () => trout(["#2c5561", "#539695", "#79c5b9", "#c5f6de"], ["#1a3d4c", "#406576", "#73a0aa", "#bbd9d4"], "#e27776", "#e6f3db"),
  cooked_trout: () => trout(["#873523", "#be6329", "#e49847", "#ffc671"], ["#6e2a16", "#914322", "#b95e2a", "#ed9d44"], "#84402a", "#f9bf68"),
  fishing_rod: () => [
    part(stroke(6.1, 9.2, 8.7, 10.7, 0.5), GRIP, { thick: 1.5 }),
    part(cord([[1.7, 14.3], [8, 7.8], [12, 3.3], [14.4, 2]], 0.83), ["#784127", "#b97039", "#eaae56", "#ffe0a1"], {
      thick: 1.65, shade: 0.56, edge: 0.26,
      marks: [mark(stroke(6.7, 6.6, 8.8, 8.7, 0.51), "#ae382e"), mark(stroke(10, 3.2, 12.1, 5.3, 0.54), "#ae382e")],
    }),
    part(stroke(1.7, 14.3, 4.2, 11.7, 0.98), GRIP, { thick: 2.1, shade: 0.55, edge: 0.26 }),
    part(oval(8.55, 10.5, 1.77, 1.77), ["#764223", "#bf7333", "#e8ab58", "#fce59d"], {
      thick: 2.5, edge: 0.36, marks: [mark(oval(8.65, 10.5, 0.8, 0.8), "#754128"), mark(oval(8.5, 10.35, 0.44, 0.44), "#ffe8ad")],
    }),
  ],
  stick: () => [part(cord([[3.4, 13.5], [6.6, 10], [9.6, 7.1], [13.6, 2.7]], 0.92), HAFT, { thick: 1.7, shade: 0.75, edge: 0.4, marks: [mark(stroke(5.3, 11.8, 8.2, 8.9, 0.15), HAFT[0]), mark(oval(10.4, 6.2, 0.45, 0.32, -0.8), HAFT[0]), mark(stroke(11, 5.1, 12.6, 3.4, 0.13), HAFT[0])] })],
  coal: () => coal(["#17171c", "#2c2c33", "#45454f", "#7d7d8a"], "#666671"), charcoal: () => coal(["#1c140f", "#35291f", "#4f4034", "#86725e"], "#66533f"),
  raw_iron: () => raw(["#93705a", "#bb9880", "#d8bda8", "#f6eadf"], "#7a5a48"), raw_copper: () => raw(["#a0563a", "#c87450", "#e39a78", "#f9c9ac"], "#5fa88a"), raw_gold: () => raw(["#b88420", "#e3b53a", "#f8d968", "#fff6c0"], "#97681a"),
  iron_ingot: () => bar(of(STUFF.iron), "#ffffff"), copper_ingot: () => bar(of(STUFF.copper), "#ffe2cd"), gold_ingot: () => bar(of(STUFF.gold), "#fffbe0"), brick: () => bar(of(STUFF.brick), "#e2a28c"),
  diamond: () => [part(cut([[4.7, 3.6], [11.3, 3.6], [14.1, 6.9], [8, 13.8], [1.9, 6.9]]), of(STUFF.diamond), { thick: 4, shade: 0, edge: 0.42, marks: [
    mark(cut([[8, 14], [10.6, 6.9], [15, 6.9]]), STUFF.diamond[1]), mark(cut([[11.3, 3], [15, 7], [10.6, 6.9]]), STUFF.diamond[1]), mark(cut([[8, 14], [5.4, 6.9], [1, 6.9]]), STUFF.diamond[3]),
    mark(cut([[4.7, 3.4], [8, 3.4], [5.4, 6.9], [1.5, 6.9]]), STUFF.diamond[3]), mark(cut([[5.4, 6.9], [8, 3.4], [10.6, 6.9]]), STUFF.diamond[4]), mark(stroke(1.6, 6.9, 14.4, 6.9, 0.17, 0, 1, 1), STUFF.diamond[1]),
  ] })],
  umbrite: () => { const m: Tones = ["#5b28a0*4", "#8a4bd6*5", "#b98af0*6", "#e6d2ff*7"]; return [shard([3.1, 5.4], 1.35, [4.4, 13.9], m, 1.8), shard([13.7, 6.4], 1.2, [12.4, 13.9], m, 1.8), shard([9.9, 1.6], 1.85, [8.9, 13.9], m, 2.8), shard([6.5, 8.6], 1.15, [6.7, 14], m, 3.6)]; },
  flint: () => [part(cut([[8.4, 3.5], [10.9, 3.7], [12.3, 6.1], [11.9, 8.8], [10, 11.2], [6.8, 12.7], [3.8, 13.1], [3.1, 11.2], [4.2, 8], [6.2, 5.2]]), ["#26282d", "#42464d", "#666b75", "#a3a8b2"], { thick: 3, shade: 1, edge: 0.42, marks: [mark(cut([[8.4, 3], [8.8, 7], [6.2, 10.2], [2.8, 11.4], [4, 7.6], [6, 4.8]]), "#666b75"), mark(cut([[8.8, 7], [12.6, 6], [12, 9], [6.6, 13], [6.2, 10.2]]), "#33363c")] })],
  clay_ball: () => [part(oval(7.9, 9.1, 5.2, 4.4), ["#868d9b", "#a2a9b7", "#bcc3d0", "#e2e7ee"], { thick: 8, shade: 1.5, edge: 0.45, marks: [mark(oval(5.9, 7.3, 1.5, 0.9, -0.5), "#bcc3d0"), mark(stroke(8.6, 11.6, 11, 9.8, 0.26, 0.3), "#868d9b")] })],
  leather: () => [part(blob([[2.5, 2.9], [4.4, 4], [6.2, 5.2], [8, 4.7], [9.8, 5.2], [11.8, 3.7], [13.7, 3], [14.1, 4.7], [12.3, 6.7], [12, 8.4], [13.4, 10.3], [14.5, 12.2], [12.6, 13], [10.5, 11.6], [8, 11], [5.5, 11.8], [3.2, 13], [1.6, 12.1], [2.8, 10.2], [4, 8.4], [3.6, 6.7], [1.9, 4.6]]), of(STUFF.leather), { thick: 1.2, shade: 1, edge: 0.42, marks: [mark(oval(8, 8.1, 2.5, 1.7), STUFF.leather[3]), mark(stroke(4, 5, 5.8, 6.6, 0.24), STUFF.leather[1]), mark(stroke(12, 4.9, 10.4, 6.6, 0.24), STUFF.leather[1])] })],
  string: () => [part(cord([[10.9, 3.4], [8.6, 3.5], [7.3, 5.2], [8.2, 7.4], [11, 8.4], [13.4, 8.2], [14.2, 6.6], [13, 5.2], [11, 5.4]], 0.62), ["#a19d95", "#dcd9d1", "#f2f0ea", "#ffffff"], { thick: 1.1, shade: 0.5, edge: 0.3 }),
    part(cord([[13.2, 8.4], [13, 10.4], [10.6, 12.2], [7.4, 13.2], [4.2, 12.6], [3.2, 11], [5, 9.9], [7.2, 10.8], [9.2, 12.4]], 0.62), ["#a19d95", "#dcd9d1", "#f2f0ea", "#ffffff"], { thick: 1.4, shade: 0.5, edge: 0.3 })],
  feather: () => [part(cord([[2.6, 14], [5.4, 11], [8.6, 7.4]], 0.4), BONE, { thick: 0.8, shade: 0.25, edge: 0.2 }),
    part(blob([[13.8, 2.3, 1], [14.1, 4.9], [12.4, 7.8], [10.9, 8.7], [9.9, 10], [7.5, 11], [4.9, 11.6, 1], [5.2, 8.9], [6.6, 6.2], [9.6, 3.4]]), ["#b4b6bc", "#dcdee3", "#f3f4f6", "#ffffff"], { thick: 0.7, shade: 0.9, edge: 0.4, marks: [mark(stroke(5, 11.5, 13.4, 2.7, 0.2, 0.25, 1, 0.3), "#8e9098"), mark(stroke(10.9, 8.7, 9.1, 7.6, 0.18), "#8e9098"), mark(stroke(6.6, 6.4, 8.3, 7.7, 0.18), "#b4b6bc")] })],
  bone: () => [part(all([cord([[4.6, 11.4], [11.3, 4.7]], 1.15), oval(11.7, 3.5, 1.2, 1.2), oval(13.1, 5, 1.2, 1.2), oval(2.9, 11, 1.2, 1.2), oval(4.9, 13, 1.2, 1.2)]), ["#b9b295", "#e3dcc4", "#f3efdf", "#fffdf4"], { thick: 1.9, shade: 0.8, edge: 0.42 })],
  gunpowder: () => { const m: Tones = ["#434246", "#66656a", "#8b8a90", "#b6b5bb"]; return [part(blob([[1.4, 13.8, 1], [3.6, 11.2], [6, 8.7], [8, 7.3], [9.7, 9], [11.2, 10], [12.4, 9.2], [13.6, 10.8], [15, 13.8, 1]]), m, { thick: 4, shade: 1.2, edge: 0.42, marks: [[4.6, 12.2], [6.4, 10.6], [7.4, 12.6], [9.2, 11], [10.4, 12.7], [12.2, 11.4], [8, 9.2], [13.2, 12.9]].map(([x, y], i) => mark(oval(x, y, 0.42, 0.36), i % 3 ? m[2] : "#2e2d31")) })]; },
  sugar: () => { const m: Tones = ["#c0cad6", "#e9eef3", "#ffffff", "#ffffff"]; return [part(blob([[1.9, 13.8, 1], [4.4, 11], [6.6, 8.2], [8, 7], [9.6, 8.6], [11.8, 11], [14.1, 13.8, 1]]), m, { thick: 4, shade: 1.5, edge: 0.4, marks: [[5.2, 12.4], [7.4, 10], [8.4, 12.5], [10.4, 11.6], [6.8, 11.5]].map(([x, y]) => mark(cut([[x - 0.4, y], [x, y - 0.4], [x + 0.4, y], [x, y + 0.4]]), "#a9b7c8")) })]; },
  paper: () => { const m: Tones = ["#c4bd9f", "#f3efdf", "#fbf9f0", "#ffffff"]; return [part(blob([[4.7, 2.6, 1], [12.4, 2.6, 1], [11.9, 5.6], [12.3, 9], [11.6, 13.1, 1], [2.8, 13.1, 1], [3.6, 9.4], [3.6, 6]]), m, { thick: 0.7, shade: 0.8, edge: 0.4, marks: [[5.3, 10.6, 4.9], [5, 10.2, 6.8], [5, 10.7, 8.7], [4.7, 9.4, 10.6]].map(([x0, x1, y]) => mark(stroke(x0, y, x1, y, 0.28, 0, 0.8, 0.8), "#a79f80")) })]; },
  book: () => { const m: Tones = ["#6d2420", "#9a3a32", "#bd5548", "#e08a78"]; return [part(blob([[4.4, 2.7, 1], [13.6, 3.4, 1], [13.6, 13.6, 1], [4.6, 13.8], [3.5, 12.6]]), ["#c4b994", "#ece4c9", "#f8f3e2", "#fffdf4"], { thick: 2.6, shade: 0.6, edge: 0, marks: [mark(stroke(4, 12.7, 13.4, 12.7, 0.14, 0, 1, 1), "#c4b994")] }),
    part(blob([[4.6, 2.6], [12, 2.6, 1], [12, 11.7, 1], [4.6, 11.7], [3.5, 12.4, 1], [3.5, 3.8]]), m, { thick: 3.4, shade: 0.7, edge: 0.42, marks: [mark(box(3, 2, 4.9, 13), m[0]), mark(stroke(6.4, 5.5, 10, 5.5, 0.36, 0, 1, 1), "#e2b64f"), mark(stroke(6.4, 7.2, 9, 7.2, 0.3, 0, 1, 1), "#e2b64f")] })]; },
  wheat: () => { const m: Tones = ["#a37a28", "#d9b14b", "#efcf74", "#fbe8a8"], ears = [[8, 9.4, 3.2, 2.9], [8, 9.4, 12.6, 2.4], [8, 9.4, 7.7, 1.9]] as const; return [
    ...[[7.2, 11.4, 4.2, 14], [8.8, 11.4, 11.9, 14], [8, 11.4, 8.1, 14.2]].map(([a, b, c, d]) => stalk([[a, b], [c, d]], 0.6, m)),
    ...ears.map(([a, b, c, d]) => stalk([[a, b], [c, d]], 0.42, m, 0.8)),
    ...ears.flatMap(([a, b, c, d], n) => [0.42, 0.6, 0.78, 0.95].flatMap((k) => { const x = a + (c - a) * k, y = b + (d - b) * k, l = Math.hypot(c - a, d - b), nx = -(d - b) / l, ny = (c - a) / l, turn = Math.atan2(d - b, c - a); return [-1, 1].map((s) => part(oval(x + nx * s * 0.72, y + ny * s * 0.72, 1.05, 0.62, turn + s * 0.5), m, { thick: 1.5 + n * 0.2, shade: 0.4, edge: 0.26 })); })),
    part(blob([[5.6, 9.9], [8, 9.5], [10.4, 9.9], [10.3, 11.5], [8, 11.9], [5.7, 11.5]]), ["#7c3a22", "#a9573a", "#c97a55", "#e39f78"], { thick: 2.8, shade: 0.5, edge: 0.34 }),
  ]; },
  seeds: () => [[5, 5, 0.4], [11, 6.2, -0.4], [2.6, 9.8, -0.2], [7.4, 9.4, 0.5], [13.4, 10.4, 0.3], [5.4, 13.6, -0.5]].map(([x, y, turn]) => part(oval(x, y, 1.5, 1.15, turn), ["#5c7d2b", "#7fa03e", "#aecb66", "#dcf09c"], { thick: 1.6, shade: 0.6, edge: 0.34, marks: [] })),
  egg: () => [part(blob([[8.1, 3.6], [10.3, 5], [11.7, 8], [11.4, 10.8], [9.7, 12.7], [7.6, 12.9], [5.4, 11.6], [4.6, 9.2], [5.3, 6.2], [6.6, 4.2]]), ["#c2a67d", "#e2cda8", "#f1e2c5", "#fffaec"], { thick: 7, shade: 1.4, edge: 0.42, marks: [mark(oval(6.8, 7, 0.8, 1.4, 0.3), "#f8eeda"), mark(oval(9.3, 7.1, 0.34, 0.3), "#c2a67d"), mark(oval(7.4, 10.4, 0.36, 0.3), "#c2a67d"), mark(oval(9, 9.8, 0.26, 0.24), "#c2a67d")] })],
  arrow: () => arrow(of(STUFF.iron), ["#9a9ca3", "#dfe1e6", "#f3f4f6", "#ffffff"]), glow_arrow: () => arrow(["#e08a20*7", "#ffd46a*9", "#ffe89a*9", "#fff6cf*9"], ["#a98c56", "#ecd9a8", "#f8ecc8", "#fffaea"]),
  wayspark: () => { const m: Tones = ["#e29a35*7", "#f6c04e*8", "#ffe08a*9", "#fff6d2*9"]; return [part(cut([[7.6, 1.2], [9.4, 5.9], [13.9, 7.4], [9.6, 9.1], [8.4, 13.9], [6.4, 9.6], [1.9, 7.9], [6, 6.1]]), m, { thick: 3, shade: 0, edge: 0.4, marks: [mark(cut([[7.7, 7.7], [13.9, 7.4], [9.6, 9.1], [8.4, 13.9]]), m[0]), mark(cut([[7.7, 7.7], [1.9, 7.9], [6, 6.1], [7.6, 1.2]]), m[2]), mark(oval(7.8, 7.6, 1.5, 1.5), "#fff8dc*9")] })]; },
  storm_veil: () => { const m: Tones = ["#33405e", "#5a739b", "#86a0c6", "#bed0e8"]; return [part(blob([[3, 1.6, 1], [4.4, 3], [7.8, 3.8], [11, 3.2], [13.6, 2, 1], [14.4, 5], [13.8, 8], [12.4, 10.4], [11.4, 13.4], [9.6, 13.6], [7.2, 12], [5.6, 9.2], [3.2, 7.2], [2, 4]]), m, { thick: 1.2, shade: 1.6, edge: 0.42, marks: [mark(stroke(5, 4.2, 7.6, 10.6, 0.5, -0.4), m[2]), mark(stroke(10.4, 4.2, 10.4, 11.6, 0.44, -0.5), m[0]), mark(cut([[9.4, 9], [8.2, 10.8], [9.2, 10.8], [8.6, 12.4], [10.3, 10.2], [9.3, 10.2], [10, 9]]), "#ffe27a*8")] })]; },
  ember_spark: () => { const star = (k: number): Shape => cut(Array.from({ length: 16 }, (_, i): P => { const a = (i / 16) * Math.PI * 2 - Math.PI / 2, r = (i % 2 ? 3 : i % 4 ? 5 : 5.9) * k; return [8 + Math.cos(a) * r, 8 + Math.sin(a) * r]; })); return [part(star(1), ["#a92a08*6", "#c93a0c*7", "#ee6f18*8", "#ff9a3c*9"], { thick: 3, shade: 0, edge: 0, marks: [mark(star(0.76), "#ee6f18*8"), mark(oval(8, 8, 2.3, 2.3), "#ffc23f*9"), mark(oval(7.8, 7.8, 1.2, 1.2), "#fff3c4*9")] })]; },
  bowl: () => bowl([part(oval(8, 7, 6.3, 1.7), BOWL, { thick: 5.6, shade: 0, edge: 0.36, marks: [mark(oval(8, 7.2, 5, 1), "#4a3219")] })]),
  mushroom_stew: () => bowl([
    part(oval(8, 6.9, 6.3, 1.75), BOWL, { thick: 5.6, shade: 0, edge: 0.36 }), part(oval(8, 6.6, 5.2, 1.35), ["#8a5228", "#b9763d", "#d99a5c", "#f0c08a"], { thick: 6.2, shade: 0, edge: 0.3 }),
    part(blob([[4.2, 6.2], [4.6, 4.9], [6.4, 4.4], [8, 5.1], [8.3, 6.4], [6.2, 6.8]]), ["#8f1f1a", "#c9402f", "#e2614c", "#f59a86"], { thick: 6.8, shade: 0.5, edge: 0.3, marks: [mark(oval(6.2, 5.5, 0.4, 0.32), "#fbeee2")] }),
    part(blob([[8.8, 6.6], [9.3, 5.4], [10.8, 5.1], [12, 5.9], [11.8, 6.9], [10.2, 7.2]]), ["#6e4c33", "#96704e", "#b9956f", "#d8bc9a"], { thick: 6.6, shade: 0.5, edge: 0.3 })]),
  bucket: () => pail(["#26282e", "#3a3d45", "#4a4e57", "#5e626c"]), water_bucket: () => pail(["#2f6cb8", "#4f8fd6", "#8fbbe8", "#dcebfa"]), lava_bucket: () => pail(["#d9480f", "#f0801e", "#ffc845", "#fff0a8"], "*9"),

  apple: () => apple(["#97191e", "#cf2c2e", "#ea5a50", "#ff9a8c"], "#ffd5cb"), golden_apple: () => apple(of(STUFF.gold), "#fffbe0"),
  bread: () => { const m: Tones = ["#8d5a24", "#bd8440", "#dba963", "#f3d196"], loaf = blob([[10.4, 3.6], [13, 4.2], [14.3, 6.2], [13.8, 8.4], [11.6, 10], [8.4, 11.6], [5.2, 13], [2.8, 12.8], [1.7, 10.9], [2.6, 8.7], [5, 6.8], [7.8, 4.9]]); return [part(loaf, m, { thick: 6.6, shade: 1.4, edge: 0.42, marks: [[4.2, 8.6, 6.2, 11.2], [7, 6.8, 9.2, 9.4], [9.9, 5.1, 12.2, 7.4]].flatMap(([a, b, c, d]) => [mark(stroke(a, b, c, d, 0.72, 0.35), "#f3dcae"), mark(stroke(a + 0.42, b - 0.1, c + 0.42, d - 0.1, 0.2, 0.3), m[0])]) })]; },
  raw_beef: () => steak(["#9c2f2a", "#cf4a42", "#e2766a", "#f3a196"], ["#d79f8d", "#f3cbbb", "#fbe3d8", "#fff4ee"], "#f3ead6"), cooked_beef: () => steak(["#5e3319", "#8a4f29", "#aa6a3c", "#c98a58"], ["#8f6334", "#c0905a", "#dcb27c", "#f0d2a2"], "#f3ead6"),
  raw_pork: () => chop(["#cc7068", "#ee9a90", "#f8bdb4", "#ffe3dc"], "#fde4dc"), cooked_pork: () => chop(["#8d5a28", "#c08a48", "#dbab68", "#f3d29a"], "#f0cf98"),
  raw_mutton: () => shank(["#a83c38", "#d4605a", "#e78a80", "#f8b6ae"], "#f8d3c8", "#ffe3dc"), cooked_mutton: () => shank(["#5e3319", "#8a4f29", "#aa6a3c", "#cd9160"], "#c0905a", "#e2b98a"),
  raw_chicken: () => leg(["#d3917a", "#f0bca6", "#fad6c6", "#fff0e8"], "#fff6f0"), cooked_chicken: () => leg(["#8d5a28", "#bd8440", "#dba55e", "#f3cd8f"], "#ffe6b8"),
  berries: () => { const m: Tones = ["#8f1734", "#cf2f4c", "#ee6076", "#ffb0bc"]; return [
    stalk([[9.6, 3.2], [8.6, 6], [6, 8.2]], 0.34, ["#3f6b26", "#5c8f38", "#7fb550", "#a5d573"]), stalk([[9.6, 3.2], [10.6, 6], [12.6, 7.4]], 0.34, ["#3f6b26", "#5c8f38", "#7fb550", "#a5d573"]), stalk([[9, 5], [8.8, 8], [9.4, 11]], 0.34, ["#3f6b26", "#5c8f38", "#7fb550", "#a5d573"]),
    leaf(9.4, 3.4, 4.6, 4, 1.05, -0.5, LEAF), leaf(9.6, 3.2, 13.6, 3.4, 1, -0.6, LEAF),
    ...[[4.7, 7.3, 1.75], [13.2, 7.4, 1.65], [8.8, 8.6, 1.8], [5.2, 11.8, 1.8], [11.4, 12.2, 1.8]].map(([x, y, r]) => part(oval(x, y, r, r), m, { thick: 3, shade: 0.8, edge: 0.36, marks: [mark(oval(x - r * 0.3, y - r * 0.35, 0.36, 0.3), "#ffe3e6")] })),
  ]; },
  pumpkin_pie: () => { const crust: Tones = ["#a06c2c", "#cf9a4c", "#e6be78", "#fbe3ac"]; return [
    part(blob([[2.3, 8.6, 1], [13.7, 8.6, 1], [12.6, 11.6], [11.4, 12.9], [4.6, 12.9], [3.4, 11.6]]), crust, { thick: 5, shade: 0.8, edge: 0.4, marks: [4.6, 6.4, 8.2, 10, 11.8].map((x) => mark(stroke(x, 9, x - 0.2, 13.2, 0.22, 0, 0.8, 0.6), crust[0])) }),
    part(all(Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * Math.PI * 2; return oval(8 + Math.cos(a) * 5.4, 7.6 + Math.sin(a) * 2.6, 1.15, 0.95, a); }).concat(oval(8, 7.6, 5.4, 2.6))), crust, { thick: 5.6, shade: 0.6, edge: 0.4 }),
    part(oval(8, 7.5, 4.6, 1.95), ["#b85f18", "#e2862c", "#f5a850", "#ffcf8a"], { thick: 6.2, shade: 0.5, edge: 0.32, marks: [mark(stroke(5.4, 7.2, 8.4, 6.6, 0.3, -0.2), "#f5a850"), mark(oval(9.8, 8.2, 0.5, 0.26), "#b85f18")] }),
  ]; },

  short_grass: () => tuft([[4.6, 1.3, 7, 0.9, 1], [11.6, 15, 5.6, -0.9, 1], [7.2, 4.6, 4.2, 0.7, 1], [9, 10.7, 3.2, -0.5], [6, 6.9, 7.6, 0.4], [10.6, 13.4, 7.8, -0.8], [5, 2.6, 10.8, 0.6], [12, 14.6, 11.4, -0.6]]),
  fern: () => [stalk([[7.9, 16.2], [8.1, 9], [7.4, 1.8]], 0.34, DEEP), ...[[12.4, 6.4, 1.7, 0.98], [9.8, 6.6, 1.9, 1.02], [7, 5, 1.8, 0.9], [4.6, 3, 1.5, 0.72]].flatMap(([y, far, up, wide], i) => [-1, 1].map((s) => leaf(7.9, y, 7.8 + s * far, y - up, wide, s * -0.9, i % 2 ? BLADE : LEAF, 0.8 + i * 0.1))), leaf(7.5, 4.4, 7.3, 0.9, 0.8, 0, BLADE)],
  dandelion: () => { const y: Tones = ["#d99a1a", "#f6cb2e", "#fde05c", "#fff3a4"]; return [...flower(8), ...petals(7.5, 7.1, 11, 1.75, 1.15, 0.62, y), part(oval(7.5, 7, 1.7, 1.55), y, { thick: 2, shade: 0.5, edge: 0.3, marks: [mark(oval(7.2, 6.7, 0.75, 0.65), "#fff08c")] })]; },
  poppy: () => { const r: Tones = ["#97190f", "#d33422", "#ee5c44", "#ff9a82"]; return [...flower(8.4),
    part(blob([[7.5, 6.6, 1], [4.8, 7.4], [3.9, 5.4], [5, 3.9], [7, 4.4]]), r, { thick: 1.2, shade: 0.6, edge: 0.36 }), part(blob([[7.5, 6.6, 1], [10.2, 7.4], [11.2, 5.4], [10, 3.8], [8, 4.4]]), r, { thick: 1.5, shade: 0.6, edge: 0.36 }),
    part(blob([[7.5, 6.6, 1], [5.4, 5], [5.6, 3], [7.5, 2.9], [9.4, 3], [9.6, 5]]), r, { thick: 1.8, shade: 0.5, edge: 0.36 }), part(blob([[7.5, 5, 1], [9.8, 6.6], [9.4, 8.4], [7.5, 8.9], [5.6, 8.4], [5.2, 6.6]]), r, { thick: 2.1, shade: 0.8, edge: 0.36 }),
    part(oval(7.5, 5.9, 1.25, 1.1), DARK_HEART, { thick: 2.8, shade: 0.3, edge: 0.24 })]; },
  cornflower: () => { const b: Tones = ["#2f479e", "#4e6fe0", "#7d9af4", "#b9cafd"]; return [...flower(8), ...Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2 + 0.2, c = Math.cos(a), s = Math.sin(a), p = (f: number, o: number): P => [7.6 + c * f - s * o, 4.9 + s * f + c * o]; return part(cut([p(0.6, -0.3), p(2.7, -1), p(2.5, -0.3), p(3.4, 0), p(2.5, 0.3), p(2.7, 1), p(0.6, 0.3)]), b, { thick: 1.1 + (i % 2) * 0.3, shade: 0.4, edge: 0.26 }); }), part(oval(7.6, 4.9, 1, 1), ["#241a52", "#3b2a78", "#6a55b4", "#a394dc"], { thick: 2.2, shade: 0.3, edge: 0.24 })]; },
  red_mushroom: () => [
    part(blob([[5.6, 11, 1], [8.9, 11, 1], [8.7, 13.6], [9.3, 16.2, 1], [5, 16.2, 1], [5.8, 13.6]]), BONE, { thick: 2.4, shade: 0.9, edge: 0.36 }),
    part(blob([[2.4, 11.1], [2.8, 8.6], [4.9, 6.6], [7.5, 5.9], [10.1, 6.6], [12.1, 8.6], [12.5, 11.1], [10.4, 12.1], [7.5, 12.4], [4.4, 12.1]]), ["#8f1f1a", "#cf3a2e", "#e8604e", "#ff9c88"], { thick: 5, shade: 1.3, edge: 0.42, marks: [[5, 8.7, 0.9, 0.75], [8.6, 7.7, 0.95, 0.7], [10.8, 9.9, 0.72, 0.72], [7, 10.6, 0.75, 0.55]].map(([x, y, a, b]) => mark(oval(x, y, a, b), "#fbeee2")) })],
  brown_mushroom: () => [
    part(blob([[6, 11, 1], [9, 11, 1], [8.7, 13.6], [9.3, 16.2, 1], [5.2, 16.2, 1], [6.1, 13.6]]), BONE, { thick: 2.2, shade: 0.8, edge: 0.36 }),
    part(blob([[2.4, 10.6], [3.6, 8.6], [6, 7.3], [8.6, 7.2], [11.2, 8.4], [12.5, 10.6], [10.6, 11.9], [7.4, 12.1], [4.2, 11.8]]), ["#5f4330", "#9a7352", "#bd9870", "#e0c29c"], { thick: 5, shade: 1.2, edge: 0.4, marks: [mark(stroke(4.6, 9.4, 7.8, 8.2, 0.4, -0.2), "#bd9870")] })],
  sugar_cane: () => canes(0.6, 15.5), vines: () => strands(false), ladder: () => rungs(0.7, 15.3), iron_bars: () => grate(0.6, 15.4, -0.6),
  dead_bush: () => { const w: Tones = ["#5c3f22", "#8a6238", "#ad8554", "#cfaa78"]; return [
    bark(w, [[7.6, 11.6], [4.4, 9.2], [1.4, 6]], 0.5, 1), bark(w, [[3.6, 8.4], [2.4, 4.4], [2.2, 1.6]], 0.36, 0.9), bark(w, [[8.4, 11], [11.8, 9.6], [14.6, 6]], 0.5, 1), bark(w, [[12.6, 8.6], [13.4, 5.4], [14, 3.2]], 0.36, 0.9), bark(w, [[7.5, 10.6], [6.6, 6.6], [6.6, 2.6]], 0.44, 1.2), bark(w, [[8.4, 9.6], [9.8, 5.6], [11.2, 1.8]], 0.44, 1.2),
    bark(w, [[5.4, 10], [2.6, 10.4], [0.9, 8.8]], 0.36, 0.9), bark(w, [[11, 10], [13.4, 10.6], [14.8, 9]], 0.36, 0.9), bark(w, [[7.4, 16.2], [7.7, 12.6], [7.9, 9.6]], 0.95, 1.8)]; },
  oak_sapling: () => [bark(TRUNK.oak, [[6.6, 11.4], [5, 9.6]], 0.5), bark(TRUNK.oak, [[8, 11.6], [10.4, 9]], 0.5), bark(TRUNK.oak, [[7.6, 16.2], [7.9, 12.4], [7.3, 7]], 0.95, 1.6), heap(3.6, 8, 2.5, DEEP, 1.8), heap(11.6, 7.6, 2.7, DEEP, 1.8), heap(6.6, 3.9, 2.6, LEAF, 2.2), heap(8.9, 5.8, 2.3, BLADE, 2.8)],
  birch_sapling: () => { const m: Tones = ["#4d7a34", "#76a84c", "#9dcb6c", "#c8ec98"]; return [bark(TRUNK.birch, [[7.9, 9.6], [10.6, 8.2]], 0.36), bark(TRUNK.birch, [[7.6, 8.4], [4.8, 7.6]], 0.36), { ...bark(TRUNK.birch, [[7.6, 16.2], [7.9, 11], [7.4, 3.6]], 0.8, 1.6), marks: [10.4, 12.2, 14.4].map((y, i) => mark(box(i % 2 ? 7.6 : 6.6, y, i % 2 ? 9 : 7.9, y + 0.5), "#4a453f")) }, heap(3.9, 7.6, 1.9, m, 2), heap(11.6, 8, 2, m, 2), heap(9.7, 4.7, 1.8, m, 2.2), heap(7, 2.8, 2.2, m, 2.4)]; },
  spruce_sapling: () => { const m: Tones = ["#1f4a33", "#2f6a48", "#4a8c62", "#74b088"], tier = (y: number, tall: number, wide: number, thick: number): Part => part(blob([[7.6, y, 1], [7.6 + wide * 0.5, y + tall * 0.55], [7.6 + wide, y + tall, 1], [7.6 + wide * 0.45, y + tall * 0.93], [7.6, y + tall * 1.08], [7.6 - wide * 0.45, y + tall * 0.93], [7.6 - wide, y + tall, 1], [7.6 - wide * 0.5, y + tall * 0.55]]), m, { thick, shade: 0.9, edge: 0.36 }); return [bark(TRUNK.spruce, [[7.6, 16.2], [7.6, 12]], 0.75, 1.4), tier(8.2, 5.6, 4.7, 2), tier(4.6, 5, 3.8, 2.6), tier(0.9, 4.8, 2.7, 3.2)]; },
  lily_pad: () => { const m: Tones = ["#2f6a2b", "#43913c", "#63b352", "#94d97c"], whole = oval(7.8, 7.9, 6.5, 5.6), notch = cut([[7.4, 7.6], [15.6, 2.6], [17, 6.4]]); return [part(less(whole, notch), m, { thick: 0.8, shade: 0.9, edge: 0.4, marks: [[2.4, 5], [2, 9.4], [5.4, 13.2], [10.4, 13], [13.6, 9.8], [6.4, 2.8], [10.4, 3]].map(([x, y]) => mark(stroke(7.6, 7.7, x, y, 0.2, 0.2, 1, 0.2), m[0])) })]; },
  ...Object.fromEntries((["oak", "birch", "spruce"] as const).map((w) => [`${w}_door`, () => movedParts(doorOf(w, 1.7), 0.47, 4.24, 0.48)])),
  glass_pane: () => { const m: Tones = ["#7fa3b1", "#a9c9d4", "#c6dde5", "#eefafd"]; return [
    part(box(1.4, 0.8, 14.6, 15.2), m, { thick: 1.6, shade: 0.5, edge: 0.36 }),
    part(box(2.9, 2.3, 13.1, 13.7), ["#b4d6e2", "#d5ecf2", "#eaf7fa", "#d5ecf2"], { thick: 2, shade: 0.5, edge: 0, marks: [mark(cut([[4.4, 13.7], [2.9, 13.7], [2.9, 11.8], [11.6, 2.3], [13.1, 2.3], [13.1, 3.6]]), "#eefafd"), mark(cut([[7.4, 13.7], [6.4, 13.7], [13.1, 6], [13.1, 7.1]]), "#eefafd")] })]; },
  carrots_0: () => carrotBed(0), carrots_1: () => carrotBed(1), carrots_2: () => carrotBed(2), carrots_3: () => carrotBed(3),
  berry_bush_0: () => bush(0), berry_bush_1: () => bush(1), berry_bush_2: () => bush(2), berry_bush_3: () => bush(3),

  shears: () => { const red: Tones = ["#6f211c", "#a83a30", "#cf5b4c", "#ee9080"]; return [
    part(less(oval(4, 12.6, 2.6, 2.3, 0.5), oval(4, 12.6, 1.15, 0.95, 0.5)), red, { thick: 1.6, shade: 0.55, edge: 0.34 }), part(less(oval(10, 12.8, 2.1, 2.5, 0.3), oval(10, 12.9, 0.8, 1.2, 0.3)), red, { thick: 1.6, shade: 0.55, edge: 0.34 }),
    part(blob([[5.2, 10.4], [7.2, 9.4], [14.2, 4.4, 1], [14.6, 6.6], [10.4, 10.2], [8, 11.4], [5.6, 11.8]]), of(STUFF.iron), { thick: 1.4, shade: 0.6, edge: 0.4 }),
    part(blob([[9.2, 11.2], [7.4, 9.4], [7.6, 6], [9.6, 2.3, 1], [11, 3.2], [10.6, 6.4], [9.6, 9]]), of(STUFF.iron), { thick: 2, shade: 0.6, edge: 0.4 }), part(oval(8.9, 9.7, 0.7, 0.7), ["#3b3e45", "#5c6069", "#7b7f88", "#b9bcc2"], { thick: 2.8, shade: 0.3, edge: 0.24 })]; },
  flint_and_steel: () => [
    part(blob([[7.3, 9.6], [9.4, 7.6], [12.4, 7.1], [14.2, 8.8], [14, 11.6], [12, 13.7], [8.6, 13.8], [6.6, 12]]), ["#26282d", "#42464d", "#666b75", "#a3a8b2"], { thick: 3, shade: 1.1, edge: 0.42, marks: [mark(cut([[9, 7.4], [12.6, 7], [11.4, 10], [8, 10.6]]), "#666b75")] }),
    part(cord([[9.4, 6.8], [8.8, 4.6], [6.6, 3.5], [4, 3.8], [2.6, 5.8], [2.5, 8.6], [3.8, 11], [6.2, 11.9]], 0.98), of(STUFF.iron), { thick: 2, shade: 0.7, edge: 0.42 })],
  campfire: () => [
    part(blob([[7.6, 0.6, 1], [9.4, 3], [10.9, 2.2, 1], [11.6, 4.6], [13, 4.4, 1], [12.6, 7.6], [11.4, 10.4], [8, 11.6], [4.6, 10.4], [3.4, 7.6], [3.4, 4.6, 1], [5, 5.2], [6.4, 3.4]]), FLAME, { thick: 2, shade: 1.2, edge: 0, sways: 9, marks: [mark(blob([[7.8, 3.4, 1], [9.6, 5.6], [10.8, 8], [10, 10.8], [6.2, 10.8], [5.2, 8], [6.4, 5.6]]), "#ffb52e*9"), mark(blob([[7.9, 6.2, 1], [9.2, 8.4], [8.9, 11], [6.9, 11], [6.7, 8.4]]), "#fff3b4*9")] }),
    ...[0, 1].map((k) => { const f = (s: Shape): Shape => (k ? flip(s) : s); return part(f(cord([[2.6, 10.6], [8, 12.4], [12.8, 14]], 1.35)), ["#4a3018", "#7d5b30", "#a07a45", "#c9a366"], { thick: 3 + k * 0.7, shade: 0.8, edge: 0.4, marks: [mark(f(oval(2.6, 10.7, 0.9, 0.95)), "#c9a366"), mark(f(oval(2.6, 10.7, 0.42, 0.45)), "#7d5b30")] }); }),
  ],
  // In the hand its string has to lie where the fist takes hold of it (`STRING_AT` in actors/items/tools.ts), so there it is less deep and taller.
  bow: () => [
    part(box(6.24, 2.4, 6.76, 13.6), ["#b8b2a2", "#f1ede1", "#fffdf6", "#ffffff"], { thick: 0.2, shade: 0, edge: 0, bone: 1, held: box(9.25, 0.9, 9.35, 15.1) }),
    part(box(9.4, 7.85, 19.4, 8.15), HAFT, { thick: 0.42, shade: 0.14, edge: 0.1, bone: 2 }), part(cut([[19, 7.5], [20.7, 8], [19, 8.5], [19.2, 8]]), of(STUFF.iron), { thick: 0.5, shade: 0.24, edge: 0.14, bone: 2 }),
    part(cut([[9.6, 7.55], [10.9, 7.55], [11.6, 7.85], [11.6, 8.15], [10.9, 8.45], [9.6, 8.45], [9.9, 8]]), ["#a9a499", "#e9e6de", "#ffffff", "#ffffff"], { thick: 0.46, shade: 0.2, edge: 0.14, bone: 2, marks: [mark(box(9, 7.93, 12, 8.07), "#8a6735")] }),
    part(blob([[5.7, 1.9], [7.4, 1.5], [10.2, 2.4], [12.6, 4.8], [13.6, 8], [12.6, 11.2], [10.2, 13.6], [7.4, 14.5], [5.7, 14.1], [7.6, 12.9], [9.6, 11.6], [11, 9.6], [11.5, 8], [11, 6.4], [9.6, 4.4], [7.6, 3.1]]), HAFT, { thick: 0.94, shade: 0.75, edge: 0.4,
      held: cord([[9, 0.8], [10.3, 1.9], [11.6, 3.9], [12.4, 6.3], [12.5, 8], [12.4, 9.7], [11.6, 12.1], [10.3, 14.1], [9, 15.2]], 0.33) }),
    part(blob([[11.2, 6], [13.3, 5.8], [14, 8], [13.3, 10.2], [11.2, 10], [11.6, 8]]), GRIP, { thick: 1.4, shade: 0.6, edge: 0.34, marks: [7, 8.2, 9.4].map((y) => mark(stroke(10.8, y, 14.4, y - 0.3, 0.16, 0, 1, 1), GRIP[0])), held: cord([[12.3, 6.4], [12.5, 8], [12.3, 9.6]], 0.5) }),
  ],
  shield: () => { const rim = of(STUFF.iron), whole = blob([[2.7, 1.8, 1], [13.3, 1.8, 1], [13.5, 6.4], [13, 9.8], [11.2, 12.6], [8, 14.4], [4.8, 12.6], [3, 9.8], [2.5, 6.4]]); return [
    part(whole, rim, { thick: 1.6, shade: 0.8, edge: 0.4 }),
    part(within(whole, 1.25), ["#5f4220", "#8a6235", "#a87f49", "#c9a366"], { thick: 2.1, shade: 0.8, edge: 0.34, marks: [5.9, 8, 10.1].map((x) => mark(box(x - 0.14, 0, x + 0.14, 16), "#5f4220")) }),
    part(oval(8, 7.4, 1.95, 1.95), rim, { thick: 3.6, shade: 0.8, edge: 0.4, marks: [mark(oval(7.3, 6.7, 0.42, 0.36), "#ffffff")] })]; },
  grapple: () => { const rope: Tones = ["#8f6e3c", "#c8a269", "#e2c492", "#f5e2bd"]; return [
    part(cord([[8, 7.6], [7.4, 9], [5.4, 10.4], [4.8, 12], [6, 13.6], [8.4, 14.6], [11.2, 14.4], [12.4, 12.8], [11.2, 11.2], [9.2, 11.6], [7.8, 13]], 0.55), rope, { thick: 1.2, shade: 0.45, edge: 0.28 }),
    part(cord([[8.1, 7.8], [8.6, 4.8], [9.8, 1.8]], 0.72), of(STUFF.iron), { thick: 1.8, shade: 0.5, edge: 0.34 }),
    part(all([cord([[8.4, 5.7], [5.8, 5.2], [4.4, 3]], 0.72), cord([[8.4, 5.7], [11.4, 5.4], [13, 3]], 0.72), cut([[3.4, 3.9], [4.1, 1.9], [5.7, 3.6]]), cut([[11.8, 3.6], [13.4, 1.9], [14, 3.9]]), cut([[8.6, 2.4], [10.2, 0.7], [10.9, 2.9]])]), of(STUFF.iron), { thick: 2.4, shade: 0.55, edge: 0.36 })]; },
  glider: () => { const c: Tones = ["#7e2a1e", "#b5402f", "#d6614a", "#f2937c"]; return [
    part(cord([[6, 8.4], [7.4, 11.6]], 0.42), HAFT, { thick: 1, shade: 0.3, edge: 0.24 }), part(cord([[10, 8.4], [8.6, 11.6]], 0.42), HAFT, { thick: 1, shade: 0.3, edge: 0.24 }), part(cord([[5.2, 13], [8, 11.7], [10.8, 13]], 0.5), HAFT, { thick: 1.4, shade: 0.35, edge: 0.26 }),
    part(blob([[8, 1.5], [11, 2.7], [13.8, 5], [15.5, 8.2], [14.4, 9], [11.6, 8.7], [8, 8.9], [4.4, 8.7], [1.6, 9], [0.5, 8.2], [2.2, 5], [5, 2.7]]), c, { thick: 1.8, shade: 0, edge: 0.44, marks: [mark(blob([[8, 1.5, 1], [10.4, 4.6], [11.3, 9.2, 1], [4.7, 9.2, 1], [5.6, 4.6]]), "#f1e4cc"), mark(blob([[0, 9.4, 1], [2.4, 7.8], [8, 7.6], [13.6, 7.8], [16, 9.4, 1]]), c[0]), mark(stroke(8, 1.8, 8, 8.9, 0.16, 0, 1, 1), c[0])] })]; },
  torch: () => [
    part(cut([[6.95, 6.6], [9.05, 6.6], [9.05, 15.5], [6.95, 15.5]]), HAFT, { thick: 2, shade: 0.7, edge: 0.4, marks: [mark(stroke(8, 11, 8.1, 14.4, 0.14), HAFT[0])] }),
    part(blob([[7.7, 0.9, 1], [9.4, 3], [10, 5], [9.2, 6.8], [6.8, 6.8], [6, 5], [6.6, 3]]), FLAME, { thick: 2.2, shade: 0.7, edge: 0, sways: 6, marks: [mark(blob([[7.9, 2.8, 1], [9, 4.6], [8.8, 6.9], [7.1, 6.9], [7, 4.6]]), "#ffd257*9"), mark(oval(8, 5.6, 0.62, 0.95), "#fffbdc*9")] }),
    part(cut([[6.5, 6.4], [9.5, 6.4], [9.3, 8.6], [6.7, 8.6]]), GRIP, { thick: 2.8, shade: 0.5, edge: 0.34, marks: [mark(stroke(6.2, 7.2, 9.8, 7.9, 0.2, 0, 1, 1), GRIP[2])] }),
  ],
  lantern: () => { const m: Tones = ["#3a3d44", "#565a63", "#7b7f88", "#aeb2ba"]; return [
    part(less(oval(8, 3.2, 1.75, 1.75), oval(8, 3.2, 0.85, 0.85)), m, { thick: 0.9, shade: 0.35, edge: 0.26 }),
    part(cut([[4.7, 6.8], [11.3, 6.8], [11.3, 13], [4.7, 13]]), ["#e58a1c*9", "#ffc63f*9", "#ffe07a*9", "#fff3b4*9"], { thick: 4.6, shade: 0.9, edge: 0, marks: [mark(blob([[8, 7.6, 1], [9.5, 10], [9.2, 12.4], [6.8, 12.4], [6.5, 10]]), "#fff6c8*9")] }),
    ...[4.7, 11.3].map((x) => part(box(x - 0.55, 6.8, x + 0.55, 13), m, { thick: 5.4, shade: 0.4, edge: 0.3 })),
    part(blob([[4, 7.2, 1], [4.6, 5.8], [6.6, 4.8], [9.4, 4.8], [11.4, 5.8], [12, 7.2, 1]]), m, { thick: 6, shade: 0.6, edge: 0.4 }), part(cut([[3.9, 12.6], [12.1, 12.6], [12.4, 14.6], [3.6, 14.6]]), m, { thick: 6, shade: 0.6, edge: 0.4 })]; },
};
for (const s of ["wood", "stone", "iron", "gold", "diamond"] as const) for (const k of Object.keys(TOOLS) as ToolKind[]) THINGS[`${s}_${k}`] = () => TOOLS[k](of(STUFF[s]), STUFF[s][4]);
for (const s of ["leather", "iron", "gold", "diamond"] as const) for (const k of Object.keys(ARMOR) as ArmorKind[]) THINGS[`${s}_${k}`] = () => ARMOR[k](of(STUFF[s]), STUFF[s][4]);

export const THING_NAMES: readonly string[] = Object.keys(THINGS);
/** What is a lump and not a plate, part by part: seen from its side it would be a box otherwise. */
const ROUND: Readonly<Record<string, readonly number[]>> = {
  coal: [2.3], charcoal: [2.3], raw_iron: [2.2], raw_copper: [2.2], raw_gold: [2.2], clay_ball: [2.2], egg: [1.9], apple: [0, 0, 2.7], golden_apple: [0, 0, 2.7], bread: [2.1],
  flint: [1.2], diamond: [1.3], red_mushroom: [0, 1.4], brown_mushroom: [0, 1.4],
  raw_chicken: [0, 1.6], cooked_chicken: [0, 1.6], raw_mutton: [0, 1.5], cooked_mutton: [0, 1.5],
};
const kept = new Map<string, readonly Part[]>();
/** The parts of a thing, the lowest first, or null for what is no thing of its own. */
export function thingOf(name: string): readonly Part[] | null {
  let t = kept.get(name);
  if (!t && Object.hasOwn(THINGS, name)) kept.set(name, (t = THINGS[name]().map((p, i) => (ROUND[name]?.[i] ? { ...p, round: ROUND[name][i] } : p))));
  return t ?? null;
}

/** Lays a thing on a canvas: the line around all of it first, then part by part, each with its own thin line. */
export function layThing(c: Canvas, all: readonly Part[], line = LINE, seam = SEAM, ink = INK): Canvas {
  const parts = all.filter((p) => p.bone !== 2);
  if (line) for (const p of parts) c.lay(within(p.shape, -line), ink);
  for (const p of parts) {
    if (seam) c.lay(within(p.shape, -seam), ink);
    c.lay(p.shape, p.tones[1]);
    for (const m of p.marks) c.lay(m.shape, m.color);
  }
  return c;
}
/** `size` x `size` RGBA bytes, first row up, as `paintedByToon` gives them, with a little air around the thing. */
export const paintThing = (name: string, size: number): Uint8Array | null => { const parts = thingOf(name); return parts && layThing(new Canvas(size, false, undefined, AIR), parts).bytes(); };
/** The same as an icon: plain RGBA, where a flame is as solid as everything else. */
export function pictureOfThing(name: string, size: number): Uint8ClampedArray<ArrayBuffer> | null {
  const p = paintThing(name, size); if (!p) return null;
  const out = new Uint8ClampedArray(p);
  for (let i = 3; i < out.length; i += 4) out[i] = Math.min(255, p[i] * 2);
  return out;
}
