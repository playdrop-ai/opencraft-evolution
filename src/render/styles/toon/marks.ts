/**
 * The drawn marks inside each pour: lozenges in dirt, facets in stone, crystals in their bezels.
 *
 * Marks are stored as distance fields, not as painted pixels. The shader thresholds them with the size of the current
 * pixel, so their edges stay as clean as cut glass at any distance and melt into the flat colour before they alias.
 * Everything is generated from the shapes below; there are no image files.
 */
import { BLADES, bladeAt, coalAt, foldAt, TWIGS } from "../../../art/motifs/seams";

const PATTERNS = [
  "plain", "grain", "strata", "fibre", "cells", "speckle", "brick", "leaf", "ripple", "boards", "rings",
  // Ground: beds and small stones, the same under the lip of a turf, and the tops of grass and snow.
  "loam", "sod", "cushion", "straw", "frost",
  // Straw on a roof, needles, light falling through a crown, and the skin of open water.
  "courses", "needle", "dapple", "swell",
  // What is set into stone, from "crystal" to "folds": every ore grows its own way.
  "crystal", "beds", "branches", "blades", "folds",
] as const;
export type MarkName = (typeof PATTERNS)[number];

export const layerOf = (mark: MarkName): number => PATTERNS.indexOf(mark);
/** The first and the last mark that shows something set into stone. */
export const SET = [layerOf("crystal"), layerOf("folds")] as const;
export const NOISE_LAYER = PATTERNS.length;

/** A pattern repeats every 4 blocks. */
export const PATTERN_SPAN = 4;
/** Distance fields reach this far (as a share of the span) before they clamp. */
export const FIELD_REACH = 1 / 32;

type P = [number, number];
type Channel = 0 | 1 | 2 | 3;
const TAU = Math.PI * 2;

/** Small repeatable generator; pictures must not change from run to run. */
function dice(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Turf ends this high on the side of its block, in a plaited lip. Everything below is bare ground. */
export const LIP = 0.79;

/**
 * Four distance fields of one layer. Positive is inside.
 * Patterns: 0 darker patches, 1 lighter patches, 2 accent inlay, 3 tonal joint line.
 * Ground ("loam", "sod" below the lip): 0 dark course, 1 light course, 2 pebbles, 3 root threads.
 */
class Sheet {
  readonly f: Float32Array;
  readonly span = PATTERN_SPAN;
  constructor(readonly size: number) {
    this.f = new Float32Array(size * size * 4).fill(-1);
  }
  /** Evaluate a distance function over a box and keep the union. Units are blocks. */
  stamp(ch: Channel, x0: number, y0: number, x1: number, y1: number, sd: (x: number, y: number) => number): void {
    const { size, span, f } = this, px = span / size, pad = span * FIELD_REACH;
    const i0 = Math.floor((x0 - pad) / px), i1 = Math.ceil((x1 + pad) / px);
    const j0 = Math.floor((y0 - pad) / px), j1 = Math.ceil((y1 + pad) / px);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const o = ((((j % size) + size) % size) * size + (((i % size) + size) % size)) * 4 + ch;
      const d = sd((i + 0.5) * px, (j + 0.5) * px);
      if (d > f[o]) f[o] = d;
    }
  }
  every(ch: Channel, sd: (x: number, y: number) => number): void {
    const { size, span, f } = this, px = span / size;
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) f[(j * size + i) * 4 + ch] = sd((i + 0.5) * px, (j + 0.5) * px);
  }
  /** A pointed lens: the house shape. `turn` is the direction of its long axis. */
  lens(ch: Channel, cx: number, cy: number, length: number, width: number, turn: number): void {
    const c = Math.cos(turn), s = Math.sin(turn), h = length / 2;
    this.stamp(ch, cx - h, cy - h, cx + h, cy + h, (x, y) => {
      const a = (x - cx) * c + (y - cy) * s, b = Math.abs(-(x - cx) * s + (y - cy) * c), t = Math.abs(a) / h;
      return t >= 1 ? -Math.hypot(Math.abs(a) - h, b) : (width / 2) * (1 - t * t) - b;
    });
  }
  disc(ch: Channel, cx: number, cy: number, r: number): void {
    this.stamp(ch, cx - r, cy - r, cx + r, cy + r, (x, y) => r - Math.hypot(x - cx, y - cy));
  }
  convex(ch: Channel, pts: P[]): void {
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    this.stamp(ch, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (x, y) => {
      let d = 1;
      for (let i = 0; i < pts.length; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
        d = Math.min(d, ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / Math.hypot(bx - ax, by - ay));
      }
      return d;
    });
  }
  /** A brush stroke along a curve with a width that changes from root (0) to tip (1). */
  stroke(ch: Channel, a: P, b: P, c: P, width: (t: number) => number): void {
    const steps = 18, pts: P[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, u = 1 - t;
      pts.push([u * u * a[0] + 2 * u * t * b[0] + t * t * c[0], u * u * a[1] + 2 * u * t * b[1] + t * t * c[1]]);
    }
    let wide = 0;
    for (let i = 0; i <= steps; i++) wide = Math.max(wide, width(i / steps));
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    this.stamp(ch, Math.min(...xs) - wide, Math.min(...ys) - wide, Math.max(...xs) + wide, Math.max(...ys) + wide, (x, y) => {
      let best = -1;
      for (let i = 0; i < steps; i++) {
        const [ax, ay] = pts[i], dx = pts[i + 1][0] - ax, dy = pts[i + 1][1] - ay;
        const k = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        best = Math.max(best, width((i + k) / steps) - Math.hypot(x - ax - dx * k, y - ay - dy * k));
      }
      return best;
    });
  }
  encode(out: Uint8Array, offset: number): void {
    const reach = this.span * FIELD_REACH;
    for (let i = 0; i < this.f.length; i++) out[offset + i] = Math.max(0, Math.min(255, Math.round((0.5 + this.f[i] / (2 * reach)) * 255)));
  }
}

