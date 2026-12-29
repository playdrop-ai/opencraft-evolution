/**
 * The nets of sunlight that waves draw, asked of the shader itself (`fire-rig.ts` runs it on the processor) and held against single rays: here some ten thousands of them are bent one by one at a
 * second copy of the waves, by the full law and from a sun as wide as the real one, and counted where they land.
 */
import * as THREE from "three/webgpu";
import { afterEach, describe, expect, it } from "vitest";
import type { FrameView } from "../../src/contract";
import { Marks } from "../../src/render/moments/marks";
import { ringRows } from "../../src/render/moments/rings";
import { BRIGHTEST, gathered, intoWater, sunOnBed } from "../../src/render/styles/real/caustics";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { float, vec4 } from "../../src/render/styles/real/tsl";
import { PARTNERS, SECOND, TRAINS, WRAP } from "../../src/render/styles/real/waves";
import { sunDirection } from "../../src/sim/clock";
import { ask, type V3 } from "./fire-rig";
import { skyOn } from "./real-sky";

const NOON = 0.25, LATE = 0.45;
/** Even numbers from 0 to 1 that are the same in every run. */
const even = (i: number, k: number): number => { const x = (i + 1) * [0.7548776662466927, 0.5698402909980532, 0.6180339887498949, 0.8191725133961645][k]; return x - Math.floor(x); };
const list = (count: number, of: (i: number) => readonly number[]): Float32Array => { const out = new Float32Array(count * 4); for (let i = 0; i < count; i++) out.set(of(i), i * 4); return out; };
const column = (from: Float32Array, k = 0): number[] => Array.from({ length: from.length / 4 }, (_, i) => from[i * 4 + k]);
const mean = (of: readonly number[]): number => of.reduce((s, x) => s + x, 0) / of.length, spread = (of: readonly number[]): number => { const m = mean(of); return Math.sqrt(mean(of.map((x) => (x - m) ** 2))); };
/** 1 where two patterns are the same, 0 where they have nothing to do with each other. */
const alike = (a: readonly number[], b: readonly number[]): number => { const p = mean(a), q = mean(b); return mean(a.map((x, i) => (x - p) * (b[i] - q))) / (spread(a) * spread(b)); };

const sky = skyOn(buildNoiseTexture());
/** Toward the light at an hour, as the game leans it. */
const toSun = (phase: number): V3 => { sky.update({ time: 3, dt: 1, dayPhase: phase, sunDir: sunDirection(phase), hush: 0, camera: { x: 0, y: 60, z: 0 } } as unknown as FrameView); return (sky.lightDir.value as THREE.Vector3).toArray() as unknown as V3; };

interface Wind { long: number; short: number }
const BREEZE: Wind = { long: 0.76, short: 0.9 }, POND: Wind = { long: 0.45, short: 0.5 };
interface Case { far: number; sun: V3; wind: Wind; time: number; soft?: number }
/** Asks the shader for many places at once, each with a case of its own: it is the writing of a shader that takes long, and not its running. */
const nets = (places: readonly { x: number; z: number; of: Case }[]): number[] => column(ask(places.length, [
  list(places.length, (i) => [places[i].x, places[i].z, places[i].of.far, places[i].of.time]), list(places.length, (i) => [...places[i].of.sun, places[i].of.wind.long]), list(places.length, (i) => [places[i].of.wind.short, places[i].of.soft ?? 0.004, 0, 0]),
], (p, q, r) => vec4(gathered({ at: p.xy, far: p.z, level: float(60), lens: intoWater(q.xyz), time: p.w, sea: { long: q.w, short: r.x, bend: float(0), bendShort: float(0) }, soft: r.y, pairs: true }), 0, 0, 0)));

