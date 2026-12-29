/**
 * The grid of dots in the soft edge of a lamp's shadow in Real. One look a pixel is either light or dark, so what a player sees is the mean that steadying makes of the last pictures.
 * Here the numbers of the game (even.ts) go through the steadying of the game (post.ts), both as the graphics card gets them: over patches of ground that see a known share of their flame, and
 * over the floor before a doorway with a torch behind it.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { Air } from "../../src/render/styles/real/air";
import { ROUND, lotAt } from "../../src/render/styles/real/even";
import { FURTHER, Post } from "../../src/render/styles/real/post";
import { dot, float, max, vec3, vec4 } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import { V_WALL } from "../../src/world/variants";
import { ask, cameraFor } from "./fire-rig";
import { Boxes, MIDNIGHT, Rig, type Asked } from "./light-rig";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { Stages } from "./stage-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
type P3 = readonly [number, number, number];
const list = <T>(n: number, of: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => of(i)), part = (v: number): number => v - Math.floor(v);
const mean = (all: readonly number[]): number => all.reduce((s, v) => s + v, 0) / all.length, rms = (all: readonly number[]): number => Math.sqrt(mean(all.map((v) => v * v)));
/** What the shader gives every pixel of a picture in every picture of a round: `[turn * w * h + pixel][number]`. */
function numbers(w: number, h: number): number[][] {
  const n = w * h * ROUND, given = new Float32Array(n * 4); for (let q = 0; q < n; q++) { const i = q % (w * h); given.set([(i % w) + 0.5, Math.floor(i / w) + 0.5, Math.floor(q / (w * h)), 0], q * 4); }
  const out = ask(n, [given], (p) => vec4(lotAt(p.xy, p.z), 1)); return list(n, (q) => [out[q * 4], out[q * 4 + 1], out[q * 4 + 2]]);
}

/** The passes of the game, with or without a ray from every pixel to its lamps. */
const passes = (backend: "webgpu" | "webgl2", view: View, lampsApart = true): { post: any; sky: any; air: Air } => {
  const nodes = new FrameUniforms().nodes, sky = skyOn(new THREE.DataTexture(new Uint8Array(4).fill(128), 1, 1)), air = new Air(sky, nodes);
  return { sky, air, post: new Post({ quality: { ...profileFor("high", false), tier: "low" }, caps: { backend, hdr: false }, nodes, renderer: { hasFeature: () => true } } as never, view, sky, air, {} as never, { lampsApart, share: float(1) } as never) };
};

it("sets every variable of the steadying shader before it reads it, and asks no further off where no pixel has a ray to its lamps", () => {
  for (const backend of ["webgpu", "webgl2"] as const) {
    const looks = [true, false].map((apart) => { const { post } = passes(backend, new View(), apart), { fragment } = shaderText(post.q.still.material, backend === "webgl2", false); expect(readUnset(fragment), backend).toEqual([]); post.dispose(); return fragment.match(/textureSampleLevel|textureLod/g)!.length; });
    expect(looks[0] - looks[1], backend).toBe(FURTHER.length);
  }
});

