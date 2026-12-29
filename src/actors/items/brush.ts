/**
 * Nets of points for things that the Real look draws corner by corner (`trout.ts`, `wares.ts`). A paint is asked by place alone, but here a corner often knows more about
 * itself than where it is: whether it is the middle of a spot or its rim, the cut face of a mushroom or its peel. So whoever draws dips the brush first.
 *
 * Runs in the mesh worker, so nothing may import three.js.
 */
import type { PolySink } from "../mesh/poly";
import { noise3, type Group, type Substance } from "../sculpt/model";
import type { Prim, V3 } from "../sculpt/prims";
import { drawnAs, type Food } from "./grown";

export type P = [number, number, number];
/** Red, green and blue as they are painted, 0 to 255. */
export type Tone = readonly [number, number, number];
export const TAU = Math.PI * 2;
export const clamp = (x: number): number => Math.min(1, Math.max(0, x)), lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** 0 at `a`, 1 at `b`, whichever of them is larger. */
export const soft = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const bell = (x: number, wide: number): number => Math.exp(-((x / wide) ** 2));
export const less = (a: V3, b: V3): P => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], plus = (a: V3, b: V3, k = 1): P => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const cross = (a: V3, b: V3): P => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = (a: V3): P => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** Uneven by a half each way, `f` times for each metre. */
export const cloud = (p: V3, f: number, seed = 0): number => noise3(p[0] * f + seed, p[1] * f + seed, p[2] * f + seed) - 0.5;

export const mix = (a: Tone, b: Tone, t: number): Tone => { const k = clamp(t); return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]; };
export const shade = (a: Tone, by: number): Tone => [a[0] * by, a[1] * by, a[2] * by];
/** A colour on the way through several: `[where, colour]`, in order. */
export function ramp(on: readonly (readonly [number, Tone])[], t: number): Tone { let k = 1; while (k < on.length - 1 && on[k][0] < t) k++; const [a, from] = on[k - 1], [b, to] = on[k]; return mix(from, to, (t - a) / (b - a)); }
/** In steps of four, so that a thing brings some hundred colours along and not thousands. */
const hexOf = (c: Tone): string => `#${c.map((v) => Math.min(252, Math.max(0, Math.round(v / 4) * 4)).toString(16).padStart(2, "0")).join("")}`;

/** Every corner that follows has this colour. */
export type Dip = (c: Tone) => void;
/** `fine` is false for a thing some steps away: there the small things are left out. */
export type Draw = (out: PolySink, fine: boolean, dip: Dip) => void;
/**
 * A part of a thing in the Real look alone. A hand goes on feeling `solids`, as they are in every look. `whole`: the form that is drawn, where it lies so far off them that they
 * would throw a shade on it that nobody can explain.
 */
export function part(name: string, sub: Substance, solids: readonly Prim[], draw: Draw, { whole, food }: { whole?: Group["whole"]; food?: Food } = {}): Group {
  let now = "#808080"; const dip: Dip = (c) => { now = hexOf(c); };
  return { name, sub, color: () => now, add: drawnAs(solids, (out, fine) => draw(out, fine, dip), food), exact: true, looks: ["real"], ...(whole && { whole }) };
}
/** For the smaller parts of a thing whose largest one says for all of them where it is. */
export const nowhere = (): number => 1;

export type Ring = readonly P[];
/**
 * `tint`: the colour of a corner by its ring and its place in it. `lean`: how far its light is turned aside, on toward the next ring and round. `tiled`: every second corner is the
 * middle of a tile of its own. All faces are halved between the others, for along a line from one such corner to the next they would run together into a ridge.
 */
