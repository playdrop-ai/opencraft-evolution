/** One icon as pixels. No page and no graphics card needed, so workers, tests and node tools paint them too. */
import type { StyleId } from "../contract";
import { BLOCK, BLOCKS } from "../content/blocks";
import { placedBlock } from "../content/items";
import { finish, Picture } from "./icons/canvas";
import { paintBlock } from "./icons/block";
import { paintFlat } from "./icons/flat";
import { formOf, nameOfThing } from "./icons/forms";
import { forgetSkins, skinOf } from "./icons/skins";
import { unturned } from "./shown";
import { pictureOfThing } from "./styles/toon-things";
import { tileOf } from "./tiles";
import { itemTile } from "./tiles/items";

/** Four times the size of a drawing, so that Pixel shows every texel as a clean square. */
export const DEFAULT_ICON_SIZE = 64;
export const forgetPatches = forgetSkins;

/** RGBA bytes, first row up. An unknown key gives an empty picture. */
export function renderIcon(key: string, style: StyleId, size = DEFAULT_ICON_SIZE): Uint8ClampedArray<ArrayBuffer> {
  const tile = itemTile(key), block = tile ? null : BLOCKS[placedBlock(key) || BLOCK[key] || 0];
  // Toon paints what one carries with its own hand: the same parts as the thing in the hand and on the ground.
  const own = style === "toon" ? pictureOfThing(nameOfThing(key, block), size) : null;
  if (own) return own;
  const p = new Picture(size);
  if (tile) paintFlat(p, [skinOf(style, `item ${key}`, () => tile)], style);
  else if (block?.id) {
    const form = formOf(block);
    if ("boxes" in form) paintBlock(p, block, form.boxes, style);
    else paintFlat(p, form.card.map((s) => { const skin = skinOf(style, s.tile, () => tileOf(s.tile)); return (x, y, out) => skin(...unturned(s, x, y), out); }), style);
  }
  finish(p, style);
  return p.bytes();
}
