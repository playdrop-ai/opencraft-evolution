/**
 * Stand-in item pictures, drawn here in a few lines each: blocks as small solids seen from a corner, everything else as a
 * drawing of 16 x 16. The game normally passes the real icons from src/art; this keeps every slot readable before they are
 * there, and the pages in tools/ui-sheet.html.
 */
import { CARROT, ROAST_CARROT } from "../art/garden";
import { ROD, TROUT } from "../art/angling";
import { blockDef, type BlockDef } from "../content/blocks";
import { itemDef, placedBlock, type ItemDef } from "../content/items";

const TONE: Record<string, string> = {
  grass_block: "#8a6246", dirt: "#8a6246", coarse_dirt: "#77573f", forest_floor: "#6b4a34", snowy_grass: "#8a6246", snow: "#eef4f7", ice: "#9cc6ea", sand: "#e0d2a0", red_sand: "#c46f35", gravel: "#85807d", clay: "#a0a6b4", mud: "#4c4244",
  stone: "#828386", cobblestone: "#777a7c", mossy: "#6f7d62", granite: "#9a6a57", diorite: "#c3c4c5", andesite: "#898c8b", limestone: "#d3cbb4", dark_stone: "#4b4c53", sandstone: "#d9c993", red_sandstone: "#b9632f", obsidian: "#231c36", brick: "#a3563f", bricks: "#a3563f",
  oak: "#b08d56", birch: "#d6c690", spruce: "#7c5a35", thatch: "#c4a950", hay_bale: "#cfae38", glass: "#cfe8ee", amber_glass: "#eda63f", iron_bars: "#a3a7a8", bookshelf: "#a5814b", ladder: "#a07a47",
  white_wool: "#eceeee", red_wool: "#a92f2a", yellow_wool: "#efc038", green_wool: "#5a7d2a", blue_wool: "#3a47a0", bed: "#a92f2a", chest: "#a8762f", crafting_table: "#a87b48", furnace: "#77797b", powder_keg: "#b34a35", campfire: "#6b4d2e", brazier: "#8d8f95", signal_flag: "#c43d33",
  pumpkin: "#d67d1f", jack_o_lantern: "#d67d1f", cactus: "#4f8b34", glow_crystal: "#ffc65a", torch: "#ffcf5b", lantern: "#f2a647",
  carrot: "#f3771e", roast_carrot: "#c9641b",
  fishing_rod: "#d39440", raw_trout: "#448988", cooked_trout: "#cd6a31",
  stick: "#8f6a3c", coal: "#33343a", charcoal: "#4a4038", iron: "#d9dadb", raw_iron: "#d2aa8b", copper: "#dc7d58", raw_copper: "#c8755a", gold: "#f7d23e", golden: "#f7d23e", raw_gold: "#e8b32c", diamond: "#5fe0d8", umbrite: "#7d63b3", flint: "#4a4d54", clay_ball: "#a5abba", leather: "#a65a34", string: "#e6e6e6", feather: "#e9ebee", bone: "#e6e2cc", gunpowder: "#75777c", paper: "#eef0ea", book: "#8c4a2b", wheat: "#d9b648", seeds: "#5f9a3c", sugar: "#f1f2f6", egg: "#e6d3a5", bowl: "#8a6238",
  bucket: "#c9ccce", water_bucket: "#3f73d6", lava_bucket: "#ee6a1c", apple: "#cf2f2b", bread: "#c08a3a", raw_beef: "#c04038", cooked_beef: "#7a4a2c", raw_pork: "#ee9b96", cooked_pork: "#c48a55", raw_mutton: "#c65348", cooked_mutton: "#8a5a38", raw_chicken: "#ecc4ae", cooked_chicken: "#bd7a3a", berries: "#b9223a", mushroom_stew: "#b0683f", pumpkin_pie: "#d98a35", golden_apple: "#f3cc3a",
  wood: "#9c7443", glow_arrow: "#ffdf79", arrow: "#c9ccce", wayspark: "#ffd46a", storm_veil: "#8a80c4", shears: "#cfd2d4", flint_and_steel: "#cfd2d4", bow: "#8f6a3c", shield: "#a07a47", grapple: "#b9bdc0", glider: "#a65a34",
  dandelion: "#f5cf2e", poppy: "#dc3127", cornflower: "#4f74e0", red_mushroom: "#d23a32", brown_mushroom: "#a07a5c", short_grass: "#6fa544", fern: "#5f9440", dead_bush: "#8f6a3c", sugar_cane: "#93c06a", vines: "#4c8230", lily_pad: "#3d7d2c",
};
const LEAVES: Record<string, string> = { oak: "#4f8a2e", birch: "#6f9a48", spruce: "#3b6440" };
const ORE: Record<string, string> = { coal_ore: "#2c2d31", iron_ore: "#dcae8e", copper_ore: "#e08a5e", gold_ore: "#fbdc4c", diamond_ore: "#62ebe2", umbrite_ore: "#9478d6" };

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const hex = (c: Rgb): string => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v / 6) * 6)).toString(16).padStart(2, "0")).join("")}`;
const shade = (c: string, k: number): string => { const v = rgb(c); return hex(k <= 1 ? [v[0] * k, v[1] * k, v[2] * k] : [v[0] + (255 - v[0]) * (k - 1), v[1] + (255 - v[1]) * (k - 1), v[2] + (255 - v[2]) * (k - 1)]); };
/** The longest known beginning of a key says what it is made of. */
function tone(key: string): string {
  let best = "";
  for (const k of Object.keys(TONE)) if (key.startsWith(k) && k.length > best.length) best = k;
  return TONE[best] ?? "#9a9488";
}
const grit = (x: number, y: number, z: number): number => { let n = Math.imul(x * 73 + y * 179 + z * 283 + 17, 0x9e3779b1); n ^= n >>> 15; return ((Math.imul(n, 0x85ebca6b) >>> 24) & 255) / 255; };

/** Pixels, row by row; an empty one is null. */
type Picture = { size: number; at: (string | null)[] };

// ---- Blocks: boxes in sixteenths, seen from a corner above -----------------------------------------------------------------
interface Box { a: Rgb; b: Rgb; c?: string }
const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c?: string): Box => ({ a: [x0, y0, z0], b: [x1, y1, z1], c });
function solids(key: string, b: BlockDef): Box[] {
  switch (b.shape) {
    case "half": return [box(0, 0, 0, 16, 8, 16)];
    case "layer": return [box(0, 0, 0, 16, 3, 16)];
    case "stair": return [box(0, 0, 0, 16, 8, 16), box(0, 8, 0, 8, 16, 16)];
    case "gate": return [box(0, 3, 7, 2, 16, 9), box(14, 3, 7, 16, 16, 9), box(2, 6, 7, 14, 9, 9), box(2, 12, 7, 14, 15, 9), box(4, 9, 7, 6, 12, 9), box(10, 9, 7, 12, 12, 9)];
    case "hatch": return [box(0, 0, 0, 16, 3, 16)];
    case "rail": return [box(2, 0, 6, 5, 16, 9), box(11, 0, 6, 14, 16, 9), box(0, 4, 7, 16, 7, 8), box(0, 11, 7, 16, 14, 8)];
    case "wall": return [box(4, 0, 4, 12, 16, 12), box(0, 0, 5, 16, 13, 11)];
    case "pane": return [box(0, 0, 7, 16, 16, 9)];
    case "chest": return [box(1, 0, 1, 15, 9, 15), box(1, 10, 1, 15, 14, 15), box(1.5, 9, 1.5, 14.5, 10, 14.5, "#4a2f14"), box(7, 7, 15, 9, 11, 16, "#d9dadb")];
    case "bed": return [box(0, 3, 0, 9, 7, 16), box(0, 7, 0, 9, 9, 10, "#a92f2a"), box(0, 7, 10, 9, 9, 16, "#eceeee"), box(0, 0, 0, 9, 3, 2, "#a07a47"), box(0, 0, 14, 9, 3, 16, "#a07a47")];
    case "station": return key === "cactus" ? [box(1, 0, 1, 15, 16, 15)] : [box(1, 0, 3, 15, 4, 7), box(1, 0, 9, 15, 4, 13), box(3, 4, 1, 7, 8, 15, "#7a5733"), box(9, 4, 1, 13, 8, 15, "#7a5733"), box(5, 5, 5, 11, 14, 11, "#ff9a2e")];
    case "lamp": return key === "signal_flag" ? [box(7, 0, 7, 9, 16, 9, "#8f6a3c"), box(0, 8, 7.5, 7, 15, 8.5)] : key === "brazier" ? [box(5, 0, 5, 11, 5, 11), box(2, 5, 2, 14, 9, 14), box(4, 9, 4, 12, 13, 12, "#ff9a2e")] : [box(4, 0, 4, 12, 9, 12), box(5, 9, 5, 11, 11, 11, "#5a5d66"), box(7, 11, 7, 9, 15, 9, "#5a5d66")];
    default: return [box(0, 0, 0, 16, 16, 16)];
  }
}
/** What one sixteenth of a face shows. */
function paint(key: string, b: BlockDef, base: string, face: number, u: number, v: number, w: number): string {
  const n = 0.86 + grit(u, v, w * 5 + face) * 0.24, wood = key.split("_")[0], edge = (x: number, s: number) => x % s === 0;
  if (key.endsWith("_leaves")) return shade(LEAVES[wood], 0.62 + grit(u >> 1, v >> 1, face) * 0.6);
  if (ORE[key]) return grit(u >> 1, v >> 1, 40 + face) > 0.74 ? shade(ORE[key], n + 0.06) : shade(TONE.stone, n);
  if (key === "grass_block" || key === "snowy_grass" || key === "forest_floor") { const top = key === "grass_block" ? "#7cae4a" : key === "snowy_grass" ? "#f1f6f8" : "#7a5434"; if (face === 0 || v >= 13 - (grit(u, 0, 3) > 0.5 ? 1 : 0)) return shade(top, n); }
  if (key.endsWith("_log")) { const bark = wood === "birch" ? "#d9d7cd" : shade(TONE[wood], 0.62); if (face === 0) return shade(TONE[wood], Math.max(Math.abs(u - 7.5), Math.abs(v - 7.5)) > 6.4 ? 0.6 : 0.85 + (Math.floor(Math.max(Math.abs(u - 7.5), Math.abs(v - 7.5))) % 2) * 0.2); return wood === "birch" ? shade(bark, grit(u >> 2, v, 9) > 0.86 ? 0.25 : n) : shade(bark, 0.8 + grit(u, v >> 2, face) * 0.4); }
  if (key === "crafting_table") return face === 0 ? shade(base, edge(u, 5) || edge(v, 5) ? 0.6 : n + 0.1) : v > 12 ? shade(base, 0.7) : shade(base, u > 3 && u < 7 && v > 4 && v < 11 ? 0.5 : u > 9 && u < 13 && v > 5 && v < 10 ? 1.4 : n);
  if (key === "furnace" && face === 1) return v < 7 && v > 1 && u > 3 && u < 12 ? (v < 4 ? "#ff9a2e" : "#26262a") : shade(base, v > 9 && v < 12 && u > 3 && u < 12 ? 0.5 : n);
  if (key === "bookshelf" && face !== 0) return v % 8 > 0 && v % 8 < 7 && v !== 15 ? shade(["#8c4a2b", "#3f5f9a", "#5a7d2a", "#a3343a"][Math.floor(grit(u >> 1, v >> 3, face) * 4)], n) : shade(base, n);
  if (/_planks$|_slab$|_stairs$|_door$|_fence$|_gate$|_trapdoor$/.test(key) && b.family === "wood") return shade(base, edge(v, 4) ? 0.68 : u === (v >> 2) * 5 + 2 ? 0.75 : n);
  if (/brick/.test(key)) return edge(v, 4) || (u + (v >> 2) * 4) % 8 === 0 ? shade(base, key.startsWith("stone") || key.startsWith("mossy") ? 0.66 : 1.45) : shade(base, n);
  if (/cobblestone|dark_stone/.test(key)) return shade(base, 0.62 + grit((u + (v >> 2)) >> 2, v >> 2, face) * 0.5);
  if (b.bucket === "glass" || b.shape === "pane") return u < 1 || v < 1 || u > 14 || v > 14 ? shade(base, 0.86) : (u + v) % 11 < 2 ? "#ffffff" : shade(base, 1.2);
  if (key === "pumpkin") return face === 1 && ((v > 8 && v < 11 && (u % 9 === 4 || u % 9 === 3)) || (v > 3 && v < 6 && u > 3 && u < 12)) ? "#4a2508" : shade(base, edge(u, 4) ? 0.78 : n);
  if (key === "jack_o_lantern") return face === 1 && ((v > 9 && v < 13 && (u + 1) % 8 > 3 && u > 1 && u < 14) || (v > 2 && v < 6 && u > 1 && u < 14)) ? "#ffd257" : shade(base, edge(u, 4) ? 0.78 : n);
  if (b.key.endsWith("_block") && ["metal", "rock"].includes(b.family)) return shade(base, v % 5 === 0 || (u + (v / 5 | 0) * 5) % 16 === 9 ? 0.68 : v % 5 === 4 ? 1.35 : n);
  if (key === "cactus") return shade(base, edge(u, 4) ? 0.72 : grit(u, v, 7) > 0.9 ? 1.6 : n);
  if (key === "powder_keg") return v > 5 && v < 10 && face !== 0 ? shade("#e8e0cf", n) : shade(base, edge(u, 4) ? 0.75 : n);
  if (key === "hay_bale" && face !== 0) return shade(edge(v, 7) ? "#a83c2a" : base, n);
  if (b.shape === "lamp" && key === "lantern") return shade(base, u > 5 && u < 10 && v > 2 && v < 7 ? 1.6 : 0.8);
  return shade(base, n);
}
const S = 32;
function solid(key: string, b: BlockDef): Picture {
  const at: (string | null)[] = [], list = solids(key, b), base = tone(key), r2 = Math.SQRT1_2, r6 = 1 / Math.sqrt(6), k = 16 / 18.6;
  for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
    const sx = (px + 0.5 - S / 2) * k, sy = (S / 2 - py - 0.5) * k;
    // From x and z toward the eye: right is (1,0,-1), up is (-1,2,-1), and the look goes along (-1,-1,-1).
    const o: Rgb = [8 + sx * r2 - sy * r6 + 40, 8 + sy * 2 * r6 + 40, 8 - sx * r2 - sy * r6 + 40];
    let best = Infinity, color: string | null = null;
    for (const { a, b: e, c } of list) {
      let near = -Infinity, far = Infinity, side = 0;
      for (let i = 0; i < 3; i++) { const t0 = o[i] - e[i], t1 = o[i] - a[i]; if (t0 > near) { near = t0; side = i; } far = Math.min(far, t1); }
      if (near > far || near >= best) continue;
      best = near;
      const p = [0, 1, 2].map((i) => Math.max(0, Math.min(15, Math.floor(o[i] - near)))) as Rgb, face = side === 1 ? 0 : side === 2 ? 1 : 2;
      const [u, v, w] = face === 0 ? [p[0], p[2], p[1]] : face === 1 ? [p[0], p[1], p[2]] : [15 - p[2], p[1], p[0]];
      color = shade(c ? shade(c, 0.9 + grit(u, v, w) * 0.2) : paint(key, b, base, face, u, v, w), face === 0 ? 1.06 : face === 1 ? 0.82 : 0.64);
    }
    at.push(color);
  }
  return { size: S, at };
}

// ---- Drawings: k dark line, a b c the thing from dark to light, h H i its handle, x y z a second color, w white ---------------
const ART: Record<string, string> = {
  carrot: CARROT.join("|"), roast: ROAST_CARROT.join("|"),
  rod: ROD.join("|"), trout: TROUT.join("|"),
  pickaxe: "................|.....kkkkk......|...kkcccbbkk....|..kccbbbbabbk...|...kkkkkahkabk..|.......khHhkbk..|......khHhk.kbk.|.....khHhk..kbk.|....khHhk...kak.|...khHhk....kak.|..khHhk......k..|.khHhk..........|.kHhk...........|.kkk............|................|................",
  axe: "................|......kkk.......|.....kccbk.kk...|....kcbbbbkhHk..|....kcbbbbhHhk..|....kbbbbhHhk...|.....kbbhHhabk..|......khHhabbk..|.....khHhkabk...|....khHhk.kk....|...khHhk........|..khHhk.........|.khHhk..........|.kHhk...........|..kk............|................",
  shovel: "................|...........kkk..|..........kccbk.|.........kcbbbk.|.........kbbbak.|........khbbak..|.......khHhkk...|......khHhk.....|.....khHhk......|....khHhk.......|...khHhk........|..khHhk.........|.khHhk..........|.kHhk...........|.kkk............|................",
  hoe: "................|......kkkkk.....|.....kccbbbk....|......kkkabHk...|.........khHhk..|........khHhk...|.......khHhk....|......khHhk.....|.....khHhk......|....khHhk.......|...khHhk........|..khHhk.........|.khHhk..........|.kHhk...........|.kkk............|................",
  sword: "..............kk|............kkck|...........kccbk|..........kccbk.|.........kccbk..|........kccbk...|.......kccbk....|..k...kccbk.....|..kk.kccbk......|...kakcbk.......|...kaabk........|....kaaak.......|...khkkaak......|..khHk..kkk.....|.kHhk...........|.kkk............",
  shears: "................|...........kk...|..........kck...|.........kcbk...|........kcbk.kk.|.......kcbk.kck.|......kkkbkkcbk.|.....k.kaaacbk..|....kkkaakkbk...|...kxxkkkkkk....|..kx..xk........|..kx..xk........|...kxxk.kk......|....kkkxxxk.....|.......kkk......|................",
  flint_and_steel: "................|....kkkk........|...kccbbk.......|..kcbkkbbk......|..kbk..kbk......|..kbk...kk......|..kbk....xx.....|..kabk..xzyx....|...kabk.xyyyx...|....kk..xyyyyx..|.........xyyyx..|..........xyyx..|...........xx...|................|................|................",
  bow: "................|......kkkkkw....|....khHHHhkw....|...khHhkk..w....|..khHk....w.....|..kHhk...w......|.khHk....w......|.kHhk...w.......|.kHk...w........|.kHhk.w.........|.khHkw..........|..kHw...........|..kw............|.ww.............|................|................",
  arrow: ".............kkk|............kccb|...........kccbk|..........kHkbk.|.........kHhkk..|........kHhk....|.......kHhk.....|......kHhk......|.....kHhk.......|....kHhk........|.xxkHhk.........|.xyzhk..........|.xyyzx..........|..xyyx..........|...xxx..........|................",
  shield: "................|..kkkkkkkkkkkk..|..kccccaacccck..|..kcbbbaabbbbk..|..kcbbbaabbbbk..|..kaaaazzaaaak..|..kaaaazzaaaak..|..kcbbbaabbbbk..|..kcbbbaabbbbk..|...kbbbaabbbk...|...kabbaabbak...|....kabaabak....|.....kaaaak.....|......kaak......|.......kk.......|................",
  grapple: "................|.kk........kk...|.kck......kck...|..kbk....kbk....|..kbbk..kbbk....|...kbbkkbbk.....|....kabbak......|.....kaak.x.....|......kk.xyx....|......x.x.x.....|.....xyx.xx.....|....x.x..x......|....xyx.xyx.....|.....x..x.x.....|.........x......|................",
  glider: "................|kk............kk|kckk........kkck|kcbbkk....kkbbck|.kcbbbkkkkbbbck.|.kcbbbbbbbbbbck.|..kabbbaabbbak..|..kaabbaabbaak..|...kkaaaaaakk...|.....kkaakk.....|.......hh.......|.......HH.......|.......hh.......|................|................|................",
  bucket: "................|................|....kkkkkkkk....|...kxxyyyyxxk...|..kcxxxxxxxxbk..|..kbkkkkkkkkak..|..kcbbbbbbaak...|...kcbbbbbaak...|...kcbbbbbaak...|...kcbbbbbaak...|....kcbbbaak....|....kcbbbaak....|....kkaaaakk....|......kkkk......|................|................",
  helmet: "................|................|................|....kkkkkkkk....|...kcccbbbbbk...|..kccbbbbbbbak..|..kcbbbbbbbbak..|..kcbbkkkkbbak..|..kcbk....kbak..|..kbbk....kaak..|..kkk......kkk..|................|................|................|................|................",
  chestplate: "................|..kkk......kkk..|.kccbk....kbbak.|.kcbbbkkkkbbbak.|.kcbbbbbbbbbaak.|.kkbbbbbbbbbakk.|...kcbbbbbbak...|...kcbbbbbbak...|...kcbbbbbbak...|...kcbbbbbbak...|...kcbbbbbbak...|...kabbbbbaak...|....kkaaaakk....|......kkkk......|................|................",
  leggings: "................|...kkkkkkkkkk...|...kccbbbbbak...|...kcbbbbbbak...|...kcbbkkbbak...|...kcbk..kbak...|...kcbk..kbak...|...kcbk..kbak...|...kcbk..kbak...|...kcbk..kbak...|...kcbk..kbak...|...kabk..kaak...|...kkkk..kkkk...|................|................|................",
  boots: "................|................|................|................|...kkkk..kkkk...|...kcbk..kbak...|...kcbk..kbak...|...kcbk..kbak...|..kccbk..kbaak..|.kcbbbk..kbbaak.|.kabbak..kabbak.|.kkkkkk..kkkkkk.|................|................|................|................",
  stick: "................|............kk..|...........kHHk.|..........kHhhk.|.........kHhk...|.........kHhk...|........kHhk....|.......kHhk.....|......kHhk......|.....kHhk.......|....kHhk........|...kHhk.........|..kHhk..........|..khk...........|...k............|................",
  ingot: "................|................|................|................|.......kkkkkk...|....kkkccccbbk..|..kkccccccbbbak.|.kcccccccbbaaak.|.kbbbbbkkkaaaak.|.kbbbbbbakaakk..|.kabbbbbakkk....|..kkkkkkkk......|................|................|................|................",
  gem: "................|................|....kkkkkkkk....|...kcwccbbbak...|..kcwccccbbbak..|.kcwcccccbbbbak.|.kkcccccccbbbkk.|.kakbbbbbbbbkak.|..kakbbbbbbkak..|...kakbbbbkak...|....kakbbkak....|.....kakkak.....|......kaak......|.......kk.......|................|................",
  lump: "................|................|................|.....kkkk.......|....kcccbkkk....|...kccbbbbbbk...|..kccbbbbabbbk..|..kcbbbabbbbak..|.kcbbbbbbbabak..|.kbbabbbbbbaak..|.kbbbbbabbaak...|..kaabbbbaakk...|...kkaaaakk.....|.....kkkk.......|................|................",
  ball: "................|................|................|.....kkkkkk.....|....kccccbbk....|...kcccbbbbak...|...kccbbbbbak...|...kcbbbbbbak...|...kcbbbbbaak...|...kbbbbbaaak...|....kbbaaaak....|.....kkkkkk.....|................|................|................|................",
  string: "................|...........kkk..|.........kkcck..|........kcckk...|.......kck......|.......kck......|........kck.....|.........kck....|.........kck....|........kck.....|......kkck......|....kkcck.......|...kcckk........|..kckk..........|..kk............|................",
  feather: "................|............kkk.|..........kkcck.|.........kcccbk.|........kcccbbk.|.......kccabbk..|......kcccabk...|.....kccabbk....|.....kcabbk.....|....kccabk......|....kcabk.......|....kakk........|...kak..........|..kak...........|..kk............|................",
  bone: "................|..........kkk...|.........kccck..|.........kccckk.|........kccccck.|.......kcccccck.|......kccck.kk..|.....kccck......|....kccck.......|.kkkccck........|kccccck.........|kcccck..........|.kkccbk.........|..kccbk.........|...kkk..........|................",
  dust: "................|................|................|................|................|.......kk.......|.....kkcbkk.....|....kccbcbak....|...kcbcbbabak...|..kcbbabcbbabk..|.kcbcbbbabbabak.|.kabbabbbbabaak.|..kkaakaaakakk..|....kk.kkk.k....|................|................",
  paper: "................|................|....kkkkkkkkk...|...kwcccccccbk..|...kwcaaaaacbk..|...kwcccccccbk..|..kwccaaaaacbk..|..kwcccccccbk...|..kwcaaaaacbk...|..kwcccccccbk...|.kwccaaaaccbk...|.kwcccccccbk....|.kwbbbbbbbbk....|..kkkkkkkkk.....|................|................",
  book: "................|................|....kkkkkkkkk...|...kccccccccbk..|...kcbbbbbbbak..|...kcbbbbbbbak..|...kcbzzzzbbak..|...kcbbbbbbbak..|...kcbbbbbbbak..|...kcbbbbbbbak..|...kaaaaaaaaak..|...kwwwwwwwwwk..|...kbbbbbbbbak..|....kkkkkkkkk...|................|................",
  wheat: "................|..........k.k...|........kkckck..|.......kckbkbk..|.......kbkckck..|.....kkkckbkbk..|.....kckbkckak..|.....kbkckbkk...|......kkbkak....|......kkakk.....|.....kakk.......|....kak.........|...kakak........|..kak.kak.......|...k...k........|................",
  seeds: "................|................|................|.......kk.......|......kcbk.kk...|.......kkkkcbk..|...kk..kcbkk....|..kcbk..kk......|...kk.kk...kk...|.....kcbk.kcbk..|......kk...kk...|...kk...kk......|..kcbk.kcbk.....|...kk...kk......|................|................",
  egg: "................|................|......kkkk......|.....kccbbk.....|....kcccbbbk....|....kccbbbbk....|...kcccbbbbak...|...kccbbbbbak...|...kccbbbbbak...|...kcbbbbbaak...|...kbbbbbbaak...|....kbbbaaak....|.....kaaaak.....|......kkkk......|................|................",
  bowl: "................|................|................|................|................|..kkkkkkkkkkkk..|.kxxxxyyzyyxxxk.|.kcxxyyyyyxxxbk.|.kccbbbbbbbbbak.|..kcbbbbbbbbak..|..kccbbbbbbaak..|...kcbbbbbaak...|....kkbbbakk....|......kkkk......|................|................",
  apple: "................|........hh......|.......hh.ll....|.......h.lll....|...kkkkhkkkk....|..kccbbbbbbbk...|.kcwcbbbbbbbak..|.kcwbbbbbbbbak..|.kccbbbbbbbbak..|.kcbbbbbbbbbak..|.kbbbbbbbbbaak..|..kbbbbbbbaak...|..kabbbbbbaak...|...kkaaaaakk....|.....kkkkk......|................",
  bread: "................|................|...........kkkk.|.........kkccbbk|.......kkccabbbk|......kcccbbabbk|....kkcabcbbbbak|...kcccbbabbbakk|..kccabcbbbbak..|.kccbbbabbbak...|.kcbabbbbaak....|.kbbbbbbaak.....|.kabbbaakk......|..kkkkkk........|................|................",
  meat: "................|................|.......kkkkkk...|.....kkccccbbk..|....kcccbbbbbbk.|...kccbbbwbbbak.|..kccbbbwwwbbak.|..kcbbbbbwbbaak.|.kccbbbbbbbbak..|.kcbbbbbbbbaak..|.kbbbbbbbbaak...|.kabbbbbaakk....|..kkaaaakk......|....kkkk........|................|................",
  leg: "................|......kkkkk.....|....kkcccbbk....|...kcccbbbbbk...|..kcccbbbbbbak..|..kccbbbbbbbak..|..kcbbbbbbbbak..|..kbbbbbbbbaak..|...kbbbbbbaak...|....kabbaaakk...|.....kkkkkkwwk..|..........kwwwk.|...........kwkwk|............k.kk|................|................",
  berries: "................|.........ll.....|.......lllhh....|......ll..h.h...|.........h..hh..|...kkk..h....h..|..kcbbkhh..kkk..|.kcwbbbk..kcbbk.|.kcbbbak.kcwbbbk|.kbbbaak.kcbbbak|..kaaakkkkbbbaak|...kkkcbbkkaaak.|....kcwbbbkkkk..|....kbbbaak.....|.....kaaak......|......kkk.......",
  pie: "................|................|................|................|......kkkkk.....|...kkkcbcbckkk..|..kcbcxyyxycbck.|.kcbxyyzyyyxybck|.kcxyyyyyzyyycak|.kabcxyyyyyxcbak|.kkabcbcbcbcbakk|..kaaababababak.|...kaaaaaaaaak..|....kkkkkkkkk...|................|................",
  leather: "................|................|..kk........kk..|.kccbk.kk.kbbk..|.kcbbbkbbkbbbk..|..kcbbbbbbbbk...|...kcbbbbbbak...|...kcbbabbbak...|...kcbbbbbbak...|...kcbabbabak...|..kcbbbbbbbbak..|.kcbbbbbbbbbbak.|.kbbkkaaaakkaak.|..kk..kkkk..kk..|................|................",
  door: "...kkkkkkkkkk...|...kcccccccck...|...kckkkbkkkk...|...kckwkbkwkk...|...kckkkbkkkk...|...kcbbbbbbak...|...kckkkbkkkk...|...kckwkbkwkk...|...kckkkbkkkk...|...kcbbbbbbak...|...kcbbbbbzak...|...kckkkbkkak...|...kckakbkaak...|...kckakbkaak...|...kcbbbbbbak...|...kkkkkkkkkk...",
  torch: "................|................|................|.......xx.......|......xzzx......|......zwwz......|......xzzx......|.......xx.......|......kHhk......|......kHhk......|......kHhk......|......kHhk......|......kHhk......|......kHhk......|......kkkk......|................",
  ladder: "..kk........kk..|..kck......kck..|..kckkkkkkkkck..|..kccccccccccck.|..kckkkkkkkkck..|..kck......kck..|..kckkkkkkkkck..|..kccccccccccck.|..kckkkkkkkkck..|..kck......kck..|..kckkkkkkkkck..|..kccccccccccck.|..kckkkkkkkkck..|..kck......kck..|..kbk......kbk..|..kk........kk..",
  flower: "................|................|......xxx.......|.....xyyyx......|....xyyzyyx.....|....xyzwzyx.....|....xyyzyyx.....|.....xyyyx......|......xlx.......|.......l........|.......l..ll....|...ll...........|...l............|.....lll........|.......l........|.......l........",
  sapling: "................|......lll.......|....lllllll.....|...llLllLlll....|..lLllllllLll...|...ll...........|...l............|...llLlllll.....|....llhhll......|......hhl.......|.......hh.......|.......hh.......|.......hh.......|......hhhh......|................|................",
  mushroom: "................|................|................|.....xxxxxx.....|...xxyyyzyyxx...|..xyzyyyyyyyyx..|..xyyyyzyyyzyx..|..xxxxxxxxxxxx..|......kwck......|......kwck......|......kwck......|......kwck......|.....kwwcck.....|.....kkkkkk.....|................|................",
  grass: "................|................|...l......l.....|...ll....ll.l...|....l.l..l..l...|.l..lll.ll.ll...|.ll..ll.l..l.ll.|..l.lll.ll.l.l..|..ll.ll.ll.lll..|...ll...........|...l............|....lLllLLll....|....lLLlLLl.....|.....LLLLLl.....|................|................",
  bush: "................|................|..h.....h....h..|...h.h..h..h....|....hh.h..hh.h..|.h...h.h.h..h...|..hh..hhhh.h....|....h..hh.hh....|.....h.hhh......|......hhh.......|.......hh.......|.......hh.......|.......hh.......|......hhh.......|................|................",
  cane: "....l....l......|...ll...........|...l............|...lL..l.lL.lL..|...kk..l.kk.lL..|...lL.ll.lL.kk..|...lL.lL.lL.lL..|...lL.kk.lL.lL..|...kk.lL.kk.lL..|...lL.lL.lL.kk..|...lL.lL.lL.lL..|...lL.kk.lL.lL..|...kk.lL.kk.lL..|...lL.lL.lL.lL..|...lL.lL.lL.lL..|................",
  hanging: "..l..l...l..l...|..ll.L..ll..L.l.|..Ll.l...L.ll.l.|...L.ll.ll..L.L.|..ll..L.L..ll.l.|..l..ll.ll.L..l.|..L.ll...L.ll...|...ll...ll..L...|...L....l..ll...|...ll..ll..l....|....L..L...L....|....l..l...l....|...ll...........|...l............|................|................",
  pad: "................|................|................|................|.....llllll.....|...ll...........|...l............|.llLlllLlll.....|.lllLllLll......|.llllLLlllLLlll.|.lLLllLlllllLll.|..llllLlLllll...|...lllLlllll....|.....lllll......|................|................",
  star: "................|.......zz.......|.......zz.......|......zwwz......|..x...zwwz...x..|...xyyzwwzyyx...|...yyzwwwwzyy...|.zzzwwwwwwwwzzz.|.zzzwwwwwwwwzzz.|...yyzwwwwzyy...|...xyyzwwzyyx...|..x...zwwz...x..|......zwwz......|.......zz.......|.......zz.......|................",
  cloth: "................|..kkkk....kkkk..|.kcccckkkkccbbk.|.kcbbbccccbbbak.|.kcbabbbbbbabak.|.kbbbbabbabbbak.|..kbabbbbbbabk..|..kbbbbabbbbak..|..kcbabbbbabak..|..kbbbbbabbbak..|...kbabbbbbak...|...kbbbabbaak...|....kbbbbaak....|.....kabaak.....|......kkkk......|................",
};
/** Which drawing shows which thing. What is not here finds one by its group. */
const OF: Record<string, string> = {
  carrot: "carrot", roast_carrot: "roast",
  raw_trout: "trout", cooked_trout: "trout",
  stick: "stick", coal: "lump", charcoal: "lump", raw_iron: "lump", raw_copper: "lump", raw_gold: "lump", iron_ingot: "ingot", copper_ingot: "ingot", gold_ingot: "ingot", brick: "ingot", diamond: "gem", umbrite: "gem", glow_crystal: "gem", flint: "lump", clay_ball: "ball", leather: "leather", string: "string", feather: "feather", bone: "bone", gunpowder: "dust", sugar: "dust", paper: "paper", book: "book",
  wheat: "wheat", seeds: "seeds", egg: "egg", bowl: "bowl", mushroom_stew: "bowl", bucket: "bucket", water_bucket: "bucket", lava_bucket: "bucket", apple: "apple", golden_apple: "apple", bread: "bread", raw_beef: "meat", cooked_beef: "meat", raw_pork: "meat", cooked_pork: "meat", raw_mutton: "meat", cooked_mutton: "meat", raw_chicken: "leg", cooked_chicken: "leg", berries: "berries", pumpkin_pie: "pie",
  arrow: "arrow", glow_arrow: "arrow", wayspark: "star", storm_veil: "cloth", torch: "torch", ladder: "ladder", vines: "hanging", lily_pad: "pad", dandelion: "flower", poppy: "flower", cornflower: "flower", red_mushroom: "mushroom", brown_mushroom: "mushroom", short_grass: "grass", fern: "grass", dead_bush: "bush", sugar_cane: "cane",
};
function drawing(key: string, def: ItemDef | undefined): string | null {
  if (OF[key]) return OF[key];
  if (def?.tool) return ART[def.tool.kind] ? def.tool.kind : "stick";
  if (def?.armor) return def.armor.piece;
  return key.endsWith("_door") ? "door" : key.endsWith("_sapling") ? "sapling" : def?.group === "block" ? null : "ball";
}
function flat(key: string, name: string): Picture {
  const c = tone(key), leaf = key.endsWith("_sapling") ? LEAVES[key.split("_")[0]] : key === "vines" || key === "lily_pad" || key === "short_grass" || key === "fern" || key === "sugar_cane" ? c : "#5a9a3a";
  // What is held by a handle has the handle's own brown; a bucket shows what is in it.
  const second = name === "rod" ? "#ec4830" : name === "trout" ? (key === "raw_trout" ? "#de8b7a" : "#893c28") : name === "bucket" ? (key === "bucket" ? "#6d7174" : c) : name === "bowl" ? (key === "bowl" ? "#5e4226" : c) : name === "arrow" ? "#e9ebee" : name === "flint_and_steel" ? "#4a4d54" : name === "grapple" ? "#c9b27c" : name === "shears" ? "#a92f2a" : name === "torch" ? "#ff9a2e" : c;
  const body = name === "bucket" ? TONE.bucket : name === "bowl" ? TONE.bowl : name === "pie" ? "#d9a860" : c;
  const ink: Record<string, string> = {
    k: shade(body, name === "torch" || name === "stick" || name === "bow" ? 0.4 : 0.32), a: shade(body, 0.68), b: body, c: shade(body, 1.35), h: "#6b4a26", H: "#a07a47", i: "#c49a5e",
    x: shade(second, 0.72), y: second, z: shade(second, 1.45), w: name === "bow" ? "#d9d9d9" : "#ffffff", l: leaf, L: shade(leaf, 0.7),
  };
  return { size: 16, at: [...ART[name].split("|").join("")].map((p) => ink[p] ?? null) };
}

/** Runs of one color become one path, which keeps a picture at a few thousand letters. */
function write({ size, at }: Picture): string {
  const runs = new Map<string, string>();
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = at[y * size + x];
    if (!c) continue;
    let n = 1;
    while (x + n < size && at[y * size + x + n] === c) n++;
    runs.set(c, `${runs.get(c) ?? ""}M${x} ${y}h${n}v1h-${n}z`);
    x += n - 1;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">${[...runs].map(([c, d]) => `<path fill="${c}" d="${d}"/>`).join("")}</svg>`;
}
const cache = new Map<string, string>();
export function standInIcon(key: string): string {
  let url = cache.get(key);
  if (!url) {
    const def = itemDef(key), name = drawing(key, def);
    cache.set(key, url = `data:image/svg+xml,${encodeURIComponent(write(name ? flat(key, name) : solid(key, blockDef(placedBlock(key)))))}`);
  }
  return url;
}
