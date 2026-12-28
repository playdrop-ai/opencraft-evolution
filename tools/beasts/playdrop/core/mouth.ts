/** The mouth: parts the lips exactly along the line from hinge to tip and lines both jaws, so an open mouth is a real one. */
import { add, clamp, cross, dot, len, mul, norm, rgb, shade, sub, type RGB, type V3 } from './math';
import { split, type Net } from './net';
import type { Hold, Sheet } from './sheet';
import type { AnimalSpec, Level } from './types';

export class Mouth {
  readonly inside: RGB; readonly half: number; readonly gap: number;
  private readonly hinge: V3; private readonly ahead: V3; private readonly up: V3; private readonly long: number;
  constructor(m: NonNullable<AnimalSpec['mouth']>) {
    const d = sub(m.tip, m.hinge), up = norm(cross(d, [1, 0, 0]));
    this.hinge = m.hinge; this.long = len(d); this.ahead = norm(d); this.up = up[1] < 0 ? mul(up, -1) : up;
    this.half = m.half; this.gap = m.gap; this.inside = rgb(m.inside);
  }
  /** 0 at the hinge, 1 at the tip. */
  along(p: V3): number { return dot(sub(p, this.hinge), this.ahead) / this.long; }
  /** Metres above the line between the lips; negative is the lower jaw. */
  above(p: V3): number { return dot(sub(p, this.hinge), this.up); }
  lift(p: V3, height: number): V3 { return add(p, mul(this.up, height)); }
  /** How firmly a point belongs to its own jaw: nothing at the hinge, all of it a little in front. */
  firm(p: V3): number { return clamp(this.along(p) / 0.2); }
  /** Lining colour: darker toward the throat. `deep` 0 at the lip, 1 in the middle. */
  lining(p: V3, deep: number, level: Level): RGB { const t = clamp(this.along(p)); return shade(this.inside, level === 4 ? (t < 0.45 ? 0.62 : 1) : (0.3 + 0.75 * Math.min(1, t * 1.5)) * (1 - 0.18 * deep)); }

  /** Facets: keeps each jaw on its own side of the line. */
  clip(p: V3, lower: boolean): V3 {
    if (this.along(p) <= 0.02) return p;
    const edge = (lower ? -this.gap : this.gap) * 0.2, s = this.above(p);
    return lower ? s > edge ? this.lift(p, edge - s) : p : s < edge ? this.lift(p, edge - s) : p;
  }
  /** True for a face of one jaw that looks at the other: palate, or floor. */
  faces(p: V3, n: V3, lower: boolean, reach: number): boolean { const t = this.along(p); return t > 0.04 && t < 0.98 && Math.abs(this.above(p)) < reach && dot(n, this.up) * (lower ? 1 : -1) > 0.72; }

