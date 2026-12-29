/** The lantern of the Real look: a room with a flame in it behind each pane, asked of the shader of the game itself. */
import { describe, expect, it } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { burning } from "../../src/render/styles/real/flame";
import { dress } from "../../src/render/styles/real/ground/motifs";
import { burningFor } from "../../src/render/styles/real/ground/fires";
import type { Stuff } from "../../src/render/styles/real/stuff";
import { float, int, select, vec2, vec3, vec4, type N } from "../../src/render/styles/real/tsl";
import { V_WALL } from "../../src/world/variants";
import { CAVE, NOON, ask, luma, rays, shown, type Picture, type V3, type View } from "./fire-rig";

/** The photos are not asked for here. Only the vines, which are written into the same shader, know of them. */
const photos = { cutout: () => ({ alpha: float(0), albedo: vec3(0), normal: vec3(0) }) } as unknown as Stuff;
/** Looks at the body of a standing lantern in the block at 0 0 0: 5 0 5 to 11 7 11 sixteenths. What is beside it stays at -1. */
function look(eye: V3, { lit = 1, time = 2, bright = 1, what = "glow" as "glow" | "over" } = {}): Picture & { on: boolean[] } {
  const view: View = { eye, at: [0.5, 0.22, 0.5], fov: 34, w: 90, h: 90 }, way = rays(view), n = 90 * 90, part = new Float32Array(n * 4), face = new Float32Array(n * 4), low = [5 / 16, 0, 5 / 16], high = [11 / 16, 7 / 16, 11 / 16], on: boolean[] = [];
  for (let i = 0; i < n; i++) {
    let from = -1e9, to = 1e9, axis = 0;
    for (let k = 0; k < 3; k++) { const d = way[i * 4 + k], a = (low[k] - eye[k]) / d, b = (high[k] - eye[k]) / d; if (Math.min(a, b) > from) { from = Math.min(a, b); axis = k; } to = Math.min(to, Math.max(a, b)); }
    on.push(from < to && from > 0); for (let k = 0; k < 3; k++) part[i * 4 + k] = eye[k] + way[i * 4 + k] * from; face[i * 4 + axis] = way[i * 4 + axis] > 0 ? -1 : 1;
  }
  burning.value = bright;
  const out = ask(n, [part, face, way], (p: N, f: N, l: N) => {
    const d = dress({ block: int(BLOCK.lantern), variant: int(0), part: p.xyz, face: f.xyz, uv: vec2(select(f.x.abs().greaterThan(0.5), p.z, p.x), p.y), dx: vec2(0.002, 0), dy: vec2(0, 0.002), look: l.xyz, time: float(time), awake: float(lit), own: vec3(0), tangent: vec3(1, 0, 0), bitangent: vec3(0, 1, 0) }, true, photos);
    return what === "glow" ? vec4(d.glow, 1) : d.over;
  });
  burning.value = 1; const rgb = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) rgb[i * 3 + k] = on[i] ? out[i * 4 + k] : 0;
  return { w: 90, h: 90, rgb, on };
}
/** Middle of the light, in pixels from the middle of the picture, weighing only the flame itself. */
const flameAt = (p: Picture): number => { let x = 0, all = 0; for (let i = 0; i < p.rgb.length / 3; i++) { const l = luma(p.rgb, i * 3); if (l > 0.55) { x += l * ((i % p.w) - 44.5); all += l; } } return x / all; };

