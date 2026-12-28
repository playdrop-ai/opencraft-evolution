/**
 * The brushes of Toon: flat shapes with a clean edge, in texels of a tile (0 to 16, first row up), and the canvas they are
 * laid on. A shape knows how deep inside it a place lies, so it can be grown, shrunk, cut and lined, and what is painted
 * here as a picture can be cut out as a solid thing too (src/actors/mesh/painted.ts).
 */
import { ink, SIDE } from "../tiles/tile";

/** How deep inside a shape a place lies, in texels; below 0 is outside. */
export type Shape = { deep(x: number, y: number): number; box: readonly [number, number, number, number] };

/** A place on an outline. A third number 1 leaves a corner there where the line is bowed. */
type Knot = readonly [x: number, y: number, sharp?: 1];

const TAU = Math.PI * 2;
/** An egg, turned. */
export const egg = (cx: number, cy: number, rx: number, ry: number, turn = 0): Shape => {
  const c = Math.cos(turn), s = Math.sin(turn), r = Math.min(rx, ry), far = Math.max(rx, ry);
  return { box: [cx - far, cy - far, cx + far, cy + far], deep: (x, y) => { const a = x - cx, b = y - cy; return (1 - Math.hypot((a * c + b * s) / rx, (b * c - a * s) / ry)) * r; } };
};
/** An egg that knows its distances well enough for a line of even width around it. */
export const oval = (cx: number, cy: number, rx: number, ry: number, turn = 0): Shape => {
  const c = Math.cos(turn), s = Math.sin(turn), far = Math.max(rx, ry);
  return { box: [cx - far, cy - far, cx + far, cy + far], deep: (x, y) => { const a = x - cx, b = y - cy, u = a * c + b * s, v = b * c - a * s, k = Math.sqrt((u * u) / (rx * rx) + (v * v) / (ry * ry)), m = Math.sqrt((u * u) / (rx * rx * rx * rx) + (v * v) / (ry * ry * ry * ry)); return m < 1e-6 ? Math.min(rx, ry) : (k * (1 - k)) / m; } };
};
/** A stroke of the brush along a bow: thin at both ends unless `from` and `to` say how thick it begins and ends. */
export const stroke = (x0: number, y0: number, x1: number, y1: number, wide: number, bow = 0, from = 0.15, to = 0.15): Shape => {
  const dx = x1 - x0, dy = y1 - y0, long = Math.hypot(dx, dy) || 1, nx = -dy / long, ny = dx / long, r = wide + Math.abs(bow);
  return {
    box: [Math.min(x0, x1) - r, Math.min(y0, y1) - r, Math.max(x0, x1) + r, Math.max(y0, y1) + r],
    deep: (x, y) => {
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (long * long))), belly = 4 * t * (1 - t);
      const mx = x0 + dx * t + nx * bow * belly, my = y0 + dy * t + ny * bow * belly, w = wide * (belly + (t < 0.5 ? from : to) * (1 - belly));
      return w - Math.sqrt((x - mx) * (x - mx) + (y - my) * (y - my));
    },
  };
};
/** How far a place lies from the nearest of a row of lines. `e` holds six numbers a line: where it starts, where it runs, one over its squared length, where it ends. */
const nearest = (e: Float64Array, x: number, y: number): number => {
  let near = Infinity;
  for (let i = 0; i < e.length; i += 6) { const px = x - e[i], py = y - e[i + 1]; let t = (px * e[i + 2] + py * e[i + 3]) * e[i + 4]; t = t < 0 ? 0 : t > 1 ? 1 : t; const a = px - e[i + 2] * t, b = py - e[i + 3] * t, d = a * a + b * b; if (d < near) near = d; }
  return Math.sqrt(near);
};
const lines = (p: readonly Knot[], closed: boolean): Float64Array => {
  const n = closed ? p.length : p.length - 1, e = new Float64Array(n * 6);
  for (let i = 0; i < n; i++) { const [ax, ay] = p[i], [bx, by] = p[(i + 1) % p.length], dx = bx - ax, dy = by - ay; e.set([ax, ay, dx, dy, 1 / (dx * dx + dy * dy || 1), by], i * 6); }
  return e;
};
/** A shape with straight sides, its corners in order. */
export const cut = (corners: readonly Knot[]): Shape => {
  const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]), e = lines(corners, true);
  return {
    box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    deep: (x, y) => {
      let inside = false;
      for (let i = 0; i < e.length; i += 6) if (e[i + 1] > y !== e[i + 5] > y && x < (e[i + 2] * (y - e[i + 1])) / (e[i + 3] || 1e-9) + e[i]) inside = !inside;
      const near = nearest(e, x, y);
      return inside ? near : -near;
    },
  };
};
/** An upright slab with round corners. */
export const slab = (x0: number, y0: number, x1: number, y1: number, round = 0.5): Shape => {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = Math.min(round, (x1 - x0) / 2, (y1 - y0) / 2), hx = (x1 - x0) / 2 - r, hy = (y1 - y0) / 2 - r;
  return { box: [x0, y0, x1, y1], deep: (x, y) => { const a = Math.abs(x - cx) - hx, b = Math.abs(y - cy) - hy; return r - (a > 0 && b > 0 ? Math.sqrt(a * a + b * b) : Math.max(a, b)); } };
};
/**
 * Stones that fill a tile and go on in the next one: every stone reaches half way to its neighbours, less half a `joint`.
 * The corners are rounded off a little.
 */