/** What a pixel says of itself (view.ts): ground that stands still with none of its light from the sun, or all of it, a body, and the sky. */
const GROUND = [8, 0], SUNNY = [8, 1], BODY = [1 / 8192, 1 / 8192], SKY = [0, 0];
/** Steadying as the game does it. The camera stands still under a roof, unless it is told otherwise. */
class Steadied {
  private readonly view = new View(); private readonly camera: THREE.PerspectiveCamera; private readonly ahead: THREE.Quaternion; private readonly post: any; private readonly sky: any; private readonly air!: Air; private readonly pixel: any; private readonly given: Record<string, any>;
  private readonly sheets: Record<string, THREE.DataTexture>;
  constructor(readonly w: number, readonly h: number) {
    const { view } = this;
    const sheet = (w: number, h: number, c: readonly number[]): THREE.DataTexture => { const t = new THREE.DataTexture(new Float32Array(w * h * 4), w, h, THREE.RGBAFormat, THREE.FloatType); for (let i = 0; i < w * h; i++) (t.image.data as Float32Array).set(c, i * 4); t.minFilter = t.magFilter = THREE.LinearFilter; return t; };
    this.camera = cameraFor({ eye: [0, 1.6, 0], at: [0, 0, -4], w, h }); this.ahead = this.camera.quaternion.clone(); view.update(this.camera, w, h, true); view.update(this.camera, w, h, true);
    Object.assign(this, passes("webgpu", view));
    this.sheets = { scene: sheet(w, h, [0, 0, 0, 1]), old: sheet(w, h, [0, 0, 0, 0]), over: sheet(w, h, [0.98, 0, 0, 1]), depth: sheet(w, h, [0.98, 0, 0, 1]), way: sheet(w, h, [...GROUND, 0, 1]), meterOld: sheet(1, 1, [1, 0, 0, 1]) };
    // The corner lies further off than all the rest, for a depth that is read at the wrong place is read there.
    this.data("depth")[0] = 0.99; for (const [name, map] of Object.entries(this.sheets)) this.post.tex[name].value = map; this.post.oldSize.value.set(w, h);
    const m = new THREE.NodeMaterial(); m.lights = m.fog = false; m.transparent = true; m.colorNode = this.post.q.still.material.fragmentNode; this.pixel = new Stages(m, new THREE.PlaneGeometry(), this.camera).pixel;
    this.given = Object.fromEntries(this.pixel.inputs.map((s: any) => [s.name, new Float32Array(w * h * s.size)])); for (let i = 0; i < w * h; i++) this.given.fragCoord?.set([(i % w) + 0.5, Math.floor(i / w) + 0.5, 0.5, 1], i * 4);
  }
  private data(name: string): Float32Array { return this.sheets[name].image.data as Float32Array; }
  /** Turns the camera to the side, by so many pixels in the middle of the picture. */
  turn(pixels: number): void { this.camera.rotateY(Math.atan((pixels * 2 * Math.tan((this.camera.fov * Math.PI) / 360)) / this.h)); this.camera.updateMatrixWorld(true); }
  /** Begins anew. `is`: what all pixels show. `under`: whether water or glass lies before it. `night` and `open`: the hour, and how much of the sky is seen. */
  start(is: readonly number[] = GROUND, { under = false, night = 0, open = 0 } = {}): this { this.camera.quaternion.copy(this.ahead); this.camera.updateMatrixWorld(true); this.sky.night.value = night; this.air.openness.value = open; this.post.fresh.value = 1; for (let i = 0; i < this.w * this.h; i++) { this.data("way").set(is, i * 4); this.data("over")[i * 4] = under ? 0.97 : this.data("depth")[i * 4]; } return this; }
  /** Change what crosses the screen, preserving the previous frame's history. */
  cover(material: readonly number[]): void {
    for (let i = 0; i < this.w * this.h; i++) this.data("way").set(material, i * 4);
  }
  /** One more picture of so much light. What comes back is what the player sees of it, before the film: four numbers a pixel, good until the next one. */
  next(light: (i: number) => number | P3): Float32Array {
    const { w, h, view } = this, to = this.data("scene");
    // (All stages share one renderer, so each picture tells it its own size.)
    Object.assign(this.pixel.cpu.clock.renderer, { getRenderTarget: () => null, getDrawingBufferSize: (s: THREE.Vector2) => s.set(w, h), getPixelRatio: () => 1 }); view.update(this.camera, w, h, true); for (let i = 0; i < w * h; i++) { const c = light(i); if (typeof c === "number") to.fill(c, i * 4, i * 4 + 3); else to.set(c, i * 4); }
    const out = this.pixel.run(this.given, w * h).color.subarray(0, w * h * 4) as Float32Array; this.data("old").set(out); this.post.fresh.value = 0; return out;
  }
}
/** Steadying takes the mean of light as a screen shows it, so that no spark outweighs all others. That is the most any soft edge can have. */
const press = (v: number): number => v / (1 + v), release = (v: number): number => v / (1 - v);
/** What the eye makes of a picture: each pixel with some of its neighbours. */
const eased = (c: Float32Array, w: number, x: number, y: number): number => { let s = 0; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) s += c[((y + v) * w + x + u) * 4] * (2 - Math.abs(u)) * (2 - Math.abs(v)); return s / 16; };

const LIT = 0.5, DARK = 0.02;

