/** Rock. Each kind is told apart by how it breaks: leaves, bands, soft chalk, columns, one hot tear, knotted root. */
import { cell, clamp, fbm, fract, gnoise, mix, rnd, smooth, tri, voronoi, wrap } from "../noise";
import { addTone, inside, line, type Painter } from "../paint";

/** Shale splits into flat leaves. Seen from the side that is a stack of ragged ledges, never courses of brick. */
export const greyshale: Painter = (d, u, v, b) => {
  const s = b.span;
  const big = b.min > 0.055; // big texels only have room for the ledges themselves
  const base = gnoise(u, v * 4, s, 4 * s, 201) * 1.15 + (big ? 0 : gnoise(u * 3, v * 7, 3 * s, 7 * s, 202) * 0.55);
  const rag = b.fine ? 0.2 * gnoise(u * 8, v * 18, 8 * s, 18 * s, 203) + 0.09 * gnoise(u * 22, v * 40, 22 * s, 40 * s, 208) : 0;
  const y = (base + rag) * 3.1 + 20, row = Math.floor(y), f = y - row;
  const id = rnd(row, 0, 204);
  // f runs from the outer lip of a leaf (0) to the foot of the next one (1).
  const lip = 1 - smooth(0, b.fine ? 0.16 : 0.3, f), foot = smooth(b.fine ? 0.8 : 0.72, 1, f);
  d.tone = clamp(0.4 + (id - 0.5) * 0.4 + lip * 0.2 - foot * 0.3);
  d.height = clamp((row - 14) / 12) * 0.85 + 0.05 + (1 - f) * 0.03;
  // Slanting breaks, a few per block.
  const cut = u * 2 + v * 2 + 0.5 * gnoise(u * 2, v * 3, 2 * s, 3 * s, 205), cid = rnd(((Math.floor(cut) % (2 * s)) + 2 * s) % (2 * s), row, 206);
  const split = cid > 0.45 && !big ? line(fract(cut) - 0.5, 0.05, b.min * 1.5, b.soft * 3) : 0;
  d.tone = clamp(d.tone - split * 0.34); d.height -= split * 0.1;
  if (b.fine) {
    const leafy = gnoise(u * 5, v * 60 + base * 8, 5 * s, 60 * s, 207), rough = fbm(u * 10, v * 16, 10 * s, 16 * s, 209, 4);
    addTone(d, leafy * 0.12 + rough * 0.3); d.height += leafy * 0.02 + rough * 0.05;
    d.accent = smooth(0.18, 0.5, fbm(u * 2, v * 4, 2 * s, 4 * s, 210, 3)) * 0.34;
  }
};

/** Wide colored beds, one of them blue-green, bent like folded cloth. */
const BEDS = [0.86, 0.3, 0.62, 0.05, -1, 0.95, 0.45, 0.2, 0.75, 0.38];
export const bandrock: Painter = (d, u, v, b) => {
  const s = b.span;
  const y = v * 5 + 1.15 * gnoise(u, v * 0.5, s, s / 2 || 1, 211) + (b.fine ? 0.16 * gnoise(u * 4, v * 3, 4 * s, 3 * s, 212) : 0);
  bed(d, y, b.min * 5);
  if (b.fine) {
    const f = fract(y);
    const lam = gnoise(u * 3, y * 6, 3 * s, 60 * s, 213), worn = fbm(u * 6, v * 12, 6 * s, 12 * s, 214, 4);
    addTone(d, (tri(f * 3) - 0.5) * 0.07 + lam * 0.1 + worn * 0.24); d.height += lam * 0.07 + worn * 0.3;
    // Upright cracks stop at bed borders.
    const cut = u * 3 + 0.3 * worn + rnd(wrap(Math.floor(y), 10), 6, 215) * 3, hit = rnd(wrap(Math.floor(cut), 3 * s), wrap(Math.floor(y), 10), 219) > 0.62 ? line(fract(cut) - 0.5, 0.025, 0, b.soft * 3) : 0;
    addTone(d, -hit * 0.35); d.height -= hit * 0.25;
  }
};
/** From above the beds show as wide nested rings. */
export const bandrockTop: Painter = (d, u, v, b) => {
  const s = b.span, worn = b.fine ? fbm(u * 6, v * 6, 6 * s, 6 * s, 218, 4) : 0;
  const y = 5.4 + 3.1 * gnoise(u, v, s, s, 216) + 0.5 * gnoise(u * 3, v * 3, 3 * s, 3 * s, 217) + worn * 0.24;
  bed(d, y, b.min * 5);
  if (b.fine) { addTone(d, worn * 0.3 + (tri(fract(y) * 4) - 0.5) * 0.06); d.height += worn * 0.35; }
};
function bed(d: Parameters<Painter>[0], y: number, soft: number): void {
  const row = Math.floor(y), f = y - row, t = BEDS[wrap(row, BEDS.length)];
  d.accent = t < 0 ? 0.92 : 0;
  d.tone = t < 0 ? 0.5 : t;
  // Harder beds stand proud of softer ones.
  d.height = 0.35 + (t < 0 ? 0.35 : (rnd(wrap(row, 10), 3, 215)) * 0.4) - (1 - smooth(0, Math.max(0.1, Math.min(0.3, soft * 0.4)), f)) * 0.2;
}

