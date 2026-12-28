/** Rock and what is laid from it. Natural rock is speckle with a lie to it; laid stone has joints that meet at the edge of the block. */
import { blank, deal, draw, each, fill, grain, ink, over, packed, put, ranks, scatter, shade, speckle, strewn, wrapAt, type Tile } from "./tile";
import { rnd } from "../noise";

export const STONE = ["#6f7072", "#7a7b7d", "#848587", "#8f9092"] as const;
/** Short flat dashes: stone that settled in beds. */
export const stone = (): Tile => deal(grain(201, 2, 0, 0.3), STONE, [14, 34, 36, 16]);
export const darkStone = (): Tile => deal(grain(202, 2, 0, 0.35), ["#3a3b42", "#44454d", "#4e5058", "#5a5c65"], [18, 36, 32, 14]);
/** Speckled deep rock: three kinds of crystal, dealt in small clumps. */
export const granite = (): Tile => scatter(speckle(211, ["#8a6152", "#98705f", "#a67c6a"], [26, 44, 30], 1, 1, 0.5), 215, 24, [["a"], ["ab"], ["b"], ["c"], ["c", "a"]], { a: "#bd9685", b: "#cba999", c: "#775044" }, 0);
export const diorite = (): Tile => scatter(speckle(221, ["#acacae", "#bcbcbe", "#cbcbcd", "#d9d9da"], [20, 34, 30, 16], 1, 1, 0.5), 222, 15, [["a"], ["ab"], ["b"], ["a", "b"]], { a: "#94959a", b: "#a0a2a6" }, 1);
export const andesite = (): Tile => scatter(speckle(231, ["#7f817b", "#8c8e87", "#989a92"], [26, 44, 30], 1, 1, 0.55), 232, 20, [["a"], ["ab"], ["b", "a"], ["c"], ["ba"]], { a: "#c3c5bb", b: "#b2b4aa", c: "#64665f" }, 0);
export const limestone = (): Tile => scatter(deal(grain(241, 3, 0, 0.25), ["#b9b09a", "#c5bca6", "#cfc7b2", "#d9d2bf"], [12, 34, 38, 16]), 242, 5, [["ab"], ["a"], ["ba"]], { a: "#a59c87^2", b: "#b2a994^3" }, 2);
export const bedrock = (): Tile => deal(grain(251, 1, 1, 0.2), ["#242426", "#363639", "#4a4a4e", "#606064", "#78787c"], [18, 26, 26, 18, 12]);
export const obsidian = (): Tile => scatter(deal(grain(261, 1, 1, 0.3), ["#0d0a15", "#15101f", "#1e172c", "#29203c"], [24, 38, 26, 12]), 262, 6, [["a"], [".a", "b."], ["ab"]], { a: "#54427a", b: "#3b2e57" }, 1);

/**
 * Cobble: round stones of every size, thrown together and not laid, so no joint runs through and no two tops are level. Middle and
 * radius of each, in texels; the picture goes on around the edge. A stone has a lit shoulder and a shaded foot, a joint is a texel wide.
 */
