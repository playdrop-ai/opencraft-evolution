/** Lava of the Real look, asked of the shader of the game itself: dark slabs that ride on the melt, calm from afar and sharp from close by. */
import { describe, expect, it } from "vitest";
import { burning } from "../../src/render/styles/real/flame";
import { burningFor } from "../../src/render/styles/real/ground/fires";
import { lava, slab } from "../../src/render/styles/real/lava";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { bool, float, vec3, vec4, type N } from "../../src/render/styles/real/tsl";
import { CAVE, NOON, ask, luma, rays, shown, type Picture, type V3, type View } from "./fire-rig";

const noise = buildNoiseTexture(), LAMP = CAVE * 2;
/** Light of lava at some places. `world` has four numbers for each. */
const at = (world: Float32Array, eye: V3, { top = true, time = 5, bright = 1, shore = 0 } = {}): Float32Array => {
  burning.value = bright; const out = ask(world.length / 4, [world], (w: N) => vec4(lava(noise, w.xyz, bool(top), float(time), { eye: vec3(...eye), shore: float(shore) }), 1)); burning.value = 1; return out;
};
/** What an eye sees of a sea of it at height 0, or of a wall of it at z = 0. */
function look(view: View, more: Parameters<typeof at>[2] = {}): Picture {
  const { w = 320, h = 240, eye } = view, way = rays(view), world = new Float32Array(w * h * 4), axis = more.top === false ? 2 : 1;
  for (let i = 0; i < w * h; i++) { const t = -eye[axis] / way[i * 4 + axis]; for (let k = 0; k < 3; k++) world[i * 4 + k] = eye[k] + way[i * 4 + k] * t; }
  const out = at(world, eye, more), rgb = new Float32Array(w * h * 3); for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) rgb[i * 3 + k] = out[i * 4 + k]; return { w, h, rgb };
}
/** A square of places on the surface, `step` metres apart, with an eye right above it. */
const patch = (n: number, step: number, x = 0, z = 0, y = 0): Float32Array => Float32Array.from({ length: n * n * 4 }, (_, i) => { const p = i >> 2; return [x + (p % n) * step, y, z + Math.floor(p / n) * step, 0][i & 3]; });
const mean = (rgb: Float32Array, of: number): number => { let s = 0; for (let i = 0; i < rgb.length; i += of) s += luma(rgb, i); return s / (rgb.length / of); };
/** How much two pictures of light are apart, 0 for the same. */
const apart = (a: Float32Array, b: Float32Array): number => { let d = 0, s = 0; for (let i = 0; i < a.length; i += 4) { d += Math.abs(luma(a, i) - luma(b, i)); s += luma(a, i) + luma(b, i); } return d / s; };

