/** Campfire, brazier and lantern of the Real look: what the shader of the game cuts out of the boxes of their models, asked of it ray by ray. */
import { describe, expect, it } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { makeState } from "../../src/contract";
import { burning } from "../../src/render/styles/real/flame";
import { housed } from "../../src/render/styles/real/ground/carve";
import { dress } from "../../src/render/styles/real/ground/motifs";
import type { Stuff } from "../../src/render/styles/real/stuff";
import { float, int, normalize, select, vec2, vec3, vec4, type N } from "../../src/render/styles/real/tsl";
import { modelOf } from "../../src/world/shapes";
import { ask, rays, type V3, type View } from "./fire-rig";

/** The photos are not asked for here. Only the vines, which are written into the same shader, know of them. */
const photos = { cutout: () => ({ alpha: float(0), albedo: vec3(0), normal: vec3(0) }) } as unknown as Stuff;
type Thing = "campfire" | "brazier" | "lantern";
interface Asked { lit?: number; time?: number; bright?: number; variant?: number; at?: V3; fov?: number; cell?: V3; back?: boolean }
const W = 64, H = 48, CELL: V3 = [7, 3, -5];
/**
 * Every side of the model that a ray meets, as a graphics card has them, and of those the nearest that is no hole. The place in its cell is counted from the cell half a block
 * behind the side, as `ownerCell` does it. `back`: the same sides, seen from within the thing.
 */
const drawn = new Map<string, ReturnType<typeof draw>>();
/** Writing the shader takes far longer than running it, so a view that was asked for before is not drawn again. */
function look(key: Thing, eye: V3, asked: Asked = {}): ReturnType<typeof draw> { const name = JSON.stringify([key, eye, asked]); if (!drawn.has(name)) drawn.set(name, draw(key, eye, asked)); return drawn.get(name)!; }
function draw(key: Thing, eye: V3, { lit = 1, time = 2, bright = 1, variant = 0, at = [0.5, 0.35, 0.5], fov = 40, cell = CELL, back = false }: Asked = {}) {
  const view: View = { eye, at, fov, w: W, h: H }, way = rays(view), boxes = modelOf(makeState(BLOCK[key], variant)).parts.map((p) => [...p].slice(0, 6).map((v) => v / 16)), hits: { pixel: number; t: number; axis: number; up: number; at: V3 }[] = [];
  // As the mesher does it, a side that another box of the model covers whole is not there at all.
  const covered = boxes.map((b) => [0, 1, 2].map((k) => [-1, 1].map((up) => boxes.some((q) => q !== b && (up > 0 ? q[k] <= b[k + 3] && q[k + 3] > b[k + 3] : q[k] < b[k] && q[k + 3] >= b[k]) && [0, 1, 2].every((j) => j === k || (q[j] <= b[j] && q[j + 3] >= b[j + 3]))))));
  for (let i = 0; i < W * H; i++) for (const [m, b] of boxes.entries()) for (let k = 0; k < 3; k++) { const d = way[i * 4 + k], up = d > 0 ? -1 : 1; if (covered[m][k][up > 0 ? 1 : 0]) continue; const t = ((up > 0 ? b[k + 3] : b[k]) - eye[k]) / d, p = [0, 1, 2].map((j) => eye[j] + way[i * 4 + j] * t) as unknown as V3; if (t > 0 && [0, 1, 2].every((j) => j === k || (p[j] >= b[j] && p[j] <= b[j + 3]))) hits.push({ pixel: i, t, axis: k, up, at: p }); }
  const n = hits.length, part = new Float32Array(n * 4), face = new Float32Array(n * 4), own = new Float32Array(n * 4), dir = new Float32Array(n * 4), size = (2 * Math.tan((fov * Math.PI) / 360)) / H;
  hits.forEach((q, j) => { for (let k = 0; k < 3; k++) { const p = q.at[k] + cell[k], normal = k === q.axis ? q.up : 0, from = Math.floor(p - normal * 0.5); own[j * 4 + k] = from; part[j * 4 + k] = p - from; face[j * 4 + k] = normal; dir[j * 4 + k] = way[q.pixel * 4 + k] * (back ? -1 : 1); } dir[j * 4 + 3] = (size * q.t) / Math.abs(way[q.pixel * 4 + q.axis]); });
  burning.value = bright;
  // Three answers of four numbers for each place from one shader: every place is asked about three times, and the last number of `part` says which answer is meant.
  const thrice = (a: Float32Array, which = false): Float32Array => { const out = new Float32Array(n * 12); for (let k = 0; k < 3; k++) { out.set(a, n * 4 * k); if (which) for (let j = 0; j < n; j++) out[(n * k + j) * 4 + 3] = k; } return out; };
  const all = ask(n * 3, [thrice(part, true), thrice(face), thrice(own), thrice(dir)], (p, f, o, l) => {
    const side = f.x.abs().greaterThan(0.5), d = dress({ block: int(BLOCK[key]), variant: int(variant), part: p.xyz, face: f.xyz, uv: vec2(select(side, p.z, p.x), p.y), dx: vec2(l.w, 0), dy: vec2(0, l.w), look: l.xyz, time: float(time), awake: float(lit), own: o.xyz, tangent: vec3(1, 0, 0), bitangent: vec3(0, 1, 0) }, true, photos);
    return select(p.w.lessThan(0.5), vec4(d.glow, d.hole), select(p.w.lessThan(1.5), d.over, vec4(normalize(d.lean.add(f.xyz)), d.open)));
  }), [glow, over, skin] = [0, 1, 2].map((k) => all.subarray(n * 4 * k, n * 4 * (k + 1))); burning.value = 1;
  const first = new Int32Array(W * H).fill(-1); hits.map((_, j) => j).sort((a, b) => hits[a].t - hits[b].t).forEach((j) => { if (first[hits[j].pixel] < 0 && glow[j * 4 + 3] < 0.5) first[hits[j].pixel] = j; });
  return { first, hits, glow, over, skin, off: own.some((v, i) => i % 4 < 3 && v !== cell[i % 4]), touched: new Set(hits.map((q) => q.pixel)).size, solid: [...first.keys()].filter((i) => first[i] >= 0) };
}
type Seen = ReturnType<typeof look>;
/** Mean red light of the places seen that pass, and how many there are. */
const light = (p: Seen, of: (q: Seen["hits"][number], j: number) => boolean): { mean: number; count: number } => { const all = p.solid.map((i) => p.first[i]).filter((j) => of(p.hits[j], j)); return { mean: all.reduce((a, j) => a + p.glow[j * 4], 0) / Math.max(all.length, 1), count: all.length }; };
const EYES: Record<Thing, V3> = { campfire: [1.3, 0.95, 1.6], brazier: [1.3, 1.2, 1.5], lantern: [1, 0.75, 1.5] };
const THINGS = ["campfire", "brazier", "lantern"] as const;

