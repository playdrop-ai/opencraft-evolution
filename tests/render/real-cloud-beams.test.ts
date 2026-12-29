/**
 * Sunbeams of Real below the gaps between clouds. The shaders run here as the graphics card gets them. A shaft has to end in the sunny spot on the ground that it belongs to and
 * point at the sun that one sees. Clouds may only take light away, and none where no sun of theirs falls: close to the eye, under a roof, under water, by night or in the Hush.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import type { FrameView } from "../../src/contract";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { skyAt } from "../../src/render/core/sky-clock";
import { skyRule } from "../../src/render/core/sky-rule";
import { Air } from "../../src/render/styles/real/air";
import { HAZE, LEAK, LEVEL, NEAR, STRIDES, UNDER, cloudGap, shadeTakes, sunnyShare } from "../../src/render/styles/real/cloud-beams";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { Post } from "../../src/render/styles/real/post";
import { float, vec4, type N } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import { ask, cameraFor, luma, type V3 } from "./fire-rig";
import { evenClouds, hangClouds, skyOn } from "./real-sky";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { Stages } from "./stage-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Phases of the day: the sun a hand over the horizon, in the morning, and at its highest. */
const LOW = 0.03, MORNING = 0.07, NOON = 0.25, MIDNIGHT = 0.75;
const noise = buildNoiseTexture(), nodes = new FrameUniforms().nodes, sky = skyOn(noise);
const hour = (phase: number, time = 3): THREE.Vector3 => {
  const now = { time, dt: 1, dayPhase: phase, ...skyAt(phase), hush: 0, camera: { x: 0, y: 60, z: 0 } } as unknown as FrameView;
  skyRule.update(now); sky.update(now); nodes.dayPhase.value = phase; return (sky.lightDir.value as THREE.Vector3).clone();
};
/** Even numbers from 0 to 1 that are the same in every run. */
const even = (i: number, k: number): number => { const x = (i + 1) * [0.7548776662466927, 0.5698402909980532, 0.6180339887498949, 0.4142135623730951][k]; return x - Math.floor(x); };
const list = (count: number, of: (i: number) => readonly number[]): Float32Array => { const out = new Float32Array(count * 4); for (let i = 0; i < count; i++) out.set(of(i), i * 4); return out; };
const pick = (all: Float32Array, k = 0): number[] => Array.from({ length: all.length / 4 }, (_, i) => all[i * 4 + k]);
const mean = (all: readonly number[]): number => all.reduce((a, b) => a + b, 0) / all.length, most = (all: readonly number[]): number => all.reduce((a, b) => Math.max(a, b), -Infinity), least = (all: readonly number[]): number => -most(all.map((v) => -v));
const spots = (count: number, y: (i: number) => number): Float32Array => list(count, (i) => [even(i, 0) * 3000 - 1500, y(i), even(i, 1) * 3000 - 1500, 0]);

describe("a gap between clouds", () => {
  it("lets the sun through the air above the spot that it lights on the ground, at every hour", () => {
    for (const phase of [LOW, MORNING, NOON]) {
      hour(phase); const got = ask(4000, [spots(4000, () => LEVEL)], (p) => vec4(cloudGap(sky)(p.xyz), sky.cloudShade(p.xyz), 0, 0)), shade = pick(got, 1);
      expect(most(pick(got).map((v, i) => Math.abs(v - (shade[i] - UNDER) / (1 - UNDER)))), `${phase}`).toBeLessThan(1e-5);
      // Both ends are there, or "full shade" and "a gap" would be empty words.
      expect(least(shade), `${phase}`).toBeCloseTo(UNDER, 3); expect(most(shade), `${phase}`).toBe(1);
    }
  });
  it("sends its shaft along the light of the sun that one sees, also where the shadows on the ground no longer follow it", () => {
    for (const phase of [LOW, MORNING, NOON]) {
      const L = hour(phase), COUNT = 2000, from = spots(COUNT, (i) => 45 + 20 * even(i, 2)), way = list(COUNT, (i) => [L.x, L.y, L.z, (10 + 50 * even(i, 3)) / L.y]);
      const got = ask(COUNT, [from, way], (p, w) => vec4(cloudGap(sky)(p.xyz).sub(cloudGap(sky)(p.xyz.add(w.xyz.mul(w.w)))).abs(), sky.cloudShade(p.xyz).sub(sky.cloudShade(p.xyz.add(w.xyz.mul(w.w)))).abs(), 0, 0));
      expect(L.y, `${phase}`).toBeGreaterThan(0.12); expect(most(pick(got)), `${phase}`).toBeLessThan(0.02);
      if (L.y < 0.2) expect(mean(pick(got, 1)), "the shadow of the ground itself").toBeGreaterThan(0.03);
    }
  });
});