describe("lava", () => {
  const near: View = { eye: [2, 1.6, 3], at: [2.4, 0, 1], fov: 70, w: 120, h: 90 };
  it("is mostly dark crust with glowing cracks, and the cracks are orange, not white", () => {
    let hot = 0, dark = 0, all = 0;
    for (const x of [0, 40, 90, 170]) { const p = look({ ...near, eye: [x + 2, 1.6, 3], at: [x + 2.4, 0, 1] }); expect(p.rgb.every((v) => Number.isFinite(v) && v >= 0)).toBe(true); const seen = shown(p.rgb, LAMP); for (let i = 0; i < p.rgb.length / 3; i++) { const c = seen(i); all++; if (c[0] > 0.6) hot++; if (c[0] < 0.25) dark++; expect(c[2]).toBeLessThan(0.45); } }
    expect(hot / all).toBeGreaterThan(0.04); expect(hot / all).toBeLessThan(0.4); expect(dark / all).toBeGreaterThan(0.4);
  });
  it("knows of every border between two slabs, so that no crack is missing", () => {
    // Along 60 lines, a hundredth of a slab from place to place. Where the number of the slab changes, a border lies between two neighbours: neither may be farther from it than that.
    const step = 0.01, long = 2400, rows = 60, out = ask(long * rows, [Float32Array.from({ length: long * rows * 4 }, (_, i) => { const p = i >> 2; return [(p % long) * step + 3, Math.floor(p / long) * 1.37 + 5, 0, 0][i & 3]; })], (w: N) => slab(w.xy)); let borders = 0, missed = 0;
    for (let y = 0; y < rows; y++) for (let x = 1; x < long; x++) { const i = (y * long + x) * 4; if (Math.abs(out[i + 3] - out[i - 1]) < 1e-6) continue; borders++; if (Math.max(out[i + 2], out[i - 2]) > step * 1.01) missed++; }
    expect(borders).toBeGreaterThan(1200); expect(missed).toBe(0);
  });
  it("glows at noon too, on crust that daylight falls on", () => {
    const p = look(near, { bright: burningFor(NOON, 1) }), seen = shown(p.rgb, NOON), all = Array.from({ length: p.rgb.length / 3 }, (_, i) => seen(i)), red = all.map((c) => c[0]).sort((a, b) => a - b);
    expect(red.at(-1)!).toBeGreaterThan(0.75); expect(red[red.length >> 2]).toBeGreaterThan(0.004); expect(red[red.length >> 1]).toBeLessThan(0.4);
  });
  it("is calm from afar: no sparks from pixel to pixel, and as bright as from close by", () => {
    const far = look({ eye: [0, 9, 0], at: [0, 0, -40], fov: 40, w: 120, h: 60 }), seen = shown(far.rgb, LAMP); let jump = 0, n = 0;
    for (let y = 0; y < 20; y++) for (let x = 1; x < 120; x++) { const i = y * 120 + x; jump += Math.abs(seen(i)[0] - seen(i - 1)[0]); n++; }
    expect(jump / n).toBeLessThan(0.08);
    // The same land, once with fine pixels and once with coarse ones: what cracks lose in width they must not gain in light.
    const land = patch(90, 0.27), close = mean(at(land, [12, 3, 12]), 4), away = mean(at(land, [12, 260, 12]), 4); expect(away / close).toBeGreaterThan(0.6); expect(away / close).toBeLessThan(1.6);
  });
  it("drifts as whole slabs: what is drawn on the crust stays where it is on it", () => {
    const land = patch(70, 0.05), moved = patch(70, 0.05, 0.034 * 2, -0.051 * 2), eye: V3 = [1.7, 4, 1.7], now = at(land, eye), still = apart(now, at(land, eye, { time: 7 })), rode = apart(now, at(moved, [eye[0] + 0.068, 4, eye[2] - 0.102], { time: 7 }));
    expect(still).toBeGreaterThan(0.1); expect(rode).toBeLessThan(still * 0.6);
  });
  it("sinks on its sides, slowly and all as one", () => {
    const wall = (dy: number): Float32Array => Float32Array.from({ length: 60 * 60 * 4 }, (_, i) => { const p = i >> 2; return [(p % 60) * 0.05, Math.floor(p / 60) * 0.05 + dy, 0, 0][i & 3]; }), eye: V3 = [1.5, 1.5, 4], side = { top: false, time: 5 }, now = at(wall(0), eye, side);
    const down = apart(now, at(wall(-0.3), eye, { ...side, time: 6 })), up = apart(now, at(wall(0.3), eye, { ...side, time: 6 })); expect(down).toBeLessThan(up * 0.7);
    // Strands: along the fall it changes less than across it.
    let across = 0, along = 0; for (let y = 0; y < 59; y++) for (let x = 0; x < 59; x++) { const i = (y * 60 + x) * 4, l = luma(now, i); across += Math.abs(luma(now, i + 4) - l); along += Math.abs(luma(now, i + 240) - l); } expect(across).toBeGreaterThan(along * 1.3);
  });
  it("goes cold where it meets rock, if it is told where that is", () => {
    const land = patch(60, 0.1), eye: V3 = [3, 3, 3]; expect(mean(at(land, eye, { shore: 1 }), 4)).toBeLessThan(mean(at(land, eye), 4) * 0.6);
  });
});
