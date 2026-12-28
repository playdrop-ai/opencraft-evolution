/**
 * Sunlight that finds its way through a crown. The shadow map only knows lit and unlit, so the shaded side of a tree
 * would go dead; real leaves pass some light on, warmer and greener, most of all when you look toward the sun.
 */
import type { Sky } from "./sky";
import { cameraPosition, clamp, dot, normalize, positionWorld, pow, vec3, type N } from "./tsl";

export function throughCrown(sky: Sky, color: N, skyLevel: N, tint: N = vec3(1.0, 1.08, 0.55)): N {
  const ahead = clamp(dot(normalize(positionWorld.sub(cameraPosition)), sky.lightDir), 0, 1);
  return color.mul(sky.lightColor).mul(tint).mul(ahead.mul(ahead).mul(0.075).add(0.012)).mul(pow(clamp(skyLevel, 0, 1), 3));
}
