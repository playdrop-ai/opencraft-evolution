/** Pictures of the bar and the pack in all four looks. */
import { describe, expect, it } from "vitest";
import { ICON_KEYS, renderIcon } from "../src/art/icons";
import { formOf } from "../src/art/icons/forms";
import { itemTile } from "../src/art/tiles/items";
import { BLOCK, BLOCKS, blockDef } from "../src/content/blocks";
import { EMBER_SPARK, ITEMS } from "../src/content/items";
import { STYLES, type StyleId } from "../src/contract";

const size = 32, made = new Map<string, Uint8ClampedArray>();
const icon = (key: string, style: StyleId): Uint8ClampedArray => { const k = `${style}/${key}`; let p = made.get(k); if (!p) made.set(k, (p = renderIcon(key, style, size))); return p; };
const solid = (p: Uint8ClampedArray): number => { let n = 0; for (let i = 3; i < p.length; i += 4) if (p[i] > 128) n++; return n / (p.length / 4); };

describe("icons", () => {
  it("exist for every item, every block and the spark", () => { for (const d of ITEMS) expect(ICON_KEYS).toContain(d.key); for (const b of BLOCKS) if (b.id) expect(ICON_KEYS).toContain(b.key); expect(ICON_KEYS).toContain(EMBER_SPARK); });
  for (const style of STYLES) it(`are filled, framed and told apart at the size of a slot in ${style}`, () => {
    for (const key of ICON_KEYS) { expect(solid(icon(key, style)), key).toBeGreaterThan(0.05); expect(solid(icon(key, style)), key).toBeLessThan(0.97); }
    let least = 1e9, pair = "";
    for (let a = 0; a < ICON_KEYS.length; a++) for (let b = 0; b < a; b++) {
      const p = icon(ICON_KEYS[a], style), q = icon(ICON_KEYS[b], style); let sum = 0;
      for (let i = 0; i < p.length; i += 4) for (let c = 0; c < 3; c++) sum += Math.abs(p[i + c] * p[i + 3] - q[i + c] * q[i + 3]);
      if (sum < least) { least = sum; pair = `${ICON_KEYS[a]}, ${ICON_KEYS[b]}`; }
    }
    expect(least / (size * size * 3 * 255), pair).toBeGreaterThan(1.2);
  }, 60_000);
  it("show things as their drawing and full blocks as a cube with a light top", () => {
    for (const key of ["stick", "iron_pickaxe", "bread", "bow"]) expect(itemTile(key), key).not.toBeNull();
    for (const key of ["dirt", "stone", "furnace", "oak_log"]) { expect(itemTile(key), key).toBeNull(); expect("boxes" in formOf(blockDef(BLOCK[key])), key).toBe(true); }
    for (const key of ["poppy", "torch", "ladder"]) expect(solid(icon(key, "pixel")), key).toBeLessThan(0.6);
    const p = icon("stone", "pixel"), at = (x: number, y: number): number => p[(y * size + x) * 4 + 1]; const mean = (x0: number, y0: number): number => { let s = 0; for (let y = y0; y < y0 + 4; y++) for (let x = x0; x < x0 + 4; x++) s += at(x, y); return s / 16; };
    expect(mean(14, 6), "top").toBeGreaterThan(mean(6, 18)); expect(mean(6, 18), "left").toBeGreaterThan(mean(22, 18));
  });
  it("show a drawing texel by texel in Pixel: whole squares and no colour that is not in it", () => {
    for (const key of ["iron_sword", "apple", "stick"]) {
      const t = itemTile(key)!, p = renderIcon(key, "pixel", 64), known = new Set<string>(); for (let i = 0; i < 256; i++) if (t.alpha[i]) known.add([...t.rgb.subarray(i * 3, i * 3 + 3)].join());
      let strange = 0, all = 0; for (let i = 0; i < p.length; i += 4) if (p[i + 3] === 255) { all++; if (!known.has([p[i], p[i + 1], p[i + 2]].join())) strange++; } expect(strange / all, key).toBeLessThan(0.02);
      expect(Math.abs(all / 16 - t.alpha.filter((a) => a > 127).length), key).toBeLessThan(8);
    }
  });
  it("come out the same twice, and an unknown key gives an empty picture", () => { expect(renderIcon("grass_block", "real", 32)).toEqual(renderIcon("grass_block", "real", 32)); expect(solid(renderIcon("not_a_thing", "toon", 32))).toBe(0); });
});
