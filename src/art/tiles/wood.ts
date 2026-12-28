/** The three woods: oak, birch and spruce, from the bark to the door. */
import { rnd } from "../noise";
import { deal, draw, each, fill, grain, ink, put, quarter, ranks, shade, take, type Tile } from "./tile";

export type Wood = "oak" | "birch" | "spruce";
export const WOODS: readonly Wood[] = ["oak", "birch", "spruce"];
/** Joint, then dark, plain and light grain of a board, and the pale streak. */
export const BOARD: Record<Wood, readonly [string, string, string, string, string]> = {
  oak: ["#6d5431", "#8d6f41", "#9f7f4d", "#ae8d59", "#bb9b67"],
  birch: ["#978659", "#b9a873", "#c9b984", "#d5c794", "#e0d4a6"],
  spruce: ["#3d2a17", "#573e24", "#694c2e", "#785938", "#866643"],
};
const BARK: Record<Wood, readonly [string, string, string, string]> = {
  oak: ["#3e301e", "#54422a", "#685337", "#7c6545"], birch: ["#b4b1a6", "#cfccc3", "#dedcd5", "#eceae4"], spruce: ["#231810", "#34251a", "#453122", "#573f2c"],
};

/** Bark in long plates: dark clefts that wander one texel to the side now and then, a lit left edge on every plate. */
function plates(tones: readonly string[], clefts: readonly number[], seed: number): Tile {
  const base = deal(grain(seed, 0, 3, 0.3), tones.slice(1), [32, 42, 26]), dark = ink(tones[0]);
  return each(base, (x, y, i, out) => {
    for (let c = 0; c < clefts.length; c++) {
      // Each cleft leans aside in a stretch of its own and is closed for a few texels, so no line runs through a whole trunk.
      const aside = (y + c * 5) % 16 < 6 ? 1 : 0, at = (clefts[c] + aside) % 16, shut = (y + c * 7) % 16 < 3;
      if (x === at && !shut) { put(out, i, dark, 25); return; }
      if (x === (at + 1) % 16 && !shut) { shade(out, i, 1.12); out.high[i] = 210; }
      if (x === (at + 15) % 16) shade(out, i, 0.9);
    }
  });
}
export function bark(wood: Wood): Tile {
  if (wood === "oak") return plates(BARK.oak, [1, 5, 8, 12], 401);
  // Spruce comes off in scales: short clefts, close together.
  if (wood === "spruce") return each(deal(grain(411, 0, 2, 0.45), BARK.spruce, [20, 34, 30, 16]), (x, y, i, out) => { const row = Math.floor((y + (x >> 2) * 3) / 4), foot = (y + (x >> 2) * 3) % 4 === 3; if (foot || (x % 4 === 3 && rnd(x >> 2, row % 4, 412) > 0.35)) { shade(out, i, 0.72); out.high[i] = 40; } });
  return draw(`
    ................ ..mmmm.......... ..nm............ ..........mmn... ................ ................ mmm...........nm ................
    .....nmmm....... .......n........ ................ ............mm.. ..n..........n.. .mmm............ ................ ........mmmm....`,
    { m: "#3a3631^2", n: "#6e6a62^4" }, deal(grain(421, 2, 1, 0.3), BARK.birch, [10, 28, 38, 24]));
}
/** The cut end: a rim of bark and rings that are never quite round. */
export function rings(wood: Wood): Tile {
  const b = BOARD[wood], base = fill(b[2]), rim = bark(wood), wobble = grain(431, 2, 2, 0.1), light = ink(b[4]), dark = ink(b[1]), plain = ink(b[3]);
  return each(base, (x, y, i, out) => {
    const dx = Math.abs(x - 7.5), dy = Math.abs(y - 7.5), d = (dx ** 3.4 + dy ** 3.4) ** (1 / 3.4) + (wobble[i] - 0.5) * 0.9;
    if (x === 0 || y === 0 || x === 15 || y === 15) { take(out, i, rim); out.high[i] = 90; return; }
    if (d < 0.9) { put(out, i, dark, 110); return; }
    const k = Math.floor(d + 0.4) % 2;
    put(out, i, k ? plain : d > 5.9 ? plain : light, 170 - (k ? 30 : 0)); if (k) shade(out, i, 0.88);
    if (d > 6.3) shade(out, i, 0.86);
  });
}
/** Four boards. Joints between them lie at the same height in every block, the butt ends do not, and each board has a tone of its own. */
export function planks(wood: Wood): Tile {
  const t = BOARD[wood], streak = deal(grain(wood === "oak" ? 441 : wood === "birch" ? 442 : 443, 4, 0, 0.12), t.slice(1), [20, 38, 30, 12]), joint = ink(t[0]), butt = [11, 3, 14, 6], tone = [1.02, 0.96, 1.04, 0.985];
  return each(streak, (x, y, i, out) => {
    const board = y >> 2, row = y & 3;
    if (row === 3) { put(out, i, joint, 25); if (rnd(x, y, 445) > 0.7) shade(out, i, 1.14); return; }
    shade(out, i, tone[board] * (row === 0 ? 1.05 : 1));
    if (x === butt[board]) { put(out, i, joint, 40); shade(out, i, 1.1); } else if (row === 1 && (x === (butt[board] + 1) % 16 || x === (butt[board] + 15) % 16)) shade(out, i, 0.8);
  });
}

