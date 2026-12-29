/**
 * The land of Real beyond its blocks: it has the colours of the photos on them, goes on in their steps, and changes over to the ridges behind it once and
 * not twice. The shaders are those of the game, run on the processor. No other look may notice any of it.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { linearOf } from "../../src/art/bible";
import { BLOCK } from "../../src/content/blocks";
import type { FrameView } from "../../src/contract";
import { roundTile } from "../../src/render/core/far-round";
import { DRAWN, KIND, farTile, type FarTile } from "../../src/render/core/far-tile";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { landEnd } from "../../src/render/core/hush";
import { landReach } from "../../src/render/core/surroundings";
import { Air } from "../../src/render/styles/real/air";
import { farMaterial } from "../../src/render/styles/real/far";
import { COLUMNS, steps } from "../../src/render/styles/real/far-steps";
import { farPalette, farTones, shownColour } from "../../src/render/styles/real/far-tones";
import { meanOf } from "../../src/render/styles/real/ground/maps";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { Fn, attribute, float, length, uniform, varying, vec2, vec3, vec4, type N } from "../../src/render/styles/real/tsl";
import { sunDirection } from "../../src/sim/clock";
import { World } from "../../src/world";
import { ask } from "./fire-rig";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { Stages, type Numbers } from "./stage-run";

const layout = new World(7).generator.layout, noise = buildNoiseTexture(), nodes = new FrameUniforms().nodes;
/** Even numbers from 0 to 1 that are the same in every run. */
const even = (i: number, k: number): number => { const x = (i + 1) * [0.7548776662466927, 0.5698402909980532][k]; return x - Math.floor(x); };
const MATTERS = [["grass_block", "grass"], ["red_sand", "red_sand"], ["sand", "sand"], ["stone", "stone"], ["snow_block", "snow"], ["snowy_grass", "snowy_grass"]] as const;

describe("the colours of the far land", () => {
  it("are those of the photos on the blocks, for the net and for the ridges behind it", () => {
    for (const [key, matter] of MATTERS) farTones.ground(BLOCK[key])[0].forEach((v, c) => { expect((v / 255) ** 2 / meanOf(matter)[c], `${key}, ${c}`).toBeGreaterThan(0.95); expect((v / 255) ** 2 / meanOf(matter)[c], `${key}, ${c}`).toBeLessThan(1.05); });
    const p = farPalette(); for (const [name, matter] of [["grass", "grass"], ["red", "red_sand"], ["sand", "sand"], ["stone", "stone"], ["snow", "snow"]] as const) expect(p[name]).toEqual(meanOf(matter));
    for (const key of ["oak_leaves", "stone_bricks", "cobblestone", "thatch", "oak_log", "water"]) for (const v of shownColour(key, "side")) { expect(v, key).toBeGreaterThan(0); expect(v, key).toBeLessThan(0.7); }
  });
  it("leave the tiles of every other look as they are", () => {
    const before = farTile(layout, -2, 1), own = roundTile(layout, -2, 1, farTones), after = farTile(layout, -2, 1);
    expect(after).toEqual(before); expect(own.shades).not.toEqual(roundTile(layout, -2, 1).shades); expect(own.corners).toEqual(roundTile(layout, -2, 1).corners);
    for (const [key] of MATTERS) expect(DRAWN.tone(key, "top")).toEqual(linearOf(key, "top").map((v) => Math.round(Math.sqrt(v) * 255)));
  });
  it("go down the hem of a tile unchanged, and say that it is one", () => {
    let hems = 0;
    for (const [rx, rz] of [[-2, 1], [0, 0], [3, -2]]) {
      const t: FarTile = roundTile(layout, rx, rz, farTones);
      for (let q = 0; q < t.count; q++) {
        if (t.kinds![q * 4] !== KIND.hem) continue;
        hems++; const tone = (v: number): number[] => [...t.shades!.subarray((q * 4 + v) * 3, (q * 4 + v) * 3 + 3)];
        expect(tone(0)).toEqual(tone(3)); expect(tone(1)).toEqual(tone(2));
      }
    }
    expect(hems).toBeGreaterThan(30);
  });
});

