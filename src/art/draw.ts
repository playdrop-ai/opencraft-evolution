/**
 * A tiny vector drawing kit built on distance fields. Plants, item icons and hand-made objects are drawn once here
 * and then painted by every style, so a bellcap has one silhouette and four finishes.
 * Coordinates run 0..1 with y up. Later shapes cover earlier ones.
 */
import { type Brush, type Dab, type Painter } from "./paint";
import { clamp, mix } from "./noise";

export type Point = readonly [number, number];

/** Extra look of a shape. `tone` runs to `toneEnd` along strokes and from bottom to top on other shapes. */
export interface Finish {
  ink?: number;
  tone?: number; toneEnd?: number;
  accent?: number; accentEnd?: number;
  glow?: number;
  /** Light from the upper left: how much the lit side brightens. */
  shade?: number;
  /** Edge rounding distance; 0 is a flat cut-out. */
  round?: number;
  /** Thickness, 0..1. */
  thick?: number;
  rough?: number;
  alpha?: number;
  /** Last word on the dab. s runs along the shape 0..1, q across it -1..1. */
  detail?: (d: Dab, s: number, q: number, b: Brush, x: number, y: number) => void;
}

/** Scratch output of a shape test: distance, along, across, and how much the point faces the light. */
const hit = { d: 0, s: 0, q: 0, lit: 0 };
interface Shape { x0: number; y0: number; x1: number; y1: number; test(x: number, y: number, min: number): void; f: Finish; hole: boolean }

