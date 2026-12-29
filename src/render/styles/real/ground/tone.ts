/** Slow changes of the land that the ground and what grows on it must share, or a meadow would end in a visible line. */
import type * as THREE from "three/webgpu";
import { Fn, clamp, float, max, mix, smoothstep, texture, vec2, vec3, vec4, type N } from "../tsl";

/** The thinnest a meadow stands where nothing has worn it away. The ground shows bare earth below about 0.35 (`shade.ts`), so this keeps it closed. */
const THIN = 0.42;

/**
 * How a meadow stands at a place. x: 0 lush to 1 dry, y: 0 thin to 1 thick, z: height of its blades 0..1, w: a finer patch noise.
 * Patches of a few metres on stretches of thirty and more.
 */
export function meadowAt(noise: THREE.Texture, xz: N): N {
  const wide: N = texture(noise, xz.mul(0.0093)).level(0), mid: N = texture(noise, xz.mul(0.047).add(0.31)).level(0), small: N = texture(noise, xz.mul(0.31).add(0.17)).level(0), stands: N = texture(noise, xz.mul(0.083).add(0.61)).level(0);
  // Three sizes of it: stretches of a hundred metres, patches of twenty, stands of ten. Beyond the first blades these are all that the eye sees of a meadow.
  const dry = smoothstep(0.36, 0.8, wide.r.mul(0.4).add(mid.a.mul(0.28)).add(stands.g.mul(0.32))), full = mid.r.mul(0.62).add(small.b.mul(0.38)).toVar(), high = smoothstep(0.25, 0.8, mid.g.mul(0.55).add(small.r.mul(0.45)));
  // Turf is closed. Only here and there something has scratched it open, a hand or two wide.
  const thick = smoothstep(0.2, 0.52, full).mul(1 - THIN).add(THIN).mul(smoothstep(0.13, 0.19, full));
  return vec4(dry, thick, high, small.r);
}
/**
 * Tint of living grass at such a place, on top of the mean of its picture. That picture was taken of a trodden lawn, with half
 * as much red again as a meadow in leaf has: lush grass takes it back, dry grass keeps it.
 */
export const meadowTint = (m: N): N => mix(vec3(0.7, 1.02, 0.7), vec3(1.32, 1.25, 0.84), m.x.mul(0.74).add(m.w.mul(0.2))).mul(m.w.mul(0.34).add(0.83));

/**
 * How thick turf hangs over an edge: 0 where it is worn off, 1 where it is a heavy mat. The earth under it and the blades on it both ask, so a gap in one is a gap in the other.
 * `small`: the finer patch noise that `meadowAt` hands out as w. Whoever has no use for the rest of that reads it with `patchAt`.
 */
export const lipAt = (small: N): N => smoothstep(0.3, 0.68, small);
export const patchAt = (noise: THREE.Texture, xz: N): N => (texture(noise, xz.mul(0.31).add(0.17)).level(0) as N).r;
/** By what the depth of a lip is multiplied for that. */
export const LIP = [0.35, 1.5] as const;
/** A step one block high with the same turf at its foot is grown over: metres down to which, where the mat is worn off and where it is whole (`lipAt`). Its gaps stay, or it would be a hedge. */
export const HEM = [0.2, 0.85] as const;
export const hemAt = (thick: N): N => mix(float(HEM[0]), float(HEM[1]), smoothstep(0, 0.8, thick));
/** How much of that turf lies at the foot of a side, `along` from 0 to 1. `floors`: 1 where it does, before the side to the left, this one and the one to the right. Two sides agree where they meet. */
export const turfBefore = (floors: readonly N[], along: N): N => mix(mix(floors[0], floors[1], smoothstep(-0.5, 0.5, along)), floors[2], smoothstep(0.5, 1.5, along));

/**
 * What a lip of turf does to the bare earth below it. No shadow map knows blades, and without this the earth is as bright right under them as at its foot. `under`: metres below the
 * lower end of the turf, `thick`: `lipAt`, `down`: metres below the top of the block, `rise` and `front`: how far the light comes from above and how far from straight ahead, `rough`: an
 * uneven number. Returns what is kept of that light, what is kept of the sky, and how dark with roots and humus the earth is, 0 to 1.
 */
export const underLip: N = Fn(([under, thick, down, rise, front, rough]: N[]) => {
  // Blades stand out by a hand's width at the most. How far down the wall that reaches hangs on the light alone: a high sun throws it far, one that stands low before the wall not at all.
  const out = thick.mul(0.07).add(rough.mul(0.05)).add(0.015), long = clamp(out.mul(max(rise, 0)).div(max(front, 0.12)), 0, 0.5).toVar(), ends = smoothstep(1, 0.8, down).toVar();
  const shade = smoothstep(long.mul(1.35).add(0.055), long.mul(0.4), under).mul(smoothstep(0, 0.05, long)).mul(thick.mul(0.4).add(0.42)), sky = smoothstep(0.42, -0.04, under).mul(thick.mul(0.34).add(0.12));
  return vec3(shade.mul(ends).oneMinus(), sky.mul(ends).oneMinus(), smoothstep(0.17, 0, under.add(rough.sub(0.5).mul(0.16))).mul(thick.mul(0.45).add(0.4)).mul(ends));
}).setLayout({ name: "groundUnderLip", type: "vec3", inputs: ["under", "thick", "down", "rise", "front", "rough"].map((name) => ({ name, type: "float" })) });

/** Beds of rock lie almost level and rise and fall slowly across the land, the same on every side of a block. -1 dark to 1 light. */
export function bedsAt(noise: THREE.Texture, p: N): N {
  const lift = texture(noise, p.xz.mul(0.006)).level(0).r.mul(9), y = p.y.add(lift);
  const wide: N = texture(noise, vec2(y.mul(0.034), p.x.add(p.z).mul(0.0021))).level(0), thin: N = texture(noise, vec2(y.mul(0.21).add(0.4), p.x.sub(p.z).mul(0.004))).level(0);
  return wide.r.mul(1.3).add(thin.b.mul(0.9)).sub(1.1);
}
