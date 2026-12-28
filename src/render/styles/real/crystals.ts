/**
 * What crystals in the rock shine with. Colour and strength come from the art bible, so amber is amber and violet is
 * violet in every style. The glow crystal lights by its drawing (drawn.ts); umbrite lights its surroundings, and diamond just shows itself.
 */
import { CRYSTAL_GLOW } from "../../../art/bible";
import { BLOCK } from "../../../content/blocks";
import { COLUMNS, type LookTables } from "./looks";
import { linear } from "./tsl";

/** Light that leaves a crystal, and light its block hands to the tracer, for a strength of 1. */
const SHINE = 1.9, SPILL = 1.15;
const SPILLS = new Set(["glow_crystal", "umbrite_ore"]);

export function tintCrystals({ numbers, mean }: Pick<LookTables, "numbers" | "mean">): void {
  const table = numbers.image.data as Float32Array;
  for (const [key, { color, strength }] of Object.entries(CRYSTAL_GLOW)) {
    // A crystal is deeper in colour than the light on its skin.
    const [r, g, b] = linear(color), top = Math.max(r, g, b), deep = [r, g, b].map((v) => (v / top) ** 0.9);
    for (let side = 0; side < 3; side++) {
      const row = BLOCK[key] * 3 + side, at = row * COLUMNS * 4;
      table.set(deep, at + 8); table[at + 7] = SHINE * strength;
      mean.set(SPILLS.has(key) ? deep.map((v) => v ** 1.5 * SPILL * strength * (key === "umbrite_ore" ? 0.75 : 1)) : [0, 0, 0], row * 8 + 4);
    }
  }
  numbers.needsUpdate = true;
}
