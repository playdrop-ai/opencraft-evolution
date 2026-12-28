/** Where the ground hands over to the blades: all blades below `x` metres, bare ground beyond `y`. Set by the grass, read by the ground. */
import * as THREE from "three/webgpu";
import { mix, smoothstep, texture, uniform, vec3, type N } from "./tsl";

export const grassReach: N = uniform(new THREE.Vector2(10, 30));

/**
 * A meadow is not one green. Patches a few blocks wide run from a deep green, where it is damp, to straw on the dry backs. Blades and the ground below them ask here, so that both change together. A factor for the colour.
 */
export const meadow = (noise: THREE.Texture, at: N): N => {
  const wide: N = texture(noise, at.mul(0.033).add(0.71)).level(0).toVar(), near: N = texture(noise, at.mul(0.092).add(0.19)).level(0).toVar(), dry = smoothstep(0.36, 0.66, wide.r.mul(0.6).add(near.g.mul(0.4))).toVar();
  return mix(vec3(0.72, 0.84, 0.74), vec3(1.7, 1.3, 1.15), dry).mul(near.b.sub(0.5).mul(0.3).add(1));
};
