/** Sun and moon for captures and the dev page. The numbers come from the simulation's clock, so a capture equals play. */
import type { Vec3 } from "../../contract";
import { daylightAt, sunDirection } from "../../sim/clock";

/** `phase`: 0 dawn, 0.25 noon, 0.5 dusk, 0.75 midnight. */
export function skyAt(phase: number): { sunDir: Vec3; daylight: number } {
  const p = ((phase % 1) + 1) % 1;
  return { sunDir: sunDirection(p), daylight: daylightAt(p) };
}
