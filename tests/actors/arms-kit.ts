/**
 * One's own arm of the Real look as the graphics card would draw it, worked out in plain numbers: posed corners, a small picture of
 * depth, normals and tones, and how far fingers stand from what they hold. No browser and no pictures of the body are needed.
 */
import * as THREE from "three/webgpu";
import type { ActorView, FrameView } from "../../src/contract";
import { HandFeel } from "../../src/actors/draw/stage";
import { itemModel } from "../../src/actors/items";
import { buildLook } from "../../src/actors/mesh/build";
import { solidsOf } from "../../src/actors/people/carry";
import { placeIn } from "../../src/actors/people/hold";
import type { PersonModel } from "../../src/actors/people/model";
import { OwnArms } from "../../src/actors/people/own";
import type { Hand } from "../../src/actors/people/skin";
import { modelFor, moves, someone } from "./people-kit";

const kit = moves();
export const EYE: FrameView["camera"] = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, fov: 70 };

/** Triangles in the axes of the eye. `rest` is where the corners are while the body stands in its file. */
export interface Part { at: Float32Array; out: Float32Array; rest: ArrayLike<number>; tone: ArrayLike<number>; index: ArrayLike<number> }
export interface Posed extends Part { model: PersonModel; hands: { R: Hand | null; L: Hand | null }; bones: Float32Array }
export interface Ask { act?: ActorView; body?: "player" | "second"; small?: boolean; camera?: FrameView["camera"]; side?: "R" | "L"; aspect?: number; /** Buttons lie on the picture. With the small body they do, unless this says otherwise. */ touch?: boolean; /** False: the fist closes by one number, as those of everybody else do. */ felt?: boolean }

const share = (a: THREE.BufferAttribute, i: number, k: number): number => a.array[i * a.itemSize + k] / 255;
/** Poses one arm as in the first frame of an action, or some seconds into it. */
export async function armOf(held: string | null, { act = someone("idle"), body = "player", small = false, camera = EYE, side = "R", aspect = 16 / 9, touch = small, felt = true }: Ask = {}): Promise<Posed> {
  const model = await modelFor(body, 5, small), arms = new OwnArms(model, kit, felt), hands = arms.pose(act, camera, held, new HandFeel().now, { aspect, touch, calm: true }), bones = new Float32Array(model.bones.length * 12);
  arms.write(bones, 0);
  const own = model.mesh.own!, { position: p, normal: n, color, bones: b, pull } = own.attributes, count = p.count, at = new Float32Array(count * 3), out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const m = new Float64Array(12); let all = 0;
    for (let k = 0; k < 4; k++) { const w = share(pull, i, k), o = b.array[i * 4 + k] * 12; if (!w) continue; all += w; for (let r = 0; r < 12; r++) m[r] += bones[o + r] * w; }
    if (Math.abs(all - 1) > 0.002) throw new Error(`corner ${i} adds up to ${all}`);
    const v = [p.array[i * 3], p.array[i * 3 + 1], p.array[i * 3 + 2]], w = [n.array[i * 4] / 127, n.array[i * 4 + 1] / 127, n.array[i * 4 + 2] / 127]; let long = 0;
    for (let r = 0; r < 3; r++) { at[i * 3 + r] = m[r * 4] * v[0] + m[r * 4 + 1] * v[1] + m[r * 4 + 2] * v[2] + m[r * 4 + 3]; out[i * 3 + r] = m[r * 4] * w[0] + m[r * 4 + 1] * w[1] + m[r * 4 + 2] * w[2]; long += out[i * 3 + r] ** 2; }
    for (let r = 0; r < 3; r++) out[i * 3 + r] /= Math.sqrt(long) || 1;
  }
  return { model, hands, bones, at, out, rest: p.array, tone: color.array, index: side === "R" ? own.index.array.slice(0, own.rightCount) : own.index.array.slice(own.rightCount) };
}
/** Where a bone of a posed arm is, in the axes of the eye. */
export function boneAt(p: Posed, name: string): THREE.Vector3 {
  const n = p.model.bones.findIndex((b) => b.name === name), at = p.model.bones[n].at, m = p.bones.subarray(n * 12); return new THREE.Vector3(...[0, 1, 2].map((r) => m[r * 4] * at[0] + m[r * 4 + 1] * at[1] + m[r * 4 + 2] * at[2] + m[r * 4 + 3]));
}

