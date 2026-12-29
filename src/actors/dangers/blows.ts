/**
 * The two moves whose end the rules decide: the Emberwisp lets its spark go 0.8 seconds into its glow, and a gust of the
 * Dimming comes down after 1.2. What follows then swings on out of them. All four looks go by the same clock.
 */
import { ease, pulse, type Beat } from "../rig/pose";

/** A lit Waylamp draws the Dimming into a spark. */
export const drawnIn = (time: number): number => ease((time - 0.12) / 1.42);

/** Fire drawn in, 0..1, and then thrown out. */
export function spit(b: Beat): { draw: number; out: number } {
  if (b.action === "special" || b.action === "strike" || b.action === "shoot") return { draw: pulse(b.t, 0.35, 0.8, 0.14), out: ease((b.t - 0.68) / 0.12) };
  return { draw: 0, out: b.after === "special" ? 1 - ease(b.t / 0.5) : 0 };
}
/** The arm goes up for most of the breath and comes down with the gust. */
export function gust(b: Beat): { up: number; slap: number } {
  if (b.action === "strike") return { up: ease(b.t / 0.8) * (1 - ease((b.t - 0.88) / 0.36)), slap: ease((b.t - 0.94) / 0.34) };
  return { up: 0, slap: b.after === "strike" ? 1 - ease(b.t / 0.9) : 0 };
}