const BINS = 40, BIN = 0.03, SIDE = BINS * BIN;
/** How much light lands in each of the squares of a level bed, where 1 is what would land there without waves. */
function rays({ far, sun, wind, time }: Case): number[] {
  // All sixteen trains: radians to a metre, turns in time, slope. The numbers of waves.ts, written down a second time.
  const all = [[WRAP, TRAINS], [SECOND, PARTNERS]].flatMap(([wrap, some]) => (some as readonly (readonly number[])[]).map(([x, z], i) => { const turn = (Math.PI * 2) / (wrap as number), k = Math.hypot(x, z) * turn; return { x: x * turn, z: z * turn, k, w: 0.6 * Math.sqrt(9.81 * k + 7.3e-5 * k ** 3) * time, s: (Math.sqrt(TRAINS[i][2] / 1000) * (i < 4 ? wind.long : wind.short)) / 1.0914 }; }));
  const kx = all.map((t) => t.x), kz = all.map((t) => t.z), w = all.map((t) => t.w), sx = all.map((t) => (t.s * t.x) / t.k), sz = all.map((t) => (t.s * t.z) / t.k), sh = all.map((t) => t.s / (0.6 * t.k)); let a = 0, b = 0, high = 0;
  // Crests are sharp, so the plain sum would stand higher in the mean than the level of the lake.
  const water = (x: number, z: number): void => { a = b = high = 0; for (let k = 0; k < sx.length; k++) { const p = kx[k] * x + kz[k] * z - w[k], e = Math.exp(0.6 * Math.sin(p)), c = Math.cos(p) * e; a += c * sx[k]; b += c * sz[k]; high += (e - 1.0921) * sh[k]; } };
  const out = new Float64Array(BINS * BINS), rim = 0.1 + far * 0.16, STEP = 0.0085, COUNT = Math.ceil((SIDE + rim * 2) / STEP), eta = 1 / 1.33, flat = Math.hypot(sun[0], sun[2]) * eta, down = Math.sqrt(1 - flat * flat), slant = [(sun[0] * eta) / down, (sun[2] * eta) / down];
  for (let j = 0; j < COUNT; j++) for (let i = 0; i < COUNT; i++) {
    const n = j * COUNT + i, x0 = (i + even(n, 0)) * STEP - rim + slant[0] * far, z0 = (j + even(n, 1)) * STEP - rim + slant[1] * far, off = Math.sqrt(even(n, 2)) * 0.00465, turn = even(n, 3) * Math.PI * 2;
    let lx = sun[0] + off * Math.cos(turn), ly = sun[1], lz = sun[2] + off * Math.sin(turn); const long = Math.sqrt(lx * lx + ly * ly + lz * lz); lx /= long; ly /= long; lz /= long;
    water(x0, z0); const up = high, x = x0 + (lx / ly) * up, z = z0 + (lz / ly) * up; water(x, z); const size = Math.sqrt(a * a + 1 + b * b);
    const cos = (ly - a * lx - b * lz) / size, bend = (eta * cos - Math.sqrt(1 - eta * eta * (1 - cos * cos))) / size, way = (far + up) / (eta * ly - bend), u = Math.floor((x - (eta * lx + bend * a) * way) / BIN), v = Math.floor((z - (eta * lz + bend * b) * way) / BIN);
    if (u >= 0 && v >= 0 && u < BINS && v < BINS) out[v * BINS + u] += (STEP / BIN) ** 2;
  }
  return [...out];
}
/** The same squares by the shader, with four looks for each: the rays are counted over the whole of it. */
function squares(cases: readonly Case[]): number[][] {
  const FINE = BINS * 2, each = FINE * FINE, got = nets(Array.from({ length: each * cases.length }, (_, i) => ({ x: ((i % FINE) + 0.5) * BIN * 0.5, z: (Math.floor((i % each) / FINE) + 0.5) * BIN * 0.5, of: { ...cases[Math.floor(i / each)], soft: BIN * 0.3 } })));
  return cases.map((_, k) => Array.from({ length: BINS * BINS }, (_, i) => { const at = k * each + Math.floor(i / BINS) * 2 * FINE + (i % BINS) * 2; return (got[at] + got[at + 1] + got[at + FINE] + got[at + FINE + 1]) / 4; }));
}
const COUNT = 4000;
/** Places strewn over a whole lake. */
const lake = (of: Case, by = 0): { x: number; z: number; of: Case }[] => Array.from({ length: COUNT }, (_, i) => ({ x: even(i, 0) * 300 + by, z: even(i, 1) * 300, of }));
const parts = (all: readonly number[]): number[][] => Array.from({ length: all.length / COUNT }, (_, k) => all.slice(k * COUNT, (k + 1) * COUNT));

