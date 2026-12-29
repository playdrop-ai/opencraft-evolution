/**
 * One evening for four painters. The clock of the simulation knows one light: the sun, and from a little below the
 * horizon on the moon, on the other side of the sky. A picture that follows it as it comes jumps in that moment. So the
 * light dies away before it changes sides and comes up again behind it, by the one curve below, and everything it does
 * goes with it: shadows, glints, its disc, the road on the water. What belongs to the sunset and not to the light, the
 * gold of the west, the glow on the clouds, follows the true sun, which sinks through the horizon and stops nowhere.
 */
import { sunIsUp } from "../../sim/clock";
import type { FrameNodes, N } from "../types";
import { abs, max, select } from "./tsl";

/** Way of the sun, as the sine of its height, in which its light dies before the moon takes over, and the moon's comes up: 18 and 24 seconds. */
const DYING = 0.12, RISING = 0.16;
/** Where the simulation hands over: `sunIsUp` in src/sim/clock.ts. */
const HANDOVER = -0.02;
const TAU = Math.PI * 2;

/** 1 in the light of the sun, falling to 0 where it hands over, then down to -1 in the light of the moon. The sign says who shines, the size how strongly. */
export function sunSideAt(phase: number): number {
  const p = phase - Math.floor(phase), up = sunIsUp(p), k = Math.min(1, Math.abs(Math.sin(p * TAU) - HANDOVER) / (up ? DYING : RISING));
  return (up ? 1 : -1) * k * k * (3 - 2 * k);
}
/** Toward the true sun, unit length, by night as well. Above the horizon it is the simulation's own direction. */
export function sunAtOf(phase: number): { x: number; y: number; z: number } {
  const x = Math.cos(phase * TAU), y = Math.sin(phase * TAU), z = 0.36, l = Math.hypot(1, z);
  return { x: x / l, y: y / l, z: z / l };
}

/** Strength of the light that `sunDir` points to, 0..1. Multiply whatever turns with that direction by it. */
export const keyLight = (n: Pick<FrameNodes, "sunSide">): N => abs(n.sunSide);
/** The same for one of the two alone. */
export const sunlit = (n: Pick<FrameNodes, "sunSide">): N => max(n.sunSide, 0);
export const moonlit = (n: FrameNodes): N => max(n.sunSide.negate(), 0);
/** Where the disc stands: the true sun, which sinks, or the moon. */
export const discDir = (n: FrameNodes): N => select(n.sunSide.greaterThan(0), n.sunAt, n.sunDir);
