/**
 * What an eye sees of the sky of Real, asked of its own shaders on the processor (`fire-rig.ts`): a low sun leaves its colour and its disc in the picture, the
 * land goes on beyond its end and meets the sky without a line, the moon has a face, and clouds are stepped like the land and never black before a bright evening.
 * Brightness is measured as the camera of the hour takes it: 1.14 is a white card at noon, and from about 1.44 on the film holds no more.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import type { FrameView } from "../../src/contract";
import { cloudCover } from "../../src/render/core/sky-rule";
import { CLOUD_STEPS, FIELD, STEP, billows, cloudWalk, cutFor, heapField, terraced } from "../../src/render/styles/real/clouds";
import { temper } from "../../src/render/styles/real/heavens";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { Fn, float, normalize, positionGeometry, texture, uniform, vec3, vec4, type N } from "../../src/render/styles/real/tsl";
import { sunDirection } from "../../src/sim/clock";
import { ask, luma } from "./fire-rig";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";

type V3 = [number, number, number];
const NOON = 0.25, LATE = 0.485, DUSK = 0.515, MIDNIGHT = 0.75;
/** Even numbers from 0 to 1 that are the same in every run. */
const even = (i: number, k: number): number => { const x = (i + 1) * [0.7548776662466927, 0.5698402909980532, 0.6180339887498949][k]; return x - Math.floor(x); };
const list = (count: number, of: (i: number) => readonly number[]): Float32Array => { const out = new Float32Array(count * 4); for (let i = 0; i < count; i++) out.set(of(i), i * 4); return out; };
const rows = (all: Float32Array, by = 1): V3[] => Array.from({ length: all.length / 4 }, (_, i) => [all[i * 4] * by, all[i * 4 + 1] * by, all[i * 4 + 2] * by]);
const mean = (all: readonly number[]): number => all.reduce((a, b) => a + b, 0) / all.length;

// The maps of the clouds are painted by a graphics card. Here the sky is asked without them, and the clouds by themselves.
const noise = buildNoiseTexture(), sky = Object.assign(skyOn(noise), { clouds: (): N => vec4(0) });
const hour = (phase: number, y = 90): void => { sky.update({ time: 3, dt: 1, dayPhase: phase, sunDir: sunDirection(phase), hush: 0, camera: { x: 12, y, z: -7 } } as unknown as FrameView); };
/** A direction so many radians aside of the sun and over the horizon. */
const aim = (aside: number, height: number): V3 => { const s = sky.sunDir.value as THREE.Vector3, a = Math.atan2(s.x, s.z) + aside; return [Math.sin(a) * Math.cos(height), Math.sin(height), Math.cos(a) * Math.cos(height)]; };
const look = (dirs: readonly V3[], what: (dir: N) => N = (dir) => sky.full(dir, float(1))): V3[] => rows(ask(dirs.length, [list(dirs.length, (i) => [...dirs[i], 0])], (p) => vec4(what(p.xyz), 1)), sky.exposure.value as number);

