/** A piece of the real land with all that grows on it in Real, for tests that ask its shaders (`stage-run.ts`) where a leaf or a blade stands and what colour it has. */
import * as THREE from "three/webgpu";
import type { FrameView } from "../../src/contract";
import { BLOCKS } from "../../src/content/blocks";
import { sunAtOf } from "../../src/render/core/evening";
import { rememberNodeTypes } from "../../src/render/core/node-types";
import { profileFor } from "../../src/render/core/quality";
import { Crowns } from "../../src/render/styles/real/ground/crowns";
import { Meadow } from "../../src/render/styles/real/ground/meadow";
import { Plants } from "../../src/render/styles/real/ground/plants";
import { groundUniforms } from "../../src/render/styles/real/ground/sheets";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { int, texture, uniform, vec3, type N } from "../../src/render/styles/real/tsl";
import { World } from "../../src/world";
import { LEAVES } from "../../src/world/matter";
import { GROUND_WORDS, LEAF_WORDS, PLANT_WORDS } from "../../src/world/skin";
import { skyOn } from "./real-sky";
import { Stages, type Numbers } from "./stage-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
rememberNodeTypes();
export type Place = readonly [x: number, y: number, z: number];
/** Places of world 7, at the height of the eye of somebody who stands there. */
export const FOREST: Place = [96.5, 51.62, -95.5], PLAIN: Place = [336.5, 52.62, 96.5], BIRCHES: Place = [64.5, 43.62, 16.5], PEAKS: Place = [-143.5, 87.62, -143.5];
/** The foot of a dead shrub in the red canyon. */
export const SHRUB: Place = [262.5, 71, -229.5];
export const noise = buildNoiseTexture(), sky = skyOn(noise);
const world = new World(7);
/** A whole block that nothing can grow into. Leaves do not count. */
export const solid = (x: number, y: number, z: number): boolean => { const id = world.get(x, y, z) & 1023; return id > 0 && !LEAVES[id] && BLOCKS[id].bucket === "opaque" && BLOCKS[id].shape === "cube"; };

const cells = (list: Uint32Array, words: number, keep: (x: number, y: number, z: number) => boolean): Uint32Array => { const out: number[] = []; for (let i = 0; i < list.length; i += words) if (keep(list[i] & 31, (list[i] >>> 10) & 255, (list[i] >>> 5) & 31)) for (let k = 0; k < words; k++) out.push(list[i + k]); return Uint32Array.from(out); };
const skins = new Map<string, any>(), skinOf = (rx: number, rz: number): any => { const key = `${rx},${rz}`; let s = skins.get(key); if (!s) skins.set(key, (s = world.meshRegion(rx, rz).skin)); return s; };
/** The land around a place, only what lies `from` to `to` metres away: a whole wood takes the processor half a minute. `walled`: only turf with something solid beside it. */
function land(at: Place, from: number, to: number, walled: boolean): any[] {
  const out: any[] = [], cx = Math.floor(at[0] / 32), cz = Math.floor(at[2] / 32), reach = Math.ceil(to / 32);
  for (let rx = cx - reach; rx <= cx + reach; rx++) for (let rz = cz - reach; rz <= cz + reach; rz++) {
    const keep = (x: number, y: number, z: number): boolean => { const d = Math.hypot(rx * 32 + x + 0.5 - at[0], y + 0.5 - at[1], rz * 32 + z + 0.5 - at[2]); return d >= from && d <= to && (!walled || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => solid(rx * 32 + x + a, y + 1, rz * 32 + z + b))); }, skin = skinOf(rx, rz);
    out.push({ key: `${rx},${rz}`, x: rx * 32, z: rz * 32, minY: 0, maxY: 128, version: 1, skin: { ...skin, ground: cells(skin.ground, GROUND_WORDS, keep), leaves: cells(skin.leaves, LEAF_WORDS, keep), plants: cells(skin.plants, PLANT_WORDS, keep) } });
  }
  return out;
}
/** Stand-ins for the sheets of leaves: one even leaf everywhere. */
const sheets = (texel: readonly number[]): THREE.DataArrayTexture => { const t = new THREE.DataArrayTexture(Float32Array.from({ length: 4 * 4 * 32 * 4 }, (_, i) => texel[i % 4]), 4, 4, 32); t.type = THREE.FloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };

