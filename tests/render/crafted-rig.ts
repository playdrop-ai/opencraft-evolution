/** Chest, bench, furnace and bookshelf of the Real look, drawn ray by ray on the processor by the shader of the game, so that a test can ask what an eye would see. */
import { BLOCK } from "../../src/content/blocks";
import { makeState } from "../../src/contract";
import { burning } from "../../src/render/styles/real/flame";
import { PIECE } from "../../src/render/styles/real/ground/craft";
import { dress } from "../../src/render/styles/real/ground/motifs";
import type { Relief } from "../../src/render/styles/real/ground/relief";
import type { Stuff } from "../../src/render/styles/real/stuff";
import { float, int, normalize, select, vec2, vec3, vec4, type N } from "../../src/render/styles/real/tsl";
import { modelOf } from "../../src/world/shapes";
import { ask, luma, rays, type V3 } from "./fire-rig";

/** The photos themselves are not asked for here. */
const photos = { cutout: () => ({ alpha: float(0), albedo: vec3(0), normal: vec3(0) }) } as unknown as Stuff;
export type Thing = "chest" | "crafting_table" | "furnace" | "bookshelf";
export const THINGS = ["chest", "crafting_table", "furnace", "bookshelf"] as const;
export interface Asked { lit?: number; time?: number; bright?: number; variant?: number; at?: V3; fov?: number; cell?: V3; sun?: V3; w?: number; h?: number; /** Width of a pixel as the shader is told, in blocks. Else it is that of the picture. */ px?: number }
export const CELL: V3 = [7, 3, -5];
/** Mean colour of the photo under each piece, with its tint. Everything else here is a plain box of oak. */
const UNDER = new Map<number, V3>([[PIECE.plank, [0.282, 0.136, 0.053]], [PIECE.walnut, [0.15, 0.073, 0.032]], [PIECE.maple, [0.334, 0.192, 0.09]], [PIECE.ashlar, [0.204, 0.188, 0.167]], [PIECE.rubble, [0.178, 0.168, 0.15]], [PIECE.wrought, [0.17, 0.165, 0.155]], [PIECE.leather, [0.15, 0.08, 0.044]]]);

export interface Hit { pixel: number; t: number; axis: number; up: number; at: V3 }
export interface Seen {
  w: number; h: number; /** Number of the hit of a pixel, or -1 beside the block. */ first: Int32Array; hits: Hit[]; solid: number[];
  /** Four numbers for each hit: light and how much sun; colour laid over and its share; the way it looks and how open it is; piece, tone, roughness, metal; where in the photo it lies. */
  glow: Float32Array; over: Float32Array; skin: Float32Array; stuff: Float32Array; lay: Float32Array;
  /** Plain light of a clear day on the hit, three numbers. */
  color(j: number): V3;
}
/** Writing the shader takes far longer than running it, so all views of a kind of block share one, and none is drawn twice. */
const drawn = new Map<string, Seen>();
export function look(key: Thing, eye: V3, asked: Asked = {}): Seen { const name = JSON.stringify([key, eye, asked]); if (!drawn.has(name)) drawn.set(name, draw(key, eye, asked)); return drawn.get(name)!; }

