/** The sky of Real as the tests need it: with what it asks of a renderer, and without one. */
import type * as THREE from "three/webgpu";
import { profileFor } from "../../src/render/core/quality";
import { Sky } from "../../src/render/styles/real/sky";
import type { RenderContext } from "../../src/render/types";

export const skyOn = (noise: THREE.DataTexture, mobile = false): Sky => new Sky({ quality: profileFor("high", mobile), caps: { backend: "webgpu" }, renderer: { domElement: { width: 1920, height: 1080 } }, compile: () => Promise.resolve() } as unknown as RenderContext, noise);
