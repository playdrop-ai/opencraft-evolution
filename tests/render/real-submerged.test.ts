/**
 * The water around a diver in Real, asked of its own shaders on the processor (`fire-rig.ts`): the columns of light are what a sum in small steps gives, they gather the
 * day and add nothing to it, how far one sees is the rule of all styles, and no day gets into a cave.
 */
import * as THREE from "three/webgpu";
import { afterEach, describe, expect, it } from "vitest";
import type { FrameView } from "../../src/contract";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { WATER_GONE, waterKeepAt } from "../../src/render/core/hush";
import { Air } from "../../src/render/styles/real/air";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { BLOCK } from "../../src/content/blocks";
import { liquidState } from "../../src/world/variants";
import { COLUMNS, SPREAD, columnWay, columns } from "../../src/render/styles/real/submerged";
import { float, select, vec3, vec4, type N } from "../../src/render/styles/real/tsl";
import { sunDirection } from "../../src/sim/clock";
import { ask, luma, type V3 } from "./fire-rig";
import { skyOn } from "./real-sky";

const NOON = 0.25, LATE = 0.47, MIDNIGHT = 0.75;
/** Even numbers from 0 to 1 that are the same in every run. */
const even = (i: number, k: number): number => { const x = (i + 1) * [0.7548776662466927, 0.5698402909980532, 0.6180339887498949, 0.8191725133961645][k]; return x - Math.floor(x); };
const list = (count: number, of: (i: number) => readonly number[]): Float32Array => { const out = new Float32Array(count * 4); for (let i = 0; i < count; i++) out.set(of(i), i * 4); return out; };
const rows = (all: Float32Array): number[][] => Array.from({ length: all.length / 4 }, (_, i) => [...all.subarray(i * 4, i * 4 + 4)]);

// Clouds are read from a smaller copy of the noise, which the processor does not have.
const sky = Object.assign(skyOn(buildNoiseTexture()), { cloudShade: (): N => float(1) }), { nodes } = new FrameUniforms(), air = new Air(sky, nodes), { water } = air;
const hour = (phase: number, openness = 1): void => { sky.update({ time: 3, dt: 1, dayPhase: phase, sunDir: sunDirection(phase), hush: 0, camera: { x: 0, y: 36, z: 0 } } as unknown as FrameView); air.openness.value = openness; };
const glow = (...dirs: V3[]): number[][] => rows(ask(dirs.length, [list(dirs.length, (i) => [...dirs[i], 0])], (d) => vec4(water.glow(d.xyz), 1)));
/** Toward the sun, as the surface bends its light. */
const beam = (): V3 => { const s = sky.lightDir.value as { x: number; z: number }, x = s.x / 1.33, z = s.z / 1.33; return [x, Math.sqrt(1 - x * x - z * z), z]; };
const UP: V3 = [0, 1, 0], ALONG: V3 = [0.6, 0, 0.8], DOWN: V3 = [0, -1, 0];
type Eye = { x: number; y: number; z: number };
type Blocks = { get: (x: number, y: number, z: number) => number };
const AHEAD = new THREE.Vector3(0, 0, -1), NEAR = 0.05, SEA_TOP = 83 + 14 / 16;
const follow = (world: Blocks | null, eye: Eye, under = true): boolean => water.follow(world, eye, under, AHEAD, NEAR);
/** One liquid without a shore, up to and with the cell at 83, whose level may be a lower one. */
const lake = (id: number, level = 0): Blocks => ({ get: (_x, y) => (y > 83 ? 0 : y === 83 ? liquidState(id, level) : id) });
const at = (y: number): Eye => ({ x: 0.5, y, z: 0.5 });
afterEach(() => { follow(null, at(0), false); nodes.underwater.value = 0; nodes.time.value = 0; });

