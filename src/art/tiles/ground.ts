/** Ground: what one walks on. Calm speckle in four to six close tones; a mark only where it tells something. */
import { rnd } from "../noise";
import { deal, draw, each, evened, fill, grain, ink, packed, put, scatter, shade, speckle, strewn, take, type Tile } from "./tile";

export const GRASS = ["#567f35~", "#628d3c~", "#6d9a44~", "#79a64d~", "#88b45a~"] as const;
export const DIRT = ["#604430", "#6e4f38", "#7b5a41", "#88664b", "#967457"] as const;
const SNOW = ["#e4ecf2", "#ecf2f6", "#f4f8fb", "#fcfdfe"] as const;

export const dirt = (): Tile => scatter(
  speckle(11, DIRT.slice(0, 4), [13, 30, 37, 20], 1, 1, 0.5), 12, 9,
  [["a"], ["a"], ["ab"], ["p"], ["pq"], ["a", "b"]], { a: DIRT[4], b: DIRT[3], p: "#8d8073^7", q: "#75685c^6" }, 1);

export const grassTop = (): Tile => deal(grain(21, 1, 1, 0.55), GRASS, [9, 25, 34, 23, 9]);

/** Grass that hangs over earth: a solid band, then tongues of one to three texels, each with its shadow on the soil. */
const HANG = [3, 4, 4, 3, 5, 4, 3, 3, 4, 6, 4, 3, 4, 5, 3, 4];
function capped(under: Tile, top: Tile, hang: readonly number[], shadow: number, lip?: string): Tile {
  return each(under, (x, y, i, out) => {
    if (y < hang[x]) { take(out, i, top); out.high[i] = 215; if (y === hang[x] - 1) shade(out, i, 0.87); else if (y === 0 && lip) put(out, i, ink(lip), 230); }
    else if (y === hang[x]) shade(out, i, shadow);
  });
}
export const grassSide = (): Tile => capped(dirt(), grassTop(), HANG, 0.78);

export const coarseDirt = (): Tile => scatter(speckle(31, ["#5e4432", "#6d5140", "#7c604b", "#8c705a"], [16, 32, 34, 18], 1, 1, 0.6), 32, 15,
  [["pq", "qr"], ["p"], ["pq"], ["p", "q"], ["r"]], { p: "#a5968a^8", q: "#8a7b6e^7", r: "#6b5d52^4" }, 1);

/** Litter of needles: rust and straw crossed over dark soil. */
export const litterTop = (): Tile => {
  const run = scatter(speckle(41, ["#4c3626", "#573e2a", "#634730", "#6f5136"], [18, 34, 32, 16], 1, 1, 0.6), 43, 14, [["ab"], ["a", "b"], ["ba"]], { a: "#8f6536", b: "#7a5630" }, 1);
  return scatter(run, 47, 13, [["a.", ".b"], [".a", "b."], ["ab"], ["c"]], { a: "#a77a44", b: "#8c6537", c: "#b98d55" }, 1);
};
export const litterSide = (): Tile => capped(dirt(), litterTop(), [2, 3, 3, 2, 3, 4, 3, 2, 2, 3, 4, 3, 2, 3, 3, 2], 0.8);

export const snow = (): Tile => speckle(51, SNOW, [7, 26, 45, 22], 2, 1, 0.3);
export const snowySide = (): Tile => capped(dirt(), snow(), [4, 5, 5, 4, 4, 5, 6, 5, 4, 4, 5, 5, 4, 3, 4, 5], 0.76, "#ffffff");
export const ice = (): Tile => draw(`
  ................ .....a.......... ......a......... .......a........ ........b....... ................
  ..a............. ...a............ ....b........... ................ ............a... .............a..
  ..............b. ................ .......a........ ........b.......`, { a: "#d6ecfa", b: "#bfdff5" }, speckle(56, ["#8fbde6", "#98c5ea", "#a2cdef", "#aed5f2"], [14, 36, 36, 14], 3, 2, 0.15));

export const sand = (): Tile => speckle(61, ["#cdbd88", "#d7c893", "#dfd19e", "#e8dcae"], [10, 34, 38, 18], 1, 1, 0.6);
export const redSand = (): Tile => speckle(62, ["#a55c32", "#b06639", "#ba7143", "#c57e4f"], [10, 34, 38, 18], 1, 1, 0.6);

/** Small stones, packed. Most are grey, one in five leans to brown; the light falls from the upper left on each. */
export const gravel = (): Tile => {
  const p = packed(strewn(79, 26, 2.9), 0.28, 1), hues = ["#807d7b", "#8b8886", "#767371", "#94918e", "#837a73", "#7d7a78", "#8a837d"].map(ink);
  return evened(each(fill("#625f5d"), (_x, _y, i, out) => { if (p.gap[i]) { out.high[i] = 30; return; } put(out, i, hues[p.own[i] % hues.length], 120 + p.lit[i] * 60); shade(out, i, 1 + p.lit[i] * 0.13); }));
};
export const clay = (): Tile => speckle(81, ["#969daa", "#9fa6b3", "#a7aebb", "#b0b7c3"], [12, 36, 38, 14], 2, 1, 0.3);
export const mud = (): Tile => scatter(speckle(91, ["#352c2a", "#3e3431", "#473c38", "#524641"], [18, 36, 32, 14], 2, 1, 0.35), 92, 6, [["ab"], ["a"]], { a: "#6b5d57^3", b: "#5c4f4a^3" }, 1);

/** Tilled earth: ridges that run across the tile, four to a block. */
function furrows(tones: readonly string[]): Tile {
  const base = speckle(101, tones, [22, 34, 30, 14], 2, 0, 0.5);
  return each(base, (x, y, i, out) => { const k = y % 4, w = rnd(x >> 1, y >> 2, 102) > 0.8 ? 1 : 0; shade(out, i, [1.13, 1.02, 0.86, 0.68][Math.min(3, k + (k === 1 ? w : 0))]); out.high[i] = [220, 170, 90, 30][k]; });
}
export const farmlandDry = (): Tile => furrows(DIRT.slice(0, 4));
export const farmlandWet = (): Tile => furrows(["#38261b", "#432e21", "#4d3627", "#58402f"]);

/** Dry reeds, bound: for thatch and hay. */
export const straw = (seed: number, tones: readonly string[]): Tile => deal(grain(seed, 0, 3, 0.25), tones, [14, 30, 36, 20]);
