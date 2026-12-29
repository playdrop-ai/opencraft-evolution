/**
 * Steel in one's own hand under the sun, without a graphics card. The game's own arm holds the game's own mesh, the slopes over the screen are those that a card takes, and `wear`, `brushed` and
 * `sunned` run as they are. Only the filling of triangles and the last sum of light are done here, the way three and `styles/real/light.ts` do them.
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import { brushed, sunned, wear } from "../../src/actors/draw/wear";
import { itemModel } from "../../src/actors/items";
import { buildLook } from "../../src/actors/mesh/build";
import { SUBSTANCES } from "../../src/actors/sculpt/model";
import type { N } from "../../src/render/types";
import { EYE, armOf, thingAt, type Ask } from "../actors/arms-kit";
import { Stages, type Numbers } from "./stage-run";

const { attribute, cross, dot, float, Fn, mix, uniform, varying, vec4 } = TSL as unknown as Record<string, N>;
export type V3 = readonly [number, number, number];
export const unit = ([x, y, z]: V3): V3 => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
const inner = (a: ArrayLike<number>, b: ArrayLike<number>, i = 0, j = 0): number => a[i] * b[j] + a[i + 1] * b[j + 1] + a[i + 2] * b[j + 2];
const linear = (c: number): number => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const METAL = SUBSTANCES.findIndex((s) => s.id === "metal"), FACTORY = 0.72;

/** A shader over points that are handed to it by name. `what` picks one of its answers, all of which are worked out first. */
export function sheet(inputs: Record<string, number>, make: (of: Record<string, N>) => readonly N[]) {
  const g = new THREE.BufferGeometry(); for (const [name, size] of Object.entries({ position: 3, ...inputs })) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(3 * size), size));
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true }), type = ["", "float", "vec2", "vec3", "vec4"], what = uniform(0) as N;
  const answers = make(Object.fromEntries(Object.entries(inputs).map(([name, size]) => [name, varying(attribute(name, type[size]), `t_${name}`)])));
  m.colorNode = Fn(() => { const all = answers.map((a) => a.toVar() as N); return all.reduce((sum, a, k) => sum.add(a.mul(what.sub(k).abs().lessThan(0.5).select(float(1), float(0)))) as N, vec4(0) as N); })() as never;
  const st = new Stages(m, g);
  return (given: Record<string, Numbers>, n: number): Float32Array[] => answers.map((_, k) => { what.value = k; return st.pixel.run(Object.fromEntries(st.pixel.inputs.map((s) => [s.name, given[s.name.replace(/^t_/, "")] ?? new (s.whole ? Uint32Array : Float32Array)(n * s.size)])), n).color.slice(0, n * 4); });
}

/** Points of the picture that show steel, each with all that a card knows about it there. In the axes of the eye. */
export interface Seen { count: number; wide: number; tall: number; at: Int32Array; tri: Int32Array; of: Record<"rest" | "dx" | "dy" | "skin" | "px" | "py" | "view" | "paint", Float32Array>; open: Float32Array; zoom: Float32Array }
export interface Held { corners: Float32Array; ways: Float32Array; mesh: ReturnType<typeof buildLook>["solid"]; zoom: number }

/** The runner of the shaders takes no smoothstep that falls. On a card such a one is the same as one minus the rising one. */
export function rising(text: string): string {
  for (const m of [...text.matchAll(/smoothstep\( (-?[\d.]+), (-?[\d.]+), /g)].reverse()) if (Number(m[1]) > Number(m[2])) {
    const from = m.index + m[0].length; let to = from; for (let open = 1; open; to++) open += text[to] === "(" ? 1 : text[to] === ")" ? -1 : 0;
    text = `${text.slice(0, m.index)}( 1.0 - smoothstep( ${m[2]}, ${m[1]}, ${text.slice(from, to)} )${text.slice(to)}`;
  }
  return text;
}

/** The thing in the right hand. `turn`: how far the wrist turns it about the way of the haft, and tips its broad side up or down, in radians, about the place of the grip. */
export async function held(key: string, ask: Ask = {}, turn: readonly [about: number, over: number] = [0, 0]): Promise<Held> {
  const arm = await armOf(key, ask), { place, spin, zoom } = thingAt(arm.hands.R!, key), mesh = buildLook(itemModel(key).sculpt, "real", 0).solid, count = mesh.position.length / 3, corners = new Float32Array(count * 3), ways = new Float32Array(count * 3), v = new THREE.Vector3();
  const way = spin.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn[0])).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), turn[1]));
  for (let i = 0; i < count; i++) { v.fromArray(mesh.position, i * 3).multiplyScalar(zoom).applyQuaternion(way).add(place).toArray(corners, i * 3); v.set(mesh.normal[i * 4], mesh.normal[i * 4 + 1], mesh.normal[i * 4 + 2]).applyQuaternion(way).normalize().toArray(ways, i * 3); }
  return { corners, ways, mesh, zoom };
}