describe("light on the bed", () => {
  it("tracks a placed pool, its flowing edge, a roof edit and an uncovered surface", () => {
    const poolSurface = (world: Blocks, eye: Eye): number => { follow(world, eye); return water.surface.value as number; };
    const eye = { x: -0.2, y: 80.4, z: 1.9 };
    let top = BLOCK.water, lid = 0;
    const world = { get: (x: number, y: number, z: number) => {
      if (x !== -1 || z !== 1) return 0;
      if (y === 84) return lid;
      if (y === 83) return top;
      return y < 83 ? BLOCK.water : 0;
    } };
    expect(poolSurface(world, eye)).toBe(83 + 14 / 16);
    top = liquidState(BLOCK.water, 6);
    expect(poolSurface(world, eye)).toBe(83.25);
    top = liquidState(BLOCK.water, 6, true);
    expect(poolSurface(world, eye)).toBe(84);
    lid = BLOCK.stone;
    expect(poolSurface(world, eye)).toBeLessThan(0);
    lid = BLOCK.glass;
    expect(poolSurface(world, eye)).toBe(84);
    expect(poolSurface({ get: () => BLOCK.lava }, eye)).toBeLessThan(0);
  });
  it("stays for one who swims under a jetty or a ledge, and is gone where all of the water is shut", () => {
    const under = (lid: (x: number, y: number, z: number) => boolean, eye: Eye): number => { follow({ get: (x, y, z) => (lid(x, y, z) ? BLOCK.stone : y < 84 ? BLOCK.water : 0) }, eye); return water.surface.value as number; };
    for (let x = -3; x < 6; x += 0.25) expect(under((i, y) => y === 84 && i >= 0 && i < 3, { x, y: 80.4, z: 0.5 }), `a jetty, ${x}`).toBeCloseTo(SEA_TOP, 6);
    expect(under((x, y) => y === 80 && Math.abs(x) < 3, { x: 0.5, y: 78.4, z: 0.5 }), "a ledge below the surface").toBeCloseTo(SEA_TOP, 6);
    expect(under((_x, y) => y === 84, at(80.4)), "a lid over all of it").toBe(-1); expect(under((x, y, z) => y === 84 || Math.max(Math.abs(x), Math.abs(z)) === 3, at(80.4)), "a cistern beside a lake").toBe(-1);
  });
  it("has the waves of the water over a diver: calm under a rock, never still where it runs, and nothing jumps as one swims", () => {
    // To the right of 0 it runs down, and to the right of 6 a rock keeps the sky from it.
    const brook = { get: (x: number, y: number) => (y > 83 ? 0 : y === 83 ? liquidState(BLOCK.water, x >= 0 ? 3 : 0) : BLOCK.water), light: (x: number) => (x >= 6 ? 1 : 15) << 12 }, stir = (x: number): number[] => { follow(brook, { x, y: 82.5, z: 0.5 }); return [water.outside.value as number, water.flows.value as number]; };
    expect(stir(-3)).toEqual([1, 0]); expect(stir(3.5)).toEqual([1, 1]); expect(stir(9)).toEqual([0, 1]); let last = stir(-3);
    for (let x = -3; x < 9; x += 0.02) { const now = stir(x); now.forEach((v, i) => expect(Math.abs(v - last[i]), `${x}`).toBeLessThan(0.08)); last = now; }
  });
  it("follows the slope that is drawn up to the foot of a fall", () => {
    const falls: Blocks = { get: (x, y) => (y > 83 ? 0 : y === 83 && x > 0 ? liquidState(BLOCK.water, 0, true) : BLOCK.water) };
    for (const [x, top] of [[-0.5, 83 + 14 / 16], [0, 83 + 14 / 16], [0.5, 83 + 15 / 16], [0.75, 83 + 15.5 / 16], [1.5, 84]]) { expect(follow(falls, { x, y: top - 0.01, z: 0.5 }), `${x}`).toBe(true); expect(water.surface.value, `${x}`).toBeCloseTo(top, 6); expect(follow(falls, { x, y: top + 0.01, z: 0.5 }), `${x}`).toBe(false); }
  });
  it("keeps ripples off the sky, a lid and a sealed room", () => {
    const here = () => rows(ask(3, [list(3, (i) => [82 + i, 0, 0, 0])], (point) => vec4(water.caustics(point.x), 0, 0, 1))).map((v) => v[0]);
    const saved = water.surface.value;
    try {
      hour(NOON); water.surface.value = 83;
      const [bed, rim, above] = here();
      expect(bed).toBeGreaterThan(0.1);
      expect([rim, above]).toEqual([0, 0]);
      // At the bottom of a gorge little sky is seen. From the bank the nets are as strong as anywhere, and they stay so as the eye goes under.
      for (const seen of [0.19, 0.04]) { hour(NOON, seen); expect(here()[0], `${seen}`).toBeCloseTo(bed, 5); }
      expect(rows(ask(1, [list(1, () => [1, 0, 0, 0])], (p) => vec4(water.gathers(p.x), 0, 0, 1)))[0][0]).toBeCloseTo(bed, 5);
      hour(NOON, 0);
      expect(here()).toEqual([0, 0, 0]);
      hour(NOON); water.surface.value = -1;
      expect(here()).toEqual([0, 0, 0]);
    } finally { water.surface.value = saved; }
  });
});

