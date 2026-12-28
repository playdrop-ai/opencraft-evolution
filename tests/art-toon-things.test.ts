/** What one carries in Toon: painted by its own hand, one line around it, and one source for the icon, the hand and the ground. */
import { describe, expect, it } from "vitest";
import { itemModel } from "../src/actors/items";
import { STRING_AT } from "../src/actors/items/tools";
import { area, fill, outlines, type P2 } from "../src/actors/mesh/painted";
import { buildLook } from "../src/actors/mesh/build";
import { sculptOf } from "../src/actors/mesh/make";
import { ICON_KEYS } from "../src/art/icons";
import { formOf, nameOfThing } from "../src/art/icons/forms";
import { pourSkin } from "../src/art/icons/pour";
import { quietPicture } from "../src/art/icons/quiet";
import { shownOn } from "../src/art/shown";
import { DRAWINGS, tileOf } from "../src/art/tiles";
import { itemTile } from "../src/art/tiles/items";
import { OWN_NAMES, paintedByToon } from "../src/art/styles/toon-own";
import { paintThing, pictureOfThing, THING_NAMES, thingOf } from "../src/art/styles/toon-things";
import { BLOCK, BLOCKS } from "../src/content/blocks";
import { placedBlock } from "../src/content/items";

const blockOf = (key: string) => (itemTile(key) ? null : BLOCKS[placedBlock(key) || BLOCK[key] || 0]);
const boxed = (key: string): boolean => { const b = blockOf(key); return !!b?.id && "boxes" in formOf(b) && !thingOf(nameOfThing(key, b)); };
const whole = (name: string) => thingOf(name)!.filter((p) => p.bone !== 2);

