/**
 * Seams run through shale as real veins, and each mineral grows its own way, so a miner reads the shape before the
 * color: coal in lenses, verdel in branches, skysteel in sheaves of blades, sunglass in long runs, umbrite in open folds.
 * Ink 0 is the host rock, ink 1 the mineral.
 */
import { cell, clamp, fbm, fract, gnoise, mix, rnd, smooth, tri, vnoise, voronoi } from "../noise";
import { addTone, inside, type Dab, type Painter } from "../paint";
import { greyshale } from "./rock";

const TAU = Math.PI * 2;

/** Host rock, the same as in a wall of it, so that a vein sits in the land. Close to the mineral it sinks into a dark socket. */
function host(d: Dab, u: number, v: number, b: Parameters<Painter>[3], near: number): void {
  greyshale(d, u, v, b);
  d.tone *= mix(1, 0.34, near); d.height *= mix(1, 0.35, near);
}
function mineral(d: Dab): void { d.ink = 1; d.accent = 0; d.glow = 0; d.rough = 0; }

/** Flat beds of glossy coal with ember flecks. Each swells, thins out and ends in the rock, no two at one place. */
export const COAL = [[0.52, 0.2, 0.78, 0.15], [1.62, 0.36, 0.62, 0.13], [0.98, 0.76, 0.86, 0.16], [1.98, 0.98, 0.5, 0.1], [0.36, 1.26, 0.7, 0.14], [1.4, 1.42, 0.74, 0.16], [0.6, 1.74, 0.6, 0.12], [1.74, 1.86, 0.5, 0.11]] as const;
export const coalAt = (u: number, v: number): number => {
  let best = -9;
  for (const [cx, cy, long, thick] of COAL) {
    let x = u - cx, y = v - cy; x -= 2 * Math.round(x / 2); y -= 2 * Math.round(y / 2);
    const t = x / long, a = 1 - t * t; best = Math.max(best, a <= 0 ? -Math.hypot((Math.abs(t) - 1) * long, y) : thick * Math.sqrt(a) * (0.5 + 0.5 * a) - Math.abs(y - 0.04 * Math.sin(x * 5 + cy * 9)));
  }
  return best;
};
export const cindercoal: Painter = (d, u, v, b) => {
  const s = b.span, k = 0.02 * gnoise(u * 8, v * 8, 8 * s, 8 * s, 501) - coalAt(u, v);
  if (k > 0) { host(d, u, v, b, 1 - smooth(0, 0.1, k)); return; }
  mineral(d);
  voronoi(u * 6, v * 9, 6 * s, 9 * s, 502, 0.9);
  const facet = clamp(cell.dx * 0.8 + cell.dy * 1.1 + 0.5), rim = smooth(0, 0.1, cell.edge);
  d.tone = clamp((0.1 + facet * 0.5 + (cell.id - 0.5) * 0.3) * mix(0.4, 1, rim)); d.height = 0.6 + facet * 0.2 + rim * 0.1;
  if (cell.id > 0.86) { d.accent = inside(cell.f1 - Math.max(0.16, b.min * 5), 0.03) * 0.95; d.tone = Math.max(d.tone, 0.5); }
  if (b.fine) addTone(d, 0.1 * fbm(u * 30, v * 60, 30 * s, 60 * s, 503, 2));
};