const wave = (x: number, k: number, phase: number) => Math.sin((x / PATTERN_SPAN) * TAU * k + phase);

/** Scatter lenses with a spacing test, so marks sit apart like flecks in glass instead of clumping. */
function scatter(s: Sheet, seed: number, count: number, draw: (x: number, y: number, r: () => number, i: number) => void, gap: number): void {
  const r = dice(seed), placed: P[] = [];
  for (let tries = 0; placed.length < count && tries < count * 40; tries++) {
    const x = r() * 4, y = r() * 4;
    const near = placed.some(([a, b]) => {
      const dx = Math.abs(a - x), dy = Math.abs(b - y);
      return Math.hypot(Math.min(dx, 4 - dx), Math.min(dy, 4 - dy)) < gap;
    });
    if (near) continue;
    placed.push([x, y]);
    draw(x, y, r, placed.length);
  }
}

/**
 * The ground in cross section. Long courses of slate and rust swell and pinch out into points, and two thin beds of
 * pebbles run between them. Heights are in the world, so a course carries on from one step of a hillside to the next.
 */
const COURSES: ReadonlyArray<readonly [ch: Channel, at: number, half: number, k: number, phase: number]> = [
  [0, 0.16, 0.13, 1, 0.3], [1, 0.57, 0.08, 1, 1.9],
  [1, 1.2, 0.12, 1, 5.2], [0, 1.6, 0.075, 2, 0.8],
  [0, 2.26, 0.15, 1, 4.4],
  [1, 3.1, 0.085, 2, 0.1], [0, 3.46, 0.11, 1, 5.6],
];
const BEDS = [0.38, 2.56] as const;
const dip = (x: number, phase: number) => 0.035 * wave(x, 1, phase) + 0.012 * wave(x, 3, phase * 2);
function courses(s: Sheet): void {
  for (const ch of [0, 1] as const) s.every(ch, (x, y) => {
    let best = -1;
    for (const [c, at, half, k, phase] of COURSES) {
      if (c !== ch) continue;
      const o = y - at - dip(x, phase), d = Math.abs(o - Math.round(o / 4) * 4);
      best = Math.max(best, half * Math.min(1, 0.72 + 0.62 * wave(x, k, phase * 3.1)) - d);
    }
    return best;
  });
  const r = dice(149);
  for (const bed of BEDS) for (let x = 0.04; x < 3.9;) {
    // Pebbles come in short runs with gaps, never as an even row of dots.
    const w = 0.035 + r() * r() * 0.1, h = w * (0.55 + r() * 0.25), cx = x + w, cy = bed + dip(cx, bed) + (r() - 0.5) * 0.1;
    s.stamp(2, cx - w, cy - h, cx + w, cy + h, (px, py) => (1 - Math.hypot((px - cx) / w, (py - cy) / h)) * h);
    x += w * 2 + (r() < 0.34 ? 0.45 + r() * 0.5 : 0.02);
  }
}
/** Pale threads that hang from the lip and fork once. Some blocks have none. */
function roots(s: Sheet): void {
  const r = dice(163);
  for (let by = 0; by < 4; by++) for (let bx = 0; bx < 4; bx++) for (let i = 0, n = [2, 1, 0, 0, 1, 0][Math.floor(r() * 6)]; i < n; i++) {
    const x = bx + 0.2 + i * 0.38 + r() * 0.2, top = by + LIP + 0.02, long = 0.16 + r() * 0.34, lean = (r() - 0.5) * 0.34;
    const mid: P = [x + lean * 0.1, top - long * 0.5], end: P = [x + lean, top - long], thin = (w: number) => (t: number) => w * (1 - t * 0.62);
    s.stroke(3, [x, top], mid, end, thin(0.018));
    const fork: P = [x + lean * 0.3, top - long * 0.52];
    s.stroke(3, fork, [fork[0] - lean * 0.5, fork[1] - 0.08], [fork[0] - lean * 0.9 - 0.04, fork[1] - 0.16], thin(0.012));
  }
}
/** The lip of a turf: two rows of short strands that lean against each other, like the bound edge of a rug. */
const STRANDS = 5;
function plait(x: number, y: number): { d: number; dark: boolean } {
  const h = (1 - LIP) / 2, v = y - LIP, row = v < h ? 0 : 1, within = (v - row * h) / h - 0.5;
  const u = x * STRANDS + (row ? -within : within) * 0.9 + 40, f = u - Math.floor(u) - 0.5;
  return { d: (0.5 - Math.abs(f)) / STRANDS / 1.5 * Math.min(1, (0.5 - Math.abs(within)) * 5), dark: row === 0 };
}

