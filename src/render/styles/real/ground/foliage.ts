/**
 * What all that grows has in common: one wind that is seen to walk over the land, and the way light runs out among leaves.
 *
 * The maps of the sun's shadow know the trees but no blade of grass, and inside a crown they are too coarse to tell one leaf
 * from the next. What the leaves and blades take from each other is therefore worked out here from what each of them knows:
 * how much grows between it and the light.
 */
import type { FrameNodes } from "../../../types";
import { gust } from "../../../core/decode";
import type * as THREE from "three/webgpu";
import { clamp, dot, exp, float, max, normalize, sin, smoothstep, texture, vec2, vec3, type N } from "../tsl";

/** Which way the wind goes over the land. */
export const BLOW = [0.829, 0.559] as const;
/** Metres a second at which its fronts walk. */
const PACE = 4.6;

/**
 * Toward the light, leaned over as `sky.ts` leans it, for materials that are not handed the light itself.
 * The two must agree, or grass would be bright on the side that lies in the shade: tests/render/real-foliage.test.ts.
 */
export const lightOver = (nodes: FrameNodes): N => { const s = nodes.sunDir, high = max(s.y, 0); return normalize(vec3(s.x.add(high.mul(0.32)), s.y, s.z.add(high.mul(0.36)))); };

/**
 * The wind at a place. x: how hard it leans on what stands there, 0 in a lull to about 1 in a front, more in a gust.
 * y: the quick shiver that runs in a front, -1 to 1. Fronts are some ten metres deep and never twice the same: two patterns
 * that walk at different speeds have to meet for one. Both are read from pictures of a coarser level, a metre and a half to the
 * point: what is finer than that would run through the blades as a tremble, and whatever averages pictures would smear it.
 */
export function windAt(noise: THREE.Texture, xz: N, time: N): N {
  const way = vec2(...BLOW), large: N = texture(noise, xz.sub(way.mul(time.mul(PACE))).mul(0.0187)).level(3), small: N = texture(noise, xz.sub(way.mul(time.mul(PACE * 0.62))).mul(0.043).add(0.37)).level(4);
  const front = smoothstep(0.4, 0.7, large.r.mul(0.62).add(small.g.mul(0.38))).toVar(), along = dot(xz, way);
  return vec2(front.mul(gust.mul(0.8).add(0.9)).add(0.08), sin(along.mul(2.3).sub(time.mul(5.2)).add(large.g.mul(17))).mul(front.mul(0.75).add(0.25)));
}

/** Share of the light that is left after it has gone through so much leaf, counted in layers that would each cover the ground once. */
export const through = (layers: N): N => exp(layers.mul(-0.92));

/**
 * Light among blades. `under`: how much of the height of the stand is still above, 0 at the tips to 1 at the ground; `dense`: how
 * thick it stands, 0 to 1; `high`: height of the light over the horizon, 0 to 1. A low sun has to cross more of them.
 */
export const amongBlades = (under: N, dense: N, high: N): N => through(clamp(under, 0, 1).mul(dense).mul(1.9).div(max(high.abs(), 0.34))).max(float(0.1));
