/** What people make: glass, cloth, straw, shelves, and the things of a camp. Laid stone is in rock.ts, boards are in wood.ts. */
import { rnd } from "../noise";
import { cobble } from "./rock";
import { blank, deal, draw, each, fill, grain, ink, over, put, quarter, shade, speckle, take, type Tile } from "./tile";
import { bark, planks } from "./wood";

/** Glass is its frame and two glints; the rest is air. */
const PANE = `
  ffffffffffffffff
  fg.............e
  f....gg........e
  f...gg.........e
  f..gg..........e
  f..g...........e
  f..............e
  f..............e
  f..............e
  f..............e
  f.........g....e
  f........gg....e
  f.......gg.....e
  f......gg......e
  f..............e
  feeeeeeeeeeeeeee`;
export const glass = (): Tile => draw(PANE, { f: "#d5ecf2f0^9", e: "#a9c9d4e6^8", g: "#eefafdc8^5" });
export const glassEdge = (): Tile => draw(Array.from({ length: 16 }, () => "eeeeeeffffeeeeee"), { f: "#d5ecf2f0", e: "#a9c9d4e6" });
/** Amber glass is stained all through, in quarters that differ by a breath. */
export const amberGlass = (): Tile => { const body = deal(grain(601, 3, 3, 0.1), ["#d98a1fa8", "#e39a2ca8", "#eba93aa8"], [30, 44, 26]); return draw(PANE, { f: "#a9651ff5^9", e: "#8b4f15f5^8", g: "#ffe3a0d8^6" }, body); };
export const ironBars = (): Tile => draw(Array.from({ length: 16 }, (_, y) => (y === 0 ? "hhiihhiihhiihhii" : y === 15 ? "ssssssssssssssss" : ".hs..hs..hs..hs.")), { h: "#9a9ca0^9", s: "#606266^5", i: "#b4b6ba^9" });

/** Wool: soft tufts in close tones. */
export const WOOL = {
  white: ["#d3d2cd", "#deddd9", "#e8e7e4", "#f1f1ef"], red: ["#8e2622", "#9d2e29", "#ab3731", "#b8423b"], yellow: ["#d5a322", "#dfb02d", "#e8bd3c", "#f0c94f"],
  green: ["#496b22", "#54792a", "#5f8733", "#6b953d"], blue: ["#2f4488", "#374f99", "#415aa8", "#4c67b6"],
} as const;
export type WoolColor = keyof typeof WOOL;
export const wool = (c: WoolColor): Tile => { const f = grain(611, 1, 1, 0.3), k = deal(f, WOOL[c], [16, 34, 34, 16]); return each(k, (x, y, i, out) => { if ((x + (y >> 1)) % 4 === 0 && y % 4 < 2) shade(out, i, 0.965); }); };

