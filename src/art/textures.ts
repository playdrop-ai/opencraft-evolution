/** The only file in src/art that knows three.js. */
import * as THREE from "three/webgpu";
import type { ArrayMap } from "./maps";

type Renderer = THREE.WebGPURenderer;

/**
 * Makes a DataArrayTexture from a map.
 *
 * three 0.183.2 uploads only level 0 of an array texture and would otherwise fill the rest with a plain box filter.
 * Pass the renderer (after `init()`) to copy our own levels in: averaged in linear light, coverage-true for leaves.
 * Without it the GPU's own levels are used, which is fine for tests and previews.
 */
export function createArrayTexture(map: ArrayMap, renderer?: Renderer, anisotropy = 1): THREE.DataArrayTexture {
  const texture = level(map, 0);
  texture.name = map.name;
  texture.generateMipmaps = map.levels.length > 1;
  texture.magFilter = map.filter === "nearest" ? THREE.NearestFilter : THREE.LinearFilter;
  texture.minFilter = map.levels.length < 2 ? texture.magFilter as THREE.MinificationTextureFilter : THREE.LinearMipmapLinearFilter;
  texture.wrapS = texture.wrapT = map.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  texture.anisotropy = map.filter === "linear" ? anisotropy : 1;
  if (renderer) installLevels(renderer, texture, map);
  return texture;
}

function level(map: ArrayMap, k: number): THREE.DataArrayTexture {
  const size = map.size >> k, t = new THREE.DataArrayTexture(map.levels[k] as Uint8Array<ArrayBuffer>, size, size, map.layers);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
  t.colorSpace = map.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.generateMipmaps = false; t.flipY = false; t.needsUpdate = true;
  return t;
}
/** Replaces the generated levels with ours through three's public copy call. Works on WebGPU and WebGL 2. */
function installLevels(renderer: Renderer, texture: THREE.DataArrayTexture, map: ArrayMap): void {
  renderer.initTexture(texture);
  for (let k = 1; k < map.levels.length; k++) {
    const small = level(map, k), size = map.size >> k;
    renderer.copyTextureToTexture(small, texture, new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(size, size, map.layers)), new THREE.Vector3(0, 0, 0), 0, k);
    small.dispose();
  }
}

/** All arrays of one style, under the same names. */
export function createStyleTextures<M extends string>(maps: Record<M, ArrayMap>, renderer?: Renderer, anisotropy = 1): Record<M, THREE.DataArrayTexture> {
  return Object.fromEntries(Object.entries<ArrayMap>(maps).map(([k, m]) => [k, createArrayTexture(m, renderer, anisotropy)])) as Record<M, THREE.DataArrayTexture>;
}