describe("light under waves", () => {
  it("falls where single rays do, as bright and as sharp, and no more at another moment", () => {
    // How alike the two are at three centimetres. In deep water light has crossed over many times, and one way back stands for all of them.
    const places = ([["half a metre", 0.5, NOON, BREEZE, 0.7], ["a metre", 1, NOON, BREEZE, 0.6], ["two metres", 2, NOON, BREEZE, 0.5], ["four metres", 4, NOON, BREEZE, 0.33], ["a pond", 1.5, NOON, POND, 0.63], ["evening", 1.2, LATE, BREEZE, 0.45]] as const).map(([name, far, phase, wind, least]) => ({ name, least, far, sun: toSun(phase), wind, time: 7.3 }));
    const all = squares([...places, ...places.map((p) => ({ ...p, time: 9.3 }))]);
    places.forEach((p, i) => {
      const truth = rays(p), told = `${p.name}: ${mean(all[i]).toFixed(2)} and ${mean(truth).toFixed(2)} in the mean, ${spread(all[i]).toFixed(2)} and ${spread(truth).toFixed(2)} about it, alike ${alike(truth, all[i]).toFixed(2)}`;
      expect(alike(truth, all[i]), told).toBeGreaterThan(p.least); expect(Math.abs(alike(truth, all[i + places.length])), told).toBeLessThan(0.22);
      expect(spread(all[i]) / spread(truth), told).toBeGreaterThan(0.65); expect(spread(all[i]) / spread(truth), told).toBeLessThan(1.5);
    });
  });
  it("is gathered and never made: over a whole lake it is as bright as without waves, at every depth, hour and wind", () => {
    const cases = [NOON, LATE].flatMap((phase) => { const sun = toSun(phase); return [0.02, 0.1, 0.3, 0.6, 1, 2, 4, 7].flatMap((far) => [BREEZE, POND].map((wind) => ({ far, sun, wind, time: 40, phase }))); }), all = parts(nets(cases.flatMap((c) => lake(c))));
    cases.forEach((c, i) => {
      const told = `${c.far} m at ${c.phase}, wind ${c.wind.long}: ${mean(all[i]).toFixed(3)}`; expect(mean(all[i]), told).toBeGreaterThan(0.93); expect(mean(all[i]), told).toBeLessThan(1.07);
      expect(Math.min(...all[i]), told).toBeGreaterThan(0.1); expect(Math.max(...all[i]), told).toBeLessThanOrEqual(BRIGHTEST);
      // A film of water draws nothing, so no line shows where the bed comes up out of it.
      if (c.far < 0.05) expect(spread(all[i]), told).toBeLessThan(0.13);
    });
  });
  it("is fine and quick at the shore, wide and slow in the deep, and never jumps from one picture to the next", () => {
    const sun = toSun(NOON), beds = [0.3, 4].map((far) => ({ far, sun, wind: BREEZE, time: 12 })), all = parts(nets(beds.flatMap((of) => [...lake(of), ...lake(of, 0.06), ...lake({ ...of, time: 12.12 })])));
    const [shore, deep] = [0, 3].map((k) => ({ beside: alike(all[k], all[k + 1]), soon: alike(all[k], all[k + 2]) })), told = JSON.stringify({ shore, deep }); expect(deep.beside, told).toBeGreaterThan(shore.beside + 0.1); expect(deep.soon, told).toBeGreaterThan(shore.soon + 0.1);
    // Lines a finger wide do move within a sixtieth of a second. Single rays tell by how much.
    const next = beds.map((of) => ({ ...of, time: 12 + 1 / 60 })), drawn = squares([...beds, ...next]);
    beds.forEach((of, i) => { const real = alike(rays(of), rays(next[i])), ours = alike(drawn[i], drawn[i + 2]); expect(ours, `${of.far} m: ${ours.toFixed(3)}, and ${real.toFixed(3)} for rays`).toBeGreaterThan(real - 0.05); });
  });
  it("fades evenly where a pixel holds more than its lines", () => {
    const of = { far: 1, sun: toSun(NOON), wind: BREEZE, time: 12 }, all = parts(nets([0.004, 0.03, 0.1, 0.4].flatMap((soft) => lake({ ...of, soft })))), by = all.map(spread);
    for (const a of all) expect(Math.abs(mean(a) - 1), all.map(mean).join()).toBeLessThan(0.07); for (let i = 1; i < by.length; i++) expect(by[i], by.join()).toBeLessThan(by[i - 1]); expect(by[3]).toBeLessThan(0.1);
  });
});