describe("the sky around a low sun", () => {
  it("holds its colour where the air itself is far brighter than any picture, at dawn and at dusk", () => {
    for (const phase of [0.5 - LATE, LATE]) {
      hour(phase); const dirs = [0.15, 0.4].flatMap((a) => [0.05, 0.12].map((h) => aim(a, h))), seen = look(dirs), raw = look(dirs, (d) => sky.air(d));
      expect(luma(raw[0]), "the air as it is").toBeGreaterThan(2);
      for (const c of seen) { expect(luma(c)).toBeLessThan(1.5); expect(luma(c)).toBeGreaterThan(0.4); expect(c[0] / c[2]).toBeGreaterThan(1.1); }
      const [near, aside, far] = look([0.15, 0.6, 1.5].map((a) => aim(a, 0.1))).map((c) => luma(c));
      expect(near).toBeGreaterThan(aside); expect(aside).toBeGreaterThan(far);
    }
  });
  it("shows the disc as a coloured ball that stands out from its glow, and cuts it off at the horizon", () => {
    hour(LATE); const height = Math.asin(sky.sunDir.value.y as number), [disc, left, right] = look([aim(0, height), aim(-0.0375, height), aim(0.0375, height)]);
    expect(luma(disc)).toBeGreaterThan(1.5 * Math.max(luma(left), luma(right))); expect(disc[0] / disc[2]).toBeGreaterThan(1.5); expect(Math.max(...disc)).toBeLessThan(6);
    hour(0.5); const [over, under] = look([aim(0, 0.004), aim(0, -0.006)]); expect(luma(over)).toBeGreaterThan(1.25 * luma(under));
    hour(NOON); const s = sky.sunDir.value as THREE.Vector3; expect(Math.min(...look([[s.x, s.y, s.z]])[0]), "a high sun is white-hot").toBeGreaterThan(2);
  });
  it("is led back by one number: hues stay, more light is always brighter, and what is dim stays as it is", () => {
    const by = [0.05, 0.1, 0.5, 1, 2, 5, 20, 200], got = rows(ask(by.length, [list(by.length, (i) => [by[i], 0, 0, 0])], (p) => vec4(temper(vec3(1.4, 0.7, 0.2).mul(p.x), float(1)), 1)));
    got.forEach((c, i) => { expect(c[0] / c[1]).toBeCloseTo(2, 4); expect(c[0] / c[2]).toBeCloseTo(7, 3); if (i) expect(c[0]).toBeGreaterThan(got[i - 1][0]); });
    expect(got[0][0] / (1.4 * by[0])).toBeGreaterThan(0.99); expect(luma(got[6])).toBeLessThan(2);
  });
});

describe("the land beyond the drawn land", () => {
  const turns = Array.from({ length: 48 }, (_, i) => (i / 48) * Math.PI * 2);
  it("grows paler toward the horizon and is no even band", () => {
    hour(NOON, 110); const heights = [-0.25, -0.14, -0.07, -0.03, 0], all = heights.map((h) => look(turns.map((t) => aim(t, h))).map((c) => luma(c))), means = all.map(mean);
    for (let i = 1; i < means.length; i++) expect(means[i], `${heights[i]} against ${heights[i - 1]}`).toBeGreaterThan(means[i - 1]);
    expect(means[0]).toBeLessThan(0.75 * means[4]);
    // Against the air of the same direction, so that the glow of the sun does not count as country.
    const share = all[1].map((v, i) => v / all[4][i]), middle = mean(share); expect(Math.sqrt(mean(share.map((v) => (v - middle) ** 2)))).toBeGreaterThan(0.04);
  });
  it("meets the sky without a line, for eyes on a beach and high in the air, by day, at dusk and by night", () => {
    for (const phase of [NOON, LATE, DUSK, MIDNIGHT]) for (const y of [42, 110]) {
      hour(phase, y); const got = look(turns.flatMap((t) => [aim(t, -0.0004), aim(t, 0.0004)])).map((c) => luma(c));
      turns.forEach((t, i) => { expect(Math.abs(got[i * 2] / got[i * 2 + 1] - 1), `${phase}, eye at ${y}, ${t} aside`).toBeLessThan(0.03); });
    }
  });
});

describe("the night", () => {
  it("has a moon with seas on it, brighter than the sky and wide enough to see them, and stars", () => {
    hour(MIDNIGHT); const L = (sky.lightDir.value as THREE.Vector3).clone(), a = new THREE.Vector3(-L.y, L.x, 0).normalize(), b = L.clone().cross(a);
    const at = (r: number, turn: number): V3 => L.clone().addScaledVector(a, r * Math.cos(turn)).addScaledVector(b, r * Math.sin(turn)).normalize().toArray() as V3, ring = (r: number): V3[] => Array.from({ length: 12 }, (_, i) => at(r, (i / 12) * Math.PI * 2));
    const face = look([...ring(0.004), ...ring(0.01), ...ring(0.015)]).map((c) => luma(c)), around = look(ring(0.033)).map((c) => luma(c));
    expect(mean(face)).toBeGreaterThan(0.35); expect(Math.max(...face) / Math.min(...face)).toBeGreaterThan(1.25); expect(mean(around)).toBeLessThan(0.4 * mean(face));
    const COUNT = 50_000, dirs = Array.from({ length: COUNT }, (_, i): V3 => { const y = 0.42 + 0.58 * even(i, 0), t = even(i, 1) * Math.PI * 2, r = Math.sqrt(1 - y * y); return [r * Math.cos(t), y, r * Math.sin(t)]; }).filter((d) => d[0] * L.x + d[1] * L.y + d[2] * L.z < 0.95);
    const sparks = look(dirs).filter((c) => luma(c) > 0.15).length; expect(sparks).toBeGreaterThan(6); expect(sparks, "points, not a haze").toBeLessThan(400);
  });
});