interface Sight { eye?: V3; dir: V3; metres: number; beyond?: number }
const norm = (v: V3): V3 => new THREE.Vector3(...v).normalize().toArray() as V3;
/** The share of sun on lines of sight, and what is left of a colour there. */
function haze(sights: readonly Sight[], { color = [1, 1, 1], share = 1, strides = STRIDES, jitter = (i) => even(i, 0), in: on = sky, sunny }: { color?: V3; share?: number; strides?: number; jitter?: (i: number) => number; in?: any; sunny?: number } = {}): { sunny: number[]; left: V3[] } {
  const n = sights.length, got = [0, 1].map((what) => ask(n, [list(n, (i) => [...(sights[i].eye ?? [0, 62, 0]), sights[i].metres]), list(n, (i) => [...norm(sights[i].dir), sights[i].beyond ?? 0]), list(n, (i) => [jitter(i), share, 0, 0])], (a, b, c) => {
    const look = { eye: a.xyz, dir: b.xyz, metres: a.w, beyond: b.w }, found = sunny === undefined ? sunnyShare(on, look, c.y, c.x, strides).toVar() : float(sunny);
    return what ? vec4(shadeTakes(vec4(...color, 1).xyz, on, look, c.y, found), 1) : vec4(found, 0, 0, 0);
  }));
  return { sunny: pick(got[0]), left: sights.map((_, i) => [...got[1].subarray(i * 4, i * 4 + 3)] as unknown as V3) };
}
/** Looks in all directions, some to land and some to the sky. */
const around = (count: number): Sight[] => Array.from({ length: count }, (_, i) => { const turn = even(i, 0) * Math.PI * 2, high = even(i, 1) * 0.5 - 0.14, open = i % 3 === 0 && high > 0; return { eye: [even(i, 2) * 2000, 55 + 60 * even(i, 3), even(i, 1) * 1000], dir: [Math.sin(turn), high, Math.cos(turn)], metres: open ? 300 : 30 + 270 * even(i, 3), beyond: open ? 1 : 0 }; });

