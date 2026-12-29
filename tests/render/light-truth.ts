/**
 * Light followed path by path with random numbers: the slow and plain way, which needs no grid of faces, no memory and no filter. It sees the same blocks, colours, sun and
 * sky as the shaders of the game and shares nothing else with them, so it can tell whether what they find is true.
 */
import type * as THREE from "three/webgpu";
import { matterTable } from "../../src/render/styles/real/tracer";
import { ROOM, colours, type Rig } from "./light-rig";

type P3 = readonly [number, number, number];
const { x: X, y: Y, z: Z, w: W, h: H } = ROOM, up: P3 = [0, 1, 0], front: P3 = [0, 0, 1];
/** Patches of the measured room that the sun does not reach, by two corners and the way they look. */
export const SPOTS: Record<string, readonly [P3, P3, P3]> = {
  "floor by the left wall": [[1, Y, 14], [4, Y, 18], up], "floor by the right wall": [[13, Y, 14], [16, Y, 18], up], "floor in the middle": [[7, Y, 18], [11, Y, 22], up],
  "shaded front of the left column": [[4, Y + 1, 12], [6, Y + 4, 12], front], "shaded front of the right column": [[10, Y + 1, 9], [12, Y + 6, 9], front], "side of the left column": [[4, Y + 1, 10], [4, Y + 4, 12], [-1, 0, 0]],
  "far wall": [[1, Y + 7, Z], [6, Y + 10, Z], front], ceiling: [[3, Y + H, 12], [13, Y + H, 18], [0, -1, 0]], "left wall": [[X, Y + 2, 8], [X, Y + 7, 16], [1, 0, 0]], "right wall": [[X + W, Y + 2, 8], [X + W, Y + 7, 16], [-1, 0, 0]],
};
/** Soft light on a patch of a surface, by its two corners and the way it looks. Sun that falls on the patch itself is not counted, nor are small lamps. */
export function truth(r: Rig, [a, b, n]: readonly [P3, P3, P3], paths: number): number[] {
  let seed = 0x2545f491; const luck = (): number => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), seed | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  const o = r.volume.occupancy, table = matterTable(colours()), sunlight = (r.sky.lightColor as unknown as { value: THREE.Vector3 }).value.toArray(), L = (r.sky.lightDir as unknown as { value: THREE.Vector3 }).value.toArray(), sum = [0, 0, 0];
  for (let k = 0; k < paths; k++) {
    let p = a.map((c, i) => c + (b[i] - c) * luck()), axis = n.findIndex((c) => c !== 0), sign = n[axis], part = [1, 1, 1];
    for (let bounce = 0; bounce < 24; bounce++) {
      // The first rays are spread evenly, for less noise; all later ones go by chance alone.
      const u = bounce ? luck() : (k + 0.5) / paths, turn = (bounce ? luck() : (k * 0.618034) % 1) * Math.PI * 2, flat = Math.sqrt(u), d = [0, 0, 0]; d[axis] = sign * Math.sqrt(1 - u); d[(axis + 1) % 3] = flat * Math.cos(turn); d[(axis + 2) % 3] = flat * Math.sin(turn); p[axis] += sign * 1e-3;
      const hit = o.march(p[0], p[1], p[2], d[0], d[1], d[2], 100); if (!hit) { const s = r.glow(d); for (let c = 0; c < 3; c++) sum[c] += part[c] * s[c] * Math.PI; break; }
      p = p.map((c, i) => c + d[i] * hit.t); axis = hit.axis; sign = d[axis] > 0 ? -1 : 1;
      const line = hit.id * 24 + (axis === 1 ? (sign > 0 ? 8 : 16) : 0), slant = L[axis] * sign, q = [...p]; q[axis] += sign * 1e-3; for (let c = 0; c < 3; c++) sum[c] += part[c] * table[line + 4 + c] * Math.PI; part = part.map((c, i) => c * table[line + i]);
      if (slant > 0 && !o.march(q[0], q[1], q[2], L[0], L[1], L[2], 100)) for (let c = 0; c < 3; c++) sum[c] += part[c] * sunlight[c] * slant;
      // Weak paths end by the throw of a die, and those that go on count for them as well.
      if (bounce > 1) { const go = Math.min(0.95, Math.max(...part) * 1.5); if (luck() > go) break; part = part.map((c) => c / go); }
    }
  }
  return sum.map((s) => s / paths);
}
