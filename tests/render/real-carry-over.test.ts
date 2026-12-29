/**
 * A flame in the hand while the quality changes in play. The volume that follows light shines for it on high and medium settings, and on low ones it is switched off: then the plain light of
 * `HandLight` has to take over in the same frame, and hand back without a dip or a flash when quality returns. The style, its volume and the light of a pixel are those of the game, run on the
 * processor.
 */
import { lights } from "three/tsl";
import * as THREE from "three/webgpu";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FrameView, Vec3 } from "../../src/contract";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { TerrainStore } from "../../src/render/core/terrain";
import { carryFlames, createRealStyle } from "../../src/render/styles/real";
import { Around } from "../../src/render/styles/real/around";
import { BounceVolume } from "../../src/render/styles/real/bounce";
import { HandLight, type CarriedLamps } from "../../src/render/styles/real/carried-lamps";
import { cell } from "../../src/render/styles/real/cell";
import { KeyLamps } from "../../src/render/styles/real/key-lamp";
import { RealLight, registerLight, type LightDeps } from "../../src/render/styles/real/light";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { useCell } from "../../src/render/styles/real/surface";
import { Fn, float, output, property, uniform, vec3, vec4 } from "../../src/render/styles/real/tsl";
import type { QualityProfile, RenderContext, StyleOutput, StyleRenderer } from "../../src/render/types";
import { sunDirection } from "../../src/sim/clock";
import { cameraFor, luma } from "./fire-rig";
import { MIDNIGHT, ROOM, colours, room } from "./light-rig";
import { skyOn } from "./real-sky";
import { Stages } from "./stage-run";
import { CpuCompute } from "./wgsl-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Tier = QualityProfile["tier"];
vi.stubGlobal("document", { baseURI: "http://localhost/" });
afterAll(() => { vi.unstubAllGlobals(); });

/** The measured room, shut and at midnight, seen by somebody who stands before its near wall with a torch one metre from it. */
const cave = room("limestone", "limestone", false), WALL = ROOM.z + ROOM.d, EYE = { x: 8.5, y: 84.66, z: WALL - 1.5 }, TORCH = [8.8, 84.05, WALL - 1] as const, AHEAD: Vec3 = { x: 0, y: 0, z: 1 };
/** Places on that wall: right before the flame, and up to two metres aside. */
const SPOTS = [[8.8, 84.4], [7.9, 84.9], [10.3, 83.6], [6.9, 85.4]].map(([x, y]) => [x, y, WALL] as const);
/** As the layer of the actors tells of what is held. */
function carry(lamps: CarriedLamps, held = true): void { lamps.begin(); if (held) lamps.show(1, "torch", { place: TORCH, spin: [0, 0, 0, 1], zoom: 1 }, cave.view, EYE); lamps.finish(); }
const night = { dayPhase: MIDNIGHT, sunDir: sunDirection(MIDNIGHT), dt: 1 / 60, time: 1, hush: 0, daylight: 0, region: "caves", camera: { ...EYE, yaw: 0, pitch: 0, fov: 70 }, underwater: false, actors: [], drops: [], target: null, held: "torch", firstPerson: true } as unknown as FrameView;