describe("the bed of a lake", () => {
  it("has the light of the waves that the wind makes there: faint in a pond, and no more of it than fell in", () => {
    // How much water lies before the wind, the time, how open it lies, and whether it runs.
    toSun(NOON); const level = 60, cases = [[1, 40, 1, 0], [0.1, 40, 1, 0], [1, 43, 1, 0], [0.1, 40, 1, 1], [1, 40, 0, 0]], of = (i: number): number[] => cases[Math.floor(i / COUNT)], all = COUNT * cases.length;
    const [open, pond, later, brook, cave] = parts(column(ask(all, [list(all, (i) => [even(i % COUNT, 0) * 600 - 300, even(i % COUNT, 1) * 600 - 300, ...of(i).slice(0, 2)]), list(all, (i) => [...of(i).slice(2), 0, 0])], (p, q) => vec4(sunOnBed(sky, p.w, { at: vec4(p.x, level - 0.7, p.y, 0).xyz, level: float(level), room: p.z, outside: q.x, flows: q.y, soft: float(0.006), pairs: true }), 0, 0, 0))));
    expect(spread(brook), "water that runs is never still").toBeGreaterThan(spread(pond) * 1.2); expect(spread(cave), "nor does the wind get under a rock").toBeLessThan(spread(open) * 0.6);
    const told = `${mean(open)} ${spread(open)}, ${mean(pond)} ${spread(pond)}`;
    expect(Math.abs(mean(open) - 1), told).toBeLessThan(0.07); expect(Math.abs(mean(pond) - 1), told).toBeLessThan(0.07); expect(spread(pond), told).toBeLessThan(spread(open) * 0.8); expect(alike(open, later), told).toBeLessThan(0.3);
  });
});

describe("rings", () => {
  const camera = { camera: { x: 0, y: 1.6, z: 0 } } as unknown as FrameView, light = new THREE.Vector4(), marks = new Marks();
  afterEach(() => { marks.clear(); marks.update("real", camera); });
  /** Along a line from the middle of a ring, on a bed under still water: its own, and then another two metres higher. */
  const under = (): number[] => column(ask(400, [list(400, (i) => [(i % 200) * 0.01, 0, i < 200 ? 0 : 2, 0])], (p) => vec4(gathered({ at: p.xy, far: float(0.5), level: p.z, lens: { slant: vec4(0).xy, power: float(0.25) }, time: float(3), sea: { long: float(0), short: float(0), bend: float(0), bendShort: float(0) }, soft: float(0.004), pairs: true }), 0, 0, 0)));
  it("draw a bright circle on the bed that runs outward with them, and none under other water", () => {
    marks.add("ring", 0, 0.012, 0, 1.5, 0, [1, 1, 1], 1, light); let last = 0;
    for (let k = 1; k <= 3; k++) {
      marks.step(0.3); marks.update("real", camera); const front = ringRows.array[0].w as number, both = under(), all = both.slice(0, 200), at = all.indexOf(Math.max(...all)) * 0.01, told = `picture ${k}: ${Math.max(...all).toFixed(2)} at ${at} m, front at ${front.toFixed(2)} m`;
      expect(Math.max(...all), told).toBeGreaterThan(1.15); expect(Math.min(...all), told).toBeLessThan(0.93); expect(at, told).toBeGreaterThan(last); expect(Math.abs(at - front), told).toBeLessThan(0.4); last = at;
      expect(all[199], told).toBeCloseTo(1, 3); for (const x of both.slice(200)) expect(x).toBeCloseTo(1, 3);
    }
  });
});
