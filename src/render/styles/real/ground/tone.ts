/** Slow changes of the land that the ground and what grows on it must share, or a meadow would end in a visible line. */
import type * as THREE from "three/webgpu";
import { mix, smoothstep, texture, vec2, vec3, vec4, type N } from "../tsl";

/**
 * How a meadow stands at a place. x: 0 lush to 1 dry, y: 0 thin to 1 thick, z: height of its blades 0..1, w: a finer patch noise.
 * Patches of a few metres on stretches of thirty and more.
 */
export function meadowAt(noise: THREE.Texture, xz: N): N {
  const wide: N = texture(noise, xz.mul(0.0093)).level(0), mid: N = texture(noise, xz.mul(0.047).add(0.31)).level(0), small: N = texture(noise, xz.mul(0.31).add(0.17)).level(0), stands: N = texture(noise, xz.mul(0.083).add(0.61)).level(0);
  // Three sizes of it: stretches of a hundred metres, patches of twenty, stands of ten. Beyond the first blades these are all that the eye sees of a meadow.
  const dry = smoothstep(0.32, 0.72, wide.r.mul(0.4).add(mid.a.mul(0.28)).add(stands.g.mul(0.32))), thick = smoothstep(0.22, 0.55, mid.r.mul(0.62).add(small.b.mul(0.38))), high = smoothstep(0.25, 0.8, mid.g.mul(0.55).add(small.r.mul(0.45)));
  return vec4(dry, thick, high, small.r);
}
/** Tint of living grass at such a place, on top of the mean of its picture. Dry grass is paler and yellower, lush grass deeper. */
export const meadowTint = (m: N): N => mix(vec3(0.76, 0.96, 0.66), vec3(1.6, 1.24, 1.08), m.x.mul(0.78).add(m.w.mul(0.22))).mul(m.w.mul(0.3).add(0.85));

/** Beds of rock lie almost level and rise and fall slowly across the land, the same on every side of a block. -1 dark to 1 light. */
export function bedsAt(noise: THREE.Texture, p: N): N {
  const lift = texture(noise, p.xz.mul(0.006)).level(0).r.mul(9), y = p.y.add(lift);
  const wide: N = texture(noise, vec2(y.mul(0.034), p.x.add(p.z).mul(0.0021))).level(0), thin: N = texture(noise, vec2(y.mul(0.21).add(0.4), p.x.sub(p.z).mul(0.004))).level(0);
  return wide.r.mul(1.3).add(thin.b.mul(0.9)).sub(1.1);
}