/**
 * Soft chalk: broad quiet plates and no drawn line, so that a rib of it is one calm stone.
 */
export const chalkstone: Painter = (d, u, v, b) => {
  const s = b.span, plate = gnoise(u, v * 1.5, s, 3 * s / 2, 861) + 0.12 * gnoise(u * 3, v * 3, 3 * s, 3 * s, 862);
  d.tone = clamp(0.7 + plate * 0.1); d.height = plate > 0.3 ? 0.75 : 0.5;
  if (!b.fine) return;
  addTone(d, 0.16 * fbm(u * 7, v * 7, 7 * s, 7 * s, 223, 3));
  d.height = 0.55 + plate * 0.12 + 0.35 * fbm(u * 5, v * 5, 5 * s, 5 * s, 228, 4);
};

/**
 * Shells are a find: `src/render/core/shells.ts` tells which blocks of chalk hold some, the same in every look. Four groups
 * of scallops lie in a picture two blocks wide and high, one group to a block, and none touches the border of its block.
 * Hinge, size and the way each one opens, in blocks and radians. Four looks draw this same list.
 */
export const SHELLS = [
  [0.5, 0.25, 0.46, 1.5],
  [1.52, 0.6, 0.42, 2.9], [1.69, 0.14, 0.2, 0.75],
  [0.1, 1.5, 0.42, 0.2], [0.72, 1.7, 0.2, 1.1], [0.84, 1.37, 0.19, -1.9],
  [1.17, 1.2, 0.2, 0.9], [1.7, 1.3, 0.19, -0.9], [1.42, 1.62, 0.2, 2.5], [1.76, 1.87, 0.2, -1.8],
] as const;
/** Half the angle a scallop opens to, and how many ribs lie in that. */
export const FAN = 0.98, RIBS = 2.5;
/** The scallop at a place: how far inside its rim (blocks, negative outside), 0..1 from groove to rib, 0..1 from hinge to rim, blocks to the next groove. */
export function shellAt(u: number, v: number): { k: number; rib: number; far: number; near: number } {
  const best = { k: -9, rib: 0, far: 0, near: 0 };
  for (const [cx, cy, r, aim] of SHELLS) {
    let x = u - cx, y = v - cy; x -= 2 * Math.round(x / 2); y -= 2 * Math.round(y / 2);
    const d = Math.hypot(x, y), turn = Math.atan2(y, x) - aim, a = turn - Math.round(turn / 6.2832) * 6.2832, side = Math.abs(a);
    // The rim is drawn in a little between two ribs.
    const rib = tri(side / FAN * RIBS + 0.5), k = Math.min(r * (0.93 + 0.07 * rib) - d, (FAN - side) * Math.max(d, 0.02));
    if (k > best.k) { best.k = k; best.rib = rib; best.far = d / r; best.near = rib * 0.5 * (FAN / RIBS) * d; }
  }
  return best;
}
/**
 * For squares, sixteen to a block, a fan has to be set by hand: R a rib, g the groove beside it. Each stands at [x, y] squares
 * into the picture of two by two blocks, rows counted up the wall from below, and is turned by so many quarters to the left.
 */