const LEAF: Record<Wood, readonly [string, string, string, string]> = {
  oak: ["#31551f~", "#3f6a28~", "#4e7d33~", "#62923f~"], birch: ["#4a6b2a~", "#5e8236~", "#739944~", "#8bb057~"], spruce: ["#1f3b27~", "#2a4a30~", "#365a3a~", "#456c46~"],
};
/** Leaves with holes: clumps of light on top of shade, and the holes lie in the shade between the clumps. */
export function leaves(wood: Wood): Tile {
  const field = wood === "spruce" ? grain(453, 0, 1, 0.55) : grain(wood === "oak" ? 451 : 452, 1, 1, 0.55), order = ranks(field), t = deal(field, LEAF[wood], wood === "spruce" ? [42, 28, 20, 10] : [40, 28, 21, 11]);
  return each(t, (_x, _y, i, out) => { if (order[i] < 0.2) out.alpha[i] = 0; });
}

/** Two leaves of a door, hung on the left: a frame around panels, a handle on the right. Oak has a window, birch a light, spruce iron straps. */
const DOORS: Record<Wood, readonly [upper: string, lower: string]> = {
  oak: [`
    kddddddddddddddk
    dllllllllllllllk
    dlkkkkkkkkkkkklk
    dlk....kk....klk
    dlk....kk....klk
    dlk....kk....klk
    dlk....kk....klk
    dlkkkkkkkkkkkklk
    dlk....kk....klk
    dlk....kk....klk
    dlk....kk....klk
    dlk....kk....klk
    dlkkkkkkkkkkkklk
    dllllllllllllllk
    dmmmmmmmmmmmmihk
    dkkkkkkkkkkkkhkk`, `
    dllllllllllllihk
    dmmmmmmmmmmmmmmk
    dmkkkkkmmkkkkkmk
    dmkmmmlmmkmmmlmk
    dmkmmmlmmkmmmlmk
    dmkmmmlmmkmmmlmk
    dmkmmmlmmkmmmlmk
    dmkmmmlmmkmmmlmk
    dmkmmmlmmkmmmlmk
    dmkmmmlmmkmmmlmk
    dmkmmmlmmkmmmlmk
    dmkllllmmkllllmk
    dmmmmmmmmmmmmmmk
    dmmmmmmmmmmmmmmk
    dddddddddddddddk
    kkkkkkkkkkkkkkkk`],
  birch: [`
    kddddddddddddddk
    dllllllllllllllk
    dlkkkkkkkkkkkklk
    dlk..........klk
    dlk..........klk
    dlk..........klk
    dlkkkkkkkkkkkklk
    dllllllllllllllk
    dlkkkkkkkkkkkklk
    dlkmmmmmmmmmmllk
    dlkmmmmmmmmmmllk
    dlkmmmmmmmmmmllk
    dlkmmmmmmmmmmllk
    dlklllllllllllkk
    dmmmmmmmmmmmmihk
    dkkkkkkkkkkkkhkk`, `
    dllllllllllllihk
    dmmmmmmmmmmmmmmk
    dmkkkkkkkkkkkkmk
    dmkmmmmmmmmmmlmk
    dmkmmmmmmmmmmlmk
    dmkmmmmmmmmmmlmk
    dmkmmmmmmmmmmlmk
    dmkllllllllllmmk
    dmkkkkkkkkkkkkmk
    dmkmmmmmmmmmmlmk
    dmkmmmmmmmmmmlmk
    dmkmmmmmmmmmmlmk
    dmkllllllllllmmk
    dmmmmmmmmmmmmmmk
    dddddddddddddddk
    kkkkkkkkkkkkkkkk`],
  spruce: [`
    kddddddddddddddk
    dllkmllkmllkmllk
    dlmkmlmkmlmkmlmk
    iiiiiiiiiiiihlmk
    hhhhhhhhhhhhhmmk
    dlmkmlmkmlmkmlmk
    dlmkmmmkmlmkmmmk
    dmmkmlmkmmmkmlmk
    dlmkmlmkmlmkmlmk
    dlmkmlmkmlmkmlmk
    dmmkmlmkmlmkmmmk
    dlmkmmmkmmmkmlmk
    dlmkmlmkmlmkmlmk
    dlmkmlmkmlmkmlmk
    dmmkmlmkmlmkmihk
    dlmkmlmkmlmkmhkk`, `
    dlmkmlmkmmmkmihk
    dlmkmlmkmlmkmhmk
    dmmkmmmkmlmkmlmk
    dlmkmlmkmlmkmlmk
    dlmkmlmkmlmkmmmk
    dlmkmlmkmmmkmlmk
    dmmkmlmkmlmkmlmk
    dlmkmmmkmlmkmlmk
    dlmkmlmkmlmkmlmk
    dlmkmlmkmlmkmmmk
    iiiiiiiiiiiihlmk
    hhhhhhhhhhhhhmmk
    dlmkmlmkmlmkmlmk
    dlmkmlmkmmmkmlmk
    dddddddddddddddk
    kkkkkkkkkkkkkkkk`],
};
/** `half` 0 is the upper cell. A window is a hole; the glass in it is only a glint. */
export const door = (wood: Wood, half: 0 | 1): Tile => { const b = BOARD[wood], grainy = grain(461 + half, 0, 3, 0.4); return each(draw(DOORS[wood][half], { k: `${b[0]}^2`, d: `${b[1]}^5`, m: `${b[2]}^5`, l: `${b[4]}^7`, i: "#a9acb0^9", h: "#5b5e63^8" }), (_x, _y, i, out) => { if (out.alpha[i] && out.high[i] < 170) shade(out, i, 0.95 + grainy[i] * 0.1); }); };

