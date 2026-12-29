/** The far landscape in Real. Exercise the worker and run the actual GPU walk on the CPU. */
import * as THREE from "three/webgpu";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Layout, newColumn } from "../../src/world/gen/layout";
import { Relief } from "../../src/world/gen/relief";
import { farPalette } from "../../src/render/styles/real/far-tones";
import { Ridges, traceRidges } from "../../src/render/styles/real/ridges";
import { LIMIT, SAMPLES, SIDE, SPACING, Surveyor, upper, type Outlook, type Survey } from "../../src/render/styles/real/survey";
import { Fn, instanceIndex, storage, vec2, vec4, type N } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import { skyOn } from "./real-sky";
import { CpuCompute } from "./wgsl-run";

it("meets the world generator at the points the survey visits", () => {
  const col = newColumn();
  for (const seed of [7, 42, 312478]) {
    const layout = new Layout(seed);
    for (const [x, z] of [[-1024, 328], [0, 0], [112, -600], [632, 568]]) {
      const ground = new Relief(layout, x, z, 64);
      for (let i = x; i < x + 64; i += SPACING) for (let j = z; j < z + 64; j += SPACING) {
        expect(upper(seed, i, j, layout.column(i, j, col))).toBe(ground.at(i, j).top);
      }
    }
  }
});

it("keeps a hill in place while scrolling and after the worker transfers its buffers", () => {
  const s = new Surveyor(7, farPalette()), a = s.chart(0, 0);
  const b = structuredClone(a, { transfer: [a.heights.buffer, a.colors.buffer, a.shade.buffer, a.normals.buffer] });
  const c = s.chart(8 * SPACING, -8 * SPACING);
  for (let y = 28; y < SIDE - 30; y += 6) for (let x = 28; x < SIDE - 30; x += 4) {
    const i = 4 * (x + y * SIDE), j = 4 * (x - 8 + (y + 8) * SIDE);
    for (const key of ["heights", "colors", "shade", "normals"] as const) {
      expect(c[key].subarray(j, j + 4)).toEqual(b[key].subarray(i, i + 4));
    }
    expect(b.heights[i + 1]).toBe(b.heights[i + 4]);
    expect(b.heights[i + 2]).toBe(b.heights[i + SIDE * 4]);
    expect(b.heights[i + 3]).toBe(b.heights[i + SIDE * 4 + 4]);
  }
}, 15000);

function shoot(heights: Uint8Array, rays: number[][]): number[][] {
  const heightsMap = new THREE.DataTexture(heights, SIDE, SIDE); heightsMap.needsUpdate = true;
  const points = new Float32Array(64 * 8), out = new Float32Array(64 * 4);
  rays.forEach((r, i) => points.set(r, i * 8));
  const input = storage(new THREE.StorageBufferAttribute(points, 4), "vec4", 128).toReadOnly();
  const results = storage(new THREE.StorageBufferAttribute(out, 4), "vec4", 64);
  const run = (Fn(() => {
    const eye = input.element(instanceIndex.mul(2)).xyz.toVar(), ray = input.element(instanceIndex.mul(2).add(1)).xyz.toVar();
    const { world, wall, hit } = traceRidges(eye, ray, vec2(-LIMIT), heightsMap);
    results.element(instanceIndex).assign(vec4(world.x, world.z, wall.x.add(wall.y), hit));
  })() as N).compute(64) as THREE.ComputeNode;
  const cpu = new CpuCompute(); cpu.strict = true; cpu.compute(run, rays.length);
  heightsMap.dispose(); run.dispose();
  return rays.map((_, i) => [...out.subarray(4 * i, 4 * i + 4)]);
}

