/** Bodies as the game shows them: baked ones out of the packed files, everybody else built on the spot. */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { vi } from "vitest";
import type { ActorView, StyleId } from "../../src/contract";
import type { Detail, LookMesh } from "../../src/actors/mesh/build";
import { pickLevel, tileOf } from "../../src/actors/beasts/load";
import type { BeastModel } from "../../src/actors/beasts/beast";
import { boxMesh } from "../../src/actors/beasts/pixel/box";
import { partOf, unpack } from "../../src/actors/beasts/unpack";
import { makeMesh } from "../../src/actors/mesh/make";
import type { MeshData } from "../../src/actors/mesh/sink";
import { ACTORS, BODY_KEYS, isBaked, type BodyKey } from "../../src/actors/models";
import { beatOf, newBody, standOf, type Body } from "../../src/actors/draw/stage";
import type { Pose } from "../../src/actors/rig/pose";

export const HERD = new URL("../../src/actors/beasts/data/", import.meta.url);
export const BAKED = BODY_KEYS.filter(isBaked);
const files = new Map<StyleId, Uint8Array>();
const file = (look: StyleId): Uint8Array => { let f = files.get(look); if (!f) files.set(look, f = new Uint8Array(gunzipSync(readFileSync(new URL(`herd-${look}.bin`, HERD))))); return f; };
export function bodyMesh(key: BodyKey, look: StyleId, detail: Detail = 0): LookMesh {
  if (!isBaked(key)) return makeMesh(key, look, detail);
  const m = ACTORS[key] as BeastModel;
  if (look === "pixel") return { solid: boxMesh(m.boxes, m.fit!.zoom, m.bones.length - m.boxes.bones.length, detail === 2 ? 2 : 1), veil: null };
  return pickLevel(look, unpack(partOf(file(look), m.baked), tileOf(m.baked)), detail);
}
/** Lets a layer under test fetch the packed files as a page would. Answers which files were asked for. */
export function serveHerd(): string[] {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => { const name = String(url).split("/").at(-1)!; asked.push(name); return new Response(readFileSync(new URL(name, HERD))); });
  vi.stubGlobal("createImageBitmap", async () => ({ width: 4, height: 4, close() {} }));
  return asked;
}
export const triangles = (m: LookMesh): number => (m.solid.index.length + (m.veil?.index.length ?? 0)) / 3;

export const view = (kind: ActorView["kind"], more: Partial<ActorView> = {}): ActorView =>
  ({ id: kind === "maker" ? 1 : 7, kind, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, action: "idle", actionTime: 0, stride: 0, held: null, hurt: 0, tint: 0.3, ...more });

/** Points of a mesh as a pose puts them, in metres, before the body is placed in the world. Real bodies have four bones a point, the others two. */
export function skinned(d: MeshData, pose: Pose, zoom = 1, every = 1): Float32Array {
  const M = new Float32Array(pose.n * 12), n = Math.floor(d.position.length / 3 / every), out = new Float32Array(n * 3); pose.write(M, 0, [0, 0, 0], [0, 0, 0, 1]);
  for (let j = 0; j < n; j++) {
    const i = j * every, p = [0, 1, 2].map((k) => d.position[i * 3 + k]), of = d.share ? [0, 1, 2, 3].map((k) => [d.bind[i * 4 + k], d.share![i * 4 + k] / 255]) : [[d.bind[i * 4], 1 - d.bind[i * 4 + 2] / 255], [d.bind[i * 4 + 1], d.bind[i * 4 + 2] / 255]];
    for (const [bone, w] of of) if (w > 0) for (let a = 0; a < 3; a++) { const r = bone * 12 + a * 4; out[j * 3 + a] += w * zoom * (M[r] * p[0] + M[r + 1] * p[1] + M[r + 2] * p[2] + M[r + 3]); }
  }
  return out;
}
export const span = (p: ArrayLike<number>): { lo: number[]; hi: number[] } => { const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; for (let i = 0; i < p.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p[i]); hi[i % 3] = Math.max(hi[i % 3], p[i]); } return { lo, hi }; };

/** Plays a view for some seconds from frame to frame, as the layer does, and hands on every pose. */
export function play(body: Body, a: ActorView, seconds: number, seen: (time: number, pose: Pose) => void = () => undefined, change: (time: number) => void = () => undefined, fps = 60, from = 0): void {
  for (let i = 0; i <= seconds * fps; i++) { const t = from + i / fps; change(t - from); seen(t - from, standOf(body, ACTORS[a.kind], a, beatOf(a), t, 0).pose); a.actionTime += 1 / fps; a.x += a.vx / fps; a.z += a.vz / fps; }
}
export const bodyOf = (key: BodyKey): Body => newBody(ACTORS[key]);