describe("the far haze", () => {
  it("is as thick here as the air itself has it", () => { expect(new Air(sky, nodes).density.value).toBe(HAZE); });
  it("loses nothing under a clear sky, not even the last digit", () => {
    const clear = Object.assign(skyOn(noise), { cloudShade: () => float(1) }), now = { time: 3, dt: 1, dayPhase: LOW, ...skyAt(LOW), hush: 0, camera: { x: 0, y: 60, z: 0 } } as unknown as FrameView; clear.update(now);
    const { sunny, left } = haze(around(300), { in: clear, color: [0.7, 0.8, 0.9] }); for (const s of sunny) expect(Math.round(s * 255)).toBe(255); expect(haze(around(300), { in: clear, color: [0.7, 0.8, 0.9], sunny: 1 }).left).toEqual(left.map(() => [...Float32Array.of(0.7, 0.8, 0.9)]));
  });
  it("only ever loses light to a cloud, never all of it, and more of it the farther one looks", () => {
    for (const phase of [LOW, MORNING, NOON]) {
      hour(phase); const base = luma((sky.lightColor.value as THREE.Vector3).toArray()) * 0.05, color: V3 = [base, base, base], sights = around(600), { sunny, left } = haze(sights, { color });
      left.forEach((c, i) => c.forEach((v) => { expect(v, `${phase}, ${i}`).toBeLessThanOrEqual(base * (1 + 1e-6)); expect(v, `${phase}, ${i}`).toBeGreaterThan(base * 0.29); }));
      expect(least(sunny), `${phase}`).toBeLessThan(0.2); expect(most(sunny), `${phase}`).toBeGreaterThan(0.99);
      // In full shade.
      const far = [10, 24, 40, 80, 160, 300].map((metres) => luma(haze([{ dir: [0.6, -0.01, 0.4], metres }], { color: [100, 100, 100], sunny: 0 }).left[0]));
      // As the camera of the hour takes it, where 1.14 is a white card: lanes that one sees by a low sun, and hardly a trace at noon, which keeps its contrast.
      const taken = (100 - far[5]) * (sky.exposure.value as number); if (phase === NOON) expect(taken).toBeLessThan(0.03); else expect(taken, `${phase}`).toBeGreaterThan(0.035); expect(taken, `${phase}`).toBeLessThan(0.1);
      expect(far[0]).toBeCloseTo(100, 4); expect(far[1]).toBeCloseTo(100, 4); for (let i = 2; i < far.length; i++) expect(far[i], `${phase}, ${i}`).toBeLessThan(far[i - 1]);
    }
  });
  it("is left alone near the eye, under a roof, by night and under a closed sky", () => {
    hour(LOW); const color: V3 = [3, 3, 3], sights = around(200), same = (r: { sunny: number[]; left: V3[] }, what: string): void => { r.sunny.forEach((s) => expect(s, what).toBe(1)); r.left.forEach((c) => expect(c, what).toEqual(color)); };
    same(haze(sights.map((s) => ({ ...s, metres: NEAR, beyond: 0 })), { color }), "near"); same(haze(sights, { color, share: 0 }), "roof");
    hour(MIDNIGHT); same(haze(sights, { color }), "night"); expect(haze(sights, { color, sunny: 0 }).left).toEqual(sights.map(() => color));
    hour(LOW); sky.overcast.value = 1; same(haze(sights, { color }), "closed sky"); sky.overcast.value = 0;
  });
  it("has no line where the sky begins, neither at the horizon nor where the drawn land ends", () => {
    for (const phase of [LOW, MORNING, NOON]) {
      // What the picture shows after the soft hand and the steadying: the middle of many looks.
      const TIMES = 32, k = (hour(phase), sky.exposure.value as number), turns = Array.from({ length: 60 }, (_, i) => (i / 60) * Math.PI * 2);
      const at = (y: number, metres: number, beyond: number): number[] => { const left = haze(turns.flatMap((t) => Array.from({ length: TIMES }, () => ({ dir: [Math.sin(t), y, Math.cos(t)] as V3, metres, beyond }))), { color: [100, 100, 100], jitter: (i) => ((i % TIMES) + 0.5) / TIMES }).left.map((c) => (100 - luma(c)) * k); return turns.map((_, i) => mean(left.slice(i * TIMES, (i + 1) * TIMES))); };
      const apart = (a: number[], b: number[]): number => most(a.map((v, i) => Math.abs(v - b[i]))), rows = [-5, -3, -1, 1, 3, 5].map((r) => at(r * 0.0006, 1e5, 1)), by = rows.slice(1).map((r, i) => apart(r, rows[i]));
      const end = apart(at(-0.02, 300, 1), at(-0.02, 1e5, 1)), steps = Array.from({ length: 11 }, (_, i) => at(-0.02, 300, i / 10)), whole = apart(steps[0], steps[10]), tenth = most(steps.slice(1).map((s, i) => apart(s, steps[i])));
      // The two rows beside the horizon differ no more than any other two.
      expect(by[2], `${phase}`).toBeLessThan(1.5 * Math.max(by[0], by[1], by[3], by[4]) + 1e-4); expect(end, `${phase}`).toBeLessThan(1e-4); expect(tenth, `${phase}`).toBeLessThan(0.6 * whole);
    }
  });
  it("is found by a few strides as by many, but for a grain that steadying takes away", () => {
    for (const phase of [LOW, MORNING, NOON]) {
      hour(phase); const COUNT = 60, TIMES = 32, sights = around(COUNT), true1 = haze(sights, { strides: 256, jitter: () => 0.5 }).sunny, few = haze(sights.flatMap((s) => Array.from({ length: TIMES }, () => s)), { jitter: (i) => ((i % TIMES) + 0.5) / TIMES }).sunny;
      const bias = true1.map((v, i) => Math.abs(mean(few.slice(i * TIMES, (i + 1) * TIMES)) - v)), grain = true1.map((v, i) => Math.sqrt(mean(few.slice(i * TIMES, (i + 1) * TIMES).map((f) => (f - v) ** 2))));
      expect(mean(bias), `${phase}`).toBeLessThan(0.005); expect(most(bias), `${phase}`).toBeLessThan(0.03); expect(mean(grain), `${phase}`).toBeLessThan(0.06); expect(most(grain), `${phase}`).toBeLessThan(0.2);
    }
  });
  it("changes as slowly as the clouds and the sun move, and has no hour at which it comes or goes at once", () => {
    const sights = around(120), at = (phase: number, time: number): number[] => { hour(phase, time); return haze(sights, { color: [100, 100, 100], jitter: () => 0.5 }).left.map((c) => (100 - luma(c)) * (sky.exposure.value as number)); };
    // In steps of a tenth of a second.
    for (const start of [0.002, 0.02, 0.05, 0.12, 0.25, 0.47, 0.49, 0.497]) { let last = at(start, 100); for (let s = 1; s <= 8; s++) { const now = at(start + (s * 0.1) / 1200, 100 + s * 0.1); expect(most(now.map((v, i) => Math.abs(v - last[i]))), `${start}`).toBeLessThan(0.005); last = now; } }
  });
});

