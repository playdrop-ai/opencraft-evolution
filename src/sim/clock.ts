/** Day cycle. Phase 0 is dawn, 0.25 noon, 0.5 dusk, 0.75 midnight. */
import { DAY_TICKS, type Vec3 } from "../contract";
import { TAU, cos, sin, smooth } from "./num";
import { DUSK_STEPS, phaseTicks } from "./tuning";

export const phaseOf = (dayTick: number) => (dayTick % DAY_TICKS) / DAY_TICKS;
export const daylightAt = (phase: number) => 0.06 + 0.94 * smooth(-0.14, 0.3, sin(phase * TAU));
/** 0 when no warning is showing, 1 to 5 as dusk closes in, 5 through the night. */
export function duskStep(phase: number): number {
  let n = 0;
  for (const at of DUSK_STEPS) if (phase >= at) n++;
  return n;
}
/** How thick the Hush lies on open, unlit ground. Rises a little with each dusk step, lands at 0.5, lifts before dawn. */
export function nightHush(phase: number): number {
  if (phase < DUSK_STEPS[0]) return 0;
  if (phase < 0.5) return duskStep(phase) * 0.06;
  return Math.min(0.3 + 0.7 * smooth(0.5, 0.55, phase), 1 - smooth(0.94, 1, phase));
}
/** Whether the light in the sky is the sun. It hands over to the moon a little below the horizon, not at it. */
export const sunIsUp = (phase: number): boolean => sin(phase * TAU) >= -0.02;
/** Points toward whichever of the sun or moon is up. */
export function sunDirection(phase: number): Vec3 {
  const a = phase * TAU, up = sin(a), side = cos(a), flip = sunIsUp(phase) ? 1 : -1;
  const x = side * flip, y = Math.max(0.05, up * flip), z = 0.36, l = Math.sqrt(x * x + y * y + z * z);
  return { x: x / l, y: y / l, z: z / l };
}
const EDGES = DUSK_STEPS.map(phaseTicks);
/** Dusk step that begins exactly on this tick of the day, or 0. */
export const duskEdge = (dayTick: number) => EDGES.indexOf(dayTick % DAY_TICKS) + 1;
export const isNight = (phase: number) => phase >= 0.5;