/** The light of the style on that wall, of plain white matter or of metal, as its pixel shader has it. No sun gets there. */
class Wall {
  private readonly metal = uniform(0); private readonly stages: Stages;
  constructor(deps: LightDeps, gpu?: CpuCompute) {
    const m = new THREE.MeshStandardNodeMaterial(), nodes = new FrameUniforms().nodes, told = property("vec4", "toldOut"), light = new RealLight({ ...deps, shadows: { visible: () => float(0) } as never }); Object.assign(deps.sky, { cloudShade: () => float(1) });
    let node!: new (light: THREE.Light) => unknown; registerLight({ library: { getLightNodeClass: () => null, addLight: (n: typeof node) => { node = n; } } } as never); (m as any).lightsNode = lights([new node(light)] as never);
    // Lamps that are lit one by one ask the builder for the lights of the scene, after the material is through with its own. There is no scene here.
    const own = (m as any).setupLights.bind(m); (m as any).setupLights = (builder: any) => { builder.lightsNode ??= (m as any).lightsNode; return own(builder); };
    m.colorNode = Fn(() => {
      for (const c of ["corner", "stopped", "body", "sunk", "spark", "thin", "sky"] as const) cell[c].assign(0); for (const c of ["open", "relief", "rough"] as const) cell[c].assign(1); for (const c of ["lamp", "toGrid", "glow"] as const) cell[c].assign(vec3(0));
      cell.metal.assign(this.metal); cell.normal.assign(vec3(0, 0, -1)); cell.face.assign(vec3(0, 0, -1)); return vec4(1);
    })() as never;
    m.fog = false; useCell(m, nodes, false); m.outputNode = Fn(() => { told.assign(output); return output; })() as never;
    this.stages = new Stages(m, new THREE.PlaneGeometry(), cameraFor({ eye: [EYE.x, EYE.y, EYE.z], at: [EYE.x, EYE.y, WALL] }), ["toldOut"]); if (gpu) (this.stages.pixel as any).cpu.stores = (gpu as any).stores;
  }
  /** Brightness of each place. */
  see(metal = 0): number[] {
    this.metal.value = metal; const { pixel, camera } = this.stages, turn = camera.quaternion.clone().invert(), n = SPOTS.length;
    const views = SPOTS.map((p) => new THREE.Vector3(...p).sub(camera.position).applyQuaternion(turn).toArray()), out = new THREE.Vector3(0, 0, -1).applyQuaternion(turn).toArray();
    const given: Record<string, readonly number[]> = { v_positionWorld: SPOTS.flat(), v_positionView: views.flat(), v_positionViewDirection: views.flat().map((v) => -v), v_normalViewGeometry: SPOTS.flatMap(() => out), lod: SPOTS.map(() => 0), fragCoord: SPOTS.flatMap((_, i) => [80.5 + i * 7, 45.5 + i * 3, 0.5, 1]) };
    const told = pixel.run(Object.fromEntries(pixel.inputs.map((s) => { if (!given[s.name]) throw new Error(`No numbers for ${s.name}`); return [s.name, Float32Array.from(given[s.name])]; })), n).toldOut; return SPOTS.map((_, i) => luma(told, i * 4));
  }
}
const mean = (a: readonly number[]): number => a.reduce((s, v) => s + v, 0) / a.length;
const near = (a: readonly number[], b: readonly number[], off: number, what = ""): void => a.forEach((v, i) => expect(Math.abs(v / b[i] - 1), `${what} place ${i}: ${v} against ${b[i]}`).toBeLessThan(off));