/** Rounds a point list into a smooth path. */
export function curve(points: readonly Point[], steps = 6): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(points.length - 1, i + 2)];
    for (let k = 0; k < steps; k++) {
      const t = k / steps, t2 = t * t, t3 = t2 * t;
      const at = (c: 0 | 1) => 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t3);
      out.push([at(0), at(1)]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

export class Drawing {
  private shapes: Shape[] = [];

  private add(x0: number, y0: number, x1: number, y1: number, f: Finish, test: Shape["test"], hole = false): this {
    const pad = 0.07; // room for coarse brushes to thicken thin strokes
    this.shapes.push({ x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad, f, test, hole });
    return this;
  }

  /** A tapering stroke along a path. Widths are full widths at the start and the end. */
  stroke(path: readonly Point[], w0: number, w1: number, f: Finish = {}): this {
    const n = path.length - 1;
    const len = [0];
    for (let i = 0; i < n; i++) len.push(len[i] + Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]));
    const total = len[n] || 1, w = Math.max(w0, w1) / 2;
    const xs = path.map((p) => p[0]), ys = path.map((p) => p[1]);
    return this.add(Math.min(...xs) - w, Math.min(...ys) - w, Math.max(...xs) + w, Math.max(...ys) + w, f, (x, y, min) => {
      let best = 1e9, s = 0, side = 0, nx = 0, ny = 0;
      for (let i = 0; i < n; i++) {
        const ax = path[i][0], ay = path[i][1], bx = path[i + 1][0] - ax, by = path[i + 1][1] - ay;
        const l2 = bx * bx + by * by || 1e-9;
        const t = clamp(((x - ax) * bx + (y - ay) * by) / l2);
        const dx = x - ax - bx * t, dy = y - ay - by * t, d = dx * dx + dy * dy;
        if (d < best) { best = d; s = (len[i] + (len[i + 1] - len[i]) * t) / total; side = bx * dy - by * dx; nx = dx; ny = dy; }
      }
      const dist = Math.sqrt(best), half = Math.max(mix(w0, w1, s), min) / 2;
      hit.d = dist - half; hit.s = s; hit.q = Math.sign(side) * Math.min(1, dist / half);
      hit.lit = (-nx * 0.6 + ny * 0.8) / half;
    });
  }

  /** An ellipse, turned by `rot` radians. */
  blob(cx: number, cy: number, rx: number, ry: number, rot = 0, f: Finish = {}): this {
    const c = Math.cos(rot), s = Math.sin(rot), r = Math.max(rx, ry);
    return this.add(cx - r, cy - r, cx + r, cy + r, f, (x, y, min) => {
      const dx = x - cx, dy = y - cy, ex = Math.max(rx, min / 2), ey = Math.max(ry, min / 2);
      const lx = (dx * c + dy * s) / ex, ly = (-dx * s + dy * c) / ey;
      hit.d = (Math.sqrt(lx * lx + ly * ly) - 1) * Math.min(ex, ey);
      hit.s = ly * 0.5 + 0.5; hit.q = lx; hit.lit = (-dx * 0.6 + dy * 0.8) / r;
    });
  }

  /** A closed polygon. */
  poly(points: readonly Point[], f: Finish = {}): this { return this.polygon(points, f, false); }
  /** Cuts a polygon-shaped hole through everything drawn so far. */
  cut(points: readonly Point[]): this { return this.polygon(points, {}, true); }

  private polygon(points: readonly Point[], f: Finish, hole: boolean): this {
    const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const n = points.length;
    return this.add(x0, y0, x1, y1, f, (x, y) => {
      let d = 1e9, sign = 1;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const ax = points[i][0], ay = points[i][1], ex = points[j][0] - ax, ey = points[j][1] - ay;
        const wx = x - ax, wy = y - ay, t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey || 1e-9));
        const bx = wx - ex * t, by = wy - ey * t;
        d = Math.min(d, bx * bx + by * by);
        const c1 = y >= ay, c2 = y < points[j][1], c3 = ex * wy > ey * wx;
        if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) sign = -sign;
      }
      hit.d = sign * Math.sqrt(d); hit.s = (y - y0) / (y1 - y0 || 1);
      hit.q = ((x - x0) / (x1 - x0 || 1)) * 2 - 1; hit.lit = -hit.q * 0.6 + (hit.s * 2 - 1) * 0.8;
    }, hole);
  }

  /** Axis-aligned rectangle by its corners. */
  rect(x0: number, y0: number, x1: number, y1: number, f: Finish = {}): this {
    return this.poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], f);
  }

  /** An arc of a circle. Angles in radians, anticlockwise from +x. */
  arc(cx: number, cy: number, r: number, width: number, from = 0, to = Math.PI * 2, f: Finish = {}): this {
    const steps = Math.max(8, Math.ceil(Math.abs(to - from) * 6));
    const path = Array.from({ length: steps + 1 }, (_, i): Point => {
      const a = from + ((to - from) * i) / steps;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    });
    return this.stroke(path, width, width, f);
  }

  /** Paints the topmost shape at a point. Returns false where nothing was drawn. */
  sample(d: Dab, x: number, y: number, b: Brush): boolean {
    for (let i = this.shapes.length - 1; i >= 0; i--) {
      const sh = this.shapes[i];
      if (x < sh.x0 || x > sh.x1 || y < sh.y0 || y > sh.y1) continue;
      sh.test(x, y, b.min);
      if (hit.d > 0) continue;
      if (sh.hole) return false;
      const f = sh.f, { s, q, lit } = hit, round = f.round ?? 0.03, thick = f.thick ?? 0.5;
      const k = round > 0 ? clamp(-hit.d / round) : 1;
      d.ink = f.ink ?? 0;
      d.tone = clamp(mix(f.tone ?? 0.55, f.toneEnd ?? f.tone ?? 0.55, s) + clamp(lit, -1, 1) * (f.shade ?? 0.18));
      d.accent = mix(f.accent ?? 0, f.accentEnd ?? f.accent ?? 0, s);
      d.glow = f.glow ?? 0;
      d.alpha = f.alpha ?? 1;
      d.rough = f.rough ?? 0;
      d.height = 0.15 + thick * Math.sqrt(1 - (1 - k) * (1 - k)) * 0.8 + (i / this.shapes.length) * 0.05;
      f.detail?.(d, s, q, b, x, y);
      return true;
    }
    return false;
  }

  /** Use the drawing as a cutout surface: empty where nothing is drawn. */
  painter(): Painter {
    return (d, u, v, b) => { if (!this.sample(d, u, v, b)) { d.alpha = 0; d.height = 0; d.tone = 0.3; } };
  }
  /** Draw on top of another surface. */
  over(base: Painter): Painter {
    return (d, u, v, b) => { if (!this.sample(d, u, v, b)) base(d, u, v, b); };
  }
}
