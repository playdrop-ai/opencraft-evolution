/**
 * What metal of Real mirrors (`around.ts`): the world by direction, even where the world is even, nothing of a place that has been left, and at a fixed price. The shaders run here as the
 * graphics card gets them: the read of the picture through `ask`, and the whole light of the style on a plate of metal through `Stages`.
 */
import { lights } from "three/tsl";
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { makeState, type FrameView, type WorldView } from "../../src/contract";
import { BLOCK, BLOCKS } from "../../src/content/blocks";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { Around, BUDGET, GRADES, TILE, WAYS, lampLightAt, openSkyAt, type Flame } from "../../src/render/styles/real/around";
import { HandLight } from "../../src/render/styles/real/carried-lamps";
import { cell } from "../../src/render/styles/real/cell";
import { RealLight, lampLight, openSky, registerLight, skyShare } from "../../src/render/styles/real/light";
import { SPARE_ROWS, type Sky } from "../../src/render/styles/real/sky";
import { useCell } from "../../src/render/styles/real/surface";
import { Fn, float, output, property, uniform, vec3, vec4 } from "../../src/render/styles/real/tsl";
import { sunDirection } from "../../src/sim/clock";
import { ask, cameraFor, luma, type V3 } from "./fire-rig";
import { Boxes, MIDNIGHT, NOON, colours } from "./light-rig";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { Stages } from "./stage-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
const noise = new THREE.DataTexture(new Uint8Array(32 * 32 * 4).fill(128), 32, 32); noise.generateMipmaps = true; noise.magFilter = THREE.LinearFilter; noise.minFilter = THREE.LinearMipmapLinearFilter;
function skyAt(phase: number, hush = 0): Sky { const sky = skyOn(noise); sky.update({ dayPhase: phase, sunDir: sunDirection(phase), dt: 1, hush, camera: { x: 0, y: 0, z: 0 } } as unknown as FrameView); return sky; }
const EYE = { x: 0.5, y: 61.5, z: 0.5 }, DARK = { x: 0, y: 0, z: 0, w: 0 }, OPEN = { x: 1, y: 0, z: 0, w: 0 };
/** A world of boxes with the same light everywhere. `top`: 127 where a roof lies over all of it. */
const view = (get: WorldView["get"], light: number | ((x: number) => number) = 0, top: number | ((x: number) => number) = 127): WorldView => ({ seed: 0, get, isLoaded: () => true, light: (x) => (typeof light === "number" ? light : light(x)), top: (x) => (typeof top === "number" ? top : top(x)) });
/** A chamber in the rock, nine cells each way, with the eye in the middle of it. */
const chamber = (): Boxes => new Boxes().fill([-5, 56, -5], [5, 66, 5], "stone").fill([-4, 57, -4], [4, 65, 4], 0);
const plain = view((_x, y) => (y <= 59 ? makeState(BLOCK.grass_block) : 0), 0xf000, 59);
/** Colours with which every block is black and shines by itself, all of them alike. */
const EVEN = Float32Array.from({ length: BLOCKS.length * 24 }, (_, i) => (i % 8 > 3 && i % 8 < 7 ? 1 : 0));
const settle = (a: Around, w: WorldView, frames = 240, level = DARK, lamps?: Flame[]): Around => { for (let i = 0; i < frames; i++) a.update(w, EYE, level, 1 / 60, false, lamps); return a; };