export function stones(sites: readonly (readonly [x: number, y: number])[], joint: number): Shape[] {
  const wide = sites.flatMap(([x, y]) => [-SIDE, 0, SIDE].flatMap((dx) => [-SIDE, 0, SIDE].map((dy) => [x + dx, y + dy] as const)));
  return sites.map(([x, y]) => {
    const sides = Float64Array.from(wide.map(([a, b]) => ({ a: a - x, b: b - y, l: Math.sqrt((a - x) ** 2 + (b - y) ** 2) })).filter(({ l }) => l > 0 && l < 11).sort((p, q) => p.l - q.l).slice(0, 9).flatMap(({ a, b, l }) => [a / l, b / l, l / 2 - joint / 2]));
    return { box: [x - 5, y - 5, x + 5, y + 5], deep: (px, py) => {
      const u = px - x, v = py - y; let near = Infinity, next = Infinity;
      for (let i = 0; i < sides.length; i += 3) { const d = sides[i + 2] - u * sides[i] - v * sides[i + 1]; if (d < near) { next = near; near = d; } else if (d < next) next = d; }
      const h = Math.max(0, 1.5 - (next - near));
      return near - (h * h) / 6;
    } };
  });
}
/** The same shape, a little further in, or with a number below 0 a little further out. */
export const within = (s: Shape, by: number): Shape => { const r = Math.max(0, -by), b = s.box; return { box: [b[0] - r, b[1] - r, b[2] + r, b[3] + r], deep: (x, y) => s.deep(x, y) - by }; };
/** What two shapes share. */
export const both = (a: Shape, b: Shape): Shape => ({ box: [Math.max(a.box[0], b.box[0]), Math.max(a.box[1], b.box[1]), Math.min(a.box[2], b.box[2]), Math.min(a.box[3], b.box[3])], deep: (x, y) => Math.min(a.deep(x, y), b.deep(x, y)) });

/** Everything that at least one of them covers. */
export const all = (list: readonly Shape[]): Shape => ({
  box: [Math.min(...list.map((s) => s.box[0])), Math.min(...list.map((s) => s.box[1])), Math.max(...list.map((s) => s.box[2])), Math.max(...list.map((s) => s.box[3]))],
  deep: (x, y) => { let d = -Infinity; for (const s of list) d = Math.max(d, s.deep(x, y)); return d; },
});
/** What is left of a shape when the same shape is laid over it a step further: a sickle along the side it moved away from. */
export const sickle = (s: Shape, dx: number, dy: number): Shape => ({ box: s.box, deep: (x, y) => Math.min(s.deep(x, y), -s.deep(x - dx, y - dy)) });
/** One without the other. */
export const less = (a: Shape, b: Shape): Shape => ({ box: a.box, deep: (x, y) => Math.min(a.deep(x, y), -b.deep(x, y)) });

