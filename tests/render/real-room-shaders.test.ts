/**
 * What pixels of Real do with the daylight of `room-light.ts`, on devices where no light is followed on the graphics card (WebGL 2, phones): the whole light of the style on stone under a roof,
 * and what the shaders of all that is lit have to bind for it. The light itself is tested in real-room-light.test.ts.
 */
import { lights } from "three/tsl";
import * as THREE from "three/webgpu";
import { describe, expect, it, vi } from "vitest";
import { actorMaterial } from "../../src/actors/draw/materials";
import { actorNodes } from "../../src/actors/draw/nodes";
import { PosePalette } from "../../src/actors/draw/palette";
import { blankPictures, skinNodes } from "../../src/actors/people/surface";
import { makeState, type FrameView, type WorldView } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { decodeTerrain } from "../../src/render/core/decode";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { TerrainStore } from "../../src/render/core/terrain";
import { Air } from "../../src/render/styles/real/air";
import { Around } from "../../src/render/styles/real/around";
import { HandLight } from "../../src/render/styles/real/carried-lamps";
import { cell } from "../../src/render/styles/real/cell";
import { Made } from "../../src/render/styles/real/ground/made";
import { MatterTable } from "../../src/render/styles/real/ground/maps";
import { shadeGround } from "../../src/render/styles/real/ground/shade";
import { groundUniforms, sheetVertex } from "../../src/render/styles/real/ground/sheets";
import { KeyLamps } from "../../src/render/styles/real/key-lamp";
import { RealLight, registerLight } from "../../src/render/styles/real/light";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { objectMaterial } from "../../src/render/styles/real/objects";
import { RoomLight } from "../../src/render/styles/real/room-light";
import { SunShadows } from "../../src/render/styles/real/shadows";
import type { Sky } from "../../src/render/styles/real/sky";
import { Stuff } from "../../src/render/styles/real/stuff";
import { useCell } from "../../src/render/styles/real/surface";
import { Fn, float, output, property, uniform, vec3, vec4 } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import type { RenderContext } from "../../src/render/types";
import { sunDirection } from "../../src/sim/clock";
import { cameraFor, luma, type V3 } from "./fire-rig";
import { Boxes, NOON, colours } from "./light-rig";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { Stages } from "./stage-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
vi.stubGlobal("document", { baseURI: "http://localhost/" });
const canvas = { width: 1, height: 1, style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null };

