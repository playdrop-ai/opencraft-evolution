import { describe, expect, it } from "vitest";
import { largeMaps, profileFor } from "../../src/render/core/quality";
import { texturePlan } from "../../src/render/styles/real/stuff";
import { compress, sizeOf, type Blocks } from "../../src/render/styles/real/stuff-blocks";
import { CARD_CUT, RIM, shrinkAll, trim, unpack } from "../../src/render/styles/real/stuff-work";
import { CARDS, TILES, type CardFacts, type TileFacts } from "../../src/render/styles/real/stuff-table";

it("budgets large maps by screen size and tier and bounds uncompressed GPU memory", () => {
  const hd = { width: 1920, height: 1080 };
  expect(largeMaps(profileFor("high", false), hd)).toBe(true);
  expect(largeMaps(profileFor("high", false), { width: 1280, height: 720 })).toBe(false);
  expect(largeMaps(profileFor("medium", false), hd)).toBe(false);
  expect(largeMaps(profileFor("high", true), hd)).toBe(false);
  for (const request of [512, 1024] as const) {
    expect(texturePlan(request, "none")).toEqual({ file: 512, size: 256 });
    for (const blocks of ["bc7", "astc"] as const) {
      expect(texturePlan(request, blocks)).toEqual({ file: request, size: request });
    }
  }
});

const bitsOf = (b: Uint8Array) => { let at = 0; return (n: number) => { let v = 0; for (let i = 0; i < n; i++, at++) v |= ((b[at >> 3] >> (at & 7)) & 1) << i; return v; }; };

/** BC7, only the two kinds of block that are written. */
function bc7(b: Uint8Array): number[][] {
  const get = bitsOf(b);
  let mode = 0; while (!get(1)) mode++;
  const pair = (n: number) => [get(n), get(n)];
  if (mode === 6) {
    const e = [0, 1, 2, 3].map(() => pair(7)), p = [get(1), get(1)], w = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];
    return Array.from({ length: 16 }, (_, i) => { const t = w[get(i ? 4 : 3)]; return e.map(([x, y]) => ((x * 2 + p[0]) * (64 - t) + (y * 2 + p[1]) * t + 32) >> 6); });
  }
  expect(mode).toBe(5);
  const turn = get(2), wide = (v: number) => (v << 1) | (v >> 6), e = [0, 1, 2].map(() => pair(7).map(wide)), a = pair(8), w = [0, 21, 43, 64];
  const mix = ([x, y]: number[], t: number) => (x * (64 - t) + y * t + 32) >> 6, c = Array.from({ length: 16 }, (_, i) => w[get(i ? 2 : 1)]), d = Array.from({ length: 16 }, (_, i) => w[get(i ? 2 : 1)]);
  return c.map((t, i) => { const v = [...e.map((q) => mix(q, t)), mix(a, d[i])]; if (turn) [v[turn - 1], v[3]] = [v[3], v[turn - 1]]; return v; });
}

/** ASTC 4 x 4, the two kinds that are written, read by the book. */
function astc(b: Uint8Array): number[][] {
  const get = bitsOf(b), mode = get(11);
  expect(get(2)).toBe(0); expect(get(4)).toBe(12);
  const split = mode === 0x442, bits = split ? 4 : 6;
  if (!split) expect(mode).toBe(0x53);
  const threes = (v: number): number[] => {
    const at = (i: number) => (v >> i) & 1;
    let c: number, t: number[] = [];
    if (((v >> 2) & 7) === 7) { c = ((v >> 5) << 2) | (v & 3); t = [0, 0, 0, 2, 2]; } else { c = v & 31; t = ((v >> 5) & 3) === 3 ? [0, 0, 0, at(7), 2] : [0, 0, 0, (v >> 5) & 3, at(7)]; }
    const q = (i: number) => (c >> i) & 1;
    if ((c & 3) === 3) { t[2] = 2; t[1] = q(4); t[0] = (q(3) << 1) | (q(2) & (1 - q(3))); } else if (((c >> 2) & 3) === 3) { t[2] = t[1] = 2; t[0] = c & 3; } else { t[2] = q(4); t[1] = (c >> 2) & 3; t[0] = (q(1) << 1) | (q(0) & (1 - q(1))); }
    return t;
  };
  const low: number[] = [], three: number[] = [];
  for (const many of [5, 3]) { let v = 0, to = 0; for (let i = 0; i < many; i++) { low.push(get(bits)); const n = [2, 2, 1, 2, 1][i]; v |= get(n) << to; to += n; } three.push(...threes(v).slice(0, many)); }
  const stands = low.map((m, i) => {
    const a = m & 1 ? 511 : 0, h = m >> 1, t = (three[i] * (split ? 22 : 5) + (split ? (h << 6) | h : (h << 4) | (h >> 4))) ^ a;
    return (a & 128) | (t >> 2);
  });
  const lone = split ? get(2) : 4, e = [0, 1, 2, 3].map((c) => [stands[c * 2], stands[c * 2 + 1]]);
  expect(e[0][1] + e[1][1] + e[2][1]).toBeGreaterThanOrEqual(e[0][0] + e[1][0] + e[2][0]);
  let far = 127; const back = (n: number) => { let v = 0; for (let i = 0; i < n; i++, far--) v |= ((b[far >> 3] >> (far & 7)) & 1) << i; return v; };
  const w2 = [0, 21, 43, 64], w3 = [0, 9, 18, 27, 37, 46, 55, 64];
  return Array.from({ length: 16 }, () => { const t = split ? w2[back(2)] : w3[back(3)], u = split ? w2[back(2)] : t; return e.map(([x, y], c) => { const k = c === lone ? u : t; return Math.round((x * (64 - k) + y * k) / 64); }); });
}