const W = 48, H = 27, FAR = 400;
/** A pass of Real over a small picture in which only depth counts. `metres`: how far a line of sight goes, or null for the sky. */
class Screen {
  readonly post: any; readonly view = new View(); private readonly camera: THREE.PerspectiveCamera; private readonly depth = new THREE.DataTexture(new Float32Array(W * H * 4), W, H, THREE.RGBAFormat, THREE.FloatType);
  readonly dirs: V3[] = [];
  constructor(readonly on: any, eye: V3, toward: V3, metres: (dir: V3) => number | null) {
    this.camera = Object.assign(cameraFor({ eye, at: [eye[0] + toward[0], eye[1] + toward[1], eye[2] + toward[2]], w: W, h: H })); this.camera.far = FAR; this.camera.updateProjectionMatrix();
    this.post = new Post({ quality: profileFor("high", false), caps: { backend: "webgpu", hdr: false }, nodes, renderer: { hasFeature: () => true } } as never, this.view, on, new Air(on, nodes), { quick: () => float(1), visible: () => float(1) } as never, null); this.view.update(this.camera, W, H, true); this.post.beams.value = 1;
    const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion), tan = Math.tan((this.camera.fov * Math.PI) / 360), data = this.depth.image.data as Float32Array;
    for (let i = 0; i < W * H; i++) {
      const u = ((i % W) + 0.5) / W + this.view.shift.value.x, v = (Math.floor(i / W) + 0.5) / H + this.view.shift.value.y, d = new THREE.Vector3((u * 2 - 1) * tan * (W / H), (1 - v * 2) * tan, -1).normalize().applyQuaternion(this.camera.quaternion), far = metres(d.toArray() as V3), z = far === null ? Infinity : far * d.dot(ahead);
      this.dirs.push(d.toArray() as V3); data.set([z < FAR ? (FAR - (0.05 * FAR) / z) / (FAR - 0.05) : 1, 0, 0, 1], i * 4);
    }
    this.post.tex.depth.value = this.depth; this.post.mistSize.value.set(W, H); this.post.shadedSize.value.set(W, H);
  }
  /** Four numbers for each pixel. */
  draw(node: N): Float32Array {
    const m = new THREE.NodeMaterial(); m.lights = m.fog = false; m.transparent = true; m.colorNode = node as never; const { pixel } = new Stages(m, new THREE.PlaneGeometry(), this.camera), given = Object.fromEntries(pixel.inputs.map((s) => [s.name, new Float32Array(W * H * s.size)]));
    Object.assign((pixel as any).cpu.clock.renderer, { getRenderTarget: () => null, getDrawingBufferSize: (s: THREE.Vector2) => s.set(W, H), getPixelRatio: () => 1 }); for (let i = 0; i < W * H; i++) given.fragCoord?.set([(i % W) + 0.5, Math.floor(i / W) + 0.5, 0.5, 1], i * 4);
    return pixel.run(given, W * H).color.slice(0, W * H * 4);
  }
  mist(): number[] { const c = this.draw(this.post.mistQuads[0].material.fragmentNode); return Array.from({ length: W * H }, (_, i) => luma(c, i * 4)); }
}
const ground = (eyeY: number, y = 42) => (d: V3): number | null => (d[1] < 0 ? (y - eyeY) / d[1] : null);

