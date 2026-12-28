/** Armor of the Pixel look: a second set of boxes a little larger than the body's, with our own drawings of 64 x 64 texels on them. */
import { STUFF } from "../../art/tiles/items";
import { DRAWN, Suit, type V3 } from "./smith";
import { MADE } from "./worn";

/** Edge of a texel on a body: 32 of them are 1.8 m. */
const PX = 1.8 / 32, SHEET = 64;
/** The drawing is read a hair inside its edge, or a line of the texels beside it would show. */
const HAIR = 0.02;
interface Part { at: readonly [number, number]; size: readonly [number, number, number]; mid: V3; bone: string; grow: number; piece: number; art: string }
const both = (p: Omit<Part, "bone"> & { bone: string }): Part[] => ["L", "R"].map((s) => ({ ...p, mid: [s === "L" ? p.mid[0] : -p.mid[0], p.mid[1], p.mid[2]], bone: p.bone + s }));
const PARTS: readonly Part[] = [
  { at: [0, 0], size: [8, 8, 8], mid: [0, 28, 0], bone: "head", grow: 0.95, piece: 0, art: "helmet" },
  { at: [16, 16], size: [8, 12, 4], mid: [0, 18, 0], bone: "spine2", grow: 0.92, piece: 1, art: "chest" },
  ...both({ at: [40, 16], size: [4, 12, 4], mid: [6, 18, 0], bone: "arm", grow: 0.8, piece: 1, art: "arm" }),
  { at: [16, 32], size: [8, 12, 4], mid: [0, 18, 0], bone: "spine2", grow: 0.55, piece: 2, art: "waist" },
  ...both({ at: [0, 32], size: [4, 12, 4], mid: [2, 6, 0], bone: "upLeg", grow: 0.5, piece: 2, art: "leg" }),
  ...both({ at: [0, 16], size: [4, 12, 4], mid: [2, 6, 0], bone: "upLeg", grow: 0.85, piece: 3, art: "boot" }),
];
type Side = "top" | "bottom" | "right" | "front" | "left" | "back";
/** The six sides of a box on the drawing. */
const sides = ([u, v]: readonly [number, number], [w, h, d]: readonly [number, number, number]): Record<Side, readonly [number, number, number, number]> => ({ top: [u + d, v, w, d], bottom: [u + d + w, v, w, d], right: [u, v + d, d, h], front: [u + d, v + d, w, h], left: [u + d + w, v + d, d, h], back: [u + 2 * d + w, v + d, w, h] });

export function classicSuit(suit: Suit): void {
  for (const p of PARTS) {
    suit.piece = p.piece;
    const [w, h, d] = p.size.map((s) => s / 2 + p.grow) as V3, map = sides(p.at, p.size), arm = p.bone.startsWith("arm") ? Math.sign(p.mid[0]) : 0;
    const faces: Record<Side, readonly [V3, V3, V3, V3, V3]> = {
      front: [[-w, h, d], [w, h, d], [w, -h, d], [-w, -h, d], [0, 0, 1]], back: [[w, h, -d], [-w, h, -d], [-w, -h, -d], [w, -h, -d], [0, 0, -1]], left: [[w, h, d], [w, h, -d], [w, -h, -d], [w, -h, d], [1, 0, 0]],
      right: [[-w, h, -d], [-w, h, d], [-w, -h, d], [-w, -h, -d], [-1, 0, 0]], top: [[-w, h, -d], [w, h, -d], [w, h, d], [-w, h, d], [0, 1, 0]], bottom: [[-w, -h, d], [w, -h, d], [w, -h, -d], [-w, -h, -d], [0, -1, 0]],
    };
    // At rest the arms are stretched out: a quarter turn about the shoulder.
    const lay = ([x, y, z]: V3, turnOnly = false): V3 => { if (!arm) return turnOnly ? [x, y, z] : [x + p.mid[0], y + p.mid[1], z + p.mid[2]]; const Y = turnOnly ? y : y + p.mid[1] - 22; return [-Y * arm + (turnOnly ? 0 : p.mid[0]), x * arm + (turnOnly ? 0 : 22), z]; };
    for (const [side, f] of Object.entries(faces) as [Side, (typeof faces)[Side]][]) {
      const [U, V, W, H] = map[side], first = suit.corners;
      for (let k = 0; k < 4; k++) { const at = suit.corner(lay(f[k] as V3).map((q) => q * PX) as V3, lay(f[4] as V3, true), () => [[p.bone, 1]], DRAWN, 1); suit.kind[at * 4 + 2] = U + (k === 1 || k === 2 ? W - HAIR : HAIR); suit.kind[at * 4 + 3] = V + (k > 1 ? H - HAIR : HAIR); }
      for (const far of [false, true]) { suit.coarse = far; suit.triangle(first, first + 2, first + 1); suit.triangle(first, first + 3, first + 2); }
    }
  }
  suit.coarse = false;
}

