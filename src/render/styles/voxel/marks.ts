/**
 * Marks that belong to the land and not to a block: the grass and the snow that hang over a bank. A picture of 16 x 16
 * cubes ends in a ruled lip at every step of a hill; these run on from block to block, cube by cube, and never come back.
 */
import type * as THREE from "three/webgpu";
import type { N } from "../../types";
import { inkOf } from "../../../art/bible";
import { clamp, dot, float, floor, hash3, max, mix, rgb, texture, vec2, vec3 } from "../../core/tsl";
import { MICRO } from "./relief";

/** A place on a face as the marks see it: along the wall and up it, or east and south on the flat. In blocks, at the middle of a cube. */
export const planeOf = (at: N, wall: N): N => mix(at.xz, vec2(at.x.add(at.z), at.y), wall);

/**
 * How far the grass of a bank hangs down its side, in cubes from the top: a ragged curtain that is short here and long
 * there. `x` runs along the wall in blocks, `row` tells one step of a hill from the next.
 */
export const hang = (field: THREE.Texture, x: N, row: N): N =>
  max(texture(field, vec2(x.div(13), row.mul(0.137))).level(0).g.sub(0.44).mul(22), 0).add(hash3(vec3(floor(x.mul(MICRO / 2)), row, 8)).mul(2.6)).add(2.6);

/** The colour of that curtain: strands of two tones, lit at the shoulder and dark at the tip, in wide patches that lean to blue here and to olive there. `down` is 0 at the top, 1 at its lower end. */
export function curtain(field: THREE.Texture, snow: N, x: N, row: N, down: N): N {
  const strand = hash3(vec3(floor(x.mul(MICRO)), 6, 13)), tone = clamp(float(0.78).sub(down.mul(0.42)).add(strand.sub(0.5).mul(snow.mul(-0.27).add(0.42))).add(snow.mul(0.34)), 0, 1).toVar();
  const of = (block: string): N => { const [, low, mid, high] = inkOf(block, "top").tones.map(rgb); return mix(mix(low, mid, clamp(tone.mul(1.6), 0, 1)), high, clamp(tone.sub(0.75), 0, 1)); };
  const wide = texture(field, vec2(x.div(23), row.div(19))).level(0).r.sub(0.5).mul(5).clamp(-1, 1).mul(0.5).add(0.5);
  const own = mix(mix(vec3(0.86, 0.9, 0.92), vec3(1.08, 0.98, 0.84), wide), vec3(0.94, 0.98, 1.08), snow).mul(mix(of("grass_block"), of("snow_block"), snow)).toVar();
  // In the shade of its own bank it is duller than the turf above, never brighter.
  return mix(own, vec3(dot(own, vec3(0.3, 0.55, 0.15))), snow.oneMinus().mul(0.12)).mul(0.94);
}