/** Places an item that a hand holds, in the axes of the eye. */
export function thingAt(hand: Hand, key: string, side: "R" | "L" = "R"): { place: THREE.Vector3; spin: THREE.Quaternion; zoom: number } {
  const { place, spin, zoom } = placeIn(hand, itemModel(key), side); return { place: new THREE.Vector3(...place), spin: new THREE.Quaternion(...spin), zoom };
}
/** The held thing itself, or the one group of it that `only` names. Its corners lie at 0 along the arm, so that a picture can tell it from skin and cloth. */
export function thingOf(hand: Hand, key: string, side: "R" | "L" = "R", only?: string): Part {
  const { sculpt } = itemModel(key), { place, spin, zoom } = thingAt(hand, key, side), mesh = buildLook(only ? { ...sculpt, key: `${sculpt.key}:${only}`, groups: sculpt.groups.filter((g) => g.name === only) } : sculpt, "real", 0).solid, count = mesh.position.length / 3, at = new Float32Array(count * 3), out = new Float32Array(count * 3), tone = new Uint8Array(count * 4), v = new THREE.Vector3();
  for (let i = 0; i < count; i++) { v.fromArray(mesh.position, i * 3).multiplyScalar(zoom).applyQuaternion(spin).add(place).toArray(at, i * 3); v.set(mesh.normal[i * 4], mesh.normal[i * 4 + 1], mesh.normal[i * 4 + 2]).applyQuaternion(spin).normalize().toArray(out, i * 3); for (let k = 0; k < 4; k++) tone[i * 4 + k] = k < 3 ? mesh.paint[i * 4 + k] : 255; }
  return { at, out, tone, rest: new Float32Array(count * 3), index: mesh.index };
}
/** Distance of a point in the axes of the eye from what a hand holds, in metres of the body; inside it is below 0. */
export function senseOf(hand: Hand, key: string, side: "R" | "L" = "R", only?: string): (x: number, y: number, z: number) => number {
  const { place, spin, zoom } = thingAt(hand, key, side), back = spin.clone().invert(), v = new THREE.Vector3(), size = zoom / hand.zoom, item = itemModel(key), { block, groups } = item.sculpt;
  // A block is drawn from its boxes. Its groups only say how large it is: a fence would be a full cube.
  const all = block !== undefined && !only ? solidsOf(item) : groups.filter((g) => (!g.looks || g.looks.includes("real")) && (!only || g.name === only)).flatMap((g) => g.add);
  return (x, y, z) => { v.set(x, y, z).sub(place).applyQuaternion(back).divideScalar(zoom); return all.reduce((d, p) => Math.min(d, p.d(v.x, v.y, v.z)), 9) * size; };
}

export interface Shot { wide: number; tall: number; depth: Float32Array; /** Normal towards the eye's axes, three a point. */ normal: Float32Array; /** Red, green, blue and openness of the corners, four a point. */ tone: Float32Array; /** Which way along the arm at rest, metres; 0 on what is held. */ along: Float32Array; hit: Uint8Array }
/** Draws parts as the camera sees them. `box` is the piece of the picture to look at: left, top, right and bottom in shares of it. */
export function shoot(parts: readonly Part[], { wide = 1600, tall = 900, box = [0.6, 0.55, 1, 1] as readonly number[], fov = EYE.fov } = {}): Shot {
  const x0 = Math.floor(box[0] * wide), y0 = Math.floor(box[1] * tall), w = Math.ceil(box[2] * wide) - x0, h = Math.ceil(box[3] * tall) - y0, f = tall / 2 / Math.tan((fov * Math.PI) / 360);
  const s: Shot = { wide: w, tall: h, depth: new Float32Array(w * h).fill(Infinity), normal: new Float32Array(w * h * 3), tone: new Float32Array(w * h * 4), along: new Float32Array(w * h), hit: new Uint8Array(w * h) };
  for (const p of parts) for (let t = 0; t < p.index.length; t += 3) {
    const c = [p.index[t], p.index[t + 1], p.index[t + 2]], z = c.map((i) => -p.at[i * 3 + 2]); if (z.some((d) => d < 0.01)) continue;
    const x = c.map((i, k) => wide / 2 + (p.at[i * 3] / z[k]) * f - x0), y = c.map((i, k) => tall / 2 - (p.at[i * 3 + 1] / z[k]) * f - y0);
    const area = (x[1] - x[0]) * (y[2] - y[0]) - (y[1] - y[0]) * (x[2] - x[0]); if (Math.abs(area) < 1e-9) continue;
    for (let py = Math.max(0, Math.ceil(Math.min(...y) - 0.5)); py <= Math.min(h - 1, Math.max(...y) - 0.5); py++) for (let px = Math.max(0, Math.ceil(Math.min(...x) - 0.5)); px <= Math.min(w - 1, Math.max(...x) - 0.5); px++) {
      const X = px + 0.5, Y = py + 0.5, a = ((x[1] - X) * (y[2] - Y) - (y[1] - Y) * (x[2] - X)) / area, b = ((x[2] - X) * (y[0] - Y) - (y[2] - Y) * (x[0] - X)) / area, g = 1 - a - b; if (a < 0 || b < 0 || g < 0) continue;
      const deep = 1 / (a / z[0] + b / z[1] + g / z[2]), o = py * w + px; if (deep >= s.depth[o]) continue;
      const u = [a * deep / z[0], b * deep / z[1], g * deep / z[2]]; s.depth[o] = deep; s.hit[o] = 1; s.along[o] = c.reduce((q, i, k) => q + u[k] * Math.abs(p.rest[i * 3]), 0);
      const n = [0, 1, 2].map((r) => c.reduce((q, i, k) => q + u[k] * p.out[i * 3 + r], 0)), l = Math.hypot(...n) || 1; for (let r = 0; r < 3; r++) s.normal[o * 3 + r] = n[r] / l;
      for (let r = 0; r < 4; r++) s.tone[o * 4 + r] = c.reduce((q, i, k) => q + u[k] * (p.tone[i * 4 + r] / 255), 0);
    }
  }
  return s;
}

