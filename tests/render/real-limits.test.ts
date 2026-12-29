/**
 * What a graphics card allows one pixel shader, and what the largest of Real need of it now that light is followed through the world: buffers, pictures, and room for
 * passing values, of which WebKit gives 8192 bytes. The shaders are written as three writes them, with the light of the style, and counted.
 */
import { lights } from "three/tsl";
import * as THREE from "three/webgpu";
import { describe, expect, it, vi } from "vitest";
import { actorMaterial } from "../../src/actors/draw/materials";
import { actorNodes } from "../../src/actors/draw/nodes";
import { PosePalette } from "../../src/actors/draw/palette";
import { FoeLook } from "../../src/actors/people/foes";
import { blankPictures, skinNodes } from "../../src/actors/people/surface";
import { decodeTerrain } from "../../src/render/core/decode";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { TerrainStore } from "../../src/render/core/terrain";
import { immutableLocals } from "../../src/render/core/wgsl-locals";
import { Air } from "../../src/render/styles/real/air";
import { Around } from "../../src/render/styles/real/around";
import { BounceVolume } from "../../src/render/styles/real/bounce";
import { HandLight } from "../../src/render/styles/real/carried-lamps";
import { Fluids } from "../../src/render/styles/real/fluids";
import { Made } from "../../src/render/styles/real/ground/made";
import { KeyLamps } from "../../src/render/styles/real/key-lamp";
import { RealLight, registerLight } from "../../src/render/styles/real/light";
import { buildLooks } from "../../src/render/styles/real/looks";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { objectMaterial } from "../../src/render/styles/real/objects";
import { Post } from "../../src/render/styles/real/post";
import { SunShadows } from "../../src/render/styles/real/shadows";
import { Stuff } from "../../src/render/styles/real/stuff";
import { float, uniform, vec4 } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import type { RenderContext } from "../../src/render/types";
import { skyOn } from "./real-sky";
import { readUnset } from "./shader-unset";

/* eslint-disable @typescript-eslint/no-explicit-any */
vi.stubGlobal("document", { baseURI: "http://localhost/" });
const canvas = { width: 1, height: 1, style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null };
const SIZE: Record<string, number> = { bool: 4, f32: 4, i32: 4, u32: 4, vec2: 8, vec3: 16, vec4: 16, mat2x2: 16, mat3x3: 48, mat4x4: 64 };