it("crosses diagonals and shallow rays without reading past the map", () => {
  const cells = new Uint8Array(SAMPLES * 4).fill(40);
  const [a, b, c, d, e] = shoot(cells, [
    [0, 90, 0, 0, 1, -0.1, 0],
    [0, 100, 0, 0, 0, -0.2, -1],
    [0, 90, 0, 0, -1, -0.1, 1],
    [96, 41, -96, 0, 1, -0.001, 0],
    [-96, 41, 96, 0, -1, 0, 1],
  ]);
  expect(a[3]).toBe(1); expect(a[0]).toBeCloseTo(500); expect(a[2]).toBe(0);
  expect(b[3]).toBe(1); expect(b[1]).toBeCloseTo(-300);
  expect(c[3]).toBe(1); expect(c[0]).toBeCloseTo(-500); expect(c[1]).toBeCloseTo(500);
  expect(d[3]).toBe(0); expect(e[3]).toBe(0);
});

it.each(["x", "z"])("finds both sides of a thin wall along %s in all four quadrants", (axis) => {
  const cells = new Uint8Array(SAMPLES * 4).fill(40);
  const wall = (LIMIT + 240) / SPACING;
  for (let i = 0; i < SIDE; i++) {
    const at = 4 * (axis === "x" ? i * SIDE + wall : wall * SIDE + i);
    cells.fill(70, at, at + 4);
  }
  const from = (start: number, along: number, across: number) =>
    axis === "x" ? [start, 59, 0, 0, along, 0, across] : [0, 59, start, 0, across, 0, along];
  const [a, b, c, d, sky] = shoot(cells, [
    from(0, 1, 0.2), from(600, -1, -0.2),
    from(0, 1, -0.2), from(600, -1, 0.2),
    [0, 80, 0, 0, 1, 0.1, 0],
  ]);
  for (const ray of [a, c]) {
    expect(ray[axis === "x" ? 0 : 1]).toBeCloseTo(240); expect(ray.slice(2)).toEqual([-1, 1]);
  }
  for (const ray of [b, d]) {
    expect(ray[axis === "x" ? 0 : 1]).toBeCloseTo(248); expect(ray.slice(2)).toEqual([1, 1]);
  }
  expect(sky[3]).toBe(0);
});