/** Moss cushions: a few separate rounds that lean on each other, each with a crescent of shade. */
function cushions(s: Sheet, x: number, y: number, r: () => number, size: number): void {
  let a = r() * TAU, px = x, py = y, q = size;
  for (let i = 0, n = 3 + Math.floor(r() * 3); i < n; i++) {
    const cx = px, cy = py, rad = q, body = (u: number, v: number) => rad - Math.hypot((u - cx) * 0.86, v - cy);
    s.stamp(1, cx - rad * 1.2, cy - rad, cx + rad * 1.2, cy + rad, (u, v) => Math.min(body(u, v), body(u + rad * 0.2, v + rad * 0.34)));
    s.stamp(0, cx - rad * 1.2, cy - rad, cx + rad * 1.2, cy + rad, (u, v) => Math.min(body(u, v), -body(u + rad * 0.2, v + rad * 0.34) - 0.004));
    const next = size * (0.45 + r() * 0.45);
    a += 0.7 + r() * 1.5; px += Math.cos(a) * (q + next + 0.02) * 1.12; py += Math.sin(a) * (q + next + 0.02); q = next;
  }
}

/** One set stone: a fat lens, and on it the facet that catches the light. */
function bead(s: Sheet, cx: number, cy: number, long: number, wide: number, turn: number): void {
  const h = long / 2, c = Math.cos(turn), n = Math.sin(turn);
  const body = (x: number, y: number) => {
    const a = Math.abs((x - cx) * c + (y - cy) * n) / h, b = Math.abs((y - cy) * c - (x - cx) * n);
    return a >= 1 ? -Math.hypot((a - 1) * h, b) : (wide / 2) * Math.sqrt(1 - a * a) * (1 - 0.25 * a) - b;
  };
  s.stamp(2, cx - h, cy - h, cx + h, cy + h, body);
  s.stamp(1, cx - h, cy - h, cx + h, cy + h, (x, y) => Math.min(body(x, y) - 0.012, (y - cy) * c - (x - cx) * n - wide * 0.04 + ((x - cx) * c + (y - cy) * n) * 0.22));
}