describe("the clouds", () => {
  it("are drawn together into steps without a jump, and take as much of the sky as before", () => {
    const COUNT = 2000, x = (i: number): number => (i / COUNT) * 2 - 1, got = ask(COUNT, [list(COUNT, (i) => [x(i), 0, 0, 0])], (p) => vec4(terraced(p.x, STEP), 0, 0, 0));
    for (let i = 0; i < COUNT; i++) { expect(Math.abs(got[i * 4] - x(i))).toBeLessThan(STEP * 0.36); if (i) { const by = got[i * 4] - got[i * 4 - 4]; expect(by).toBeGreaterThan(0); expect(by).toBeLessThan((2 / COUNT) * 2.6); } }
    const MANY = 20_000, field = ask(MANY, [list(MANY, (i) => [even(i, 0) * 40, even(i, 1) * 40, 0, 0])], (p) => { const n: N = texture(noise, p.xy.mul(FIELD)).level(2.4); return vec4(heapField(noise as unknown as N, p.xy, float(2.4)), n.r.mul(0.66).add(n.g.mul(0.34)), cutFor(cloudCover), 0); });
    let stepped = 0, plain = 0; for (let i = 0; i < MANY; i++) { const cut = field[i * 4 + 2]; if (field[i * 4] > cut) stepped++; if (field[i * 4 + 1] > cut) plain++; }
    expect(plain).toBeGreaterThan(MANY * 0.03); expect(Math.abs(stepped - plain) / MANY).toBeLessThan(0.05);
  });
  it("change fast between two steps and slowly within one, so that outlines follow the grid of the world", () => {
    const COUNT = 1200, spot = (i: number, off: number): number[] => [(Math.floor(even(i, 0) * 150) + off) * STEP, even(i, 1) * 30, 0, 0], read = (off: number): Float32Array => ask(COUNT, [list(COUNT, (i) => spot(i, off))], (p) => vec4(heapField(noise as unknown as N, p.xy, float(2.4)).sub(heapField(noise as unknown as N, p.xy.add(vec4(0.02, 0, 0, 0).xy), float(2.4))).abs(), 0, 0, 0));
    const sum = (a: Float32Array): number => { let s = 0; for (let i = 0; i < COUNT; i++) s += a[i * 4]; return s; };
    expect(sum(read(-0.05))).toBeGreaterThan(3 * sum(read(0.45)));
  });
  it("leave open sky, solid bodies and soft edges between them", () => {
    const COUNT = 1600, puffs = billows(), sun = uniform(new THREE.Vector3(0.4, 0.8, 0.45).normalize());
    const got = ask(COUNT, [list(COUNT, (i) => { const y = 0.15 + 0.8 * even(i, 0), t = even(i, 1) * Math.PI * 2, r = Math.sqrt(1 - y * y); return [r * Math.cos(t), y, r * Math.sin(t), even(i, 2)]; })], (p) => cloudWalk(noise as unknown as N, puffs as unknown as N, sun, CLOUD_STEPS.weak)(p.xyz, p.w));
    let open = 0, solid = 0, soft = 0; for (let i = 0; i < COUNT; i++) { for (let c = 0; c < 4; c++) { expect(got[i * 4 + c]).toBeGreaterThanOrEqual(0); expect(got[i * 4 + c]).toBeLessThanOrEqual(1); } const w = got[i * 4 + 3]; if (w < 0.03) open++; else if (w > 0.9) solid++; else soft++; }
    expect(open / COUNT).toBeGreaterThan(0.2); expect(solid / COUNT).toBeGreaterThan(0.03); expect(soft / COUNT).toBeGreaterThan(0.02);
    puffs.dispose();
  });
  it("keep a red sun after the land has lost it, and change over to the moon in the dark, without a jump", () => {
    const sun = sky.cloudSun.value as THREE.Vector3, bright = (): number => luma(sun.toArray()) * (sky.exposure.value as number);
    hour(0.5032); expect(luma((sky.lightColor.value as THREE.Vector3).toArray()), "between sun and moon").toBeLessThan(0.05); expect(luma(sun.toArray())).toBeGreaterThan(0.5); expect(sun.x / sun.z).toBeGreaterThan(2);
    let last = 0, turns = 0; const from = new THREE.Vector3();
    for (let phase = 0.46; phase < 0.57; phase += 0.0005) {
      hour(phase); const now = bright();
      // A step is six tenths of a second. The last red goes within ten of them, for the planet itself moves before the sun then.
      if (phase > 0.4601) { expect(Math.abs(now - last), `at ${phase}`).toBeLessThan(0.35 * Math.max(now, last) + 0.08); if (sky.cloudVector.dot(from) < 0.9) { turns++; expect(Math.max(now, last)).toBeLessThan(0.02); } }
      last = now; from.copy(sky.cloudVector);
    }
    expect(turns).toBe(1);
  });
  it("are read row by row down to the horizon, so that the lowest of them hang down in no drips", () => {
    // A map that is full of cloud down to a height of 0.018 and empty under it. Where one row stood for all that is low, the empty part showed the cloud above it.
    const SIZE = 1024, HIGH = 0.018, rim = (Math.sqrt(1 - HIGH * HIGH) / (1 + HIGH)) * 0.5 * 0.985, data = new Uint8Array(SIZE * SIZE * 4);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (Math.hypot((x + 0.5) / SIZE - 0.5, (y + 0.5) / SIZE - 0.5) < rim) data.set([90, 120, 25, 255], (y * SIZE + x) * 4);
    const map = new THREE.DataTexture(data, SIZE, SIZE), seen = (sky.maps as unknown as { seen: { value: THREE.Texture }[] }).seen, before = seen.map((s) => s.value); map.magFilter = map.minFilter = THREE.LinearFilter; map.needsUpdate = true;
    try {
      for (const s of seen) s.value = map;
      hour(NOON); const share = (h: number): number[] => rows(ask(12, [list(12, (i) => [...aim((i / 12) * Math.PI * 2, Math.asin(h)), 0])], (p) => vec4(vec3(sky.maps.along(p.xyz, vec3(0.2)).w), 1))).map((c) => c[0]);
      expect(Math.max(...share(0.011)), "under the lowest cloud").toBeLessThan(0.01); expect(Math.min(...share(0.026)), "in the cloud").toBeGreaterThan(0.7);
    } finally { seen.forEach((s, i) => { s.value = before[i]; }); map.dispose(); }
  });
  it("are no black holes before the last light, even at their floors where no sun falls", () => {
    // One map for the whole sky: thick cloud, no direct light, the floors' share of the sky, not far away.
    const map = new THREE.DataTexture(new Uint8Array([0, 89, 25, 255]), 1, 1); map.magFilter = map.minFilter = THREE.LinearFilter; map.needsUpdate = true;
    for (const s of (sky.maps as unknown as { seen: { value: THREE.Texture }[] }).seen) s.value = map;
    const dirs = [0, 0.8, 1.6, 2.4, Math.PI].map((a): [number, number] => [a, 0.35]);
    for (const phase of [0.505, 0.51, DUSK, 0.52]) {
      hour(phase); const ways = dirs.map(([a, h]) => aim(a, h)), haze = (d: N): N => sky.haze(d, float(0.025)), cloud = look(ways, (d) => sky.maps.along(d, haze(d)).xyz), behind = look(ways, haze);
      cloud.forEach((c, i) => { expect(luma(c) / luma(behind[i]), `${phase}, ${dirs[i][0]} aside`).toBeGreaterThan(0.3); expect(luma(c) / luma(behind[i]), `${phase}, ${dirs[i][0]} aside`).toBeLessThan(1.8); });
    }
    map.dispose();
  });
});

describe.each([["WebGPU", false], ["WebGL 2", true]] as const)("the whole sky on %s", (_, webgl) => {
  it("is written without a value that nobody has set", () => {
    const whole = skyOn(noise), m = new THREE.NodeMaterial(); m.fog = m.lights = false; m.fragmentNode = (Fn(() => vec4(whole.full(normalize(positionGeometry), float(1)), 1)) as N)();
    expect(readUnset(shaderText(m, webgl, false).fragment)).toEqual([]);
  });
});