/** A bow through a row of places. A third number 1 leaves a corner there. */
const bowed = (knots: readonly Knot[], closed: boolean): [number, number][] => {
  const n = knots.length, out: [number, number][] = [], at = (i: number): Knot => (closed ? knots[(i + n) % n] : knots[Math.max(0, Math.min(n - 1, i))]);
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p = at(i), q = at(i + 1), a = at(i - 1), b = at(i + 2), STEPS = 6;
    const way = (k: 0 | 1): [number, number] => [p[2] ? q[k] - p[k] : (q[k] - a[k]) / 2, q[2] ? q[k] - p[k] : (b[k] - p[k]) / 2], [mx, nx] = way(0), [my, ny] = way(1);
    // Two corners in a row are joined by a straight side.
    for (let s = 0; s < (p[2] && q[2] ? 1 : STEPS); s++) {
      const t = s / STEPS, t2 = t * t, t3 = t2 * t, h = [2 * t3 - 3 * t2 + 1, t3 - 2 * t2 + t, 3 * t2 - 2 * t3, t3 - t2];
      out.push([p[0] * h[0] + mx * h[1] + q[0] * h[2] + nx * h[3], p[1] * h[0] + my * h[1] + q[1] * h[2] + ny * h[3]]);
    }
  }
  if (!closed) out.push([knots[n - 1][0], knots[n - 1][1]]);
  return out;
};
/** A shape with a bowed outline. */
export const blob = (knots: readonly Knot[]): Shape => cut(bowed(knots, true));
/** A cord of even width, `wide` from its middle to its side, along a bow. */
export const cord = (knots: readonly Knot[], wide: number): Shape => {
  const p = bowed(knots, false), xs = p.map((c) => c[0]), ys = p.map((c) => c[1]), e = lines(p, false);
  return { box: [Math.min(...xs) - wide, Math.min(...ys) - wide, Math.max(...xs) + wide, Math.max(...ys) + wide], deep: (x, y) => wide - nearest(e, x, y) };
};

export class Canvas {
  private readonly rgb: Float32Array;
  private readonly seen: Float32Array;
  private readonly shine: Float32Array;
  private readonly px: number;
  /** `goesOn`: what leaves on one side comes back on the other. `air`: texels left free all around, for a line that lies outside the tile. */
  constructor(readonly size: number, private readonly goesOn: boolean, ground?: string, private readonly air = 0) {
    this.rgb = new Float32Array(size * size * 3); this.seen = new Float32Array(size * size); this.shine = new Float32Array(size * size); this.px = size / (SIDE + air * 2);
    if (ground) this.lay({ box: [-1, -1, 17, 17], deep: () => 9 }, ground);
  }
  /** One flat colour, with an edge as soft as one place of the picture. Inks are written as in the small drawings. */
  lay(s: Shape, color: string): this {
    const k = ink(color), { size, px, goesOn } = this, soft = 0.75 / px, from = (goesOn ? -SIDE : 0) + this.air, to = (goesOn ? SIDE : 0) + this.air;
    for (let oy = from; oy <= to; oy += SIDE) for (let ox = from; ox <= to; ox += SIDE) {
      const x0 = Math.max(0, Math.floor((s.box[0] + ox - soft) * px)), x1 = Math.min(size - 1, Math.ceil((s.box[2] + ox + soft) * px));
      const y0 = Math.max(0, Math.floor((s.box[1] + oy - soft) * px)), y1 = Math.min(size - 1, Math.ceil((s.box[3] + oy + soft) * px));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const a = Math.max(0, Math.min(1, s.deep((x + 0.5) / px - ox, (y + 0.5) / px - oy) * px + 0.5)) * (k.a / 255);
        if (a <= 0) continue;
        const i = y * size + x, was = this.seen[i], now = was + a * (1 - was), w = a / now;
        this.rgb[i * 3] += (k.r - this.rgb[i * 3]) * w; this.rgb[i * 3 + 1] += (k.g - this.rgb[i * 3 + 1]) * w; this.rgb[i * 3 + 2] += (k.b - this.rgb[i * 3 + 2]) * w;
        this.shine[i] += (k.glow / 255 - this.shine[i]) * w; this.seen[i] = now;
      }
    }
    return this;
  }
  /** A shape with a line of `edge` around it. */
  inked(s: Shape, color: string, edge: string, wide = 0.28): this { return this.lay(s, edge).lay(within(s, wide), color); }

  bytes(): Uint8Array {
    const { size } = this, out = new Uint8Array(size * size * 4);
    // Under a hole lies the colour of the nearest shape in the row, or a dark hair would run around everything.
    let last = [0, 0, 0];
    for (let i = 0; i < size * size; i++) if (this.seen[i] > 0.02) { last = [this.rgb[i * 3], this.rgb[i * 3 + 1], this.rgb[i * 3 + 2]]; break; }
    for (let i = 0; i < size * size; i++) {
      if (this.seen[i] > 0.02) last = [this.rgb[i * 3], this.rgb[i * 3 + 1], this.rgb[i * 3 + 2]];
      for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round(last[c]);
      out[i * 4 + 3] = Math.round(this.seen[i] * (128 + this.shine[i] * 127));
    }
    return out;
  }
}
