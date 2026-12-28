/** Aiming ray: walks the grid cell by cell, then tests the real boxes of whatever stands in each cell. */
import { stateId, type BlockState, type Face } from "../contract";
import { SHAPE, ShapeCode } from "./blockinfo";
import { linksAt, pickBoxes } from "./shapes";

export interface RayHit {
  x: number; y: number; z: number;
  state: BlockState;
  /** Side that was struck. The cell to place against is (x, y, z) + normal of this face. */
  face: Face;
  distance: number;
  /** World position of the hit. */
  px: number; py: number; pz: number;
}
export interface RayOptions { /** Also stop at water and glowspring surfaces. */ liquids?: boolean }

export function raycast(
  get: (x: number, y: number, z: number) => BlockState,
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  maxDistance: number, options: RayOptions = {},
): RayHit | null {
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (!(len > 0)) return null;
  dx /= len; dy /= len; dz /= len;
  let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
  const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
  const ix = dx === 0 ? Infinity : Math.abs(1 / dx), iy = dy === 0 ? Infinity : Math.abs(1 / dy), iz = dz === 0 ? Infinity : Math.abs(1 / dz);
  let tx = dx === 0 ? Infinity : (dx > 0 ? x + 1 - ox : ox - x) * ix;
  let ty = dy === 0 ? Infinity : (dy > 0 ? y + 1 - oy : oy - y) * iy;
  let tz = dz === 0 ? Infinity : (dz > 0 ? z + 1 - oz : oz - z) * iz;
  let entered = 0;                        // distance at which the ray entered the current cell
  let face: Face = 2;                     // side of the current cell the ray came through
  while (entered <= maxDistance) {
    const state = get(x, y, z);
    if (state !== 0) {
      if (options.liquids && SHAPE[stateId(state)] === ShapeCode.Liquid) return hit(x, y, z, state, face, entered);
      let best = Infinity, bestFace: Face = face;
      for (const b of pickBoxes(state, linksAt(get, x, y, z, state))) {
        const t = slab(ox - x, oy - y, oz - z, dx, dy, dz, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
        if (t < best) { best = t; bestFace = slabFace >= 0 ? (slabFace as Face) : face; }
      }
      if (best <= maxDistance) return hit(x, y, z, state, bestFace, best);
    }
    if (tx <= ty && tx <= tz) { x += sx; entered = tx; tx += ix; face = sx > 0 ? 1 : 0; }
    else if (ty <= tz) { y += sy; entered = ty; ty += iy; face = sy > 0 ? 3 : 2; }
    else { z += sz; entered = tz; tz += iz; face = sz > 0 ? 5 : 4; }
  }
  return null;

  function hit(cx: number, cy: number, cz: number, state: BlockState, f: Face, t: number): RayHit {
    return { x: cx, y: cy, z: cz, state, face: f, distance: t, px: ox + dx * t, py: oy + dy * t, pz: oz + dz * t };
  }
}

let slabFace = -1;
/** Distance to a box, or Infinity. Sets slabFace to the entry side, or -1 when the ray starts inside. */
function slab(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number {
  let near = 0, far = Infinity;
  slabFace = -1;
  for (let a = 0; a < 3; a++) {
    const o = a === 0 ? ox : a === 1 ? oy : oz, d = a === 0 ? dx : a === 1 ? dy : dz;
    const lo = a === 0 ? x0 : a === 1 ? y0 : z0, hi = a === 0 ? x1 : a === 1 ? y1 : z1;
    if (d === 0) { if (o < lo || o > hi) return Infinity; continue; }
    const t0 = ((d > 0 ? lo : hi) - o) / d, t1 = ((d > 0 ? hi : lo) - o) / d;
    if (t0 > near) { near = t0; slabFace = a * 2 + (d > 0 ? 1 : 0); }
    if (t1 < far) far = t1;
    if (near > far) return Infinity;
  }
  return near;
}
