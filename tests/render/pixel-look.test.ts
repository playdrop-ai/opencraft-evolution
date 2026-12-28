/** What Pixel promises: a fixed shade for every face, smooth light that runs out softly, clouds in flat blocks, and no trace of the old picture. */
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HEIGHT } from "../../src/contract";
import { CELL, LEVEL, SPAN, THICK, cloudGeometry, clouded } from "../../src/render/styles/pixel/clouds";
import { BEND, CORNER, DARKEST, LAMP_BEND, SHADE, levelAt } from "../../src/render/styles/pixel/light";

const dir = new URL("../../src/render/styles/pixel/", import.meta.url), code = readdirSync(dir).map((f) => readFileSync(new URL(f, dir), "utf8")).join("\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

describe("light in Pixel", () => {
  it("shades a face by the way it looks: up is brightest, down is darkest, and the four walls make two pairs", () => {
    expect(SHADE.up).toBe(1); expect(SHADE.up).toBeGreaterThan(SHADE.z); expect(SHADE.z).toBeGreaterThan(SHADE.x); expect(SHADE.x).toBeGreaterThan(SHADE.down); expect(SHADE.down).toBeGreaterThan(0.4);
  });
  it("falls off faster near a lamp than far from it and never rises", () => {
    expect(levelAt(0)).toBe(0); expect(levelAt(1)).toBeCloseTo(1, 9); expect(BEND).toBeGreaterThan(1);
    for (let l = 1; l <= 15; l++) expect(levelAt(l / 15)).toBeGreaterThan(levelAt((l - 1) / 15));
    expect(levelAt(1) - levelAt(14 / 15)).toBeGreaterThan(levelAt(2 / 15) - levelAt(1 / 15));
  });
  it("lets one lamp light a room: more than half of its light lies on a wall six blocks away, a quarter twelve blocks away", () => {
    const at = (blocks: number) => levelAt((14 - blocks) / 15, LAMP_BEND);
    expect(at(6)).toBeGreaterThan(0.55); expect(at(12)).toBeLessThan(0.3); expect(at(12)).toBeGreaterThan(0.15); expect(LAMP_BEND).toBeLessThan(BEND);
    for (let d = 1; d < 14; d++) expect(at(d)).toBeLessThan(at(d - 1));
  });
  it("darkens corners without making them black, and leaves a floor of light in a cave, enough to see the way", () => { expect(CORNER).toBeGreaterThan(0.3); expect(CORNER).toBeLessThan(0.6); expect(DARKEST).toBeGreaterThan(0.12); expect(DARKEST).toBeLessThan(0.24); });
  it("has no steps, no dither, no palette and no small picture blown up", () => {
    expect(/dither|bayer|posteri|palette|lowres/i.exec(code)?.[0]).toBeUndefined();
  });
});

describe("clouds in Pixel", () => {
  it("drift at one height over the whole land, flat and blocky", () => {
    const g = cloudGeometry(), p = g.getAttribute("position"), ys = new Set<number>(), off = new Set<number>();
    for (let i = 0; i < p.count; i++) { ys.add(p.getY(i)); off.add(Math.abs(p.getX(i) / CELL - Math.round(p.getX(i) / CELL)) + Math.abs(p.getZ(i) / CELL - Math.round(p.getZ(i) / CELL))); }
    expect(ys.size).toBe(2); expect(Math.max(...ys) - Math.min(...ys)).toBe(THICK); expect(Math.max(...off)).toBeLessThan(1e-6); expect(LEVEL).toBeGreaterThan(HEIGHT);
    expect((g.index?.count ?? p.count) / 3).toBeLessThan(12000); g.dispose();
  });
  it("cover a part of the sky and leave most of it open, and go on where the map begins again", () => {
    let n = 0; for (let z = 0; z < SPAN; z++) for (let x = 0; x < SPAN; x++) { if (clouded(x, z)) n++; if (x < 3) expect(clouded(x + SPAN, z)).toBe(clouded(x, z)); }
    expect(n / SPAN ** 2).toBeGreaterThan(0.12); expect(n / SPAN ** 2).toBeLessThan(0.5);
  });
});