const chalk = (s: Sheet) => scatter(s, 67, 5, (x, y, r) => s.lens(0, x, y, 1.5 + r() * 0.9, 0.12 + r() * 0.06, (r() - 0.5) * 0.1), 0.9);
const patternPainters: Record<(typeof PATTERNS)[number], (s: Sheet) => void> = {
  plain: () => {},
  grain: (s) => scatter(s, 11, 30, (x, y, r, i) => {
    s.lens(i % 2 ? 0 : 1, x, y, 0.22 + r() * 0.26, 0.07 + r() * 0.07, (r() - 0.5) * 0.9);
  }, 0.5),
  ripple: (s) => scatter(s, 23, 20, (x, y, r, i) => {
    s.lens(i % 2 ? 0 : 1, x, y, 0.7 + r() * 0.8, 0.05 + r() * 0.05, (r() - 0.5) * 0.22);
  }, 0.55),
  fibre: (s) => scatter(s, 41, 34, (x, y, r, i) => {
    s.lens(i % 3 ? 0 : 1, x, y, 0.8 + r() * 1.3, 0.05 + r() * 0.07, Math.PI / 2 + (r() - 0.5) * 0.08);
  }, 0.36),
  strata: (s) => {
    const level = (x: number, y: number) => y + 0.07 * wave(x, 1, 0.4) + 0.045 * wave(x, 3, 2.1);
    const band = (ch: Channel, at: number, half: number) => s.every(ch, (x, y) => {
      const o = level(x, y) - at, d = Math.abs(o - Math.round(o / 4) * 4);
      return Math.max(half - d, s.f[(Math.floor(y / 4 * s.size) * s.size + Math.floor(x / 4 * s.size)) * 4 + ch]);
    });
    band(0, 0.4, 0.13); band(0, 1.75, 0.2); band(0, 3.1, 0.09);
    band(1, 1.05, 0.16); band(1, 2.55, 0.11); band(1, 3.6, 0.15);
  },
  cells: (s) => {
    // Shale splits into long flat facets. Neighbours with the same tone merge, so shapes stay irregular.
    const r = dice(57), seeds: Array<{ x: number; y: number; tone: number }> = [];
    for (let i = 0; i < 18; i++) seeds.push({ x: r() * 4, y: r() * 4, tone: [0, -1, 0, 1, 0, -1][i % 6] });
    const squash = 1.7;
    const facet = (ch: Channel, tone: number) => s.every(ch, (x, y) => {
      let own = 9, other = 9, ownX = 0, ownY = 0, othX = 0, othY = 0;
      for (const c of seeds) for (let kx = -4; kx <= 4; kx += 4) for (let ky = -4; ky <= 4; ky += 4) {
        const dx = c.x + kx - x, dy = (c.y + ky - y) * squash, d = Math.hypot(dx, dy);
        if (c.tone === tone) { if (d < own) { own = d; ownX = dx; ownY = dy; } }
        else if (d < other) { other = d; othX = dx; othY = dy; }
      }
      return ((other * other - own * own) / (2 * Math.hypot(ownX - othX, ownY - othY) || 1)) / 1.35;
    });
    facet(0, -1); facet(1, 1);
  },
  // Chalk: a few long, faint beds. 
  speckle: (s) => chalk(s),
  brick: (s) => {
    // Long thin courses that step by a third, never by half.
    const h = 1 / 3, w = 1, r = dice(83), tones = Array.from({ length: 48 }, () => r());
    const local = (x: number, y: number) => {
      const row = Math.floor(y / h), sx = x + (row % 3) * (w / 3), col = Math.floor(sx / w) % 4;
      const du = w / 2 - Math.abs((((sx % w) + w) % w) - w / 2), dv = h / 2 - Math.abs((((y % h) + h) % h) - h / 2);
      const k = 0.07, d = du < k && dv < k ? k - Math.hypot(k - du, k - dv) : Math.min(du, dv);
      return { d, tone: tones[(row * 4 + col) % 48] };
    };
    s.every(3, (x, y) => 0.016 - local(x, y).d);
    s.every(0, (x, y) => { const b = local(x, y); return b.tone < 0.27 ? b.d - 0.03 : -1; });
    s.every(1, (x, y) => { const b = local(x, y); return b.tone > 0.76 ? b.d - 0.03 : -1; });
  },
  // A vein, not a sprinkle: lens-cut stones set end to end like a string of beads. Four veins climb through the pattern, one
  // through every block, so a lone block still shows a piece of one and a wall shows it running on.
  crystal: (s) => {
    const r = dice(97);
    for (let k = 0; k < 4; k++) {
      const phase = r() * TAU, bend = 0.17 + r() * 0.08;
      const path = (x: number) => k + 0.5 + x + bend * wave(x, 1, phase) + 0.07 * wave(x, 3, phase * 2);
      for (let x = 0.02, i = 0; x < 3.9; i++) {
        // Stones swell and shrink along the vein.
        const size = 0.55 + 0.45 * wave(x, 2, phase + 1) * 0.8 + r() * 0.25, reach = 0.09 + 0.13 * Math.max(0.1, size);
        const x1 = Math.min(4.02, x + reach * 1.5), turn = Math.atan2(path(x1) - path(x), x1 - x), long = Math.hypot(path(x1) - path(x), x1 - x);
        const cx = (x + x1) / 2, cy = path(cx), wide = long * (0.5 + r() * 0.16);
        bead(s, cx, cy, long * 0.97, wide, turn);
        // Now and then a small stone rides beside the string.
        if (i % 3 === 1) { const side = i % 2 ? 1 : -1, off = wide * 0.5 + 0.075; bead(s, cx - Math.sin(turn) * off * side, cy + Math.cos(turn) * off * side, 0.13 + r() * 0.05, 0.075, turn + 0.35 * side); }
        x = x1;
      }
    }
  },
  // Reed laid in courses: a ragged lip, shade under it, a few pale bundles and here and there a knot of cord.
  courses: (s) => {
    const r = dice(311), bundles = 24, ends = Array.from({ length: 8 * bundles }, () => r()), pale = Array.from({ length: 8 * bundles }, () => r());
    const local = (x: number, y: number) => {
      const u = (((x / 4) * bundles) % bundles + bundles) % bundles, b = Math.floor(u), side = (0.5 - Math.abs(u - b - 0.5)) * (4 / bundles);
      const lip = (k: number) => k * 0.5 + 0.04 + 0.13 * ends[(((k % 8) + 8) % 8) * bundles + b] + Math.max(0, 0.035 - side) * 0.9;
      let k = Math.floor(y * 2); if (y < lip(k)) k--;
      return { up: y - lip(k), down: lip(k + 1) - y, side, tone: pale[(((k % 8) + 8) % 8) * bundles + b] };
    };
    s.every(3, (x, y) => { const l = local(x, y); return 0.011 - Math.min(l.up, l.down); });
    s.every(0, (x, y) => { const l = local(x, y); return 0.1 - l.down; });
    s.every(1, (x, y) => { const l = local(x, y); return l.tone > 0.7 ? Math.min(l.up - 0.02, l.side - 0.012, l.down - 0.15) : -1; });
    for (const [x, y] of [[0.4, 0.3], [1.65, 1.36], [2.9, 0.82], [3.5, 2.3], [0.95, 2.84], [2.2, 3.35]] as P[]) { s.lens(2, x, y, 0.24, 0.1, 0.1); }
  },
  // Coal lies in flat beds that pinch out. Slanting cleats part each bed into blocks, every other one catching the light.
  // Every seam is drawn from the shapes that the other looks use too (src/art/motifs/seams.ts): the body, and its lit parts.
  beds: (s) => {
    s.every(2, coalAt);
    // A thin line of light on the upper edge, and slanting cleats that catch it.
    s.every(1, (x, y) => {
      const k = coalAt(x, y), f = (x + y * 0.5) / 0.18 + 40, odd = Math.floor(f) % 2 === 0;
      return Math.max(Math.min(k - 0.008, 0.024 - k, -coalAt(x, y + 0.04)), odd ? Math.min(k - 0.03, (0.5 - Math.abs(f - Math.floor(f) - 0.5)) * 0.16 - 0.012, coalAt(x, y - 0.07) - 0.02) : -1);
    });
  },
  branches: (s) => {
    for (const t of TWIGS) for (const ox of [0, 2]) for (const oy of [0, 2]) {
      const r = t.w / 2, limb = (dx: number, dy: number, w: number) => (x: number, y: number): number => {
        const ax = t.ax + ox + dx, ay = t.ay + oy + dy, ex = t.bx - t.ax, ey = t.by - t.ay, k = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)));
        return w - Math.hypot(x - ax - ex * k, y - ay - ey * k);
      };
      const x0 = Math.min(t.ax, t.bx) + ox - r, x1 = Math.max(t.ax, t.bx) + ox + r, y0 = Math.min(t.ay, t.by) + oy - r, y1 = Math.max(t.ay, t.by) + oy + r;
      s.stamp(2, x0, y0, x1, y1, limb(0, 0, r)); s.stamp(1, x0, y0, x1, y1, limb(-r * 0.32, r * 0.36, r * 0.42));
    }
  },
  blades: (s) => {
    for (const l of BLADES) for (const ox of [0, 2]) for (const oy of [0, 2]) {
      const x = l.x + ox, y = l.y + oy, ex = x + l.c * l.long, ey = y + l.s * l.long, w = l.w * 1.4, box = [Math.min(x, ex) - w, Math.min(y, ey) - w, Math.max(x, ex) + w, Math.max(y, ey) + w] as const;
      s.stamp(2, ...box, (px, py) => bladeAt(l, px, py).k);
      s.stamp(1, ...box, (px, py) => { const b = bladeAt(l, px, py); return Math.min(b.k - 0.009, b.q * l.w); });
    }
  },
  folds: (s) => {
    s.every(2, (x, y) => { const f = foldAt(x, y); return f.half < 0.03 ? -1 : (1 - Math.abs(f.l)) * f.half; });
    s.every(1, (x, y) => { const f = foldAt(x, y), up = Math.min(f.l - 0.42, 0.9 - f.l), low = Math.min(f.l + 0.34, 0.06 - f.l); return f.half < 0.03 ? -1 : Math.max(up, low) * f.half; });
  },
  leaf: (s) => scatter(s, 113, 56, (x, y, r, i) => {
    s.lens(i % 2 ? 0 : 1, x, y, 0.42 + r() * 0.16, 0.18 + r() * 0.06, r() * TAU);
  }, 0.33),
  boards: (s) => {
    const edges = [0, 0.38, 0.68, 1], r = dice(127), tones = Array.from({ length: 48 }, () => r());
    const local = (x: number, y: number) => {
      const by = Math.floor(y), f = y - by, k = f < edges[1] ? 0 : f < edges[2] ? 1 : 2, row = by * 3 + k;
      const joint = ((row * 7) % 5) * 0.4, sx = (x - joint + 8) % 2, col = Math.floor(((x - joint + 8) % 4) / 2);
      return { v: Math.min(f - edges[k], edges[k + 1] - f), u: Math.min(sx, 2 - sx), tone: tones[(row * 2 + col) % 48] };
    };
    s.every(3, (x, y) => { const b = local(x, y); return 0.014 - Math.min(b.u, b.v); });
    s.every(0, (x, y) => { const b = local(x, y); return b.tone < 0.3 ? Math.min(b.u, b.v) - 0.014 : -1; });
    s.every(1, (x, y) => { const b = local(x, y); return b.tone > 0.74 ? Math.min(b.u, b.v) - 0.014 : -1; });
  },
  rings: (s) => {
    const rad = (x: number, y: number) => {
      const a = (x % 1) - 0.5, b = (y % 1) - 0.5, th = Math.atan2(b, a);
      return Math.pow(Math.pow(Math.abs(a), 3) + Math.pow(Math.abs(b), 3), 1 / 3) * (1 + 0.03 * Math.sin(th * 3 + 0.7));
    };
    s.every(0, (x, y) => rad(x, y) - 0.43);
    s.every(3, (x, y) => { const q = rad(x, y); return 0.013 - Math.min(Math.abs(q - 0.15), Math.abs(q - 0.25), Math.abs(q - 0.36)); });
    s.every(1, (x, y) => 0.09 - rad(x, y));
  },
  loam: courses,
  sod: (s) => {
    courses(s); roots(s);
    // Above the lip the first three fields change their meaning: dark strands, light strands, nothing.
    const { f, size } = s, px = 4 / size;
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const x = (i + 0.5) * px, y = (j + 0.5) * px, v = y - Math.floor(y), o = (j * size + i) * 4;
      if (v < LIP) continue;
      const p = plait(x, v);
      f[o] = p.dark ? p.d - 0.012 : -1; f[o + 1] = p.dark ? -1 : p.d - 0.012; f[o + 2] = -1; f[o + 3] = 0.011 - p.d;
    }
  },
  cushion: (s) => {
    scatter(s, 173, 8, (x, y, r) => cushions(s, x, y, r, 0.1 + r() * 0.09), 1.05);
    // Fine, uneven brushstrokes between broad leaves. They turn in groups along the wind.
    const pick = dice(175);
    for (let i = 0; i < 37; i++) {
      const x = pick() * 4, y = pick() * 4, heading = 0.51 + pick() * 0.51;
      for (let j = -1; j <= 1; j++) {
        s.lens(i % 3 === 1 ? 0 : 1, x + j * 0.065, y + pick() * 0.15, 0.09 + pick() * 0.17, 0.025 + pick() * 0.024, heading + j * 0.24);
      }
    }
    // Seed heads: a few points of the accent, always in small companies.
    const r = dice(179);
    for (let i = 0; i < 5; i++) { const x = r() * 4, y = r() * 4; for (let k = 0; k < 4; k++) s.disc(2, x + (r() - 0.5) * 0.42, y + (r() - 0.5) * 0.42, 0.018 + r() * 0.014); }
  },
  // Straw combed by the wind: loose files of short lenses, all lying the same way.
  straw: (s) => scatter(s, 181, 9, (x, y, r, i) => {
    const turn = 0.35 + (r() - 0.5) * 0.3, n = 3 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) {
      const along = (k - n / 2) * 0.2 + r() * 0.06, off = (k % 2 ? 1 : -1) * (0.05 + r() * 0.05);
      s.lens((k + i) % 2 ? 0 : 1, x + Math.cos(turn) * along - Math.sin(turn) * off, y + Math.sin(turn) * along + Math.cos(turn) * off, 0.24 + r() * 0.14, 0.055, turn + (r() - 0.5) * 0.25);
    }
  }, 0.95),
  frost: (s) => scatter(s, 191, 12, (x, y, r, i) => {
    // Splinters of ice that spread from one point, each a kite with one lit side.
    const n = 3 + Math.floor(r() * 3), turn = r() * TAU;
    for (let k = 0; k < n; k++) {
      const a = turn + k * (0.55 + r() * 0.2), l = 0.2 + r() * 0.24, w = l * 0.2;
      const at = (d: number, side: number): P => [x + Math.cos(a) * d - Math.sin(a) * side, y + Math.sin(a) * d + Math.cos(a) * side];
      s.convex(1, [at(l, 0), at(l * 0.4, w), at(0.03, 0)]);
      s.convex(i % 3 ? 0 : 2, [at(l, 0), at(0.03, 0), at(l * 0.4, -w)]);
    }
  }, 0.8),
  // Spire: fans of three needles that point down and out, one lit, two in shade.
  needle: (s) => scatter(s, 197, 30, (x, y, r, i) => {
    const l = 0.34 + r() * 0.14, side = i % 2 ? 1 : -1;
    for (let k = 0; k < 3; k++) { const a = -Math.PI / 2 + side * (0.2 + k * 0.52); s.lens(k === 1 ? 1 : 0, x + Math.cos(a) * l * 0.5, y + Math.sin(a) * l * 0.5, l, 0.085, a); }
  }, 0.44),
  dapple: (s) => scatter(s, 199, 15, (x, y, r) => s.lens(0, x, y, 0.62 + r() * 0.5, 0.34 + r() * 0.14, r() * TAU), 0.72),
  // Water: slow swells as crescents, and next to them the flecks that catch the sun.
  swell: (s) => {
    scatter(s, 211, 15, (x, y, r, i) => s.lens(i % 2 ? 0 : 1, x, y, 0.8 + r() * 0.8, 0.13 + r() * 0.1, (r() - 0.5) * 0.35), 0.62);
    scatter(s, 223, 20, (x, y, r) => s.lens(2, x, y, 0.3 + r() * 0.34, 0.075 + r() * 0.05, (r() - 0.5) * 0.24), 0.55);
    scatter(s, 227, 8, (x, y, r) => { const l = 0.7 + r() * 0.8, b = 0.05 + r() * 0.05; s.stroke(3, [x - l / 2, y], [x, y + b * 2], [x + l / 2, y], (t) => 0.022 * Math.sin(Math.PI * t) + 0.002); }, 0.95);
  },
};

