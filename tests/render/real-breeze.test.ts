/**
 * What moves on the water of Real, asked of the shaders themselves (`fire-rig.ts` runs them on the processor): waves that do not repeat, a wind that leaves still lanes and walks over the lake as it
 * walks over the grass, banks that keep it off, rings that lean the water, a sun that glitters without giving more light, and the soft rim of the window over a diver.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import type { FrameView } from "../../src/contract";
import { Marks } from "../../src/render/moments/marks";
import { RINGS, RINGS_FAR, ringCount, ringFront, ringRows } from "../../src/render/moments/rings";
import { breeze } from "../../src/render/styles/real/breeze";
import { Fluids } from "../../src/render/styles/real/fluids";
import { BLOW, windAt } from "../../src/render/styles/real/ground/foliage";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { glitter, mirrorsFromBelow, mirrorsFromBelowRough } from "../../src/render/styles/real/optics";
import { ripples } from "../../src/render/styles/real/ripples";
import { roomAt } from "../../src/render/styles/real/submerged";
import { float, vec2, vec4, type N } from "../../src/render/styles/real/tsl";
import { PARTNERS, SECOND, TRAINS, WRAP, waves } from "../../src/render/styles/real/waves";
import { ask, type V3 } from "./fire-rig";
import { Boxes, Rig } from "./light-rig";

/** Even numbers from 0 to 1 that are the same in every run. */
const even = (i: number, k: number): number => { const x = (i + 1) * [0.7548776662466927, 0.5698402909980532, 0.6180339887498949, 0.8191725133961645][k]; return x - Math.floor(x); };
const list = (count: number, of: (i: number) => readonly number[]): Float32Array => { const out = new Float32Array(count * 4); for (let i = 0; i < count; i++) out.set(of(i), i * 4); return out; };
const column = (from: Float32Array, k: number): number[] => Array.from({ length: from.length / 4 }, (_, i) => from[i * 4 + k]);
const mean = (of: readonly number[]): number => of.reduce((s, x) => s + x, 0) / of.length;

describe("the trains of waves", () => {
  const COUNT = 3000, all = TRAINS.reduce((sum, [, , s]) => sum + s / 1000, 0);
  const sea = (where: Float32Array, pairs: boolean): Float32Array => ask(where.length / 4, [where], (p) => { const { lean, lost } = waves(p.xy, p.z, vec2(1e-3, 0), vec2(0, 1e-3), { long: float(1), short: float(1), bend: float(0.4), bendShort: float(0.7) }, pairs); return vec4(lean, lost, 0); });
  const apart = (metres: number, pairs: boolean): number => { const at = list(COUNT, (i) => [even(i, 0) * 300, even(i, 1) * 300, 5, 0]), a = sea(at, pairs), b = sea(at.map((x, i) => (i % 4 < 2 ? x + metres : x)), pairs); return mean(Array.from({ length: COUNT }, (_, i) => (a[i * 4] - b[i * 4]) ** 2 + (a[i * 4 + 1] - b[i * 4 + 1]) ** 2)) / all; };
  it("have a partner each that does not come round when they do, so nothing repeats within sight", () => {
    expect(PARTNERS.length).toBe(TRAINS.length); expect(apart(WRAP, false)).toBeLessThan(0.01);
    expect(apart(WRAP, true)).toBeGreaterThan(0.5); expect(apart(SECOND, true)).toBeGreaterThan(0.5); expect(apart(320, true)).toBeLessThan(0.01);
  });
  it("are as steep in pairs as alone, and have no seam where the second field meets itself", () => {
    const at = list(COUNT, (i) => [even(i, 0) * 320, even(i, 1) * 320, even(i, 2) * 900, 0]), steep = (pairs: boolean): number => { const s = sea(at, pairs); return mean(column(s, 0).map((x, i) => x * x + s[i * 4 + 1] ** 2)); };
    expect(steep(true) / steep(false)).toBeGreaterThan(0.9); expect(steep(true) / steep(false)).toBeLessThan(1.1);
    const seam = sea(list(200, (i) => [i % 2 ? SECOND + 1e-3 : SECOND - 1e-3, Math.floor(i / 2) * 0.61, 5, 0]), true);
    for (let i = 0; i < 200; i += 2) expect(Math.hypot(seam[i * 4] - seam[i * 4 + 4], seam[i * 4 + 1] - seam[i * 4 + 5])).toBeLessThan(0.05);
  });
});