function parts(high: boolean) {
  const noise = buildNoiseTexture(), sky = skyOn(noise), looks = buildLooks(), nodes = new FrameUniforms().nodes, vertex = decodeTerrain(), view = new View(), air = new Air(sky, nodes), stuff = new Stuff({} as THREE.WebGPURenderer, { size: 512, blocks: "bc7", streamDetail: true });
  const quality = profileFor(high ? "high" : "medium", false), renderer = { coordinateSystem: THREE.WebGPUCoordinateSystem, info: { render: { drawCalls: 0, triangles: 0 } }, hasCompatibility: () => true };
  const shadows = new SunShadows({ renderer, caps: { backend: "webgpu", mobile: false }, quality, nodes, terrain: new TerrainStore(), world: null, camera: new THREE.PerspectiveCamera() } as unknown as RenderContext, { coverage: () => vec4(1).x }, true), bounce = new BounceVolume({ world: null, renderer: {} } as unknown as RenderContext, sky, looks.mean, high);
  // (three asks a live card about a depth picture when it writes WGSL. There is none here, so there it gets a plain one.)
  const fluids = new Fluids({ vertex, nodes, sky, shadows, air, view, looks, noise, stuff, bounce, solid: new THREE.Texture(), depth: new THREE.Texture(), mirror: true, lights: null, webgpu: true }), made = new Made({ vertex, nodes, noise, sky, stuff, buffered: true, reach: uniform(12), key: high ? new KeyLamps(sky) : undefined, dig: () => undefined, lamps: () => undefined }, 9);
  const light = new RealLight({ sky, around: new Around(sky, looks.mean, false, false), handLight: new HandLight(), openness: air.openness, shadows, bounce, frame: view.frame, pulse: nodes.pulse, hush: nodes.hush, time: nodes.time });
  // One's own hands and what they hold also read the map of the shadows they throw on each other.
  const palette = new PosePalette(), factory = { objectMaterial: (look: any) => objectMaterial(look, nodes as never), hands: shadows.hands }, own: Record<string, [THREE.Material, boolean]> = { "one's own arm": [actorMaterial(factory, skinNodes("real", palette, nodes, blankPictures("real"), shadows.hands)), false], ...Object.fromEntries((["zombie", "skeleton"] as const).map((kind) => [`a ${kind}`, [actorMaterial(factory, skinNodes("real", palette, nodes, blankPictures("real"), shadows.hands, new FoeLook(kind))), false]])), "what one holds": [actorMaterial(factory, actorNodes("real", "solid", palette, nodes, (at) => made.carried(at))), false] };
  // The air has an `Air` of its own here, or its mist would hang in the shaders above as well.
  const post = new Post({ quality, caps: { backend: "webgpu", hdr: false }, nodes, renderer: { hasFeature: () => true } } as unknown as RenderContext, view, sky, new Air(sky, nodes), shadows, bounce) as unknown as { mistQuads: [THREE.QuadMesh, THREE.QuadMesh] };
  return { light, mist: post.mistQuads[0].material as THREE.Material, shaders: { ...own, "ice and glass": [fluids.glass, true], water: [fluids.water, true], "what is built": [made.terrain("opaque", vertex.position), true], "what is built, with holes": [made.terrain("cutout", vertex.position), true], bodies: [objectMaterial({ color: "#808080", lightNode: vec4(float(1), 0, 0, 0) } as never, nodes), false] } as Record<string, [THREE.Material, boolean]> };
}
/** The pixel shader of a material, in the light of the style. */
function written(material: THREE.Material, light: THREE.Light, land: boolean): string {
  const renderer = new THREE.WebGPURenderer({ canvas } as any) as any; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.hasFeature = () => true; renderer.hasCompatibility = () => true; registerLight(renderer);
  const geometry = land ? new THREE.BufferGeometry() : new THREE.PlaneGeometry(); if (land) geometry.setAttribute("position", new THREE.BufferAttribute(new Uint32Array(16), 4));
  else for (const name of ["color", "bones", "pull", "bind", "paint", "finish"]) geometry.setAttribute(name, new THREE.BufferAttribute(new Uint8Array(16), 4, true)); if (!land) geometry.setAttribute("aBase", new THREE.BufferAttribute(new Float32Array(4), 1));
  const b = renderer.backend.createNodeBuilder(new THREE.Mesh(geometry, material), renderer); b.scene = new THREE.Scene(); b.material = b.context.material = material; b.camera = new THREE.PerspectiveCamera(); b.lightsNode = lights([light]); b.build();
  return b.fragmentShader as string;
}
function needs(text: string): { storage: number; uniforms: number; pictures: number; samplers: number; room: number } {
  const count = (r: RegExp): number => [...text.matchAll(r)].length, main = immutableLocals(text).slice(immutableLocals(text).indexOf("fn main("));
  let room = 0; for (const [, type] of main.matchAll(/\bvar\s+\w+\s*:\s*(\w+)/g)) room += SIZE[type] ?? 0;
  return { storage: count(/var<storage/g), uniforms: count(/var<uniform>/g), pictures: count(/:\s*texture_/g), samplers: count(/:\s*sampler/g), room };
}

describe.each([["high", true], ["medium", false]])("the pixel shaders of Real on %s settings", (_, high) => {
  const { light, mist, shaders } = parts(high);
  it("the lit air stays within that too, and follows its lamps through the blocks where pixels light them one by one", () => {
    const text = written(mist, light, false), n = needs(text), what = JSON.stringify(n); expect(readUnset(text)).toEqual([]); expect(n.storage, what).toBe(high ? 3 : 0);
    // Each pixel brings a number of its own to that, or the soft border of a wedge would be a few hard steps.
    expect(/fragCoord\.xy \+ vec2<f32>\( 31\.0 \)/.test(text), text.split("\n").filter((l) => l.includes("31.0")).join("\n")).toBe(high);
    expect(n.uniforms, what).toBeLessThanOrEqual(12); expect(n.pictures, what).toBeLessThanOrEqual(16); expect(n.samplers, what).toBeLessThanOrEqual(16); expect(n.room, what).toBeLessThan(8192);
  });
  it("the light of the style asks only one's own hands what they keep from each other", () => {
    for (const name of ["one's own arm", "what one holds"]) { const text = written(shaders[name][0], light, false); expect(/=[^;=]*\brealStopped\b/.test(text), name).toBe(true); expect(readUnset(text), name).not.toContain("realStopped"); }
    expect(written(shaders.bodies[0], light, false).includes("realStopped")).toBe(false);
  });
  it.each(Object.keys(shaders))("stay within what every card has: %s", (name) => {
    const [material, land] = shaders[name], text = written(material, light, land), n = needs(text), what = `${name} ${JSON.stringify(n)}`;
    // It is the light of the style that is counted here, or the numbers say nothing.
    expect(n.storage, what).toBeGreaterThanOrEqual(name === "water" ? 1 : 3);
    expect(n.storage, what).toBeLessThanOrEqual(8); expect(n.uniforms, what).toBeLessThanOrEqual(12); expect(n.pictures, what).toBeLessThanOrEqual(16); expect(n.samplers, what).toBeLessThanOrEqual(16); expect(n.room, what).toBeLessThan(8192);
  });
});
