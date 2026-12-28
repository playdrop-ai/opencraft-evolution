/**
 * What real matter gives back: linear albedo by block, in the range that has been measured on the real thing. Nothing
 * here is brighter or more colourful than nature to look nicer; the light has to do that.
 *
 * This table stands in until the photographed maps are there, and keeps the old and the new names of the blocks. It is
 * also what the light that bounces reads for its colours.
 */
export type Albedo = readonly [number, number, number];
/** Mean colour, and how far its darkest and lightest parts lie from it: 0.4 is 40 percent. */
interface Matter { color: Albedo; spread: number }

const m = (r: number, g: number, b: number, spread = 0.35): Matter => ({ color: [r, g, b], spread });

/** Luminance of each in brackets. */
export const MATTER = {
  soil: m(0.115, 0.08, 0.052, 0.45),          // dry brown earth (0.085)
  soilDeep: m(0.075, 0.052, 0.035, 0.45),     // moist, from below the turf (0.056)
  coarse: m(0.16, 0.118, 0.08, 0.5),          // stony, light (0.125)
  mud: m(0.052, 0.04, 0.029, 0.35),           // wet, black brown (0.04)
  clay: m(0.24, 0.215, 0.185, 0.18),          // grey clay (0.22)
  grass: m(0.082, 0.1, 0.034, 0.42),          // short pasture seen from above (0.092)
  grassDry: m(0.2, 0.165, 0.08, 0.4),         // summer straw (0.17)
  litter: m(0.105, 0.066, 0.038, 0.5),        // needles and old leaves (0.072)
  snow: m(0.83, 0.86, 0.9, 0.06),             // (0.85)
  ice: m(0.5, 0.58, 0.63, 0.12),
  sand: m(0.4, 0.32, 0.215, 0.2),             // dry beach (0.33)
  redSand: m(0.36, 0.17, 0.085, 0.24),        // (0.205)
  gravel: m(0.23, 0.215, 0.195, 0.5),
  stone: m(0.215, 0.208, 0.196, 0.35),        // weathered grey rock (0.21)
  stoneDark: m(0.095, 0.094, 0.096, 0.35),    // slate, basalt (0.094)
  granite: m(0.29, 0.225, 0.19, 0.4),
  diorite: m(0.42, 0.41, 0.395, 0.4),
  limestone: m(0.44, 0.415, 0.36, 0.2),       // (0.417)
  sandstone: m(0.42, 0.315, 0.2, 0.24),
  redStone: m(0.31, 0.15, 0.085, 0.3),        // canyon sandstone (0.18)
  mossy: m(0.105, 0.12, 0.062, 0.5),
  lavaRock: m(0.05, 0.047, 0.046, 0.4),
  barkOak: m(0.145, 0.112, 0.082, 0.5),       // (0.117)
  barkBirch: m(0.52, 0.5, 0.455, 0.35),
  barkSpruce: m(0.12, 0.085, 0.062, 0.5),
  heartOak: m(0.33, 0.225, 0.13, 0.25),       // cut wood
  heartBirch: m(0.47, 0.36, 0.235, 0.18),
  heartSpruce: m(0.21, 0.135, 0.075, 0.25),
  leafOak: m(0.06, 0.092, 0.026, 0.45),       // (0.08)
  leafBirch: m(0.1, 0.125, 0.035, 0.4),
  leafSpruce: m(0.032, 0.052, 0.024, 0.4),
  leafAutumn: m(0.21, 0.105, 0.026, 0.5),     // (0.12)
  plant: m(0.075, 0.115, 0.035, 0.45),
  reed: m(0.2, 0.18, 0.085, 0.4),
  brick: m(0.24, 0.095, 0.062, 0.3),
  brickStone: m(0.2, 0.195, 0.185, 0.25),
  thatch: m(0.27, 0.205, 0.11, 0.4),
  iron: m(0.36, 0.34, 0.32, 0.3),
  woolWhite: m(0.68, 0.65, 0.59, 0.12),
  ropeCloth: m(0.33, 0.26, 0.17, 0.3),
  coal: m(0.022, 0.021, 0.021, 0.4),
} as const satisfies Record<string, Matter>;
export type MatterName = keyof typeof MATTER;

/** side / top / bottom of a block. Missing entries repeat the side. */
type Sides = readonly [MatterName, MatterName?, MatterName?];

