/** Every drawing of the land by its name. A name never says which block shows it: that is in src/art/shown.ts. */
import * as B from "./built";
import { cracks, CRACK_STEPS } from "./cracks";
import * as G from "./ground";
import * as H from "./hoard";
import * as L from "./liquid";
import * as P from "./plants";
import * as R from "./rock";
import { settled, type Tile } from "./tile";
import * as W from "./wood";

export interface Drawing {
  draw(frame: number): Tile;
  /** Pictures that follow each other, 1 for a thing that keeps still. */
  frames: number;
  /** Pictures a second. */
  pace: number;
}
/** `inks`: how many colours the drawing may keep. Most are drawn with fewer than that. */
const still = (draw: () => Tile, inks = 12): Drawing => ({ draw: () => settled(draw(), inks), frames: 1, pace: 0 });
const moving = (draw: (frame: number) => Tile, frames: number, pace: number): Drawing => ({ draw, frames, pace });

const wood = (w: W.Wood): Record<string, Drawing> => ({
  [`${w}_bark`]: still(() => W.bark(w), 8), [`${w}_rings`]: still(() => W.rings(w), 9), [`${w}_leaves`]: still(() => W.leaves(w)), [`${w}_planks`]: still(() => W.planks(w), 8),
  [`${w}_door_top`]: still(() => W.door(w, 0), 14), [`${w}_door_foot`]: still(() => W.door(w, 1), 14), [`${w}_sapling`]: still(() => W.sapling(w)), [`${w}_trapdoor`]: still(() => W.hatch(w), 12),
});
const many = (n: number, name: string, draw: (k: number) => Tile): Record<string, Drawing> => Object.fromEntries(Array.from({ length: n }, (_, k) => [`${name}_${k}`, still(() => draw(k))]));

