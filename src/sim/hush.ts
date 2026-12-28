/** The Hush and the light that holds it back. */
import { blockDef } from "../content/blocks";
import type { Sim } from "./sim";
import { clamp, len2 } from "./num";
import { daylightAt } from "./clock";
import { inRing } from "./ring";
import { DARK, SAFE_LIGHT, WAYLAMP_RADIUS } from "./tuning";
import { isDimmed, isLamp } from "./variants";

/** Brightest colour channel of block light, 0..15. */
export function lampLight(sim: Sim, x: number, y: number, z: number): number {
  const l = sim.world.light(Math.floor(x), Math.floor(y), Math.floor(z));
  return Math.max((l >> 8) & 15, (l >> 4) & 15, l & 15);
}
export const skyLight = (sim: Sim, x: number, y: number, z: number) => (sim.world.light(Math.floor(x), Math.floor(y), Math.floor(z)) >> 12) & 15;
/** What an eye would call bright: lamps, or the sky scaled by the time of day. */
export const brightness = (sim: Sim, x: number, y: number, z: number) =>
  Math.max(lampLight(sim, x, y, z), skyLight(sim, x, y, z) * daylightAt(sim.phase));

/** Whether something of the night could settle here right now: no lamp near, and no sky bright enough. */
export const isDark = (sim: Sim, x: number, y: number, z: number): boolean => brightness(sim, x, y, z) <= DARK;

export const nearWaylamp = (sim: Sim, x: number, z: number) =>
  sim.allLamps.some((w) => w.state === "lit" && len2(w.x - x, w.z - z) < WAYLAMP_RADIUS) || inRing(sim, x, z);

/**
 * Thickness of the Hush at a point, 0..1. An ordinary night of 2.0 is dark and nothing more: the Hush stands only where a storm is
 * awake, and thins out in lamplight.
 */
export function hushAt(sim: Sim, x: number, y: number, z: number): number {
  let h = 0;
  for (const w of sim.allLamps) if (w.state === "awake" && Math.abs(y - w.y) < 40) h = Math.max(h, clamp((44 - len2(w.x + 0.5 - x, w.z + 0.5 - z)) / 16, 0, 1));
  return h ? h * (1 - 0.7 * clamp((lampLight(sim, x, y, z) - 1) / (SAFE_LIGHT + 1), 0, 1)) : 0;
}
/** Ground where nothing of the night cares to go. */
export const isSafe = (sim: Sim, x: number, y: number, z: number) => lampLight(sim, x, y, z) >= SAFE_LIGHT || nearWaylamp(sim, x, z);

/** Another burning lamp lights this one well enough to stand by it. Only placed lamps count, so this never scans the world. */
export function lampGuarded(sim: Sim, x: number, y: number, z: number): boolean {
  for (const [a, b, c] of sim.lamps.values()) {
    const steps = Math.abs(a - x) + Math.abs(b - y) + Math.abs(c - z);
    if (steps === 0 || steps > 15 || !sim.world.isLoaded(a, c)) continue;
    const s = sim.world.get(a, b, c);
    if (isLamp(s) && !isDimmed(s) && Math.max(...blockDef(s).glow) - steps >= SAFE_LIGHT - 1) return true;
  }
  return false;
}

/** Nearest lamp that still shines. Only placed lamps are tracked, so this never scans the world. */
export function nearestLamp(sim: Sim, x: number, y: number, z: number, range: number): [number, number, number] | null {
  let best: [number, number, number] | null = null, at = range * range;
  for (const l of sim.lamps.values()) {
    const dx = l[0] + 0.5 - x, dy = l[1] + 0.5 - y, dz = l[2] + 0.5 - z, d = dx * dx + dy * dy + dz * dz;
    if (d < at && sim.world.isLoaded(l[0], l[2])) { const s = sim.world.get(l[0], l[1], l[2]); if (isLamp(s) && !isDimmed(s)) { at = d; best = l; } }
  }
  return best;
}