/** Two shelves of books, every back a colour and a height of its own. */
export function bookshelf(): Tile {
  const t = planks("oak"), backs = ["#8f2f2a", "#3d5f8c", "#4f7a3d", "#a97a2c", "#6b4685", "#7d5a3c", "#35706b", "#9c4b2e"], gap = ink("#2c2015^0");
  return each(t, (x, y, i, out) => {
    const row = y < 8 ? 0 : 1, h = y % 8;
    if (h === 0 || h === 7 || x === 0 || x === 15) { if (h === 7) shade(out, i, 0.8); out.high[i] = 220; return; }
    // Books are two texels wide, a few three, and each shelf begins elsewhere in the row.
    const n = Math.floor((x - 1 + row) / 2), low = rnd(n, row, 621), tall = low > 0.72 ? 2 : low > 0.35 ? 1 : 0, first = (x - 1 + row) % 2 === 0;
    if (h - 1 < tall || rnd(n, row, 622) > 0.93) { put(out, i, gap); return; }
    put(out, i, ink(backs[Math.floor(rnd(n, row, 623) * backs.length)]), 150); shade(out, i, first ? 1.14 : 0.86);
    if (h === 3 + (n % 2)) shade(out, i, 1.3);
  });
}
/** Straw, bound. The end shows the cut stalks. */
const STRAW = ["#a5822a", "#bb9735", "#cfac44", "#dfc05a"];
export const hayside = (): Tile => each(deal(grain(631, 0, 3, 0.3), STRAW, [18, 34, 32, 16]), (_x, y, i, out) => { if (y === 3 || y === 12) put(out, i, ink("#8c3b28^9")); else if (y === 4 || y === 13) { shade(out, i, 0.72); out.high[i] = 50; } });
export const hayTop = (): Tile => deal(grain(632, 1, 1, 0.75), ["#9c7a28", "#b69334", "#cba843", "#dcbc58"], [18, 32, 34, 16]);
/** Thatch: bundles of dry reed, four texels wide, in courses that overlap by half a bundle. A cord goes around every bundle, and each course ends in cut stalks. */
export const thatch = (): Tile => each(fill("#a39570"), (x, y, i, out) => {
  const course = y >> 3, down = y & 7, across = (x + course * 2) & 3, stalk = rnd(x, course, 641), long = rnd(x, course, 642);
  if (down === 7 && long < 0.55 || down === 6 && long < 0.2) { put(out, i, ink("#453d2b^0")); return; }
  if (down === 2) { put(out, i, ink(across === 0 ? "#43351f^5" : across === 2 ? "#75603d^8" : "#5f4d30^7")); return; }
  put(out, i, ink(["#766a4c^3", "#9f916c^6", "#b3a67f^7", "#8d805b^5"][across])); shade(out, i, (0.92 + stalk * 0.16) * (down === 0 ? 0.78 : down === 3 ? 0.88 : 1));
});
export const ladder = (): Tile => draw(`
  ..lm........lm..
  .lllllllllllllm.
  .mmmmmmmmmmmmmk.
  ..lm........lm..
  ..lm........lm..
  .lllllllllllllm.
  .mmmmmmmmmmmmmk.
  ..lm........lm..
  ..lm........lm..
  .lllllllllllllm.
  .mmmmmmmmmmmmmk.
  ..lm........lm..
  ..lm........lm..
  .lllllllllllllm.
  .mmmmmmmmmmmmmk.
  ..lm........lm..`, { l: "#b08c56^9", m: "#8a6a3c^6", k: "#654b29^3" });

// ---- The bench, the furnace and the chest ------------------------------------------------------------------------

const FRAME = { k: "#4d3a20^2", d: "#6b5230^4", m: "#86683d^6", l: "#a98a55^8" };
/** Nine fields cut into the boards, in a frame of dark wood. */
export const tableTop = (): Tile => aged(draw(`
  kddddddddddddddk
  dllllllllllllllk
  dlkkkkkkkkkkkklk
  dlkppqkppqkppqkk
  dlkppqkppqkppqkk
  dlkqqqkqqqkqqqkk
  dlkkkkkkkkkkkkkk
  dlkppqkppqkppqkk
  dlkppqkppqkppqkk
  dlkqqqkqqqkqqqkk
  dlkkkkkkkkkkkkkk
  dlkppqkppqkppqkk
  dlkppqkppqkppqkk
  dlkqqqkqqqkqqqkk
  dllkkkkkkkkkkkkk
  kkkkkkkkkkkkkkkk`, { ...FRAME, p: "#c39c62^7", q: "#a9824c^6" }), 655);
/** The sides: a panel under a thick top, with tools that hang on it. In front a saw and a hammer, elsewhere a square and a chisel. */
const benchSide = (tools: string): Tile => draw(tools, { i: "#d3d6da^9", j: "#9a9ea4^8", h: "#64686e^7", w: "#6b4a24^8", v: "#51371a^7", c: "#c2543a^8" }, aged(draw([
  "llllllllllllllll", "mmmmmmmmmmmmmmmm", "kkkkkkkkkkkkkkkk", ...Array.from({ length: 10 }, (_, y) => (y === 0 ? "ldssssssssssssdk" : "ldppppppppppppdk")), "ldnnnnnnnnnnnndk", "lddddddddddddddk", "kkkkkkkkkkkkkkkk"],
{ ...FRAME, p: "#b18d55^5", s: "#8b6a3c^5", n: "#c39f66^5" }), 656));
export const tableFront = (): Tile => benchSide(`
  ................ ................ ................ ................
  ...ww....hjjjh.. ...wv....hjiih.. ...vij.....w.... ....iij....w....
  ....ijj....w.... ....jiij...w.... .....jij...w.... .....hjh...v....
  ................ ................ ................ ................`);