  /**
   * Cuts a net along the line. `near` tells which points belong to the head at all. Returns the copies of the cut points
   * that go to the lower jaw, the edges of both lips in the order of their triangles, and the corners of the mouth.
   */
  cut(net: Net, near: (i: number) => boolean): { lower: Map<number, number>; lips: [number, number, boolean][]; corners: Set<number> } {
    const { points } = net, on = new Set<number>(), known = new Map<number, boolean>();
    const mine = (i: number): boolean => { let k = known.get(i); if (k === undefined) known.set(i, k = this.along(points[i]) > -0.3 && Math.abs(this.above(points[i])) < this.long && near(i)); return k; };
    // Points almost on the line move onto it: no slivers.
    const small = new Map<number, number>();
    for (const t of net.tris) for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3]; if (!mine(a) || !mine(b)) continue; const l = len(sub(points[a], points[b])); small.set(a, Math.min(small.get(a) ?? 9, l)); small.set(b, Math.min(small.get(b) ?? 9, l)); }
    for (const [i, l] of small) { const s = this.above(points[i]); if (this.along(points[i]) > 0 && Math.abs(s) < l * 0.22) { points[i] = this.lift(points[i], -s); on.add(i); } }
    const start = points.length;
    net.tris = split(points, net.tris, (a, b) => {
      if (on.has(a) || on.has(b) || !mine(a) || !mine(b)) return -1;
      const p = this.above(points[a]), q = this.above(points[b]);
      if (p > 0 === q > 0) return -1;
      const t = p / (p - q);
      return this.along(points[a]) * (1 - t) + this.along(points[b]) * t > 0 ? t : -1;
    }).tris;
    for (let i = start; i < points.length; i++) on.add(i);
    const lower = new Map<number, number>(), lips: [number, number, boolean][] = [];
    net.tris = net.tris.map(t => {
      const down = t.reduce((s, i) => s + (on.has(i) ? 0 : this.above(points[i])), 0) < 0;
      const mapped = down ? t.map(i => { if (!on.has(i)) return i; let c = lower.get(i); if (c === undefined) { lower.set(i, c = points.length); points.push([...points[i]]); } return c; }) as [number, number, number] : t;
      for (let k = 0; k < 3; k++) if (on.has(t[k]) && on.has(t[(k + 1) % 3])) lips.push([mapped[k], mapped[(k + 1) % 3], down]);
      return mapped;
    });
    // Where the line ends the skin stays whole.
    const met = new Map<number, number>(), corners = new Set<number>();
    for (const [a, b] of lips) for (const i of [a, b]) met.set(i, (met.get(i) ?? 0) + 1);
    for (const [i, c] of lower) if ((met.get(i) ?? 0) < 2 || (met.get(c) ?? 0) < 2) { corners.add(i); corners.add(c); }
    // Part the lips by a hair: seen from outside this is the line of the closed mouth.
    for (const i of on) { const c = lower.get(i), w = corners.has(i) ? 0 : this.gap * 0.5 * this.firm(points[i]); points[i] = this.lift(points[i], w); if (c !== undefined) points[c] = this.lift(points[c], -w); }
    return { lower, lips, corners };
  }

  /** Palate and floor: from each lip edge inward and up into the jaw. They meet at the throat, so there is nothing to see through. */
  line(sheet: Sheet, points: V3[], { lips, corners }: ReturnType<Mouth['cut']>, hold: (p: V3, lower: boolean, corner: boolean) => Hold, level: Level): void {
    const front = Math.max(0, ...lips.map(([a]) => this.along(points[a]))), made = new Map<string, number>(), rows = [1, 0.9, 0.62, 0.3, 0];
    const point = (i: number, row: number, lower: boolean): number => {
      const key = i + ',' + row + ',' + lower;
      let id = made.get(key);
      if (id === undefined) {
        const p = points[i], f = rows[row], t = this.along(p), corner = corners.has(i), deep = corner ? 0 : this.half * 0.5 * Math.sqrt(1 - f * f) * clamp((front - t) / 0.3) ** 0.5 * clamp(t / 0.25), way = lower ? -1 : 1;
        // Toward the middle the lining draws back from the lip, so a closed mouth shows a dark line and no palate.
        const back = corner ? 0 : this.half * 0.55 * (1 - f) * clamp(t / 0.4), q = this.lift(sub([p[0] * f, p[1], p[2]], mul(this.ahead, back)), way * deep), n = norm(add(mul(this.up, -way), [-p[0] / (this.half || 1) * (1 - f) * 0.5, 0, 0]));
        id = sheet.point(q, n, row < 2 ? shade(this.inside, level === 4 ? 0.3 : 0.28) : this.lining(p, 1 - f, level), hold(p, lower, corner), 0.5, 0.5);
        made.set(key, id);
      }
      return id;
    };
    for (const [a, b, lower] of lips) for (let r = 0; r < rows.length - 1; r++) {
      const [p, q, u, v] = [point(b, r, lower), point(a, r, lower), point(a, r + 1, lower), point(b, r + 1, lower)];
      sheet.tri(p, q, u); sheet.tri(p, u, v);
    }
  }
  /** True close to the line and inside the lips. */
  between(p: V3, reach: number): boolean { const t = this.along(p); return t > 0.04 && t < 0.95 && Math.abs(this.above(p)) < reach && Math.abs(p[0]) < this.half * 0.86; }
}