describe("the style itself, when Detail is changed in play", () => {
  /** The whole style, on a card that draws nothing: what it tells its shaders is all that counts here. */
  async function started(tier: Tier): Promise<{ style: StyleRenderer; deps: LightDeps; tune: (tier: Tier) => void; frame: (n?: number) => void }> {
    const info = { render: { drawCalls: 0, triangles: 0 } }, known: Record<PropertyKey, unknown> = { info, coordinateSystem: THREE.WebGPUCoordinateSystem, library: { getLightNodeClass: () => true }, autoClear: true, opaque: true, transparent: true, getRenderTarget: () => null, getClearColor: (c: THREE.Color) => c, getClearAlpha: () => 1, hasFeature: () => true, hasCompatibility: () => true, shadowMap: { enabled: true, type: THREE.PCFShadowMap } };
    const renderer = new Proxy(known, { get: (t, k) => (k in t ? t[k] : () => undefined) }), camera = cameraFor({ eye: [EYE.x, EYE.y, EYE.z], at: [EYE.x, EYE.y, WALL] });
    const ctx = { renderer, caps: { backend: "webgpu", compute: true, mobile: false, hdr: false }, quality: profileFor(tier, false), nodes: new FrameUniforms().nodes, terrain: new TerrainStore(), world: cave.view, camera, lightAt: (_x: number, _y: number, _z: number, out = new THREE.Vector4()) => out.set(0, 0, 0, 0), breathe: async () => undefined, compile: async () => undefined } as unknown as RenderContext & { quality: unknown };
    const style = createRealStyle(); await style.create(ctx); style.resize(64, 36); const target = { target: new THREE.RenderTarget(64, 36), clip: null } as StyleOutput;
    const deps = (style.scene.children.find((o) => (o as any).isRealLight) as RealLight).deps;
    return { style, deps, tune: (next) => { ctx.quality = profileFor(next, false) as never; style.setQuality!(ctx.quality as never); }, frame: (n = 1) => { for (let i = 0; i < n; i++) style.render(night, target); } };
  }
  const lampsOf = (style: StyleRenderer): CarriedLamps => (style as unknown as { carriedLamps: CarriedLamps }).carriedLamps;

  it("lights the wall before a torch in the very next frame as if it had started on low, whatever it started on, and as often as it is changed", async () => {
    const low = await started("low"); carry(lampsOf(low.style)); low.frame(); const born = new Wall(low.deps), lit = born.see(), steel = born.see(1); carry(lampsOf(low.style), false); low.frame(); const dark = born.see(), black = born.see(1);
    const torch = lit.map((v, i) => v - dark[i]), shine = steel.map((v, i) => v - black[i]); expect(Math.min(...torch)).toBeGreaterThan(0.1); expect(low.deps.bounce).toBeNull();
    for (const tier of ["high", "medium"] as const) {
      const one = await started(tier), lamps = lampsOf(one.style), hand = one.deps.handLight!, share = one.deps.bounce!.share; carry(lamps); one.frame(90);
      expect(share.value, tier).toBe(1); expect(hand.light.value.length(), tier).toBe(0);
      const wall = new Wall(one.deps);
      for (let round = 0; round < 2; round++) {
        one.tune("low"); one.frame(); expect(share.value).toBe(0); const now = wall.see(), metal = wall.see(1);
        // The layer of the actors goes on filling the list that it was given at the start.
        expect(lampsOf(one.style)).toBe(lamps); carry(lamps, false); one.frame(); const out = wall.see(), bare = wall.see(1); expect(hand.light.value.length()).toBe(0);
        near(now.map((v, i) => v - out[i]), torch, 0.001, `${tier}, round ${round}`); near(metal.map((v, i) => v - bare[i]), shine, 0.001, `${tier}, metal, round ${round}`);
        carry(lamps); one.frame(); near(wall.see(), now, 0.001); one.tune(tier); one.frame(90); expect(share.value).toBe(1); expect(hand.light.value.length()).toBe(0);
      }
      one.style.dispose();
    }
    low.style.dispose();
  }, 60_000);
});