export const tableSide = (): Tile => benchSide(`
  ................ ................ ................ ................
  ...i.......cw... ...i.......cw... ...i.......cw... ...i.......hj...
  ...i.......ij... ...iiiiii..ij... ...hhhhhh..ij... ............j...
  ................ ................ ................ ................`);

/** Dressed stone around a mouth with a grate; lit, the mouth glows and so does the slit above it. */
const furnaceBody = (): Tile => { const c = cobble(), rim = ink("#5b5c5f^4"); return each(c, (x, y, i, out) => { if (y === 0 || y === 15 || x === 0 || x === 15) { put(out, i, rim); shade(out, i, y === 0 ? 1.35 : x === 0 ? 1.18 : 0.9); out.high[i] = 220; } }); };
export const furnaceSide = furnaceBody;
export const furnaceTop = (): Tile => each(speckle(651, ["#6c6d6f", "#77787a", "#828385"], [28, 46, 26], 2, 1, 0.3), (x, y, i, out) => { const e = Math.min(x, y, 15 - x, 15 - y); if (e === 0) shade(out, i, 0.76); else if (e === 1 && (x === 1 || y === 1)) shade(out, i, 1.14); else if (e === 5 || (e > 5 && (x + y) % 2)) { shade(out, i, 0.7); out.high[i] = 50; } });
const MOUTH = `
  ................
  ................
  ..aaaaaaaaaaaa..
  ..akkkkkkkkkkb..
  ..aqqqqqqqqqqb..
  ..bbbbbbbbbbbb..
  ................
  ...aaaaaaaaaa...
  ..aakkkkkkkkbb..
  ..akkkkkkkkkkb..
  ..akkkkkkkkkkb..
  ..akkrkkrkkrkb..
  ..agggggggggggb.
  ..akgkkgkkgkkb..
  ..bbbbbbbbbbbb..
  ................`.replace("agggggggggggb.", "aggggggggggb..");
const FACE = { a: "#9b9c9f^9", b: "#5d5e61^6", k: "#19171a^0", q: "#262327^0", g: "#4a4a4e^5" };
export const furnaceFront = (): Tile => draw(MOUTH, { ...FACE, r: "#19171a^0" }, furnaceBody());
/** `beat` moves the flames, 0 to 3. */
export function furnaceLit(beat = 0): Tile {
  const base = draw(MOUTH, { ...FACE, k: "#5a1c08*5^0", q: "#d9641a*8^0", r: "#ffd257*9^1", g: "#8a4a22*4^5" }, furnaceBody()), hot = ["#c9420f*8^1", "#f08a1e*9^1", "#ffc845*9^2", "#fff0a8*9^2"].map(ink);
  return each(base, (x, y, i, out) => {
    if (x < 3 || x > 12 || y < 8 || y > 13 || y === 12) return;
    const tongue = 2.2 + 2.6 * Math.abs(Math.sin((x + beat * 1.7) * 1.15 + (beat % 2) * 0.8)), up = 14 - y;
    if (up <= tongue) put(out, i, hot[Math.min(3, Math.max(0, Math.round((tongue - up) * 0.95)))]);
  });
}
/** Chest: boards in a dark frame, a lid line at two thirds, and a brass clasp on the front. */
const CHEST = `
  kkkkkkkkkkkkkkkk
  kkkkkkkkkkkkkkkk
  kkddddddddddddkk
  kkmmmmmmmmmmmmkk
  kkmmmmmmmmmmmmkk
  kkddddddddddddkk
  kkkkkkkkkkkkkkkk
  kkllllllllllllkk
  kkmmmmmmmmmmmmkk
  kkmmmmmmmmmmmmkk
  kkddddddddddddkk
  kkmmmmmmmmmmmmkk
  kkmmmmmmmmmmmmkk
  kkddddddddddddkk
  kkkkkkkkkkkkkkkk
  kkkkkkkkkkkkkkkk`;