/** What the player sees of its steel, `every` so many points of a picture of 1600 by 900. All of the thing hides what is behind it. `only`: where in the rest pose. */
export function look({ corners, ways, mesh, zoom }: Held, every = 3, only: (x: number, y: number, z: number) => boolean = () => true): Seen {
  const wide = Math.floor(1600 / every), tall = Math.floor(900 / every), f = tall / 2 / Math.tan((EYE.fov * Math.PI) / 360), near = new Float32Array(wide * tall).fill(Infinity), whose = new Int32Array(wide * tall).fill(-1), shares = new Float64Array(wide * tall * 3), { index } = mesh;
  /** Shares of the three corners at a point of the picture, right for the depth, on and beside the triangle. */
  const shareAt = (t: number, X: number, Y: number): readonly [number, number, number, number] | null => {
    const c = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3], z = c.map((i) => -corners[i + 2]), x = c.map((i, k) => wide / 2 + (corners[i] / z[k]) * f), y = c.map((i, k) => tall / 2 - (corners[i + 1] / z[k]) * f), area = (x[1] - x[0]) * (y[2] - y[0]) - (y[1] - y[0]) * (x[2] - x[0]); if (Math.abs(area) < 1e-9) return null;
    const a = ((x[1] - X) * (y[2] - Y) - (y[1] - Y) * (x[2] - X)) / area / z[0], b = ((x[2] - X) * (y[0] - Y) - (y[2] - Y) * (x[0] - X)) / area / z[1], g = (1 - a * z[0] - b * z[1]) / z[2], deep = 1 / (a + b + g); return [a * deep, b * deep, g * deep, deep];
  };
  for (let t = 0; t < index.length; t += 3) {
    const c = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3], z = c.map((i) => -corners[i + 2]); if (z.some((d) => d < 0.05)) continue; const x = c.map((i, k) => wide / 2 + (corners[i] / z[k]) * f), y = c.map((i, k) => tall / 2 - (corners[i + 1] / z[k]) * f);
    for (let py = Math.max(0, Math.ceil(Math.min(...y) - 0.5)); py <= Math.min(tall - 1, Math.max(...y) - 0.5); py++) for (let px = Math.max(0, Math.ceil(Math.min(...x) - 0.5)); px <= Math.min(wide - 1, Math.max(...x) - 0.5); px++) {
      const s = shareAt(t, px + 0.5, py + 0.5), o = py * wide + px; if (!s || s[0] < 0 || s[1] < 0 || s[2] < 0 || s[3] >= near[o]) continue; near[o] = s[3]; whose[o] = t; shares.set(s.slice(0, 3), o * 3);
    }
  }
  const steel: number[] = []; for (let o = 0; o < whose.length; o++) if (whose[o] >= 0 && mesh.finish[index[whose[o]] * 4] === METAL) { const p = [0, 1, 2].map((k) => [0, 1, 2].reduce((q, j) => q + shares[o * 3 + j] * mesh.position[index[whose[o] + j] * 3 + k], 0)); if (only(p[0], p[1], p[2])) steel.push(o); }
  const count = steel.length, at = new Int32Array(wide * tall).fill(-1), make = (): Float32Array => new Float32Array(count * 3), of = { rest: make(), dx: make(), dy: make(), skin: make(), px: make(), py: make(), view: make(), paint: make() }, open = new Float32Array(count), tri = new Int32Array(count);
  steel.forEach((o, i) => {
    const t = whose[o], X = (o % wide) + 0.5, Y = Math.floor(o / wide) + 0.5, here = shares.subarray(o * 3, o * 3 + 3), right = shareAt(t, X + 1, Y)!, down = shareAt(t, X, Y + 1)!, c = [index[t], index[t + 1], index[t + 2]]; at[o] = i; tri[i] = t;
    for (let k = 0; k < 3; k++) {
      const mixed = (s: ArrayLike<number>, a: ArrayLike<number>): number => s[0] * a[c[0] * 3 + k] + s[1] * a[c[1] * 3 + k] + s[2] * a[c[2] * 3 + k], j = i * 3 + k;
      of.rest[j] = mixed(here, mesh.position); of.dx[j] = mixed(right, mesh.position) - of.rest[j]; of.dy[j] = mixed(down, mesh.position) - of.rest[j]; of.view[j] = mixed(here, corners); of.px[j] = mixed(right, corners) - of.view[j]; of.py[j] = mixed(down, corners) - of.view[j]; of.skin[j] = mixed(here, ways);
      of.paint[j] = c.reduce((q, v, n) => q + here[n] * linear(mesh.paint[v * 4 + k]), 0);
    }
    open[i] = c.reduce((q, v, n) => q + here[n] * (mesh.finish[v * 4 + 2] / 255), 0);
  });
  return { count, wide, tall, at, tri, of, open, zoom: new Float32Array(count).fill(zoom) };
}

