/**
 * The rings on the water as a water shader can bend its mirror by them: the nearest few of all marks, each as one small group of waves that runs outward. All that depends on age alone is worked out
 * here, once a frame, so a pixel only has to ask how far it is from the front. They live in shared nodes; a style that draws rings another way never reads them.
 */
import * as THREE from "three/webgpu";
import { uniformArray } from "three/tsl";
import type { N } from "../types";
import { uniform } from "../core/tsl";

/** How many bend the water at once, and how far from the eye. Farther off a ring is finer than the waves around it. */
export const RINGS = 12, RINGS_FAR = 24;
/** Slope of the first crest of a full ring at its birth. */
const STEEP = 0.42;
const rows = Array.from({ length: RINGS * 2 }, () => new THREE.Vector4());
/** Two rows for each: its middle and how far the front has come; then how steep it is, radians to a metre, and how far the group reaches out before the front and back behind it. */
export const ringRows: N = uniformArray(rows, "vec4");
export const ringCount: N = uniform(0);

/** Metres from the middle to the front, by the size of a ring and its age from 0 to 1: the way `marks.ts` draws it. */
export const ringFront = (size: number, age: number): number => size * (Math.sqrt(age) * 0.86 + 0.05);

const nearest = new Float64Array(RINGS), chosen = new Int32Array(RINGS);
/** Picks from the rows of `Marks`: `place` (middle, size), `turn` (yaw, age, 0 for a ring, side) and `tint` (colour, strength). Makes nothing new. */
export function bendWater(count: number, place: ArrayLike<number>, turn: ArrayLike<number>, tint: ArrayLike<number>, eye: { x: number; y: number; z: number }): void {
  let kept = 0;
  for (let i = 0; i < count; i++) {
    const j = i * 4; if (turn[j + 2] !== 0) continue;
    const d = Math.hypot(place[j] - eye.x, place[j + 1] - eye.y, place[j + 2] - eye.z); if (d >= RINGS_FAR || (kept === RINGS && d >= nearest[kept - 1])) continue;
    let at = kept < RINGS ? kept++ : RINGS - 1;
    for (; at > 0 && nearest[at - 1] > d; at--) { nearest[at] = nearest[at - 1]; chosen[at] = chosen[at - 1]; }
    nearest[at] = d; chosen[at] = i;
  }
  for (let k = 0; k < kept; k++) {
    const j = chosen[k] * 4, size = place[j + 3], age = Math.min(1, Math.max(0, turn[j + 1])), front = ringFront(size, age), fade = Math.min(1, (RINGS_FAR - nearest[k]) / 8);
    // It rises within a moment, spreads over an ever longer line, and dies away. Behind the front the group grows as it runs: short waves are faster and leave the long ones behind.
    const steep = STEEP * tint[j + 3] * Math.min(1, age * 18) * (1 - age) ** 1.4 / Math.sqrt(1 + front * 2.2) * fade;
    rows[k * 2].set(place[j], place[j + 1], place[j + 2], front);
    rows[k * 2 + 1].set(steep, (Math.PI * 2) / (0.085 + 0.075 * Math.min(size, 2)), 0.035 + 0.03 * size, 0.06 + front * 0.34);
  }
  ringCount.value = kept;
}