describe("the edge of a swinging tool", () => {
  it("rejects history on both sides of a moving silhouette", () => {
    const s = new Steadied(48, 12).start(GROUND, { open: 1 });
    const age = () => Math.abs(s.next(() => LIT)[(6 * 48 + 24) * 4 + 3]);
    age(); expect(age()).toBeGreaterThan(1.5);
    s.cover(BODY);
    expect(age()).toBeCloseTo(1, 3);
    expect(age()).toBeGreaterThan(1.5);
    s.cover(GROUND);
    expect(age()).toBeCloseTo(1, 3);
  });
  it("keeps much less history in a fast cut than a steady guard", () => {
    const s = new Steadied(96, 12).start(BODY);
    const age = () => Math.abs(s.next(() => LIT)[(6 * 96 + 48) * 4 + 3]);
    for (let n = 0; n < 5; n++) age();
    expect(age()).toBeGreaterThan(3);
    s.cover([BODY[0] + 0.25, BODY[1]]);
    expect(age()).toBeLessThan(1.4);
  });
});

describe("ground that sees a small share of a flame", () => {
  const SEES = [1 / 32, 1 / 16, 3 / 32, 1 / 8, 3 / 16, 1 / 4, 1 / 2, 3 / 4, 7 / 8, 15 / 16], SIDE = 24, W = SEES.length * SIDE, H = SIDE, steady = new Steadied(W, H), lots = numbers(W, H);
  /** For each share: how much of the light that is due is there, and how much of a grid is left in it. `k`: which of the numbers decides. Behind an upright edge it is the first, behind a level one the second. */
  const look = (k: number, is: readonly number[]): { light: number; grid: number }[] => {
    steady.start(is); const light = SEES.map(() => [] as number[]), grid = SEES.map(() => [] as number[]);
    for (let f = 0; f < ROUND * 1.5; f++) {
      const out = steady.next((i) => (lots[(f % ROUND) * W * H + i][k] < SEES[Math.floor((i % W) / SIDE)] ? LIT : DARK)); if (f < ROUND / 2 || f % 3) continue;
      SEES.forEach((_, s) => { const all: number[] = [], soft: number[] = []; for (let y = 4; y < SIDE - 4; y++) for (let x = 4; x < SIDE - 4; x++) { all.push(out[(y * W + s * SIDE + x) * 4]); soft.push(eased(out, W, s * SIDE + x, y)); } const m = mean(all); light[s].push(m); grid[s].push(rms(soft.map((v) => v - m)) / m); });
    }
    return SEES.map((p, s) => ({ light: (mean(light[s]) - DARK) / (release(press(DARK) + p * (press(LIT) - press(DARK))) - DARK), grid: rms(grid[s]) }));
  };
  it("has the light that is due and no grid of dots in it, where before it was forgotten between two lit looks", () => {
    const told: string[] = [];
    for (const k of [0, 1]) {
      // Sunny ground does not ask further off, so it shows what a window of three by three alone makes of the same looks.
      const now = look(k, GROUND), alone = look(k, SUNNY), row = (name: string, of: (typeof now)[number][]): string => `number ${k}, ${name}: light ${of.map((v) => v.light.toFixed(2)).join(" ")} | grid ${of.map((v) => v.grid.toFixed(3)).join(" ")}`;
      told.push(row("three by three", alone), row("as it is       ", now));
      now.forEach(({ light, grid }, s) => { const p = SEES[s], at = `${told.at(-1)}, seeing ${p}`; if (p >= 1 / 16) { expect(light, at).toBeGreaterThan(0.9); expect(light, at).toBeLessThan(1.04); expect(grid, at).toBeLessThan(0.07); } else expect(light / alone[s].light, at).toBeGreaterThan(3); });
      for (const s of [1, 2, 3]) { expect(now[s].grid / alone[s].grid, told.at(-1)).toBeLessThan(0.6); expect(alone[s].light, told.at(-1)).toBeLessThan(0.75); }
    }
    console.info(told.join("\n"));
  }, 120_000);
  it("has a lit pixel among those it asks in every picture, if it sees a fourteenth", () => {
    const near = [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((x) => [x, y])), all = [...near, ...FURTHER], widest = (of: readonly (readonly number[])[], k: number, turn: number, x: number, y: number): number => { const s = of.map(([u, v]) => lots[turn * W * H + (y + v) * W + x + u][k]).sort((a, b) => a - b); return s.reduce((most, v, i) => Math.max(most, i ? v - s[i - 1] : v + 1 - s[s.length - 1]), 0); };
    for (const k of [0, 1]) for (const turn of [0, 21, 63]) for (const [x, y] of [[4, 4], [97, 12], [230, 18]]) { expect(widest(all, k, turn, x, y)).toBeLessThan(1 / 13.8); expect(widest(near, k, turn, x, y)).toBeGreaterThan(0.13); }
  });
});