describe("what WebGL 2 has to bind for it", () => {
  const noise = buildNoiseTexture(), sky = skyOn(noise), nodes = new FrameUniforms().nodes, vertex = decodeTerrain(), stuff = new Stuff({} as THREE.WebGPURenderer, { size: 512, blocks: "bc7", streamDetail: true }), view = new View(), air = new Air(sky, nodes);
  const card = { coordinateSystem: THREE.WebGLCoordinateSystem, info: { render: { drawCalls: 0, triangles: 0 } }, hasCompatibility: () => true };
  const shadows = new SunShadows({ renderer: card, caps: { backend: "webgl2", mobile: false }, quality: profileFor("high", false), nodes, terrain: new TerrainStore(), world: null, camera: new THREE.PerspectiveCamera() } as unknown as RenderContext, { coverage: () => vec4(1).x }, false);
  const lightWith = (room?: RoomLight): RealLight => new RealLight({ sky, around: new Around(sky, colours(), true, false, room), room, handLight: new HandLight(), openness: air.openness, shadows, bounce: null, frame: view.frame, pulse: nodes.pulse, hush: nodes.hush, time: nodes.time }), full = lightWith(new RoomLight(sky, colours(), false)), bare = lightWith();
  const made = new Made({ vertex, nodes, noise, sky, stuff, buffered: false, reach: uniform(12), key: new KeyLamps(sky, 1), dig: () => undefined, lamps: () => undefined }, 9), palette = new PosePalette(), factory = { objectMaterial: (look: any) => objectMaterial(look, nodes as never) };
  const ground = (kind: "near" | "far"): THREE.Material => { const m = new THREE.MeshStandardNodeMaterial(), u = groundUniforms(), v = sheetVertex(kind, u), near = kind === "near"; m.fog = false; m.positionNode = v.local; m.vertexNode = v.clip; m.colorNode = shadeGround({ maps: stuff, table: new MatterTable(stuff).texture, noise, sky, nodes, ground: u, reach: uniform(22), blades: uniform(new THREE.Vector2(10, 20)), key: near ? new KeyLamps(sky, 1) : undefined }, v.pixel, near, near ? 12 : 0); m.userData.keyLamp = near; useCell(m, nodes, true, undefined, true); return m; };
  const sheet = (): THREE.BufferGeometry => { const g = new THREE.BufferGeometry(); for (const [name, size] of [["position", 3], ["even", 2], ["slide", 4]] as const) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(size), size)); for (const name of ["skinA", "skinB", "skinC"]) g.setAttribute(name, new THREE.BufferAttribute(new Uint32Array(4), 4)); return g; };
  const land = (): THREE.BufferGeometry => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Uint32Array(16), 4)); return g; };
  const body = (): THREE.BufferGeometry => { const g = new THREE.PlaneGeometry(); for (const name of ["color", "bones", "pull", "bind", "paint", "finish"]) g.setAttribute(name, new THREE.BufferAttribute(new Uint8Array(16), 4, true)); g.setAttribute("aBase", new THREE.BufferAttribute(new Float32Array(4), 1)); return g; };
  const all: Record<string, () => [THREE.Material, THREE.BufferGeometry]> = {
    "ground close by": () => [ground("near"), sheet()], "ground far off": () => [ground("far"), sheet()], "what is built": () => [made.terrain("opaque", vertex.position), land()], "what is built, with holes": () => [made.terrain("cutout", vertex.position), land()],
    "one's own arm": () => [actorMaterial(factory as never, skinNodes("real", palette, nodes, blankPictures("real"))), body()], "what one holds": () => [actorMaterial(factory as never, actorNodes("real", "solid", palette, nodes, (at) => made.carried(at))), body()], bodies: () => [objectMaterial({ color: "#808080", lightNode: vec4(float(1), 0, 0, 0) } as never, nodes), body()],
  };
  function written([material, geometry]: [THREE.Material, THREE.BufferGeometry], light: RealLight): string {
    const renderer = new THREE.WebGPURenderer({ canvas, forceWebGL: true } as any) as any; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.hasFeature = renderer.hasCompatibility = () => true; renderer.backend.gl = {}; renderer.backend.extensions = { has: () => true, get: () => null }; registerLight(renderer);
    const b = renderer.backend.createNodeBuilder(new THREE.Mesh(geometry, material), renderer); b.scene = new THREE.Scene(); b.material = b.context.material = material; b.camera = new THREE.PerspectiveCamera(); b.lightsNode = lights([light]); b.build(); return b.fragmentShader as string;
  }
  const pictures = (text: string): string[] => [...text.matchAll(/^\s*uniform\s+(?:highp |mediump |lowp )?(\w*sampler\w*)\s+(\w+)/gm)].map((m) => m[1]);
  // Sixteen are all that WebGL 2 promises to a pixel. One more, and a whole kind of thing is not drawn.
  it.each(Object.keys(all))("is one picture more, still within the sixteen, and leaves nothing unset: %s", (name) => {
    const text = written(all[name](), full), before = written(all[name](), bare), list = pictures(text);
    expect(list.length, list.join(" ")).toBeLessThanOrEqual(16); expect(list.length - pictures(before).length).toBe(1); expect(list.filter((s) => s === "sampler3D").length).toBe(1 + pictures(before).filter((s) => s === "sampler3D").length);
    expect(readUnset(text)).toEqual(readUnset(before));
  }, 60_000);
});

/** A room of limestone, nine cells each way and five high, that stands on stone in the open. All of its sides are a block thick. */
const Y = 61, EYE = { x: 0.5, y: Y + 1.62, z: 2.5 };
const house = (roof: string | 0): Boxes => new Boxes(60).fill([-5, Y, -5], [5, Y + 5, 5], "limestone").fill([-4, Y, -4], [4, Y + 4, 4], 0).fill([-4, Y + 5, -4], [4, Y + 5, 4], roof);
/** What the flood fill of the game makes of it: past a roof of slabs all is day, and inside of whole blocks there is none. */
const seen = (w: Boxes, inside: number): WorldView => ({ seed: 0, get: w.get, isLoaded: () => true, light: (x, y, z) => (Math.max(Math.abs(x), Math.abs(z)) <= 4 && y >= Y && y <= Y + 4 ? inside : w.get(x, y, z) ? 0 : 0xf000), top: () => Y + 5 });
function skyAt(phase: number): Sky { const sky = skyOn(buildNoiseTexture()); sky.update({ dayPhase: phase, sunDir: sunDirection(phase), dt: 1, hush: 0, camera: { x: 0, y: 0, z: 0 } } as unknown as FrameView); return sky; }

