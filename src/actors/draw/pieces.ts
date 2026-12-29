/**
 * Where the pieces of a posed mesh are, without asking each of its corners. A mesh is cut once into pieces of some centimetres. Each has a box
 * around it in the rest pose, and the matrices of the pose texture put that box where the graphics card puts the piece.
 */
import type * as THREE from "three/webgpu";
import { HEART, TONGUE } from "./nodes";
import { HEADER, type PosePalette } from "./palette";

/** Metres of a piece at rest. Long triangles make longer ones. */
const LONG = 0.08;
/** Triangles looked at in one frame, in a millisecond or two. A sleeve before the eye has tens of thousands. */
const SLICE = 6000;
/** Wind blows a corner about in three directions at once, half as far upwards. */
const BLOWN = 1.5;
interface Piece { box: Float32Array; bones: number[]; sway: number }

function* cut(g: THREE.BufferGeometry): Generator<undefined, Piece[]> {
  const of = (name: string): ArrayLike<number> | undefined => g.getAttribute(name)?.array, index = g.getIndex()!.array, at = of("position")!, size = g.getAttribute("position").itemSize, bones = of("bones"), pull = of("pull"), bind = of("bind"), paint = of("paint");
  const found = new Map<number, Piece & { moved: Uint8Array }>(), flames = [TONGUE, HEART].map(([r, g, b]) => (r << 16) | (g << 8) | b);
  for (let t = 0; t < index.length; t += 3) {
    if (t && t % (SLICE * 3) === 0) yield;
    const i0 = index[t] * size, i1 = index[t + 1] * size, i2 = index[t + 2] * size, c = index[t] * 4;
    // Fire throws no shadow, and in the map its tongues are folded away.
    if (paint && flames.includes((paint[c] << 16) | (paint[c + 1] << 8) | paint[c + 2])) continue;
    let key = bones ? bones[c] : bind![c]; for (let n = 0; n < 3; n++) key = key * 64 + ((Math.floor((at[i0 + n] + at[i1 + n] + at[i2 + n]) / 3 / LONG) + 32) & 63);
    let p = found.get(key); if (!p) found.set(key, (p = { box: Float32Array.of(Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity), bones: [], sway: 0, moved: new Uint8Array(256) }));
    for (let k = 0; k < 3; k++) {
      const i = index[t + k], o = i * 4;
      // Four bones with their shares on bodies, two and the mix of them on items.
      if (bones) for (let n = 0; n < 4; n++) { if (pull![o + n]) p.moved[bones[o + n]] = 1; }
      else { if (bind![o + 2] < 255) p.moved[bind![o]] = 1; if (bind![o + 2]) p.moved[bind![o + 1]] = 1; p.sway = Math.max(p.sway, bind![o + 3] / 255); }
      for (let n = 0; n < 3; n++) { const v = at[i * size + n]; if (v < p.box[n]) p.box[n] = v; if (v > p.box[n + 3]) p.box[n + 3] = v; }
    }
  }
  for (const p of found.values()) p.moved.forEach((is, b) => { if (is) p.bones.push(b); });
  return [...found.values()].map(({ box, bones, sway }) => ({ box, bones, sway }));
}

/** By the list of triangles: it stays the same when a mesh gets new buffers. */
const known = new WeakMap<object, { work: ReturnType<typeof cut>; pieces: Piece[] | null }>();
const corners: number[] = [];
/**
 * Calls `each` with the corners around every piece of every copy that is drawn, in the world, and how far wind may blow them from there.
 * False while a new mesh is still being cut: ask again in the next frame.
 */
export function piecesOf(mesh: THREE.Mesh, palette: PosePalette, each: (corners: readonly number[], sway: number) => void): boolean {
  const g = mesh.geometry as THREE.InstancedBufferGeometry, key = g.getIndex()!.array, rows = g.getAttribute("aBase").array, m = palette.data; let k = known.get(key); if (!k) known.set(key, (k = { work: cut(g), pieces: null }));
  if (!k.pieces) { const next = k.work.next(); if (!next.done) return false; k.pieces = next.value; }
  for (let n = 0; n < g.instanceCount; n++) for (const { box, bones, sway } of k.pieces) {
    corners.length = 0;
    for (const b of bones) {
      const o = (rows[n] + HEADER + b * 3) * 4;
      // An arm that does not show is folded into one point behind the eye.
      if (Math.abs(m[o]) + Math.abs(m[o + 1]) + Math.abs(m[o + 2]) < 1e-6) continue;
      for (let c = 0; c < 8; c++) { const x = box[c & 1 ? 3 : 0], y = box[c & 2 ? 4 : 1], z = box[c & 4 ? 5 : 2]; for (let r = o; r < o + 12; r += 4) corners.push(m[r] * x + m[r + 1] * y + m[r + 2] * z + m[r + 3]); }
    }
    if (corners.length) each(corners, sway * m[rows[n] * 4 + 3] * BLOWN);
  }
  return true;
}
