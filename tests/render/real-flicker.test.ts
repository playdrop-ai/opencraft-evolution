/** Flames that breathe: by how much, in whose time, and what of the picture knows of it. The last test asks the shaders of the game on the processor. */
import { describe, expect, it } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { LivingFlames, MOST } from "../../src/render/styles/real/flicker";
import { lampAt, type Lamp } from "../../src/render/styles/real/occupancy";
import { float, max, vec3, vec4 } from "../../src/render/styles/real/tsl";
import { Boxes, MIDNIGHT, Rig } from "./light-rig";

const never = (): boolean => false, torch = lampAt(3, 70, 5, BLOCK.torch), other = lampAt(6, 70, 5, BLOCK.torch);
/** Frames of play from one second to another, and what a lamp was multiplied with in each. */
const play = (flames: LivingFlames, from: number, to: number, rate = 60, lamp: Lamp = torch): number[] => Array.from({ length: Math.round((to - from) * rate) + 1 }, (_, i) => { flames.follow(from + i / rate, 1 / rate); return flames.gain(lamp); });
/** Frames in which the clock of the picture stands. */
const hold = (flames: LivingFlames, at: number, frames: number): number[] => Array.from({ length: frames }, () => { flames.follow(at, 1 / 60); return flames.gain(torch); });
const steepest = (all: readonly number[]): number => all.slice(1).reduce((most, v, i) => Math.max(most, Math.abs(v - all[i])), 0);

describe("the breath of a flame", () => {
  it("stays within four hundredths, makes use of them and never jumps", () => {
    const all = play(new LivingFlames(never), 0, 60); expect(all[0]).toBe(1); expect(Math.max(...all)).toBeLessThanOrEqual(1 + MOST); expect(Math.min(...all)).toBeGreaterThanOrEqual(1 - MOST);
    expect(Math.max(...all)).toBeGreaterThan(1 + MOST / 2); expect(Math.min(...all)).toBeLessThan(1 - MOST / 2); expect(steepest(all)).toBeLessThan(0.006);
  });
  it("is the same at every frame rate, also while it comes in", () => {
    const [slow, fast, slowest] = [30, 144, 10].map((rate) => { const all = play(new LivingFlames(never), 0, 4, rate); return [0.5, 1, 4].map((at) => all[at * rate]); });
    slow.forEach((v, i) => { expect(fast[i]).toBeCloseTo(v, 8); expect(slowest[i]).toBeCloseTo(v, 8); }); expect(slow.some((v) => v !== 1)).toBe(true);
  });
  it("is not there where the clock is held, and is gone soon after it stops, without a jump", () => {
    expect(new Set(hold(new LivingFlames(never), 12.5, 200))).toEqual(new Set([1]));
    const f = new LivingFlames(never), before = play(f, 0, 5).at(-1)!, out = hold(f, 5, 20); expect(steepest([before, ...out])).toBeLessThan(0.004); expect(out.at(-1)).toBe(1);
  });
  it("starts afresh after a long absence, a leap of the clock and a clock that goes back", () => {
    for (const to of [40, 5.5, 1]) { const f = new LivingFlames(never); play(f, 0, 5); f.follow(to, 1 / 60); expect(f.gain(torch), `${to}`).toBe(1); expect(steepest(play(f, to + 1 / 60, to + 3)), `${to}`).toBeLessThan(0.006); }
  });
  it("is not there for who asked for less motion, and goes when that is asked for in play", () => {
    expect(new Set(play(new LivingFlames(() => true), 0, 5))).toEqual(new Set([1]));
    let less = false; const f = new LivingFlames(() => less); expect(play(f, 0, 5).some((v) => v !== 1)).toBe(true); less = true; expect(play(f, 5, 6.5).at(-1)).toBe(1);
  });
  it("is each flame's own, goes along with the hand that holds it, and is no matter of lamps without a fire", () => {
    const f = new LivingFlames(never), apart = Array.from({ length: 600 }, (_, i) => { f.follow(i / 60, 1 / 60); return Math.abs(f.gain(torch) - f.gain(other)); }); expect(Math.max(...apart)).toBeGreaterThan(0.01);
    const held = (x: number): Lamp => ({ ...lampAt(x, 70, 5, BLOCK.torch), holder: 4 }) as Lamp; expect(f.gain(held(3))).toBe(f.gain(held(9.3)));
    expect(play(new LivingFlames(never), 0, 5, 60, lampAt(3, 70, 5, BLOCK.waylamp_lit)).every((v) => v === 1)).toBe(true);
    // Behind glass it is hardly there.
    expect(play(new LivingFlames(never), 0, 60, 60, lampAt(3, 70, 5, BLOCK.lantern)).every((v) => Math.abs(v - 1) <= MOST * 0.35 + 1e-9)).toBe(true);
  });
});

it("a surface, its mirror image and the air get the breath of the flame, and what walls hand on stays even", () => {
  const Y = 70, eye = [0.5, Y + 1.7, 3.5] as const, up = [0, 1, 0] as const, UP = () => vec3(0, 1, 0);
  // Two rooms alike. Only in the first the flame is alive.
  const rigs = [0, 1].map(() => { const w = new Boxes(110).fill([-6, Y, -4], [6, Y + 3, 4], 0); w.put(0, Y, 0, "torch"); const r = new Rig(w, eye, MIDNIGHT).run(40); r.volume.share.value = 1; return r; });
  const asks = rigs.map((r) => [
    r.ask((p) => { const sum = vec3(0).toVar(); r.volume.lamps(p.xyz, UP(), float(0), p.w, vec3(0), (dir, light) => { sum.addAssign(light.mul(max(dir.y, 0))); }); return vec4(sum, 1); }),
    r.ask((p) => vec4(r.volume.glints(p.xyz, UP(), p.w, () => float(1)), 1)),
    r.ask((p, n) => vec4(r.volume.halo(vec3(...eye), n.xyz, float(6), p.w), 1)),
  ]);
  const long = Math.hypot(0.1, 0.1, 1), at = { p: [3.5, Y, 0.5], n: [0.1 / long, -0.1 / long, -1 / long], w: 0.4 } as const;
  const { living, occupancy } = rigs[0].volume, lamp = occupancy.nearestLamps(...eye, 1)[0]; let frame = 0; const step = (): void => living.follow(frame++ / 60, 1 / 60);
  for (const there of [(g: number): boolean => g > 1.015, (g: number): boolean => g < 0.985]) {
    do step(); while (!there(living.gain(lamp)) && frame < 6000);
    const gain = living.gain(lamp); expect(there(gain)).toBe(true); rigs.forEach((r) => r.run(1));
    ["surface", "mirror", "air"].forEach((what, k) => { const [alive, even] = asks.map((ask) => ask[k](at)[0]); expect(even[0], what).toBeGreaterThan(1e-3); for (let c = 0; c < 3; c++) expect(alive[c] / even[c], `${what} ${c}`).toBeCloseTo(gain, 3); });
    const [alive, even] = rigs.map((r) => r.light({ p: [3.5, Y, 0.5], n: up }, { p: [-6, Y + 1.5, 0.5], n: [1, 0, 0] })); expect(even[0][0]).toBeGreaterThan(0); expect(alive).toEqual(even);
  }
});