/** In this order they lie in the texture arrays. New ones go wherever they belong: nothing outside keeps a number. */
export const DRAWINGS: Readonly<Record<string, Drawing>> = {
  dirt: still(G.dirt), grass_top: still(G.grassTop), grass_side: still(G.grassSide, 26), coarse_dirt: still(G.coarseDirt), litter_top: still(G.litterTop), litter_side: still(G.litterSide, 26),
  snow: still(G.snow), snowy_side: still(G.snowySide, 26), ice: still(G.ice), sand: still(G.sand), red_sand: still(G.redSand), gravel: still(G.gravel, 7), clay: still(G.clay), mud: still(G.mud),
  farmland_dry: still(G.farmlandDry), farmland_wet: still(G.farmlandWet),
  stone: still(R.stone), cobblestone: still(R.cobble, 8), mossy_cobblestone: still(R.mossyCobble, 12), granite: still(R.granite), diorite: still(R.diorite), andesite: still(R.andesite),
  limestone: still(R.limestone), dark_stone: still(R.darkStone), obsidian: still(R.obsidian), bedrock: still(R.bedrock),
  sandstone: still(R.sandstone, 7), sandstone_top: still(R.sandstoneTop), sandstone_foot: still(R.sandstoneFoot),
  red_sandstone: still(R.redSandstone, 7), red_sandstone_top: still(R.redSandstoneTop), red_sandstone_foot: still(R.redSandstoneFoot),
  stone_bricks: still(R.stoneBricks, 7), mossy_stone_bricks: still(R.mossyStoneBricks, 11), bricks: still(R.bricks, 9),
  ...Object.fromEntries(Object.entries(R.ORES).map(([k, tones]) => [k, still(() => (k === "umbrite_ore" ? R.ore(R.darkStone(), tones, "*5") : R.ore(R.stone(), tones)))])),
  glow_crystal: still(R.glowCrystal),
  coal_block: still(H.lumps), copper_block: still(() => H.bars("copper")), iron_block: still(() => H.bars("iron")), gold_block: still(() => H.bars("gold")), diamond_block: still(H.gems),
  ...wood("oak"), ...wood("birch"), ...wood("spruce"),
  short_grass: still(P.shortGrass), fern: still(P.fern), dandelion: still(P.dandelion), poppy: still(P.poppy), cornflower: still(P.cornflower),
  red_mushroom: still(P.redMushroom), brown_mushroom: still(P.brownMushroom), sugar_cane: still(P.sugarCane), dead_bush: still(P.deadBush),
  cactus_side: still(P.cactusSide), cactus_top: still(P.cactusTop), pumpkin_side: still(P.pumpkinSide, 8), pumpkin_top: still(P.pumpkinTop), jack_face: still(P.jackFace, 12), lily_pad: still(P.lilyPad), vines: still(P.vines),
  ...many(8, "wheat", P.wheat), ...many(4, "carrots", P.carrots), ...many(4, "berry_bush", P.berryBush),
  glass: still(B.glass), glass_edge: still(B.glassEdge), amber_glass: still(B.amberGlass), iron_bars: still(B.ironBars), iron: still(B.ironPlate),
  white_wool: still(() => B.wool("white")), red_wool: still(() => B.wool("red")), yellow_wool: still(() => B.wool("yellow")), green_wool: still(() => B.wool("green")), blue_wool: still(() => B.wool("blue")),
  bookshelf: still(B.bookshelf, 18), hay_side: still(B.hayside), hay_top: still(B.hayTop), thatch: still(B.thatch), ladder: still(B.ladder),
  table_top: still(B.tableTop, 14), table_front: still(B.tableFront, 18), table_side: still(B.tableSide, 18),
  furnace_side: still(B.furnaceSide, 9), furnace_top: still(B.furnaceTop), furnace_front: still(B.furnaceFront, 12), furnace_lit: moving(B.furnaceLit, 4, 6),
  chest_front: still(B.chestFront, 12), chest_side: still(B.chestSide, 10), chest_top: still(B.chestTop, 10),
  bed_head: still(B.bedHead), bed_foot: still(B.bedFoot), bed_side_head: still(() => B.bedSide(true)), bed_side_foot: still(() => B.bedSide(false)), bed_end_head: still(() => B.bedEnd(true)), bed_end_foot: still(() => B.bedEnd(false)),
  torch: still(B.torch), torch_top: still(B.torchTop), lantern: still(() => B.lantern(false)), lantern_hanging: still(() => B.lantern(true)), lantern_top: still(B.lanternTop),
  flames: moving(B.flames, 8, 10), campfire_side: still(B.campfireSide), campfire_top: still(B.campfireTop), keg_side: still(B.kegSide, 12), keg_top: still(B.kegTop, 10), flag_cloth: still(B.flagCloth, 9), flag_pole: still(B.pole),
  brazier_side: still(B.brazierSide), brazier_lit: still(() => B.brazierTop(true)), brazier_cold: still(() => B.brazierTop(false)),
  waylamp_dark: still(B.waylampDark), waylamp_lit: still(B.waylampLit), waylamp_dark_top: still(() => B.waylampTop(false)), waylamp_lit_top: still(() => B.waylampTop(true)),
  water: moving(L.water, L.WATER_FRAMES, 5), water_flow: moving(L.waterFlow, L.WATER_FRAMES, 10), lava: moving(L.lava, L.LAVA_FRAMES, 3), lava_flow: moving(L.lavaFlow, L.LAVA_FRAMES, 3), glowspring: moving(L.glowspring, L.GLOW_FRAMES, 5),
  ...many(CRACK_STEPS, "crack", cracks),
};
export const DRAWING_NAMES: readonly string[] = Object.keys(DRAWINGS);
const drawn = new Map<string, Tile>();
/** The finished tile of a drawing. Kept, as icons, things in the hand and three looks ask for the same ones. */
export function tileOf(name: string, frame = 0): Tile {
  const key = `${name}:${frame}`; let t = drawn.get(key);
  if (!t) drawn.set(key, (t = (DRAWINGS[name] ?? DRAWINGS.dirt).draw(frame)));
  return t;
}