describe("the wind on open water", () => {
  const noise = buildNoiseTexture(), COUNT = 4000, places = (time: number, by = 0): Float32Array => list(COUNT, (i) => [even(i, 0) * 900 - 450 + BLOW[0] * by, even(i, 1) * 900 - 450 + BLOW[1] * by, time, 0]);
  /** Ruffle, lanes, and the wind that the grass has. */
  const blow = (at: Float32Array, foot = 0.05): Float32Array => ask(COUNT, [at], (p) => { const { ruffle, lanes } = breeze(noise, p.xy, p.z, float(foot)); return vec4(ruffle, lanes, windAt(noise, p.xy, p.z).x, 0); });
  /** The front alone, wherever a lane is not still. */
  const front = (b: Float32Array, i: number): number => (b[i * 4] / b[i * 4 + 1] - 0.45) / 0.85;
  it("leaves a good part of a lake still and ruffles another, also where a pixel holds metres of it", () => {
    for (const foot of [0.05, 4]) {
      const lanes = column(blow(places(40), foot), 1), still = lanes.filter((x) => x < 0.15).length / COUNT, ruffled = lanes.filter((x) => x > 0.85).length / COUNT;
      expect(still, `still, ${foot} m`).toBeGreaterThan(0.08); expect(still, `still, ${foot} m`).toBeLessThan(0.55); expect(ruffled, `ruffled, ${foot} m`).toBeGreaterThan(0.12); expect(ruffled, `ruffled, ${foot} m`).toBeLessThan(0.75);
    }
  });
  it("is the wind that bows the grass on the bank, at the same place and moment", () => {
    for (const time of [3, 71, 900]) { const b = blow(places(time)); let asked = 0; for (let i = 0; i < COUNT; i++) if (b[i * 4 + 1] > 0.3) { asked++; expect(Math.abs(front(b, i) - (b[i * 4 + 2] - 0.08) / 0.9)).toBeLessThan(5e-3); } expect(asked).toBeGreaterThan(COUNT / 5); }
  });
  it("walks downwind, and nothing jumps from one picture to the next", () => {
    const now = blow(places(40)), next = blow(places(40 + 1 / 60)), down = blow(places(41, 4.6)), up = blow(places(41, -4.6)), off = (b: Float32Array): number => mean(Array.from({ length: COUNT }, (_, i) => i).filter((i) => now[i * 4 + 1] > 0.3 && b[i * 4 + 1] > 0.3).map((i) => (front(b, i) - front(now, i)) ** 2));
    expect(off(down)).toBeLessThan(off(up) * 0.7);
    for (let i = 0; i < COUNT; i++) { expect(Math.abs(next[i * 4] - now[i * 4])).toBeLessThan(0.15); expect(Math.abs(next[i * 4 + 1] - now[i * 4 + 1])).toBeLessThan(0.04); }
  });
});