const CHEST_INK = { k: "#4a3118^3", d: "#7d5a2c^5", m: "#9b7238^6", l: "#b58a4a^7" };
const aged = (t: Tile, seed: number): Tile => { const r = grain(seed, 3, 0, 0.35); return each(t, (_x, _y, i, out) => shade(out, i, 0.93 + r[i] * 0.14)); };
export const chestSide = (): Tile => aged(draw(CHEST, CHEST_INK), 661);
export const chestFront = (): Tile => draw(`
  ................ ................ ................ ................ ................
  .......hh....... ......hiij...... ......iyyj...... ......iykj...... .......jj.......`, { h: "#f2dc8c^9", i: "#dcb851^9", y: "#c89b36^9", j: "#8f6a1e^8", k: "#2a1c0c^5" }, chestSide());
export const chestTop = (): Tile => aged(draw(["kkkkkkkkkkkkkkkk", ...Array.from({ length: 14 }, (_, y) => (y === 0 || y === 13 ? "kkkkkkkkkkkkkkkk" : y % 4 === 0 ? "kkddddddddddddkk" : y % 4 === 1 ? "kkllllllllllllkk" : "kkmmmmmmmmmmmmkk")), "kkkkkkkkkkkkkkkk"], CHEST_INK), 662);

// ---- Bed ---------------------------------------------------------------------------------------------------------
// Drawn with the head at the top of the tile. The body of a bed fills the lower nine texels of its sides.
const BED = { k: "#4b3620^3", w: "#7d6038^6", s: "#cdc8bc^7", p: "#ebe7dd^9", P: "#f8f6f0^9", r: "#9e302b^7", R: "#b33d36^8", q: "#7f221f^6", c: "#e2d6b8^8", C: "#c4b48f^7" };
export const bedHead = (): Tile => draw(`
  kwwwwwwwwwwwwwwk
  kssssssssssssssk
  kspPPPPPPPPPPpsk
  kspPPPPPPPPPPpsk
  ksppPPPPPPPPppsk
  kspppppppppppp.k
  kssppppppppppssk
  kssssssssssssssk
  kccccccccccccccC
  kccccccccccccccC
  kCCCCCCCCCCCCCCC
  kqqqqqqqqqqqqqqk
  krRRRRrRRRRRRrrk
  krRRRRRRRRRrRRrk
  krRRrRRRRRRRRRrk
  krRRRRRRRrRRRRrk`.replace("pppp.k", "ppppsk"), BED);
export const bedFoot = (): Tile => draw(`
  krRRRRRRRRRRRRrk
  krRRRRrRRRRRRRrk
  krrRRRRRRRRrRRrk
  krRRRRRRRRRRRRrk
  krRRRRRRrRRRRRrk
  krRrRRRRRRRRRRrk
  krRRRRRRRRRRrRrk
  krRRRRrRRRRRRRrk
  krRRRRRRRRRRRRrk
  krRRRRRRRrRRRRrk
  krrRRRRRRRRRRRrk
  krRRRRRRRRRRrrrk
  krrRRRrRRRRRRrrk
  kqrrrrrrrrrrrrqk
  kqqqqqqqqqqqqqqk
  kwwwwwwwwwwwwwwk`, BED);