const COBBLES: readonly (readonly [x: number, y: number, r: number])[] = [
  [11.1, 15.8, 3.4], [1.9, 3.4, 3.0], [8.7, 8.1, 2.8], [1.0, 13.1, 2.5], [14.2, 7.9, 2.0], [5.3, 15.3, 1.5], [5.4, 11.7, 1.3], [3.4, 9.4, 1.1],
];
const cobbled = (tones: readonly [string, string, string, string, string], salt: number): Tile => {
  const rough = grain(salt, 1, 1, 0.8), span = (a: number, b: number): number => { const d = Math.abs(a - b); return Math.min(d, 16 - d); };
  const map = Array.from({ length: 256 }, (_, i) => {
    let own = -1, near = 99, next = 99;
    COBBLES.forEach(([cx, cy, r], n) => { const d = Math.hypot(span((i % 16) + 0.5, cx), span((i >> 4) + 0.5, cy)) - r; if (d < near) { next = near; near = d; own = n; } else if (d < next) next = d; });
    return next - near < 0.85 || near > 1.1 ? -1 : own;
  });
  return each(fill(tones[0]), (x, y, i, out) => {
    const own = map[i], other = (dx: number, dy: number): number => (map[wrapAt(x + dx, y + dy)] === own ? 0 : 1);
    if (own < 0) { out.high[i] = 20; shade(out, i, 0.96 + rough[i] * 0.1); return; }
    const lit = other(0, -1) + other(-1, 0) * 0.6 - other(0, 1) - other(1, 0) * 0.6;
    put(out, i, ink(tones[lit > 0.5 ? 4 : lit < -0.5 ? 1 : lit < 0 ? 2 : 3]), 150 + Math.max(-1, Math.min(1, lit)) * 50); shade(out, i, (0.975 + ((own * 5) % 8) * 0.008) * (0.96 + rough[i] * 0.08));
  });
};
export const cobble = (): Tile => cobbled(["#5a5b5d", "#6b6c6f", "#78797c", "#858689", "#98999c"], 271);
/** Moss that creeps out of the joints in a few soft cushions. `share` of the tile is green. */
function mossed(t: Tile, seed: number, share: number): Tile {
  const spread = grain(seed, 3, 2, 0.06), tones = ["#50682f", "#5d763a", "#6b8545", "#7a9450"].map(ink), rough = grain(seed + 1, 1, 1, 0.8);
  const low = (x: number, y: number): number => { let n = 0; for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if (t.high[wrapAt(x + k, y + j)] <= 40) n++; return n / 9; };
  const field = spread.map((v, i) => v + low(i % 16, i >> 4) * 0.1), order = ranks(field as Float32Array);
  return each(t, (_x, _y, i, out) => { const k = order[i] - (1 - share); if (k > 0) put(out, i, tones[Math.min(3, Math.floor((k / share) * 1.7 + rough[i] * 2.6 - 0.3))], Math.min(255, t.high[i] + 25)); });
}
export const mossyCobble = (): Tile => mossed(cobble(), 284, 0.3);

/** Four courses of two bricks, the second half a brick on. Every brick has a lit top edge and a shaded foot. */
const BRICKWORK = `
  aaaaaab=aaaaaaab
  bbbbbbc=bbbbbbbc
  bbbbbcc=bbbbbbcc
  ================
  aab=aaaaaaab=aaa
  bbc=bbbbbbbc=bbb
  bcc=bbbbbbcc=bbb
  ================
  aaaaaab=aaaaaaab
  bbbbbbc=bbbbbbbc
  bbbbbcc=bbbbbbcc
  ================
  aab=aaaaaaab=aaa
  bbc=bbbbbbbc=bbb
  bcc=bbbbbbcc=bbb
  ================`;
export const bricks = (): Tile => { const r = grain(291, 2, 0, 0.5); return each(draw(BRICKWORK.replace(/([abc])\n/g, "$1\n"), { a: "#a9604b^8", b: "#96503e^7", c: "#824335^6", "=": "#a89d92^1" }), (_x, _y, i, out) => { if (out.high[i] > 40) shade(out, i, 0.92 + r[i] * 0.16); }); };

/** Dressed stone: two courses, a long and a short block in each, with a chamfer all around. */
const DRESSED = `
  =aaaaaaaaaaaaaaa
  =abbbbbbbbbbbbbc
  =abbbbbbbbbbbbbc
  =abbbbbbbbbbbbbc
  =abbbbbbbbbbbbbc
  =abbbbbbbbbbbbbc
  =bcccccccccccccc
  ================
  aaaaaaa=aaaaaaaa
  bbbbbbc=abbbbbbb
  bbbbbbc=abbbbbbb
  bbbbbbc=abbbbbbb
  bbbbbbc=abbbbbbb
  bbbbbbc=abbbbbbb
  ccccccc=bccccccc
  ================`;
const dressed = (tones: readonly [string, string, string, string], seed: number, rough = 0.12): Tile => {
  const r = grain(seed, 2, 0, 0.45);
  return each(draw(DRESSED, { a: `${tones[3]}^8`, b: `${tones[2]}^7`, c: `${tones[1]}^5`, "=": `${tones[0]}^1` }), (_x, _y, i, out) => { if (out.high[i] > 40) shade(out, i, 1 - rough / 2 + r[i] * rough); });
};
export const stoneBricks = (): Tile => dressed(["#58595b", "#6c6d6f", "#7d7e80", "#929395"], 301);
export const mossyStoneBricks = (): Tile => mossed(stoneBricks(), 305, 0.24);

