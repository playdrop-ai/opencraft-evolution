/** Colours of loose things, linear light: taken from the shared surfaces, so a crumb always matches its block. */
import type { CreatureKind } from "../../contract";
import { itemTones, LAMP_LIGHT, surfaceFor } from "../../art/bible";
import type { BlockDef } from "../../content/blocks";
import type { Paints } from "../core/particles";
import { hexLinear } from "../core/tsl";

export const paints = (...hex: string[]): Paints => hex.map(hexLinear);
const toward = (hex: string, other: string, share: number): string => {
  const at = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  return `#${[1, 3, 5].map((i) => Math.round(at(hex, i) + (at(other, i) - at(hex, i)) * share).toString(16).padStart(2, "0")).join("")}`;
};

export interface BlockPaints { /** Pieces of the block. */ bits: Paints; /** The dust it gives, paler and closer together. */ dust: Paints; /** Turned-up ground in a footprint. */ dent: readonly [number, number, number] }
const known = new Map<number, BlockPaints>();
/** Colours of a block's debris. Worked out once per block. */
export function blockPaints(block: BlockDef): BlockPaints {
  let p = known.get(block.id);
  if (p) return p;
  const side = surfaceFor(block.id, "side"), top = surfaceFor(block.id, "top"), veined = block.family === "seam";
  const bits = [side.tones[1], side.tones[2], side.tones[3], top.tones[2]];
  // A seam shows what is in it: the crystal comes out among the rock.
  if (veined) bits.push(side.accent, side.accent);
  p = { bits: paints(...bits), dust: paints(toward(side.tones[2], "#e8dfd0", 0.28), toward(side.tones[3], "#f2eadc", 0.25), toward(top.tones[2], "#e8dfd0", 0.3)), dent: hexLinear(toward(top.tones[1], "#2a2630", 0.12)) };
  known.set(block.id, p);
  return p;
}

const items = new Map<string, Paints>();
export function itemPaints(item: string): Paints {
  let p = items.get(item);
  if (!p) {
    const [, , mid, pale] = itemTones(item);
    items.set(item, (p = paints(mid, pale, mid)));
  }
  return p;
}

/** Fluff, chips and scraps a creature loses when it is hit: the main colours of its body. */
export const CREATURE_PAINTS: Readonly<Record<CreatureKind | "maker", Paints>> = {
  maker: paints("#4f7fae", "#b98a68", "#4a4038"), cow: paints("#5c4332", "#e6e0d6", "#8a6a52"), pig: paints("#eaa39c", "#d98983"), sheep: paints("#f1ede4", "#d8d2c6"), chicken: paints("#fbfaf5", "#e4dfd2", "#d23a2a"),
  horse: paints("#8a5c36", "#4c3423", "#b98a5c"), wolf: paints("#b9b6b0", "#8b8781", "#e6e2da"), fish: paints("#9fb4bd", "#d7e2e4", "#6d8894"),
  zombie: paints("#6f8f5a", "#4e6f8a", "#59503e"), skeleton: paints("#dcd8ca", "#b5b0a0"), spider: paints("#3b332f", "#57493f", "#a02a22"),
  emberwisp: paints("#ff8a3c", "#ffd58a", "#2a2226"), hushling: paints("#7e68a6", "#b7a6e2", "#b4f3ea"), dimming: paints("#d9d2c6", "#67637a", "#2a3568"),
};

export const FOND = paints("#ff7d95", "#ff5f7e", "#ffb3c0");
export const WARM = paints(LAMP_LIGHT, "#ffe3b0", "#fff3d6"), HOT = paints("#ffd58a", "#fff0c4", "#ffb35c"), WATER = paints("#8fd6cb", "#cfeee6", "#f0fbf6"), FOAM = paints("#e9f7f2", "#ffffff"), /** A drop that falls from a ceiling: the blue of water, or it is a white dash in the dark. */ DRIP = paints("#5f93c4", "#7fb0d6", "#4f83b8"), SOOT = paints("#3a3340", "#544a58"), /** Grains of dust in lamplight: grey, and only as bright as the light on them. */ DUST = paints("#8d8a84", "#7b7974"), DEW = paints("#fff3cf", "#ffe0ae", "#f7f2dc");
export const RIPPLE: readonly [number, number, number] = hexLinear("#e4f7f1");