it("the edge of a doorway's light comes out as soft and as light as it is, with a torch, its rays and its walls", () => {
  // Two rooms in the rock with an open doorway between them, a torch in the far one, and a patch of floor in the near one across the edge of its light. One place a pixel.
  const Y = 70, W = 72, H = 16, SIZE = W * H, world = new Boxes(110).fill([-3, Y, 0], [3, Y + 3, 6], 0).fill([-1, Y, -5], [1, Y + 2, -2], 0).fill([0, Y, -1], [0, Y + 1, -1], 0); world.put(0, Y + 1, -5, "torch", V_WALL | 2);
  const r = new Rig(world, [0.5, Y + 1.7, 5.5], MIDNIGHT).run(10); r.volume.share.value = 1; const steady = new Steadied(W, H), lots = numbers(W, H), n: P3 = [0, 1, 0], place = (i: number): P3 => [-0.33 + (i % W) * 0.0025, Y, 2 + Math.floor(i / W) * 0.0025];
  const lamp = r.ask((p, n) => { const sum = vec3(0).toVar(); r.volume.lamps(p.xyz, n.xyz, float(0), float(0.5), vec3(0), (dir, light) => { sum.addAssign(light.mul(max(dot(n.xyz, dir), 0))); }, vec3(p.w, n.w, 0.5)); return vec4(sum, 1); });
  const TRUE = 89, FRAMES = ROUND + 24, due = lamp(...list(SIZE * TRUE, (q): Asked => { const k = q % TRUE; return { p: place(Math.floor(q / TRUE)), n, w: (k + 0.5) / TRUE, v: part((k * 55 + 0.5) / TRUE) }; })).map((c) => c[0]), top = Math.max(...due), show = (v: number): number => DARK + (v / top) * (LIT - DARK);
  const seen = lamp(...list(SIZE * ROUND, (q): Asked => ({ p: place(q % SIZE), n, w: lots[q][0], v: lots[q][1] }))).map((c) => show(c[0]));
  const share = list(SIZE, (i) => mean(due.slice(i * TRUE, (i + 1) * TRUE).map((v) => (v > top * 0.05 ? 1 : 0)))), wish = list(SIZE, (i) => release(mean(due.slice(i * TRUE, (i + 1) * TRUE).map((v) => press(show(v))))));
  const rim = list(SIZE, (i) => i).filter((i) => share[i] > 0.03 && share[i] < 0.13 && i % W > 1 && i % W < W - 2 && i >= W * 2 && i < SIZE - W * 2); expect(rim.length).toBeGreaterThan(60);
  const play = (is: readonly number[]): { light: number; off: number } => { steady.start(is); const light: number[] = [], off: number[] = []; for (let f = 0; f < FRAMES; f++) { const out = steady.next((i) => seen[(f % ROUND) * SIZE + i]); if (f < 24) continue; light.push(mean(rim.map((i) => out[i * 4] - DARK))); off.push(rms(rim.map((i) => (eased(out, W, i % W, Math.floor(i / W)) - wish[i]) / wish[i]))); } return { light: mean(light) / mean(rim.map((i) => wish[i] - DARK)), off: rms(off) }; };
  const now = play(GROUND), alone = play(SUNNY), told = `where the shade begins, of what is due: light ${alone.light.toFixed(2)} by three by three alone, ${now.light.toFixed(2)} as it is; off by ${alone.off.toFixed(3)} and ${now.off.toFixed(3)}`; console.info(told);
  expect(now.light, told).toBeGreaterThan(0.85); expect(now.light, told).toBeLessThan(1.1); expect(alone.light, told).toBeLessThan(0.6); expect(now.off / alone.off, told).toBeLessThan(0.6);
}, 120_000);

