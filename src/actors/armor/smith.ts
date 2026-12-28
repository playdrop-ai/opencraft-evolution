/**
 * Bends sheets around a body. Everything is made for the body at rest, arms stretched out, and hangs on the body's own bones, so
 * armor moves as the body does. The fine triangles and the few for far away share one list of corners.
 */
export type V3 = [number, number, number];
/** Which bones a point follows, and how much. */
export type Weigh = (p: V3) => readonly (readonly [string, number])[];
/** What a part is made of: the metal itself, its rolled edge, straps, and a stud. */
export const PLATE = 0, TRIM = 1, STRAP = 2, STUD = 3, /** Its colour lies on the drawing of the Pixel look. */ DRAWN = 4;

export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const step = (a: number, b: number, x: number): number => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
export const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/** A line through a limb with a front and a side to it. */
export interface Axis { o: V3; /** Along the limb. */ a: V3; /** Where the angle is 0. */ u: V3; /** Where the angle is a quarter turn. */ v: V3 }
export interface Rim { /** How far the edge stands out, and how deep it folds in. */ out: number; deep: number; sub?: number }
export interface Loft {
  on: Axis;
  /** Middle of the slice, along `u` and `v`. */
  mid?: (t: number) => readonly [number, number];
  /** Where the sheet begins and ends along the axis, for each angle. */
  from: (f: number) => number; to: (f: number) => number;
  r: (t: number, f: number) => number;
  /** Angles it spans. Left out, it goes all the way round. */
  arc?: readonly [number, number];
  rows: number; cols: number; weigh: Weigh; sub?: number;
  /** Rows draw together toward the end, where the sheet closes like a dome. */
  dome?: boolean;
  low?: Rim; high?: Rim; sides?: Rim;
  /** Share of open sky over a row, 0 at the beginning to 1 at the end. */
  open?: (s: number) => number;
}

export class Suit {
  readonly spot: number[] = []; readonly look: number[] = []; readonly bones: number[] = []; readonly pull: number[] = [];
  /** Piece, matter, open sky and tint for every corner; in the Pixel look the last two are a place on the drawing, in texels. */
  readonly kind: number[] = [];
  readonly near: number[] = []; readonly far: number[] = [];
  piece = 0;
  /** 0..1, given to the corners that follow: blocks differ a little from each other. */
  tint = 0;
  /** Whether what comes next is for far away. */
  coarse = false;
  /** For phones: rims of two folds and no rivets, because a phone shows neither. */
  light = false;
  constructor(private readonly slot: (bone: string) => number) {}
  get corners(): number { return this.spot.length / 3; }

  corner(p: V3, n: V3, weigh: Weigh, sub: number, open: number): number {
    const at = this.corners, w = weigh(p).filter(([, k]) => k > 0.01).slice(0, 4), all = w.reduce((s, [, k]) => s + k, 0) || 1;
    this.spot.push(...p); this.look.push(...n); this.kind.push(this.piece, sub, open, this.tint);
    for (let k = 0; k < 4; k++) { this.bones.push(w[k] ? this.slot(w[k][0]) : 0); this.pull.push(w[k] ? w[k][1] / all : 0); }
    return at;
  }
  triangle(a: number, b: number, c: number): void { (this.coarse ? this.far : this.near).push(a, b, c); }

  /** A grid of points as one smooth sheet. `ring` joins the last column to the first. Points outward where `out` points. */
  sheet(rows: readonly (readonly V3[])[], ring: boolean, weigh: Weigh, sub: number, open: (row: number) => number, turn: boolean): void {
    const w = rows[0].length, h = rows.length, n: V3[] = Array.from({ length: w * h }, () => [0, 0, 0]), quads: [number, number, number, number][] = [];
    for (let y = 0; y + 1 < h; y++) for (let x = 0; x < (ring ? w : w - 1); x++) {
      const q: [number, number, number, number] = [y * w + x, y * w + ((x + 1) % w), (y + 1) * w + ((x + 1) % w), (y + 1) * w + x]; quads.push(q);
      const at = (i: number): V3 => rows[Math.floor(i / w)][i % w], c = cross(minus(at(q[2]), at(q[0])), minus(at(q[3]), at(q[1])));
      for (const i of q) n[i] = add(n[i], c, turn ? -1 : 1);
    }
    const base = this.corners;
    rows.forEach((row, y) => row.forEach((p, x) => this.corner(p, unit(n[y * w + x]), weigh, sub, open(y))));
    for (const [a, b, c, d] of quads) { const [p, q] = turn ? [d, b] : [b, d]; this.triangle(base + a, base + p, base + c); this.triangle(base + a, base + c, base + q); }
  }

