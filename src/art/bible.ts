/**
 * The colours of things, for everything that is not a texture: chips that fly from a block, far land, lamps, icons.
 *
 * There is one source, the drawings of src/art/tiles. What a block looks like from afar is worked out from them, so a
 * drawing that changes changes its chips and its far hill as well.
 */
import type { SurfaceSpec } from "../contract";
import { BLOCK, BLOCKS } from "../content/blocks";
import { itemDef } from "../content/items";
import type { Family, Ink } from "./paint";
import { srgbToLinear } from "./color";
import { isDrawn, shownOn } from "./shown";
import { tileOf } from "./tiles";
import { light } from "./tiles/tile";

// Colours that all four styles share, as they should look on screen. A style may render them in its own way (an ink, a
// pour, a real lamp), but the same thing must be the same colour in every look: read these, never a private copy.

/** Light of every flame and lamp on what stands around it. Warm, never green or white. */
export const LAMP_LIGHT = "#ffcd87";
/** Light of a glowspring, seen where it is plainest: on pale stone around the water. Mint, never lime and never cream. */
export const SPRING_LIGHT = "#84e3d2";
/** Glass of a Waylamp that does not burn, deep to pale: dull teal, the cold end of LAMP_LIGHT, so that nobody takes a dead lamp for a lit one. */
export const DEAD_GLASS = ["#143a42", "#2a6266", "#4b8a89", "#a2cabf"] as const;
/** What shines in the rock by itself. `strength` is how bright it looks in a dark cave next to the glow crystal. */
export const CRYSTAL_GLOW = {
  glow_crystal: { color: "#ffd98a", strength: 1 },
  umbrite_ore: { color: "#9a62ea", strength: 0.8 },
  diamond_ore: { color: "#6fe0dc", strength: 0.3 },
} as const;

export type Slot = "side" | "top" | "bottom";
type Look = Omit<SurfaceSpec, "top" | "bottom">;
const FACE: Readonly<Record<Slot, number>> = { side: 4, top: 2, bottom: 3 };
const ROUGH: Readonly<Record<Family, number>> = { earth: 0.94, sand: 0.92, rock: 0.82, wood: 0.68, leaf: 0.62, plant: 0.65, seam: 0.8, glass: 0.12, cloth: 0.95, metal: 0.4, liquid: 0.2 };
const RELIEF: Readonly<Record<Family, number>> = { earth: 0.5, sand: 0.35, rock: 0.55, wood: 0.35, leaf: 0.7, plant: 0.5, seam: 0.55, glass: 0.1, cloth: 0.5, metal: 0.3, liquid: 0.2 };
const hex = (c: readonly number[]): string => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/** Four tones of a drawing from dark to light, each the mean of a quarter of its texels, and the colour that differs most from them. */
export function tonesOf(tile: string): { tones: SurfaceSpec["tones"]; accent: string } {
  const t = tileOf(tile, 0), all: number[][] = [];
  for (let i = 0; i < t.alpha.length; i++) if (t.alpha[i] > 60) all.push([t.rgb[i * 3], t.rgb[i * 3 + 1], t.rgb[i * 3 + 2]]);
  if (!all.length) return { tones: ["#000000", "#000000", "#000000", "#000000"], accent: "#000000" };
  const lum = (c: number[]): number => light({ r: c[0], g: c[1], b: c[2] }), mean = (list: number[][]): number[] => [0, 1, 2].map((k) => list.reduce((s, c) => s + c[k], 0) / list.length);
  all.sort((a, b) => lum(a) - lum(b));
  const tones = [0, 1, 2, 3].map((q) => hex(mean(all.slice(Math.floor((q * all.length) / 4), Math.max(Math.floor(((q + 1) * all.length) / 4), Math.floor((q * all.length) / 4) + 1))))) as SurfaceSpec["tones"];
  // Hue counts more than light here: the berry on the bush, the ore in the stone.
  const own = mean(all), odd = (c: number[]): number => Math.hypot(c[0] - own[0] - (lum(c) - lum(own)) * 0.8, c[1] - own[1] - (lum(c) - lum(own)) * 0.8, c[2] - own[2] - (lum(c) - lum(own)) * 0.8);
  return { tones, accent: hex(all.reduce((a, b) => (odd(b) > odd(a) ? b : a))) };
}

/** Inks that only the Real look still asks for by name. They go when nothing there does. */
export const STOCK = {
  rustbed: { tones: ["#5a3a28", "#7a5238", "#96694a", "#b38560"] },
  pebble: { tones: ["#5f6062", "#7a7b7c", "#949596", "#b4b5b3"] },
  cream: { tones: ["#b9a98a", "#d9caa8", "#efe3c6", "#fcf5e2"] },
} as const;

const known = new Map<string, Look>();
/** The look of one side of a block, in the state in which it is carried. */
export function surfaceFor(block: number | string, slot: Slot = "side"): Look {
  const id = typeof block === "string" ? BLOCK[block] : block, b = BLOCKS[id];
  if (!b) throw new Error(`No surface for block ${block}`);
  const name = `${b.key}.${slot}`, have = known.get(name);
  if (have) return have;
  const { tones, accent } = b.id ? tonesOf(shownOn(b, b.fresh ?? 0, FACE[slot]).tile) : { tones: ["#000000", "#000000", "#000000", "#000000"] as SurfaceSpec["tones"], accent: "#000000" };
  const look: Look = { tones, accent, pattern: "plain", rough: ROUGH[b.family], metal: b.family === "metal" ? 0.8 : 0, relief: RELIEF[b.family] };
  known.set(name, look);
  return look;
}
/** Colours of an item from dark to light: those of the block it places, or those of its own drawing. */
export function itemTones(item: string): SurfaceSpec["tones"] {
  const places = itemDef(item)?.places;
  if (places) return surfaceFor(places, "side").tones;
  return tonesOf(isDrawn(item) ? item : "stick").tones;
}
/** A block's own material as an ink. */
export function inkOf(block: string, slot: Slot = "side"): Ink {
  const { tones, accent, rough, metal, relief } = surfaceFor(block, slot);
  return { tones, accent, rough, metal, relief, family: BLOCKS[BLOCK[block]].family };
}
/** Mean colour of one side of a block in linear light, 0 to 1: what a wall of it looks like where its texels can no longer be told apart. */
export function linearOf(block: string, slot: Slot): [number, number, number] {
  const b = BLOCKS[BLOCK[block]], t = tileOf(shownOn(b, b.fresh ?? 0, FACE[slot]).tile, 0), sum = [0, 0, 0]; let n = 0;
  for (let i = 0; i < t.alpha.length; i++) if (t.alpha[i] > 60) { n++; for (let c = 0; c < 3; c++) sum[c] += srgbToLinear(t.rgb[i * 3 + c] / 255); }
  return sum.map((v) => v / Math.max(1, n)) as [number, number, number];
}