/** Beds of sand turned to stone: smooth slab on top, layers of different width on the side, a ragged foot. */
function sandstoneSide(t: readonly [string, string, string, string, string]): Tile {
  const r = grain(311, 2, 0, 0.35);
  return each(draw(`
    dddddddddddddddd
    cccccccccccccccc
    cccccccccccccccc
    bbbbbbbbbbbbbbbb
    aaaaaaaaaaaaaaaa
    cccccccccccccccc
    dddddddddddddddd
    ccccdddccccccddc
    cccccccccccccccc
    bbcccccbbbbccccb
    cccccccccccccccc
    dddcccccdddddccc
    cccccccccccccccc
    bbbbbbbbbbbbbbbb
    abbbaabbbbabbbba
    bccbbccbbccbbbcc`, { a: `${t[0]}^2`, b: `${t[1]}^4`, c: `${t[2]}^6`, d: `${t[3]}^7` }), (_x, _y, i, out) => shade(out, i, 0.96 + r[i] * 0.08));
}
const SAND = ["#b7a671", "#c9b984", "#d8ca97", "#e3d7a8", "#ece2b9"] as const, RED = ["#854a2b", "#985730", "#a9633a", "#b67146", "#c28054"] as const;
export const sandstone = (): Tile => sandstoneSide(SAND);
export const redSandstone = (): Tile => sandstoneSide(RED);
/** The face of a slab: nearly plain, with a rim a tone darker. */
const slabTop = (t: readonly string[], seed: number): Tile => { const base = speckle(seed, t.slice(2, 5), [30, 50, 20], 2, 1, 0.25), rim = ink(t[1]); return each(base, (x, y, i, out) => { if (x === 0 || y === 0 || x === 15 || y === 15) { shade(out, i, 0.95); if ((x + y) % 7 === 0) put(out, i, rim, 110); } }); };
export const sandstoneTop = (): Tile => slabTop(SAND, 321);
export const redSandstoneTop = (): Tile => slabTop(RED, 322);
export const sandstoneFoot = (): Tile => speckle(323, SAND.slice(0, 4), [14, 34, 36, 16], 1, 1, 0.5);
export const redSandstoneFoot = (): Tile => speckle(324, RED.slice(0, 4), [14, 34, 36, 16], 1, 1, 0.5);

/**
 * Ore: grains in the stone, in six nests that wrap around the tile. All ores share the nests, so that a wall reads as ore
 * at once; the colour says which. `o` is the bright facet, `n` the body, `m` the shaded side, `x` the socket in the rock.
 */
const NESTS = `
  ................
  ...xon..........
  ..onnm....xon...
  ..nnmx...onnnx..
  ...mx....xnnm...
  ...........mx...
  .....xo.........
  .....onnx.....on
  nx...xnnm....xnn
  m......mx.....mx
  ................
  ..xon.....xo....
  .xonnm...onnn...
  ..nnmx...xnmmx..
  ...mx......x....
  ................`;
export function ore(host: Tile, light3: readonly [string, string, string], glow = ""): Tile {
  const nest = draw(NESTS, { o: `${light3[0]}${glow}^9`, n: `${light3[1]}${glow}^8`, m: `${light3[2]}${glow}^6` }), out = over(nest, host), rows = NESTS.trim().split(/\s+/);
  return each(out, (x, y, i, o) => { if (rows[y][x] === "x") { shade(o, i, 0.74); o.high[i] = 60; } });
}
export const ORES: Record<string, readonly [string, string, string]> = {
  coal_ore: ["#4c4c50", "#2c2c30", "#1b1b1e"], iron_ore: ["#e6c3a6", "#cf9f7c", "#ab7b5b"], copper_ore: ["#e8936a", "#c9683f", "#4f9a7c"],
  gold_ore: ["#fdf08a", "#f2cb3b", "#c99526"], diamond_ore: ["#d6fbf8", "#6fe0dc", "#37aeb2"], umbrite_ore: ["#e0b8ff", "#a565e8", "#6a34b0"],
};
/** Honey crystal: blunt shards packed close, pale at the heart, amber where one meets the next, and no two alike. */
export function glowCrystal(): Tile {
  const shards = packed(strewn(767, 13, 3.6), 0.55), tones = ["#b56f1f*5^2", "#d79334*6^4", "#edb54b*7^6", "#f9d27b*8^8", "#fff0c0*9^9"].map(ink);
  return each(blank(), (_x, _y, i, out) => {
    const heart = shards.gap[i] ? 0 : 1 + Math.min(2, Math.floor(shards.edge[i] / 1.9)) + (shards.lit[i] > 0.5 ? 1 : shards.lit[i] < -0.5 ? -1 : 0) + (rnd(i, shards.own[i], 768) < 0.12 ? 1 : 0) - (shards.own[i] % 4 === 1 ? 1 : 0);
    put(out, i, tones[Math.max(0, Math.min(4, heart))]);
  });
}
