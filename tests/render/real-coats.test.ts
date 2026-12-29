/**
 * The whole materials of the animals of Real, a body and the fur on it, written as three writes them for both kinds of graphics card and in the light of the style: they ask for no more than every card
 * has, read nothing that nobody has set, and the light hears of the sheen of hair.
 */
import { lights } from "three/tsl";
import * as THREE from "three/webgpu";
import { describe, expect, it, vi } from "vitest";
import { beastNodes, CoatPictures } from "../../src/actors/beasts/nodes";
import { actorMaterial } from "../../src/actors/draw/materials";
import { PosePalette } from "../../src/actors/draw/palette";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { TerrainStore } from "../../src/render/core/terrain";
import { immutableLocals } from "../../src/render/core/wgsl-locals";
import { Air } from "../../src/render/styles/real/air";
import { BounceVolume } from "../../src/render/styles/real/bounce";
import { RealLight, registerLight } from "../../src/render/styles/real/light";
import { buildLooks } from "../../src/render/styles/real/looks";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { objectMaterial } from "../../src/render/styles/real/objects";
import { SunShadows } from "../../src/render/styles/real/shadows";
import { vec4 } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import type { RenderContext } from "../../src/render/types";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";

/* eslint-disable @typescript-eslint/no-explicit-any */
vi.stubGlobal("document", { baseURI: "http://localhost/" });
const canvas = { width: 1, height: 1, style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null };
const LAYERS = ["body", "fur"] as const, SIZE: Record<string, number> = { bool: 4, f32: 4, i32: 4, u32: 4, vec2: 8, vec3: 16, vec4: 16, mat2x2: 16, mat3x3: 48, mat4x4: 64 };

/** One triangle with everything that a corner of an animal has. */
const corner = new THREE.BufferGeometry();
for (const [name, size, whole] of [["position", 3, false], ["normal", 4, true], ["paint", 4, true], ["bind", 4, true], ["finish", 4, true], ["share", 4, true], ["uv4", 4, false], ["aBase", 1, false]] as const) corner.setAttribute(name, new THREE.BufferAttribute(whole ? new Uint8Array(3 * size) : new Float32Array(3 * size), size, whole));

const nodes = new FrameUniforms().nodes, palette = new PosePalette(), coats = new CoatPictures(), factory = { objectMaterial: (look: any) => objectMaterial(look, nodes as never) };
const coat = (layer: (typeof LAYERS)[number]): THREE.MeshStandardNodeMaterial => actorMaterial(factory, beastNodes(layer, palette, nodes, coats)) as THREE.MeshStandardNodeMaterial;
const bare = (layer: (typeof LAYERS)[number]): THREE.MeshStandardNodeMaterial => { const m = coat(layer); m.lights = false; m.mrtNode = null as never; return m; };

/** Both stages in the light of the style, followed through the world as on a strong desktop or not at all. */
function lit(material: THREE.Material, followed: boolean): { vertex: string; fragment: string } {
  const noise = buildNoiseTexture(), sky = skyOn(noise), view = new View(), air = new Air(sky, nodes), renderer0 = { coordinateSystem: THREE.WebGPUCoordinateSystem, info: { render: { drawCalls: 0, triangles: 0 } }, hasCompatibility: () => true };
  const shadows = new SunShadows({ renderer: renderer0, caps: { backend: "webgpu", mobile: false }, quality: profileFor(followed ? "high" : "medium", false), nodes, terrain: new TerrainStore(), world: null, camera: new THREE.PerspectiveCamera() } as unknown as RenderContext, { coverage: () => vec4(1).x }, true);
  const light = new RealLight({ sky, openness: air.openness, shadows, bounce: followed ? new BounceVolume({ world: null, renderer: {} } as unknown as RenderContext, sky, buildLooks().mean, true) : null, frame: view.frame, pulse: nodes.pulse, hush: nodes.hush, time: nodes.time });
  const renderer = new THREE.WebGPURenderer({ canvas } as any) as any; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.hasFeature = () => true; renderer.hasCompatibility = () => true; registerLight(renderer);
  const b = renderer.backend.createNodeBuilder(new THREE.Mesh(corner, material), renderer); b.scene = new THREE.Scene(); b.material = b.context.material = material; b.camera = new THREE.PerspectiveCamera(); b.lightsNode = lights([light]); b.build();
  return { vertex: b.vertexShader as string, fragment: b.fragmentShader as string };
}

describe.each(LAYERS)("the %s of an animal", (layer) => {
  it.each([["WebGPU", false], ["WebGL2", true]] as const)("reads nothing that nobody has set on %s, and leaves room for light and air", (_, webgl) => {
    const text = shaderText(bare(layer), webgl, corner); expect(readUnset(text.fragment)).toEqual([]); expect(readUnset(text.vertex)).toEqual([]);
    const all = webgl ? text.vertex.match(/^\s*(?:flat |smooth )?out /gm)! : text.vertex.split("struct VaryingsStruct")[1].split("}")[0].match(/@location/g)!; expect(all.length).toBeLessThanOrEqual(12);
  });
  it.each([["followed", true], ["not followed", false]] as const)("stays within what every card has where light is %s through the world", (_, followed) => {
    const { vertex, fragment } = lit(coat(layer), followed), count = (r: RegExp): number => [...fragment.matchAll(r)].length, main = immutableLocals(fragment).slice(immutableLocals(fragment).indexOf("fn main("));
    let room = 0; for (const [, type] of main.matchAll(/\bvar\s+\w+\s*:\s*(\w+)/g)) room += SIZE[type] ?? 0;
    const places = [...vertex.split("struct VaryingsStruct")[1].split("}")[0].matchAll(/@location\(\s*(\d+)\s*\)/g)].map((m) => Number(m[1])), what = JSON.stringify({ pictures: count(/:\s*texture_/g), samplers: count(/:\s*sampler/g), storage: count(/var<storage/g), room, places });
    expect(count(/:\s*texture_/g), what).toBeLessThanOrEqual(16); expect(count(/:\s*sampler/g), what).toBeLessThanOrEqual(16); expect(count(/var<storage/g), what).toBeLessThanOrEqual(8); expect(room, what).toBeLessThan(8192);
    // A card counts the number of a place, not how many there are.
    expect(Math.max(...places), what).toBeLessThan(16);
    // The coat has three pictures of its own, as it always had.
    expect(new Set([coats.paint, coats.lean, coats.pelt].map((t) => (t as { value: THREE.Texture }).value)).size).toBe(3);
  });
  it("throws its sheen through the light of the style, which keeps it out of the shade, from the very first shader on", () => {
    const { fragment } = lit(coat(layer), true), set = fragment.search(/realSpark = (?!0\.0)/), read = fragment.search(/=[^;=]*\brealSpark\b/); expect(set).toBeGreaterThan(0); expect(read).toBeGreaterThan(set);
    expect(fragment.search(/realRelief = nodeVar|realRelief = [^1]/)).toBeGreaterThan(0);
  });
  it("can be built where nobody tells of the sun or the hour", () => { const m = actorMaterial(factory, beastNodes(layer, palette, { time: nodes.time }, coats)) as THREE.MeshStandardNodeMaterial; m.lights = false; m.mrtNode = null as never; expect(readUnset(shaderText(m, false, corner).fragment)).toEqual([]); });
});
