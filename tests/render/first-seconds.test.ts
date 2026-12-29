/** The start of play: other styles warm up in spare time only, and nothing is built twice or drawn for nobody. */
import * as THREE from "three/webgpu";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrameView, StyleId } from "../../src/contract";
import { Compositor, turnedAt } from "../../src/render/core/compositor";
import { Drops } from "../../src/render/core/drops";
import { Breather, compileObjects, distinctDrawables } from "../../src/render/core/warmup";
import { WorkClock } from "../../src/render/core/work-clock";
import type { RenderContext, StyleRenderer } from "../../src/render/types";
import { shaderText } from "./shader-text";

const material = new THREE.NodeMaterial();

describe("warm-up breathes with the frames", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }); });
  afterEach(() => { vi.useRealTimers(); });
  /** Runs frames of 60 a second with this much time to spare; every piece of work takes `piece` ms. Returns the frames that got one. */
  const run = async (b: Breather, frames: number, spare: number, piece: number, lanes = 8): Promise<number[]> => {
    const at: number[] = []; let frame = 0, on = true;
    for (let i = 0; i < lanes; i++) void (async () => { while (on) { await b.breathe(); if (!on) return; at.push(frame); spend(piece); } })();
    for (; frame < frames; frame++) { b.frameDone(spare); await Promise.resolve(); await Promise.resolve(); await vi.advanceTimersByTimeAsync(1000 / 60); }
    on = false;
    return at;
  };
  /** Time that passes inside a piece of work, without letting any timer in. */
  let extra = 0;
  const spend = (ms: number): void => { extra += ms; };
  beforeEach(() => { extra = 0; const real = performance.now.bind(performance); vi.spyOn(performance, "now").mockImplementation(() => real() + extra); });

  it("hands out one piece at a time, although eight wait", async () => {
    const b = new Breather(); b.frameDone(10);
    const at = await run(b, 60, 10, 2);
    expect(at.length).toBeGreaterThan(8);
    expect(new Set(at).size).toBe(at.length);
  });
  it("rests after a long piece, so late pictures never come in a row", async () => {
    const b = new Breather(); b.frameDone(10);
    const at = await run(b, 120, 10, 40);
    expect(at.length).toBeGreaterThan(5);
    for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(4);
  });
  it("leaves busy frames alone but for one piece in half a second, so the styles still become ready", async () => {
    const b = new Breather(); b.frameDone(0);
    const at = await run(b, 300, 0, 5);
    expect(at.length).toBeGreaterThanOrEqual(6);
    expect(at.length).toBeLessThanOrEqual(11);
  });
  it("hardly rests when the player waits for the style", async () => {
    const calm = new Breather(), hurried = new Breather(); hurried.hurry = true;
    calm.frameDone(10); const a = await run(calm, 60, 10, 30);
    hurried.frameDone(10); const b = await run(hurried, 60, 10, 30);
    expect(b.length).toBeGreaterThan(a.length * 1.5);
  });
  it("shares spare frame time between short jobs only while a player is waiting", async () => {
    const b = new Breather(); b.hurry = true; b.frameDone(10);
    const at = await run(b, 12, 10, 1);
    const counts = [...new Set(at)].map((frame) => at.filter((f) => f === frame).length);
    expect(Math.max(...counts)).toBeGreaterThan(1);
    expect(Math.max(...counts)).toBeLessThanOrEqual(5);
    const busy = new Breather(); busy.hurry = true; busy.frameDone(0);
    const slow = await run(busy, 60, 0, 1);
    expect(new Set(slow).size).toBe(slow.length);
    expect(slow.length).toBeGreaterThan(8);
  });
  it("does not wait for pictures nobody sees", async () => {
    const b = new Breather(); let done = 0;
    void b.breathe().then(() => done++);
    await vi.advanceTimersByTimeAsync(1); expect(done).toBe(1);
    b.frameDone(0);                                          // a last picture, then the page is hidden
    for (let i = 0; i < 8; i++) void b.breathe().then(() => done++);
    await vi.advanceTimersByTimeAsync(600); expect(done).toBe(9);
  });
  it("does not drain a whole look after one slow shader link", async () => {
    const b = new Breather();
    b.hurry = true;
    b.frameDone(10);
    let done = 0;
    for (let i = 0; i < 40; i++) void b.breathe().then(() => done++);
    // The driver missed a quarter second. A frame can now arrive at any time.
    spend(310);
    await vi.advanceTimersByTimeAsync(251);
    expect(done).toBe(1);
    expect(b.quiet).toBe(false);
    b.frameDone(0);
    await vi.advanceTimersByTimeAsync(24);
    expect(done).toBe(1);
    // A stopped renderer still completes all its work.
    await vi.advanceTimersByTimeAsync(1000);
    expect(done).toBe(40);
  });
  it("says which frames it has disturbed", async () => {
    const b = new Breather(); b.frameDone(10); expect(b.quiet).toBe(true);
    void b.breathe(); b.frameDone(10); expect(b.quiet).toBe(false);
    for (let i = 0; i < 3; i++) b.frameDone(10);
    expect(b.quiet).toBe(true);
  });
});