describe("water behind a bank", () => {
  // A lake of fifty metres and a pond of seven. The wind comes from the side of small x and z.
  const world = new Boxes(60).fill([-40, 60, -30], [10, 60, 30], "water").fill([20, 60, -3], [26, 60, 3], "water"), rig = new Rig(world, [0, 63, 0]).run(16);
  // The blocks are known by now. That the light of the place is still coming in has no part in this.
  rig.volume.share.value = 1;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const room = rig.ask((p, n) => vec4((Fluids.prototype as any).fetch.call({ d: { bounce: rig.volume } }, p.xyz, n.x, p.w))), at = (x: number, z: number, dist = 10, uneven = 0.5): number => room({ p: [x, 60.875, z], n: [dist, 0, 0], w: uneven })[0][0];
  it("keeps still in a pond and in the lee, and is roused where the wind has run over it", () => {
    for (const uneven of [0, 0.5, 1]) { expect(at(5.5, 20.5, 10, uneven), "the far side of the lake").toBeGreaterThan(0.95); expect(at(-39.4, 0.5, 10, uneven), "under the bank").toBeLessThan(0.2); expect(at(23.5, 0.5, 10, uneven), "the pond").toBeLessThan(0.7); }
    // Too far off to know the blocks all water is open.
    expect(at(23.5, 0.5, 40)).toBe(1);
  });
  it("is as still for a diver under it, whose nets of light go by the same waves", () => {
    for (const [x, z] of [[5.5, 20.5], [-39.4, 0.5], [-33.2, 4.7], [-24.6, -11.3], [23.5, 0.5], [25.1, 1.9]]) expect(roomAt(world, x, 60, z), `${x}, ${z}`).toBeCloseTo(at(x, z), 3);
  });
  it("shows no edge of a block", () => {
    const line = room(...Array.from({ length: 900 }, (_, i) => ({ p: [-39.9 + i * 0.05, 60.875, 0.3 + i * 0.013] as V3, n: [10, 0, 0] as V3, w: 0.5 }))).map((r) => r[0]);
    for (let i = 1; i < line.length; i++) expect(Math.abs(line[i] - line[i - 1])).toBeLessThan(0.2); expect(line[0]).toBeLessThan(0.2); expect(line[line.length - 1]).toBeGreaterThan(0.95);
  });
});

describe("rings", () => {
  const light = new THREE.Vector4(), camera = (x = 0): FrameView => ({ camera: { x, y: 1.6, z: 0 } }) as unknown as FrameView, ring = (m: Marks, x: number, size = 1.5): void => { m.add("ring", x, 0.012, 0, size, 0, [1, 1, 1], 1, light); };
  /** The lean of the water and what is lost of it, along a line from the middle of a ring. */
  const slopes = (y: number, pixel: number): Float32Array => ask(300, [list(300, (i) => [i * 0.01, y, 0, pixel])], (p: N) => { const lean = vec2(0).toVar(), lost = float(0).toVar(); ripples(p.xyz, float(3), vec2(p.w, 0), vec2(0, p.w), lean, lost); return vec4(lean, lost, 0); });
  it("bend the water where they are nearest, and footprints do not", () => {
    const m = new Marks(); for (let i = 20; i > 0; i--) { ring(m, i); m.add("print", i, 0.012, 1, 0.17, 0, [1, 1, 1], 1, light); }
    m.update("toon", camera()); expect(ringCount.value).toBe(0);
    m.update("real", camera()); expect(m.alive).toBe(40); expect(ringCount.value).toBe(RINGS); expect(Array.from({ length: RINGS }, (_, k) => ringRows.array[k * 2].x)).toEqual(Array.from({ length: RINGS }, (_, k) => k + 1));
    m.update("real", camera(-RINGS_FAR - 5)); expect(ringCount.value).toBe(0);
    m.update("real", camera()); m.clear(); m.update("real", camera()); expect(ringCount.value).toBe(0);
  });
  it("lean the water along a front that runs outward, on their own water and nowhere else", () => {
    const m = new Marks(); ring(m, 0); let last = 0;
    for (let k = 1; k <= 3; k++) {
      m.step(0.3); m.update("real", camera()); const s = slopes(0, 0.002), x = column(s, 0), power = x.map((v) => v * v), at = power.reduce((sum, p, i) => sum + p * i * 0.01, 0) / power.reduce((a, b) => a + b, 0), front = ringFront(1.5, (k * 0.3) / (1.25 * (0.7 + 1.5 * 0.45)));
      expect(Math.max(...x.map(Math.abs)), `picture ${k}`).toBeGreaterThan(0.03); expect(Math.max(...x.map(Math.abs))).toBeLessThan(0.45); expect(at).toBeGreaterThan(last); expect(at).toBeLessThan(front + 0.05); last = at;
      expect(Math.max(...column(s, 1).map(Math.abs))).toBeLessThan(1e-6); expect(Math.abs(x[0]), "no spike in the middle").toBeLessThan(1e-6); for (let i = Math.ceil((front + 0.25) * 100); i < 300; i++) expect(x[i]).toBe(0);
    }
    expect(Math.max(...column(slopes(1, 0.002), 0).map(Math.abs))).toBe(0);
  });
  it("become roughness where a pixel cannot hold them", () => {
    const m = new Marks(); ring(m, 0); m.step(0.5); m.update("real", camera()); const near = slopes(0, 0.001), far = slopes(0, 0.5), sum = (of: number[]): number => of.reduce((a, b) => a + b, 0), power = sum(column(near, 0).map((v) => v * v));
    expect(Math.max(...column(far, 0).map(Math.abs))).toBeLessThan(0.01); expect(sum(column(near, 2)) / power).toBeLessThan(0.05); expect(sum(column(far, 2)) / power).toBeGreaterThan(0.6); expect(sum(column(far, 2)) / power).toBeLessThan(1.6);
  });
});