const SCALLOP = ["....RR.RR....", "..RgRRgRRgR..", ".RRgRRgRRgRR.", "RRRRgRgRgRRRR", "RgRRgRgRgRRgR", ".RgRRRgRRRgR.", "..RgRRRRRgR..", "....RRRRR....", "...RRRRRRR..."];
const SMALL = ["RgRgR", "RgRgR", "RRgRR", ".RRR.", ".RRR."];
const LAID = [[SCALLOP, 1, 4, 0], [SCALLOP, 17, 2, 1], [SMALL, 26, 1, 0], [SCALLOP, 1, 17, 3], [SMALL, 10, 26, 0], [SMALL, 11, 18, 2], [SMALL, 17, 18, 3], [SMALL, 25, 17, 2], [SMALL, 20, 25, 1], [SMALL, 27, 24, 0]] as const;
const pressed = (x: number, y: number): string => {
  for (const [rows, left, low, turns] of LAID) {
    const wide = rows[0].length, high = rows.length, flat = turns % 2, i = x - left, j = y - low;
    if (i < 0 || j < 0 || i >= (flat ? high : wide) || j >= (flat ? wide : high)) continue;
    const [col, up] = [[i, j], [j, high - 1 - i], [wide - 1 - i, high - 1 - j], [wide - 1 - j, i]][turns], k = rows[high - 1 - up][col];
    if (k !== ".") return k;
  }
  return ".";
};
export const chalkShells: Painter = (d, u, v, b) => {
  chalkstone(d, u, v, b);
  if (b.min > 0.055) {
    // A groove stays above the chalk around the shell, or it turns into a row of holes.
    const k = pressed(Math.floor(u * 16), Math.floor(v * 16));
    if (k === "R") { d.tone = 0.96; d.height = 1; } else if (k === "g") { d.tone = 0.42; d.height = 0.75; d.accent = 0; }
    return;
  }
  const f = shellAt(u, v), rib = f.rib;
  if (f.k > 0) { d.tone = clamp(0.5 + rib * 0.5 - (1 - f.far) * 0.1); d.height = 0.72 + rib * 0.24; d.accent = (1 - rib) * 0.35; }
  else if (f.k > -0.02) { d.tone = 0.12; d.height = 0.28; d.accent = 0.3; }
};

/**
 * Cooled columns, two blocks to a picture, no two of one width. Each is broken off at heights of its own, and every break
 * shows the six-sided end of the lower piece as a pale step, the next piece standing back from it. Edges fall on sixteenths.
 */
