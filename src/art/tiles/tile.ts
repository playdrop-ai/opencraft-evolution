/**
 * One picture of 16 x 16 texels: the unit everything in the Pixel look is made of, and the drawing under Voxel's cubes.
 *
 * Two ways to make one. By hand: sixteen rows of letters, the top row first, and a legend that says what a letter is.
 * By `speckle` and its friends, where nature is irregular: noise that wraps around the tile, dealt into tones by exact
 * shares, so that a tile is as calm as its shares say and never by luck.
 */
import { rnd } from "../noise";

export const SIDE = 16;
const AREA = SIDE * SIDE;

/** Row 0 is the top row. All planes have one byte a texel, but for `rgb` with three. */
export interface Tile {
  /** sRGB. */
  rgb: Uint8Array;
  alpha: Uint8Array;
  /** Shines by itself, whatever the light around it is. */
  glow: Uint8Array;
  /** Living green: takes the slow drift of the land's own green (materials of the styles). */
  green: Uint8Array;
  /** How far the texel stands out, 0 to 255. Pixel ignores it, Voxel builds its cubes from it. */
  high: Uint8Array;
}
export const blank = (): Tile => ({ rgb: new Uint8Array(AREA * 3), alpha: new Uint8Array(AREA), glow: new Uint8Array(AREA), green: new Uint8Array(AREA), high: new Uint8Array(AREA) });
export const copy = (t: Tile): Tile => ({ rgb: t.rgb.slice(), alpha: t.alpha.slice(), glow: t.glow.slice(), green: t.green.slice(), high: t.high.slice() });

/** One ink of a legend. */
export interface Ink { r: number; g: number; b: number; a: number; glow: number; green: boolean; /** -1: worked out from its lightness. */ high: number }
/** "#rrggbb" or "#rrggbbaa", then in any order: `~` living green, `*` or `*7` shines (of 9), `^4` height (of 9). */
export function ink(text: string): Ink {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?((?:~|\*\d?|\^\d)*)$/i.exec(text);
  if (!m) throw new Error(`Not an ink: ${text}`);
  const n = parseInt(m[1], 16), glow = /\*(\d?)/.exec(m[3]), high = /\^(\d)/.exec(m[3]);
  return { r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: m[2] ? parseInt(m[2], 16) : 255, glow: glow ? Math.round((Number(glow[1] || 9) / 9) * 255) : 0, green: m[3].includes("~"), high: high ? Math.round((Number(high[1]) / 9) * 255) : -1 };
}
export type Legend = Readonly<Record<string, string>>;
export const light = (k: { r: number; g: number; b: number }): number => 0.3 * k.r + 0.59 * k.g + 0.11 * k.b;

export function put(t: Tile, i: number, k: Ink, high = 128): void {
  t.rgb[i * 3] = k.r; t.rgb[i * 3 + 1] = k.g; t.rgb[i * 3 + 2] = k.b;
  t.alpha[i] = k.a; t.glow[i] = k.glow; t.green[i] = k.green ? 255 : 0; t.high[i] = k.high >= 0 ? k.high : high;
}
/** Darker inks lie deeper: a seam is dark because it is a gap. Half of the range, so that a hand-set height can go beyond. */
function depths(inks: readonly Ink[]): number[] {
  const l = inks.map(light), lo = Math.min(...l), span = Math.max(1, Math.max(...l) - lo);
  return l.map((v) => Math.round(40 + ((v - lo) / span) * 160));
}

/** Rows of letters. A dot, or a letter that the legend does not know, leaves what lies underneath. */
export function draw(rows: string | readonly string[], legend: Legend, under: Tile = blank()): Tile {
  const list = typeof rows === "string" ? rows.trim().split(/\s+/) : rows, t = copy(under), keys = Object.keys(legend), inks = keys.map((k) => ink(legend[k])), deep = depths(inks);
  if (list.length > SIDE || list.some((r) => r.length !== SIDE)) throw new Error(`A picture needs rows of ${SIDE}, not ${list.map((r) => r.length).join()}`);
  list.forEach((row, y) => { for (let x = 0; x < SIDE; x++) { const k = keys.indexOf(row[x]); if (k >= 0) put(t, y * SIDE + x, inks[k], deep[k]); } });
  return t;
}
export const fill = (color: string): Tile => { const t = blank(), k = ink(color); for (let i = 0; i < AREA; i++) put(t, i, k); return t; };
export const wrapAt = (x: number, y: number): number => ((y + SIDE * 4) % SIDE) * SIDE + ((x + SIDE * 4) % SIDE);