/** Four slow value-noise fields that tile. They wobble light edges and tint large areas. */
function paintNoise(size: number, out: Uint8Array, offset: number): void {
  const lattice = [6, 11, 17, 4];
  lattice.forEach((cells, ch) => {
    const r = dice(200 + ch), octave = (n: number) => {
      const grid = Float32Array.from({ length: n * n }, () => r());
      return (x: number, y: number) => {
        const gx = x * n, gy = y * n, ix = Math.floor(gx), iy = Math.floor(gy);
        const q = (t: number) => t * t * t * (t * (t * 6 - 15) + 10), fx = q(gx - ix), fy = q(gy - iy);
        const at = (a: number, b: number) => grid[(b % n) * n + (a % n)];
        return (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy;
      };
    };
    const low = octave(cells), high = octave(cells * 2);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const v = low(i / size, j / size) * 0.72 + high(i / size, j / size) * 0.28;
      // Stretch around the middle so thresholds near .5 split areas about evenly.
      out[offset + (j * size + i) * 4 + ch] = Math.max(0, Math.min(255, Math.round((0.5 + (v - 0.5) * 1.7) * 255)));
    }
  });
}

export const MARK_LAYERS = PATTERNS.length + 1;

/** One layer of the array: four distance fields per texel. Layers do not depend on each other, so any thread may paint any of them. */
export function paintMarkLayer(size: number, layer: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(size * size * 4);
  if (layer === NOISE_LAYER) { paintNoise(size, out, 0); return out; }
  const sheet = new Sheet(size);
  patternPainters[PATTERNS[layer]](sheet);
  sheet.encode(out, 0);
  return out;
}
