/**
 * What people build and plant, painted by Toon itself: laid stone, bricks, doors, the bench, the furnace, the chest, the
 * bed, cloth, shelves, lamps, and everything that grows on a card. Before this the look showed the 16 texels of the small
 * drawings, only blurred, and beside painted leaves, boards and tools that was a second hand.
 *
 * Every picture is a list of the same parts as the things one carries (toon-things.ts): three flat tones, a light edge on
 * the upper left, a dark line around. Places are texels of the small drawing, so all four looks have the same furnace.
 */
import { tileOf } from "../tiles";
import type { Tile } from "../tiles/tile";
import { rnd } from "../noise";
import { all, blob, both, Canvas, cord, cut, less, oval, slab, stones, stroke, within, type Shape } from "./toon-shapes";
import { box, canes, doorOf, grate, INK, layThing, mark, movedParts, part, rungs, SEAM, strands, thingOf, type Part, type Tones } from "./toon-things";

type Painter = (size: number) => Uint8Array;
type RGB = [number, number, number];
const some = (n: number, seed: number, lo: number, hi: number): number => lo + (hi - lo) * rnd(n, seed, 983);
const parse = (h: string): RGB => { const n = parseInt(h.slice(1, 7), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const write = (c: RGB): string => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;
const blend = (a: string, b: string, k: number): string => { const p = parse(a), q = parse(b); return write([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k]); };
/** Four tones around one colour: the shade falls toward ink, the light toward cream. */
const four = (body: string, depth = 1): Tones => [blend(body, "#1c1424", 0.3 * depth), body, blend(body, "#fff4dc", 0.17 * depth), blend(body, "#fff8e8", 0.4 * depth)];
const stepped = (t: Tones, k: number): Tones => t.map((c) => (k < 0 ? blend(c, "#1c1424", -k) : blend(c, "#fff4dc", k))) as unknown as Tones;

/** `goes`: the picture runs on into the next block. `edge`: the thin line between its parts. */
const lay = (size: number, goes: boolean, ground: string | undefined, parts: readonly Part[], edge: string = INK, seam = SEAM): Uint8Array => layThing(new Canvas(size, goes, ground), parts, 0, seam, edge).bytes();
/** Things that stand free in the land have the same line around them as in the hand, only thinner: a meadow is not a sheet of stamps. */
const planted = (parts: () => readonly Part[]): Painter => (size) => layThing(new Canvas(size, false), parts(), 0.24, 0.16).bytes();
const named = (name: string): Painter => planted(() => thingOf(name)!);
const flat = (shape: Shape, color: string): Part => part(shape, [color, color, color, color], { shade: 0, edge: 0 });

// ---- Laid stone --------------------------------------------------------------------------------------------------
const GREYS = ["#8b8c90", "#7d7f84", "#96979a", "#83858a"], JOINT = "#45474d", MOSS: Tones = ["#3f5a26~", "#5f7f36~", "#7f9f4b~", "#a3c069~"];
const COBBLES = [[2, 2.3], [7.1, 1.5], [12.3, 2.8], [4.5, 6.5], [9.9, 6.3], [15, 7.1], [1.1, 10.4], [6.5, 11], [11.8, 10.8], [3.5, 14.5], [9.1, 14.9], [14.5, 14.4]] as const;
const stoneParts = (sites: readonly (readonly [number, number])[], joint: number, tones: readonly string[], shade = 0.85): Part[] => stones(sites, joint).map((s, n) => {
  const [x, y] = sites[n], a = some(n, 5, 0, 6.28);
  return part(s, four(tones[n % tones.length], 0.9), { shade, edge: 0.4, marks: n % 3 === 1 ? [] : [mark(stroke(x - Math.cos(a) * 0.9, y - Math.sin(a) * 0.5, x + Math.cos(a) * 0.9, y + Math.sin(a) * 0.5, 0.17, 0.18), blend(tones[n % tones.length], "#1c1424", 0.24))] });
});
/** Cushions of moss, each a few round heaps. */
const moss = (spots: readonly (readonly [x: number, y: number, r: number, flat: number])[]): Part[] => spots.map(([x, y, r, k], n) => {
  const lumps = [0, 1, 2, 3, 4].map((i) => { const a = (i / 5) * Math.PI * 2 + some(n, 11, 0, 3); return oval(x + Math.cos(a) * r * 0.7, y + Math.sin(a) * r * 0.55 * k, r * some(n * 5 + i, 12, 0.42, 0.62), r * 0.46 * k); });
  return part(all([oval(x, y, r * 0.85, r * 0.7 * k), ...lumps]), MOSS, { shade: 0.6, edge: 0.32, marks: [mark(oval(x - r * 0.3, y - r * 0.2 * k, r * 0.28, r * 0.16 * k), MOSS[2]), mark(oval(x + r * 0.4, y + r * 0.12 * k, r * 0.2, r * 0.13 * k), MOSS[2])] });
});
const cobble = (mossy: boolean): Painter => (size) => lay(size, true, JOINT, [...stoneParts(COBBLES, 0.55, GREYS), ...(mossy ? moss([[14.2, 3.4, 2.7, 0.8], [1.6, 6, 1.7, 0.8], [6.4, 11.4, 2.5, 0.75], [13.6, 14.6, 2, 0.7], [7.4, 0.4, 1.6, 0.6]]) : [])], blend(JOINT, "#000000", 0.25), 0.14);
/** One long stone over two that meet under its middle. */
const ASHLAR = "#85878c", dressed = (x0: number, y0: number, x1: number, y1: number, k: number, marks: Part["marks"]): Part => part(slab(x0, y0, x1, y1, 0.55), four(blend(ASHLAR, k < 0 ? "#1c1424" : "#fff4dc", Math.abs(k))), { shade: 0.75, edge: 0.42, marks });
const nick = (x: number, y: number, dx: number, dy: number, wide = 0.17): Part["marks"][number] => mark(stroke(x, y, x + dx, y + dy, wide, 0.12), "#6a6c72");
const stoneBricks = (mossy: boolean): Painter => (size) => lay(size, true, JOINT, [
  dressed(0.5, 0.4, 15.6, 7.5, 0, [nick(10.6, 1.6, 2.2, 0.5), nick(11.6, 2, -0.5, 1.3), nick(3, 5.6, 2, -0.2)]),
  dressed(-8, 8.4, 7.4, 15.5, 0.07, [nick(3.4, 13.6, 1.8, 0.3), nick(-3, 10.4, 1.4, 0.8)]),
  ...(mossy ? moss([[1.4, 7.6, 2.5, 0.62], [6.8, 8.2, 2.2, 0.7], [7.6, 12.2, 1.2, 1.3], [12.6, 0.2, 2.6, 0.55], [14.6, 14.9, 1.9, 0.6]]) : []),
], blend(JOINT, "#000000", 0.25), 0.14);
const BRICKS = ["#a2503f", "#ad5946", "#964838", "#a65443", "#b16150", "#9b4c3c", "#a85645", "#a04e3e"];
const bricks: Painter = (size) => lay(size, true, "#a89c90", [0, 1, 2, 3].flatMap((row) => [0, 1].map((k) => {
  const x = (row % 2 ? 4 : 0) + k * 8 + 0.4, y = row * 4 + 0.35, n = row * 2 + k;
  return part(slab(x, y, x + 7.25, y + 3.3, 0.4), four(BRICKS[n]), { shade: 0.55, edge: 0.34, marks: n % 3 ? [mark(stroke(x + 1.6 + n * 0.3, y + 1.5, x + 3.4 + n * 0.3, y + 1.6, 0.16), blend(BRICKS[n], "#1c1424", 0.22))] : [mark(oval(x + 5, y + 2, 0.34, 0.26), blend(BRICKS[n], "#1c1424", 0.22)), mark(oval(x + 2.2, y + 1.1, 0.28, 0.2), blend(BRICKS[n], "#1c1424", 0.22))] });
})), "#6e4a41", 0.12);

// ---- Fields ------------------------------------------------------------------------------------------------------
/** Four furrows. Each ridge catches the light along its back, and a few clods lie on it. */
const field = (body: string): Painter => (size) => {
  const t = four(body), rows = [0, 1, 2, 3].map((r): Shape => ({ box: [-9, r * 4, 25, r * 4 + 4], deep: (x, y) => 1.5 + 0.2 * Math.sin(x * 0.7854 + r * 2) - Math.abs(y - r * 4 - 2 - 0.24 * Math.sin(x * 0.3927 + r * 1.7)) }));
  const clods = Array.from({ length: 9 }, (_, n) => { const x = some(n, 23, 0, 16), y = (n % 4) * 4 + some(n, 24, 1.3, 2.7), r = some(n, 25, 0.34, 0.62); return part(oval(x, y, r * 1.25, r), stepped(t, 0.12), { shade: 0.3, edge: 0.2 }); });
  return lay(size, true, blend(body, "#1c1424", 0.52), [...rows.map((s, r) => part(s, stepped(t, r % 2 ? 0.05 : 0), { shade: 0.7, edge: 0.4 })), ...clods], blend(body, "#120c14", 0.6), 0.1);
};

// ---- Boards, the bench, the furnace, the chest ---------------------------------------------------------------------
const FRAME: Tones = ["#5d4527", "#86683d", "#a08050", "#c3a26a"], FIELD: Tones = ["#a07a45", "#c39c62", "#d5b17b", "#ecd09c"], IRON: Tones = ["#5b5e65", "#8f9298", "#b4b7bd", "#dfe1e5"], STEEL: Tones = ["#7e838b", "#bfc3c9", "#dfe2e6", "#ffffff"], HAFT: Tones = ["#4b321a", "#754f2a", "#93683a", "#b88a55"];
const DARK = "#2c2015", rim = (by: number, tones: Tones, s: Shape = box(0.3, 0.3, 15.7, 15.7)): Part => part(less(s, within(s, by)), tones, { shade: 0.5, edge: 0.36 });
const tableTop: Painter = (size) => lay(size, false, DARK, [
  part(slab(0.3, 0.3, 15.7, 15.7, 0.7), FRAME, { shade: 0.6, edge: 0.42 }), flat(slab(2.2, 2.2, 13.8, 13.8, 0.3), DARK),
  ...[0, 1, 2].flatMap((j) => [0, 1, 2].map((i) => part(slab(2.6 + i * 3.7, 2.6 + j * 3.7, 5.9 + i * 3.7, 5.9 + j * 3.7, 0.35), stepped(FIELD, ((i * 2 + j) % 3) * 0.05 - 0.05), { shade: 0.5, edge: 0.34 }))),
]);
const bench = (tools: () => Part[]): Painter => (size) => lay(size, false, DARK, [
  part(box(1.4, 3.6, 14.6, 13.2), stepped(FIELD, -0.1), { shade: 0, edge: 0, marks: [mark(box(1.4, 3.6, 14.6, 4.7), "#7c5c34"), mark(stroke(4, 12.3, 9, 12.4, 0.15), "#97723f"), mark(stroke(9.4, 8.7, 13.6, 8.6, 0.13), "#97723f"), mark(stroke(2.6, 7.6, 5, 7.5, 0.13), "#97723f")] }),
  part(slab(0.3, 3, 2.2, 15.7, 0.3), FRAME, { shade: 0.45, edge: 0.34 }), part(slab(13.8, 3, 15.7, 15.7, 0.3), FRAME, { shade: 0.45, edge: 0.34 }), part(slab(0.3, 13, 15.7, 15.5, 0.3), FRAME, { shade: 0.55, edge: 0.36 }),
  part(slab(-0.2, 0.2, 16.2, 3.2, 0.3), stepped(FIELD, -0.03), { shade: 0.7, edge: 0.42, marks: [mark(stroke(3, 1.5, 7.4, 1.6, 0.15), "#a07a45"), mark(stroke(9.6, 1.9, 12.6, 1.8, 0.13), "#a07a45")] }),
  ...tools(),
]);
const tableFront = bench(() => [
  part(cut([[4.4, 6.5], [6.2, 5.9], [9, 11], [6.4, 12]]), STEEL, { shade: 0.5, edge: 0.32 }),
  part(blob([[2.8, 4.4], [4.6, 3.9], [6.4, 5.4], [6.2, 6.6], [4.6, 7], [3.1, 6.1]]), HAFT, { shade: 0.5, edge: 0.3, marks: [mark(oval(4.5, 5.5, 0.55, 0.45, 0.5), DARK)] }),
  part(slab(10.8, 5.4, 12.2, 12.2, 0.5), HAFT, { shade: 0.45, edge: 0.3 }), part(slab(9.1, 4.1, 13.8, 6.4, 0.45), IRON, { shade: 0.6, edge: 0.36 }),
]);
const tableSide = bench(() => [
  part(cut([[2.9, 4.2], [4.4, 4.2], [4.4, 8.8], [9.2, 8.8], [9.2, 10.4], [2.9, 10.4]]), STEEL, { shade: 0.4, edge: 0.3 }),
  part(slab(11.1, 3.9, 13, 7.4, 0.7), ["#8c3522", "#c2543a", "#da7657", "#f3a488"], { shade: 0.5, edge: 0.3 }), part(cut([[11.3, 7.4], [12.8, 7.4], [12.9, 11.4], [11.9, 12.4], [11.2, 11.4]]), STEEL, { shade: 0.45, edge: 0.3 }),
]);

const BIG = [[2.4, 3], [8, 2], [13.4, 3.4], [4.8, 7.8], [10.9, 7.9], [1.2, 12.2], [7.9, 12.8], [13.6, 12.6]] as const;
const masonry = (): Part[] => [...stoneParts(BIG, 0.6, GREYS, 0.9), rim(1.15, four("#85878b"))];
const furnaceSide: Painter = (size) => lay(size, false, JOINT, masonry(), blend(JOINT, "#000000", 0.25), 0.16);
const furnaceTop: Painter = (size) => lay(size, false, JOINT, [
  part(slab(0.3, 0.3, 15.7, 15.7, 0.6), four("#7b7c80"), { shade: 0.6, edge: 0.42, marks: [nick(2.6, 3.4, 2, 0.4), nick(11.4, 13, 2, -0.3), nick(12.6, 3, 0.5, 1.6)] }),
  part(slab(4.3, 4.3, 11.7, 11.7, 0.6), four("#5c5d62"), { shade: 0.5, edge: 0.34 }), ...[5.6, 7.3, 9].map((x) => flat(slab(x, 5.5, x + 1.1, 10.5, 0.5), "#1d1b1f")),
]);
const furnaceFront = (lit: boolean): Painter => (size) => lay(size, false, JOINT, [
  ...masonry(),
  part(slab(2.1, 2, 13.9, 6, 0.6), four("#94959a"), { shade: 0.55, edge: 0.4 }), flat(slab(3.3, 3.1, 12.7, 4.9, 0.6), lit ? "#d9641a*8" : "#1d1a1f"), ...(lit ? [flat(slab(4, 3.9, 12, 4.7, 0.4), "#ffb347*9")] : []),
  part(blob([[2, 15.4, 1], [2, 10], [3.4, 7.6], [6, 6.9], [10, 6.9], [12.6, 7.6], [14, 10], [14, 15.4, 1]]), four("#94959a"), { shade: 0.6, edge: 0.4 }),
  part(blob([[3.3, 14.6, 1], [3.3, 10.6], [4.4, 8.8], [6.4, 8.2], [9.6, 8.2], [11.6, 8.8], [12.7, 10.6], [12.7, 14.6, 1]]), lit ? ["#5a1c08*5", "#7d2a0a*6", "#7d2a0a*6", "#7d2a0a*6"] : ["#141216", "#1f1c21", "#1f1c21", "#1f1c21"], { shade: 0, edge: 0 }),
  ...(lit ? [
    flat(blob([[3.5, 14.5, 1], [3.6, 11.4], [4.6, 9.6, 1], [5.6, 11.6], [6.6, 10], [7.6, 8.7, 1], [8.8, 10.8], [9.6, 11.6], [11, 9.8, 1], [12.4, 12], [12.5, 14.5, 1]]), "#f08a1e*9"),
    flat(blob([[4.3, 14.5, 1], [4.6, 12.4], [5.4, 13], [6.6, 12.2], [7.6, 10.8, 1], [8.7, 12.4], [9.8, 13.2], [10.9, 12, 1], [11.7, 14.5, 1]]), "#ffc845*9"), flat(blob([[6.2, 14.5, 1], [7.6, 12.6], [9, 14.5, 1]]), "#fff3b4*9"),
  ] : []),
  ...[5.6, 8, 10.4].map((x) => part(slab(x - 0.42, 11.8, x + 0.42, 15, 0.3), lit ? four("#6a4030") : IRON.map((c) => blend(c, "#1c1424", 0.35)) as unknown as Tones, { shade: 0.3, edge: 0.2 })),
  part(slab(3.2, 12.2, 12.8, 13.3, 0.4), lit ? four("#8a4a22") : IRON.map((c) => blend(c, "#1c1424", 0.25)) as unknown as Tones, { shade: 0.35, edge: 0.24 }),
], blend(JOINT, "#000000", 0.25), 0.18);

const CHEST: Tones = ["#735021", "#9d743a", "#b88c4e", "#d9b072"], CHEST_FRAME: Tones = ["#38240f", "#543819", "#6d4b25", "#8d6636"];
const board = (y0: number, y1: number, k: number): Part => part(slab(2.1, y0, 13.9, y1, 0.3), stepped(CHEST, k), { shade: 0.55, edge: 0.36, marks: [mark(stroke(4 + k * 30, (y0 + y1) / 2 + 0.2, 8 + k * 30, (y0 + y1) / 2 + 0.1, 0.15), CHEST[0]), mark(stroke(10, (y0 + y1) / 2 - 0.4, 12.4, (y0 + y1) / 2 - 0.4, 0.12), CHEST[0])] });
const chestSide = (): Part[] => [part(box(0.7, 1.7, 15.3, 16.2), CHEST_FRAME, { shade: 0.5, edge: 0.4 }), board(2.5, 5.9, 0.04), flat(box(0, 6.2, 16, 6.9), "#241608"), board(7.2, 10.4, 0), board(10.8, 14.6, 0.05)];
const BRASS: Tones = ["#8f6a1e", "#dcb851", "#f0d27c", "#fff2c0"];
const clasp = (): Part => part(slab(6.1, 4.9, 9.9, 9.7, 1), BRASS, { shade: 0.6, edge: 0.4, marks: [mark(oval(8, 7.2, 0.6, 0.6), "#2a1c0c"), mark(box(7.7, 7.2, 8.3, 8.7), "#2a1c0c")] });
const chestTop: Painter = (size) => lay(size, false, CHEST_FRAME[0], [part(box(0.7, 0.7, 15.3, 15.3), CHEST_FRAME, { shade: 0.5, edge: 0.4 }), board(2.2, 5, 0), board(5.4, 8.2, 0.05), board(8.6, 11, -0.02), board(11.4, 13.9, 0.04)]);

/** Books stand behind each other's shoulders, some lean, and a few are missing. */
const BACKS = ["#9a3b32", "#3f6496", "#54833f", "#b5842f", "#6f4a8c", "#85603f", "#38786f", "#a85233"];
const bookshelf: Painter = (size) => {
  const wood: Tones = ["#8a6536", "#bb9356", "#cfab70", "#e6c890"], books = [0, 1].flatMap((row) => {
    const out: Part[] = []; let x = 1.5;
    for (let n = 0; x < 13.8; n++) {
      const id = row * 11 + n, wide = Math.min(14.6 - x, some(id, 31, 1.5, 2.3)), top = row * 8 + some(id, 32, 1.7, 3), c = BACKS[Math.floor(rnd(id, 33, 5) * 8)], foot = row * 8 + 7;
      if (rnd(id, 34, 5) > 0.1) out.push(part(slab(x + 0.08, top, x + wide - 0.08, foot, 0.25), four(c), { shade: 0.36, edge: 0.26, marks: [mark(box(x, top + 1, x + wide, top + 1.35), blend(c, "#ffe9b0", 0.6)), ...(n % 2 ? [mark(box(x, foot - 1.3, x + wide, foot - 1), blend(c, "#ffe9b0", 0.6))] : [])] }));
      x += wide;
    }
    return out;
  });
  return lay(size, false, "#2c2015", [...books, ...[[-0.2, 0.9], [6.9, 8.9], [14.9, 16.2]].map(([a, b]) => part(box(-0.2, a, 16.2, b), wood, { shade: 0.36, edge: 0.3 })), part(box(-0.2, -0.2, 1.1, 16.2), wood, { shade: 0.3, edge: 0.28 }), part(box(14.9, -0.2, 16.2, 16.2), wood, { shade: 0.3, edge: 0.28 })]);
};

// ---- Bed and cloth -----------------------------------------------------------------------------------------------
const WOOD: Tones = ["#563c20", "#80633a", "#98794a", "#bd9b66"], RED: Tones = ["#7f221f", "#b33d36", "#c95a50", "#e8897c"], LINEN: Tones = ["#c3bcae", "#ece8de", "#f8f6f0", "#ffffff"], SHEET: Tones = ["#bba97f", "#e2d6b8", "#f0e7d0", "#fffaf0"], BEDPOST = "#4b3620";
const folds = (list: readonly (readonly [number, number, number, number])[], wide = 0.2): Part["marks"] => list.map(([a, b, c, d]) => mark(stroke(a, b, c, d, wide, 0.3), RED[0]));
const bedHead: Painter = (size) => lay(size, false, BEDPOST, [
  part(box(-0.2, -0.2, 16.2, 1.5), WOOD, { shade: 0.4, edge: 0.32 }), part(box(0.7, 1.2, 15.3, 17), LINEN, { shade: 0.6, edge: 0 }),
  part(slab(1.7, 1.9, 14.3, 7.7, 1.7), LINEN, { shade: 0.9, edge: 0.4, marks: [mark(stroke(3.4, 5.9, 5.4, 4.7, 0.2, 0.2), LINEN[0]), mark(stroke(12.8, 5.8, 11, 4.9, 0.2, -0.2), LINEN[0])] }),
  part(box(0.6, 11, 15.4, 18), RED, { shade: 0, edge: 0, marks: folds([[4, 13, 3.4, 18], [11.4, 13.4, 12.2, 18]]) }), part(slab(0.5, 8, 15.5, 11.5, 0.5), SHEET, { shade: 0.7, edge: 0.4 }),
]);
const bedFoot: Painter = (size) => lay(size, false, BEDPOST, [
  part(box(0.6, -3, 15.4, 15), RED, { shade: 0.9, edge: 0.4, marks: folds([[3.6, -3, 4.4, 5.6], [12, -2, 11, 4], [6.2, 6, 5.2, 13], [10.6, 7.4, 12, 13.6]]) }), part(slab(0.5, 12.9, 15.5, 15, 0.4), [RED[0], "#99302a", RED[1], RED[2]], { shade: 0.5, edge: 0.34 }),
  part(box(-0.2, 15, 16.2, 16.4), WOOD, { shade: 0.3, edge: 0.3 }),
]);
/** Sides of a bed: what lies on it in rows 7 to 10, the frame, and the legs at the ends that have one. */
const bedSide = (cloth: readonly Part[], legs: readonly number[]): Painter => (size) => lay(size, false, BEDPOST, [
  ...legs.map((x) => part(box(x, 13.2, x + 3, 16.4), WOOD, { shade: 0.4, edge: 0.32 })), part(box(-0.6, 10.7, 16.6, 13.4), WOOD, { shade: 0.6, edge: 0.36, marks: [mark(stroke(4.4, 12.1, 8.4, 12.2, 0.14), WOOD[0])] }), ...cloth,
]);
const spread = (x0: number, x1: number): Part => part(slab(x0, 6.2, x1, 11.3, 0.7), RED, { shade: 0.7, edge: 0, marks: [mark(box(-4, 10, 20, 10.4), "#99302a"), ...folds([[x0 + 3, 6.4, x0 + 3.4, 10], [x1 - 4, 6.4, x1 - 4.6, 10]], 0.17)] });
const flannel = (body: string): Painter => (size) => {
  // Loose curls of wool in rows that are pushed against each other.
  const t = four(body, 0.75), curls = [0, 1, 2, 3].flatMap((r) => [0, 1, 2, 3].map((k) => { const n = r * 4 + k, x = k * 4 + (r % 2) * 2 + some(n, 41, 0.6, 1.4), y = r * 4 + some(n, 42, 1.6, 2.4), turn = some(n, 43, -0.35, 0.35); return { x, y, turn, n }; }));
  const c = new Canvas(size, true, t[1]);
  for (const { x, y, turn, n } of curls) { c.lay(oval(x + 1, y + 0.7, 2.1, 1.7, turn), blend(t[1], t[0], 0.42)); c.lay(oval(x + 0.8, y + 0.4, 1.95, 1.5, turn), n % 3 ? t[1] : blend(t[1], t[2], 0.6)); }
  for (const { x, y, turn } of curls) c.lay(stroke(x - 0.5, y + 0.3 - turn, x + 1.8, y - 0.3 + turn, 0.24, -0.5), t[2]);
  return c.bytes();
};
const flag: Painter = (size) => { const c = new Canvas(size, false, RED[1]); c.lay(box(0, 3.9, 16, 6.1), "#efe8d6"); for (const [x, w] of [[2, 1], [7.4, 0.8], [12.6, 1.1]] as const) c.lay(cord([[x, -1], [x + 0.5, 5], [x - 0.2, 11], [x + 0.4, 17]], w * 0.7), "#7f221f50"); for (const x of [4.6, 10, 15]) c.lay(cord([[x, -1], [x + 0.5, 5], [x - 0.2, 11], [x + 0.4, 17]], 0.3), "#ffd8c830"); c.lay(box(0, 3.5, 16, 3.9), RED[0]); return c.lay(box(0, 6.1, 16, 6.5), RED[0]).bytes(); };

// ---- Iron, lamps, kegs -------------------------------------------------------------------------------------------
const plate: Painter = (size) => { const c = new Canvas(size, true, "#8f9298"); for (const [x, w, k] of [[1, 1.1, "#a4a7ad"], [3.4, 0.4, "#b4b7bd"], [9.4, 0.7, "#a4a7ad"]] as const) c.lay(cut([[x, 0], [x + w * 2, 0], [x + w * 2 - 4, 16], [x - 4, 16]]), k); return c.lay(box(0, 7.7, 16, 8.3), "#74777e").bytes(); };
const CAGE: Tones = ["#3a3c42", "#565a63", "#7b7f88", "#a7abb4"], GLASS = "#ffc64d*9", FLAME = "#fff6c4*9";
/** Lantern: a cage whose roof lies in row `y`. Its cap and its ring, or a chain, stand over it. */
const cage = (y: number): Part[] => [
  part(box(5, y, 11, y + 7), CAGE, { shade: 0.3, edge: 0 }), flat(slab(6, y + 1.5, 10, y + 5.7, 0.4), GLASS), flat(blob([[8, y + 1.9, 1], [9, y + 3.6], [8.7, y + 5.3], [7.3, y + 5.3], [7, y + 3.6]]), FLAME),
  part(box(4.9, y - 0.1, 11.1, y + 1.2), CAGE, { shade: 0.35, edge: 0.28 }), part(box(4.9, y + 5.7, 11.1, y + 7.1), CAGE, { shade: 0.35, edge: 0.28 }), part(box(6, y - 2.1, 10, y - 0.2), CAGE, { shade: 0.35, edge: 0.28 }),
];
const lantern: Painter = (size) => lay(size, false, undefined, [...cage(9), part(less(oval(8, 6.6, 1.1, 1), oval(8, 6.6, 0.5, 0.45)), CAGE, { shade: 0.2, edge: 0.2 })], INK, 0.16);
const lanternUp: Painter = (size) => lay(size, false, undefined, [...cage(4), part(box(6, 11, 10, 12), CAGE, { shade: 0.3, edge: 0.24 }), part(slab(7.2, -1, 8.8, 1.5, 0.7), CAGE, { shade: 0.3, edge: 0.24 }), part(slab(7.5, 0.7, 8.5, 2.6, 0.5), CAGE, { shade: 0.25, edge: 0.2 })], INK, 0.16);
const lanternTop: Painter = (size) => lay(size, false, undefined, [part(box(5, 5, 11, 11), CAGE, { shade: 0.35, edge: 0.3 }), part(slab(6, 6, 10, 10, 0.4), stepped(CAGE, 0.12), { shade: 0.35, edge: 0.28 }), part(oval(8, 8, 0.9, 0.9), stepped(CAGE, 0.2), { shade: 0.25, edge: 0.2 })], INK, 0.16);

const STAVES = ["#7f5230", "#8d5e39", "#744a2b", "#875833"], HOOP: Tones = ["#5d6066", "#8f9298", "#b0b3b9", "#dcdee2"];
const kegSide: Painter = (size) => lay(size, true, "#3f2614", [
  ...[0, 1, 2, 3].map((i) => part(box(i * 4 + 0.15, -40, i * 4 + 3.85, 56), four(STAVES[i]), { shade: 0.5, edge: 0.3, marks: [mark(stroke(i * 4 + 1.6, 4 + i, i * 4 + 1.8, 8 + i, 0.14), blend(STAVES[i], "#1c1424", 0.25))] })),
  ...[1, 12.6].map((y) => part(box(-40, y, 56, y + 2.1), HOOP, { shade: 0.55, edge: 0.36, marks: [2, 10].map((x) => mark(oval(x, y + 1.05, 0.42, 0.42), HOOP[0])) })),
  part(blob([[8, 3.9, 1], [9.6, 6.2], [10.6, 5.6, 1], [11.2, 8.4], [10, 10.8], [8, 11.4], [6, 10.8], [4.8, 8.4], [5.6, 5.9, 1], [6.6, 6.6]]), ["#a8371a", "#d9572a", "#ee7d3e", "#ffb070"], { shade: 0.7, edge: 0.36, marks: [mark(blob([[8, 6.8, 1], [9.4, 8.8], [8.9, 10.5], [7.1, 10.5], [6.6, 8.8]]), "#f3b23c")] }),
], INK, 0.16);
const kegTop: Painter = (size) => lay(size, false, "#5e3a20", [
  part(oval(8, 8, 7.75, 7.75), HOOP, { shade: 0.6, edge: 0.4 }), part(oval(8, 8, 6.4, 6.4), four(STAVES[0]), { shade: 0.7, edge: 0, marks: [4.7, 8, 11.3].map((x) => mark(box(x - 0.16, 0, x + 0.16, 16), "#3f2614")) }),
  part(slab(5.9, 5.9, 10.1, 10.1, 0.6), four("#3b302c"), { shade: 0.4, edge: 0.3 }), part(oval(8, 8, 1, 1), ["#a3956a", "#d9cfa8", "#ece4c6", "#ffffff"], { shade: 0.35, edge: 0.24 }),
]);
const SOOT: Tones = ["#393b41", "#5b5d64", "#74777e", "#999ca3"], rivet = (x: number, y: number): Part => part(oval(x, y, 0.62, 0.62), stepped(SOOT, 0.16), { shade: 0.25, edge: 0.22 });
const brazierSide: Painter = (size) => lay(size, false, SOOT[0], [part(slab(0.2, 0.2, 15.8, 5.8, 0.4), SOOT, { shade: 0.6, edge: 0.42 }), part(slab(0.2, 6.2, 15.8, 15.8, 0.4), SOOT, { shade: 0.6, edge: 0.42 }), ...[[2.4, 3], [8, 3], [13.4, 3], [2.4, 8.4], [13.4, 8.4], [2.4, 13], [8, 13], [13.4, 13]].map(([x, y]) => rivet(x, y))]);
const COALS = [[4.6, 4.8], [8.2, 4.3], [11.6, 5], [3.9, 8.3], [7.2, 8], [10.6, 8.4], [12.4, 11.4], [4.8, 11.6], [8.6, 11.5]] as const;
const brazierTop = (lit: boolean): Painter => (size) => lay(size, false, "#141317", [
  flat(box(2, 2, 14, 14), lit ? "#ffb03a*9" : "#141317"),
  ...COALS.map(([x, y], n) => part(oval(x, y, some(n, 51, 1.7, 2), some(n, 52, 1.35, 1.7), some(n, 53, -0.6, 0.6)), lit ? (n % 3 ? ["#7a2508*6", "#d95c14*8", "#f58a26*9", "#ffcf5a*9"] : ["#3b1a10*3", "#8f3010*7", "#c04a14*8", "#ff9a3a*9"]) : ["#1b1a1e", "#343236", "#4a474c", "#6b686e"], { shade: 0.6, edge: 0.34 })),
  rim(3, SOOT),
], "#141317", 0.2);
const LAMPS = { lit: { metal: ["#7a5e26", "#b9964a", "#d3b468", "#f4dea0"] as Tones, glass: ["#d9862a*7", "#f3ae42*8", "#ffd070*9", "#ffeaa8*9", "#fffbe4*9"] }, dark: { metal: ["#3b5146", "#5f8172", "#7a9c8a", "#a5c2b0"] as Tones, glass: ["#143a42", "#1f4e54", "#2c666a", "#22555a", "#569694"] } };
const waylamp = (which: "lit" | "dark"): Painter => (size) => { const { metal, glass } = LAMPS[which]; return lay(size, false, glass[1], [
  part(box(2.6, 1.8, 13.4, 12.4), [glass[0], glass[0], glass[0], glass[0]], { shade: 0, edge: 0, marks: [
    mark(slab(3.6, 2.8, 12.4, 11.6, 0.6), glass[1]), mark(slab(4.7, 3.8, 11.3, 10.7, 1), glass[2]), mark(slab(5.9, 5, 10.1, 9.6, 1.4), glass[3]), mark(oval(8, 7.3, 1.35, 1.5), glass[4]),
    mark(cut([[3.4, 11.8], [3.4, 9.6], [9.6, 2.4], [11.6, 2.4]]), glass[3].replace(/^(#.{6})/, "$155")),
  ] }),
  ...[1.9, 14.1].map((x) => part(box(x - 1.2, 1.4, x + 1.2, 12.8), metal, { shade: 0.45, edge: 0.34 })), part(slab(0.2, 0.2, 15.8, 2.2, 0.4), metal, { shade: 0.5, edge: 0.38 }), part(slab(0.2, 11.9, 15.8, 14.1, 0.4), metal, { shade: 0.5, edge: 0.38 }), part(slab(0.5, 14, 15.5, 15.9, 0.4), metal, { shade: 0.45, edge: 0.34 }),
], INK, 0.2); };
const waylampTop = (which: "lit" | "dark"): Painter => (size) => { const { metal } = LAMPS[which]; return lay(size, false, metal[0], [part(slab(0.3, 0.3, 15.7, 15.7, 0.6), metal, { shade: 0.6, edge: 0.44 }), part(slab(2.4, 2.4, 13.6, 13.6, 0.8), stepped(metal, 0.07), { shade: 0.5, edge: 0.36, marks: [mark(cut([[2, 9.6], [9.6, 2], [11.6, 2], [2, 11.6]]), blend(metal[2], metal[3], 0.3))] }), ...[[3.9, 3.9], [12.1, 3.9], [3.9, 12.1], [12.1, 12.1]].map(([x, y]) => part(oval(x, y, 0.75, 0.75), stepped(metal, 0.15), { shade: 0.3, edge: 0.24 }))]); };

// ---- What grows --------------------------------------------------------------------------------------------------
const CACTUS: Tones = ["#2f6a2c~", "#4b9340~", "#69b257~", "#94d07c~"];
const cactusSide: Painter = (size) => lay(size, true, "#245223~", [0, 1, 2, 3].flatMap((i) => [part(box(i * 4 + 0.3, -40, i * 4 + 3.7, 56), i % 2 ? CACTUS : stepped(CACTUS, 0.07), { shade: 0.8, edge: 0.4 }), ...[0, 1, 2].map((k) => { const x = i * 4 + 2, y = k * 5.33 + ((i * 7) % 5) + 1; return flat(all([stroke(x, y, x - 0.9, y - 0.8, 0.17, 0, 1, 0.4), stroke(x, y, x + 0.9, y - 0.8, 0.17, 0, 1, 0.4), stroke(x, y, x, y + 1, 0.17, 0, 1, 0.4)]), "#f4efcf"); })]), "#245223~", 0.1);
const cactusTop: Painter = (size) => lay(size, false, CACTUS[0], [part(slab(0.4, 0.4, 15.6, 15.6, 2), CACTUS, { shade: 0.7, edge: 0.44 }), part(slab(3, 3, 13, 13, 2.4), stepped(CACTUS, 0.1), { shade: 0.6, edge: 0.36, marks: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => { const a = (i / 8) * Math.PI * 2; return mark(stroke(8 + Math.cos(a) * 1.8, 8 + Math.sin(a) * 1.8, 8 + Math.cos(a) * 4.6, 8 + Math.sin(a) * 4.6, 0.2), CACTUS[0]); }) }), part(oval(8, 8, 1.5, 1.5), stepped(CACTUS, 0.28), { shade: 0.4, edge: 0.3 })], "#245223~", 0.18);
const GOURD: Tones = ["#a8520f", "#e08224", "#f19c40", "#ffc27a"];
const ribs = (): Part[] => [0, 1, 2, 3].map((i) => part(blob([[i * 4 + 0.7, -0.6, 1], [i * 4 + 3.3, -0.6, 1], [i * 4 + 3.95, 5], [i * 4 + 3.95, 11], [i * 4 + 3.3, 16.6, 1], [i * 4 + 0.7, 16.6, 1], [i * 4 + 0.05, 11], [i * 4 + 0.05, 5]]), stepped(GOURD, i % 2 ? 0 : 0.05), { shade: 0.8, edge: 0.42, marks: [mark(stroke(i * 4 + 1.3, 3.4, i * 4 + 1.2, 8.4, 0.24, 0.1), GOURD[2])] }));
const pumpkinSide: Painter = (size) => lay(size, true, "#8a400b", ribs(), "#8a400b", 0.12);
const GLOW: Tones = ["#ef8f2a*9", "#ffc445*9", "#ffdc78*9", "#fff0a4*9"], mirrored = (s: Shape): Shape => ({ box: [16 - s.box[2], s.box[1], 16 - s.box[0], s.box[3]], deep: (x, y) => s.deep(16 - x, y) });
/** The face of a jack-o'-lantern: eyes that laugh, a small nose, and a grin with a tooth left standing on each side. Its rim is the cut flesh. */
const jackFace: Painter = (size) => {
  const eye = blob([[1.9, 5.1, 1], [2.1, 2.7], [4.3, 0.9], [6.4, 2.3], [7.1, 5.1, 1], [5.9, 4], [4.2, 3.9]]), nose = cut([[8, 5.7], [9.4, 8], [6.6, 8]]), tooth = box(4.8, 7, 6.1, 10.7);
  const grin = less(less(blob([[0.9, 6.7, 1], [2.6, 8.9], [5.6, 9.6], [8, 9.3], [10.4, 9.6], [13.4, 8.9], [15.1, 6.7, 1], [14, 10.5], [11.4, 12.8], [8, 13.6], [4.6, 12.8], [2, 10.5]]), tooth), mirrored(tooth));
  return lay(size, true, "#8a400b", [...ribs(), ...[eye, mirrored(eye), nose, grin].flatMap((s) => [flat(within(s, -0.5), "#8a4414"), part(s, GLOW, { shade: 0.5, edge: 0.3 })])], "#8a400b", 0.14);
};
const pumpkinTop: Painter = (size) => {
  const wedge = (i: number): Part => { const a = (i / 8) * Math.PI * 2 + 0.39, p = (f: number, o: number): readonly [number, number] => [8 + Math.cos(a + o) * f, 8 + Math.sin(a + o) * f]; return part(both(cut([p(1, -0.3), p(13, -0.37), p(13, 0.37), p(1, 0.3)]), slab(0.3, 0.3, 15.7, 15.7, 1.6)), stepped(GOURD, i % 2 ? 0 : 0.06), { shade: 0.6, edge: 0.4 }); };
  return lay(size, false, "#8a400b", [...[0, 1, 2, 3, 4, 5, 6, 7].map(wedge), part(blob([[6, 6.4], [8, 5.8], [10.2, 6.4], [10.6, 8.4], [9.6, 10.2], [7.2, 10.3], [5.6, 8.8]]), ["#4b6426", "#6f8c3a", "#8daa52", "#b4cc7c"], { shade: 0.7, edge: 0.4, marks: [mark(oval(8.1, 8, 1, 0.9), "#4b6426")] })], "#8a400b", 0.14);
};
const birchBark: Painter = (size) => {
  const c = new Canvas(size, true, "#e9e6dd");
  for (let n = 0; n < 9; n++) { const x = some(n, 61, 0, 16), y = n * 1.8, w = some(n, 62, 1.6, 3.2); c.lay(oval(x, y, w, some(n, 63, 0.5, 0.95)), n % 3 ? "#d5d0c4" : "#f7f5ee"); }
  for (const [x, y, w, h] of [[3.4, 2.4, 2.1, 0.62], [11.6, 4.8, 1.5, 0.5], [6.8, 7.8, 1.3, 0.46], [14.4, 9.4, 1.9, 0.6], [2.2, 11.4, 1.4, 0.48], [9.8, 12.8, 2.2, 0.66], [15, 15.2, 1.1, 0.4]] as const) { c.lay(oval(x, y, w + 0.32, h + 0.26), "#a9a498"); c.lay(stroke(x - w, y, x + w, y, h, 0.12, 0.2, 0.2), "#3b3632"); }
  return c.bytes();
};

const door = (wood: "oak" | "birch" | "spruce", half: 0 | 1): Painter => (size) => lay(size, false, undefined, [flat(box(-1, -1 - half * 16, 17, 33 - half * 16), INK), ...movedParts(doorOf(wood), 1, 0, -16 * half)].map((p, i) => (i ? p : { ...p, shape: wood === "spruce" ? p.shape : holed(wood, half, p.shape) })));
/** The dark ground behind a door has its windows too. */
const holed = (wood: "oak" | "birch", half: 0 | 1, s: Shape): Shape => (half ? s : (wood === "oak" ? [[3, 3, 7, 7.2], [9, 3, 13, 7.2], [3, 8.8, 7, 13], [9, 8.8, 13, 13]] : [[3, 3, 13, 6.4]]).reduce((o, [a, b, c, d]) => less(o, box(a + SEAM, b + SEAM, c - SEAM, d - SEAM)), s));
// ---- Nine pieces to a block, and trapdoors -----------------------------------------------------------------------
const BULLION: Record<"iron" | "copper" | "gold", readonly [seam: string, tones: Tones]> = {
  iron: ["#74787e", ["#a4a8ad", "#cfd2d5", "#e6e8ea", "#ffffff"]], copper: ["#6d3524", ["#a0543a", "#cb7550", "#e39a74", "#fbd9bc"]], gold: ["#8c5c0c", ["#c48d1c", "#efc63a", "#fbe26b", "#fff9cc"]],
};
/** Three courses of bars, each with its joint somewhere else, and a streak of light over every one. */
const bars = (metal: keyof typeof BULLION): Painter => (size) => { const [seam, tones] = BULLION[metal]; return lay(size, true, seam, [[0.1, 4.2, 10.1], [5, 9.2, 4.6], [10, 15.2, 12.6]].map(([y0, y1, x]) => part(slab(x - 15.75, y0, x - 0.25, y1, 0.55), tones, { shade: 0.75, edge: 0.44, marks: [mark(cut([[x - 9.4, y0], [x - 7.9, y0], [x - 9.6, y1], [x - 11.1, y1]]), tones[2]), mark(cut([[x - 7.3, y0], [x - 6.8, y0], [x - 8.5, y1], [x - 9, y1]]), tones[2])] })), seam, 0.14); };
const GEM: Tones = ["#3fa9b0", "#74d9d9", "#a9f0ec", "#e2fdfb"];
/** Stones cut to points, one beside the other: four facets around a small flat top. */
const gems: Painter = (size) => lay(size, true, "#2f8f96", [[4, 0], [12, 0], [0, 4], [8, 4], [4, 8], [12, 8], [0, 12], [8, 12]].map(([x, y]) => part(cut([[x, y - 3.85], [x + 3.85, y], [x, y + 3.85], [x - 3.85, y]]), GEM, { shade: 0, edge: 0.3, marks: [
  mark(cut([[x, y], [x + 4, y], [x, y + 4]]), "#4dbfc4"), mark(cut([[x, y], [x - 4, y], [x, y - 4]]), GEM[2]), mark(cut([[x, y - 1.7], [x + 1.7, y], [x, y + 1.7], [x - 1.7, y]]), "#c4f6f2"),
] })), "#2f8f96", 0.12);
/** Lumps of coal pressed until no gap is left. */
const pressed: Painter = (size) => lay(size, true, "#0a0a0d", stones(COBBLES, 0.4).map((s, n) => { const [x, y] = COBBLES[n]; return part(s, ["#17171b", n % 3 ? "#28282e" : "#313138", "#414149", "#66677a"], { shade: 0.9, edge: 0.4, marks: [mark(cut([[x - 1.2, y - 1], [x + 0.9, y - 1.3], [x + 0.2, y + 0.5]]), "#44454f")] }); }), "#0a0a0d", 0.12);
const LEAF: Record<"oak" | "birch" | "spruce", Tones> = { oak: ["#77572f", "#a37b46", "#bd945b", "#d8b37c"], birch: ["#ab9763", "#cdba87", "#dfd0a3", "#f6eac8"], spruce: ["#442f1a", "#6b4c2c", "#83623c", "#a37e50"] };
/** The leaf of a trapdoor with its hinges at the upper edge and the ring at the lower one: slits in oak, slats in birch, straps on spruce. */
const hatch = (wood: "oak" | "birch" | "spruce"): Painter => (size) => {
  const m = LEAF[wood], holes = wood === "oak" ? [[4, 6, 6, 9], [10, 6, 12, 9]] : wood === "birch" ? [3, 7, 11].map((y) => [3, y, 13, y + 2]) : [], open = (s: Shape, by = 0): Shape => holes.reduce((o, [a, b, c, d]) => less(o, box(a + by, b + by, c - by, d - by)), s), e = { shade: 0.5, edge: 0.34 };
  const boards = wood === "oak" ? [[0.3, 0.4, 15.7, 5], [0.3, 5.3, 15.7, 9.7], [0.3, 10, 15.7, 15.7]] : wood === "birch" ? [[0.3, 0.4, 2.8, 15.7], [13.2, 0.4, 15.7, 15.7], [3, 0.4, 13, 3], [3, 5, 13, 7], [3, 9, 13, 11], [3, 13, 13, 15.7]] : [0, 1, 2, 3].map((i) => [i * 4 + 0.2, 0.4, i * 4 + 3.8, 15.7]);
  const iron = wood === "spruce" ? [3.9, 10.9].map((y) => part(slab(-0.2, y - 1, 16.2, y + 1, 0.2), IRON, { ...e, marks: [2.4, 8, 13.6].map((x) => mark(oval(x, y, 0.45, 0.45), IRON[0])) })) : [], y = wood === "spruce" ? 13.4 : 13.3;
  return lay(size, false, undefined, [flat(open(box(-1, -1, 17, 17), SEAM), INK), ...boards.map(([a, b, c, d]) => part(open(slab(a, b, c, d, 0.3)), m, { ...e, marks: [mark(open(d - b > c - a ? stroke((a + c) / 2, b + 2, (a + c) / 2 + 0.2, d - 2, 0.15) : stroke(a + 2, (b + d) / 2, c - 3, (b + d) / 2 + 0.1, 0.15)), m[0])] })), ...iron,
    ...[2.9, 12.1].map((x) => part(slab(x - 1.2, -0.3, x + 1.2, 2.4, 0.4), IRON, e)), part(less(oval(8, y, 1.7, 1.6), oval(8, y + 0.1, 0.8, 0.75)), IRON, { shade: 0.35, edge: 0.28 })]);
};

const mean = (t: Tile): string => { let n = 0; const s: RGB = [0, 0, 0]; for (let i = 0; i < t.alpha.length; i++) { n++; for (let c = 0; c < 3; c++) s[c] += t.rgb[i * 3 + c]; } return write([s[0] / n, s[1] / n, s[2] / n]); };

export const BUILT: Record<string, Painter> = {
  cobblestone: cobble(false), mossy_cobblestone: cobble(true), stone_bricks: stoneBricks(false), mossy_stone_bricks: stoneBricks(true), bricks,
  farmland_dry: (n) => field(mean(tileOf("farmland_dry")))(n), farmland_wet: (n) => field(mean(tileOf("farmland_wet")))(n),
  ...Object.fromEntries((["oak", "birch", "spruce"] as const).flatMap((w) => [[`${w}_door_top`, door(w, 0)], [`${w}_door_foot`, door(w, 1)]])),
  table_top: tableTop, table_front: tableFront, table_side: tableSide,
  furnace_side: furnaceSide, furnace_top: furnaceTop, furnace_front: furnaceFront(false), furnace_lit: furnaceFront(true),
  chest_side: (n) => lay(n, false, CHEST_FRAME[0], chestSide()), chest_front: (n) => lay(n, false, CHEST_FRAME[0], [...chestSide(), clasp()]), chest_top: chestTop,
  bed_head: bedHead, bed_foot: bedFoot,
  bed_side_head: bedSide([spread(10.6, 19), part(slab(0.9, 6.4, 8.6, 11.1, 1), LINEN, { shade: 0.7, edge: 0.34 }), part(slab(8, 6, 11.4, 11.3, 0.5), SHEET, { shade: 0.6, edge: 0.36 })], [0.3]), bed_side_foot: bedSide([spread(-4, 15.2)], [12.7]),
  bed_end_head: bedSide([part(box(0.4, 6.4, 15.6, 11), WOOD, { shade: 0.6, edge: 0.38, marks: [mark(box(0, 8.8, 16, 9.05), WOOD[0])] })], [0.3, 12.7]), bed_end_foot: bedSide([spread(0.8, 15.2)], [0.3, 12.7]),
  bookshelf, flag_cloth: flag, iron: plate,
  ...Object.fromEntries(["white", "red", "yellow", "green", "blue"].map((c) => [`${c}_wool`, (n: number) => flannel(mean(tileOf(`${c}_wool`)))(n)])),
  lantern, lantern_hanging: lanternUp, lantern_top: lanternTop, keg_side: kegSide, keg_top: kegTop,
  brazier_side: brazierSide, brazier_lit: brazierTop(true), brazier_cold: brazierTop(false),
  waylamp_dark: waylamp("dark"), waylamp_lit: waylamp("lit"), waylamp_dark_top: waylampTop("dark"), waylamp_lit_top: waylampTop("lit"),
  cactus_side: cactusSide, cactus_top: cactusTop, pumpkin_side: pumpkinSide, pumpkin_top: pumpkinTop, jack_face: jackFace,
  iron_block: bars("iron"), copper_block: bars("copper"), gold_block: bars("gold"), diamond_block: gems, coal_block: pressed, oak_trapdoor: hatch("oak"), birch_trapdoor: hatch("birch"), spruce_trapdoor: hatch("spruce"), birch_bark: birchBark,
  ...Object.fromEntries(["short_grass", "fern", "dandelion", "poppy", "cornflower", "red_mushroom", "brown_mushroom", "dead_bush", "oak_sapling", "birch_sapling", "spruce_sapling", "lily_pad", "berry_bush_0", "berry_bush_1", "berry_bush_2", "berry_bush_3", "carrots_0", "carrots_1", "carrots_2", "carrots_3"].map((n) => [n, named(n)])),
  // These run on into the cell above and below.
  sugar_cane: planted(() => canes(-2, 18)), vines: planted(() => strands(true)), ladder: planted(() => rungs(-2, 18)), iron_bars: planted(() => grate(-2, 18, 2)),
};
