/**
 * The world's flood light can reach the eye from below through a lava pool,
 * or through a roof of slabs. That is useful for play, but the camera then
 * exposes a sealed room for daylight. In Real the same geometry used for
 * bounce light also limits how much sky the camera can see.
 */
import { blockDef } from "../../../content/blocks";
import type { Vec3 } from "../../../contract";
import type { Occupancy } from "./occupancy";

const FRAMES = 8, PER_FRAME = 64, COUNT = PER_FRAME * FRAMES, REACH = 24;
/** A fixed Fibonacci hemisphere. Each frame takes one direction from each
 * band of eight elevations. Stagger the bands so a frame covers all sides
 * of a window even while the eye is moving. */
const rays = Array.from({ length: COUNT }, (_, i) => {
  const band = i % PER_FRAME, frame = Math.floor(i / PER_FRAME);
  const k = band * FRAMES + (frame + band * 6) % FRAMES;
  const y = (k + 0.5) / COUNT, r = Math.sqrt(1 - y * y), a = k * Math.PI * (3 - Math.sqrt(5));
  return { x: r * Math.cos(a), y, z: r * Math.sin(a) };
});

/** Settle small shifts of shade slowly. When the sky disappears altogether,
 * the exposure limit must follow within a step or two through the doorway. */
export function followSky(was: number, visible: number, dt: number, cut: boolean): number {
  if (cut) return visible;
  // One ray can change at a time under foliage. A large change deserves
  // a quick response in either direction, without a snap at the threshold.
  const delta = Math.abs(visible - was);
  const rate = 1.6 + 4.9 * Math.max(0, Math.min(1, (delta - 0.025) / 0.06));
  return was + (visible - was) * -Math.expm1(-rate * dt);
}

export class SkyAccess {
  private readonly samples = new Float32Array(COUNT);
  private sum = 0;
  private next = 0;
  private fresh = true;

  /** Bound the old estimate. Keep it when the tracer is asleep or the land is still arriving. */
  at(grid: Pick<Occupancy, "march"> | null, eye: Vec3, sky: number, cut: boolean): number {
    const ambient = Math.pow(sky, 1.6);
    if (!grid || sky <= 0) { this.fresh = true; return ambient; }
    const count = cut || this.fresh ? COUNT : PER_FRAME;
    this.fresh = false;
    for (let n = 0; n < count; n++) {
      const i = this.next, d = rays[i];
      const hit = grid.march(eye.x, eye.y, eye.z, d.x, d.y, d.z, REACH);
      // A crown is porous to light. Keep some sky under trees.
      const weight = hit === null ? 1 : blockDef(hit.id).family === "leaf" ? 0.25 : 0;
      this.sum += weight - this.samples[i];
      this.samples[i] = weight;
      this.next = (i + 1) % COUNT;
    }
    return Math.min(ambient, this.sum / COUNT);
  }
}