describe("the steps of the far land", () => {
  /** What `COUNT` places of one slope show to an eye far away in one direction. */
  const COUNT = 6000, look = (grade: readonly [number, number], to: readonly [number, number, number], columns: number, high = 50.5): number[][] => {
    const l = Math.hypot(...to), at = new Float32Array(COUNT * 4); for (let i = 0; i < COUNT; i++) { const x = even(i, 0) * 96 - 40, z = even(i, 1) * 96 - 52; at.set([x, high + grade[0] * x + grade[1] * z, z, 0], i * 4); }
    const got = ask(COUNT, [at], (p) => steps(p.xyz, vec3(...to).div(l), vec2(...grade), float(5), columns)); return Array.from({ length: COUNT }, (_, i) => [...got.subarray(i * 4, i * 4 + 4)]);
  };
  it("show one face of one block at every place, and only faces that look to the eye", () => {
    for (const [grade, to] of [[[-1, 0.25], [0.8, 0.5, -0.1]], [[0.75, 0.5], [-0.6, 0.4, -0.7]]] as const) for (const [x, y, z, side] of look(grade, to, COLUMNS)) {
      expect(Math.abs(x) + y + Math.abs(z)).toBeCloseTo(1, 4); expect(Math.max(Math.abs(x), y, Math.abs(z))).toBeCloseTo(1, 4); expect(side).toBeCloseTo(1 - y, 4);
      expect(x * to[0]).toBeGreaterThanOrEqual(0); expect(z * to[2]).toBeGreaterThanOrEqual(0);
    }
  });
  it("come to the same mean that stands for them where they are too small to be seen", () => {
    for (const [grade, to] of [[[-1, 0.25], [0.8, 0.5, -0.1]], [[0.75, 0.5], [-0.6, 0.4, -0.7]]] as const) {
      const all = look(grade, to, COLUMNS), [mean] = look(grade, to, 0);
      for (let c = 0; c < 4; c++) expect(Math.abs(all.reduce((sum, v) => sum + v[c], 0) / COUNT - mean[c]), `${grade}, ${c}`).toBeLessThan(0.035);
    }
  });
  it("leave level ground level, however flat one looks over it", () => {
    for (const to of [[0.8, 0.5, -0.1], [1, 0.02, 0.3], [0.1, 1, 0]] as const) for (const [x, y, z, side] of look([0, 0], to, COLUMNS, 61)) { expect(y).toBeCloseTo(1, 4); expect(Math.abs(x) + Math.abs(z) + side).toBeLessThan(1e-4); }
  });
});

describe("the material of the far land", () => {
  const make = (columns: number): THREE.Material => farMaterial(varying(attribute("tone", "vec4")), vec4(1, 0, 0, 0), noise, nodes, columns);
  /** Level ground of one tone, 150 to 200 metres from the eye. */
  const field = (tone: readonly number[], kind: number, count = 256): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry(), put = (name: string, size: number, of: (i: number) => readonly number[]): void => { const data = new Float32Array(count * size); for (let i = 0; i < count; i++) data.set(of(i), i * size); g.setAttribute(name, new THREE.BufferAttribute(data, size)); };
    put("position", 3, (i) => [150 + even(i, 0) * 50, 60, even(i, 1) * 80 - 40]); put("normal", 3, () => [0, 1, 0]); put("tone", 4, () => [...tone.map((v) => v / 255), kind / 255]); return g;
  };
  it("shows a tone in its own hue: red stays red and green stays green", () => {
    const camera = new THREE.PerspectiveCamera(); camera.position.set(0, 90, 0); camera.updateMatrixWorld(true);
    for (const [key, matter] of MATTERS.slice(0, 4)) {
      const g = field(farTones.ground(BLOCK[key])[0], KIND.land), count = g.getAttribute("position").count, { vertex, pixel } = new Stages(make(COLUMNS), g, camera), out = vertex.geometry(g, 1), given: Record<string, Numbers> = {};
      for (const s of pixel.inputs) given[s.name] = out[s.name]?.slice(0, count * s.size) ?? (s.whole ? new Uint32Array(count * s.size).fill(1) : new Float32Array(count * s.size));
      const { color } = pixel.run(given, count), sum = [0, 0, 0]; for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) sum[c] += color[i * 4 + c] / count;
      const [r, green, b] = meanOf(matter); expect(sum[0] / sum[1] / (r / green), `${key}, red`).toBeCloseTo(1, 1); expect(sum[2] / sum[1] / (b / green), `${key}, blue`).toBeCloseTo(1, 1);
      expect(sum[1] / green, `${key}, light`).toBeGreaterThan(0.8); expect(sum[1] / green, `${key}, light`).toBeLessThan(1.25);
    }
  }, 60000);
  it("is written for WebGPU and WebGL 2 with nothing left unset, and walks over columns only where it is told to", () => {
    for (const [webgl, columns] of [[false, COLUMNS], [false, 0], [true, 0], [true, COLUMNS]] as const) {
      const { fragment } = shaderText(make(columns), webgl, field([90, 90, 90], KIND.land, 3)), told = `${webgl ? "WebGL 2" : "WebGPU"}, ${columns}`;
      expect(readUnset(fragment), told).toEqual([]); expect(fragment, told).not.toMatch(/NaN|undefined/); expect(/\bfor\s*\(/.test(fragment), told).toBe(columns > 0);
    }
  });
});