/** Branches are grown once from fixed numbers, then only measured. Four trees stand on two by two blocks and reach into each other. */
interface Twig { ax: number; ay: number; bx: number; by: number; w: number }
export const TWIGS: Twig[] = [];
function grow(x: number, y: number, a: number, len: number, w: number, seed: number): void {
  const bx = x + Math.cos(a) * len, by = y + Math.sin(a) * len;
  TWIGS.push({ ax: x, ay: y, bx, by, w });
  if (len < 0.15) return;
  const r = rnd(seed, 1, 511), t = rnd(seed, 2, 511);
  grow(bx, by, a + (r - 0.5) * 0.5, len * 0.84, w * 0.84, seed * 3 + 1);
  grow(bx, by, a + (r > 0.5 ? -1 : 1) * (0.75 + t * 0.5), len * 0.66, w * 0.72, seed * 3 + 2);
}
for (const [x, y, a, seed] of [[0.2, 0.05, 1.0, 5], [1.42, 0.22, 1.9, 8], [0.72, 1.0, 1.25, 11], [1.8, 1.16, 1.95, 7]] as const) grow(x, y, a, 0.3, 0.135, seed);
/** Green metal that grew like coral, with bare copper on its spine. */
export const verdel: Painter = (d, u, v, b) => {
  const s = b.span; let k = 9, across = 0;
  for (const t of TWIGS) {
    const ex = t.bx - t.ax, ey = t.by - t.ay; let x = u - (t.ax + t.bx) / 2, y = v - (t.ay + t.by) / 2; x -= 2 * Math.round(x / 2); y -= 2 * Math.round(y / 2);
    const q = clamp((x * ex + y * ey) / (ex * ex + ey * ey) + 0.5) - 0.5, dx = x - ex * q, dy = y - ey * q;
    const half = Math.max(t.w * 0.5, b.min * 0.52), o = Math.hypot(dx, dy) - half;
    if (o < k) { k = o; across = (dy - dx * 0.6) / half; }
  }
  k += b.fine ? 0.018 * gnoise(u * 14, v * 14, 14 * s, 14 * s, 512) : 0;
  if (k > 0) { host(d, u, v, b, 1 - smooth(0, 0.08, k)); return; }
  mineral(d);
  const round = clamp(-k / 0.055);
  d.tone = clamp(0.4 + across * 0.42 + (vnoise(u * 9, v * 9, 9 * s, 9 * s, 513) - 0.5) * 0.4); d.height = 0.62 + round * 0.36;
  d.accent = smooth(0.8, 1, round - 0.1 + 0.4 * gnoise(u * 7, v * 7, 7 * s, 7 * s, 514)) * 0.7;
  if (b.fine) addTone(d, 0.22 * fbm(u * 26, v * 26, 26 * s, 26 * s, 515, 2));
};

/**
 * Pale metal that cooled in sheaves: from one foot in the rock five or six flat blades part like the sticks of a fan, each
 * with a lit and a shaded half and a point cut on a slant. Nothing crosses at a right angle. Foot, first angle, last angle,
 * how long, on a picture two blocks wide and high.
 */
const SHEAVES = [[0.3, 0.12, 0.18, 1.5, 0.92], [1.36, 0.42, 0.7, 2.3, 0.74], [0.62, 1.1, 0.5, 2.0, 0.82], [1.7, 1.24, 0.1, 1.42, 0.86]] as const;
/** Every blade: foot, direction, length, half width, a number of its own. Later ones lie on top. */
export const BLADES: readonly { x: number; y: number; c: number; s: number; long: number; w: number; id: number }[] = SHEAVES.flatMap(([x, y, from, to, reach], k) =>
  Array.from({ length: 5 }, (_, i) => {
    const n = [0, 4, 1, 3, 2][i], id = rnd(n, k, 521), a = mix(from, to, n / 4) + (rnd(n, k, 522) - 0.5) * 0.12;
    return { x: x - Math.cos(a) * 0.05, y: y - Math.sin(a) * 0.05, c: Math.cos(a), s: Math.sin(a), long: reach * (0.55 + 0.45 * rnd(n, k, 523)), w: 0.045 + 0.028 * rnd(n, k, 526), id };
  }));
/** How far inside a blade a place lies: negative outside. `q` is the share across it, -1 to 1. */
export function bladeAt(l: (typeof BLADES)[number], u: number, v: number, least = 0): { k: number; q: number; along: number } {
  const mx = l.x + l.c * l.long / 2, my = l.y + l.s * l.long / 2; let x = u - mx, y = v - my; x -= 2 * Math.round(x / 2); y -= 2 * Math.round(y / 2);
  const along = x * l.c + y * l.s + l.long / 2, across = y * l.c - x * l.s, t = along / l.long;
  // Narrow at the foot, widest past the middle, then cut to a point from one side.
  const w = Math.max(least, l.w * (0.5 + 0.8 * Math.min(1, t * 1.7)));
  return { k: Math.min(w - Math.abs(across), along, (l.long - along - across * 1.1) * 0.7), q: across / w, along };
}
export const skysteel: Painter = (d, u, v, b) => {
  const s = b.span; let near = 9;
  for (let i = BLADES.length - 1; i >= 0; i--) {
    const l = BLADES[i], { k, q, along } = bladeAt(l, u, v, b.min * 0.6);
    if (k <= 0) { near = Math.min(near, -k); continue; }
    mineral(d);
    const upper = q > 0;
    d.tone = clamp((upper ? 0.8 : 0.3) + (l.id - 0.5) * 0.26 - (1 - Math.min(1, along * 4)) * 0.2); d.height = 0.7 + (1 - Math.abs(q)) * 0.28; d.rough = -0.15;
    if (b.fine) {
      addTone(d, (vnoise(along * 3 + 9, q * 9 + 90, 1 << 16, 1 << 16, 524) - 0.5) * 0.22); d.height += 0.03 * gnoise(u * 20, v * 20, 20 * s, 20 * s, 525);
      d.accent = smooth(0.012, 0, k) * 0.35; if (k < 0.006) d.tone *= 0.6;
    }
    return;
  }
  host(d, u, v, b, 1 - smooth(0, 0.09, near));
};