it("shares shadow work across repeated crops and limbs without losing a casting copy or a different layout", () => {
  const material = new THREE.MeshBasicMaterial(), patch = new THREE.BoxGeometry();
  const still = new THREE.Mesh(patch, material), moves = still.clone(), more = still.clone(), second = moves.clone();
  moves.layers.enable(1); second.layers.enable(1);
  const extra = new THREE.Mesh(patch.clone().toNonIndexed(), material);
  expect(distinctDrawables([still, moves, more, second, extra])).toEqual([still, extra]);
  const scene = new THREE.Scene();
  scene.add(still, moves, more, second, extra);
  const groups = distinctDrawables(scene, (o) => String(o.layers.isEnabled(1)));
  expect(groups).toEqual([still, moves, extra]);
});

describe("the loading meter follows completed pipelines", () => {
  function start(count: number) {
    const objects = Array.from({ length: count }, () => new THREE.Mesh());
    const pending: { finish: () => void; fail: (error: Error) => void }[] = [];
    const progress: number[] = [];
    const renderer = {
      depth: true, getRenderTarget: () => null, setRenderTarget: () => {},
      compileAsync: () => new Promise<void>((finish, fail) => pending.push({ finish, fail })),
    };
    const ready = compileObjects(renderer as never, objects, null, new THREE.PerspectiveCamera(), null,
      () => Promise.resolve(), 2, null, (fraction) => progress.push(fraction));
    return { ready, pending, progress };
  }
  it("counts each completion once even when the first one finishes last", async () => {
    const { ready, pending, progress } = start(3);
    await Promise.resolve();
    expect(pending).toHaveLength(2);
    expect(progress).toEqual([]);
    pending[1].finish();
    await Promise.resolve(); await Promise.resolve();
    expect(progress).toEqual([1 / 3]);
    pending[2].finish(); pending[0].finish();
    await ready;
    expect(progress).toEqual([1 / 3, 2 / 3, 1]);
    const empty = start(0);
    await empty.ready;
    expect(empty.progress).toEqual([1]);
  });
  it("joins active compilers and stops the queue before releasing a failed style", async () => {
    const { ready, pending, progress } = start(4);
    let released = false;
    const settled = ready.finally(() => { released = true; });
    const failure = expect(settled).rejects.toThrow("no pipeline");
    await Promise.resolve();
    pending[0].fail(new Error("no pipeline"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(released).toBe(false);
    pending[1].finish();
    await failure;
    expect(pending).toHaveLength(2);
    expect(progress).toEqual([]);
    expect(released).toBe(true);
  });
});

it("a style is compiled inside its own scene, with its fog and its lights, and the scene is whole again at once", async () => {
  const scene = new THREE.Scene(), mesh = new THREE.Mesh(new THREE.BufferGeometry(), material), child = new THREE.Mesh(), group = new THREE.Group(), sun = new THREE.DirectionalLight(), dark = new THREE.PointLight();
  dark.visible = false; mesh.visible = false; mesh.add(child); group.add(mesh); scene.add(group, sun, dark); scene.fogNode = {} as never;
  const seen: unknown[][] = [];
  const renderer = {
    depth: true, target: null, getRenderTarget() { return this.target; }, setRenderTarget(t: null) { this.target = t; },
    compileAsync(what: THREE.Scene) { seen.push([what, [...what.children], mesh.children.length, mesh.visible, (what as { fogNode?: unknown }).fogNode]); return Promise.resolve(); },
  };
  await compileObjects(renderer as never, [mesh], scene, new THREE.PerspectiveCamera(), null, () => Promise.resolve(), 1);
  expect(seen).toEqual([[scene, [mesh, sun], 0, true, scene.fogNode]]);
  expect(scene.children).toEqual([group, sun, dark]);
  expect(mesh.children).toEqual([child]);
  expect(mesh.visible).toBe(false);
  expect(mesh.parent).toBe(group);
});

describe("the wipe", () => {
  it("has turned every tile at the end and none at the start, whatever chance gives and however wide the screen is", () => {
    for (const across of [26, 30, 48]) for (const down of [4, 14, 60]) for (const chance of [0, 1]) for (const row of [0, down - 1]) {
      expect(turnedAt(1, across - 1, row, across, down, chance)).toBe(1);
      expect(turnedAt(0, 0, row, across, down, chance)).toBe(0);
    }
  });
  it("shows no light beside a tile that lies flat, on screens an odd number of pixels wide too", () => {
    for (const webgl of [false, true]) {
      const c = new Compositor(), { object } = c.warmObject(), text = shaderText((object as THREE.Mesh).material as THREE.Material, webgl, false).fragment.replace(/\s/g, "");
      // The middle pixel of such a screen lies on the edge of a tile, so the edge alone must not be enough: it has to turn too.
      expect(text).toMatch(/step\(0\.5,\(?abs\([^;]*step\(0\.002,/);
      c.dispose();
    }
  });
  it("is not worked out at rest: everything about it stands in a branch that only a switch takes", () => {
    for (const webgl of [false, true]) {
      const c = new Compositor(), { object } = c.warmObject(), text = shaderText((object as THREE.Mesh).material as THREE.Material, webgl, false).fragment;
      const main = text.slice(text.lastIndexOf("main")), from = main.search(/if \( ?\(? ?[\w.]+ < 1\.0/);
      expect(from).toBeGreaterThan(0);
      let depth = 0, to = main.indexOf("{", from);
      do { if (main[to] === "{") depth++; else if (main[to] === "}") depth--; to++; } while (depth);
      const inside = main.slice(from, to), outside = main.slice(0, from) + main.slice(to);
      for (const work of ["cos(", "sin(", "exp("]) { expect(inside.replace(/ /g, "")).toContain(work); expect(outside.replace(/ /g, "")).not.toContain(work); }
      c.dispose();
    }
  });
});

describe("the plain drops", () => {
  const frame = (time: number, drops = 1) => ({ time, drops: Array.from({ length: drops }, (_, id) => ({ id, item: "turf", x: 0, y: 40, z: 0, age: 1 })) }) as unknown as FrameView;
  const styleOf = (id: StyleId) => ({ id, objectMaterial: () => material }) as unknown as StyleRenderer;
  it("cost nothing once something else draws the items", () => {
    const drops = new Drops(), root = new THREE.Group(); let asked = 0;
    drops.attach(styleOf("pixel"), root, { lightAt: () => { asked++; return new THREE.Vector4(); } } as unknown as RenderContext);
    drops.update("pixel", frame(1)); expect(asked).toBe(1);
    drops.enabled = false;
    drops.update("pixel", frame(2)); drops.update("pixel", frame(3));
    expect(asked).toBe(1);
    expect(root.children.every((m) => !m.visible)).toBe(true);
  });
  it("build no shader for a style that comes after that", () => {
    const drops = new Drops(), root = new THREE.Group(); let built = 0;
    drops.enabled = false;
    drops.attach({ id: "toon", objectMaterial: () => { built++; return material; } } as unknown as StyleRenderer, root, {} as RenderContext);
    drops.update("toon", frame(1));
    expect(built).toBe(0); expect(root.children).toHaveLength(0);
  });
});

it("a picture is timed until the graphics card is done, one in ten, and never two at once", async () => {
  const told: number[] = [], waiting: (() => void)[] = [], clock = new WorkClock(() => new Promise<void>((done) => waiting.push(done)), (ms) => told.push(ms));
  for (let i = 0; i < 40; i++) clock.drawn(performance.now() - 5);
  expect(waiting).toHaveLength(1);
  waiting[0](); await Promise.resolve(); await Promise.resolve();
  expect(told).toHaveLength(1); expect(told[0]).toBeGreaterThanOrEqual(5);
  for (let i = 0; i < 10; i++) clock.drawn(performance.now());
  expect(waiting).toHaveLength(2);
  // The device is lost: no answer ever comes. The next one is asked all the same, and a late answer counts for nothing.
  const now = vi.spyOn(performance, "now").mockReturnValue(performance.now() + 3000);
  for (let i = 0; i < 10; i++) clock.drawn(performance.now());
  expect(waiting).toHaveLength(3);
  waiting[1](); await Promise.resolve(); await Promise.resolve();
  expect(told).toHaveLength(1);
  now.mockRestore();
});