export interface Look {
  from?: number; to?: number; yaw?: number; pitch?: number; tier?: "high" | "medium" | "low"; mobile?: boolean; phase?: number; time?: number; walled?: boolean;
  /** Around which place the land is cut out, when the eye stands elsewhere. */ ground?: Place;
  /** Relief of the leaves along their twig, 0 to 1. Half is flat. */ relief?: number;
}
/** Everything that grows, seen from a place. The ground is that of the game: blocks, no smooth hills. */
export function stand(eye: Place, look: Look = {}) {
  const { from = 0, to = 6, yaw = 40, pitch = -20, tier = "high", mobile = false, phase = 0.25, time = 12, relief = 0.5 } = look, camera = new THREE.PerspectiveCamera(75, 1.78, 0.08, 400);
  camera.coordinateSystem = THREE.WebGPUCoordinateSystem; camera.updateProjectionMatrix(); camera.position.set(eye[0], eye[1], eye[2]); camera.rotation.set((pitch * Math.PI) / 180, (yaw * Math.PI) / 180, 0, "YXZ"); camera.updateMatrixWorld(true);
  const frame = { time, dt: 1, dayPhase: phase, sunDir: sunAtOf(phase), hush: 0, underwater: false, actors: [], drops: [], target: null, held: null, firstPerson: true, camera: { x: eye[0], y: eye[1], z: eye[2], yaw: camera.rotation.y, pitch: camera.rotation.x, fov: 75 } } as unknown as FrameView; sky.update(frame);
  const ground = groundUniforms(), at = ground.eye.value as THREE.Vector3; at.copy(camera.position); ground.form.value = 0; ground.pixel.value = Math.tan((75 * Math.PI) / 360) / 900;
  const s = frame.sunDir, clock = uniform(time), nodes = { time: clock, hush: uniform(0), cameraPos: uniform(camera.position.clone()), sunDir: uniform(new THREE.Vector3(s.x, s.y, s.z)), daylight: uniform(1) } as any, pieces = land(look.ground ?? eye, from, to, look.walled ?? false), terrain = { land: () => pieces, stamp: 1 } as any, q = profileFor(tier, mobile);
  const colour = sheets([0.064, 0.093, 0.027, 1]), surface = sheets([0.5, relief, 0.6, 1]), stuff = { when: () => Promise.resolve(true), read: (kind: string, layer: N, place: N) => texture(kind === "cardColour" ? colour : surface, place).depth(int(layer)).grad(vec3(0).xy, vec3(0).xy) } as any;
  const d = { nodes, noise, terrain, ground, stuff, sun: sky.lightDir, frame: null } as any, meadow = new Meadow(d, q), crowns = new Crowns(d, q), plants = new Plants(d, q);
  // The sheets of leaves count as arrived.
  for (const c of [crowns, plants]) { const t = (c as any).table, a = t.texture.image.data as Float32Array; for (let row = 2; row * 64 < a.length; row += 3) a[row * 64 + 2] = 1; t.texture.needsUpdate = true; }
  meadow.update(frame, camera); crowns.update(frame, camera, 200); plants.update(frame, camera);
  return { camera, clock, /** Where the shaders take the eye to be. */ eye: at, meadow, crowns, plants };
}
export type Stand = ReturnType<typeof stand>;

/** One mesh through its vertex stage. */
export function grown(s: Stand, mesh: THREE.Mesh) {
  const g = mesh.geometry as THREE.InstancedBufferGeometry, st = new Stages(mesh.material as THREE.Material, g, s.camera, ["realNormal", "realOpen", "realRelief", "realThin", "realRough"]); st.mesh.position.copy(mesh.position); st.mesh.updateMatrixWorld(true);
  const run = (): Record<string, Float32Array> => Object.fromEntries(Object.entries(st.vertex.geometry(g)).map(([k, v]) => [k, v.slice()])), v = run(), each = g.getAttribute("position").count, back = new THREE.Matrix4().multiplyMatrices(s.camera.projectionMatrix, s.camera.matrixWorldInverse).invert(), p = new THREE.Vector4();
  const where = (from: Record<string, Float32Array>, i: number): [number, number, number] => { p.fromArray(from.clip, i * 4).applyMatrix4(back); return [p.x / p.w, p.y / p.w, p.z / p.w]; };
  return { mesh, g, st, v, /** Once more, after something has changed. */ run, /** Corners of an instance. */ each, count: g.instanceCount, total: each * g.instanceCount, where, at: (i: number) => where(v, i) };
}
export type Grown = ReturnType<typeof grown>;
export const alive = (s: Stand, what: "meadow" | "crowns" | "plants"): Grown[] => s[what].meshes.filter((m) => m.visible && (m.geometry as THREE.InstancedBufferGeometry).instanceCount).map((m) => grown(s, m));
/** Every corner of it as if it were a pixel, seen from the front or from behind. */
export function painted(o: Grown, front = 1): Record<string, Float32Array> {
  const given: Record<string, Numbers> = {}; for (const slot of o.st.pixel.inputs) given[slot.name] = o.v[slot.name] ?? new (slot.whole ? Uint32Array : Float32Array)(o.total * slot.size).fill(/front/i.test(slot.name) ? front : 0); return Object.fromEntries(Object.entries(o.st.pixel.run(given, o.total)).map(([k, v]) => [k, v.slice()]));
}
export const light = (c: ArrayLike<number>, i: number): number => c[i] * 0.2126 + c[i + 1] * 0.7152 + c[i + 2] * 0.0722;
export const apart = (a: ArrayLike<number>, b: ArrayLike<number>): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