/**
 * Runs of glass that set in the rock, for the icon and the sheet: one block's worth of what src/art/sunglass.ts pours
 * through the land, drawn so that it closes on itself. Middle, half length, half width, tint.
 */
const POURS = [[0.36, 0.5, 0.66, 0.215, 0.15], [0.86, 0.04, 0.46, 0.13, 0.8], [0.7, 0.62, 0.3, 0.055, 0.4]] as const, SKIN = 0.03;
export const sunglass: Painter = (d, u, v, b) => {
  let depth = -9, heart = 0, tint = 0;
  for (const [cx, cy, long, wide, own] of POURS) for (let o = -1; o <= 1; o++) {
    const y = v - cy + o, t = y / long, body = 1 - t * t;
    let x = u - cx - y * 0.13; x -= Math.round(x);
    const full = Math.max(1e-3, wide * body * (1 - 0.32 * t) * (0.75 + 0.25 * body)), k = body <= 0 ? -1 : full - Math.abs(x + 0.03 * Math.sin(t * 2.4));
    if (k > depth) { depth = k; heart = clamp(k / wide); tint = own; }
  }
  if (depth < -SKIN) { host(d, u, v, b, 0); return; }
  mineral(d);
  if (depth < Math.max(0.004, b.min * 0.2)) { d.accent = 1; d.tone = 0.8; d.height = 0.95; d.rough = 0.5; return; }
  // Rings follow the border inward, as in the cut end of a log.
  const ring = Math.abs(fract(heart * 4) - 0.5) * 2;
  d.tone = clamp(0.16 + heart * 0.8 - tint * 0.18 - (b.fine ? 0.16 : 0.1) * smooth(0.5, 0.95, ring)); d.height = 0.86 - heart * 0.4; d.glow = 0.2 + heart * 0.45;
  if (b.fine) addTone(d, 0.08 * fbm(u * 8, v * 3, 8, 3, 532, 2));
};

/**
 * Violet stone in thin sheets, folded like cloth. Bands lean through the rock, open at both ends, never a ring with something
 * in the middle. One is broad and runs on; its neighbour is narrow, swells once and ends in the rock. One edge of each sheet
 * holds the light. Returns the share across the band, -1 to 1 inside, and half its width in blocks.
 */
export function foldAt(u: number, v: number, wobble = 0): { l: number; half: number } {
  const fold = v - u + 0.13 * Math.sin(TAU * (u / 2 + 0.1)) + 0.09 * Math.sin(TAU * (v + 0.35)) + 0.05 * Math.sin(TAU * (2 * u + 0.35)) + wobble + 0.3, lane = Math.floor(fold);
  const broad = (((lane % 2) + 2) % 2) === 0, along = u + v, k = broad ? 0.25 + 0.075 * Math.sin(Math.PI * along + 0.6) : 0.19 * Math.sqrt(Math.max(0, 0.3 + 0.9 * Math.sin(Math.PI * along + 2.6)));
  return { l: (fold - lane - 0.5) / Math.max(1e-3, k), half: k * 0.72 };
}
export const umbrite: Painter = (d, u, v, b) => {
  const s = b.span, { l, half } = foldAt(u, v, b.fine ? 0.02 * gnoise(u * 9, v * 9, 9 * s, 9 * s, 542) : 0);
  if (Math.abs(l) > 1 || half < 0.03) { host(d, u, v, b, half < 0.03 ? 0 : 1 - smooth(1, 1 + 0.08 / half, Math.abs(l))); return; }
  mineral(d);
  const n = half > 0.13 ? 3 : 2, q = (l * 0.5 + 0.5) * n, k = Math.min(n - 1, Math.floor(q)), f = q - k, id = rnd(k, 0, 541);
  d.tone = clamp(0.1 + f * 0.62 + (id - 0.5) * 0.2); d.height = 0.55 + f * 0.4;
  d.glow = smooth(0.45, 0.95, f) * 0.6; d.accent = b.fine ? smooth(0.86, 0.97, f) * 0.8 : 0;
  if (f < (b.fine ? 0.1 : 0.2)) { d.tone *= 0.4; d.height -= 0.2; }
  if (b.fine) addTone(d, 0.15 * fbm(u * 20, v * 20, 20 * s, 20 * s, 543, 2) + (tri(q * 5) - 0.5) * 0.08);
};