/**
 * The leaf of a trapdoor, seen from above with its hinges at the upper edge and the ring to pull it by at the lower one. Oak has three
 * slits between two battens, birch is a blind of slats, spruce is solid under iron straps.
 */
const HATCHES: Record<Wood, string> = {
  oak: `
    kkiikkkkkkkkiikk
    kdhhddkddkddhhdk
    kmhhmmkmmkmmhhmk
    kllllllllllllllk
    kmmmmmmmmmmmmmmk
    kkkkkkkkkkkkkkkk
    kmmk..kmmk..kmmk
    kmmk..kmmk..kmmk
    kmmk..kmmk..kmmk
    kkkkkkkkkkkkkkkk
    kllllllllllllllk
    kmmmmmmmmmmmmmmk
    kmmmkmmiimmkmmmk
    kmmmkmihhimkmmmk
    kdddkddiiddkdddk
    kkkkkkkkkkkkkkkk`,
  birch: `
    kkiikkkkkkkkiikk
    klhhllllllllhhlk
    klmmmmmmmmmmmmdk
    klm..........mdk
    klm..........mdk
    klmllllllllllmdk
    klmddddddddddmdk
    klm..........mdk
    klm..........mdk
    klmllllllllllmdk
    klmddddddddddmdk
    klm..........mdk
    klm..........mdk
    klmmmmmiimmmmmdk
    kdddddihhidddddk
    kkkkkkkiikkkkkkk`,
  spruce: `
    kkiikkkkkkkkiikk
    klhhlmkllmkmhhmk
    klhhmmklmmkmhhmk
    iihhiiiiiiiihhii
    hhhhhhhhhhhhhhhh
    klmmlmklmmkmlmmk
    klmmlmkmmmkmlmmk
    kmmmmmklmmkmmmmk
    klmmlmklmmkmlmmk
    klmmlmklmmkmlmmk
    iiiiiiiiiiiiiiii
    hhhhhhhhhhhhhhhh
    klmmlmkiikkmlmmk
    klmmmmihhimmmmmk
    kdddddkiikkddddk
    kkkkkkkkkkkkkkkk`,
};
export const hatch = (wood: Wood): Tile => {
  const b = BOARD[wood], grainy = grain(471, 0, 3, 0.4);
  return each(draw(HATCHES[wood], { k: `${b[0]}^2`, d: `${b[1]}^4`, m: `${b[2]}^5`, l: `${b[4]}^7`, i: "#a9acb0^9", h: "#5b5e63^8" }), (_x, _y, i, out) => { if (out.alpha[i] && out.high[i] < 200) shade(out, i, 0.94 + grainy[i] * 0.12); });
};