describe("what the eye is in", () => {
  const ways = [0.5, 2, 5, 15, 60];
  /** Light added and share kept along a level look, for each of the `ways`. */
  const veil = (dir: V3 = ALONG): number[][] => rows(ask(ways.length, [list(ways.length, (i) => [ways[i], 0, 0, 0])], (p) => water.veil(vec3(0.5, 80, 0.5), vec3(...dir), p.x)));
  const inside = (id: number, dir?: V3): number[][] => { follow(lake(id), at(80)); return veil(dir); };
  it("is told by its light in a cave: dark water, a teal spring, a red glow in lava", () => {
    hour(NOON, 0); const [plain, spring, lava] = [BLOCK.water, BLOCK.glowspring, BLOCK.lava].map((id) => inside(id)[4]);
    expect(luma(plain)).toBeLessThan(0.02); expect(luma(spring)).toBeGreaterThan(luma(plain) * 3); expect(luma(lava)).toBeGreaterThan(luma(plain) * 3);
    expect(spring[1]).toBeGreaterThan(spring[0] * 4); expect(spring[2]).toBeGreaterThan(spring[0] * 4); expect(lava[0]).toBeGreaterThan(lava[1] * 3); expect(lava[1]).toBeGreaterThan(lava[2] * 3);
  });
  it("never changes how far one sees, nor what is in the hand", () => {
    for (const hourOf of [NOON, MIDNIGHT]) for (const id of [BLOCK.water, BLOCK.glowspring, BLOCK.lava]) {
      hour(hourOf); const all = inside(id); all.forEach((v, i) => expect(v[3], `${id}, ${ways[i]} m`).toBeCloseTo(waterKeepAt(ways[i]), 4)); expect(luma(all[0])).toBeLessThan(1e-4);
      const [near] = rows(ask(1, [list(1, () => [1, 0.5, 0, 0])], (p) => vec4(water.keeps(p.x, p.y), 1))); expect(near.slice(0, 3)).toEqual([1, 1, 1]);
    }
  });
  it("is no wall of fire in lava: a glow far below that of its cracks, with no day in it, that drifts and never flashes", () => {
    hour(NOON); const day = inside(BLOCK.lava); hour(NOON, 0); const cave = inside(BLOCK.lava); day.flat().forEach((v, i) => expect(v).toBeCloseTo(cave.flat()[i], 5));
    for (const dir of [UP, ALONG, DOWN]) for (const time of [0, 7.3, 21, 300]) {
      nodes.time.value = time; const now = inside(BLOCK.lava, dir); nodes.time.value = time + 1 / 30; const next = inside(BLOCK.lava, dir);
      now.forEach((v, i) => { expect(Math.max(...v.slice(0, 3)), `${dir}, ${ways[i]} m`).toBeLessThan(1); if (i) expect(Math.abs(luma(next[i]) / luma(v) - 1), `${dir}, ${ways[i]} m, ${time} s`).toBeLessThan(0.1); });
    }
  });
  it("is found in the thinnest layer too, and forgotten in ordinary water", () => {
    hour(NOON, 0); const before = inside(BLOCK.water).flat();
    for (const id of [BLOCK.glowspring, BLOCK.lava]) { expect(follow(lake(id, 7), at(83.1))).toBe(true); expect(luma(veil()[4])).toBeGreaterThan(luma(before.slice(16)) * 3); expect(water.shines.value).toBe(1); }
    expect(inside(BLOCK.water).flat()).toEqual(before); expect(water.shines.value).toBe(0);
  });
});