  /** A sheet around an axis, with its rolled edges. Returns the way to a point on it, for studs and straps. */
  loft(l: Loft): (s: number, f: number) => { p: V3; n: V3 } {
    const { o, a, u, v } = l.on, ring = !l.arc, [f0, f1] = l.arc ?? [0, Math.PI * 2], cols = l.cols, sub = l.sub ?? PLATE;
    const place = (t: number, f: number, more = 0): V3 => { const [mu, mv] = l.mid?.(t) ?? [0, 0], r = l.r(t, f) + more; return add(add(add(o, a, t), u, mu + Math.cos(f) * r), v, mv + Math.sin(f) * r); };
    const at = (s: number, f: number, more = 0): V3 => place(mix(l.from(f), l.to(f), s), f, more), angle = (x: number): number => f0 + (f1 - f0) * x / cols;
    const row = (s: number, more = 0): V3[] => Array.from({ length: ring ? cols : cols + 1 }, (_, x) => at(s, angle(x), more));
    // Seen from outside, columns run against the clock when the frame is right-handed.
    const turn = dot(cross(u, v), a) <= 0, of = (y: number): number => (l.dome ? 1 - (1 - y / l.rows) ** 1.9 : y / l.rows), rows = Array.from({ length: l.rows + 1 }, (_, y) => row(of(y)));
    this.sheet(rows, ring, l.weigh, sub, (y) => l.open?.(y / l.rows) ?? 1, turn);
    const roll = (edge: V3[], inner: V3[], way: (x: number) => V3, r: Rim, flip: boolean): void => {
      const outward = edge.map((p, x) => unit(minus(p, inner[x])));
      const lines = [edge.map((p, x) => add(p, outward[x], r.out)), edge.map((p, x) => add(add(p, outward[x], r.out * 0.8), way(x), r.out * 0.9)), edge.map((p, x) => add(add(p, outward[x], -r.deep * 0.3), way(x), r.out)), edge.map((p, x) => add(p, outward[x], -r.deep))];
      // The roll begins a little back on the sheet, so that no gap shows under it.
      lines.unshift(edge.map((p, x) => add(add(p, way(x), -r.out * 1.5), outward[x], 0)));
      this.fold(lines, ring, l, r, flip);
    };
    if (!this.coarse) {
      const along = (edge: V3[], before: V3[]) => (x: number): V3 => unit(minus(edge[x], before[x]));
      if (l.high) roll(row(1), row(1, -0.02), along(row(1), row(1 - 0.5 / l.rows)), l.high, turn);
      if (l.low) roll(row(0), row(0, -0.02), along(row(0), row(0.5 / l.rows)), l.low, !turn);
      if (l.sides && !ring) for (const [f, back] of [[f0, 1], [f1, -1]] as const) {
        const col = (g: number, more = 0): V3[] => Array.from({ length: l.rows + 1 }, (_, y) => at(of(y), g, more)), edge = col(f), inner = col(f, -0.02), before = col(f + back * 0.05);
        this.strip(edge, inner, before, l, back > 0 ? turn : !turn);
      }
    }
    return (s, f) => { const e = 1e-3, p = at(s, f), n = unit(cross(minus(at(s, f + e), p), minus(at(Math.min(1, s + e), f), at(Math.min(1, s + e) - e, f)))); return { p, n: turn ? [-n[0], -n[1], -n[2]] : n }; };
  }
  private strip(edge: V3[], inner: V3[], before: V3[], l: Loft, flip: boolean): void {
    const r = l.sides!, outward = edge.map((p, x) => unit(minus(p, inner[x]))), way = edge.map((p, x) => unit(minus(p, before[x])));
    const lines = [edge.map((p, x) => add(p, way[x], -r.out * 1.5)), edge.map((p, x) => add(p, outward[x], r.out)), edge.map((p, x) => add(add(p, outward[x], r.out * 0.8), way[x], r.out * 0.9)), edge.map((p, x) => add(p, outward[x], -r.deep))];
    this.fold(lines, false, l, r, flip);
  }
  private fold(lines: V3[][], ring: boolean, l: Loft, r: Rim, flip: boolean): void {
    const kept = this.light ? lines.filter((_, y) => y !== 1 && y < 4) : lines, open = this.light ? [0.8, 1, 0.7] : [0.8, 1, 1, 0.8, 0.5];
    this.sheet(kept, ring, l.weigh, r.sub ?? TRIM, (y) => open[y], flip);
  }