/** A young tree of each kind. */
export const SAPLINGS: Record<Wood, string> = {
  oak: `
    ................
    ......cb........
    ....cbbab.......
    ...cbab.bcb.....
    ...bba.cbbab....
    ....a.cbba.bc...
    ..cb..bba.cbba..
    .cbbab.a..bbab..
    .bba.bba.b.aa...
    ..a...t.bba.....
    ......tta.......
    .......t........
    .......tT.......
    .......tT.......
    .......tT.......
    ......ttT.......`,
  birch: `
    ................
    .......cb.......
    ......cbba......
    .....cb.ba......
    ....cbba.cb.....
    .....a..cbba....
    ...cb..t.ba.....
    ..cbba.t...cb...
    ...ba.tt..cbba..
    ....a.st.t.ba...
    .......tt.a.....
    .......s........
    .......t........
    .......tT.......
    .......s........
    ......ttT.......`,
  spruce: `
    .......c........
    .......b........
    ......cba.......
    ......bba.......
    .....cbtba......
    ....cbbabb......
    ......bba.......
    .....cbtba......
    ....cbbtbba.....
    ...cbabtabba....
    .....cbtba......
    ....cbbtbba.....
    ...cbbatabba....
    ..cba..t..ba....
    .......T........
    ......tTT.......`,
};
export const sapling = (wood: Wood): Tile => { const l = LEAF[wood], b = BARK[wood]; return draw(SAPLINGS[wood], { a: l[1], b: l[2], c: l[3], t: wood === "birch" ? "#d8d5cc" : b[2], T: wood === "birch" ? "#aaa79c" : b[1], s: "#4a453f" }); };
/** What the end of a board shows: for the narrow sides of slabs that lie across. */
export const boardEnd = (wood: Wood): Tile => quarter(planks(wood));