/** Letters are the five tones of a stuff, from rim to glint; `s` is a strap, `.` nothing. */
const ART: Record<string, Partial<Record<Side, readonly string[]>>> = {
  helmet: {
    front: ["llwwllmm", "lwllmmmm", "oddddddo", "m......d", "m......d", "md....dd", "mo....od", "o......o"], back: ["mmmmmmmm", "mmllmmmm", "mlmmmmmd", "odddwddo", "mmmmmmmd", "mmmmmmdd", "dmmmmddd", "oooooooo"],
    left: ["llllmmmm", "llmmmmmm", "oddddddo", "llmmmmmd", "lmmmmmmd", "mmmddmdd", "mdo..odd", "oo....oo"], right: ["mmmmllll", "mmmmmmll", "oddddddo", "dmmmmmll", "dmmmmmml", "ddmddmmm", "ddo..odm", "oo....oo"],
    top: ["mmmwlmmm", "mmmwlmmm", "llmwlmll", "llmwlmll", "llmwlmll", "llmwlmll", "llmwlmll", "llmwlmmm"],
  },
  chest: {
    front: ["ll....mm", "llo..omd", "lwlllmmd", "llwlmmmd", "lllmmmmd", "mllmmmdd", "mmmmmmdd", "odddddoo", "mlmmmmdd", "odddddoo", "........", "........"], back: ["mm....mm", "mmo..omd", "mmmldmmd", "mmmldmmd", "mmmldmmd", "mmmldmdd", "mmmldmdd", "odddddoo", "mmmmmmdd", "odddddoo", "........", "........"],
    left: ["....", "....", "....", "smms", "mmmd", "mmmd", "mmdd", "s..s", "mmmd", "oddo", "....", "...."], right: ["....", "....", "....", "smms", "dmmm", "dmmm", "ddmm", "s..s", "dmmm", "oddo", "....", "...."],
    top: ["ll....mm", "ll....mm", "ll....mm", "ll....mm"],
  },
  arm: {
    front: ["llmm", "lmmm", "mmmd", "oddo", "mmmd", "oddo", "....", "lmmd", "mmmd", "oddo", "....", "...."], back: ["mmmm", "mmmm", "dmmm", "oddo", "dmmm", "oddo", "....", "mmmm", "dmmm", "oddo", "....", "...."],
    left: ["llwl", "lllm", "mmmm", "oddo", "mmmm", "oddo", "....", "llmm", "mmmm", "oddo", "....", "...."], right: ["lwll", "mlll", "mmmm", "oddo", "mmmm", "oddo", "....", "mmll", "mmmm", "oddo", "....", "...."], top: ["llll", "lwwl", "llll", "mmmm"],
  },
  waist: {
    front: ["........", "........", "........", "........", "........", "........", "........", "........", "ssswwsss", "lmmoommd", "mmmoommd", "oddoodoo"], back: ["........", "........", "........", "........", "........", "........", "........", "........", "ssssssss", "mmmoommd", "mmmoommd", "oddoodoo"],
    left: ["....", "....", "....", "....", "....", "....", "....", "....", "ssss", "lmmd", "mmmd", "oddo"], right: ["....", "....", "....", "....", "....", "....", "....", "....", "ssss", "dmml", "dmmm", "oddo"],
  },
  leg: {
    front: ["lmmd", "lmmd", "mmmd", "oddo", "lwlm", "llmm", "oddo", "mmmd", "mmmd", "mmdd", "....", "...."], back: ["mmmd", "mmmd", "mmmd", "oddo", "s..s", "s..s", "oddo", "mmmd", "mmmd", "dddd", "....", "...."],
    left: ["llmm", "lmmm", "mmmd", "oddo", "llmm", "mmmd", "oddo", "mmmd", "mmmd", "mmdd", "....", "...."], right: ["mmll", "mmml", "dmmm", "oddo", "mmll", "dmmm", "oddo", "dmmm", "dmmm", "ddmm", "....", "...."],
  },
  boot: {
    front: ["....", "....", "....", "....", "....", "....", "oooo", "llmm", "lmmd", "mmmd", "lllm", "oooo"], back: ["....", "....", "....", "....", "....", "....", "oooo", "mmmd", "mmmd", "mmmd", "mmmd", "oooo"],
    left: ["....", "....", "....", "....", "....", "....", "oooo", "llmm", "lmmd", "mmmd", "llmm", "oooo"], right: ["....", "....", "....", "....", "....", "....", "oooo", "mmll", "dmml", "dmmm", "mmll", "oooo"], bottom: ["oooo", "oddo", "oddo", "oooo"],
  },
};
/** All four stuffs under each other: 64 x 256 texels, four bytes each. */
export function classicSheet(): { data: Uint8Array<ArrayBuffer>; width: number; height: number } {
  const data = new Uint8Array(new ArrayBuffer(SHEET * SHEET * MADE.length * 4)), hex = (s: string): number[] => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  MADE.forEach((made, m) => {
    const tones = STUFF[made], ink: Record<string, number[]> = { o: hex(tones[0]), d: hex(tones[1]), m: hex(tones[2]), l: hex(tones[3]), w: hex(tones[4]), s: hex(made === "leather" ? "#3a2114" : "#5a3a24") };
    for (const p of PARTS) for (const [side, rows] of Object.entries(ART[p.art]) as [Side, readonly string[]][]) {
      const [U, V, W, H] = sides(p.at, p.size)[side];
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = ink[rows[y]?.[x] ?? "."]; if (c) data.set([...c, 255], ((m * SHEET + V + y) * SHEET + U + x) * 4); }
    }
  });
  return { data, width: SHEET, height: SHEET * MADE.length };
}