describe.each(THINGS)("the %s", (key) => {
  it("is cut out of its boxes and has no flat side left to look like one", () => {
    const p = look(key, EYES[key]); for (const a of [p.glow, p.over, p.skin]) expect(a.every(Number.isFinite)).toBe(true);
    expect(p.solid.length / p.touched).toBeGreaterThan(0.6); expect(p.solid.length / p.touched).toBeLessThan(0.97);
    // Ways that the surface looks which are not those of a box: a plain box has none. The lantern keeps its flat panes.
    if (key !== "lantern") expect(p.solid.filter((i) => Math.max(...[0, 1, 2].map((k) => Math.abs(p.skin[p.first[i] * 4 + k]))) < 0.95).length / p.solid.length).toBeGreaterThan(0.33);
  });
  it("is dark when it is out, and still the same thing", () => {
    const on = look(key, EYES[key]), out = look(key, EYES[key], { lit: 0 }), half = look(key, EYES[key], { lit: 0.5 });
    expect(Math.max(...out.solid.map((i) => out.glow[out.first[i] * 4]))).toBe(0); expect(on.solid.some((i) => on.glow[on.first[i] * 4] > 1)).toBe(true);
    expect([...out.first]).toEqual([...on.first]); expect([...out.over]).toEqual([...on.over]); expect([...out.skin]).toEqual([...on.skin]);
    on.solid.forEach((i) => expect(half.glow[on.first[i] * 4]).toBeCloseTo(on.glow[on.first[i] * 4] / 2, 4));
  });
  it("is nothing from within: one sees the next part through a hole and not the back of this one", () => {
    const p = look(key, EYES[key], { back: true }); expect(p.hits.every((_, j) => p.glow[j * 4 + 3] === 1)).toBe(true);
  });
  it("gives the camera more of its fire by day, and less than that of what the fire lights up", () => {
    const night = look(key, EYES[key]), day = look(key, EYES[key], { bright: 16 }); let least = 99, most = 0;
    for (const i of night.solid) { const a = night.glow[night.first[i] * 4], b = day.glow[night.first[i] * 4] / a; if (a > 0.01) { least = Math.min(least, b); most = Math.max(most, b); } }
    expect(most).toBeGreaterThan(9); expect(most).toBeLessThan(16.01); expect(least).toBeGreaterThan(3.99);
  });
});

