/**
 * A tile of the far land for a look whose near land has no steps: the same hills, trees and towers as in far-tile.ts,
 * but the ground is a net that bends, and a crown is a round, uneven body on a trunk. Every corner has its own way out
 * and its own tone, so grass runs into rock and sand into water.
 */
import { SEA } from "../../contract";
import type { Layout } from "../../world/gen/layout";
import { Relief } from "../../world/gen/relief";
import { TreeKind, tallOf, treesIn, type Tree } from "../../world/gen/trees";
import { ACROSS, CELL, Cuts, DRAWN, FACES, HEM, KIND, NEXT, WOOD, buildings, type FarTile, type Tone, type Tones } from "./far-tile";
import { REGION_SIZE } from "./terrain";

type V3 = readonly [number, number, number];
/** The surface of still water lies a little under the top of its block. */
const WATER = SEA - 0.1;

/** Faces of four corners, each with its way out and its tone, sorted by where they may be left out. */
class Net {
  readonly corners: number[][] = FACES.map(() => []); readonly normals: number[][] = FACES.map(() => []); readonly tones: number[][] = FACES.map(() => []); readonly kinds: number[][] = FACES.map(() => []);
  top = 0;
  quad(f: number, p: readonly V3[], n: readonly V3[], t: readonly Tone[], kind: number | readonly number[] = KIND.land): void {
    for (let i = 0; i < 4; i++) { this.corners[f].push(...p[i]); this.normals[f].push(Math.round(n[i][0] * 127), Math.round(n[i][1] * 127), Math.round(n[i][2] * 127)); this.tones[f].push(...t[i]); this.kinds[f].push(typeof kind === "number" ? kind : kind[i]); this.top = Math.max(this.top, p[i][1]); }
  }
  /** Everything that was cut flat, towers and ruins, comes along as it is. */
  take(hard: FarTile): void {
    for (let f = 0; f < FACES.length; f++) for (let q = hard.from[f]; q < hard.from[f + 1]; q++) for (let v = 0; v < 4; v++) {
      for (let c = 0; c < 3; c++) { this.corners[f].push(hard.corners[q * 12 + v * 3 + c]); this.normals[f].push(FACES[f][c] * 127); this.tones[f].push(hard.tones[q * 3 + c]); }
      this.kinds[f].push(KIND.built);
    }
    this.top = Math.max(this.top, hard.top);
  }
  done(): FarTile {
    const from = [0]; for (const c of this.corners) from.push(from.at(-1)! + c.length / 12);
    return { count: from.at(-1)!, corners: new Float32Array(this.corners.flat()), tones: new Uint8Array(from.at(-1)! * 3), from, top: this.top, normals: new Int8Array(this.normals.flat()), shades: new Uint8Array(this.tones.flat()), kinds: new Uint8Array(this.kinds.flat()) };
  }
}
const mixed = (a: Tone, b: Tone, k: number): Tone => [Math.round(a[0] + (b[0] - a[0]) * k), Math.round(a[1] + (b[1] - a[1]) * k), Math.round(a[2] + (b[2] - a[2]) * k)];
const ease = (a: number, b: number, x: number): number => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
const chance = (x: number, z: number, k: number): number => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(k, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** `tones`: what the look that shows this tile makes of the blocks. */
export function roundTile(layout: Layout, rx: number, rz: number, tones = DRAWN): FarTile {
  const x0 = rx * REGION_SIZE, z0 = rz * REGION_SIZE, net = new Net(), land = new Relief(layout, x0 - NEXT, z0 - NEXT, REGION_SIZE + NEXT * 2);
  // Corners of the net, with one more all round for the slope at the edge. Steps are blocks high, so two places are asked for each.
  const n = ACROSS + 3, high = new Float32Array(n * n), skin: { top: Tone; side: Tone; wet: boolean }[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = x0 + (i - 1) * CELL, z = z0 + (j - 1) * CELL, a = land.at(x - 1, z - 1), b = land.at(x + 1, z + 1), y = (a.top + b.top) / 2 + 1, wet = y < SEA; high[j * n + i] = Math.max(y, WATER);
    const [top, side] = wet ? tones.water() : tones.ground(a.block); skin.push({ top, side, wet });
  }
  const point = (i: number, j: number): V3 => [x0 + (i - 1) * CELL, high[j * n + i], z0 + (j - 1) * CELL];
  const out = (i: number, j: number): V3 => { const gx = (high[j * n + i + 1] - high[j * n + i - 1]) / (CELL * 2), gz = (high[(j + 1) * n + i] - high[(j - 1) * n + i]) / (CELL * 2), l = Math.hypot(gx, 1, gz); return [-gx / l, 1 / l, -gz / l]; };
  const outs: V3[] = [], shades: Tone[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const inside = i > 0 && j > 0 && i < n - 1 && j < n - 1, o: V3 = inside ? out(i, j) : [0, 1, 0], s = skin[j * n + i]; outs.push(o);
    // Where it is too steep for turf, what lies under it looks out.
    shades.push(s.wet ? s.top : mixed(s.top, s.side, ease(0.82, 0.6, o[1]) * 0.85));
  }
  for (let j = 1; j <= ACROSS; j++) for (let i = 1; i <= ACROSS; i++) {
    const at = [[i, j + 1], [i + 1, j + 1], [i + 1, j], [i, j]] as const, k = at.map(([a, b]) => b * n + a);
    net.quad(2, at.map(([a, b]) => point(a, b)), k.map((q) => outs[q]), k.map((q) => shades[q]), k.map((q) => (skin[q].wet ? KIND.water : KIND.land)));
  }
  // The hem at the edge, under which nobody can look.
  const end = ACROSS + 1, down = (p: V3): V3 => [p[0], p[1] - HEM, p[2]];
  for (let i = 1; i <= ACROSS; i++) for (const [f, a, b] of [[0, [end, i + 1], [end, i]], [1, [1, i], [1, i + 1]], [3, [i, end], [i + 1, end]], [4, [i + 1, 1], [i, 1]]] as const) {
    // Where the real land lies a little lower, its upper rim is seen: it has the tone of the ground that it hangs from, all the way down, and says what it is, so that a look can light it like that ground too.
    const p = point(a[0], a[1]), q = point(b[0], b[1]), i0 = a[1] * n + a[0], i1 = b[1] * n + b[0], d = FACES[f], lake = skin[i0].wet && skin[i1].wet;
    net.quad(f, [down(p), down(q), q, p], lake ? [outs[i0], outs[i1], outs[i1], outs[i0]] : [d, d, outs[i1], outs[i0]], [shades[i0], shades[i1], shades[i1], shades[i0]], lake ? KIND.water : KIND.hem);
  }
  const trees = treesIn(layout, land.at, x0, z0, REGION_SIZE);
  for (const t of trees) {
    // A crown is never cut: it belongs to the tile of its trunk.
    if (t.x < x0 || t.z < z0 || t.x >= x0 + REGION_SIZE || t.z >= z0 + REGION_SIZE) continue;
    let near = 0; for (const o of trees) if ((o.x - t.x) * (o.x - t.x) + (o.z - t.z) * (o.z - t.z) < 60) near++;
    tree(net, t, land.at(t.x, t.z).cold > 150, near > 5, tones);
  }
  const hard = new Cuts(x0, z0); buildings(hard, layout, x0, z0, tones); net.take(hard.done());
  return net.done();
}

/** A round body around an upright line: rings of radius and height from below, each of them a little uneven. The last one is its tip. Its light is that of leaves, which look up more than the crown does. */
function crown(net: Net, t: Tree, x: number, z: number, sides: number, rings: readonly (readonly [number, number])[], lit: Tone, side: Tone, rough = 0.3): void {
  // No two trees of a wood have the same green.
  const own = 0.84 + chance(t.x, t.z, 31) * 0.3, dyed = (c: Tone): Tone => [Math.min(255, Math.round(c[0] * own * (0.94 + chance(t.x, t.z, 32) * 0.14))), Math.min(255, Math.round(c[1] * own)), Math.min(255, Math.round(c[2] * own))];
  const turn = chance(t.x, t.z, 1) * 6.283, tip = rings[rings.length - 1][1], foot = rings[0][1], half = (tip - foot) / 2;
  const p: V3[][] = [], o: V3[][] = [], c: Tone[][] = [];
  rings.forEach(([r, y], k) => {
    p.push([]); o.push([]); c.push([]);
    for (let i = 0; i < sides; i++) {
      const a = turn + (i / sides) * 6.2832, d = r * (1 + (chance(t.x + i, t.z, k + 2) - 0.5) * 2 * rough), h = y + (k && r ? (chance(t.x, t.z + i, k + 9) - 0.5) * half * rough * 1.6 : 0), px = Math.sin(a), pz = Math.cos(a);
      const up = (y - foot - half * 0.8) / half, l = Math.hypot(r ? 1 : 0.001, up); p[k].push([x + px * d, h, z + pz * d]); const q = r ? 0.55 : 0, w = (up / l) * 0.55 + 0.5, m = Math.hypot(q, w); o[k].push([(px * q) / m, w / m, (pz * q) / m]); c[k].push(dyed(mixed(side, lit, ease(-0.7, 0.9, up))));
    }
  });
  for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < sides; i++) { const e = (i + 1) % sides; net.quad(2, [p[k][i], p[k][e], p[k + 1][e], p[k + 1][i]], [o[k][i], o[k][e], o[k + 1][e], o[k + 1][i]], [c[k][i], c[k][e], c[k + 1][e], c[k + 1][i]], KIND.crown); }
}
function trunk(net: Net, x: number, z: number, r: number, y0: number, y1: number, bark: Tone): void {
  for (let i = 0; i < 4; i++) { const a = (i / 4) * 6.2832, b = ((i + 1) / 4) * 6.2832, A: V3 = [Math.sin(a), 0, Math.cos(a)], B: V3 = [Math.sin(b), 0, Math.cos(b)], q = (d: V3, y: number): V3 => [x + d[0] * r, y, z + d[2] * r]; net.quad(2, [q(A, y0), q(B, y0), q(B, y1), q(A, y1)], [A, B, B, A], [bark, bark, bark, bark], KIND.trunk); }
}
/**
 * As tall and as wide as the real tree. In the middle of a wood nobody sees the trunk, and fewer sides will do. The drawn
 * looks paint the shade of a crown; here the light makes most of it, and leaves let some through.
 */
