import { BLOCKS } from "../content/blocks";
import { EMBER_SPARK, ITEMS } from "../content/items";

/** Four times the size of a drawing, so that Pixel shows every texel as a clean square. */
export const DEFAULT_ICON_SIZE = 64;

/** Every key that has a picture: all items, every block (for editors and captions) and the flying spark. */
export const ICON_KEYS: readonly string[] = [...new Set([...ITEMS.map((d) => d.key), ...BLOCKS.filter((b) => b.key !== "air").map((b) => b.key), EMBER_SPARK])];