describe("the campfire", () => {
  it("is the same fire whichever way it was laid, with every side counted from its own cell", () => {
    // Sides that look at the middle of the block are taken for those of the next cell. Were that not put right, turning it would show logs drawn as coal.
    const from = (f: number, [x, y, z]: V3): V3 => (f === 1 ? [1 - x, y, 1 - z] : f === 2 ? [1 - z, y, x] : f === 3 ? [z, y, 1 - x] : [x, y, z]), plain = look("campfire", EYES.campfire); expect(plain.off).toBe(true);
    for (const f of [1, 2, 3]) {
      const p = look("campfire", from(f, EYES.campfire), { variant: f, at: from(f, [0.5, 0.35, 0.5]) }); let apart = 0, all = 0;
      for (let i = 0; i < W * H; i++) { const a = plain.first[i], b = p.first[i]; all += +(a >= 0); apart += +((a < 0) !== (b < 0) || (a >= 0 && [0, 1, 2].some((k) => Math.abs(plain.over[a * 4 + k] - p.over[b * 4 + k]) > 0.02 || Math.abs(plain.glow[a * 4 + k] - p.glow[b * 4 + k]) > 0.1))); }
      expect(apart / all, `laid ${f}`).toBeLessThan(0.02);
    }
  });
  it("glows in cracks and not all over, and most near the fire", () => {
    const p = look("campfire", [0.8, 1.1, 1.3], { at: [0.5, 0.3, 0.45], fov: 34 }), wood = (j: number): boolean => p.hits[j].at[1] > 0.13, hot = light(p, (_, j) => wood(j) && p.glow[j * 4] > 1).count / light(p, (_, j) => wood(j)).count;
    expect(hot).toBeGreaterThan(0.02); expect(hot).toBeLessThan(0.25);
    const away = (q: Seen["hits"][number]): number => Math.hypot(q.at[0] - 0.5, q.at[2] - 0.5); expect(light(p, (q, j) => wood(j) && away(q) < 0.3).mean).toBeGreaterThan(light(p, (q) => away(q) > 0.45).mean * 5);
  });
  it("is lit on the sides that look at the fire", () => {
    // Two upright sides of one lower log, each seen by an eye that stands before it: the inner one at 6 sixteenths, the outer one at 2.
    const inner = light(look("campfire", [0.5, 0.75, 1.5], { at: [0.5, 0.15, 0.35] }), (q) => q.axis === 2 && q.up > 0 && Math.abs(q.at[2] - 6 / 16) < 1e-4), outer = light(look("campfire", [0.5, 0.5, -1]), (q) => q.axis === 2 && q.up < 0 && Math.abs(q.at[2] - 2 / 16) < 1e-4);
    expect(inner.count).toBeGreaterThan(8); expect(outer.count).toBeGreaterThan(100); expect(inner.mean).toBeGreaterThan(outer.mean * 6);
  });
  it("is charred by the fire and still bark at its far ends, and no two are alike", () => {
    const p = look("campfire", EYES.campfire), red = (from: number, to: number): number => { const all = p.solid.map((i) => p.first[i]).filter((j) => { const q = p.hits[j].at, r = Math.hypot(q[0] - 0.5, q[2] - 0.5); return p.hits[j].axis === 1 && q[1] > 0.4 && r > from && r < to; }); expect(all.length).toBeGreaterThan(10); return all.reduce((a, j) => a + p.over[j * 4 + 3], 0) / all.length; };
    expect(red(0, 0.3)).toBeGreaterThan(0.7); expect(red(0.42, 0.55)).toBeLessThan(0.3);
    const other = look("campfire", EYES.campfire, { cell: [8, 3, -5] }); let apart = 0; p.first.forEach((a, i) => { const b = other.first[i]; apart += +((a < 0) !== (b < 0) || (a >= 0 && Math.abs(p.over[a * 4] - other.over[b * 4]) > 0.005)); }); expect(apart / p.solid.length).toBeGreaterThan(0.15);
  });
});

describe("what stands in the gap between a burnt log and the embers", () => {
  it("is the side of the embers and not the ground under them", () => {
    // The mesher leaves that side out, for the plain box of the log covers it. The log itself is thinner there.
    const eye: V3 = [0.5, 1.5, 1.35], p = look("campfire", eye, { at: [0.5, 0.1, 0.64], fov: 16 }), into = p.hits.map((q, j) => ({ q, j })).filter(({ q }) => {
      if (q.at[1] > 4.001 / 16 || q.at[2] < 10.01 / 16) return false;
      const s = (10 / 16 - q.at[2]) / (q.at[2] - eye[2]), x = q.at[0] + (q.at[0] - eye[0]) * s, y = q.at[1] + (q.at[1] - eye[1]) * s; return y > 0.05 / 16 && y < 1.95 / 16 && Math.abs(x - 0.5) < 1.95 / 16;
    });
    expect(into.length).toBeGreaterThan(40); expect(into.filter(({ j }) => p.glow[j * 4 + 3] > 0.5).length).toBe(0);
  });
});