const FROM = { rest: 3, dx: 3, dy: 3, skin: 3, px: 3, py: 3, view: 3, paint: 3, open: 1, zoom: 1 } as const;
/** What the skin of the thing is made of and how it leans, as in `actorNodes`. */
const made = (h: Record<string, N>) => {
  const w = wear({ at: h.rest, dx: h.dx, dy: h.dy, bow: float(0), iron: float(1), timber: float(0), leather: float(0), color: h.paint, rough: float(0.38), metal: float(0.85), open: h.open }), flat = h.skin.normalize().toVar() as N, across = cross(h.py, flat).toVar() as N, down = cross(flat, h.px).toVar() as N, det = dot(h.px, across).toVar() as N;
  const normal = det.abs().max(1e-9).mul(flat).sub(across.mul(w.slope.x.mul(h.zoom)).add(down.mul(w.slope.y.mul(h.zoom))).mul(det.sign())).normalize().toVar() as N; return { w, ways: { across, down, det }, normal, color: w.color.mul(mix(float(0.74), float(1), h.open)) as N };
};
let relief: ReturnType<typeof sheet> | null = null, sunlight: ReturnType<typeof sheet> | null = null;

/** Each point under one sun. `glint`, `keep`, `rough` and `lit` are what the shader says; `was` is how dull the matter is without `sunned`. */
export interface Lit { normal: Float32Array; leaned: Float32Array; color: Float32Array; glint: Float32Array; keep: Float32Array; rough: Float32Array; lit: Float32Array; metal: Float32Array; was: Float32Array; toLight: V3 }
/** `sky`: 1 in the open, 0 in a cave. Under 0 the steel is asked without `sunned` for a comparison. */
export function under(s: Seen, sun: V3, much = 1): Lit {
  relief ??= sheet(FROM, (h) => { const m = made(h); return [vec4(m.normal, m.w.rough)]; });
  sunlight ??= sheet({ ...FROM, turnX: 3, turnY: 3, light: 3, much: 1 }, (h) => { const m = made(h), b = brushed(m.normal, m.w.along, m.ways, h.zoom, h.light, h.much), t = sunned({ normal: m.normal, turnX: h.turnX, turnY: h.turnY, side: b.side, sound: b.sound, toLight: h.light, color: m.color, paint: h.paint, rough: m.w.rough, metal: m.w.metal, day: float(1), much: h.much }); return [vec4(t.glint, t.keep, t.rough, b.lit), vec4(b.normal, m.w.metal), vec4(m.color, 1)]; });
  const n = s.count, given = { ...s.of, open: s.open, zoom: s.zoom, v_positionView: s.of.view }, [first] = relief(given, n), pick = (a: Float32Array, k: number): Float32Array => Float32Array.from({ length: n }, (_, i) => a[i * 4 + k]), three = (a: Float32Array): Float32Array => Float32Array.from({ length: n * 3 }, (_, i) => a[Math.floor(i / 3) * 4 + (i % 3)]);
  // A card compares two points of one triangle. Where the next point belongs to another, the one before it speaks.
  const normal = three(first), turn = (step: number): Float32Array => { const out = new Float32Array(n * 3); for (let o = 0; o < s.at.length; o++) { const i = s.at[o]; if (i < 0) continue; const next = s.at[o + step] ?? -1, last = s.at[o - step] ?? -1, [a, b] = next >= 0 && s.tri[next] === s.tri[i] ? [next, i] : last >= 0 && s.tri[last] === s.tri[i] ? [i, last] : [i, i]; for (let k = 0; k < 3; k++) out[i * 3 + k] = normal[a * 3 + k] - normal[b * 3 + k]; } return out; };
  const toLight = unit(sun), [a, b, c] = sunlight({ ...given, turnX: turn(1), turnY: turn(s.wide), light: Float32Array.from({ length: n * 3 }, (_, i) => toLight[i % 3]), much: new Float32Array(n).fill(much) }, n);
  return { normal, leaned: three(b), color: three(c), glint: pick(a, 0), keep: pick(a, 1), rough: pick(a, 2), lit: pick(a, 3), metal: pick(b, 3), was: pick(first, 3), toLight };
}