/** Along the side: the blanket hangs over the frame, and short legs stand under it. `head` is the cell of the pillow, `flip` when the head is on the right. */
export const bedSide = (head: boolean): Tile => draw(head ? `
  ................ ................ ................ ................ ................ ................ ................
  ksssssssccCqrRRR kpppppppccCqrRRR kpppppppccCqrRrR ksssssssccCqrrrr kwwwwwwwwwwwwwww
  kwwwwwwwwwwwwwww kkkkkkkkkkkkkkkk kwwk............ kwwk............` : `
  ................ ................ ................ ................ ................ ................ ................
  RRRRrRRRRRRRRRrk RRrRRRRRRRRrRRrk RRRRRRRrRRRRRRqk rrrrrrrrrrrrrrqk wwwwwwwwwwwwwwwk
  wwwwwwwwwwwwwwwk kkkkkkkkkkkkkkkk ............kwwk ............kwwk`, BED, fill("#4b3620"));
export const bedEnd = (head: boolean): Tile => draw(`
  ................ ................ ................ ................ ................ ................ ................
  ${head ? "kwwwwwwwwwwwwwwk kwwwwwwwwwwwwwwk kwwwwwwwwwwwwwwk kwwwwwwwwwwwwwwk" : "krRRRRRRRRRRRRrk krRRRrRRRRrRRRrk krRRRRRRRRRRRRrk kqrrrrrrrrrrrrqk"} kwwwwwwwwwwwwwwk
  kwwwwwwwwwwwwwwk kkkkkkkkkkkkkkkk kwwk........kwwk kwwk........kwwk`, BED, fill("#4b3620"));

// ---- Lights ------------------------------------------------------------------------------------------------------
/** A post two texels wide and ten high; the head burns. Texels outside the post are never seen. */
export const torch = (): Tile => draw(`
  ................ ................ ................ ................ .......ff.......
  .......ff....... .......FF....... .......Ff....... .......oe.......
  .......lm....... .......lm....... .......ml....... .......lm....... .......lm....... .......mk....... .......lk.......`,
  { f: "#ffc63c*9", F: "#fff4b0*9", o: "#f08a1e*9", e: "#8a4a1c*4", l: "#a37f49", m: "#866437", k: "#644823" });
export const torchTop = (): Tile => draw(["................", "................", "................", "................", "................", "................", "................", ".......FF.......", ".......Ff......."], { f: "#ffc63c*9", F: "#fff4b0*9" });
/** Lantern: a small iron cage around a flame. It stands, or hangs on a short chain. */
export const lantern = (hangs: boolean): Tile => draw(hangs ? `
  .......hi....... .......ih....... .......hi....... ......hiih...... .....hjjjjh.....
  .....jggggj..... .....jgFFgj..... .....jFffFj..... .....jgffgj..... .....jgoogj..... .....hjjjjh..... ......hhhh......
  ................ ................ ................ ................` : `
  ................ ................ ................ ................ ................ ................ .......ii.......
  ......hiih...... .....hjjjjh..... .....jggggj..... .....jgFFgj..... .....jFffFj..... .....jgffgj..... .....jgoogj..... .....hjjjjh..... .....hhhhhh.....`,
  { h: "#3a3c42^5", i: "#7b7f88^8", j: "#565a63^7", g: "#e9a53a*7^4", f: "#ffd46a*9^5", F: "#fff6c4*9^5", o: "#f08a1e*8^4" });
export const lanternTop = (): Tile => each(draw(["................", "................", "................", "................", "................", ".....hhhhhh.....", ".....hjjjjh.....", ".....hjiijh.....", ".....hjiijh.....", ".....hjjjjh.....", ".....hhhhhh....."], { h: "#3a3c42", i: "#8a8e97", j: "#5e626b" }), () => undefined);
/** Flames for fires, as a card. `beat` 0 to 7 goes round without a jump. */
export function flames(beat: number): Tile {
  const t = blank(), hot = ["#b9330b*8", "#e5661a*9", "#f99a28*9", "#ffcf4d*9", "#fff2ae*9"].map(ink), turn = (beat / 8) * Math.PI * 2;
  return each(t, (x, y, i, out) => {
    const mid = 1 - Math.abs(x - 7.5) / 7.5, up = 15 - y, lick = Math.sin(x * 1.3 + turn) * 1.5 + Math.sin(x * 2.7 - turn * 2) * 1.2 + Math.sin(x * 0.6 + turn * 2) * 1.1;
    const tall = 3.5 + mid * 8.2 + lick, k = tall - up;
    if (k <= 0 || mid < 0.12) return;
    put(out, i, hot[Math.max(0, Math.min(4, Math.floor((k / Math.max(3, tall)) * 5.2 * (0.55 + mid * 0.6))))]);
  });
}
/** Campfire logs: bark with a cut end, and embers between them. */
export const campfireSide = (): Tile => over(draw(`
  ................ ................ ................ ................ ................ ................ ................ ................
  ................ ................ ................ ................ oeeoeeoeeoeoeeoe eoeeoeeoeoeeoeeo ................ ................`, { o: "#ff9a2e*9", e: "#8c2f0c*6" }), bark("oak"));
