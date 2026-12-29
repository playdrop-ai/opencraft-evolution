/**
 * What graphics cards have to bind for the daylight that stands by for low settings (real-room-standby.test.ts): nothing. The largest shaders of Real that are lit are written as three writes them,
 * with it and without it, and counted as in real-limits.test.ts.
 */
import { lights } from "three/tsl";
import * as THREE from "three/webgpu";
import { describe, expect, it, vi } from "vitest";
import { decodeTerrain } from "../../src/render/core/decode";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { TerrainStore } from "../../src/render/core/terrain";
import { immutableLocals } from "../../src/render/core/wgsl-locals";
import { Air } from "../../src/render/styles/real/air";
import { BounceVolume } from "../../src/render/styles/real/bounce";
import { HandLight } from "../../src/render/styles/real/carried-lamps";
import { Made } from "../../src/render/styles/real/ground/made";
import { MatterTable } from "../../src/render/styles/real/ground/maps";
import { shadeGround } from "../../src/render/styles/real/ground/shade";
import { groundUniforms, sheetVertex } from "../../src/render/styles/real/ground/sheets";
import { KeyLamps } from "../../src/render/styles/real/key-lamp";
import { RealLight, registerLight } from "../../src/render/styles/real/light";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { SunShadows } from "../../src/render/styles/real/shadows";
import { Stuff } from "../../src/render/styles/real/stuff";
import { useCell } from "../../src/render/styles/real/surface";
import { uniform, vec4 } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import type { RenderContext } from "../../src/render/types";
import { colours } from "./light-rig";
import { skyOn } from "./real-sky";
import { readUnset } from "./shader-unset";

