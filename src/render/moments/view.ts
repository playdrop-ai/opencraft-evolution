/**
 * What shared shaders have to know about the picture that is being drawn right now: the way each pixel looks out of
 * the camera, and how the style on duty likes light and air to be cut. Core sets both before a style draws.
 */
import * as THREE from "three/webgpu";
import type { StyleId } from "../../contract";
import type { N } from "../types";
import { floor, fract, max, mod, normalize, screenSize, screenUV, select, smoothstep, uniform } from "../core/tsl";

export interface Cut {
  /** World cells per metre that light sticks to, 0 for smooth. */
  grain: number;
  /** Steps of a moving light, 0 for smooth. */
  light: number;
  /** Steps of the edge of the Hush in the sky, 0 for smooth. */
  sky: number;
  /** Strength and colour in which a style has to add a moving light so that all of them show the same warm white. */
  gain: number; tint: readonly [number, number, number];
  /** A drawn line on the very front of a wave, on top of its light. Only a style that draws lines has one. */
  crest: number;
}
/** Pixel lets light run smooth but in the texels of the land, Voxel cuts it into its own small cubes, Toon into poured bands, Real not at all. */
export const CUTS: Readonly<Record<StyleId, Cut>> = {
  pixel: { grain: 16, light: 0, sky: 0, gain: 2.8, tint: [1, 0.9, 0.62], crest: 0 },
  voxel: { grain: 8, light: 0, sky: 0, gain: 4.5, tint: [1, 0.94, 0.5], crest: 0 },
  toon: { grain: 0, light: 3, sky: 4, gain: 5.2, tint: [1, 0.88, 0.55], crest: 1.6 },
  real: { grain: 0, light: 0, sky: 0, gain: 2.4, tint: [1, 0.96, 0.85], crest: 0 },
};
/** vec4: `Cut` of the style that draws, in the order grain, light, sky, gain. */
export const cut: N = uniform(new THREE.Vector4(0, 0, 0, 1));
/** vec3 linear: `gain` times `tint` of that style. */
export const warmth: N = uniform(new THREE.Vector3(1, 1, 1));
/** float: `crest` of that style. */
export const crest: N = uniform(0);
export function cutFor(style: StyleId): void { const c = CUTS[style]; cut.value.set(c.grain, c.light, c.sky, c.gain); warmth.value.fromArray(c.tint).multiplyScalar(c.gain); crest.value = c.crest; }

/** `value` in `count` steps with short soft risers, or as it is when `count` is 0. */
export const stepped = (value: N, count: N): N => {
  const x = value.mul(max(count, 1));
  return select(count.lessThan(0.5), value, floor(x).add(smoothstep(0.35, 0.65, fract(x))).div(max(count, 1)));
};

/** vec3 world: the eye, also inside full-screen passes that bring their own camera. */
export const eyeAt: N = uniform(new THREE.Vector3());
const corner: N = uniform(new THREE.Vector3(0, 0, -1)), across: N = uniform(new THREE.Vector3(1, 0, 0)), down: N = uniform(new THREE.Vector3(0, -1, 0));
const shape: N = uniform(16 / 9);
/**
 * Unit vec3 world: where the pixel looks. Holds in land, bodies, skies and full-screen passes of the main camera alike.
 * A target that is several pictures tall holds several views one under the other, each second one turned over for the
 * water, as the Pixel sky does. The shape of the target tells.
 */
export const screenRay = (): N => {
  const views = max(floor(shape.mul(screenSize.y).div(screenSize.x).add(0.5)), 1), y = screenUV.y.mul(views).toVar(), part = fract(y);
  const row = select(mod(floor(y), 2).greaterThan(0.5), part.oneMinus(), part);
  return normalize(corner.add(across.mul(screenUV.x)).add(down.mul(row)));
};

const spare = new THREE.Vector3();
export function lookThrough(camera: THREE.PerspectiveCamera): void {
  const e = camera.matrixWorld.elements, tall = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom, wide = tall * camera.aspect;
  shape.value = camera.aspect;
  eyeAt.value.setFromMatrixPosition(camera.matrixWorld);
  across.value.set(e[0], e[1], e[2]).multiplyScalar(2 * wide);
  down.value.set(e[4], e[5], e[6]).multiplyScalar(-2 * tall);
  corner.value.set(-e[8], -e[9], -e[10]).add(spare.set(e[0], e[1], e[2]).multiplyScalar(-wide)).add(spare.set(e[4], e[5], e[6]).multiplyScalar(tall));
}