export interface Skin { tint(i: number, j: number, p: P): Tone; lean?(i: number, j: number): readonly [on: number, round: number]; tiled?: boolean }
/** Rings of points as one soft skin. Each goes round from u to v, where u x v leads on to the next one, and closes on itself. A ring that is a single point is an end. */
export function skin(out: PolySink, dip: Dip, rings: readonly Ring[], { tint, lean, tiled }: Skin): void {
  const last = rings.length - 1, n = rings[0].length, end = rings.map((ring) => ring.every((p) => p.every((v, k) => v === ring[0][k])));
  const ids = rings.map((ring, i) => {
    const on = rings[Math.min(last, i + 1)], back = rings[Math.max(0, i - 1)];
    if (!end[i]) return ring.map((p, j) => {
      const round = less(ring[(j + 1) % n], ring[(j + n - 1) % n]), way = less(on[j], back[j]); let to = unit(cross(round, way));
      if (lean) { const [a, b] = lean(i, j); to = unit(plus(plus(to, unit(way), a), unit(round), b)); }
      dip(tint(i, j, p)); return out.vertex(...p, ...to, 0, false);
    });
    // It looks where the faces around it look.
    let to: P = [0, 0, 0]; for (let j = 0; j < n; j++) { const k = (j + 1) % n; to = plus(to, i ? cross(less(back[k], back[j]), less(ring[0], back[j])) : cross(less(on[k], ring[0]), less(on[j], ring[0]))); }
    dip(tint(i, 0, ring[0])); const id = out.vertex(...ring[0], ...unit(to), 0, false); return ring.map(() => id);
  });
  for (let i = 0; i < last; i++) for (let j = 0; j < n; j++) {
    const k = (j + 1) % n; if (tiled && (i + j) % 2 && !end[i] && !end[i + 1]) { out.tri(ids[i][j], ids[i][k], ids[i + 1][j]); out.tri(ids[i][k], ids[i + 1][k], ids[i + 1][j]); continue; }
    if (!end[i]) out.tri(ids[i][j], ids[i][k], ids[i + 1][k]); if (!end[i + 1]) out.tri(ids[i][j], ids[i + 1][k], ids[i + 1][j]);
  }
}
export const same = (p: P, n: number): P[] => Array.from({ length: n }, (): P => [...p]);

type Net = readonly (readonly P[])[];
/** Which way a corner of a net looks: a step along its row, crossed with one on to the next row. */
const looks = (net: Net, i: number, j: number): P => { const row = net[i]; return unit(cross(less(row[Math.min(row.length - 1, j + 1)], row[Math.max(0, j - 1)]), less(net[Math.min(net.length - 1, i + 1)][j], net[Math.max(0, i - 1)][j]))); };
/** A net seen from the side to which it looks, or from behind for `side` -1. `lean`: how far the light of each column is turned aside along its row, as that of a rib is. */
export function sheet(out: PolySink, dip: Dip, net: Net, tint: (i: number, j: number, p: P) => Tone, side: 1 | -1 = 1, lean?: (j: number) => number): void {
  const ids = net.map((row, i) => row.map((p, j) => {
    let n = looks(net, i, j).map((v) => v * side) as P; if (lean) n = unit(plus(n, unit(less(row[Math.min(row.length - 1, j + 1)], row[Math.max(0, j - 1)])), lean(j)));
    dip(tint(i, j, p)); return out.vertex(...p, ...n, 0, false);
  }));
  for (let i = 0; i < net.length - 1; i++) for (let j = 0; j < net[0].length - 1; j++) { const [a, b, c, d] = [ids[i][j], ids[i][j + 1], ids[i + 1][j], ids[i + 1][j + 1]]; if (side > 0) { out.tri(a, b, d); out.tri(a, d, c); } else { out.tri(a, d, b); out.tri(a, c, d); } }
}
/** Something thin that is seen from both sides: a fin, a ribbon. `half`: half of how thick it is at a corner. */
export function film(out: PolySink, dip: Dip, net: Net, half: (i: number, j: number) => number, tint: (i: number, j: number, p: P) => Tone, lean?: (j: number) => number): void {
  const to = net.map((row, i) => row.map((_, j) => looks(net, i, j)));
  for (const side of [1, -1] as const) sheet(out, dip, net.map((row, i) => row.map((p, j) => plus(p, to[i][j], side * half(i, j)))), tint, side, lean);
}
/** Rings about a place, from the outside in: how far out each is, how far up, and its colour. One that is 0 out closes it. A drop, an eye, a stud, a spot. */
export function boss(out: PolySink, dip: Dip, at: V3, up: V3, rings: readonly (readonly [far: number, high: number, c: Tone])[], n: number, shape: (angle: number) => number = () => 1, toward: V3 = [1, 0, 0]): void {
  const u = unit(plus(toward, up, -dot(toward, up))), v = cross(up, u);
  skin(out, dip, rings.map(([far, high]) => { const mid = plus(at, up, high); return far ? Array.from({ length: n }, (_, j): P => { const a = (j / n) * TAU, k = far * shape(a); return plus(plus(mid, u, Math.cos(a) * k), v, Math.sin(a) * k); }) : same(mid, n); }), { tint: (i) => rings[i][2] });
}