/** The blocks of 2.0, then the names of 1.x that stand for the same matter. */
export const NATURAL: Record<string, Sides> = {
  grass_block: ["soil", "grass", "soilDeep"], dirt: ["soil"], coarse_dirt: ["coarse"], forest_floor: ["soil", "litter", "soilDeep"], snowy_grass: ["soil", "snow", "soilDeep"], snow_block: ["snow"], snow_layer: ["snow"], ice: ["ice"],
  sand: ["sand"], red_sand: ["redSand"], gravel: ["gravel"], clay: ["clay"], farmland: ["soil", "soilDeep"], mud: ["mud"],
  stone: ["stone"], cobblestone: ["stone"], mossy_cobblestone: ["mossy"], granite: ["granite"], diorite: ["diorite"], andesite: ["brickStone"], limestone: ["limestone"], dark_stone: ["stoneDark"], sandstone: ["sandstone"], red_sandstone: ["redStone"], obsidian: ["coal"], bedrock: ["stoneDark"],
  oak_log: ["barkOak", "heartOak", "heartOak"], birch_log: ["barkBirch", "heartBirch", "heartBirch"], spruce_log: ["barkSpruce", "heartSpruce", "heartSpruce"],
  oak_leaves: ["leafOak"], birch_leaves: ["leafBirch"], spruce_leaves: ["leafSpruce"], oak_planks: ["heartOak"], birch_planks: ["heartBirch"], spruce_planks: ["heartSpruce"],
  coal_ore: ["stone"], iron_ore: ["stone"], copper_ore: ["stone"], gold_ore: ["stone"], diamond_ore: ["stone"], umbrite_ore: ["stoneDark"],
  short_grass: ["plant"], fern: ["leafOak"], sugar_cane: ["leafBirch"], dead_bush: ["barkOak"], cactus: ["plant"], wheat: ["reed"], carrots: ["plant"], vines: ["leafOak"], lily_pad: ["leafOak"], berry_bush: ["leafOak"],
  stone_bricks: ["brickStone"], mossy_stone_bricks: ["mossy"], bricks: ["brick"], iron_bars: ["iron"], hay_bale: ["thatch"], thatch: ["thatch"], ladder: ["heartOak"], bookshelf: ["heartOak"], crafting_table: ["heartOak"], furnace: ["stone"], chest: ["heartOak"],

  loam: ["soil"], mossturf: ["soil", "grass", "soilDeep"], sunturf: ["soil", "grassDry", "soilDeep"], frostturf: ["soil", "snow", "soilDeep"], palesand: ["sand"], rustsand: ["redSand"], siltclay: ["clay"], peat: ["mud"],
  greyshale: ["stone"], bandrock: ["redStone", "sandstone", "sandstone"], chalkstone: ["limestone"], pillarstone: ["stoneDark"], emberrock: ["lavaRock"], worldroot: ["stoneDark"],
  emberbark_trunk: ["barkOak", "heartOak", "heartOak"], emberbark_leaves: ["leafAutumn"], emberbark_boards: ["heartOak"], emberbark_beam: ["heartOak"],
  palewillow_trunk: ["barkBirch", "heartBirch", "heartBirch"], palewillow_leaves: ["leafBirch"], palewillow_boards: ["heartBirch"], palewillow_beam: ["heartBirch"],
  tallspire_trunk: ["barkSpruce", "heartSpruce", "heartSpruce"], tallspire_leaves: ["leafSpruce"], tallspire_boards: ["heartSpruce"], tallspire_beam: ["heartSpruce"],
  cindercoal_seam: ["stone"], verdel_seam: ["stone"], skysteel_seam: ["stone"], sunglass_seam: ["stone"], umbrite_seam: ["stoneDark"],
  ribbon_reed: ["plant"], moonfern: ["leafOak"], cragberry: ["leafOak"], goldbroom: ["reed"],
  shale_brick: ["brickStone"], chalk_tile: ["limestone"], kiln_brick: ["brick"], woven_mat: ["ropeCloth"], rope_ladder: ["ropeCloth"],
  slatted_door: ["heartOak"], fence_rail: ["heartOak"], board_half: ["heartOak"], board_stair: ["heartOak"], shale_half: ["brickStone"], shale_stair: ["brickStone"], chalk_half: ["limestone"], chalk_stair: ["limestone"], kiln_half: ["brick"], kiln_stair: ["brick"], thatch_half: ["thatch"], thatch_stair: ["thatch"],
  makers_table: ["heartOak"], clay_kiln: ["brick"], loom: ["heartOak"], basket: ["ropeCloth"], hammock: ["ropeCloth"], signal_flag: ["ropeCloth"], waylamp_dark: ["limestone"], waylamp_lit: ["limestone"],
};

/** Four tones from dark to light for a side (0 side, 1 top, 2 bottom) of a block, linear. Null where the table says nothing. */
export function naturalTones(key: string, side: number): Albedo[] | null {
  const sides = NATURAL[key];
  return sides ? tonesOf(sides[side] ?? sides[0]) : null;
}
export function tonesOf(name: MatterName): Albedo[] {
  const { color, spread } = MATTER[name];
  return [1 - spread, 1 - spread * 0.35, 1 + spread * 0.35, 1 + spread].map((k) => color.map((v) => Math.min(0.92, v * k)) as unknown as Albedo);
}
/** For everything the table does not name: a painted colour as matter would show it, duller and darker. */
export function subdued(c: Albedo): Albedo {
  const grey = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  return c.map((v) => Math.min(0.85, Math.max(0.004, (v + (grey - v) * 0.32) * 0.72))) as unknown as Albedo;
}
