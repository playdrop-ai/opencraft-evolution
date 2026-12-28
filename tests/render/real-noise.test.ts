import { crc32 } from "node:zlib";
import { expect, it } from "vitest";
import * as THREE from "three/webgpu";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";

// Checksums of the original point-by-point recipe. Reusing lattice samples
// must preserve both the production texture and a nonintegral sampling grid.
it.each([[256, 3204661457], [127, 2010670419], [17, 201697622]])("keeps Real's shared noise byte for byte at %i", (size, check) => {
  const tex = buildNoiseTexture(size);
  expect(tex.wrapS).toBe(THREE.RepeatWrapping); expect(tex.wrapT).toBe(THREE.RepeatWrapping);
  expect(crc32(tex.image.data as Uint8Array)).toBe(check);
  tex.dispose();
});
