import { describe, expect, it } from "vitest";
import { CRYSTAL_GLOW, LAMP_LIGHT } from "../../src/art/bible";
import { BLOCK } from "../../src/content/blocks";
import { HUSH_CLEAR, HUSH_GONE, HUSH_HIGH, HUSH_LOW, airShareAt, hushCoverAt, hushKeepAt } from "../../src/render/core/hush";

describe("the Hush, one veil for all styles", () => {
  it("keeps everything at 9 m, half at 30 m, a tenth at 70 m and nothing at 90 m", () => {
    for (let d = 0; d <= HUSH_CLEAR; d += 0.5) expect(hushKeepAt(d)).toBe(1);
    expect(hushKeepAt(30)).toBeCloseTo(0.5, 10);
    expect(hushKeepAt(70)).toBeCloseTo(0.1, 10);
    expect(hushKeepAt(HUSH_GONE)).toBe(0);
    for (const d of [90, 100, 144, 500]) expect(hushKeepAt(d)).toBe(0);
  });
  it("only ever gets thicker with distance, without a step", () => {
    for (let d = 9; d < 90; d += 0.25) {
      expect(hushKeepAt(d + 0.25)).toBeLessThan(hushKeepAt(d));
      expect(hushKeepAt(d) - hushKeepAt(d + 0.25)).toBeLessThan(0.012);
    }
  });
  it("follows the strength of the Hush and is gone without it", () => {
    for (const d of [0, 30, 70, 90, 144]) expect(hushKeepAt(d, 0)).toBe(1);
    for (const d of [20, 45, 80]) for (let h = 0.1; h <= 1; h += 0.1) expect(hushKeepAt(d, h)).toBeLessThan(hushKeepAt(d, h - 0.1));
    expect(hushCoverAt(0)).toBe(0);
    expect(hushCoverAt(0.05), "beside a lit Waylamp the stars are back").toBe(0);
    expect(hushCoverAt(0.71), "a glowing plant nearby brings no star back").toBe(1);
  });
  it("lets lamplight through, so a lit camp shows from far away", () => {
    expect(hushKeepAt(45, 1, 1)).toBeGreaterThan(0.7);
    expect(hushKeepAt(45, 1, 0)).toBeLessThan(0.33);
    expect(hushKeepAt(80, 1, 1)).toBeGreaterThan(0.5);
    // A trace of light, one block beyond the reach of a lamp, changes nothing.
    expect(hushKeepAt(45, 1, 2 / 15)).toBe(hushKeepAt(45, 1, 0));
    for (let l = 3; l <= 10; l++) expect(hushKeepAt(45, 1, l / 15)).toBeGreaterThan(hushKeepAt(45, 1, (l - 1) / 15));
  });
  it("is the same on phone and desktop and still hides the end of the land", () => {
    for (const reach of [56, 72, 96, 144]) {
      for (const hush of [0, 0.3, 0.71, 1]) for (const lamp of [0, 1]) expect(airShareAt(reach * 0.97, 1, hush, reach, lamp), `reach ${reach} hush ${hush}`).toBeCloseTo(1, 10);
      // Up to three quarters of its own reach a phone sees exactly what a desktop sees.
      for (let d = 0; d < reach * 0.78; d += 4) expect(airShareAt(d, 0.3, 1, reach)).toBeCloseTo(airShareAt(d, 0.3, 1, 144), 10);
    }
  });
  it("replaces the haze a style has in clear weather", () => {
    for (const d of [15, 40, 65]) expect(airShareAt(d, 0.9, 1, 144)).toBeCloseTo(airShareAt(d, 0, 1, 144), 10);
    // Thin haze stays about as the style lays it; how thick it may get is agreed, see rule-far.test.ts.
    expect(airShareAt(40, 0.35, 0, 144)).toBeGreaterThan(0.27); expect(airShareAt(40, 0.35, 0, 144)).toBeLessThanOrEqual(0.35);
  });
});

describe("shared colours", () => {
  const parts = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), luma = (hex: string): number => { const [r, g, b] = parts(hex); return r * 0.2126 + g * 0.7152 + b * 0.0722; };
  it("makes the Hush a bruised violet that is darker overhead", () => {
    for (const hex of [HUSH_LOW, HUSH_HIGH]) { const [r, g, b] = parts(hex); expect(b).toBeGreaterThan(r); expect(r).toBeGreaterThan(g); }
    expect(luma(HUSH_LOW)).toBeGreaterThan(luma(HUSH_HIGH) * 1.4);
    expect(luma(HUSH_LOW)).toBeLessThan(45);
  });
  it("names one lamp light and a glow for every crystal", () => {
    const [r, g, b] = parts(LAMP_LIGHT); expect(r).toBeGreaterThan(g); expect(g).toBeGreaterThan(b);
    for (const [key, { color, strength }] of Object.entries(CRYSTAL_GLOW)) { expect(BLOCK[key], key).toBeDefined(); expect(color).toMatch(/^#[0-9a-f]{6}$/); expect(strength).toBeGreaterThan(0.2); }
  });
});