describe("a side at the very edge of its block", () => {
  it("stays in its cell when the numbers get coarse far from the middle of the world, and a side within the block is still put right", () => {
    // One step of a number at 16384 metres is 2 / 1024. The top of the embers, 2 sixteenths up, is the side that is off by least.
    const step = 2 / 1024, out = ask(4, [Float32Array.from([-step, 0.5, 0.5, 0, 1 + step, 0.5, 0.5, 0, 1.125, 0.5, 0.5, 0, -0.125, 0.5, 0.5, 0]), Float32Array.from([-1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, -1, 0, 0, 0])], (p, f) => { const h = housed(p.xyz, f.xyz, vec3(7, 0, 0)); return vec4(h.own.x, h.part.x, 0, 0); });
    expect([0, 1, 2, 3].map((i) => out[i * 4])).toEqual([7, 7, 8, 6]); expect(out[9]).toBeCloseTo(0.125, 5); expect(out[13]).toBeCloseTo(0.875, 5);
  });
});

describe("the brazier", () => {
  it("is lit on its lip, inside its bowl and nowhere on the stem that the bowl keeps in the dark", () => {
    const p = look("brazier", EYES.brazier), low = light(p, (q) => q.at[1] < 0.42), lip = light(p, (q) => q.at[1] > 0.7);
    expect(low.count).toBeGreaterThan(50); expect(low.mean).toBeLessThan(0.001); expect(lip.count).toBeGreaterThan(50); expect(lip.mean).toBeGreaterThan(0.2);
  });
  it("has a waist and a belly: it is narrow under the bowl and wide at the foot and the lip", () => {
    const p = look("brazier", [0.5, 0.4, 3], { at: [0.5, 0.4, 0.5], fov: 20 }), wide = (y: number): number => { const all = p.solid.map((i) => p.hits[p.first[i]]).filter((q) => Math.abs(q.at[1] - y / 16) < 0.012).map((q) => q.at[0]); return (Math.max(...all) - Math.min(...all)) * 16; };
    expect(wide(0.4)).toBeGreaterThan(5); expect(wide(5.3)).toBeLessThan(4); expect(wide(5.3)).toBeGreaterThan(2); expect(wide(11.5)).toBeGreaterThan(10.8); expect(wide(7.6)).toBeLessThan(wide(9.3) - 0.8);
  });
});

describe("the lantern", () => {
  it("has a brim that is whole from above, though its place is counted from the cell below", () => {
    const p = look("lantern", [1.2, 1.2, 1.3], { at: [0.5, 0.42, 0.5], fov: 22 }), top = p.hits.map((q, j) => ({ q, j })).filter(({ q }) => q.axis === 1 && q.up > 0 && Math.abs(q.at[1] - 7 / 16) < 1e-4 && Math.max(Math.abs(q.at[0] - 0.5), Math.abs(q.at[2] - 0.5)) < 2.7 / 16);
    expect(top.length).toBeGreaterThan(100); expect(top.filter(({ j }) => p.glow[j * 4 + 3] > 0.5).length / top.length).toBeLessThan(0.02);
  });
  it("hangs on a chain that ends at the ceiling", () => {
    // The links are less than 0.6 sixteenths thick to either side. A ray that is above the block before it can come that near must find nothing.
    const eye: V3 = [0.62, 0.1, 0.95], p = look("lantern", eye, { variant: 4, at: [0.5, 0.95, 0.5], fov: 16 }), over = p.hits.map((q, j) => ({ q, j })).filter(({ q }) => q.axis !== 1 && q.at[1] > 11 / 16 && q.at[1] * 16 + ((q.at[1] - eye[1]) / Math.abs(q.at[q.axis] - eye[q.axis])) * 0.4 > 16.02);
    expect(over.length).toBeGreaterThan(10); expect(over.filter(({ j }) => p.glow[j * 4 + 3] < 0.5).length).toBe(0);
  });
  it("has a ring to carry it by, and links where it hangs, with air in them", () => {
    for (const [variant, low, high] of [[0, 9, 11], [4, 11, 16]]) {
      const p = look("lantern", [0.5, (low + high) / 32, 1.6], { variant, at: [0.5, (low + high) / 32, 0.5], fov: 18 }), within = p.hits.map((q, j) => ({ q, j })).filter(({ q }) => q.axis === 2 && q.at[1] * 16 > low && q.at[1] * 16 < high && Math.abs(q.at[0] - 0.5) < 1.02 / 16), open = within.filter(({ j }) => p.glow[j * 4 + 3] > 0.5).length / within.length;
      expect(within.length).toBeGreaterThan(60); expect(open, `variant ${variant}`).toBeGreaterThan(0.25); expect(open, `variant ${variant}`).toBeLessThan(0.85);
    }
  });
});