describe("the horizon over a session", () => {
  /** Stands in for the worker, and answers or breaks when it is told to. */
  class Hand {
    static all: Hand[] = []; static refuse = false; static tries = 0;
    onmessage?: (e: { data: Survey }) => void; onerror?: () => void; onmessageerror?: () => void;
    readonly asked: Outlook[] = []; ended = false;
    constructor() { Hand.tries++; if (Hand.refuse) throw new Error("no workers here"); Hand.all.push(this); }
    postMessage(where: Outlook): void { this.asked.push(where); }
    terminate(): void { this.ended = true; }
    answer(): void { const buffer = (): Uint8Array => new Uint8Array(SAMPLES * 4); this.onmessage!({ data: { ...this.asked.at(-1)!, heights: buffer(), normals: buffer(), colors: buffer(), shade: buffer() } }); }
  }
  const world = { seed: 7, generator: {} }, camera = new THREE.PerspectiveCamera(), sky = skyOn(new THREE.DataTexture(new Uint8Array(4), 1, 1)), STRIDE = 8 * SPACING, DT = 1 / 60;
  let ridges: Ridges;
  const strength = (): number => (ridges as unknown as { strength: { value: number } }).strength.value;
  /** Plays on for so many seconds, `open` to the sky, and returns how strong the mountains were in each frame. */
  const play = (seconds: number, open = 1): number[] => Array.from({ length: Math.ceil(seconds / DT) }, () => { ridges.update(camera, 1920, 1080, open, DT); return strength(); });
  beforeEach(() => { Hand.all = []; Hand.refuse = false; Hand.tries = 0; vi.stubGlobal("Worker", Hand); camera.position.set(0, 90, 0); ridges = new Ridges({ world } as never, sky, new View()); });
  afterEach(() => { ridges.dispose(); vi.unstubAllGlobals(); });

  it("fades in when the first survey is there, and holds no picture of its own", () => {
    expect(play(0.5).every((s) => s === 0)).toBe(true); expect(ridges.shown).toBe(false);
    Hand.all[0].answer(); const rise = play(0.5);
    expect(rise[0]).toBeGreaterThan(0); expect(rise[0]).toBeLessThan(0.1); expect(rise.at(-1)).toBe(1); expect(ridges.shown).toBe(true);
    expect(ridges.size.value.toArray()).toEqual([1306, 735]); expect(Object.values(ridges).some((v) => v instanceof THREE.RenderTarget)).toBe(false);
  });

  it("stays when its worker breaks, and asks a new one a little later, each time after a longer wait", () => {
    play(DT); Hand.all[0].answer(); play(0.5);
    camera.position.x = STRIDE; play(DT); expect(Hand.all[0].asked).toHaveLength(2);
    Hand.all[0].onerror!(); expect(Hand.all[0].ended).toBe(true);
    // The survey on show still reaches as far as it has to.
    expect(play(1.9).every((s) => s === 1)).toBe(true); expect(Hand.all).toHaveLength(1);
    play(0.2); expect(Hand.all).toHaveLength(2);
    Hand.all[1].onmessageerror!(); play(3.9); expect(Hand.all).toHaveLength(2); play(0.2); expect(Hand.all).toHaveLength(3);
    // A word from a worker that is gone counts for nothing.
    Hand.all[1].onerror!(); expect(Hand.all[2].ended).toBe(false);
    Hand.all[2].answer(); expect(play(0.1).every((s) => s === 1)).toBe(true);
    // One that worked in between makes the wait short again.
    camera.position.x = STRIDE * 2; play(DT); Hand.all[2].onerror!(); play(2.1); expect(Hand.all).toHaveLength(4);
  });

  it("keeps trying once a minute where workers cannot start at all, and throws nothing", () => {
    // At once, then after 2, 4, 8, 16, 32 and 60 seconds.
    Hand.refuse = true; play(180); expect(Hand.tries).toBe(7); Hand.refuse = false; play(61); expect(Hand.all).toHaveLength(1);
    Hand.all[0].answer(); expect(play(0.5).at(-1)).toBe(1);
  });

  it("fades out on a lower tier, ends its worker and asks for nothing more, and comes back without a new survey", () => {
    play(DT); Hand.all[0].answer(); play(0.5);
    ridges.enabled = false; expect(Hand.all[0].ended).toBe(true);
    const fall = play(0.5); expect(fall[0]).toBeGreaterThan(0.9); expect(fall.every((s, i) => !i || s <= fall[i - 1])).toBe(true); expect(fall.at(-1)).toBe(0); expect(ridges.shown).toBe(false);
    camera.position.x = STRIDE; play(5); expect(Hand.all).toHaveLength(1);
    camera.position.x = 0; ridges.enabled = true; const rise = play(0.5); expect(rise[0]).toBeLessThan(0.1); expect(rise.at(-1)).toBe(1); expect(Hand.all).toHaveLength(1);
  });

  it("shows no last glimpse of itself when the tier fell inside the ground or behind another style", () => {
    play(DT); Hand.all[0].answer(); play(0.5);
    play(DT, 0); ridges.enabled = false; play(DT, 0); expect(play(0.2).every((s) => s === 0)).toBe(true);
    ridges.enabled = true; play(0.5); ridges.sleep(); ridges.enabled = false; expect(play(0.2).every((s) => s === 0)).toBe(true);
  });

  it("is there at once after another style, unless one has gone too far or to another world", () => {
    play(DT); Hand.all[0].answer(); play(0.5);
    ridges.sleep(); expect(Hand.all[0].ended).toBe(true); expect(ridges.shown).toBe(false);
    expect(play(DT)[0]).toBe(1); expect(Hand.all).toHaveLength(1);
    ridges.sleep(); camera.position.x = STRIDE * 2; expect(play(DT)[0]).toBe(0); expect(Hand.all).toHaveLength(2);
    camera.position.x = 0; ridges.sleep(); world.seed = 8; try { expect(play(DT)[0]).toBe(0); } finally { world.seed = 7; }
  });
});