describe("a torch on a wall", () => {
  it("is whole from the front, where its place is counted from the next cell", () => {
    // Its front leans from 2 to 6 sixteenths off the wall. `ownerCell` steps half a block back from there, so all places on it come in one block too far out.
    const heights = [4, 6, 8, 10, 12], n = heights.length, list = (f: (y: number) => number[]): Float32Array => Float32Array.from(heights.flatMap(f)), part = list((y) => [(2 + (y - 3) * 0.4) / 16 + 1, y / 16, 0.5, 0]), look = list(() => [-1, 0, 0, 0]);
    const out = ask(n, [part, look], (p: N, l: N) => { const d = dress({ block: int(BLOCK.torch), variant: int(V_WALL), part: p.xyz, face: vec3(1, 0, 0), uv: vec2(0.5, p.y), dx: vec2(0.002, 0), dy: vec2(0, 0.002), look: l.xyz, time: float(1), awake: float(1), own: vec3(0), tangent: vec3(0, 0, 1), bitangent: vec3(0, 1, 0) }, true, null); return vec4(d.glow, d.hole); });
    heights.forEach((y, i) => expect(out[i * 4 + 3], `at ${y} sixteenths`).toBe(0)); expect(out.every(Number.isFinite)).toBe(true);
  });
  /** Asks about places on the leaning torch: `at` in sixteenths from the wall, `face` and `way` in the world, `own` the cell each is counted from. */
  const torch = (list: { at: V3; face: V3; way: V3; own: V3 }[]): Float32Array => {
    const four = (f: (q: (typeof list)[number]) => readonly number[]): Float32Array => Float32Array.from(list.flatMap((q) => [...f(q), 0]));
    return ask(list.length, [four((q) => q.at.map((v, k) => v / 16 + 5 * +(k === 0) - q.own[k])), four((q) => q.face), four((q) => { const l = Math.hypot(...q.way); return q.way.map((v) => v / l); }), four((q) => q.own)], (p: N, f: N, l: N, o: N) => { const d = dress({ block: int(BLOCK.torch), variant: int(V_WALL), part: p.xyz, face: f.xyz, uv: vec2(0.5, p.y), dx: vec2(0.002, 0), dy: vec2(0, 0.002), look: l.xyz, time: float(1), awake: float(1), own: o.xyz, tangent: vec3(0, 0, 1), bitangent: vec3(0, 1, 0) }, true, null); return vec4(d.over.xyz, d.hole); });
  };
  it("keeps its stick when one looks down along the wall", () => {
    // So steep a look meets the leaning side toward the wall first, though that side is turned away from it as an upright one would be.
    const heights = [7, 8, 9, 10, 11, 12], way: V3 = [-0.2, -0.98, 0], near = heights.map((y) => ({ at: [(y - 3) * 0.4, y, 8] as V3, face: [-1, 0, 0] as V3, way, own: [5, 0, 0] as V3 })), far = heights.map((y) => ({ at: [2 + (y - 3) * 0.4, y, 8] as V3, face: [1, 0, 0] as V3, way, own: [4, 0, 0] as V3 }));
    const out = torch([...near, ...far]), holes = [...out].filter((_, i) => i % 4 === 3); expect(holes).toEqual([...near.map(() => 0), ...far.map(() => 1)]);
  });
  it("has no seam where its front meets its flank", () => {
    // The same places on the round head, seen through the one side and through the other. Only the cell they are counted from differs.
    const pairs = [7.2, 8, 8.7, 9.3, 9.8].flatMap((h) => { const c = 0.98 * Math.SQRT1_2, gap = (1 - c) / 0.8, y = h + 3, x = 1 + h * 0.4; return [{ at: [x + 1, y, 8 + c + 0.6 * gap] as V3, face: [1, 0, 0] as V3, way: [-0.8, 0, -0.6] as V3, own: [4, 0, 0] as V3 }, { at: [x + c + 0.6 * gap, y, 9] as V3, face: [0, 0, 1] as V3, way: [-0.6, 0, -0.8] as V3, own: [5, 0, 0] as V3 }]; }), out = torch(pairs);
    for (let i = 0; i < pairs.length; i += 2) for (let k = 0; k < 4; k++) expect(out[i * 4 + k], `place ${i / 2}, number ${k}`).toBeCloseTo(out[(i + 1) * 4 + k], 3);
  });
});

describe("the lantern", () => {
  it("has a flame that is orange and yellow in the dark and never burns out to white", () => {
    const p = look([0.5, 0.35, 1.6]), all = [...p.on.keys()].filter((i) => p.on[i]).map(shown(p.rgb, CAVE * 2));
    expect(p.rgb.every((v) => Number.isFinite(v) && v >= 0)).toBe(true);
    expect(Math.max(...all.map((c) => c[0]))).toBeGreaterThan(0.9); expect(Math.max(...all.map((c) => c[2]))).toBeLessThan(0.5);
    // Most of the pane is dark air and lit metal, so the flame stands out from it.
    const red = all.map((c) => c[0]).sort((a, b) => a - b); expect(red[red.length >> 1]).toBeLessThan(0.45); expect(all.filter((c) => c[0] > 0.7).length / all.length).toBeLessThan(0.3); expect(all.filter((c) => c[0] > 0.7).length / all.length).toBeGreaterThan(0.02);
  });
  it("can be seen to burn at noon", () => {
    const p = look([0.5, 0.35, 1.6], { bright: burningFor(NOON, 1) });
    expect(Math.max(...[...p.on.keys()].map(shown(p.rgb, NOON)).map((c) => c[0]))).toBeGreaterThan(0.6);
  });
  it("keeps its flame in the middle of the room, not on the glass", () => {
    // A thing painted on the front pane would move with that pane as one walks by. The flame stays on the line through the middle.
    for (const eye of [[0.5, 0.35, 1.6], [0.95, 0.35, 1.5], [1.3, 0.5, 1.3], [1.6, 0.3, 0.5]] as V3[]) expect(Math.abs(flameAt(look(eye))), `from ${eye.join(" ")}`).toBeLessThan(6);
  });
  it("moves, and is dark when it is out", () => {
    const a = look([0.5, 0.35, 1.6]), b = look([0.5, 0.35, 1.6], { time: 2.3 }); let d = 0; for (let i = 0; i < a.rgb.length; i++) d += Math.abs(a.rgb[i] - b.rgb[i]); expect(d).toBeGreaterThan(5);
    expect(Math.max(...look([0.5, 0.35, 1.6], { lit: 0 }).rgb)).toBe(0);
    const metal = look([0.5, 0.35, 1.6], { lit: 0, what: "over" }); expect(metal.rgb.every((v) => Number.isFinite(v) && v >= 0 && v < 1)).toBe(true);
  });
});