describe("the surface close before the eye", () => {
  /** Rays level ahead, down by 45 degrees and up by 45, each as whether its picture begins in the water; and whether the eye does. */
  const LOOKS: V3[] = [[0, 0, -1], [0, -3, -3], [0, 0.2, -0.2]];
  const begins = (y: number, under: boolean): { wet: number[]; eye: boolean } => {
    nodes.underwater.value = under ? 1 : 0; const eye = follow(lake(BLOCK.water), at(y), under), out = rows(ask(3, [list(3, (i) => [...LOOKS[i], 0])], (d) => vec4(water.wet(d.xyz), select(water.under, float(1), float(0)), 0, 0)));
    for (const o of out) expect(o[1]).toBe(eye ? 1 : 0); return { wet: out.map((o) => o[0]), eye };
  };
  it("parts the picture where the camera cuts it, for an eye just over it and just under it", () => {
    expect(begins(SEA_TOP + 0.02, false)).toEqual({ wet: [0, 1, 0], eye: false }); expect(begins(SEA_TOP - 0.02, true)).toEqual({ wet: [1, 1, 0], eye: true });
  });
  it("goes by the surface that is drawn, where that of the game stands a little higher", () => { expect(begins(SEA_TOP + 0.02, true)).toEqual({ wet: [0, 1, 0], eye: false }); });
  it("leaves all of the picture on one side as soon as the camera no longer reaches it, so nothing jumps there", () => {
    for (const far of [0.0999, 0.119, 0.121, 0.6]) { expect(begins(SEA_TOP + far, false).wet, `${far} over`).toEqual([0, 0, 0]); expect(begins(SEA_TOP - far, true).wet, `${far} under`).toEqual([1, 1, 1]); }
  });
  it("lets the surface go only right at the cut, and nowhere when no surface is close", () => {
    const gone = (): number[] => rows(ask(4, [list(4, (i) => [[0.05, 0.0538, 0.0576, 4][i], 0, 0, 0])], (p) => vec4(water.cutAt(p.x), 0, 0, 0))).map((v) => v[0]);
    follow(lake(BLOCK.water), at(SEA_TOP + 0.02), false); const [cut, behind, clear, far] = gone(); expect(cut).toBeCloseTo(1, 4); expect(behind).toBeGreaterThan(0.2); expect(behind).toBeLessThan(0.8); expect([clear, far]).toEqual([0, 0]);
    follow(lake(BLOCK.water), at(80)); expect(gone()).toEqual([0, 0, 0, 0]);
  });
});

describe("columns of light in the water", () => {
  it("are the sum over the whole ray, however it runs across them", () => {
    // Start across the beam, way across it per metre, metres, seconds.
    const cases = Array.from({ length: 60 }, (_, i) => ({ at: [even(i, 0) * 80 - 40, even(i, 1) * 80 - 40], goes: i % 5 ? [even(i, 2) * 2 - 1, even(i, 3) * 2 - 1] : [0, 0], long: 0.25 + even(i, 1) ** 2 * 29.75, time: even(i, 2) * 500 }));
    const got = rows(ask(cases.length, [list(cases.length, (i) => [...cases[i].at, ...cases[i].goes]), list(cases.length, (i) => [cases[i].long, cases[i].time, 0, 0])], (p, q) => vec4(columns(p.xy, p.zw, q.x, q.y), 0, 0)));
    cases.forEach(({ at, goes, long, time }, i) => {
      const STEPS = 6000; let sum = 0, all = 0;
      for (let s = 0; s < STEPS; s++) {
        const t = ((s + 0.5) / STEPS) * long, weight = Math.exp(-SPREAD * t); all += weight;
        COLUMNS.forEach(([size, seconds, strength], c) => { const k = (Math.PI * 2) / size, a = columnWay(c); sum += weight * strength * Math.cos(k * (Math.cos(a) * (at[0] + goes[0] * t) + Math.sin(a) * (at[1] + goes[1] * t)) - ((Math.PI * 2) / seconds) * time); });
      }
      expect(got[i][0], JSON.stringify(cases[i])).toBeCloseTo(sum / all, 2);
    });
  });
  it("only gather the sun: over many places the water is no brighter for them, and they stand out most toward it", () => {
    hour(NOON); const COUNT = 6000, spread = (dir: V3, far: number): { mean: number; swing: number } => {
      const all = rows(ask(COUNT, [list(COUNT, (i) => [even(i, 0) * 900, 30 + even(i, 2) * 8, even(i, 1) * 900, 0])], (p) => vec4(water.shafts(p.xyz, vec3(...dir), float(far)), 0, 0, 0))).map((r) => r[0]), mean = all.reduce((a, b) => a + b, 0) / COUNT;
      expect(Math.min(...all)).toBeGreaterThan(0); expect(Math.max(...all)).toBeLessThan(3.6); return { mean, swing: Math.sqrt(all.reduce((s, v) => s + (v - mean) ** 2, 0) / COUNT) };
    };
    const toward = spread(beam(), 12), aside = spread(ALONG, 12);
    for (const { mean } of [toward, aside]) { expect(mean).toBeGreaterThan(0.82); expect(mean).toBeLessThan(1.05); }
    expect(toward.swing).toBeGreaterThan(0.3); expect(aside.swing).toBeGreaterThan(0.02); expect(aside.swing).toBeLessThan(toward.swing * 0.6);
  });
  it("are not there where no sun comes down: under a roof, and hardly by night", () => {
    const swing = (): number => { const v = rows(ask(400, [list(400, (i) => [even(i, 0) * 300, 34, even(i, 1) * 300, 0])], (p) => vec4(water.shafts(p.xyz, vec3(...beam()), float(12)), 0, 0, 0))).map((r) => r[0]); return Math.max(...v) - Math.min(...v); };
    hour(NOON); const day = swing(); hour(NOON, 0); expect(swing()).toBeLessThan(1e-6); hour(MIDNIGHT); expect(swing()).toBeLessThan(day * 0.6);
  });
});