export const COLUMNS = [0, 0.4375, 0.6875, 1.1875, 1.5, 2];
export const BREAKS = [[0.3125, 1.4375], [0.875], [0.5625, 1.75], [0.125, 1.1875], [0.8125, 1.625]];
export const pillarSide: Painter = (d, u, v, b) => {
  const s = b.span, x = wrap(u + (b.fine ? 0.014 * gnoise(u * 3, v * 5, 3 * s, 5 * s, 231) : 0), 2);
  let c = 0; while (x >= COLUMNS[c + 1]) c++;
  const w = COLUMNS[c + 1] - COLUMNS[c], f = (x - COLUMNS[c]) / w;
  // Where the ridges between facets sit differs per column, as on a real six-sided prism.
  const r1 = [0.28, 0.5, 0.2, 0.4, 0.34][c], r2 = [0.72, 0.96, 0.62, 0.9, 0.8][c], facet = f < r1 ? 0 : f < r2 ? 1 : 2;
  // Up from the last break, and down to the next one.
  let up = 9, down = 9, seg = 0;
  BREAKS[c].forEach((y0, i) => { const t = wrap(v - y0, 2); if (t < up) { up = t; seg = i; } down = Math.min(down, 2 - t); });
  const id = rnd(seg, c, 232), side = Math.min(f, 1 - f) * w;
  d.tone = clamp([0.66, 0.46, 0.26][facet] + (id - 0.5) * 0.3); d.height = [0.5 + (f / r1) * 0.25, 0.75, 0.75 - ((f - r2) / (1 - r2)) * 0.35][facet] + (id - 0.5) * 0.16;
  const cleft = line(side, 0.03, b.min * 0.55, b.soft);
  if (b.fine) {
    const worn = fbm(u * 9, v * 5, 9 * s, 5 * s, 233, 4);
    addTone(d, worn * 0.3 + smooth(0.02, 0, Math.min(Math.abs(f - r1), Math.abs(f - r2)) * w) * 0.14); d.height += worn * 0.12;
    d.accent = smooth(0.1, 0.5, worn) * 0.22;
  }
  // The end of the lower piece: its far corners are cut off, and what stands on it throws a short shadow.
  const step = 0.105 - Math.max(0, 0.09 - side) * 0.6;
  if (down < step) { d.tone = 0.86 + (id - 0.5) * 0.1; d.accent = 0.42; d.height = 0.98; }
  else if (up < Math.max(0.05, b.min)) { d.tone *= 0.35; d.height = 0.2; }
  d.tone = clamp(d.tone - cleft * 0.5); d.height -= cleft * 0.4;
};
export const pillarTop: Painter = (d, u, v, b) => {
  const s = b.span;
  voronoi(u * 3, v * 4, 3 * s, 4 * s, 236, 0.32, 0.5);
  const { id, edge, dx, dy } = cell;
  const gap = smooth(0, Math.max(0.07, b.min * 1.5), edge), rim = 1 - smooth(0.08, 0.22, edge);
  d.tone = clamp(0.02 + gap * (0.38 + id * 0.3 + rim * 0.2 + (dy - dx) * 0.2)); d.height = gap * (0.5 + id * 0.35);
  d.accent = gap * rim * 0.25;
  if (b.fine) { const worn = fbm(u * 8, v * 8, 8 * s, 8 * s, 237, 4); addTone(d, gap * worn * 0.4); d.height += gap * worn * 0.25; }
};

/**
 * Pale ash that baked shut over its fire and was scored from below: long lines of uneven length that run on from block to
 * block, swell and thin out, and join here and there. All the light comes from there, and the long ones lean the same way, as
 * a baker scores his loaves. One line is never the size of a block, so a wall of it is a landscape and not a row of marks.
 * Points along each line on a picture two blocks wide and high: x, y, half the width.
 */
const LINES = [
  [[0.05, 0.16, 0], [0.4, 0.27, 0.034], [0.8, 0.5, 0.074], [1.2, 0.59, 0.05], [1.6, 0.83, 0.07], [2, 1.0, 0.04], [2.36, 1.09, 0]],
  [[0.36, 1.33, 0], [0.76, 1.5, 0.062], [1.16, 1.58, 0.04], [1.5, 1.8, 0.03], [1.78, 1.86, 0]],
  [[1.2, 0.59, 0.03], [1.08, 0.86, 0.02], [1.14, 1.22, 0.022], [1.16, 1.58, 0.034]],
  [[1.3, 0.1, 0], [1.62, 0.18, 0.04], [1.95, 0.37, 0]],
] as const;
/** The same lines as straight pieces: from, to, half the width at either end. */
export const SCORES: readonly (readonly [x0: number, y0: number, x1: number, y1: number, w0: number, w1: number])[] =
  LINES.flatMap((l) => l.slice(1).map(([x, y, w], i) => [l[i][0], l[i][1], x, y, l[i][2], w] as const));
