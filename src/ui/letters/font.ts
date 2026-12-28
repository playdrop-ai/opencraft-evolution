/**
 * Makes a real font of the drawn letters while the page starts, so that every word in the Pixel look is ordinary text: it wraps,
 * can be read aloud and costs no download. The file format is TrueType with the fewest tables a browser accepts.
 */
import { dotsOf, drawn } from "./glyphs";

export const PIXEL_FONT = "OpenCraft Pixel";
/** A dot of the drawing in units of the font, and how many dots an em has: at 18 px one dot is two pixels. */
const DOT = 100, EM = 9;
const UP = 9 * DOT, DOWN = 2 * DOT;

class Bytes {
  readonly out: number[] = [];
  u8(...v: number[]): this { for (const x of v) this.out.push(x & 255); return this; }
  u16(...v: number[]): this { for (const x of v) this.out.push((x >> 8) & 255, x & 255); return this; }
  u32(...v: number[]): this { for (const x of v) this.out.push((x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255); return this; }
  text(s: string): this { return this.u8(...[...s].map((c) => c.charCodeAt(0))); }
  even(): this { while (this.out.length % 4) this.out.push(0); return this; }
}
interface Glyph { code: number; advance: number; left: number; data: number[]; points: number; contours: number }

/** One rectangle for each run of dots. */
function outline(ch: string): Omit<Glyph, "code"> {
  const { width, runs } = dotsOf(ch)!, b = new Bytes(), advance = (width + 1) * DOT;
  if (!runs.length) return { advance, left: 0, data: [], points: 0, contours: 0 };
  const xs = runs.flatMap(([x, , n]) => [x, x + n]), ys = runs.flatMap(([, y]) => [y, y + 1]);
  b.u16(runs.length, Math.min(...xs) * DOT, Math.min(...ys) * DOT, Math.max(...xs) * DOT, Math.max(...ys) * DOT);
  runs.forEach((_, i) => b.u16(i * 4 + 3));
  b.u16(0);
  const corners = runs.flatMap(([x, y, n]) => [[x, y], [x, y + 1], [x + n, y + 1], [x + n, y]]);
  corners.forEach(() => b.u8(1));
  for (const axis of [0, 1]) { let last = 0; for (const c of corners) { b.u16(c[axis] * DOT - last); last = c[axis] * DOT; } }
  return { advance, left: Math.min(...xs) * DOT, data: b.even().out, points: corners.length, contours: runs.length };
}

/** Each letter is a stretch of its own in the table: a few bytes more, and nothing to get wrong. */
function charMap(glyphs: Glyph[]): number[] {
  const b = new Bytes(), codes = glyphs.map((g) => g.code), n = codes.length + 1, log = Math.floor(Math.log2(n)), range = 2 * 2 ** log;
  b.u16(0, 1, 3, 1).u32(12).u16(4, 16 + n * 8, 0, n * 2, range, log, n * 2 - range);
  b.u16(...codes, 0xffff, 0, ...codes, 0xffff, ...codes.map((c, i) => i + 1 - c), 1, ...codes.map(() => 0), 0);
  return b.out;
}
function names(): number[] {
  const list: [number, string][] = [[1, PIXEL_FONT], [2, "Regular"], [3, PIXEL_FONT], [4, PIXEL_FONT], [5, "Version 1.0"], [6, "OpenCraftPixel"]], b = new Bytes(), text = new Bytes();
  b.u16(0, list.length, 6 + list.length * 12);
  for (const [id, s] of list) { b.u16(3, 1, 0x409, id, s.length * 2, text.out.length); text.u16(...[...s].map((c) => c.charCodeAt(0))); }
  return [...b.out, ...text.out];
}
const sum = (d: number[]): number => { let s = 0; for (let i = 0; i < d.length; i += 4) s = (s + (((d[i] << 24) | ((d[i + 1] ?? 0) << 16) | ((d[i + 2] ?? 0) << 8) | (d[i + 3] ?? 0)) >>> 0)) >>> 0; return s; };

export function fontFile(): ArrayBuffer {
  const glyphs: Glyph[] = drawn().map((ch) => ({ code: ch.charCodeAt(0), ...outline(ch) }));
  // The first one stands for every letter that is missing. It is empty: the browser takes those from the next font.
  const all: Omit<Glyph, "code">[] = [{ advance: 4 * DOT, left: 0, data: [], points: 0, contours: 0 }, ...glyphs], n = all.length;
  const loca = new Bytes(), glyf: number[] = [];
  for (const g of all) { loca.u32(glyf.length); glyf.push(...g.data); }
  loca.u32(glyf.length);
  const most = (of: (g: Omit<Glyph, "code">) => number) => Math.max(...all.map(of)), widest = most((g) => g.advance), codes = glyphs.map((g) => g.code);
  const tables: Record<string, number[]> = {
    "OS/2": new Bytes().u16(4, 500, 400, 5, 0, 600, 600, 0, 100, 600, 600, 0, 400, DOT, 3 * DOT, 0).u8(...new Array(10).fill(0)).u32(1, 0, 0, 0).text("OCFT").u16(0x40, codes[0], codes[codes.length - 1], UP, -DOWN, 0, UP, DOWN).u32(1, 0).u16(5 * DOT, 7 * DOT, 0, 32, 1).out,
    cmap: charMap(glyphs), glyf,
    head: new Bytes().u16(1, 0, 1, 0).u32(0, 0x5f0f3cf5).u16(3, EM * DOT).u32(0, 0, 0, 0).u16(0, -DOWN, widest, 11 * DOT, 0, 8, 2, 1, 0).out,
    hhea: new Bytes().u16(1, 0, UP, -DOWN, 0, widest, 0, 0, widest, 1, 0, 0, 0, 0, 0, 0, 0, n).out,
    hmtx: new Bytes().u16(...all.flatMap((g) => [g.advance, g.left])).out,
    loca: loca.out,
    maxp: new Bytes().u16(1, 0, n, most((g) => g.points), most((g) => g.contours), 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0).out,
    name: names(),
    post: new Bytes().u16(3, 0, 0, 0, -DOT, DOT).u32(0, 0, 0, 0, 0).out,
  };
  const tags = Object.keys(tables).sort((a, b) => (a < b ? -1 : 1)), log = Math.floor(Math.log2(tags.length)), range = 16 * 2 ** log;
  const dir = new Bytes(), body: number[] = [], start = 12 + tags.length * 16;
  dir.u32(0x00010000).u16(tags.length, range, log, tags.length * 16 - range);
  for (const tag of tags) { const d = tables[tag]; dir.text(tag).u32(sum(d), start + body.length, d.length); body.push(...d); while (body.length % 4) body.push(0); }
  const file = [...dir.out, ...body], at = start + tags.slice(0, tags.indexOf("head")).reduce((s, t) => s + Math.ceil(tables[t].length / 4) * 4, 0) + 8;
  const whole = (0xb1b0afba - sum(file)) >>> 0;
  new Bytes().u32(whole).out.forEach((v, i) => { file[at + i] = v; });
  return new Uint8Array(file).buffer;
}

let made: Promise<boolean> | null = null;
/** Hands the letters to the page, once. Where that is not possible the look keeps its second font. */
export function lettersOfOurOwn(): Promise<boolean> {
  return (made ??= typeof FontFace === "undefined" || typeof document === "undefined" || !document.fonts?.add ? Promise.resolve(false) : new FontFace(PIXEL_FONT, fontFile()).load().then((f) => { document.fonts.add(f); return true; }, () => false));
}