/** The bone that holds most of a corner. */
export function mainBone(p: Posed, i: number): number { const { bones, pull } = p.model.mesh.own!.attributes; let best = 0, b = 0; for (let k = 0; k < 4; k++) if (pull.array[i * 4 + k] > best) { best = pull.array[i * 4 + k]; b = bones.array[i * 4 + k]; } return b; }
/** Cloth and skin are two meshes in one: no triangle of a sleeve has a corner of the hand. Both sleeves come last, and each of their corners names the arm, the forearm and the hand, in this order. */
export function firstOfSleeve(p: Posed): number {
  const { array } = p.model.mesh.own!.attributes.bones, cloth = (i: number): boolean => ["arm", "forearm", "hand"].every((name, k) => p.model.bones[array[i * 4 + k]].name.slice(0, -1) === name);
  let i = array.length / 4; while (i > 0 && cloth(i - 1)) i--; return i;
}
/** What a point of a told picture shows. The fingers count from the index finger, 1, to the little one, 4. */
export const HELD = 0, THUMB = 5, PALM = 6, CLOTH = 7;
/** A picture that knows what it shows: `HELD`, a finger, `THUMB`, `PALM` for the rest of the hand, or `CLOTH`, and -1 for nothing. The openness is still that of the skin. */
export function told(p: Posed, thing: Part | null, box?: readonly number[], size: { wide?: number; tall?: number; fov?: number } = {}): { s: Shot; is: (o: number) => number } {
  const sleeve = firstOfSleeve(p), parts = [1, 2, 3, 4, THUMB, PALM, CLOTH].map((n) => ({ ...p, tone: Uint8Array.from(p.tone as Uint8Array, (v, i) => (i % 4 === 0 ? n * 25 : v)), index: [] as number[] }));
  for (let t = 0; t < p.index.length; t += 3) { const i = p.index[t], f = p.model.bones[mainBone(p, i)].finger; parts[(i >= sleeve ? CLOTH : f ? (f.thumb ? THUMB : f.nth + 1) : PALM) - 1].index.push(i, p.index[t + 1], p.index[t + 2]); }
  const s = shoot(thing ? [...parts, { ...thing, tone: new Uint8Array(thing.tone.length) }] : parts, { ...size, box }); return { s, is: (o) => (s.hit[o] ? Math.round((s.tone[o * 4] * 255) / 25) : -1) };
}

/** Plain light on it, 0 to 1: one sun over the left shoulder, an even sky, the openness and the paint the corners carry. */
export function lit(s: Shot, o: number, sun: readonly number[] = [-0.45, 0.75, 0.5]): number {
  const l = Math.hypot(...sun), n = s.normal, k = Math.max(0, (n[o * 3] * sun[0] + n[o * 3 + 1] * sun[1] + n[o * 3 + 2] * sun[2]) / l), open = s.tone[o * 4 + 3] ** 2;
  return (k * 0.75 + (0.5 + 0.5 * n[o * 3 + 1]) * 0.25 * open) * (s.along[o] > 0 ? s.tone[o * 4 + 1] ** 2 : 1);
}
/** The picture in letters, dark to light, for whoever wants to see what a number means. */
export function letters(s: Shot, step = 4, value: (o: number) => number = (o) => lit(s, o)): string {
  const ramp = ".'`^,:;Il!i~+_-?][}{1)(|/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$", rows: string[] = [];
  for (let y = 0; y < s.tall; y += step * 2) { let row = ""; for (let x = 0; x < s.wide; x += step) { let sum = 0, n = 0; for (let j = 0; j < step * 2 && y + j < s.tall; j++) for (let i = 0; i < step && x + i < s.wide; i++) { const o = (y + j) * s.wide + x + i; if (s.hit[o]) { sum += value(o); n++; } } row += n * 2 < step * step * 2 ? " " : ramp[Math.min(ramp.length - 1, Math.floor((sum / n) * ramp.length))]; } rows.push(row.trimEnd()); }
  return rows.join("\n");
}
