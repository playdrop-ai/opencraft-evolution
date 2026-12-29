/**
 * The colours of the land beyond the blocks, taken from the photos that lie on the blocks themselves: what `ground/maps.ts` measures for natural matter, the
 * mean of the leaf cards, and `natural.ts` for what was made by hand. So a slope keeps its colour where the blocks end, where the round net ends, and when
 * one of the photos is changed. Nothing here is a colour of its own but the lake, which is no matter of the ground.
 */
import { linearOf } from "../../../art/bible";
import { matterOf } from "../../../world/matter";
import { Tones } from "../../core/far-tile";
import { meanOf } from "./ground/maps";
import { MATTER, NATURAL, subdued } from "./natural";
import { CARDS } from "./stuff-table";
import type { Palette } from "./survey";

type Colour = readonly [number, number, number];
/** Leaves of a whole crown lie half in the shade of each other. The net draws that shade, the ridges only know its mean. */
const CROWN = 0.6;

/** Mean albedo of a block as Real shows it, from above or from the side. */
export function shownColour(key: string, slot: "top" | "side"): Colour {
  const matter = matterOf(key); if (matter !== "none") return meanOf(matter);
  if (key in CARDS) return CARDS[key as keyof typeof CARDS].mean;
  const made = NATURAL[key]; return made ? MATTER[(slot === "top" ? made[1] : undefined) ?? made[0]].color : subdued(linearOf(key, slot));
}

/** For the round net. The same object for every start of the style, so tiles that are already cut stay right. */
export const farTones = new Tones(shownColour);

/** For the ridges behind it. Their worker gets plain numbers, for it must not load the photo tables or three. */
export function farPalette(): Palette {
  return { wood: CARDS.oak_leaves.mean.map((v) => v * CROWN), grass: meanOf("grass"), stone: meanOf("stone"), sand: meanOf("sand"), red: meanOf("red_sand"), snow: meanOf("snow"), lake: [0.034, 0.071, 0.087] };
}