  /** Half a ball on a sheet: a rivet. */
  stud(at: { p: V3; n: V3 }, r: number, weigh: Weigh, sub = STUD): void {
    if (this.coarse || this.light) return;
    const x = unit(cross(at.n, Math.abs(at.n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), y = cross(at.n, x), sides = 6, top = this.corner(add(at.p, at.n, r * 0.8), at.n, () => weigh(at.p), sub, 1), first = this.corners;
    for (let i = 0; i < sides; i++) { const f = i / sides * Math.PI * 2, d = add(add([0, 0, 0], x, Math.cos(f)), y, Math.sin(f)); this.corner(add(add(at.p, d, r), at.n, -r * 0.1), unit(add(d, at.n, 0.7)), () => weigh(at.p), sub, 0.8); }
    for (let i = 0; i < sides; i++) this.triangle(top, first + i, first + (i + 1) % sides);
  }

  /** A box with cut edges, the stuff of the Voxel look. `x`, `y`, `z` are its own directions, `half` how far it reaches along each. */
  block(mid: V3, half: V3, weigh: Weigh, sub = PLATE, cut = 0.006, [x, y, z]: readonly [V3, V3, V3] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]): void {
    const c = this.coarse ? 0 : Math.min(cut, half[0] * 0.8, half[1] * 0.8, half[2] * 0.8), at = (p: V3): V3 => add(add(add(mid, x, p[0]), y, p[1]), z, p[2]), dir = (p: V3): V3 => add(add([p[0] * x[0], p[0] * x[1], p[0] * x[2]], y, p[1]), z, p[2]);
    const face = (points: V3[], n: V3): void => { const first = this.corners, N = unit(dir(n)); for (const p of points) this.corner(at(p), N, () => weigh(mid), sub, 1); for (let i = 2; i < points.length; i++) { const flip = dot(cross(minus(points[1], points[0]), minus(points[2], points[0])), n) < 0; if (flip) this.triangle(first, first + i, first + i - 1); else this.triangle(first, first + i - 1, first + i); } };
    for (let k = 0; k < 3; k++) for (const s of [1, -1]) {
      const i = (k + 1) % 3, j = (k + 2) % 3, p = (q: number, r: number): V3 => { const o: V3 = [0, 0, 0]; o[k] = s * half[k]; o[i] = q * (half[i] - c); o[j] = r * (half[j] - c); return o; }, n: V3 = [0, 0, 0]; n[k] = s;
      face([p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], n);
      if (!c) continue;
      // The slanted strip between this side and the next one.
      for (const e of [1, -1]) {
        const g = (r: number, far: boolean): V3 => { const o: V3 = [0, 0, 0]; o[k] = s * (half[k] - (far ? c : 0)); o[i] = e * (half[i] - (far ? 0 : c)); o[j] = r * (half[j] - c); return o; }, m: V3 = [0, 0, 0]; m[k] = s; m[i] = e;
        face([g(-1, false), g(1, false), g(1, true), g(-1, true)], m);
      }
    }
  }
}