describe("light on the waves", () => {
  it("glitters without more light: a few flakes flash, most are dark, and the mean stays what it was", () => {
    const COUNT = 20_000, g = column(ask(COUNT, [list(COUNT, (i) => [even(i, 0) * 400 - 200, even(i, 1) * 400 - 200, even(i, 2) * 600, 0.05 + even(i, 3) * 3])], (p) => vec4(glitter(p.xy, p.z, p.w, 6))), 0);
    expect(mean(g)).toBeGreaterThan(0.95); expect(mean(g)).toBeLessThan(1.05); expect(Math.min(...g)).toBeGreaterThanOrEqual(0); expect(Math.max(...g)).toBeLessThanOrEqual(6.001);
    expect(g.filter((x) => x > 3).length / COUNT).toBeGreaterThan(0.02); expect(g.filter((x) => x > 3).length / COUNT).toBeLessThan(0.2); expect(g.filter((x) => x < 0.5).length / COUNT).toBeGreaterThan(0.3);
  });
  it("meets a soft rim of the window from below, and the old sharp one where the water is smooth", () => {
    const cos = Array.from({ length: 81 }, (_, i) => 0.5 + i * 0.005), got = ask(81, [list(81, (i) => [cos[i], 0, 0, 0])], (p) => vec4(mirrorsFromBelow(p.x), mirrorsFromBelowRough(p.x, float(0)), mirrorsFromBelowRough(p.x, float(6e-4)), mirrorsFromBelowRough(p.x, float(0.02))));
    const jump = (k: number): number => Math.max(...column(got, k).slice(1).map((x, i) => Math.abs(x - got[i * 4 + k])));
    for (let i = 0; i < 81; i++) { if (Math.abs(cos[i] - 0.6593) > 2e-3) expect(Math.abs(got[i * 4 + 1] - got[i * 4])).toBeLessThan(0.01); for (const k of [2, 3]) { expect(got[i * 4 + k]).toBeGreaterThan(0.015); expect(got[i * 4 + k]).toBeLessThanOrEqual(1.0001); if (i) expect(got[i * 4 + k]).toBeLessThanOrEqual(got[i * 4 - 4 + k] + 1e-4); } }
    expect(jump(0)).toBeGreaterThan(0.2); expect(jump(3)).toBeLessThan(0.08); expect(got[3]).toBeGreaterThan(0.9); expect(got[80 * 4 + 3]).toBeLessThan(0.1);
  });
});