function picture(n: number, kind: "smooth" | "rough" | "flat"): Uint8Array<ArrayBuffer> {
  const p = new Uint8Array(n * n * 4); let s = 9;
  const r = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296;
  for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i += 4) {
    const g = kind === "flat" ? 0 : kind === "smooth" ? 0 : r() - 0.5;
    p[i] = 90 + 50 * Math.sin(x / 9) + g * 60; p[i + 1] = 100 + 50 * Math.sin(x / 9 + 0.3) + g * 66; p[i + 2] = 60 + 30 * Math.sin(x / 9) + g * 40; p[i + 3] = kind === "flat" ? 200 : 128 + 90 * Math.sin(y / 11) + (kind === "rough" ? (r() - 0.5) * 30 : 0);
  }
  return p;
}
/** How far the picture that is read back is from the first one, root mean square, in steps of 255. */
function off(p: Uint8Array<ArrayBuffer>, n: number, blocks: Exclude<Blocks, "none">, use: "colour" | "surface"): number {
  const packed = compress(p, n, blocks, use), many = Math.ceil(n / 4);
  expect(packed.length).toBe(sizeOf(n, blocks));
  let sum = 0;
  for (let b = 0; b < many * many; b++) {
    const t = (blocks === "bc7" ? bc7 : astc)(packed.subarray(b * 16, b * 16 + 16));
    for (let i = 0; i < 16; i++) { const x = (b % many) * 4 + (i & 3), y = Math.floor(b / many) * 4 + (i >> 2); if (x < n && y < n) for (let c = 0; c < 4; c++) sum += (t[i][c] - p[(y * n + x) * 4 + c]) ** 2; }
  }
  return Math.sqrt(sum / (n * n * 4));
}

describe("photo layers of Real", () => {
  it.each(["bc7", "astc"] as const)("packs blocks of %s that read back as the picture", (blocks) => {
    for (const use of ["colour", "surface"] as const) {
      expect(off(picture(64, "flat"), 64, blocks, use)).toBeLessThan(2);
      expect(off(picture(64, "smooth"), 64, blocks, use)).toBeLessThan(3);
      expect(off(picture(64, "rough"), 64, blocks, use)).toBeLessThan(blocks === "bc7" ? 8 : 9);
    }
    for (const n of [2, 1]) expect(off(picture(n, "smooth"), n, blocks, "colour")).toBeLessThan(3);
  });

  it("finds the four fields of the grey picture", () => {
    const n = 8, g = new Uint8ClampedArray(16 * 16 * 4);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) g[(y * 16 + x) * 4] = y < 8 ? (x < 8 ? 10 : 20) : x < 8 ? 30 : y < 12 ? (x < 12 ? 40 : 50) : 0;
    const f = unpack(g, n);
    for (const [field, v] of [[f.x, 10], [f.y, 20], [f.h, 30], [f.r, 40], [f.o, 50]] as const) expect(new Set(field)).toEqual(new Set([v]));
  });

  it("cuts the rims off the packed pictures", () => {
    const n = 8, w = n + 2 * RIM, k = n / 2, g = new Uint8ClampedArray(4 * w * w * 4).fill(255), c = new Uint8ClampedArray(w * w * 4).fill(255);
    const lay = (p: Uint8ClampedArray, wide: number, x: number, y: number, size: number, v: number) => { for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) p.fill(v, ((y + j) * wide + x + i) * 4, ((y + j) * wide + x + i) * 4 + 4); };
    lay(c, w, RIM, RIM, n, 7);
    lay(g, 2 * w, RIM, RIM, n, 10); lay(g, 2 * w, w + RIM, RIM, n, 20); lay(g, 2 * w, RIM, w + RIM, n, 30);
    lay(g, 2 * w, w + RIM / 2, w + RIM / 2, k, 40); lay(g, 2 * w, w + k + RIM * 1.5, w + RIM / 2, k, 50);
    expect(new Set(trim(c, n, true))).toEqual(new Set([7]));
    const f = unpack(trim(g, n, false), n);
    for (const [field, v] of [[f.x, 10], [f.y, 20], [f.h, 30], [f.r, 40], [f.o, 50]] as const) expect(new Set(field)).toEqual(new Set([v]));
  });

  it("keeps as much covered in small sizes as in the largest", () => {
    const n = 64, rgba = new Uint8ClampedArray(n * n * 4).fill(120), g = new Uint8ClampedArray(n * 2 * n * 2 * 4).fill(128);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) g[((y + n) * n * 2 + x) * 4] = x % 8 < 2 ? 255 : 0;
    const { colour } = shrinkAll(rgba, g, n, true), share = (p: Uint8Array) => { let c = 0; for (let i = 3; i < p.length; i += 4) if (p[i] >= CARD_CUT * 255 - 1) c++; return c / (p.length / 4); };
    for (const p of colour.slice(0, 5)) expect(share(p)).toBeGreaterThanOrEqual(share(colour[0]) * 0.95);
    expect(colour).toHaveLength(7);
  });

  it("has sound numbers for every layer", () => {
    Object.values(TILES as Record<string, TileFacts>).forEach((f, i) => {
      expect(f.layer).toBe(i); expect(f.metres).toBeGreaterThan(0.3); expect(f.depth).toBeLessThan(0.13); expect(f.zero).toBeGreaterThanOrEqual(0); expect(f.zero).toBeLessThanOrEqual(1);
      for (const c of f.mean) { expect(c).toBeGreaterThan(0.005); expect(c).toBeLessThan(0.9); }
      if (f.rows) expect((f.metres * f.rows) % 1).toBeCloseTo(0, 5);
    });
    Object.values(CARDS as Record<string, CardFacts>).forEach((f, i) => { expect(f.layer).toBe(i); expect(f.cells.length).toBeGreaterThan(0); });
  });
});
