/** The sky of Real as the tests need it: with what it asks of a renderer, and without one. */
import * as THREE from "three/webgpu";
import { profileFor } from "../../src/render/core/quality";
import { Sky } from "../../src/render/styles/real/sky";
import type { RenderContext } from "../../src/render/types";

/** A map of one point that says the same of the whole sky, with that much cloud in it. */
export function evenClouds(cover: number): THREE.DataTexture { const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, Math.round(cover * 255)]), 1, 1); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; }
/** Puts maps in place of the two that a graphics card would paint. They have to be two, or a shader would seem to need one picture less than it does. */
export function hangClouds(sky: Sky, maps: readonly [THREE.Texture, THREE.Texture]): void { (sky.maps as unknown as { seen: { value: THREE.Texture }[] }).seen.forEach((s, i) => { s.value = maps[i]; }); }

/** Its maps hold no cloud, until a test hangs others there. */
export const skyOn = (noise: THREE.DataTexture, mobile = false): Sky => {
  const sky = new Sky({ quality: profileFor("high", mobile), caps: { backend: "webgpu" }, renderer: { domElement: { width: 1920, height: 1080 } }, compile: () => Promise.resolve() } as unknown as RenderContext, noise);
  hangClouds(sky, [evenClouds(0), evenClouds(0)]); return sky;
};