const unit = ([x, y, z]: V3): V3 => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
/** Directions spread evenly over the whole sphere. */
const sphere = (n: number): V3[] => Array.from({ length: n }, (_, i) => { const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.399963; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
const ratios = (a: Around, dirs: readonly V3[], rough: number): number[][] => { const r = ask(dirs.length, [Float32Array.from(dirs.flatMap((d) => [...unit(d), rough]))], (d) => vec4(a.ratio(d.xyz, d.w), 1)); return dirs.map((_, i) => [...r.subarray(i * 4, i * 4 + 3)]); };
/** The light that metal mirrors from a direction: what is kept, times the light far and wide as the volume holds it, which is the light of the six sides. */
function mirrored(a: Around, dirs: readonly V3[], rough: number): number[][] {
  const cube = (a as any).cube as Float32Array;
  return ratios(a, dirs, rough).map((r, i) => { const [x, y, z] = unit(dirs[i]); return r.map((v, c) => v * (x * x * cube[(x > 0 ? 0 : 3) + c] + y * y * cube[(y > 0 ? 6 : 9) + c] + z * z * cube[(z > 0 ? 12 : 15) + c])); });
}
const EAST: V3 = [1, 0, 0], WEST: V3 = [-1, 0, 0], UP: V3 = [0, 1, 0], DOWN: V3 = [0, -1, 0];

describe("the sums that are written twice", () => {
  const dirs = sphere(400), given = Float32Array.from(dirs.flatMap((d) => [...d, 0]));
  const alike = (shader: Float32Array, plainly: (d: V3, out: number[]) => void, of: readonly V3[], told: string): void => of.forEach((d, i) => { const out = [0, 0, 0]; plainly(d, out); for (let c = 0; c < 3; c++) expect(Math.abs(shader[i * 4 + c] - out[c]), `${told} ${d} ${c}`).toBeLessThan(0.01 * Math.abs(out[c]) + 1e-4); });
  it.each([["noon", NOON, 0], ["a low sun", 0.47, 0], ["after sunset", 0.52, 0], ["midnight", MIDNIGHT, 0], ["the Hush", 0.6, 0.7]])("say the same of the sky as the shader does: %s", (name, phase, hush) => {
    const sky = skyAt(phase, hush); alike(ask(dirs.length, [given], (d) => vec4(sky.glow(d.xyz), 1)), (d, out) => sky.glowAt(...d, out), dirs, name); alike(ask(dirs.length, [given], (d) => vec4(openSky(sky, d.xyz), 1)), (d, out) => openSkyAt(sky, ...d, out), dirs, name);
  });
  it("say the same of a lamp", () => {
    const levels: V3[] = [[0, 0, 0], [14, 11, 7], [6, 3, 0], [15, 8, 2], [3, 11, 10], [1, 6, 5], [5, 3, 12], [15, 15, 15]].map(([r, g, b]) => [r / 15, g / 15, b / 15]);
    alike(ask(levels.length, [Float32Array.from(levels.flatMap((l) => [...l, 0]))], (l) => vec4(lampLight(l.xyz), 1)), (l, out) => lampLightAt(...l, out), levels, "lamp");
  });
  it("leave the sky as it was: nothing of what is kept behind it gets into the zenith", () => {
    const sky = skyAt(NOON), high: V3[] = Array.from({ length: 60 }, (_, i) => unit([Math.cos(i) * (i / 60) * 0.5, 1, Math.sin(i) * (i / 60) * 0.5])), look = (): Float32Array => ask(high.length, [Float32Array.from(high.flatMap((d) => [...d, 0]))], (d) => vec4(sky.air(d.xyz), 1));
    sky.spare.fill(0); sky.table.needsUpdate = true; const empty = [...look()]; sky.spare.fill(THREE.DataUtils.toHalfFloat(4000)); sky.table.needsUpdate = true; expect([...look()]).toEqual(empty);
    expect(TILE).toBe(SPARE_ROWS); expect(sky.spare.length).toBe(SPARE_ROWS * 64 * 4);
  });
});

describe("what metal mirrors", () => {
  it("is even where the world is even, however dull the metal: nothing is added and nothing lost", () => {
    const a = settle(new Around(skyAt(NOON), EVEN, false, false), view(chamber().get), 30);
    for (const rough of [0, 0.3, 0.42, 0.6, 0.7, 1]) for (const r of ratios(a, sphere(200), rough)) for (const v of r) expect(v, `${rough}`).toBeCloseTo(1, 2);
  });
  it("is brown lava on the side where lava lies, sharper in smooth metal than in dull", () => {
    const rock = chamber().fill([5, 60, -1], [5, 62, 1], "lava"), a = settle(new Around(skyAt(NOON), colours(), false, false), view(rock.get));
    for (const rough of GRADES) { const [east, west, up, aside] = mirrored(a, [EAST, WEST, UP, [0.2, 0, 1]], rough).map((c) => luma(c)); expect(east, `${rough}`).toBeGreaterThan(8 * Math.max(west, up)); expect(east, `${rough}`).toBeGreaterThan(3 * aside); }
    const [keen, dull] = [GRADES[0], GRADES[2]].map((rough) => mirrored(a, [EAST], rough)[0]); expect(luma(keen)).toBeGreaterThan(1.3 * luma(dull)); expect(keen[0]).toBeGreaterThan(4 * keen[1]);
    // It is no brighter in the metal than it is.
    expect(keen[0]).toBeLessThan(4.06 * 1.05);
  });
  it("is the sky above and the land below, and a line between them that dull metal loses", () => {
    const a = settle(new Around(skyAt(NOON), colours(), false, false), plain, 240, OPEN), [up, down] = mirrored(a, [UP, DOWN], 0.35);
    // Sunlit grass is about as bright as a blue sky. It is the colour that tells them apart.
    expect(up[2] / up[1]).toBeGreaterThan(1.5 * (down[2] / down[1])); expect(luma(down)).toBeGreaterThan(0.2 * luma(up)); expect(luma(up)).toBeGreaterThan(0.2 * luma(down));
    const step = (rough: number): number => { const [over, under] = mirrored(a, [[0.6, 0.2, 0.75], [0.6, -0.2, 0.75]], rough); return Math.abs(Math.log((over[2] / over[1]) / (under[2] / under[1]))); }; expect(step(0.3)).toBeGreaterThan(1.2 * step(0.7));
  });
  it("is as dark as the land at midnight, and never black", () => {
    const [night, day] = [MIDNIGHT, NOON].map((phase) => mirrored(settle(new Around(skyAt(phase), colours(), false, false), plain, 240, OPEN), sphere(60), 0.4).map((c) => luma(c)));
    night.forEach((v, i) => { expect(v, `${i}`).toBeGreaterThan(0.0005); expect(v, `${i}`).toBeLessThan(0.1 * day[i]); });
  });
  it("knows no day inside of a mountain, not even at the end of a long gallery, and shows the mouth of a cave from within", () => {
    const sealed = settle(new Around(skyAt(NOON), colours(), false, false), view(new Boxes().fill([-60, 56, -5], [60, 66, 5], "stone").fill([-60, 57, -4], [60, 65, 4], 0).get)); expect(Math.max(...((sealed as any).calm as Float32Array))).toBeLessThan(0.001);
    const mouth = chamber().fill([5, 60, -1], [5, 63, 1], 0), out = (x: number): boolean => x > 4, a = settle(new Around(skyAt(NOON), colours(), false, false), view(mouth.get, (x) => (out(x) ? 0xf000 : 0), (x) => (out(x) ? 40 : 127)));
    const [east, west] = mirrored(a, [EAST, WEST], 0.4).map((c) => luma(c)); expect(east).toBeGreaterThan(20 * west); expect(east).toBeGreaterThan(0.5);
  });
  it("has no hard step anywhere, also where the square of directions is folded", () => {
    const rock = chamber().fill([5, 57, -1], [5, 60, 1], "lava").fill([-1, 56, 2], [1, 56, 4], "lava"), a = settle(new Around(skyAt(NOON), colours(), false, false), view(rock.get));
    for (const tilt of [0, 0.4, 0.9, 1.57]) { const turn = Array.from({ length: 720 }, (_, i): V3 => { const t = (i * Math.PI) / 360; return [Math.cos(t), Math.sin(t) * Math.sin(tilt), Math.sin(t) * Math.cos(tilt)]; }), l = mirrored(a, turn, 0.3).map((c) => luma(c)), most = Math.max(...l); l.forEach((v, i) => expect(Math.abs(v - l[(i + 1) % l.length]), `${tilt} ${i}`).toBeLessThan(0.09 * most)); }
    // The rim of the square: everything below the horizon that lies straight along an axis.
    for (const t of [0.05, 0.3, 0.7, 1, 1.3, 1.55]) for (const side of [1, -1]) for (const along of [true, false]) { const at = (off: number): V3 => (along ? [Math.cos(t) * side, -Math.sin(t), off] : [off, -Math.sin(t), Math.cos(t) * side]), [p, q] = ratios(a, [at(1e-4), at(-1e-4)], 0.35); for (let c = 0; c < 3; c++) expect(Math.abs(p[c] - q[c]), `${t} ${side}`).toBeLessThan(0.01 * p[c] + 0.002); }
  });
});

describe("the picture of the surroundings", () => {
  const rock = view(chamber().fill([5, 60, -1], [5, 62, 1], "lava").get);
  it("stands still where nothing changes, so nothing flickers", () => { const sky = skyAt(NOON), a = settle(new Around(sky, colours(), false, false), plain, 400, OPEN), was = [...sky.spare]; for (let i = 0; i < 3 * (WAYS / BUDGET.full.rays); i++) { a.update(plain, EYE, OPEN, 1 / 60, false); expect([...sky.spare]).toEqual(was); } });
  it("is that of the new world in the first frame there, with nothing left of the old one, and after a leap in the same world as well", () => {
    const [sky, other] = [skyAt(NOON), skyAt(NOON)], a = settle(new Around(sky, colours(), false, false), plain, 60, OPEN), old = [...sky.spare]; a.update(rock, EYE, DARK, 1 / 60, false); new Around(other, colours(), false, false).update(rock, EYE, DARK, 1 / 60, false);
    expect(a.share.value).toBe(1); expect([...sky.spare]).toEqual([...other.spare]); expect([...sky.spare]).not.toEqual(old);
    // The same world, but another place in it: here the rock has turned to lava on one side in between.
    const b = chamber(), w = view(b.get); settle(a, w, 60); b.fill([5, 60, -1], [5, 62, 1], "lava"); a.update(w, EYE, DARK, 1 / 60, true); expect([...sky.spare]).toEqual([...other.spare]);
  });
  it("is let go where there is no world, or none of it has come yet", () => {
    const a = settle(new Around(skyAt(NOON), colours(), false, false), plain, 5, OPEN); expect(a.share.value).toBe(1); a.update(null, EYE, OPEN, 1 / 60, false); expect(a.share.value).toBe(0);
    a.update(plain, EYE, OPEN, 1 / 60, false); expect(a.share.value).toBe(1); a.update({ ...plain, isLoaded: () => false }, EYE, OPEN, 1 / 60, false); expect(a.share.value).toBe(0); expect(a.rays).toBe(0);
    a.update(plain, { x: NaN, y: 61, z: 0 }, OPEN, 1 / 60, false); expect(a.share.value).toBe(0); expect(a.rays).toBe(0);
  });
  it("hears of a block that was set or taken within a second", () => {
    const b = chamber(), w = view(b.get), a = settle(new Around(skyAt(NOON), colours(), false, false), w, 60); expect(luma(mirrored(a, [EAST], 0.4)[0])).toBeLessThan(0.01);
    b.fill([5, 60, -1], [5, 62, 1], "lava"); settle(a, w, 60); const lit = luma(mirrored(a, [EAST], 0.4)[0]); expect(lit).toBeGreaterThan(0.3); b.fill([5, 60, -1], [5, 62, 1], "stone"); settle(a, w, 90); expect(luma(mirrored(a, [EAST], 0.4)[0])).toBeLessThan(0.02 * lit);
  });
  it("costs so many rays and cells a frame and no more, twice that for the sun, and a whole round only where the eye has leapt", () => {
    for (const [few, budget] of [[false, BUDGET.full], [true, BUDGET.few]] as const) {
      const flames = Array.from({ length: 40 }, (_, i): Flame => ({ x: EYE.x + Math.cos(i) * 6, y: 62, z: EYE.z + Math.sin(i) * 6, r: 1, g: 0.8, b: 0.5 })), a = new Around(skyAt(0.1), colours(), true, few); a.update(plain, EYE, OPEN, 1 / 60, true, flames); expect(a.rays).toBeLessThanOrEqual(2 * (WAYS / 4) + 8);
      let rays = 0, steps = 0; for (let i = 0; i < 90; i++) { a.update(plain, EYE, OPEN, 1 / 60, false, flames); rays = Math.max(rays, a.rays); steps = Math.max(steps, a.steps); }
      expect(rays).toBeGreaterThanOrEqual(budget.rays); expect(rays).toBeLessThanOrEqual(2 * budget.rays + 8); expect(steps).toBeLessThan(budget.rays * 100 + 8 * 40);
    }
  });
});

describe("without light that is followed (phones, WebGL 2)", () => {
  /** What a pixel at the eye makes of it: the flood fill there, and what is laid under it. */
  const whole = (a: Around, sky: Sky, dirs: readonly V3[], rough: number, level: number): number[][] => { const r = ask(dirs.length, [Float32Array.from(dirs.flatMap((d) => [...unit(d), rough]))], (d) => vec4(openSky(sky, d.xyz).mul(skyShare(float(level))).div(Math.PI).add(a.fill).mul(a.ratio(d.xyz, d.w)), 1)); return dirs.map((_, i) => [...r.subarray(i * 4, i * 4 + 3)]); };
  it("metal at the eye mirrors the light that is there, whatever the flood fill takes it for", () => {
    for (const [level, share] of [[DARK, 0], [OPEN, 1]] as const) { const sky = skyAt(NOON), a = settle(new Around(sky, EVEN, true, true), view(chamber().get), 300, level); for (const c of whole(a, sky, sphere(120), 0.45, share)) expect(Math.abs(luma(c) / 4.6 - 1), `${share}`).toBeLessThan(0.15); }
  });
  it("a torch shines in the metal from where it stands, and not through a wall", () => {
    const flame: Flame = { x: 4.2, y: 61.5, z: 0.5, r: 14 / 15, g: 11 / 15, b: 7 / 15 }, sky = skyAt(NOON), open = settle(new Around(sky, colours(), true, false), view(chamber().get), 240, DARK, [flame]), [east, west] = whole(open, sky, [EAST, WEST], 0.4, 0).map((c) => luma(c));
    expect(east).toBeGreaterThan(8 * west); expect(east).toBeGreaterThan(0.2);
    const { full, calm } = open as any as Record<string, Float32Array>, wide = (open as any).plan.wide as Float32Array; let sum = 0; wide.forEach((w, c) => { sum += (full[c * 3] - calm[c * 3]) * w; }); const d2 = 3.7 ** 2; expect(sum).toBeCloseTo(((72 * (14 / 15) ** 2.2) / (d2 + 1)) * (1 - d2 / 400), 2);
    const shut = settle(new Around(skyAt(NOON), colours(), true, false), view(chamber().fill([2, 57, -4], [2, 65, 4], "stone").get), 240, DARK, [flame]); expect(luma((shut.fill.value as THREE.Vector3).toArray())).toBeLessThan(0.001);
  });
});

/** The light of the style on a level plate two metres before the eye. It mirrors what lies ahead and above: (0.08, 0.62, -0.78). */
class Plate {
  private readonly matter = { color: uniform(new THREE.Vector3()), metal: uniform(0), rough: uniform(0) } as Record<string, any>; private readonly stages: Stages;
  readonly material = new THREE.MeshStandardNodeMaterial();
  constructor(sky: Sky, around: Around | undefined, followed: boolean) {
    const { matter, material: m } = this, nodes = new FrameUniforms().nodes, told = property("vec4", "toldOut"); Object.assign(sky, { cloudShade: () => float(1) });
    const bounce = followed ? { lampsApart: false, share: float(1), rooted: () => float(1), shore: () => float(0), amid: (w: unknown) => w, gather: () => vec4(12, 13, 15, 1), shine: () => vec4(4, 4.3, 5, 1), unlit: () => float(0) } : null;
    const light = new RealLight({ sky, around, handLight: followed ? undefined : new HandLight(), openness: float(1), shadows: { visible: () => float(0) } as never, bounce: bounce as never, frame: float(1), pulse: nodes.pulse, hush: nodes.hush, time: nodes.time });
    let node!: new (light: THREE.Light) => unknown; registerLight({ library: { getLightNodeClass: () => null, addLight: (n: typeof node) => { node = n; } } } as never); (m as any).lightsNode = lights([new node(light)] as never);
    m.colorNode = Fn(() => {
      for (const c of ["corner", "stopped", "body", "sunk", "spark", "thin"] as const) cell[c].assign(0); for (const c of ["sky", "open", "relief"] as const) cell[c].assign(1); for (const c of ["lamp", "toGrid", "glow"] as const) cell[c].assign(vec3(0));
      cell.metal.assign(matter.metal); cell.rough.assign(matter.rough); cell.normal.assign(vec3(0, 1, 0)); cell.face.assign(vec3(0, 1, 0)); return vec4(matter.color, 1);
    })() as never;
    m.fog = false; m.userData = { loose: true }; useCell(m, nodes, false); m.outputNode = Fn(() => { told.assign(output); return output; })() as never;
    this.stages = new Stages(m, new THREE.PlaneGeometry(), cameraFor({ eye: [0, 1.6, 0], at: [0.2, 0, -2] }), ["toldOut"]);
  }
  see(color: V3, metal: number, rough: number): number[] {
    this.matter.color.value.set(...color); this.matter.metal.value = metal; this.matter.rough.value = rough; const { pixel, camera } = this.stages, toEye = new THREE.Vector3(-0.2, 1.6, 2).applyQuaternion(camera.quaternion.clone().invert()).toArray();
    const given: Record<string, readonly number[]> = { v_positionWorld: [0.2, 0, -2], v_positionViewDirection: toEye, v_positionView: toEye.map((v) => -v), v_normalViewGeometry: [0, 0, 1], lod: [0], fragCoord: [80.5, 45.5, 0.5, 1] };
    return [...pixel.run(Object.fromEntries(pixel.inputs.map((s) => [s.name, Float32Array.from(given[s.name])])), 1).toldOut.subarray(0, 3)];
  }
}

describe("the light of the style on metal", () => {
  const WHITE: V3 = [1, 1, 1], STONE: V3 = [0.3, 0.28, 0.25], even = settle(new Around(skyAt(NOON), EVEN, false, false), view(chamber().get), 20);
  it("gives back all the light of an even room, dull or clear: none is lost between the scratches and none is made", () => {
    const plate = new Plate((even as any).sky, even, true); for (const rough of [0.3, 0.45, 0.6, 0.8, 1]) plate.see(WHITE, 1, rough).forEach((v, c) => expect(v / [4, 4.3, 5][c], `${rough}`).toBeCloseTo(1, 1));
  }, 60000);
  it("shows the lava that lies in the way of the mirrored ray, and leaves stone as it was", () => {
    const lava = settle(new Around(skyAt(NOON), colours(), false, false), view(chamber().fill([-1, 63, -5], [2, 65, -5], "lava").get)), [hot, calm, bare] = [new Plate((lava as any).sky, lava, true), new Plate((even as any).sky, even, true), new Plate(skyAt(NOON), undefined, true)];
    for (const rough of [0.4, 0.6]) expect(luma(hot.see(WHITE, 1, rough)), `${rough}`).toBeGreaterThan(2 * luma(calm.see(WHITE, 1, rough)));
    for (const rough of [0.4, 0.8]) { const [a, b, c] = [hot, calm, bare].map((p) => p.see(STONE, 0, rough)); for (let k = 0; k < 3; k++) { expect(a[k]).toBeCloseTo(c[k], 5); expect(b[k]).toBeCloseTo(c[k], 5); } }
  }, 60000);
  it("asks for no picture more than before and leaves nothing unset, in WebGPU and in WebGL 2", () => {
    for (const webgl of [false, true]) {
      const sky = skyAt(NOON), bare = shaderText(new Plate(sky, undefined, !webgl).material, webgl, false).fragment, full = shaderText(new Plate(sky, new Around(sky, colours(), webgl, webgl), !webgl).material, webgl, false).fragment;
      const pictures = (t: string): number => [...t.matchAll(webgl ? /uniform[^;]*sampler\w+\s/g : /:\s*texture_/g)].length, reads = (t: string): number => [...t.matchAll(webgl ? /texture(?:Lod)?\s*\(/g : /textureSampleLevel\s*\(/g)].length;
      const renderer = webgl ? "WebGL2" : "WebGPU";
      expect(full).not.toBe(bare);
      expect(pictures(full), renderer).toBe(pictures(bare));
      expect(reads(full) - reads(bare), renderer).toBe(2);
      expect(readUnset(full), renderer).toEqual(readUnset(bare));
    }
  }, 60000);
});