export const campfireTop = (): Tile => { const b = quarter(bark("oak")), hot = deal(grain(671, 1, 1, 0.6), ["#2a1b14*1", "#7a2508*5", "#d95c14*8", "#ffb03a*9"], [34, 26, 24, 16]); return each(b, (x, y, i, out) => { if (y > 4 && y < 11) take(out, i, hot); else if (x === 0 || x === 15) shade(out, i, 0.8); }); };

/** Powder keg: staves in iron hoops, a dark bung and a fuse on top. Ours, and nobody takes it for a crate. */
export const kegSide = (): Tile => aged(draw(["dmlmdmlmdmlmdmld", "hiiihiiihiiihiih", "jjjjjjjjjjjjjjjj", ...Array.from({ length: 9 }, (_, y) => ["dmlmdmlmdmlmdmld", "dmlmdmlodmlmdmld", "dmlmdmoodmlmdmld", "dmlmdmoOolomdmld", "dmlmdooOoOomdmld", "dmlmdoOOOOomdmld", "dmlmdooOOoomdmld", "dmlmdmooooolmdmld".slice(0, 16), "dmlmdmlmdmlmdmld"][y]), "hiiihiiihiiihiih", "jjjjjjjjjjjjjjjj", "dmlmdmlmdmlmdmld", "dmdmdmdmdmdmdmdd"], { d: "#5e3a20^3", m: "#7f5230^6", l: "#97663e^7", h: "#8d9096^9", i: "#a5a8ae^9", j: "#5d6066^8", k: "#33241a^5", o: "#b23a22^8", O: "#e2a13c^8" }), 681);
export const kegTop = (): Tile => aged(draw(`
  ....jiiiiiij....
  ..jiidmmldmiij..
  .jiddmmmldmmdij.
  .iddmmmmldmmmdi.
  jiddmmmmldmmmdij
  idmdmmmmldmmmddi
  idmdmmkkkkmmmddi
  idmdmmkfFkmmmddi
  idmdmmkFfkmmmddi
  idmdmmkkkkmmmddi
  idmdmmmmldmmmddi
  jiddmmmmldmmmdij
  .iddmmmmldmmmdi.
  .jiddmmmldmmdij.
  ..jiidmmldmiij..
  ....jiiiiiij....`, { d: "#5e3a20^4", m: "#7f5230^6", l: "#97663e^7", i: "#a5a8ae^9", j: "#5d6066^8", k: "#2b2321^3", f: "#d9cfa8^9", F: "#b3a679^9" }, fill("#5e3a20")), 682);
export const fuse = (): Tile => draw([".......fF.......", ".......Ff.......", ".......fF.......", ".......Ff......."], { f: "#d9cfa8", F: "#a89a6c" }, fill("#a89a6c"));
/** Signal flag: red cloth with a cream bar, on a peeled pole. */
export const flagCloth = (): Tile => { const t = wool("red"), cream = wool("white"); return each(t, (x, y, i, out) => { if (y > 3 && y < 6) take(out, i, cream); if ((x + (y >> 2)) % 5 === 0) shade(out, i, 0.88); }); };
export const pole = (): Tile => draw(Array.from({ length: 16 }, (_, y) => (y % 5 === 3 ? "kkkkkkkkkkkkkkkk" : "mmllmmllmmllmmll")), { k: "#7a5c34", m: "#97774a", l: "#b0905f" });

