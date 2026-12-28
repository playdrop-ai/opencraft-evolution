/** What the pages draw and measure without a browser: the letters of the Pixel look, the signs over the bar, the size of a square. */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ITEM } from "../src/content/items";
import { ICON_NAMES } from "../src/ui/icons";
import { SIGNS, bubbles, fills, signVars } from "../src/ui/hud/signs";
import { fontFile } from "../src/ui/letters/font";
import { GLYPHS, dotsOf, drawn } from "../src/ui/letters/glyphs";
import { BAR_UNITS, barUnit, countDot, layoutOf, letterSizes, packSizes, type View } from "../src/ui/sizes";
import * as story from "../src/content/story";
import { en } from "../src/ui/text/en";
import * as french from "../src/ui/text/fr";

/** Every word below a value, however deep it lies. */
const words = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(words) : []);

describe("the letters of the Pixel look", () => {
  it("know every sign that the game says, in both languages", () => {
    const need = new Set([en, french, ITEM, story].flatMap(words).join("").replace(/\{\w+\}|[\n\t|]/g, "")), missing = [...need].filter((c) => !dotsOf(c));
    expect(need.size).toBeGreaterThan(90); expect(missing).toEqual([]);
    // What people type: names with the marks of our neighbours too.
    for (const c of "ÀÂÇÉÈÊËÎÏÔÙÛÜŸŒÆàâçéèêëîïôùûüÿœæñÑäöÄÖåÅ×’«»…–—↑↓←→") expect(dotsOf(c), c).not.toBeNull();
    expect(dotsOf("漢")).toBeNull();
  });
  it("are rows of equal length, stand on the line and look different from each other", () => {
    const seen = new Map<string, string>();
    for (const [c, rows] of Object.entries(GLYPHS)) {
      const lines = rows.replace(/^\d:/, "").split("|"); expect(new Set(lines.map((l) => l.length)).size, c).toBe(1); expect(/^[.#]+$/.test(lines.join("")), c).toBe(true);
      const { runs } = dotsOf(c)!; expect(runs.length, c).toBeGreaterThan(0); expect(Math.min(...runs.map((r) => r[1])), c).toBeGreaterThanOrEqual(-2); expect(Math.max(...runs.map((r) => r[1])), c).toBeLessThanOrEqual(6);
      const key = JSON.stringify(runs); expect(seen.get(key), `${c} looks like ${seen.get(key)}`).toBeUndefined(); seen.set(key, c);
    }
  });
  it("make a font file that a browser can read: tables in order, each inside the file, with right sums", () => {
    const file = new DataView(fontFile()), n = file.getUint16(4), tags: string[] = [];
    expect(file.getUint32(0)).toBe(0x00010000);
    for (let i = 0; i < n; i++) {
      const at = 12 + i * 16, tag = String.fromCharCode(...[0, 1, 2, 3].map((k) => file.getUint8(at + k))), start = file.getUint32(at + 8), length = file.getUint32(at + 12); tags.push(tag);
      expect(start % 4, tag).toBe(0); expect(start + length, tag).toBeLessThanOrEqual(file.byteLength);
      if (tag === "head") continue; // it holds the sum of the whole file and is counted without it
      let sum = 0; for (let k = 0; k < length; k += 4) { let word = 0; for (let b = 0; b < 4; b++) word = word * 256 + (k + b < length ? file.getUint8(start + k + b) : 0); sum = (sum + word) >>> 0; }
      expect(sum, tag).toBe(file.getUint32(at + 4));
    }
    expect(tags).toEqual([...tags].sort()); for (const t of ["cmap", "glyf", "head", "hhea", "hmtx", "loca", "maxp", "name"]) expect(tags).toContain(t);
    expect(new Set(drawn()).size).toBeGreaterThan(150);
  });
});

describe("the signs over the bar", () => {
  it("show two points each, and never an empty row while something is left", () => {
    expect(fills(20)).toEqual(Array(10).fill(2)); expect(fills(0)).toEqual(Array(10).fill(0));
    expect(fills(13)).toEqual([2, 2, 2, 2, 2, 2, 1, 0, 0, 0]); expect(fills(0.2)).toEqual([1, ...Array(9).fill(0)]); expect(fills(12.4)).toEqual(fills(13)); expect(fills(99)).toEqual(Array(10).fill(2));
    expect([1, 0.95, 0.5, 0.01, 0, -1].map(bubbles)).toEqual([10, 10, 5, 1, 0, 0]);
  });
  it("are drawn whole, half and empty in both ways, and no two are the same", () => {
    for (const inPixels of [true, false]) {
      const vars = signVars(inPixels); expect(Object.keys(vars)).toHaveLength(SIGNS.length * 3); expect(new Set(Object.values(vars)).size).toBe(SIGNS.length * 3);
      for (const [k, v] of Object.entries(vars)) { const picture = decodeURIComponent(v); expect(picture, k).toMatch(/^url\("data:image\/svg\+xml,<svg [\s\S]*<\/svg>"\)$/); expect(picture, k).not.toMatch(/undefined|NaN/); }
    }
  });
});

describe("the size of things", () => {
  const view = (w: number, h: number, more: Partial<View> = {}): View => ({ w, h, dpr: 1, scale: 1, pixel: false, touch: false, ...more });
  const phones = [[320, 568], [360, 640], [390, 844], [430, 932], [568, 320], [667, 375], [844, 390], [932, 430]], screens = [[1024, 768], [1280, 720], [1920, 1080], [2560, 1440], [3840, 2160]];
  it("is laid out by the shape of the glass", () => { expect([layoutOf(390, 844), layoutOf(844, 390), layoutOf(1024, 768), layoutOf(768, 1024), layoutOf(1280, 720)]).toEqual(["tall", "short", "wide", "tall", "wide"]); });
  it("keeps the bar on the glass, clear of both thumbs", () => {
    for (const [w, h] of phones) for (const dpr of [2, 3]) for (const pixel of [true, false]) { const long = barUnit(view(w, h, { dpr, pixel, touch: true })) * BAR_UNITS; expect(long, `${w}x${h}`).toBeLessThanOrEqual(w); if (w >= 640) expect((w - long) / 2, `${w}x${h}`).toBeGreaterThan(110); }
    expect(barUnit(view(1920, 1080))).toBe(3); expect(barUnit(view(1920, 1080, { scale: 1.25 }))).toBeGreaterThan(3); expect(barUnit(view(2560, 1440))).toBe(4);
  });
  it("draws the Pixel look in whole dots of the screen, so that nothing is smeared", () => {
    for (const [w, h] of [...phones, ...screens]) for (const dpr of [1, 1.25, 1.5, 2, 3]) {
      const v = view(w, h, { dpr, pixel: true, touch: w < 1000 }), whole = (n: number) => Math.abs(n * dpr - Math.round(n * dpr)) < 1e-6, p = packSizes(v);
      expect(whole(barUnit(v)), `bar ${w}x${h}@${dpr}`).toBe(true); expect(whole(p.dot), `pack ${w}x${h}@${dpr}`).toBe(true); expect(p.icon / p.dot).toBeCloseTo(16); expect(p.icon).toBeLessThan(p.slot);
      for (const s of letterSizes(v)) expect(whole(s / 9), `letters ${w}x${h}@${dpr}`).toBe(true);
    }
  });
  it("writes numbers in whole dots too, never larger than those of the picture", () => {
    for (const dpr of [1, 1.5, 2, 3]) for (const n of [1, 2, 3, 5, 9]) { const dot = n / dpr, own = countDot(dot, dpr); expect(Math.abs(own * dpr - Math.round(own * dpr))).toBeLessThan(1e-6); expect(own).toBeLessThanOrEqual(dot); expect(own).toBeGreaterThanOrEqual(dot * 0.6); }
  });
  it("gives nine squares room beside each other, and a finger enough to hit", () => {
    for (const [w, h] of [...phones, ...screens]) for (const pixel of [true, false]) {
      const touch = w < 1100, { slot } = packSizes(view(w, h, { dpr: 2, pixel, touch })); expect(slot * 9, `${w}x${h}`).toBeLessThanOrEqual(w - 8); expect(slot, `${w}x${h}`).toBeGreaterThanOrEqual(30); if (touch && layoutOf(w, h) === "wide") expect(slot).toBeGreaterThanOrEqual(40);
    }
    // A phone on its side: the grid stands over the pack with room between them, the player or the book beside it, and all of it on the glass.
    for (const [w, h] of [[568, 320], [667, 375], [740, 360], [844, 390], [932, 430]]) for (const pixel of [true, false]) for (const [place, rows, beside] of [["hands", 2, 4.1], ["crafting_table", 3, 0], ["furnace", 3, 0], ["goods", 1, 0]] as const) for (const book of [true, false]) {
      const free = h - 24, inner = w - 24, { slot } = packSizes(view(inner, h, { free, dpr: 2, pixel, touch: true }), place, book), what = `${place} ${w}x${h} book ${book}`;
      expect((4 + (book || place === "hands" ? rows : 0)) * slot, what).toBeLessThanOrEqual(free - 34 + (slot === 30 ? 40 : 0)); expect(slot * (9 + (book ? 0 : beside)), what).toBeLessThanOrEqual(inner - 34 + (slot === 30 ? 40 : 0));
      if (w >= 844) expect(slot, what).toBeGreaterThanOrEqual(43);
    }
    // Two fields of nine beside each other, on a phone on its side.
    for (const [w, h] of [[667, 375], [844, 390], [932, 430]]) expect(packSizes(view(w, h, { dpr: 3, touch: true }), "chest").slot * 18).toBeLessThanOrEqual(w);
  });
});

describe("the small drawings on the buttons", () => {
  it("exist for every name that the pages and the app ask for: a name nobody drew would show a question mark", () => {
    const files = [...readdirSync("src/ui", { recursive: true, encoding: "utf8" }).map((f) => join("src/ui", f)), ...readdirSync("src/app").map((f) => join("src/app", f))].filter((f) => f.endsWith(".ts"));
    const missing: string[] = [];
    for (const f of files) for (const [, name] of readFileSync(f, "utf8").matchAll(/(?:\bicon\(|\bicon: |\b(?:quiet|btn|tool|way|button)\()"([a-zA-Z]+)"/g)) if (!ICON_NAMES.includes(name)) missing.push(`${f}: ${name}`);
    expect(files.length).toBeGreaterThan(40); expect(missing).toEqual([]);
  });
});