/** Noise that meets itself at the edges. `wide` and `tall` smear it that many texels along each axis, `grain` keeps some of the raw chance. */
export function grain(seed: number, wide = 1, tall = 1, raw = 0.35): Float32Array {
  const out = new Float32Array(AREA), at = (x: number, y: number): number => rnd((x + SIDE * 4) % SIDE, (y + SIDE * 4) % SIDE, seed);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    let sum = 0, all = 0;
    for (let j = -tall; j <= tall; j++) for (let i = -wide; i <= wide; i++) { const k = (1 - Math.abs(i) / (wide + 1)) * (1 - Math.abs(j) / (tall + 1)); sum += at(x + i, y + j) * k; all += k; }
    out[y * SIDE + x] = (sum / all) * (1 - raw) + rnd(x, y, seed + 77) * raw;
  }
  return out;
}
/** For every texel its place in the order of a field, 0 to 1. Shares cut from it are exact. */
export function ranks(field: Float32Array): Float32Array {
  const order = Array.from(field.keys()).sort((a, b) => field[a] - field[b] || a - b), out = new Float32Array(field.length);
  order.forEach((i, k) => { out[i] = (k + 0.5) / field.length; });
  return out;
}
/** Deals tones over a field: `shares` in percent, darkest first, as many as there are tones. */
export function deal(field: Float32Array, tones: readonly string[], shares: readonly number[], under: Tile = blank()): Tile {
  const rank = ranks(field), t = copy(under), inks = tones.map(ink), deep = depths(inks), sum = shares.reduce((a, b) => a + b, 0);
  for (let i = 0; i < AREA; i++) {
    let k = 0, left = rank[i] * sum;
    while (k < tones.length - 1 && left >= shares[k]) left -= shares[k++];
    put(t, i, inks[k], deep[k]);
  }
  return t;
}
/** The plain case: tones in soft clumps of one to three texels. */
export const speckle = (seed: number, tones: readonly string[], shares: readonly number[], wide = 1, tall = 1, raw = 0.45): Tile => deal(grain(seed, wide, tall, raw), tones, shares);

/** Lays small stamps (crumbs, pebbles, flakes) on a tile at places dealt by chance, never two on top of each other. Stamps wrap around the edge. */
export function scatter(t: Tile, seed: number, count: number, stamps: readonly (readonly string[])[], legend: Legend, gap = 1): Tile {
  const out = copy(t), taken = new Uint8Array(AREA), keys = Object.keys(legend), inks = keys.map((k) => ink(legend[k])), deep = depths(inks);
  for (let n = 0, tries = 0; n < count && tries < 4000; tries++) {
    const x0 = Math.floor(rnd(tries, 1, seed) * SIDE), y0 = Math.floor(rnd(tries, 2, seed) * SIDE), stamp = stamps[Math.floor(rnd(tries, 3, seed) * stamps.length)];
    let free = true;
    for (let y = -gap; y < stamp.length + gap && free; y++) for (let x = -gap; x < stamp[0].length + gap; x++) if (taken[wrapAt(x0 + x, y0 + y)]) { free = false; break; }
    if (!free) continue;
    stamp.forEach((row, y) => { for (let x = 0; x < row.length; x++) { const k = keys.indexOf(row[x]); if (k >= 0) { const i = wrapAt(x0 + x, y0 + y); taken[i] = 1; put(out, i, inks[k], deep[k]); } } });
    n++;
  }
  return out;
}

/** What lies where between packed stones: `own` the stone, `gap` 1 in the joint, `lit` -1 on its shaded side to 1 on its lit side, `edge` texels to the next stone. */
export interface Packed { own: Uint8Array; gap: Uint8Array; lit: Float32Array; edge: Float32Array }
/**
 * Stones packed around the given middles, wrapping around the tile. `tall` below 1 flattens them; `joint` is how wide the gap is, 0 for none.
 * Middles come from a hand-set list or from `strewn`, which keeps them apart.
 */
export function packed(middles: readonly (readonly [number, number])[], joint: number, tall = 1): Packed {
  const own = new Uint8Array(AREA), gap = new Uint8Array(AREA), lit = new Float32Array(AREA), edge = new Float32Array(AREA);
  const span = (a: number, b: number): number => { const d = Math.abs(a - b) % SIDE; return Math.min(d, SIDE - d); };
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    let first = 99, second = 99, who = 0;
    middles.forEach(([mx, my], n) => { const dx = span(x + 0.5, mx), dy = span(y + 0.5, my) / tall, d = Math.sqrt(dx * dx + dy * dy); if (d < first) { second = first; first = d; who = n; } else if (d < second) second = d; });
    const i = y * SIDE + x; own[i] = who; edge[i] = second - first; gap[i] = second - first < joint ? 1 : 0;
  }
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const i = y * SIDE + x, out = (dx: number, dy: number): number => { const j = wrapAt(x + dx, y + dy); return gap[j] || own[j] !== own[i] ? 1 : 0; };
    lit[i] = gap[i] ? 0 : Math.max(-1, Math.min(1, out(0, -1) + out(-1, 0) * 0.6 - out(0, 1) - out(1, 0) * 0.6));
  }
  return { own, gap, lit, edge };
}
/** Points dealt by chance that keep `apart` texels from each other around the edge. */
export function strewn(seed: number, count: number, apart: number): [number, number][] {
  const list: [number, number][] = [];
  for (let n = 0; list.length < count && n < 6000; n++) {
    const x = rnd(n, 1, seed) * SIDE, y = rnd(n, 2, seed) * SIDE, near = apart * (1 - n / 9000);
    if (list.every(([a, b]) => { const dx = Math.min(Math.abs(a - x), SIDE - Math.abs(a - x)), dy = Math.min(Math.abs(b - y), SIDE - Math.abs(b - y)); return dx * dx + dy * dy >= near * near; })) list.push([x, y]);
  }
  return list;
}