/** The noon sun at the exposure of that hour, where white paper in it is 1.5 (`styles/real/film.ts`). */
export const NOON = 149 * 0.0319;
/** The same with the sun seventeen degrees up: it is weaker, but the picture is exposed for a darker land. */
export const LOW = 117 * 0.077;
const rise = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** GGX as three has it, times how squarely the light falls: what one unit of sun sends to the eye. */
export function matt(n: ArrayLike<number>, i: number, eye: V3, light: V3, rough: number, f0: number): number {
  const h = unit([eye[0] + light[0], eye[1] + light[1], eye[2] + light[2]]), nl = Math.max(0, inner(n, light, i)), nv = Math.max(0, inner(n, eye, i)), nh = inner(n, h, i), a2 = rough ** 4; if (!nl) return 0;
  const f = f0 + (1 - f0) * (1 - inner(eye, h)) ** 5; return ((nl * a2) / Math.PI / (nh * nh * (a2 - 1) + 1) ** 2) * (0.5 / Math.max(1e-6, nl * Math.sqrt(a2 + (1 - a2) * nv * nv) + nv * Math.sqrt(a2 + (1 - a2) * nl * nl))) * f;
}
export interface Shown { /** Exposed light from the sun: all of it, and as it was before `sunned`. */ sun: Float32Array; before: Float32Array; glint: Float32Array; /** Share of the light that the steel mirrors, and the way it looks for it. */ f0: Float32Array; mirror: Float32Array }
export function shown(s: Seen, l: Lit, power = NOON): Shown {
  const n = s.count, out: Shown = { sun: new Float32Array(n), before: new Float32Array(n), glint: new Float32Array(n), f0: new Float32Array(n), mirror: new Float32Array(n * 3) }, L = l.toLight;
  for (let i = 0; i < n; i++) {
    const eye = unit([-s.of.view[i * 3], -s.of.view[i * 3 + 1], -s.of.view[i * 3 + 2]]), front = rise(-0.02, 0.1, inner(l.normal, L, i * 3)), f0 = (l.color[i * 3] * 0.2126 + l.color[i * 3 + 1] * 0.7152 + l.color[i * 3 + 2] * 0.0722) * FACTORY * l.metal[i], up = 2 * inner(l.normal, eye, i * 3);
    out.f0[i] = f0; out.glint[i] = power * front * l.glint[i]; out.before[i] = power * front * l.lit[i] * matt(l.leaned, i * 3, eye, L, l.was[i], f0); out.sun[i] = out.glint[i] + power * front * l.lit[i] * l.keep[i] * matt(l.leaned, i * 3, eye, L, l.rough[i], f0);
    for (let k = 0; k < 3; k++) out.mirror[i * 3 + k] = up * l.normal[i * 3 + k] - eye[k];
  }
  return out;
}
/**
 * Exposed light of an open meadow at noon by direction, in the rough: the sky from its rim to its top, woods along the rim and grass below. Only so that steel has something to mirror here:
 * the game asks `around.ts`.
 */
export const meadow = (y: number): number => (y > 0 ? 0.135 + 0.475 * Math.exp(-5 * y) : 0.1 + 0.07 * rise(-0.05, -0.4, y));
/** Exposed light as a number of the screen, 0 to 255: `tone` of `styles/real/film.ts` on grey. */
export function onScreen(x: number): number {
  const p = Math.max(x, 1e-6) ** 1.3, y = (p * 2) / (p + 0.18 ** 1.3 * (2 / 0.18 - 1)), room = 0.36, end = (2 - 0.64) / room, over = Math.max(y - 0.64, 0) / room, v = Math.min(y, 0.64) + ((over * (over / end ** 2 + 1)) / (over + 1)) * room; return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
}
/** The picture in letters, dark to light, for whoever wants to see what a number means. */
export function letters(s: Seen, value: (i: number) => number, step = 2): string {
  const ramp = ".:-=+*#%@", rows: string[] = [];
  for (let y = 0; y < s.tall; y += step * 2) { let row = ""; for (let x = 0; x < s.wide; x += step) { const i = s.at[y * s.wide + x]; row += i < 0 ? " " : ramp[Math.min(ramp.length - 1, Math.max(0, Math.floor(value(i) * ramp.length)))]; } if (row.trim()) rows.push(row.trimEnd()); } return rows.join("\n");
}
