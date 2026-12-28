/** Axis-separated box movement. Boxes are gathered over the whole swept space, so no speed can pass through a wall. */
import { blockDef } from "../content/blocks";
import { GLOWSPRING, LAVA, isFalling, isLiquid, liquidLevel } from "./variants";
import { stateId } from "../contract";
import type { WorldPort } from "./world-port";

/** x and z are the centre, y is the soles. */
export interface Body { x: number; y: number; z: number; half: number; height: number }
export interface Contact { x: boolean; z: boolean; floor: boolean; ceiling: boolean; stepped: number }

const EPS = 1e-7;
/** World-space boxes of the current query, six numbers each. Reused to keep the 60 Hz path free of garbage. */
const found: number[] = [];

function gather(w: WorldPort, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
  found.length = 0;
  const ax = Math.floor(x0), bx = Math.floor(x1), ay = Math.floor(y0) - 1, by = Math.floor(y1), az = Math.floor(z0), bz = Math.floor(z1);
  for (let x = ax; x <= bx; x++) for (let z = az; z <= bz; z++) {
    // A column that has not arrived yet is a wall: nobody may fall out of the world while it streams.
    if (!w.isLoaded(x, z)) { found.push(x, -64, z, x + 1, 256, z + 1); continue; }
    for (let y = ay; y <= by; y++) {
      if (!blockDef(w.get(x, y, z)).solid) continue;
      for (const b of w.boxesAt(x, y, z)) found.push(x + b.x0, y + b.y0, z + b.z0, x + b.x1, y + b.y1, z + b.z1);
    }
  }
}

/** Largest part of a move along one axis (0 x, 1 y, 2 z) that touches nothing new. */
function clip(b: Body, axis: 0 | 1 | 2, d: number): number {
  const lo = [b.x - b.half, b.y, b.z - b.half], hi = [b.x + b.half, b.y + b.height, b.z + b.half];
  const u = axis === 0 ? 1 : 0, v = axis === 2 ? 1 : 2;
  for (let i = 0; i < found.length; i += 6) {
    if (hi[u] <= found[i + u] + EPS || lo[u] >= found[i + 3 + u] - EPS) continue;
    if (hi[v] <= found[i + v] + EPS || lo[v] >= found[i + 3 + v] - EPS) continue;
    if (d > 0) { const gap = found[i + axis] - hi[axis]; if (gap >= -EPS && gap < d) d = Math.max(0, gap); }
    else { const gap = found[i + 3 + axis] - lo[axis]; if (gap <= EPS && gap > d) d = Math.min(0, gap); }
  }
  return d;
}

function slide(b: Body, dx: number, dz: number): [number, number] {
  // The longer axis goes first so a diagonal run along a wall never snags on block seams.
  if (Math.abs(dx) >= Math.abs(dz)) { const x = clip(b, 0, dx); b.x += x; const z = clip(b, 2, dz); b.z += z; return [x, z]; }
  const z = clip(b, 2, dz); b.z += z; const x = clip(b, 0, dx); b.x += x; return [x, z];
}

/**
 * Moves a body and reports what it touched. With stepUp above 0 a body that stands on something climbs ledges up to
 * that height, and stays glued when walking down them.
 */
export function moveBody(w: WorldPort, b: Body, dx: number, dy: number, dz: number, stepUp: number, grounded: boolean): Contact {
  const pad = stepUp + 0.01;
  gather(w, b.x - b.half + Math.min(0, dx), b.y + Math.min(0, dy) - pad, b.z - b.half + Math.min(0, dz),
    b.x + b.half + Math.max(0, dx), b.y + b.height + Math.max(0, dy) + pad, b.z + b.half + Math.max(0, dz));
  const gotY = clip(b, 1, dy); b.y += gotY;
  let floor = dy < 0 && gotY > dy;
  const ceiling = dy > 0 && gotY < dy;
  const x0 = b.x, y0 = b.y, z0 = b.z;
  let [gx, gz] = slide(b, dx, dz);
  let stepped = 0;
  if (stepUp > 0 && grounded && dy <= 0 && (gx !== dx || gz !== dz)) {
    const x1 = b.x, z1 = b.z, flat = gx * gx + gz * gz;
    b.x = x0; b.z = z0;
    b.y = y0 + clip(b, 1, stepUp);
    const [sx, sz] = slide(b, dx, dz);
    b.y += clip(b, 1, y0 - b.y);
    if (sx * sx + sz * sz > flat + 1e-9) { gx = sx; gz = sz; stepped = b.y - y0; floor = true; }
    else { b.x = x1; b.y = y0; b.z = z1; }
  }
  if (stepUp > 0 && grounded && !floor && dy <= 0) {
    const down = clip(b, 1, -stepUp);
    if (down > -stepUp) { b.y += down; stepped = down; floor = true; }
  }
  return { x: gx !== dx, z: gz !== dz, floor, ceiling, stepped };
}

/** Whether a box overlaps anything solid. */
export function blocked(w: WorldPort, x: number, y: number, z: number, half: number, height: number): boolean {
  gather(w, x - half, y, z - half, x + half, y + height, z + half);
  for (let i = 0; i < found.length; i += 6) {
    if (x + half > found[i] + EPS && x - half < found[i + 3] - EPS && y + height > found[i + 1] + EPS && y < found[i + 4] - EPS
      && z + half > found[i + 2] + EPS && z - half < found[i + 5] - EPS) return true;
  }
  return false;
}
/** Something to stand on within `depth` below the soles. */
export const supported = (w: WorldPort, x: number, y: number, z: number, half: number, depth: number) =>
  blocked(w, x, y - depth, z, half, depth - 0.001);

/** Shortens a crouched step so the body never leaves its ledge. */
export function guardEdge(w: WorldPort, b: Body, dx: number, dz: number): [number, number] {
  const depth = 0.62, ok = (x: number, z: number) => supported(w, b.x + x, b.y, b.z + z, b.half, depth);
  if (ok(dx, dz)) return [dx, dz];
  const shrink = (v: number) => (Math.abs(v) < 0.004 ? 0 : v * 0.5);
  while (dx !== 0 && !ok(dx, 0)) dx = shrink(dx);
  while (dz !== 0 && !ok(dx, dz)) dz = shrink(dz);
  return [dx, dz];
}

/** 0 dry, 1 water, 2 glowspring, 3 lava at one point. */
export function liquidAt(w: WorldPort, x: number, y: number, z: number): 0 | 1 | 2 | 3 {
  const cy = Math.floor(y), s = w.get(Math.floor(x), cy, Math.floor(z));
  if (!isLiquid(s)) return 0;
  const above = isLiquid(w.get(Math.floor(x), cy + 1, Math.floor(z)));
  const surface = above || isFalling(s) ? 1 : 0.9 - liquidLevel(s) * 0.11;
  if (y - cy > surface) return 0;
  const id = stateId(s);
  return id === GLOWSPRING ? 2 : id === LAVA ? 3 : 1;
}