/** How far inside a score a place lies, in blocks; negative outside. */
export function scoreAt(u: number, v: number): number {
  let best = -9;
  for (const [x0, y0, x1, y1, w0, w1] of SCORES) {
    const ex = x1 - x0, ey = y1 - y0; let x = u - (x0 + x1) / 2, y = v - (y0 + y1) / 2; x -= 2 * Math.round(x / 2); y -= 2 * Math.round(y / 2);
    const t = clamp((x * ex + y * ey) / (ex * ex + ey * ey) + 0.5);
    best = Math.max(best, mix(w0, w1, t) - Math.hypot(x - ex * (t - 0.5), y - ey * (t - 0.5)));
  }
  return best;
}
export const emberrock: Painter = (d, u, v, b) => {
  const s = b.span;
  const crust = fbm(u * 2, v * 2, 2 * s, 2 * s, 241, b.fine ? 5 : 2);
  d.tone = clamp(0.62 + crust * 0.4); d.height = 0.6 + crust * 0.3;
  // Flour of ash lies on the swells; a few hairlines run through the crust.
  if (b.fine) {
    addTone(d, 0.2 * fbm(u * 18, v * 18, 18 * s, 18 * s, 242, 3));
    const hair = line(gnoise(u * 2.5, v * 2.5, 2.5 * s, 2.5 * s, 244), 0.03, 0, 0.02) * smooth(0, 0.3, gnoise(u * 2, v * 2, 2 * s, 2 * s, 245));
    addTone(d, -hair * 0.22); d.height -= hair * 0.12;
  }
  const rag = b.fine ? 0.022 : 0.03, k = scoreAt(u + rag * gnoise(u * 7, v * 7, 7 * s, 7 * s, 243), v + rag * gnoise(u * 7, v * 7, 7 * s, 7 * s, 246)) + b.min * 0.16;
  if (k > 0) {
    const deep = clamp(k / 0.055);
    d.height = 0.3 - deep * 0.3; d.accent = 1 - deep * 0.4; d.tone = 0.7 + deep * 0.3; d.glow = 0.4 + 0.6 * deep; d.rough = 0.2;
    return;
  }
  // The lips of a score stand up, pale with ash. Soot is only a breath: a dark ring would make a stone in a setting of it.
  const lip = smooth(-Math.max(0.06, b.min), 0, k), soot = b.fine ? smooth(-0.14, -0.02, k) : 0;
  addTone(d, lip * (b.fine ? 0.05 : 0.2) - soot * 0.26); d.height += lip * 0.35;
};

/** Petrified root: thick cables plaited over and under, ringed like horn. */
export const worldroot: Painter = (d, u, v, b) => {
  const s = b.span, wob = b.fine ? 0.05 * gnoise(u * 3, v * 3, 3 * s, 3 * s, 251) : 0;
  const p = (u + v) * 2 + wob, q = (u - v) * 2 - wob;
  const ip = Math.floor(p), iq = Math.floor(q), fp = fract(p) - 0.5, fq = fract(q) - 0.5;
  // In each crossing one cable passes over; parity alternates like a plait.
  const over = ((ip + iq) & 1) === 0, across = over ? fq : fp, along = over ? p : q;
  const half = 0.4, k = Math.abs(across) / half;
  const under = over ? Math.abs(fp) : Math.abs(fq);
  if (k > 1) {
    const other = over ? fp : fq, m = Math.abs(other) / half;
    d.tone = m < 1 ? 0.16 : 0; d.height = m < 1 ? 0.25 : 0;
    return;
  }
  const round = Math.sqrt(1 - k * k);
  const ring = line(fract(along * 3 + 0.2 * across) - 0.5, 0.16, b.min * 3.4, b.soft * 6);
  d.tone = clamp(0.2 + round * 0.4 - across * 0.55 - smooth(0.3, 0.5, under) * 0.2);
  d.height = 0.35 + round * 0.55 - ring * 0.06;
  d.accent = ring * 0.34 * round;
  if (b.fine) { const worn = fbm(p * 5 + 40, q * 5 + 40, 1 << 12, 1 << 12, 253, 3), fibre = gnoise(along * 3 + 40, across * 26 + 40, 1 << 12, 1 << 12, 254); void worn; addTone(d, fibre * 0.24 + 0.24 * fbm(u * 12, v * 12, 12 * s, 12 * s, 255, 3)); d.height += fibre * 0.08; d.accent *= 0.6 + 0.8 * smooth(-0.3, 0.3, fibre); }
};