describe("light that changes on ground that stands still", () => {
  const W = 160, H = 12, steady = new Steadied(W, H), at = (out: Float32Array, x: number): number => mean(list(H - 6, (y) => out[((y + 3) * W + x) * 4]));
  it.each([1, 2, 5, 11])("a shadow that walks by at %i pixels a picture is dark at once but for a faint rim that is gone in a few pictures, and leaves nothing behind it", (pace) => {
    // A guest before a torch: a strip of shade over a lit floor, soft over two pixels on either side. It goes to the right, so its right side is where the shade is new.
    const WIDE = 40, shade = (x: number, from: number): number => LIT - (LIT - DARK) * Math.min(1, Math.max(0, Math.min(x - from, from + WIDE - x) / 2)); let front = 0; steady.start(); for (let f = 0; f < 30; f++) steady.next(() => LIT);
    for (let f = 0; f * pace < W + WIDE; f++) {
      const from = f * pace - WIDE, out = steady.next((i) => shade(i % W, from));
      for (let x = 4; x < W - 4; x++) {
        // A tenth where the front was a moment ago, and a quarter less with each picture since. On the floor behind it, nothing.
        const into = from + WIDE - x, behind = from - x, off = Math.abs(at(out, x) - shade(x, from)) / (LIT - DARK), told = `picture ${f}, ${into} into the shade, ${behind} behind it`;
        if (into >= 6 && into <= WIDE - 6) expect(off, told).toBeLessThan(0.01 + 0.1 * 0.75 ** Math.max(0, (into - 6) / pace - 1)); else if (behind > 6 || into < -4) expect(off, told).toBeLessThan(0.01);
        // The three pixels before that still have the lit floor among those they ask.
        else if (into >= 3 && into < 6) front = Math.max(front, off);
      }
    }
    console.info(`${pace} pixels a picture: the front is lighter by ${front.toFixed(3)} at the most`); expect(front).toBeLessThan(0.3);
  });
  it("lets go of the faintest lamp within a fifth of a second as well", () => {
    // So little light that all of it could be a rare look at a brighter flame.
    steady.start(); for (let f = 0; f < 40; f++) steady.next(() => DARK + 0.03); let out: Float32Array = new Float32Array(0); for (let f = 0; f < 12; f++) out = steady.next(() => DARK); expect((at(out, 80) - DARK) / 0.03).toBeLessThan(0.08);
  });
  it("lets go of a colour at once, also where what comes instead is just as light", () => {
    // A red block by torchlight is broken, with grey stone behind it.
    steady.start(); for (let f = 0; f < 40; f++) steady.next(() => [0.5, 0.1, 0.1]); const out = steady.next(() => 0.2), i = (6 * W + 80) * 4; expect(Math.abs(out[i] - out[i + 1])).toBeLessThan(0.01);
  });
  /** How much is left, one picture later, of a little light that this picture knows nothing of. */
  const left = (is: readonly number[], how: Parameters<Steadied["start"]>[1] = {}, turn = 0): number => { steady.start(is, how); for (let f = 0; f < 40; f++) steady.next(() => DARK + 0.03); steady.turn(turn); return (at(steady.next(() => DARK), 80) - DARK) / 0.03; };
  it("asks further off for still ground under a roof at any hour and everywhere by night, also where the moon is all the light that a pixel has", () => {
    for (const [name, is, how] of [["under a roof by day", GROUND, {}], ["under a roof by night", GROUND, { night: 1 }], ["in the open by night", GROUND, { night: 1, open: 1 }], ["by moonlight", SUNNY, { night: 1, open: 1 }]] as const) expect(left(is, how), name).toBeGreaterThan(0.6);
  });
  it("asks further off for nothing else: not in the open by day, for a patch of sun, a body, the sky, what lies under water, or while the camera turns", () => {
    for (const [name, is, how] of [["in the open by day", GROUND, { open: 1 }], ["sun", SUNNY, {}], ["body", BODY, {}], ["sky", SKY, {}], ["under water", GROUND, { under: true }]] as const) expect(left(is, how), name).toBeLessThan(0.05);
    expect(left(GROUND, {}, 2), "turning").toBeLessThan(0.05); expect(left(GROUND, {}, 0.1), "all but still").toBeGreaterThan(0.6);
  });
});
