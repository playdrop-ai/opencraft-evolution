/**
 * What a finger on the glass lies on, and the way the view has to turn so that the marks rest on it. Only numbers in and
 * out: the turned view is an input like any other, so a shared world hears nothing new.
 */
import type { BlockState, Vec3 } from "../contract";
import type { AimBody } from "./feel";

/** The camera of the picture under the finger. `fov` is its upright angle in degrees. */
export interface Lens { x: number; y: number; z: number; yaw: number; pitch: number; fov: number }
/** A block under a finger: the spot on it to look at. */
export interface Touched extends Vec3 {
  /** The marks rest on it already, and on the same side of it. */
  aimed: boolean; side: boolean;
  /** The block itself. */
  cell: Vec3;
  /** In a shared world somebody may take it away before the view has come round. */
  there(): boolean;
}
/** `body`: a creature stands in between. Null: nothing within reach. */
export type Under = Touched | "body" | null;

interface Hit { x: number; y: number; z: number; face: number; distance: number }
export interface Scene {
  lens: Lens;
  /** Width by height of the picture. */
  aspect: number;
  /** The maker's own eyes. The camera stands elsewhere when it looks over the shoulder. */
  eye: Vec3; reach: number;
  world: { get(x: number, y: number, z: number): BlockState; raycast(x: number, y: number, z: number, dx: number, dy: number, dz: number, reach: number): Hit | null };
  bodies: Iterable<AimBody>;
  /** The block the marks rest on. */
  aim: (Vec3 & { face?: number }) | null;
}
const FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;
/** How far the spot moves from under the finger to the middle of that side. An aim on the very edge slips off with the next step. */
const INWARD = 0.35;

/** The ray through a point of the picture, -1..1 to the right and up. */
export function through({ yaw, pitch, fov }: Lens, aspect: number, u: number, v: number): [number, number, number] {
  const tall = Math.tan((fov * Math.PI) / 360) * v, wide = Math.tan((fov * Math.PI) / 360) * aspect * u;
  const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
  const x = -sy * cp + cy * wide + sy * sp * tall, y = sp + cp * tall, z = -cy * cp - sy * wide + cy * sp * tall, len = Math.hypot(x, y, z);
  return [x / len, y / len, z / len];
}
/** The view from an eye to a point. */
export function toward(eye: Vec3, to: Vec3): { yaw: number; pitch: number } {
  const x = to.x - eye.x, y = to.y - eye.y, z = to.z - eye.z;
  return { yaw: Math.atan2(-x, -z), pitch: Math.atan2(y, Math.hypot(x, z)) };
}

export function underFinger(s: Scene, u: number, v: number): Under {
  const { lens, eye, world, reach } = s, d = through(lens, s.aspect, u, v), back = Math.hypot(lens.x - eye.x, lens.y - eye.y, lens.z - eye.z);
  const hit = world.raycast(lens.x, lens.y, lens.z, d[0], d[1], d[2], reach + back);
  for (const b of s.bodies) if (meets(lens, d, b) < (hit?.distance ?? reach + back)) return "body";
  if (!hit) return null;
  const { x, y, z } = hit, was = world.get(x, y, z) & 0x3ff, there = () => (world.get(x, y, z) & 0x3ff) === was, cell = { x, y, z };
  const px = lens.x + d[0] * hit.distance, py = lens.y + d[1] * hit.distance, pz = lens.z + d[2] * hit.distance;
  if (s.aim && s.aim.x === x && s.aim.y === y && s.aim.z === z) return { x: px, y: py, z: pz, aimed: true, side: s.aim.face === undefined || s.aim.face === hit.face, cell, there };
  const n = FACES[hit.face] ?? FACES[2], to = (at: number, cell: number, across: boolean) => (across ? at + (cell + 0.5 - at) * INWARD : at);
  const spots: [number, number, number][] = [
    [to(px, x, !n[0]), to(py, y, !n[1]), to(pz, z, !n[2])], [px, py, pz],
    [x + 0.5, y + 0.5, z + 0.5], ...FACES.map(([a, b, c]): [number, number, number] => [x + 0.5 + a * 0.48, y + 0.5 + b * 0.48, z + 0.5 + c * 0.48]),
  ];
  // Seen over the shoulder a block may be hidden from the maker, or too far for the arms although it looks close.
  for (const [sx, sy, sz] of spots) {
    const seen = world.raycast(eye.x, eye.y, eye.z, sx - eye.x, sy - eye.y, sz - eye.z, reach);
    if (seen && seen.x === x && seen.y === y && seen.z === z) return { x: sx, y: sy, z: sz, aimed: false, side: false, cell, there };
  }
  return null;
}
/** Distance along the ray to a body, or Infinity. */
function meets(o: Vec3, d: readonly number[], b: AimBody): number {
  let near = 0, far = Infinity;
  for (const [from, way, low, high] of [[o.x, d[0], b.x - b.wide / 2, b.x + b.wide / 2], [o.y, d[1], b.y, b.y + b.tall], [o.z, d[2], b.z - b.wide / 2, b.z + b.wide / 2]]) {
    if (Math.abs(way) < 1e-9) { if (from < low || from > high) return Infinity; continue; }
    const a = (low - from) / way, c = (high - from) / way;
    near = Math.max(near, Math.min(a, c)); far = Math.min(far, Math.max(a, c));
  }
  return near <= far && near > 0 ? near : Infinity;       // the one that carries the maker is not in the way
}
