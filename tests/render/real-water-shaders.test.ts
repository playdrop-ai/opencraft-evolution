/**
 * Water, glass and ice of Real as each device gets them: the shaders are written for both backends and every tier, no value is read before it is set, and the largest of
 * them fits a card with all that the game itself hangs on it: the mist, the close photographs, and the light of the blocks around.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it, vi } from "vitest";
import { decodeTerrain } from "../../src/render/core/decode";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { rememberNodeTypes } from "../../src/render/core/node-types";
import { profileFor } from "../../src/render/core/quality";
import { TerrainStore } from "../../src/render/core/terrain";
import { immutableLocals } from "../../src/render/core/wgsl-locals";
import { Air } from "../../src/render/styles/real/air";
import { BounceVolume } from "../../src/render/styles/real/bounce";
import { Fluids } from "../../src/render/styles/real/fluids";
import { buildLooks } from "../../src/render/styles/real/looks";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { SunShadows } from "../../src/render/styles/real/shadows";
import { Stuff } from "../../src/render/styles/real/stuff";
import { depthAt, screenUV, texture, vec4 } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import type { Tier } from "../../src/contract";
import type { RenderContext } from "../../src/render/types";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";

vi.stubGlobal("document", { baseURI: "http://localhost/" });
rememberNodeTypes();
const noise = buildNoiseTexture(), looks = buildLooks();

/** The two materials as `index.ts` sets them up for a device. */
function fluidsFor(tier: Tier, mobile: boolean, webgpu: boolean): Fluids {
  const quality = profileFor(tier, mobile), sky = skyOn(noise, mobile), nodes = new FrameUniforms().nodes, vertex = decodeTerrain(), view = new View(), air = new Air(sky, nodes), caps = { backend: webgpu ? "webgpu" : "webgl2", mobile };
  const renderer = { coordinateSystem: webgpu ? THREE.WebGPUCoordinateSystem : THREE.WebGLCoordinateSystem, info: { render: { drawCalls: 0, triangles: 0 } }, hasCompatibility: () => true };
  const shadows = new SunShadows({ renderer, caps, quality, nodes, terrain: new TerrainStore(), world: null, camera: new THREE.PerspectiveCamera() } as unknown as RenderContext, { coverage: () => vec4(1).x }, !mobile);
  const follows = webgpu && !mobile && tier !== "low", depth = new THREE.Texture();
  if (follows) { const seen = texture(depth), mist = texture(new THREE.Texture()); air.mist = { at: (metres) => mist.sample(screenUV).level(0).mul(depthAt(seen, screenUV, webgpu).add(metres).min(1)) }; }
  return new Fluids({
    vertex, nodes, sky, shadows, air, view, looks, noise, stuff: new Stuff({} as THREE.WebGPURenderer, { size: 512, blocks: "bc7", streamDetail: webgpu && !mobile }),
    bounce: follows ? new BounceVolume({ world: null, renderer: {} } as unknown as RenderContext, sky, looks.mean, tier === "high") : null,
    solid: new THREE.Texture(), depth, mirror: quality.post, lights: quality.post ? null : { spots: Array.from({ length: 4 }, () => new THREE.Vector4()) } as never, webgpu,
  });
}
const SIZE: Record<string, number> = { bool: 4, f32: 4, i32: 4, u32: 4, vec2: 8, vec3: 16, vec4: 16, mat2x2: 16, mat3x3: 48, mat4x4: 64 };
function needs(text: string): { storage: number; uniforms: number; pictures: number; samplers: number; room: number } {
  const count = (r: RegExp): number => [...text.matchAll(r)].length, plain = immutableLocals(text), main = plain.slice(plain.indexOf("fn main("));
  let room = 0; for (const [, type] of main.matchAll(/\bvar\s+\w+\s*:\s*(\w+)/g)) room += SIZE[type] ?? 0;
  return { storage: count(/var<storage/g), uniforms: count(/var<uniform>/g), pictures: count(/:\s*texture_/g), samplers: count(/:\s*sampler/g), room };
}

describe.each([
  ["a desktop on high", "high", false, true], ["a desktop on medium", "medium", false, true], ["a desktop on low", "low", false, true],
  ["a desktop with WebGL 2", "high", false, false], ["a phone on high", "high", true, true], ["a phone with WebGL 2 on low", "low", true, false],
] as const)("water, glass and ice on %s", (_, tier, mobile, webgpu) => {
  const fluids = fluidsFor(tier, mobile, webgpu);
  it.each(["water", "glass"] as const)("know every value they read, and fit the card: %s", (which) => {
    const { vertex, fragment } = shaderText(fluids[which], !webgpu);
    // The walk to a lamp in bounce.ts works out how far it goes in the first turn of its loop, and reads that again after it. That loop always turns once, so this one is set.
    const walks = new Set([...fragment.matchAll(/(\w+) = max\( \( \w+ - 0\.5 \), 0\.0 \);/g)].map((m) => m[1]).filter((name) => new RegExp(`for \\( var m [^}]*> ${name} \\)`).test(fragment)));
    // The lines a value stands on say which part of a look it belongs to; its number does not.
    const unset = readUnset(fragment).filter((name) => !walks.has(name)), lines =fragment.split("\n").map((l) => l.trim()).filter((l) => unset.some((name) => new RegExp(`\\b${name}\\b`).test(l))).map((l) => l.slice(0, 400));
    expect(lines).toEqual([]); expect(readUnset(vertex)).toEqual([]);
    if (!webgpu) { expect([...fragment.matchAll(/^\s*uniform\s+(?:highp |mediump |lowp )?\w*sampler\w*/gm)].length).toBeLessThanOrEqual(16); return; }
    const n = needs(fragment), what = JSON.stringify(n);    expect(n.pictures, what).toBeLessThanOrEqual(16); expect(n.samplers, what).toBeLessThanOrEqual(16); expect(n.storage, what).toBeLessThanOrEqual(8); expect(n.uniforms, what).toBeLessThanOrEqual(12); expect(n.room, what).toBeLessThan(8192);
  });
});