function tree(net: Net, t: Tree, snowed: boolean, inside: boolean, tones: Tones): void {
  const h = tallOf(t), x = t.x + 0.5, z = t.z + 0.5, y = t.y + 1, wood = WOOD[t.kind], bark = tones.tone(`${wood}_log`), [leaf, side] = tones.pair(`${wood}_leaves`, `${wood}_leaves`, 1, 0.78), lit = snowed ? tones.tone("snow_block", "top", 0.9) : leaf, top = y + h, size = 1.06 + chance(t.x, t.z, 21) * 0.22, // a look tears the rim of a crown, which takes some of it away
     n = inside ? 5 : 6;
  const body = (r: number, y0: number, y1: number, sides = n): void => crown(net, t, x, z, sides, inside ? [[r * 0.62 * size, y0 + (y1 - y0) * 0.02], [r * size, y0 + (y1 - y0) * 0.48], [0, y1]] : [[r * 0.5 * size, y0], [r * size, y0 + (y1 - y0) * 0.36], [r * 0.78 * size, y0 + (y1 - y0) * 0.76], [0, y1]], lit, side);
  const cone = (r: number, y0: number, y1: number, sides = n): void => crown(net, t, x, z, sides, [[r * 0.8 * size, y0], [r * size, y0 + (y1 - y0) * 0.12], [r * 0.5 * size, y0 + (y1 - y0) * 0.55], [0, y1]], lit, side, 0.12);
  /** The crown of an old tree: it closes below its widest place, and is a dome and not a tent. Even in a wood it stands above the others. */
  const dome = (r: number, y0: number, y1: number, sides: number): void => crown(net, t, x, z, sides, [[r * 0.42, y0], [r * 0.95, y0 + (y1 - y0) * 0.24], [r, y0 + (y1 - y0) * 0.45], [r * 0.72, y0 + (y1 - y0) * 0.8], [0, y1]], lit, side, 0.2);
  switch (t.kind) {
    case TreeKind.Oak: case TreeKind.Birch: if (!inside) trunk(net, x, z, 0.4, y - 1, top - 2.5, bark); body(2.75, top - 3.6, top + 1); return;
    case TreeKind.SwampOak: trunk(net, x, z, 0.45, y - 1, top - 1.6, bark); body(3.2, top - 2.6, top + 0.7); return;
    case TreeKind.Spruce: if (!inside) trunk(net, x, z, 0.35, y - 1, y + 2.6, bark); cone(h > 9 ? 2.9 : 2.4, y + 1.6, top + 1.2); return;
    case TreeKind.BigOak: trunk(net, x, z, 0.55, y - 1, top - 2.8, bark); body(4.4, top - 4.8, top + 1.6, 7); return;
    case TreeKind.GiantOak: trunk(net, x, z, 1.3, y - 1, y + h * 0.66, bark); dome(7.8 * size, y + h * 0.5, top + 3, 9); return;
    case TreeKind.GiantSpruce: trunk(net, x + 0.5, z + 0.5, 1, y - 1, y + h * 0.36, bark); cone(4.8, y + h * 0.28, top + 1.4, 8); return;
    // Any other kind of tree: a wide, low roof of leaves.
    default: trunk(net, x, z, 0.45, y - 1, top + 0.5, bark); body(3.7, top + 0.2, top + 2.4, 7);
  }
}
