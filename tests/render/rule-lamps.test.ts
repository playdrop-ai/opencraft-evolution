/** What all styles agree on about lamps: dead glass without a flame, the mint of a glowspring, and lamps that shine through nothing. */
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEAD_GLASS, LAMP_LIGHT, SPRING_LIGHT } from "../../src/art/bible";
import { hexToBytes } from "../../src/art/color";
import { tileOf } from "../../src/art/tiles";
import { blockDef } from "../../src/content/blocks";
import { BLOCK } from "../../src/content/blocks";
import { SPRING_HUE, springShareAt } from "../../src/render/core/lamps";
import { LAMP_NEAR, nearLamp } from "../../src/render/styles/voxel/shade";

const styles = resolve(__dirname, "../../src/render/styles"), STYLES = ["voxel", "toon", "real"] as const;
const source = (style: string): string => readdirSync(join(styles, style)).filter((f) => f.endsWith(".ts")).map((f) => readFileSync(join(styles, style, f), "utf8")).join("\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const luma = ([r, g, b]: readonly number[]): number => r * 0.2126 + g * 0.7152 + b * 0.0722;

describe("glass of a lamp that does not burn", () => {
  it("is dull teal from deep to pale, never warm", () => {
    const tones = DEAD_GLASS.map((h) => hexToBytes(h));
    for (const [r, g, b] of tones) { expect(r).toBeLessThan(g); expect(r).toBeLessThan(b); expect(Math.abs(g - b)).toBeLessThan(24); }
    for (let i = 1; i < tones.length; i++) expect(luma(tones[i])).toBeGreaterThan(luma(tones[i - 1]) + 20);
    // Paler than the lamp light is warm: nobody may take one for the other.
    const [r, , b] = hexToBytes(LAMP_LIGHT); expect(r).toBeGreaterThan(b + 80); expect(luma(tones[3])).toBeLessThan(luma(hexToBytes(LAMP_LIGHT)));
  });
  it("is drawn so: a dead Waylamp has cold glass and nothing that shines, a lit one has warm glass that does", () => {
    const parts = (name: string): { warm: number; glow: number } => { const t = tileOf(name); let warm = 0, glow = 0; for (let i = 0; i < 256; i++) { if (t.rgb[i * 3] > t.rgb[i * 3 + 2] + 60 && t.rgb[i * 3] > 200) warm++; if (t.glow[i]) glow++; } return { warm, glow }; };
    const dead = parts("waylamp_dark"), lit = parts("waylamp_lit"); expect(dead.glow).toBe(0); expect(lit.glow).toBeGreaterThan(8); expect(lit.warm).toBeGreaterThan(dead.warm); expect(parts("waylamp_dark_top").glow).toBe(0);
  });
});

describe("beside a burning lamp in Voxel", () => {
  it("leaves lamplight as it is from a few steps away and bends it only close by, never past what the film can show", () => {
    const { from, most } = LAMP_NEAR, at = (peak: number): number => Math.max(...nearLamp([peak, peak * 0.6, peak * 0.3]));
    for (const peak of [0, 0.2, 0.7, from]) expect(at(peak)).toBeCloseTo(peak, 6);
    for (let p = from; p < 6; p += 0.1) { expect(at(p + 0.1)).toBeGreaterThan(at(p)); expect(at(p + 0.1) - at(p)).toBeLessThan(0.1 + 1e-9); expect(at(p)).toBeLessThan(most); }
    const [r, g, b] = nearLamp([5, 3, 1.5]); expect(g / r).toBeCloseTo(0.6, 6); expect(b / r).toBeCloseTo(0.3, 6);
  });
});

describe("light of a glowspring", () => {
  it("is mint: green first, blue close behind, red last", () => {
    const [r, g, b] = hexToBytes(SPRING_LIGHT); expect(g).toBeGreaterThan(b); expect(g - b).toBeLessThan(30); expect(g - r).toBeGreaterThan(70);
    expect(Math.max(...SPRING_HUE)).toBe(1);
  });
  it("is told from every other light by its hue, near and far", () => {
    const [r, g, b] = blockDef(BLOCK.glowspring).glow;
    // The flood fill takes one off every channel a block.
    for (let d = 0; d < 8; d++) expect(springShareAt(Math.max(0, r - d), Math.max(0, g - d), Math.max(0, b - d)), `${d} blocks off`).toBeGreaterThan(0.9);
    for (const key of ["torch", "lantern", "campfire", "brazier", "waylamp_lit", "furnace", "lava", "glow_crystal", "umbrite_ore"] as const) expect(springShareAt(...(blockDef(BLOCK[key]).glow as [number, number, number])), key).toBeLessThan(0.1);
  });
  it("is asked for by the styles that bend their lamplight; Pixel takes it as it comes", () => { for (const s of STYLES) expect(source(s), s).toMatch(/springLit\(|springShare\(/); });
});

describe("far lamps", () => {
  it("shine through neither the Hush nor the end of the land", () => {
    const halo = readFileSync(join(styles, "toon/halo.ts"), "utf8");
    expect(halo).toMatch(/reached = hushKeep\(nodes, away, float\(1\)\)\.mul\(landEnd\(nodes, ground\)\.oneMinus\(\)\)/);
    expect(halo, "all the light of a halo passes through it").toMatch(/return vec4\(tint\.rgb[^;]*\.mul\(reached\), 1\);/);
    expect(halo, "a halo is as large as its lamp, however far").toMatch(/size = at\.w\.mul\([\d.]+\);/);
  });
});