// ---- Waylamps: weathered brass around tall panes. Dark, their glass is dull teal; lit, it is the warmest thing in the land ----
const LAMP = `
  hiiiiiiiiiiiiiij
  jjjjjjjjjjjjjjjk
  .hj..........hj.
  .hjabbbbbbbbahj.
  .hjbccccccccbhj.
  .hjbcddddddcbhj.
  .hjbcddeeddcbhj.
  .hjbcdeeeedcbhj.
  .hjbcdeeeedcbhj.
  .hjbcddeeddcbhj.
  .hjbccddddccbhj.
  .hjabbccccbbahj.
  hiiiiiiiiiiiiiij
  jjjjjjjjjjjjjjjk
  .hiiiiiiiiiiiij.
  hjjjjjjjjjjjjjjk`;
const BRASS = { h: "#d8b866^9", i: "#b9964a^8", j: "#8a6b2e^6", k: "#5d471c^4" }, AGED = { h: "#7fa08c^9", i: "#5f8172^8", j: "#456055^6", k: "#2d4039^4" };
export const waylampLit = (): Tile => draw(LAMP, { ...BRASS, a: "#d9862a*7^3", b: "#f0a93c*8^3", c: "#ffcf66*9^4", d: "#ffe9a6*9^4", e: "#fffbe4*9^5" }, fill("#ffcf66*9"));
export const waylampDark = (): Tile => draw(LAMP, { ...AGED, a: "#143a42^3", b: "#1d4a50^3", c: "#2a6266^4", d: "#22555a^4", e: "#4b8a89^5" }, fill("#2a6266"));
export const waylampTop = (lit: boolean): Tile => { const b = lit ? BRASS : AGED; return each(speckle(691, [b.j, b.i, b.h], [28, 50, 22], 2, 1, 0.3), (x, y, i, out) => { const e = Math.min(x, y, 15 - x, 15 - y); if (e === 0) shade(out, i, 0.72); else if (e === 3) { shade(out, i, 0.8); out.high[i] = 60; } }); };
/** Brazier: a riveted bowl on a foot, with coals that glow or lie cold. */
export const brazierSide = (): Tile => draw(`
  hiiiiiiiiiiiiiij
  jjjjjjjjjjjjjjjk
  jihiiijiiiihijjk
  jiiiiiiiiiiiijjk
  jiihiiijiihiijjk
  jjjjjjjjjjjjjjkk
  hiiiiiiiiiiiiiij
  jjjjjjjjjjjjjjjk
  jihiiiiiiiihijjk
  jiiiiiijiiiiijjk
  jiiiiiiiiiiiijjk
  jihiiijiiiihijjk
  jiiiiiiiiiiiijjk
  jjjjjjjjjjjjjjkk
  hiiiiiiiiiiiiiij
  kkkkkkkkkkkkkkkk`, { h: "#7d7f86^9", i: "#5b5d64^7", j: "#44464c^5", k: "#2e2f34^2" });
export const brazierTop = (lit: boolean): Tile => {
  const coals = lit ? deal(grain(695, 1, 1, 0.6), ["#3b1a10*2", "#a53309*6", "#ee7a1c*9", "#ffcf5a*9"], [24, 28, 30, 18]) : deal(grain(695, 1, 1, 0.6), ["#19181a", "#252427", "#343236", "#474449"], [28, 32, 26, 14]), rim = brazierSide();
  return each(coals, (x, y, i, out) => { const e = Math.min(x, y, 15 - x, 15 - y); if (e < 3) { take(out, i, rim, e * 16 + 3 + (Math.max(x, y) % 9)); out.high[i] = 230; } });
};
/** Plain iron, for the narrow sides of bars. */
export const ironPlate = (): Tile => speckle(698, ["#7f8186", "#8f9196", "#9ea0a5"], [30, 45, 25], 1, 1, 0.3);