/** A tile through a function of place: for edges, shading and mixing of two tiles. */
export function each(t: Tile, f: (x: number, y: number, i: number, out: Tile) => void): Tile {
  const out = copy(t);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) f(x, y, y * SIDE + x, out);
  return out;
}
export function take(out: Tile, i: number, from: Tile, j = i): void {
  for (let c = 0; c < 3; c++) out.rgb[i * 3 + c] = from.rgb[j * 3 + c];
  out.alpha[i] = from.alpha[j]; out.glow[i] = from.glow[j]; out.green[i] = from.green[j]; out.high[i] = from.high[j];
}
/** Brightens (above 1) or darkens a texel in place. */
export function shade(t: Tile, i: number, by: number): void { for (let c = 0; c < 3; c++) t.rgb[i * 3 + c] = Math.max(0, Math.min(255, Math.round(t.rgb[i * 3 + c] * by))); }
/** A quarter turn, for logs that lie down and boards seen from the end. */
export const quarter = (t: Tile): Tile => each(t, (x, y, i, out) => take(out, i, t, (SIDE - 1 - x) * SIDE + y));
export const mirrored = (t: Tile): Tile => each(t, (x, y, i, out) => take(out, i, t, y * SIDE + (SIDE - 1 - x)));
/** Moves a tile by whole texels, around the edge. */
export const shifted = (t: Tile, dx: number, dy: number): Tile => each(t, (x, y, i, out) => take(out, i, t, wrapAt(x - dx, y - dy)));
/** Lays the solid texels of one picture over another. */
export const over = (top: Tile, under: Tile): Tile => each(under, (_x, _y, i, out) => { if (top.alpha[i] > 127) take(out, i, top); });

/** Takes light and dark patches out of a drawing and leaves its grain: a patch would come back on every block of a field. */
export function evened(t: Tile, reach = 3): Tile {
  const l = Float32Array.from({ length: AREA }, (_, i) => light({ r: t.rgb[i * 3], g: t.rgb[i * 3 + 1], b: t.rgb[i * 3 + 2] })), whole = l.reduce((a, b) => a + b, 0) / AREA;
  return each(t, (x, y, i, out) => {
    let sum = 0, all = 0;
    for (let b = -reach * 2; b <= reach * 2; b++) for (let a = -reach * 2; a <= reach * 2; a++) { const w = Math.exp(-(a * a + b * b) / (reach * reach)); sum += l[wrapAt(x + a, y + b)] * w; all += w; }
    shade(out, i, whole / (sum / all));
  });
}

/**
 * Brings a drawing down to a few inks, as somebody who draws by hand would have it: shading by a formula leaves dozens
 * of tones that nobody can tell apart, and they turn clean squares into a smear. The two closest colours become one,
 * weighed by how often they are used, until few enough are left.
 */
export function settled(t: Tile, most: number): Tile {
  const names = new Int16Array(AREA).fill(-1), inks: { c: number[]; n: number }[] = [], known = new Map<number, number>();
  for (let i = 0; i < AREA; i++) {
    if (!t.alpha[i]) continue;
    const c = [t.rgb[i * 3], t.rgb[i * 3 + 1], t.rgb[i * 3 + 2]], key = (c[0] << 16) | (c[1] << 8) | c[2]; let k = known.get(key);
    if (k === undefined) { known.set(key, (k = inks.length)); inks.push({ c, n: 0 }); }
    names[i] = k; inks[k].n++;
  }
  const into = inks.map((_, k) => k), left = new Set(into);
  while (left.size > most) {
    let best = Infinity, a = 0, b = 0; const list = [...left];
    for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) {
      const p = inks[list[i]], q = inks[list[j]], d = (p.c[0] - q.c[0]) ** 2 * 0.9 + (p.c[1] - q.c[1]) ** 2 * 1.6 + (p.c[2] - q.c[2]) ** 2 * 0.6;
      // A common tone counts for more than a rare one, but a rare spark far from all others stays.
      const cost = d * ((p.n * q.n) / (p.n + q.n)) ** 0.5; if (cost < best) { best = cost; a = list[j]; b = list[i]; }
    }
    const p = inks[a], q = inks[b], n = p.n + q.n; p.c = p.c.map((v, k) => (v * p.n + q.c[k] * q.n) / n); p.n = n;
    left.delete(b); into.forEach((k, i) => { if (k === b) into[i] = a; });
  }
  const out = copy(t);
  for (let i = 0; i < AREA; i++) if (names[i] >= 0) inks[into[names[i]]].c.forEach((v, k) => { out.rgb[i * 3 + k] = Math.round(v); });
  return out;
}
