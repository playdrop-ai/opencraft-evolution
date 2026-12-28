/** Which blocks play which part in Real's shaders. */
import { BLOCK } from "../../../content/blocks";
import { int, type N } from "./tsl";

const anyOf = (keys: readonly string[]) => (block: N): N => keys.map((k) => block.equal(int(BLOCK[k])) as N).reduce((a, b) => a.or(b));
/** Earth with something else on top of it, which hangs over its edge. */
export const TURF = ["grass_block", "forest_floor", "snowy_grass"] as const;
export const isTurf = anyOf(TURF);
/** Snow, wherever its top is seen. */
export const isSnow = anyOf(["snowy_grass", "snow_block", "snow_layer"]);
/** Minerals that lie in common stone: the ores follow each other in the list of blocks. */
export const isSeam = (block: N): N => block.greaterThanEqual(int(BLOCK.coal_ore)).and(block.lessThanEqual(int(BLOCK.umbrite_ore)));
/** The stone they lie in. */
export const HOST = BLOCK.stone;
/** Trunks and bales, which lie down as they are laid. */
export const isLog = anyOf(["oak_log", "birch_log", "spruce_log"]);
