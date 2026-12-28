/**
 * Which layer of a texture array holds which drawing. Voxel and Toon keep every drawing once, without its later frames:
 * their water and fire move by themselves. Pixel has a longer list of its own, see src/render/styles/pixel/tiles.ts.
 */
import { BLOCKS } from "../content/blocks";
import { shownOn, type Shown } from "./shown";
import { landNames, placesOf } from "./tiles/pack";

/** Every drawing that a block shows in some state, and the cracks, in the order of their layers. */
export const LAND_NAMES: readonly string[] = landNames();
export const { places: PLACES, layers: LAYER_COUNT } = placesOf(LAND_NAMES, false);

/** What a block shows on a side while it is carried, lies on the ground or stands in a slot of the pack. */
export function carriedOn(block: number, face: number): Shown {
  const b = BLOCKS[block];
  return shownOn(b, b.fresh ?? 0, face);
}

/** Blocks that wear the picture of another one, by key. Drawings say that themselves now (src/art/shown.ts); the Real look still asks. */
export const BORROW: Readonly<Record<string, string>> = {};
