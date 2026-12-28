/** Lids of the two block levels. The painted lid lies behind the eye and turns half round to cover it, so a sleeping or
 * fallen animal closes its eyes there too. From level 3 on the round lids of `eyes.ts` do this. */
import { add, cross, dot, mul, norm, shade, sub, type RGB, type V3 } from './math';
import type { Hold, Sheet } from './sheet';

export interface Lid { /** Where it turns: behind the eye. */ at: V3; axis: V3; bone: string }
export interface Quad { corners: V3[]; n: V3 }

export const lidAxis = (look: V3): V3 => { const s = cross([0, 1, 0], look); return Math.hypot(...s) < 0.2 ? [1, 0, 0] : norm(s); };
/** Half a turn about the lid's axis. The same turn hides the lid and brings it back. */
const half = (v: V3, axis: V3): V3 => sub(mul(axis, 2 * dot(axis, v)), v);

/** Adds the lid for some faces of an eye, lying in its hidden place. The lowest row is the dark line of the lashes. */
export function buildLid(sheet: Sheet, lid: Lid, quads: Quad[], color: RGB, over: number, hold: Hold): void {
  const low = Math.min(...quads.map(q => q.corners.reduce((s, c) => s + c[1], 0) / 4)), one = quads.every(q => q.corners.reduce((s, c) => s + c[1], 0) / 4 < low + 1e-4);
  // Lifted off every face that meets at a corner, and a little past the edge: no line of the open eye is left to see.
  const point = (c: V3): string => c.map(v => Math.round(v * 1e4)).join(), turned = new Map<string, V3[]>(), all = quads.flatMap(q => q.corners), middle = mul(all.reduce((s, c) => add(s, c), [0, 0, 0] as V3), 1 / all.length);
  for (const { corners, n } of quads) for (const c of corners) { const list = turned.get(point(c)) ?? []; if (!list.some(m => dot(m, n) > 0.9)) list.push(n); turned.set(point(c), list); }
  const lift = (c: V3): V3 => { const ns = turned.get(point(c))!, out = sub(c, middle), flat = ns.reduce((v, n) => sub(v, mul(n, dot(v, n))), out); return add(c, mul(add(ns.reduce((v, n) => add(v, n), [0, 0, 0] as V3), flat.map(v => Math.abs(v) < 1e-5 ? 0 : Math.sign(v) * 1.4) as V3), over)); };
  for (const { corners, n } of quads) {
    const lash = corners.reduce((s, c) => s + c[1], 0) / 4 < low + 1e-4;
    sheet.face(corners.map(c => add(lid.at, half(sub(lift(c), lid.at), lid.axis))), shade(color, one ? 0.6 : lash ? 0.42 : 0.94), hold, half(n, lid.axis));
  }
}