describe("the lit mist", () => {
  it("is dark in the shade of a cloud and as bright as ever in a gap, down to the ground", () => {
    for (const phase of [LOW, MORNING, NOON]) {
      const L = hour(phase), fixed = (v: number): any => { const s = Object.assign(skyOn(noise), { cloudShade: () => float(v) }); s.update({ time: 3, dt: 1, dayPhase: phase, ...skyAt(phase), hush: 0, camera: { x: 0, y: 60, z: 0 } } as unknown as FrameView); return s; }, toward: V3 = [L.x, -0.25, L.z];
      // An eye in the shade that looks over its border into the sun.
      const COUNT = 6000, places = spots(COUNT, () => 44), edge = ask(COUNT, [places], (p) => { const gap = cloudGap(sky); return vec4(gap(p.xyz), gap(p.xyz.add(vec4(L.x * 45, 0, L.z * 45, 0).xyz)), 0, 0); }), here = pick(edge), there = pick(edge, 1), i0 = here.findIndex((v, i) => v < 0.02 && there[i] > 0.98), eye: V3 = [places[i0 * 4], 47, places[i0 * 4 + 2]];
      const seen = (on: any): number[] => { const s = new Screen(on, eye, toward, ground(47)); s.post.beams.value = 0; return s.mist(); }, sun = seen(fixed(1)), shade = seen(fixed(UNDER)), real = seen(sky);
      const rate = mean(shade) / mean(sun), parts = real.map((v, i) => (v - shade[i]) / (sun[i] - shade[i]));
      expect(rate, `${phase}`).toBeGreaterThan(LEAK * 0.99); expect(rate, `${phase}`).toBeLessThan(0.4);
      real.forEach((v, i) => { expect(v, `${phase}`).toBeLessThanOrEqual(sun[i] * 1.0001); expect(v, `${phase}`).toBeGreaterThanOrEqual(shade[i] * 0.9999); }); expect(least(parts), `${phase}`).toBeLessThan(0.1); expect(most(parts), `${phase}`).toBeGreaterThan(0.6);
    }
  }, 60000);
  it("has beams of a low sun only as far as no cloud stands before it, and none that a mountain hides", () => {
    const L = hour(LOW), toward: V3 = [L.x, L.y * 0.4, L.z], level = Math.hypot(L.x, L.z), aside = (d: V3): number => (d[0] * L.z - d[2] * L.x) / (level * Math.hypot(d[0], d[2]));
    const open = ground(62), peak = (d: V3): number | null => (Math.abs(aside(d)) < 0.5 && d[1] < 0.42 && d[1] > -0.05 ? 260 : open(d));
    // Only what the beams add.
    let dirs: V3[] = []; const beams = (metres: (d: V3) => number | null, cover: number): number[] => { hangClouds(sky, [evenClouds(cover), evenClouds(cover)]); const s = new Screen(sky, [0, 62, 0], toward, metres), on = s.mist(); s.post.beams.value = 0; const off = s.mist(); hangClouds(sky, [evenClouds(0), evenClouds(0)]); dirs = s.dirs; return on.map((v, i) => v - off[i]); };
    const clear = beams(open, 0), half = beams(open, 0.5), full = beams(open, 1), behind = beams(peak, 0), inShade = (all: number[]): number => mean(all.filter((_, i) => Math.abs(aside(dirs[i])) < 0.3 && dirs[i][1] > 0.02 && dirs[i][1] < 0.3));
    // The light goes with the square of the share. Low clouds sink into the haze and hide less.
    expect(mean(clear)).toBeGreaterThan(0); expect(mean(half) / mean(clear)).toBeLessThan(0.45); expect(mean(full) / mean(clear)).toBeLessThan(0.1); expect(mean(behind)).toBeLessThan(0.5 * mean(clear)); expect(inShade(behind)).toBeLessThan(0.01 * inShade(clear));
  }, 60000);
});