/* eslint-disable @typescript-eslint/no-explicit-any */
vi.stubGlobal("document", { baseURI: "http://localhost/" });
const SIZE: Record<string, number> = { bool: 4, f32: 4, i32: 4, u32: 4, vec2: 8, vec3: 16, vec4: 16, mat2x2: 16, mat3x3: 48, mat4x4: 64 };
const mainOf = (text: string): string => text.slice(text.indexOf("fn main("));
/** Reads of pictures that every pixel makes, whatever it finds out on the way: those that lie in no branch. */
function always(text: string): number {
  let reads = 0; const open: boolean[] = [];
  for (const line of mainOf(text).split("\n")) { if (!open.includes(true)) reads += [...line.matchAll(/textureSampleLevel\s*\(/g)].length; for (const c of line) if (c === "{") open.push(/\bif\s*\(|\belse\b/.test(line)); else if (c === "}") open.pop(); }
  return reads;
}

describe.each([["high", true], ["medium", false]] as const)("the shaders of Real on %s settings", (_, high) => {
  const noise = buildNoiseTexture(), sky = skyOn(noise), nodes = new FrameUniforms().nodes, vertex = decodeTerrain(), stuff = new Stuff({} as THREE.WebGPURenderer, { size: 512, blocks: "bc7", streamDetail: true }), view = new View(), air = new Air(sky, nodes), card = { coordinateSystem: THREE.WebGPUCoordinateSystem, info: { render: { drawCalls: 0, triangles: 0 } }, hasCompatibility: () => true };
  const shadows = new SunShadows({ renderer: card, caps: { backend: "webgpu", mobile: false }, quality: profileFor(high ? "high" : "medium", false), nodes, terrain: new TerrainStore(), world: null, camera: new THREE.PerspectiveCamera() } as unknown as RenderContext, { coverage: () => vec4(1).x }, true), volume = new BounceVolume({ world: null, renderer: {} } as unknown as RenderContext, sky, colours(), high), bare = Object.create(volume, { room: { value: undefined } }) as BounceVolume;
  const lightOf = (bounce: BounceVolume): RealLight => new RealLight({ sky, handLight: new HandLight(), openness: air.openness, shadows, bounce, frame: view.frame, pulse: nodes.pulse, hush: nodes.hush, time: nodes.time }), key = high ? new KeyLamps(sky) : undefined;
  const ground = (kind: "near" | "far"): THREE.Material => { const m = new THREE.MeshStandardNodeMaterial(), u = groundUniforms(), v = sheetVertex(kind, u), near = kind === "near"; m.fog = false; m.positionNode = v.local; m.vertexNode = v.clip; m.colorNode = shadeGround({ maps: stuff, table: new MatterTable(stuff).texture, noise, sky, nodes, ground: u, reach: uniform(22), blades: uniform(new THREE.Vector2(10, 20)), key: near ? key : undefined, leads: high ? () => volume : undefined }, v.pixel, near, near ? 12 : 0); m.userData.keyLamp = near && high; useCell(m, nodes, true, undefined, true); return m; };
  const made = new Made({ vertex, nodes, noise, sky, stuff, buffered: true, reach: uniform(12), key, dig: () => undefined, lamps: () => undefined }, 9);
  const sheet = (): THREE.BufferGeometry => { const g = new THREE.BufferGeometry(); for (const [name, size] of [["position", 3], ["even", 2], ["slide", 4]] as const) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(size), size)); for (const name of ["skinA", "skinB", "skinC"]) g.setAttribute(name, new THREE.BufferAttribute(new Uint32Array(4), 4)); return g; }, land = (): THREE.BufferGeometry => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Uint32Array(16), 4)); return g; };
  const all: Record<string, () => [THREE.Material, THREE.BufferGeometry]> = { "ground close by": () => [ground("near"), sheet()], "ground far off": () => [ground("far"), sheet()], "what is built": () => [made.terrain("opaque", vertex.position), land()] };
  function needs([material, geometry]: [THREE.Material, THREE.BufferGeometry], light: RealLight) {
    const canvas = { width: 1, height: 1, style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null }, renderer = new THREE.WebGPURenderer({ canvas } as any) as any; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.hasFeature = renderer.hasCompatibility = () => true; registerLight(renderer);
    const b = renderer.backend.createNodeBuilder(new THREE.Mesh(geometry, material), renderer); b.scene = new THREE.Scene(); b.material = b.context.material = material; b.camera = new THREE.PerspectiveCamera(); b.lightsNode = lights([light]); b.build();
    const text = b.fragmentShader as string, count = (r: RegExp): number => [...text.matchAll(r)].length; let room = 0; for (const [, type] of mainOf(immutableLocals(text)).matchAll(/\bvar\s+\w+\s*:\s*(\w+)/g)) room += SIZE[type] ?? 0;
    return { bound: { storage: count(/var<storage/g), uniforms: count(/var<uniform>/g), pictures: count(/:\s*texture_/g), samplers: count(/:\s*sampler/g) }, reads: count(/textureSampleLevel\s*\(/g), always: always(text), room, unset: readUnset(text) };
  }
  it.each(Object.keys(all))("bind nothing more for it, and read nothing more while light is followed: %s", (name) => {
    const now = needs(all[name](), lightOf(volume)), was = needs(all[name](), lightOf(bare)), told = `${name} ${JSON.stringify(was)} -> ${JSON.stringify(now)}`; expect(now.bound, told).toEqual(was.bound); expect(now.unset, told).toEqual(was.unset);
    // It is in there, and all of it behind a question.
    expect(now.reads, told).toBeGreaterThan(was.reads); expect(was.always, told).toBeGreaterThan(0); expect(now.always, told).toBe(was.always);
    expect(now.bound.storage, told).toBeLessThanOrEqual(8); expect(now.bound.uniforms, told).toBeLessThanOrEqual(12); expect(now.bound.pictures, told).toBeLessThanOrEqual(16); expect(now.bound.samplers, told).toBeLessThanOrEqual(16); expect(now.room, told).toBeLessThan(8192);
  }, 60_000);
});
