/**
 * Which drawing a block shows on which side, in every state. One rule for all looks.
 *
 * Tiles are drawn as somebody in front of the side sees them: left is left, the first row is up. On tops and undersides the first
 * row lies to the north (-Z) and left is west (-X). The looks turn that into the coordinates of the mesh, see `placeOnTile`.
 */
import { BLOCKS, stageOf, type BlockDef } from "../content/blocks";
import { makeState } from "../contract";
import { AXIS_X, AXIS_Z, V_DIMMED, V_DOOR_FLIP, V_DOOR_TOP, V_FALLING, V_HEAD, V_HIGH, V_OPEN, V_UPPER, V_WET } from "../world/variants";
import { DRAWINGS } from "./tiles";

/** How a tile may be turned from cell to cell, so that a wide field does not repeat: not at all, left for right, both mirrors, or any of the eight ways. */
export type Loose = 0 | 1 | 2 | 3;
export interface Shown { tile: string; /** Quarter turns, clockwise. */ turn: number; /** Left for right, after the turn. */ mirror: boolean; loose: Loose }

/** Faces of the contract: 0 +X, 1 -X, 2 +Y, 3 -Y, 4 +Z, 5 -Z, 6 a card. */
const TOP = 2, FOOT = 3, FACES = 7;
/** The face a facing looks out of. */
const OUT_OF = [0, 1, 4, 5] as const;
/** The facing at the left hand of somebody who looks at a side: of faces 0, 1, 4 and 5. */
const LEFT_OF: Readonly<Record<number, number>> = { 0: 2, 1: 3, 4: 1, 5: 0 };
/** Quarter turns that bring the first row of a top to a facing. */
const TURN_TO = [1, 3, 2, 0] as const;

const LOOSE: Readonly<Record<string, Loose>> = {
  dirt: 3, grass_top: 3, coarse_dirt: 3, litter_top: 3, snow: 3, sand: 3, red_sand: 3, gravel: 3, clay: 3, mud: 3, ice: 3, granite: 3, diorite: 3, andesite: 3, bedrock: 3, obsidian: 3, glow_crystal: 3,
  sandstone_foot: 3, red_sandstone_foot: 3, hay_top: 3, water: 2, white_wool: 3, red_wool: 3, yellow_wool: 3, green_wool: 3, blue_wool: 3, lily_pad: 3, brazier_lit: 3, brazier_cold: 3,
  stone: 2, dark_stone: 2, limestone: 2, oak_leaves: 2, birch_leaves: 2, spruce_leaves: 2, thatch: 1, cobblestone: 1, mossy_cobblestone: 1,
  grass_side: 1, litter_side: 1, snowy_side: 1, coal_ore: 1, iron_ore: 1, copper_ore: 1, gold_ore: 1, diamond_ore: 1, umbrite_ore: 1, short_grass: 1, fern: 1, dead_bush: 1, dandelion: 1, poppy: 1, cornflower: 1, wheat_7: 1,
};
/** Blocks whose three kinds of side differ and never turn: side, top and underside. */
const THREE: Readonly<Record<string, readonly [string, string, string]>> = {
  grass_block: ["grass_side", "grass_top", "dirt"], snowy_grass: ["snowy_side", "snow", "dirt"], forest_floor: ["litter_side", "litter_top", "dirt"],
  sandstone: ["sandstone", "sandstone_top", "sandstone_foot"], red_sandstone: ["red_sandstone", "red_sandstone_top", "red_sandstone_foot"],
  cactus: ["cactus_side", "cactus_top", "cactus_top"], pumpkin: ["pumpkin_side", "pumpkin_top", "pumpkin_top"], bookshelf: ["bookshelf", "oak_planks", "oak_planks"],
  glass_pane: ["glass", "glass_edge", "glass_edge"], iron_bars: ["iron_bars", "iron", "iron"], powder_keg: ["keg_side", "keg_top", "keg_top"],
  campfire: ["campfire_side", "campfire_top", "campfire_top"], torch: ["torch", "torch_top", "oak_bark"],
  waylamp_dark: ["waylamp_dark", "waylamp_dark_top", "waylamp_dark_top"], waylamp_lit: ["waylamp_lit", "waylamp_lit_top", "waylamp_lit_top"],
};
/** Blocks cut from another block, and those whose drawing has another name. */
const CUT: Readonly<Record<string, string>> = { snow_block: "snow", snow_layer: "snow", stone_brick: "stone_bricks", brick: "bricks", cobblestone_wall: "cobblestone" };