describe.each([["high", true], ["medium", false]] as const)("a volume built on %s settings", (name, high) => {
  const gpu = new CpuCompute(), hand = new HandLight(), sky = skyOn(buildNoiseTexture()), eye = new THREE.Vector3(EYE.x, EYE.y, EYE.z), keys = high ? new KeyLamps(sky) : null;
  /** Whether the card really follows light. That is most of the work, and only who looks at followed light needs it. */
  let volume!: BounceVolume, wall!: Wall, follows = true;
  const frame = (n = 1): void => { for (let i = 0; i < n; i++) { volume.update(eye, 1 / 60); carryFlames(hand, keys, volume, cave.view, EYE, eye, AHEAD, 1 / 60, false); } };
  /** On, and light followed in full. */
  const up = (): void => { volume.enabled = true; for (let i = 0; i < 120 && (volume.share.value as number) < 1; i++) frame(); expect(volume.share.value).toBe(1); };
  /** Keys that shade relief: how many there are, and how strongly the strongest does. */
  const keyed = (): number[] => ((keys as any).keys as { light: { value: THREE.Vector4 } }[]).map((k) => k.light.value.x * k.light.value.w).filter((v) => v > 0);

  beforeAll(() => {
    Object.assign(sky, { cloudShade: () => float(1) }); sky.update(night);
    volume = new BounceVolume({ world: cave.view, renderer: { compute: (n: THREE.ComputeNode, size?: number) => { if (follows) gpu.compute(n, size ?? null); } } } as unknown as RenderContext, sky, colours(), high, hand.carried);
    const nodes = new FrameUniforms().nodes, around = new Around(sky, colours(), false, false);
    wall = new Wall({ sky, around, handLight: hand, openness: float(0), shadows: null as never, bounce: volume, frame: float(1), pulse: nodes.pulse, hush: nodes.hush, time: nodes.time }, gpu);
    carry(hand.carried); up(); frame(8);
  }, 60_000);

  it("shines for the flame alone once it follows light, and hands over and takes back without one dark or doubled frame", () => {
    expect(volume.share.value).toBe(1); expect(hand.light.value.length()).toBe(0);
    // The soft edge of a shadow is another one in each picture, for steadying to average, so a dozen of them tell what light that is followed looks like.
    const steady = Array.from({ length: 12 }, () => { frame(); return wall.see(); }), followed = SPOTS.map((_, k) => mean(steady.map((s) => s[k]))); expect(Math.min(...followed), `${followed}`).toBeGreaterThan(0.1);
    volume.enabled = false; frame(); const plain = wall.see(), what = `${name}: followed ${mean(followed)}, plain ${mean(plain)}`; expect(Math.min(...plain), what).toBeGreaterThan(0.1); expect(hand.light.value.x).toBeGreaterThan(1);
    frame(30); near(wall.see(), plain, 1e-6, "low for a while,");
    // Up again. The volume needs some frames to know the place, and then comes in over less than half a second.
    volume.enabled = true; let was = plain, waited = 0, mixed = 0; const least = plain.map((v, k) => Math.min(v, ...steady.map((s) => s[k]))), most = plain.map((v, k) => Math.max(v, ...steady.map((s) => s[k])));
    for (let i = 0, after = 0; i < 120 && after < 8; i++) {
      frame(); if (volume.share.value === 1) after++; const share = volume.share.value as number, now = wall.see(); if (share === 0) { waited++; near(now, plain, 1e-6, "while it is still searched for,"); } else if (share < 1) mixed++;
      // (A frame without a flame would be a step of nearly all there is, and one with two of them would be twice as bright.)
      now.forEach((v, k) => { const at = `${what}, frame ${i}, share ${share}, place ${k}`; expect(v, at).toBeGreaterThan(least[k] * 0.85); expect(v, at).toBeLessThan(most[k] * 1.15); expect(Math.abs(v - was[k]), at).toBeLessThan(most[k] * 0.2); }); was = now;
    }
    expect(waited).toBeGreaterThan(0); expect(mixed).toBeGreaterThan(10); expect(volume.share.value).toBe(1); expect(hand.light.value.length()).toBe(0); near([mean(wall.see())], [mean(followed)], 0.1, "back where it was,");
  }, 60_000);

  it("goes out in the frame in which the torch is put away, on every setting", () => {
    follows = false; const { torchHue, relight } = volume as any, put = (held: boolean): void => { carry(hand.carried, held); frame(); };
    up(); put(true); expect(torchHue.value.length()).toBeGreaterThan(1); expect(relight.lampCount.value).toBe(1); put(false); expect(torchHue.value.length()).toBe(0); expect(relight.lampCount.value).toBe(0); expect(hand.light.value.length()).toBe(0);
    volume.enabled = false; put(true); expect(Math.min(...wall.see())).toBeGreaterThan(0.1); put(false); expect(hand.light.value.length()).toBe(0); expect(Math.max(...wall.see())).toBeLessThan(0.02); put(true);
  }, 60_000);

  it("looks for no flame in sight while the volume shines for it", () => {
    follows = false; up(); let asked = 0; const watched = { ...cave.view, get: (x: number, y: number, z: number) => { asked++; return cave.view.get(x, y, z); } }, now = (): void => carryFlames(hand, keys, volume, watched, EYE, eye, AHEAD, 1 / 60, false);
    now(); expect(asked).toBe(0); volume.enabled = false; now(); expect(asked).toBeGreaterThan(0);
  }, 60_000);

  if (high) it("goes on shading the relief for the flame, with one key and at full strength in every frame", () => {
    follows = false; up(); frame(90); const full = Math.max(...keyed()); expect(keyed()).toHaveLength(1); volume.enabled = false; frame(); expect(keyed()).toHaveLength(1); expect(keyed()[0]).toBeCloseTo(full, 3); frame(10); volume.enabled = true;
    for (let i = 0; i < 90; i++) { frame(); expect(keyed(), `frame ${i}, share ${volume.share.value}`).toHaveLength(1); expect(keyed()[0], `frame ${i}, share ${volume.share.value}`).toBeCloseTo(full, 3); }
  }, 60_000);
});