describe("the end of the far land before the ridges", () => {
  it("is one change from land to mountain, with no bare haze between, and as it was where no mountain stands", () => {
    const sky = Object.assign(skyOn(noise), { cloudShade: (): N => float(1), clouds: (): N => vec4(0), cloudsPlain: (): N => vec4(0) }), air = new Air(sky, nodes), eye = uniform(new THREE.Vector3(0, 90, 0));
    sky.update({ time: 3, dt: 1, dayPhase: 0.25, sunDir: sunDirection(0.25), hush: 0, camera: { x: 0, y: 90, z: 0 } } as unknown as FrameView);
    // Places on the last stretch of the net, and how much of what lies behind them the mountains cover.
    const HID = [0, 0.4, 1], AWAY = [0.82, 0.86, 0.89, 0.93], reach = Math.max(nodes.viewDistance.value as number, landReach.value as number), given = new Float32Array(HID.length * AWAY.length * 4); AWAY.forEach((k, i) => HID.forEach((h, j) => given.set([reach * k, 70, 0, h], (i * HID.length + j) * 4)));
    // Air includes a per-pixel haze term. Run it in a fragment stage so it
    // has a real screen coordinate, matched across all ridge strengths.
    const material = new THREE.MeshBasicNodeMaterial(), count = given.length / 4;
    material.transparent = true; // Keep the ridge coverage in alpha for inspection.
    const p = varying(attribute("sampleLand", "vec4"), "vLand");
    material.colorNode = Fn(() => {
      const world = p.xyz, range = length(world.sub(eye));
      const see = (c: number): N => air.see(vec3(c), world, eye, range, float(0), true, p.w).toVar();
      const dark = see(0), light = see(1);
      return vec4(light.y.sub(dark.y), dark.y, landEnd(nodes, length(world.xz.sub(eye.xz))), p.w);
    })() as never;
    const geometry = new THREE.PlaneGeometry();
    geometry.setAttribute("sampleLand", new THREE.BufferAttribute(given, 4));
    const { pixel } = new Stages(material, geometry), inputs: Record<string, Numbers> = {};
    for (const s of pixel.inputs) inputs[s.name] = s.name === "vLand" ? given : new Float32Array(count * s.size).fill(0.5);
    const got = pixel.run(inputs, count).color;
    AWAY.forEach((k, i) => {
      const row = HID.map((_, j) => [...got.subarray((i * HID.length + j) * 4, (i * HID.length + j) * 4 + 4)]), [plain] = row, end = plain[2]; expect(end, `${k}`).toBeGreaterThan(0.01); expect(end, `${k}`).toBeLessThan(0.99);
      // The mountains take `end * hid` of the finished picture. What is left of the land after that is the same share as before a bare sky.
      row.forEach(([land, , , hid], j) => {
        expect(hid).toBeCloseTo(HID[j], 5);
        expect(land * (1 - end * hid), `${k}, ${hid}`).toBeCloseTo(plain[0], 4);
      });
      expect(row[2][1] * (1 - end), `${k}, haze before a mountain`).toBeLessThan(plain[1]);
    });
  });
});