describe("Toon's own things", () => {
  it("are painted for everything that is not a block, so that no enlarged drawing is left in the bar, the hand or on the ground", () => {
    for (const key of ICON_KEYS) {
      const b = blockOf(key); if (boxed(key)) continue;
      const name = nameOfThing(key, b); expect(thingOf(name), key).not.toBeNull();
      expect(itemModel(key).sculpt.icon?.painted?.name, `${key}: in the hand`).toBe(name);
    }
  });
  it("show on a block the enamel of the land, one of its pictures, or a quiet colour, and never squares", () => {
    for (const key of ICON_KEYS.filter(boxed)) {
      const b = blockOf(key)!, form = formOf(b); if (!("boxes" in form)) continue;
      for (const box of form.boxes) for (let face = 0; face < 6; face++) {
        const { tile } = shownOn(b, box.variant, face);
        expect(!!pourSkin(tile, face === 2) || quietPicture(tile, 16) !== null || OWN_NAMES.includes(tile), `${key}: ${tile}`).toBe(true);
      }
    }
  });
  it("keep the outline of the drawing the other looks use, within about a texel", () => {
    // Drawn stouter than there, because a line around so thin a thing would leave nothing of it; the knuckles of the bone are rounder.
    const loose: Record<string, number> = { lantern: 0.7, torch: 0.85, bone: 0.8 };
    for (const name of THING_NAMES) {
      const t = itemTile(name) ?? (name in DRAWINGS ? tileOf(name) : null); if (!t) continue;
      const parts = whole(name), there = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < 16 && y < 16 && t.alpha[y * 16 + x] > 127, deep = (x: number, y: number): number => Math.max(...parts.map((p) => p.shape.deep(x + 0.5, y + 0.5)));
      let drawn = 0, met = 0, painted = 0, kept = 0;
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        if (there(x, y)) { drawn++; if (deep(x, y) > -1.2) met++; }
        if (deep(x, y) > -0.46) { painted++; if ([-1, 0, 1].some((j) => [-1, 0, 1].some((i) => there(x + i, y + j)))) kept++; }
      }
      const least = loose[name] ?? 0.9; expect(met / drawn, `${name}: nothing of the drawing is missing`).toBeGreaterThan(least); expect(kept / painted, `${name}: nothing stands out of it`).toBeGreaterThan(least);
    }
  });
  it("have one dark line all the way around", () => {
    const size = 96;
    for (const name of THING_NAMES) {
      const p = pictureOfThing(name, size)!, alpha = (x: number, y: number): number => (x < 0 || y < 0 || x >= size || y >= size ? 0 : p[(y * size + x) * 4 + 3]);
      let rim = 0, dark = 0;
      for (let y = 1; y < size - 1; y++) for (let x = 1; x < size - 1; x++) {
        if (alpha(x, y) < 250 || Math.min(alpha(x - 1, y), alpha(x + 1, y), alpha(x, y - 1), alpha(x, y + 1)) >= 250) continue;
        const i = (y * size + x) * 4; rim++; if (p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11 < 75) dark++;
      }
      expect(rim, name).toBeGreaterThan(20); expect(dark / rim, name).toBeGreaterThan(0.95);
    }
  });
  it("are the same each time, and glow only where something burns or shines", () => {
    for (const name of ["torch", "apple", "iron_pickaxe"]) expect(Buffer.compare(paintThing(name, 48)!, paintThing(name, 48)!), name).toBe(0);
    const glow = (key: string): number => { const { paint } = buildLook(sculptOf(`item:${key}`), "toon", 1).solid; let g = 0; for (let i = 3; i < paint.length; i += 4) g = Math.max(g, paint[i]); return g; };
    for (const key of ["torch", "lantern", "lava_bucket"]) expect(glow(key), key).toBeGreaterThan(100);
    for (const key of ["apple", "iron_pickaxe", "bread", "bucket"]) expect(glow(key), key).toBe(0);
  });
  it("are cut out whole: a face covers its outline, holes and all, at every distance", () => {
    for (const name of THING_NAMES) for (const [step, loose] of [[0.25, 0.03], [0.4, 0.08], [0.62, 0.17]]) for (const [i, p] of whole(name).entries()) {
      const rings = outlines(p.shape, step, loose), size = rings.reduce((n, r) => n + area(r), 0), filled = fill(rings).reduce((n, t) => n + Math.abs(area(t as P2[])), 0);
      if (Math.abs(size) > 0.2) expect(Math.abs(filled - Math.abs(size)) / Math.abs(size), `${name} ${i} at ${step}`).toBeLessThan(0.02);
    }
  });
  it("are lumps without a hole: from the front one sees the thing everywhere inside its outline, never the line behind it", () => {
    const lumps = THING_NAMES.filter((name) => thingOf(name)!.some((p) => p.round)); expect(lumps.length).toBeGreaterThan(10);
    const inks = [43, 31, 36];
    for (const name of lumps) for (const detail of [0, 1, 2] as const) {
      const { sculpt } = itemModel(name), { painted } = sculpt.icon!, d = buildLook(sculpt, "toon", detail).solid, lump = thingOf(name)!.findIndex((p) => p.round), over = thingOf(name)!.slice(lump + 1);
      const faces: { p: number[][]; ink: boolean }[] = [];
      for (let i = 0; i < d.index.length; i += 3) {
        const ids = [d.index[i], d.index[i + 1], d.index[i + 2]], p = ids.map((k) => [d.position[k * 3] / painted!.texel + painted!.at[0], 16 - d.position[k * 3 + 1] / painted!.texel - painted!.at[1], d.position[k * 3 + 2]]);
        // Rows run down, so what looks to the front runs the other way around here.
        if ((p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]) < -1e-7) faces.push({ p, ink: inks.every((c, k) => Math.abs(d.paint[ids[0] * 4 + k] - c) < 3) });
      }
      let seen = 0, bad = 0; const shape = thingOf(name)![lump].shape, [x0, y0, x1, y1] = shape.box;
      for (let y = y0 + 0.13; y < y1; y += 0.27) for (let x = x0 + 0.13; x < x1; x += 0.27) {
        if (shape.deep(x, y) < 0.35 || over.some((o) => o.shape.deep(x, y) > -0.6)) continue;
        let top = -Infinity, dark = true;
        for (const { p: [a, b, c], ink } of faces) {
          const w = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]), u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / w, v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / w;
          if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue; const z = u * a[2] + v * b[2] + (1 - u - v) * c[2]; if (z > top) { top = z; dark = ink; }
        }
        seen++; if (dark || top <= 0) bad++;
      }
      expect(seen, name).toBeGreaterThan(100); expect(bad / seen, `${name} at ${detail}`).toBeLessThan(0.004);
    }
  });
  it("have a bow whose string bends in the middle, where the fingers take it, and an arrow that lies along its way", () => {
    for (const detail of [0, 1, 2] as const) {
      const d = buildLook(sculptOf("item:bow"), "toon", detail).solid, bone = (i: number): number => d.bind[i * 4 + 1], at = (i: number, c: number): number => d.position[i * 3 + c];
      const string: number[] = []; for (let i = 0; i < d.index.length; i += 3) { const ids = [...d.index.slice(i, i + 3)]; if (ids.every((k) => bone(k) === 1)) string.push(...ids); }
      expect(string.length).toBeGreaterThan(20);
      const ys = string.map((k) => at(k, 1)), low = Math.min(...ys), high = Math.max(...ys), middle = (low + high) / 2;
      // A side that ran from end to end would stay behind when the string is drawn.
      for (let i = 0; i < string.length; i += 3) { const y = string.slice(i, i + 3).map((k) => at(k, 1)); expect(Math.max(...y) - Math.min(...y)).toBeLessThan((high - low) * 0.51); }
      for (const k of string) { expect(Math.abs(at(k, 2) - STRING_AT)).toBeLessThan(0.02); expect(d.bind[k * 4 + 2] / 255).toBeCloseTo(1 - Math.abs(at(k, 1) - middle) / ((high - low) / 2), 1); }
      for (const key of ["arrow", "glow_arrow"]) {
        const { position: p } = buildLook(sculptOf(`item:${key}`), "toon", detail).solid, long = [0, 1, 2].map((c) => { let a = Infinity, b = -Infinity; for (let i = c; i < p.length; i += 3) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); } return b - a; });
        expect(long[2], key).toBeGreaterThan(long[0] * 2); expect(long[2], key).toBeGreaterThan(long[1] * 2);
      }
    }
  });
  it("cost less the farther away they are, and stay small enough for a phone", () => {
    const mean = ([0, 1, 2] as const).map((d) => { let n = 0; for (const name of ICON_KEYS) { const k = buildLook(sculptOf(`item:${name}`), "toon", d).solid.index.length / 3; expect(k, `${name} at ${d}`).toBeLessThanOrEqual([3600, 1800, 1800][d]); n += k; } return n / ICON_KEYS.length; });
    expect(mean[0]).toBeLessThan(1038); expect(mean[1]).toBeLessThan(523); expect(mean[2]).toBeLessThan(431);
    expect(mean[1]).toBeLessThan(mean[0]); expect(mean[2]).toBeLessThan(mean[1]);
  });
  it("paints pictures at the size of a phone too", () => { for (const name of OWN_NAMES) expect(paintedByToon(name, 32)!.length, name).toBe(32 * 32 * 4); });
});
