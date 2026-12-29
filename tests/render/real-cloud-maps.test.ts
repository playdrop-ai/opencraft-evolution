import { afterEach, expect, it } from "vitest";
import { DataTexture, Texture, Vector3, type RenderTarget, type Vector2 } from "three/webgpu";
import type { FrameView, WorldView } from "../../src/contract";
import { profileFor } from "../../src/render/core/quality";
import { skyAt } from "../../src/render/core/sky-clock";
import { skyRule } from "../../src/render/core/sky-rule";
import { createRealStyle } from "../../src/render/styles/real";
import { CloudMaps } from "../../src/render/styles/real/clouds";
import type { RenderContext } from "../../src/render/types";
import { skyOn } from "./real-sky";

/** The maps with a graphics card that only counts: `tiles`, and `repaints` of a whole sky in one frame. */
function stage(light: Vector3) {
  let target: RenderTarget | null = null;
  const count = { tiles: 0, repaints: 0 };
  const ctx = {
    caps: { backend: "webgpu" }, quality: profileFor("high", false),
    renderer: {
      domElement: { width: 1920, height: 1080 }, autoClear: true,
      getRenderTarget: () => target,
      setRenderTarget: (t: RenderTarget | null) => { target = t; },
      render: () => {
        if (!target) throw new Error("missing sky target");
        if (target.viewport.z === target.width) { count.repaints++; return; }
        count.tiles++;
        expect(visible()).not.toContain(target.texture);
      },
    },
  } as unknown as RenderContext;
  const noise = new Texture(), sky = new CloudMaps(ctx, noise, light, () => { throw new Error("no shader needed"); });
  const state = sky as unknown as { seen: { value: Texture }[]; melt: { value: number }; moved: { value: Vector2 }[]; maps: RenderTarget[]; suns: Vector3[]; before: number; shown: number };
  const visible = () => state.seen.flatMap(({ value }, i) => (i === 1 ? state.melt.value > 0 : state.melt.value < 1) ? [value] : []);
  /** One frame. Returns the tiles it took. */
  const frame = (jump = false, paused = false): number => { const start = count.tiles; sky.update(jump, paused); expect(target).toBeNull(); return count.tiles - start; };
  return { sky, state, count, visible, frame, dispose: () => { sky.dispose(); noise.dispose(); } };
}
const calm = { dayPhase: 0.25, daylight: 1 };
afterEach(() => { skyRule.setWorld(null); skyRule.update({ time: 0, ...calm }); });

it("never paints into a visible sky, including after a switch or a sudden change of hour", () => {
  const light = new Vector3(0, 1, 0), { sky, state, count, visible, frame, dispose } = stage(light);
  const advance = (frames: number) => {
    let blending = 0;
    for (let i = 0; i < frames; i++) {
      const tiles = frame();
      expect(tiles).toBeLessThanOrEqual(1);
      if (visible().length > 1) { expect(tiles).toBe(0); blending++; }
    }
    return blending;
  };
  try {
    frame();
    expect(state.maps).toHaveLength(2);
    const start = visible()[0];
    expect(count.repaints).toBe(1);
    expect(advance(266)).toBeGreaterThan(30);
    expect(visible()).not.toContain(start);
    expect(advance(210)).toBeGreaterThan(0);
    sky.trim();
    expect(state.maps.filter((t) => t.width === 1)).toHaveLength(1);
    frame();
    expect(state.maps.every((t) => t.width === sky.size)).toBe(true);
    expect(advance(330)).toBeGreaterThan(30);
    expect(count.repaints).toBe(1);
    light.set(0, 0, -1);
    frame(true);
    expect(count.repaints).toBe(2);
    expect(visible()).toHaveLength(1);
  } finally { dispose(); }
});

it.each([60, 30])("goes through dusk and dawn without a repaint at %i pictures a second, and is lit anew before the new light has come up", (hz) => {
  const noise = new DataTexture(new Uint8Array(4), 1, 1), real = skyOn(noise), DAY = 1200;
  // The clouds change sides where the true sun stands at a tenth under the horizon.
  const turn = Math.asin(0.1 * Math.hypot(1, 0.36)) / (Math.PI * 2);
  try {
    // The turn can come at any point of the round: while a tile is due, or while two maps melt together.
    for (const at of [0.5 + turn, 1 - turn]) for (const lead of [230, 330, 430]) {
      const { state, count, frame, dispose } = stage(real.cloudVector), seen: { wrong: number; sun: number }[] = [];
      let turns = 0, most = 0; const before = new Vector3();
      for (let i = 0; i < lead + 9 * hz; i++) {
        const time = i / hz, dayPhase = at + (i - lead) / hz / DAY, now = { time, dt: 1 / hz, dayPhase, ...skyAt(dayPhase), hush: 0, camera: { x: 0, y: 60, z: 0 } } as unknown as FrameView;
        skyRule.update(now); real.update(now);
        if (i && before.dot(real.cloudVector) < 0.985) turns++;
        before.copy(real.cloudVector);
        const tiles = frame(); if (i) most = Math.max(most, tiles);
        const { melt, suns } = state, old = (k: number): number => (suns[k].dot(real.cloudVector) < 0.985 ? 1 : 0);
        seen.push({ wrong: old(state.before) * (1 - melt.value) + old(state.shown) * melt.value, sun: (real.cloudSun.value as Vector3).y });
      }
      const told = `${at.toFixed(3)} after ${lead}`, full = Math.max(...seen.slice(lead).map((s) => s.sun));
      expect(turns, told).toBe(1);
      expect(count.repaints, told).toBe(1);
      expect(most, told).toBeLessThanOrEqual(2);
      // Share of the light that falls on clouds from the wrong side, against what it comes to within nine seconds.
      expect(Math.max(...seen.map((s) => s.wrong * s.sun)) / full, told).toBeLessThan(at > 0.75 ? 0.001 : hz === 60 ? 0.05 : 0.15);
      expect(seen.at(-1)!.wrong, told).toBe(0);
      dispose();
    }
  } finally { real.maps.dispose(); real.table.dispose(); noise.dispose(); }
});

