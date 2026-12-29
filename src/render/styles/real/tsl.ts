/** TSL with every node typed as `N`. The published typings reject correct chained maths; this keeps the shaders readable. */
import * as TSL from "three/tsl";
import type { N } from "../../types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const t = TSL as any;
export type { N };
export const {
  Fn, If, Loop, Break, Continue, Return, Discard, select, struct,
  float, int, uint, bool, vec2, vec3, vec4, ivec2, ivec3, uvec2, uvec3, uvec4, mat3,
  uniform, uniformArray, attribute, varying, property, texture, textureLoad, textureStore, texture3D, storage, storageTexture,
  abs, sign, floor, ceil, round, fract, mod, min, max, clamp, saturate, mix, step, sqrt, inverseSqrt, pow, exp, exp2, log, log2,
  sin, cos, atan, acos, dot, cross, length, distance, normalize, reflect, refract, fwidth, dFdx, dFdy, any, all, not,
  positionGeometry, positionLocal, positionWorld, positionView, positionViewDirection, normalLocal, normalWorld, normalView, normalWorldGeometry,
  modelWorldMatrix, cameraPosition, cameraViewMatrix, cameraProjectionMatrix, cameraProjectionMatrixInverse, cameraWorldMatrix, cameraNear, cameraFar,
  screenUV, screenCoordinate, screenSize, uv, vertexColor, vertexIndex, instanceIndex, globalId, localId, workgroupId,
  frontFacing, faceDirection, depth, instancedBufferAttribute, mrt, output, roughness, metalness, diffuseColor,
  packHalf2x16, unpackHalf2x16, countOneBits, transformNormalToView, renderGroup, frameGroup, objectGroup, bitAnd, textureSize,
} = t as Record<string, N>;

/**
 * Smooth step that also runs downhill. The shading language leaves a reversed built-in one undefined, and shaders here
 * often want "1 below a, 0 above b".
 */
export const smoothstep = (a: N, b: N, x: N): N => {
  if (typeof a === "number" && typeof b === "number") return a <= b ? t.smoothstep(a, b, x) : t.smoothstep(b, a, x).oneMinus();
  const k = t.clamp(t.float(x).sub(a).div(t.float(b).sub(a)), 0, 1);
  return k.mul(k).mul(k.mul(-2).add(3));
};
/** Base colour of the pixel without its metal part. three keeps this one out of its public list. */
export const diffuseContribution: N = t.property("vec3", "DiffuseContribution");

/** Repeatable per-pixel noise with an even spread, for shadow and ray jitter that temporal filtering can average out. */
export const pixelNoise: N = Fn(([at, shift]: [N, N]) => fract(float(52.9829189).mul(fract(dot(at.add(shift.mul(5.588238)), vec2(0.06711056, 0.00583715))))));

/** Three random bits-worth floats in 0..1 from three integers. */
export const hash33: N = Fn(([p]: [N]) => {
  const v = uvec3(p).mul(uint(1664525)).add(uint(1013904223)).toVar();
  v.x.addAssign(v.y.mul(v.z)); v.y.addAssign(v.z.mul(v.x)); v.z.addAssign(v.x.mul(v.y));
  v.assign(v.bitXor(v.shiftRight(uvec3(16, 16, 16))));
  v.x.addAssign(v.y.mul(v.z)); v.y.addAssign(v.z.mul(v.x)); v.z.addAssign(v.x.mul(v.y));
  return vec3(v).div(4294967296);
});

export const luminance = (c: N): N => dot(c, vec3(0.2126, 0.7152, 0.0722));

/** sRGB hex to linear numbers. */
export function linear(hex: string): [number, number, number] {
  const v = parseInt(hex.replace("#", ""), 16), f = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return [f(((v >> 16) & 255) / 255), f(((v >> 8) & 255) / 255), f((v & 255) / 255)];
}

/**
 * Raw depth at a point. three's WebGL builder returns four numbers where one is declared when a level is named, so the
 * plain read is used there; WebGPU needs the level because reads inside branches must not guess one.
 */
export const depthAt = (depth: N, at: N, webgpu: boolean): N => (webgpu ? depth.sample(at).level(0) : depth.sample(at)).x;
