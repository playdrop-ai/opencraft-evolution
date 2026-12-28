/**
 * TSL without its types. The published typings lose track of vector sizes after a few chained calls and then reject
 * correct shaders, so shader code here imports from this file and treats every node as `N`.
 */
import * as TSL from "three/tsl";
import type { N } from "../types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const t = TSL as any;

export const {
  Fn, If, Loop, Break, Return, Discard, Switch, select,
  float, int, uint, bool, vec2, vec3, vec4, ivec2, ivec3, uvec2, uvec3, uvec4, mat3, color,
  uniform, attribute, varying, texture, textureLoad, texture3D, textureSize, array,
  abs, sign, floor, ceil, fract, mod, min, max, clamp, saturate, mix, step, smoothstep, sqrt, inverseSqrt, pow, exp, exp2, log2,
  sin, cos, atan, asin, acos, dot, cross, length, distance, normalize, reflect, refract, fwidth, dFdx, dFdy, bitAnd,
  positionGeometry, positionLocal, positionWorld, positionView, positionViewDirection, normalGeometry, normalLocal, normalWorld, normalView,
  modelWorldMatrix, modelNormalMatrix, cameraPosition, cameraViewMatrix, cameraProjectionMatrix, cameraProjectionMatrixInverse, cameraWorldMatrix,
  cameraNear, cameraFar, screenUV, screenCoordinate, screenSize, viewportCoordinate, uv, vertexColor, vertexIndex, instanceIndex,
  frontFacing, faceDirection, viewZToPerspectiveDepth, perspectiveDepthToViewZ, depth, instancedBufferAttribute, instancedDynamicBufferAttribute, varyingProperty, shadow, mrt, output, mx_noise_float,
} = t as Record<string, N>;

/** 0..1 hash of an integer-valued vec3 node. Cheap, stable, and good enough for tile variation. */
export const hash3: N = Fn(([p]: [N]) => {
  const q = uvec3(ivec3(floor(p))).toVar();
  const h = q.x.mul(uint(1597334673)).bitXor(q.y.mul(uint(3812015801))).bitXor(q.z.mul(uint(2798796415))).toVar();
  h.assign(h.bitXor(h.shiftRight(uint(15))).mul(uint(2246822519)));
  return float(h.bitXor(h.shiftRight(uint(13))).bitAnd(uint(0xffff))).div(65535);
});

/** sRGB hex to a linear vec3 constant. */
export function hexLinear(hex: string): [number, number, number] {
  const v = parseInt(hex.replace("#", ""), 16);
  const f = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return [f(((v >> 16) & 255) / 255), f(((v >> 8) & 255) / 255), f((v & 255) / 255)];
}
export const rgb = (hex: string): N => vec3(...hexLinear(hex));

/**
 * Linear to sRGB, 0 and up. Written with step(): in r183 `select` with a vec3 condition looks at one channel only, which
 * turns dark colours into bright red specks.
 */
export const toSrgb = (c: N): N => mix(c.mul(12.92), pow(max(c, vec3(1e-5)), vec3(1 / 2.4)).mul(1.055).sub(0.055), step(vec3(0.0031308), c));
