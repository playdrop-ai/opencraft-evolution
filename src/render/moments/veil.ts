/**
 * The strength of the Hush as the picture shows it. The rules count it anew 20 times a second for the cell the player
 * stands in, so it jumps when one steps into the light of a lamp; and a Waylamp takes it away in a single tick. The
 * picture lets it breathe, and lets a Waylamp's wave carry it off.
 */
import { WAVE_SECONDS } from "./wave";

/** Seconds in which a change of the Hush is mostly seen. */
const THICKEN = 0.7, THIN = 0.4;
/** Share of the old Hush that is left in the sky `t` seconds after a Waylamp was lit. The land clears with the front. */
export function hushLeft(t: number): number {
  const u = Math.min(1, Math.max(0, (t / WAVE_SECONDS - 0.06) / 0.94));
  return 1 - u * u * (3 - 2 * u);
}

export class Veil {
  value = 0;
  private before = 0;
  private fresh = true;
  private x = 0; private y = 0; private z = 0;
  /** The Waylamp was lit now: remember what has to go. */
  lit(): void { this.before = this.value; }
  reset(): void { this.fresh = true; }
  /**
   * `wave` is seconds since a Waylamp was lit, or -1. A jump of the camera shows the new place at once, and so does a
   * clock that is held for a picture: without time nothing could breathe in.
   */
  step(target: number, dt: number, wave: number, x: number, y: number, z: number): number {
    const jumped = this.fresh || Math.abs(x - this.x) + Math.abs(y - this.y) + Math.abs(z - this.z) > 16;
    this.x = x; this.y = y; this.z = z; this.fresh = false;
    if (jumped || (dt <= 0 && wave < 0)) return (this.value = target);
    if (wave >= 0 && wave < WAVE_SECONDS) { const left = hushLeft(wave); return (this.value = target + (Math.max(target, this.before) - target) * left); }
    const gap = target - this.value;
    if (Math.abs(gap) < 0.002) return (this.value = target);
    return (this.value += gap * (1 - Math.exp(-dt / (gap > 0 ? THICKEN : THIN))));
  }
}