export const unit = (v: readonly number[]): V3 => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
function draw(key: Thing, eye: V3, { lit = 1, time = 2, bright = 1, variant = 0, at = [0.5, 0.45, 0.5], fov = 40, cell = CELL, sun = [0.5, 0.72, 0.48], w = 72, h = 54, px }: Asked): Seen {
  const way = rays({ eye, at, fov, w, h }), boxes = modelOf(makeState(BLOCK[key], variant)).parts.map((p) => [...p].slice(0, 6).map((v) => v / 16)), near: (Hit | null)[] = new Array<Hit | null>(w * h).fill(null), L = unit(sun);
  for (let i = 0; i < w * h; i++) for (const b of boxes) for (let k = 0; k < 3; k++) {
    const d = way[i * 4 + k], up = d > 0 ? -1 : 1, t = ((up > 0 ? b[k + 3] : b[k]) - eye[k]) / d, p = [0, 1, 2].map((j) => eye[j] + way[i * 4 + j] * t) as unknown as V3;
    if (t > 0 && (!near[i] || t < near[i]!.t) && [0, 1, 2].every((j) => j === k || (p[j] >= b[j] && p[j] <= b[j + 3]))) near[i] = { pixel: i, t, axis: k, up, at: p };
  }
  const hits = near.filter((q): q is Hit => !!q), n = hits.length, part = new Float32Array(n * 4), face = new Float32Array(n * 4), own = new Float32Array(n * 4), dir = new Float32Array(n * 4), size = (2 * Math.tan((fov * Math.PI) / 360)) / h;
  hits.forEach((q, j) => { for (let k = 0; k < 3; k++) { const p = q.at[k] + cell[k], normal = k === q.axis ? q.up : 0, from = Math.floor(p - normal * 0.5); own[j * 4 + k] = from; part[j * 4 + k] = p - from; face[j * 4 + k] = normal; dir[j * 4 + k] = way[q.pixel * 4 + k]; } dir[j * 4 + 3] = px ?? size * q.t; });
  burning.value = bright; const answers = 5, many = (a: Float32Array, which = false): Float32Array => { const out = new Float32Array(n * 4 * answers); for (let k = 0; k < answers; k++) { out.set(a, n * 4 * k); if (which) for (let j = 0; j < n; j++) out[(n * k + j) * 4 + 3] = k; } return out; };
  const all = ask(n * answers, [many(part, true), many(face), many(own), many(dir)], (p, f, o, l) => {
    const side = f.x.abs().greaterThan(0.5), d = dress({ block: int(BLOCK[key]), variant: int(variant), part: p.xyz, face: f.xyz, uv: vec2(select(side, p.z, p.x), p.y), dx: vec2(l.w, 0), dy: vec2(0, l.w), look: l.xyz, time: float(time), awake: float(lit), own: o.xyz, tangent: vec3(1, 0, 0), bitangent: vec3(0, 1, 0), sun: vec3(...L) }, false, photos), is = (k: number): N => p.w.lessThan(k + 0.5);
    return select(is(0), vec4(d.glow, d.lit), select(is(1), d.over, select(is(2), vec4(normalize(d.lean.add(f.xyz)), d.open), select(is(3), vec4(float(d.piece), d.tint.x, d.rough.x, d.metal.x), d.lay))));
  }), [glow, over, skin, stuff, lay] = [0, 1, 2, 3, 4].map((k) => all.subarray(n * 4 * k, n * 4 * (k + 1))); burning.value = 1;
  const first = new Int32Array(w * h).fill(-1); hits.forEach((q, j) => { first[q.pixel] = j; });
  const color = (j: number): V3 => { const under = UNDER.get(stuff[j * 4]) ?? [0.235, 0.155, 0.088], s = over[j * 4 + 3], day = 0.42 * skin[j * 4 + 3] * (0.75 + 0.25 * skin[j * 4 + 1]) + 1.1 * glow[j * 4 + 3] * Math.max(0, skin[j * 4] * L[0] + skin[j * 4 + 1] * L[1] + skin[j * 4 + 2] * L[2]); return [0, 1, 2].map((k) => (under[k] * stuff[j * 4 + 1] * (1 - s) + over[j * 4 + k] * s) * day + glow[j * 4 + k]) as unknown as V3; };
  return { w, h, first, hits, solid: hits.map((q) => q.pixel), glow, over, skin, stuff, lay, color };
}
/** Share of the pixels of the block that pass, and mean of a number over those that do. */
export const share = (p: Seen, of: (q: Hit, j: number) => boolean): number => p.hits.filter(of).length / p.hits.length;
export const mean = (p: Seen, of: (q: Hit, j: number) => boolean, value: (j: number) => number): number => { let sum = 0, n = 0; p.hits.forEach((q, j) => { if (of(q, j)) { sum += value(j); n++; } }); return n ? sum / n : NaN; };
/** The picture in letters, dark to light, for whoever wants a look at it. */
export const letters = (p: Seen, gain = 1): string => Array.from({ length: Math.floor(p.h / 2) }, (_, y) => Array.from({ length: p.w }, (_, x) => { const j = p.first[y * 2 * p.w + x]; return j < 0 ? " " : ".:-=+*oa#%@"[Math.min(10, Math.floor(Math.sqrt(luma(p.color(j)) * gain) * 16))]; }).join("")).join("\n");

/** Follows rays to a shape itself. For each its place on the side, its way and `s`; back come the place it meets, how far off the shape is there, and how far it is where the ray begins. */
export function meet(shape: Relief, from: readonly V3[], way: readonly V3[], s: readonly [number, number, number, number]): { p: V3; off: number; start: number }[] {
  const n = from.length, a = new Float32Array(n * 8), b = new Float32Array(n * 8); for (let i = 0; i < n * 2; i++) { a.set(from[i % n], i * 4); b.set(way[i % n], i * 4); a[i * 4 + 3] = i < n ? 0 : 1; }
  const least = (v: N): N => v.x.min(v.y).min(v.z.min(v.w)), out = ask(n * 2, [a, b], (p, d) => { const about = vec4(...s), met = shape.meet(p.xyz, d.xyz, about).toVar(), at = p.xyz.add(d.xyz.mul(met.w)).toVar(); return select(p.w.lessThan(0.5), vec4(at, met.w), vec4(least(shape.parts(at, about).toVar()), least(shape.parts(p.xyz, about).toVar()), 0, 0)); });
  return from.map((_, i) => ({ p: [out[i * 4], out[i * 4 + 1], out[i * 4 + 2]] as V3, off: out[(n + i) * 4], start: out[(n + i) * 4 + 1] }));
}