describe("the picture that holds the far shade", () => {
  it("keeps it beside the occlusion, for land and sky, and tells less of it where the clouds are", () => {
    hour(LOW); const s = new Screen(sky, [300, 90, 200], [0.3, -0.05, 1], ground(90)), got = s.draw(s.post.q.ao.material.fragmentNode), sunny = pick(got, 1);
    for (const v of sunny) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1.0001); } expect(most(sunny) - least(sunny)).toBeGreaterThan(0.2);
    // What lies past the reach of the occlusion has none.
    s.dirs.forEach((d, i) => { if (d[1] > 0.01) expect(got[i * 4]).toBe(1); });
  }, 60000);
  it("darkens far land and sky in the open by day, and nothing near, in a room, under water or in the Hush", () => {
    // A trunk stands close by, before land and sky.
    const metresTo = (d: V3): number | null => (Math.abs(d[0] / d[2]) < 0.2 ? 12 : ground(62)(d));
    hour(LOW); const s = new Screen(sky, [0, 62, 0], [0.3, -0.12, 1], metresTo), flat = (...v: number[]): THREE.DataTexture => { const t = new THREE.DataTexture(Float32Array.of(...v), 1, 1, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; }, { openness } = s.post.air;
    // Land in an even light, in a thin clear mist.
    for (const [name, map] of Object.entries({ color: flat(5, 5, 5, 1), soft: flat(2, 2, 2, 1), way: flat(8, 0, 0, 1), mistSoft: flat(0, 0, 0, 1) })) s.post.tex[name].value = map;
    const lit = (sunny: number): Float32Array => { s.post.tex.aoSoft.value = flat(1, sunny, 0, 1); return s.draw(s.post.q.lit.material.fragmentNode); }, far = s.dirs.map((d) => metresTo(d) ?? Infinity);
    const sun = lit(1), shade = lit(0); let darker = 0;
    far.forEach((metres, i) => { const a = luma(sun, i * 4), b = luma(shade, i * 4); if (metres < NEAR) expect(b).toBe(a); else { expect(b).toBeLessThanOrEqual(a); expect(b).toBeGreaterThan(0.29 * a); if (metres > 160 && b < 0.99 * a) darker++; } });
    expect(darker).toBeGreaterThan(0.9 * far.filter((metres) => metres > 160).length); expect(far.filter((metres) => metres < NEAR).length).toBeGreaterThan(20);
    for (const [what, value, on, off] of [["a room", openness, 0, 1], ["water", nodes.underwater, 1, 0], ["the Hush", nodes.hush, 1, 0]] as [string, { value: number }, number, number][]) { value.value = on; try { expect(lit(0), what).toEqual(lit(1)); } finally { value.value = off; } }
  }, 60000);
});

describe.each([["WebGPU", false], ["WebGL 2", true]] as const)("the passes on %s", (_, webgl) => {
  it("name every value they read, and ask for no more pictures than every card has", () => {
    const count = (text: string): number => (webgl ? [...text.matchAll(/^\s*uniform\s+(?:\w+\s+)?\w*sampler\w+\s+\w+/gm)] : [...text.matchAll(/:\s*texture_/g)]).length;
    for (const mobile of [false, true]) {
      const post = new Post({ quality: profileFor("high", mobile), caps: { backend: webgl ? "webgl2" : "webgpu", hdr: false, mobile }, nodes, renderer: { hasFeature: () => true } } as never, new View(), sky, new Air(sky, nodes), { quick: () => float(1), visible: () => float(1) } as never, null) as any; expect(Boolean(post.mistQuads)).toBe(!webgl && !mobile);
      for (const [name, m] of [["ao", post.q.ao.material], ["ao-soft", post.q.aoSoft.material], ["lit", post.q.lit.material], ...(post.mistQuads ? [["mist", post.mistQuads[0].material]] : [])] as [string, THREE.Material][]) { const { fragment } = shaderText(m, webgl, false), n = count(fragment); expect(readUnset(fragment), name).toEqual([]); expect(n, name).toBeGreaterThan(0); expect(n, name).toBeLessThanOrEqual(16); }
      post.dispose();
    }
  });
});