/** The whole light of the style on level matter, as a device has it that follows no light. */
class Floor {
  private readonly given = { sky: uniform(1), lamp: uniform(new THREE.Vector3()), metal: uniform(0), rough: uniform(1) } as Record<string, any>; private readonly stages: Stages; readonly material = new THREE.MeshStandardNodeMaterial();
  readonly room: RoomLight | undefined; readonly around: Around;
  constructor(view: WorldView, inside: boolean, followed = false, level = 0) {
    const { given, material: m } = this, sky = skyAt(NOON), nodes = new FrameUniforms().nodes, told = property("vec4", "toldOut"); Object.assign(sky, { cloudShade: () => float(1) }); this.room = inside ? new RoomLight(sky, colours(), false) : undefined; this.around = new Around(sky, colours(), !followed, false, this.room);
    for (let i = 0; i < 420; i++) { this.room?.update(view, EYE, 1 / 60, false); this.around.update(view, EYE, { x: level, y: 0, z: 0, w: 0 }, 1 / 60, false); }
    const bounce = followed ? { lampsApart: false, share: float(1), rooted: () => float(1), shore: () => float(0), amid: (p: unknown) => p, spot: (p: unknown) => p, gather: () => vec4(0.1, 0.05, 0.01, 1), shine: () => vec4(0.03, 0.02, 0, 1), unlit: () => float(0) } : null;
    const light = new RealLight({ sky, around: this.around, room: this.room, openness: float(0), shadows: { visible: () => float(0) } as never, bounce: bounce as never, frame: float(1), pulse: nodes.pulse, hush: nodes.hush, time: nodes.time });
    let node!: new (light: THREE.Light) => unknown; registerLight({ library: { getLightNodeClass: () => null, addLight: (n: typeof node) => { node = n; } } } as never); (m as any).lightsNode = lights([new node(light)] as never);
    m.colorNode = Fn(() => {
      for (const c of ["corner", "stopped", "body", "sunk", "spark", "thin"] as const) cell[c].assign(0); for (const c of ["open", "relief"] as const) cell[c].assign(1); for (const c of ["toGrid", "glow"] as const) cell[c].assign(vec3(0));
      cell.sky.assign(given.sky); cell.lamp.assign(given.lamp); cell.metal.assign(given.metal); cell.rough.assign(given.rough); cell.normal.assign(vec3(0, 1, 0)); cell.face.assign(vec3(0, 1, 0)); return vec4(0.5, 0.5, 0.5, 1);
    })() as never;
    m.fog = false; useCell(m, nodes, false); m.outputNode = Fn(() => { told.assign(output); return output; })() as never; this.stages = new Stages(m, new THREE.PlaneGeometry(), cameraFor({ eye: [EYE.x, EYE.y, EYE.z], at: [0.5, Y, 0] }), ["toldOut"]);
  }
  see(at: V3, sky: number, lamp: V3 = [0, 0, 0], metal = 0, rough = 1): number {
    this.given.sky.value = sky; this.given.lamp.value.set(...lamp); this.given.metal.value = metal; this.given.rough.value = rough; const { pixel, camera } = this.stages, toEye = new THREE.Vector3(EYE.x - at[0], EYE.y - at[1], EYE.z - at[2]).applyQuaternion(camera.quaternion.clone().invert()).toArray();
    const given: Record<string, readonly number[]> = { v_positionWorld: at, v_positionViewDirection: toEye, v_positionView: toEye.map((v) => -v), v_normalViewGeometry: [0, 0, 1], lod: [0], fragCoord: [80.5, 45.5, 0.5, 1] };
    return luma([...pixel.run(Object.fromEntries(pixel.inputs.map((s) => [s.name, Float32Array.from(given[s.name])])), 1).toldOut.subarray(0, 3)]);
  }
}

describe("the light of the style under a roof", () => {
  const AT: V3[] = [[0.5, Y, 0.5], [-2.3, Y, 1.7], [3.9, Y, -3.9]], TORCH: V3 = [11 / 15, 8 / 15, 4 / 15], MATTER = [[0, 1], [0, 0.4], [1, 0.4]] as const;
  const slabs = new Floor(seen(house("stone_brick_slab"), 0xf000), true, false, 1), shut = new Floor(seen(house("limestone"), 0), true), flooded = new Floor(seen(house("stone_brick_slab"), 0xf000), false, false, 1);
  it("is that of a sealed room when the roof is made of slabs, dark or beside a torch, on stone and on metal, dull or polished", () => {
    for (const at of AT) for (const [metal, rough] of MATTER) for (const lamp of [[0, 0, 0], TORCH] as V3[]) {
      const told = `${at} metal ${metal} rough ${rough} lamp ${lamp[0].toFixed(1)}`, a = slabs.see(at, 1, lamp, metal, rough), b = shut.see(at, 0, lamp, metal, rough), was = flooded.see(at, 1, lamp, metal, rough);
      expect(Math.abs(a - b), told).toBeLessThan(0.03 * b + 0.002); if (!lamp[0]) expect(was, told).toBeGreaterThan(50 * a);
    }
  }, 60_000);
  it("is just what it was in the open", () => {
    const plain: WorldView = { seed: 0, get: (_x, y) => (y < Y ? makeState(BLOCK.stone) : 0), isLoaded: () => true, light: (_x, y) => (y < Y ? 0 : 0xf000), top: () => Y - 1 }, now = new Floor(plain, true, false, 1), was = new Floor(plain, false, false, 1);
    for (const at of AT) for (const [metal, rough] of MATTER) { const a = now.see(at, 1, TORCH, metal, rough), b = was.see(at, 1, TORCH, metal, rough); expect(a, `${at} metal ${metal} rough ${rough}`).toBeCloseTo(b, 5); }
  }, 60_000);
  it("asks for none of it where light is followed on the graphics card: the shader is the same to the letter", () => {
    const view = seen(house("limestone"), 0), text = (room: boolean): string => shaderText(new Floor(view, room, true).material, false, false).fragment; expect(text(true)).toBe(text(false));
  }, 60_000);
});