describe("the light in the water", () => {
  it("is brightest toward the surface and deepest blue below, at every hour", () => {
    for (const phase of [NOON, LATE, MIDNIGHT]) {
      hour(phase); const [up, along, down] = glow(UP, ALONG, DOWN); expect(luma(up), `${phase}`).toBeGreaterThan(luma(along) * 1.5); expect(luma(along)).toBeGreaterThan(luma(down) * 1.3);
      expect(down[2] / down[1]).toBeGreaterThan(up[2] / up[1]); for (const c of [up, along, down]) expect(c[0]).toBeLessThan(c[1] * 0.6);
    }
  });
  it("is a night's light by night, as the camera of the hour takes it", () => {
    hour(NOON); const day = luma(glow(ALONG)[0]) * (sky.exposure.value as number); hour(MIDNIGHT); const night = luma(glow(ALONG)[0]) * (sky.exposure.value as number);
    expect(night).toBeLessThan(day * 0.5); expect(night).toBeGreaterThan(0);
  });
  it("is the same dark in a sealed cave at noon and at midnight", () => {
    hour(NOON, 0); const noon = glow(UP, ALONG, DOWN); hour(MIDNIGHT, 0); const night = glow(UP, ALONG, DOWN);
    noon.forEach((c, i) => { expect(luma(c)).toBeLessThan(0.02); expect(luma(c)).toBeCloseTo(luma(night[i]), 6); });
  });
});

describe("a way through the water", () => {
  const eye: V3 = [12, 35, -7], dir: V3 = [0.48, 0.6, 0.64], ways = [0.5, 2, 5, 9, 15, 22, 30, 60];
  const veil = (): number[][] => rows(ask(ways.length, [list(ways.length, (i) => [ways[i], 0, 0, 0])], (p) => water.veil(vec3(...eye), vec3(...dir), p.x)));
  it("keeps what all styles keep, and gives off no light where nothing is lost", () => {
    hour(NOON); const all = veil(); all.forEach((v, i) => { expect(v[3], `${ways[i]} m`).toBeCloseTo(waterKeepAt(ways[i]), 4); for (const c of v) { expect(Number.isFinite(c)).toBe(true); expect(c).toBeGreaterThanOrEqual(0); } });
    for (const i of [0, 1]) expect(luma(all[i])).toBeLessThan(1e-4);
    // From where sight ends on, land and open water are one.
    const [near, far] = [ways.indexOf(WATER_GONE), ways.indexOf(60)]; for (let c = 0; c < 3; c++) expect(all[near][c]).toBeCloseTo(all[far][c], 4);
  });
  it("takes red first, and leaves what a diver holds as it is", () => {
    const kept = rows(ask(ways.length, [list(ways.length, (i) => [waterKeepAt(ways[i]), ways[i], 0, 0])], (p) => vec4(water.keeps(p.x, p.y), 1)));
    expect(kept[0].slice(0, 3)).toEqual([1, 1, 1]); expect(kept[1][0]).toBeGreaterThan(0.8);
    kept.forEach((k, i) => { expect(k[1]).toBeCloseTo(waterKeepAt(ways[i]), 5); expect(k[2]).toBeCloseTo(k[1], 5); expect(k[0]).toBeLessThanOrEqual(k[1]); }); expect(kept[3][0] / kept[3][1]).toBeLessThan(0.5);
  });
  it("can be taken off a thing on the bank again as long as enough of it is left, and is not guessed at beyond", () => {
    const colour = [6, 9, 3], back = (phase: number): number[][] => { hour(phase); return rows(ask(ways.length, [list(ways.length, (i) => [ways[i], 0, 0, 0])], (p) => { const v = water.veil(vec3(...eye), vec3(...dir), p.x).toVar(); return air.unveil(vec3(...colour).mul(water.keeps(v.w, p.x)).add(v.xyz), vec3(...eye), vec3(...dir).mul(p.x), p.x); })); };
    for (const phase of [NOON, MIDNIGHT]) { const all = back(phase); for (const i of [0, 1, 2, 3]) { colour.forEach((c, k) => expect(all[i][k] / c, `${ways[i]} m`).toBeCloseTo(1, 2)); expect(all[i][3]).toBeCloseTo(1, 5); } for (const i of [6, 7]) expect(all[i][3]).toBe(0); for (const v of all.flat()) { expect(Number.isFinite(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(0); } }
  });
});