const plain = (tile: string, turn = 0, mirror = false): Shown => ({ tile, turn, mirror, loose: turn || mirror ? 0 : LOOSE[tile] ?? 0 });
const three = ([side, top, foot]: readonly [string, string, string], face: number): Shown => plain(face === TOP ? top : face === FOOT ? foot : side);
/** Something with a grain along one axis: bark or bound straw on its sides, a cut at its ends. */
function along(side: string, end: string, axis: number, face: number): Shown {
  const lies = axis === AXIS_X ? 0 : axis === AXIS_Z ? 2 : 1;
  if (face >> 1 === lies) return plain(end);
  // The grain of the drawing runs up: along Y on walls, along Z on tops. Where the axis runs to the side instead, the tile lies down.
  const up = face >> 1 === 1 ? 2 : 1;
  return plain(side, lies === up ? 0 : 1);
}
function door(wood: string, v: number, face: number): Shown {
  const tile = `${wood}_door_${v & V_DOOR_TOP ? "top" : "foot"}`, shut = v & 3, swung = [2, 3, 1, 0][shut] ^ (v & V_DOOR_FLIP ? 1 : 0);
  if (face === TOP || face === FOOT) return plain(`${wood}_planks`);
  // The handle is drawn at the right hand. The hinge side is where the open leaf stands, or where the closed one stood.
  return plain(tile, 0, LEFT_OF[face] !== (v & V_OPEN ? shut : swung));
}
/** The leaf of a trapdoor is drawn with its hinges in the first row; its edges are the boards it is cut from. */
function hatch(wood: string, v: number, face: number): Shown {
  const flat = face === TOP || face === FOOT, tile = `${wood}_trapdoor`, hinge = (v & 3) ^ 1;
  if (!(v & V_OPEN)) return flat ? plain(tile, TURN_TO[hinge]) : plain(`${wood}_planks`);
  return !flat && (face === OUT_OF[hinge] || face === OUT_OF[hinge ^ 1]) ? plain(tile, v & V_HIGH ? 0 : 2) : plain(`${wood}_planks`);
}
function bed(v: number, face: number): Shown {
  const head = (v & V_HEAD) !== 0, to = v & 3, part = head ? "head" : "foot";
  if (face === TOP) return plain(`bed_${part}`, TURN_TO[to]);
  if (face === FOOT) return plain("oak_planks");
  if (face === OUT_OF[to] || face === OUT_OF[to ^ 1]) return plain(`bed_end_${part}`);
  // Along the side the head lies at the left of the drawing.
  return plain(`bed_side_${part}`, 0, LEFT_OF[face] !== to);
}

/** What `block` shows on `face` in state `variant`. */
export function shownOn(b: BlockDef, variant: number, face: number): Shown {
  const { key } = b, wall = face !== TOP && face !== FOOT, front = OUT_OF[variant & 3], wood = /^(oak|birch|spruce)_(.*)$/.exec(key);
  if (wood) switch (wood[2]) {
    case "log": return along(`${wood[1]}_bark`, `${wood[1]}_rings`, variant & 3, face);
    case "leaves": case "planks": case "sapling": return plain(key);
    case "door": return door(wood[1], variant, face);
    case "trapdoor": return hatch(wood[1], variant, face);
    default: return plain(`${wood[1]}_planks`);
  }
  switch (key) {
    case "hay_bale": return along("hay_side", "hay_top", variant & 3, face);
    case "farmland": return wall || face === FOOT ? plain("dirt") : plain(variant & V_WET ? "farmland_wet" : "farmland_dry");
    case "wheat": case "carrots": case "berry_bush": return plain(`${key}_${Math.min(stageOf(makeState(b.id, variant)), b.stages! - 1)}`);
    case "crafting_table": return wall ? plain(face < 4 ? "table_front" : "table_side") : plain(face === TOP ? "table_top" : "oak_planks");
    case "jack_o_lantern": return plain(!wall ? "pumpkin_top" : face === front ? "jack_face" : "pumpkin_side");
    case "furnace": return !wall ? plain("furnace_top") : face === front ? plain(variant & V_DIMMED ? "furnace_front" : "furnace_lit") : plain("furnace_side");
    case "chest": return !wall ? plain("chest_top", (variant & 3) < 2 ? 1 : 0) : plain(face === front ? "chest_front" : "chest_side");
    case "bed": return bed(variant, face);
    case "lantern": return plain(wall ? (variant & V_UPPER ? "lantern_hanging" : "lantern") : "lantern_top");
    case "signal_flag": return plain("flag_cloth");
    case "brazier": return plain(face !== TOP ? "brazier_side" : variant & V_DIMMED ? "brazier_cold" : "brazier_lit");
    case "water": case "lava": return plain(wall || variant & V_FALLING ? `${key}_flow` : key);
  }
  if (THREE[key]) return three(THREE[key], face);
  const whole = key.replace(/_(slab|stairs)$/, ""), name = CUT[whole] ?? whole;
  // Slabs and steps of sandstone have the beds and the top of the whole block.
  return THREE[name] ? three(THREE[name], face) : plain(name);
}

/** Blocks that look the same in every state would fill the table 64 times over; so states that show nothing new are folded together here. */
export const FACE_STRIDE = 8, VARIANTS = 64;
export const facesOf = (b: BlockDef, variant: number): Shown[] => Array.from({ length: FACES }, (_, f) => shownOn(b, variant, f));
/** Every name in use, for tests. */
export function namesInUse(): Set<string> {
  const out = new Set<string>();
  for (const b of BLOCKS) if (b.id) for (let v = 0; v < VARIANTS; v++) for (const s of facesOf(b, v)) out.add(s.tile);
  return out;
}
export const isDrawn = (name: string): boolean => Object.hasOwn(DRAWINGS, name);

/** From the coordinates of the mesh (u, v inside the cell, 0 to 1) to those of a tile (from the left, from the top): the looks do the same in their shaders. */
export function placeOnTile(face: number, u: number, v: number): [number, number] {
  const flat = face === TOP || face === FOOT;
  return [face === 0 || face === 5 ? 1 - u : u, flat ? v : 1 - v];
}
/** Undoes the turn and the mirror of a `Shown`: which place of the drawing lies at (x, y) of the side. */
export function unturned(s: { turn: number; mirror: boolean }, x: number, y: number): [number, number] {
  if (s.mirror) x = 1 - x;
  for (let k = 0; k < s.turn; k++) [x, y] = [y, 1 - x];
  return [x, y];
}