it("is lit from the right side at once after a break over dusk or dawn, and keeps its sky after one by day", () => {
  const noise = new DataTexture(new Uint8Array(4), 1, 1), real = skyOn(noise), turn = Math.asin(0.1 * Math.hypot(1, 0.36)) / (Math.PI * 2);
  try {
    // Seconds from the turn at which the player leaves and comes back. All of them are shorter than what counts as another hour.
    for (const [at, leave, back, repaints] of [[0.5 + turn, -4, 16, 2], [0.5 + turn, 0.5, 20, 2], [1 - turn, -4, 16, 2], [1 - turn, 0.5, 20, 2], [0.2, 0, 20, 1]]) {
      const { sky, state, count, frame, dispose } = stage(real.cloudVector), told = `${at.toFixed(3)}, ${leave} to ${back}`;
      const show = (s: number, paused = false): void => {
        const dayPhase = at + s / 1200, now = { time: 100 + s, dt: 1 / 60, dayPhase, ...skyAt(dayPhase), hush: 0, camera: { x: 0, y: 60, z: 0 } } as unknown as FrameView;
        skyRule.update(now); real.update(now); frame(false, paused);
      };
      for (let s = leave - 2; s < leave; s += 1 / 60) show(s);
      expect(count.repaints, told).toBe(1);
      sky.trim(); show(back, true);
      expect(count.repaints, told).toBe(repaints);
      expect(state.suns[state.shown].dot(real.cloudVector), told).toBeGreaterThan(0.985);
      for (let i = 1; i < 300; i++) show(back + i / 60);
      expect(count.repaints, told).toBe(repaints);
      dispose();
    }
  } finally { real.maps.dispose(); real.table.dispose(); noise.dispose(); }
});

it("keeps its sky through a short absence, and paints a new one after a long one, after many short visits or in another world", () => {
  const { sky, state, count, frame, dispose } = stage(new Vector3(0, 1, 0)), at = (time: number): void => { skyRule.update({ time, ...calm }); frame(false, true); };
  try {
    at(100); at(100 + 1 / 60); at(140);
    expect(count.repaints).toBe(1);
    at(160);
    expect(count.repaints).toBe(2);
    skyRule.setWorld({ seed: 0, look: { x: 1, z: 0.2 } } as unknown as WorldView);
    at(160); at(160);
    expect(count.repaints).toBe(3);
    // Every rest throws the hidden map away, so visits of two seconds never finish one.
    for (let visit = 1; visit <= 20; visit++) {
      sky.trim();
      for (let i = 0; i < 120; i++) { at(160 + visit * 12 + i / 60); expect(state.moved[1].value.length()).toBeLessThanOrEqual(0.3); }
    }
    expect(count.repaints).toBeGreaterThan(3); expect(count.repaints).toBeLessThanOrEqual(3 + 5);
  } finally { dispose(); }
});

it("does not take a slow device for an absence", () => {
  const { count, frame, dispose } = stage(new Vector3(0, 1, 0));
  // Ten pictures a second. Below that the clock of the wind slows down with them.
  try { for (let i = 0; i < 1500; i++) { skyRule.update({ time: i / 10, ...calm }); frame(); } expect(count.repaints).toBe(1); } finally { dispose(); }
});

it("asks for a whole sky when the hour jumps, and not when the player does, and tells of a break", () => {
  const asked: boolean[][] = [], enough = new Error("the sky is done"), style = createRealStyle();
  Object.assign(style, { ctx: { renderer: { getRenderTarget: () => null } }, post: {}, sky: { update: () => undefined, maps: { update: (...told: boolean[]) => { asked.push(told); } } }, view: { cut: true, update: () => { throw enough; } }, hour: 0.3 });
  for (const dayPhase of [0.3, 0.3 + 0.1 / 1200, 0.3 + 2 / 1200, 0.3 + 20 / 1200, 0.4]) expect(() => style.render({ dt: 1 / 60, dayPhase } as FrameView, {} as never)).toThrow(enough);
  expect(asked).toEqual([[false, false], [false, false], [false, true], [false, true], [true, true]]);
});
