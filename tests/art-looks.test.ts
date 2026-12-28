/** What Voxel and Toon make of the drawings. */
import { beforeAll, describe, expect, it } from "vitest";
import { LAND_NAMES, LAYER_COUNT } from "../src/art/layers";
import { cutNames } from "../src/art/tiles/pack";
import { DRAWINGS, tileOf } from "../src/art/tiles";
import { enlarged } from "../src/art/styles/toon";
import { OWN_NAMES, paintedByToon } from "../src/art/styles/toon-own";
import { voxelFitting } from "../src/art/styles/voxel-props";
import { voxelLeaves } from "../src/art/styles/voxel-leaves";
import { VOXEL_STEPS, familyOf, voxelArt, voxelFace, type VoxelArt } from "../src/art/styles/voxel";
import { CUT, PALETTE_WIDE, PICTURES, POURS, SHAPE_ROW, buildPalette } from "../src/render/styles/toon/palette";
import { PATTERN_SPAN } from "../src/render/styles/toon/marks";
import { BLOCK, BLOCKS } from "../src/content/blocks";

const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), luma = (c: readonly number[]): number => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
const mean = (name: string): number[] => { const t = tileOf(name), s = [0, 0, 0]; let n = 0; for (let i = 0; i < 256; i++) if (t.alpha[i] > 127) { n++; for (let c = 0; c < 3; c++) s[c] += t.rgb[i * 3 + c]; } return s.map((v) => v / n); };

describe("Voxel", () => {
  let art: VoxelArt; beforeAll(() => { art = voxelArt(); });
  it("has a cube for every texel of every drawing: colour, height and the step to each neighbour, down to one texel", () => {
    for (const m of Object.values(art)) { expect(m.size).toBe(16); expect(m.layers).toBe(LAYER_COUNT); expect(m.levels).toHaveLength(5); m.levels.forEach((l, k) => expect(l.length, `${m.name} ${k}`).toBe((16 >> k) ** 2 * 4 * LAYER_COUNT)); }
  });
  it("sets its cubes at a few heights only, and knows for each how far the ones beside it stand above or below", () => {
    for (const name of ["stone", "cobblestone", "bricks", "oak_planks"]) {
      const { relief, steps } = voxelFace(name, false), at = (x: number, y: number): number => relief[(((y + 16) % 16) * 16 + ((x + 16) % 16)) * 4], heights = new Set<number>();
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        heights.add(at(x, y)); const i = (y * 16 + x) * 4;
        [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].forEach((o, k) => expect(Math.sign(steps[i + k] - 128), `${name} ${x},${y} ${k}`).toBe(Math.sign(o - at(x, y))));
      }
      expect(heights.size, name).toBeGreaterThan(1); expect(heights.size, name).toBeLessThanOrEqual(VOXEL_STEPS + 1);
    }
  });
  it("carves terraces in soft ground, leaving some tops flush and smooth sand shallow", () => {
    const levels = (name: string) => new Set(voxelFace(name, false).relief.filter((_, i) => i % 4 === 0));
    for (const name of ["grass_top", "dirt", "grass_side"]) {
      expect([...levels(name)].sort((a, b) => a - b)).toEqual([0, 64, 128, 191, 255]);
    }
    for (const name of ["snow", "sand", "ice"]) expect(levels(name).size).toBeLessThanOrEqual(2);
  });
  it("groups the tiny cubes of each crown into stepped tips with openings", () => {
    const groups = new Set<string>();
    for (const name of ["oak_leaves", "birch_leaves", "spruce_leaves"]) {
      const { alpha, high } = voxelLeaves(name)!;
      groups.add(Array.from(alpha).join());
      const { relief, color } = voxelFace(name, false);
      expect(color.filter((_, i) => i % 4 === 3)).toEqual(alpha);
      expect(new Set(relief.filter((_, i) => i % 4 === 0)).size).toBeGreaterThanOrEqual(4);
      const holes = alpha.filter(a => !a).length;
      expect(holes).toBeGreaterThan(36);
      expect(holes).toBeLessThan(100);
      expect(high.every((h, i) => alpha[i] ? h > 0 : h === 0)).toBe(true);
    }
    expect(groups.size).toBe(3);
    expect(voxelLeaves("oak_log")).toBeNull();
  });
  it("keeps the colours of the drawing, and shines only where the drawing does", () => {
    for (const name of LAND_NAMES) {
      const t = voxelFitting(name)?.tile ?? voxelLeaves(name) ?? tileOf(name), { color, relief } = voxelFace(name, false); let off = 0;
      for (let i = 0; i < 256; i++) { if (t.alpha[i] > 127) off = Math.max(off, Math.abs(color[i * 4] - t.rgb[i * 3])); if (!t.glow[i]) expect(relief[i * 4 + 2], name).toBe(0); }
      expect(off, name).toBeLessThan(9);
    }
  });
  it("fits the ironwork, brass and lit panes inside the matching prop boxes", () => {
    const sample = (name: string) => {
      const { relief } = voxelFace(name, false);
      return (x: number, y: number, channel: number) => relief[(y * 16 + x) * 4 + channel];
    };
    for (const [name, cap] of [["lantern", 9], ["lantern_hanging", 7]] as const) {
      const get = sample(name);
      for (let y = cap; y < cap + 7; y++) for (let x = 5; x <= 10; x++) {
        const glass = y > cap && y < cap + 5 && x > 5 && x < 10;
        expect(get(x, y, 2) > 0).toBe(glass);
        expect(get(x, y, 3) > 0).toBe(!glass);
      }
    }
    const lid = sample("chest_top"), front = sample("chest_front");
    for (const x of [3, 4, 11, 12]) for (let y = 2; y < 15; y++) expect(lid(x, y, 3) && front(x, y, 3)).toBeGreaterThan(0);
    expect(front(7, 5, 0)).toBe(255);
    expect(front(5, 5, 0)).toBeLessThan(255);
    expect(front(5, 5, 3)).toBe(0);
  });
  it("knows the stuff of every drawing", () => { expect(familyOf("oak_planks")).toBe("wood"); expect(familyOf("oak_leaves")).toBe("leaf"); expect(familyOf("gold_ore")).toBe("seam"); expect(familyOf("poppy")).toBe("plant"); });
});

describe("Toon", () => {
  it("has a pour or a picture for every drawing it shows", () => {
    for (const b of BLOCKS) if (b.id) expect(BLOCK[b.key], b.key).toBe(b.id);
    for (const name of LAND_NAMES) if (!/^(crack_\d|flames)$/.test(name)) expect(!!POURS[name] !== PICTURES.includes(name), name).toBe(true);
    for (const name of Object.keys(POURS)) expect(Object.hasOwn(DRAWINGS, name), `${name} is a drawing`).toBe(true);
    expect(PICTURES.length).toBeLessThanOrEqual(128);
  });
  it("pours the colour of the drawing in three tones, light over deep", () => {
    for (const [name, p] of Object.entries(POURS)) {
      const [light, mid, deep] = [p.light, p.mid, p.deep].map(rgb); expect(luma(light), name).toBeGreaterThan(luma(mid)); expect(luma(mid), name).toBeGreaterThan(luma(deep));
      if (/_ore$|_side$|^(water|lava|glass|glow|amber)/.test(name)) continue;
      // The hue is that of the drawing: what it has most of and least of are the same, where it has a hue at all.
      const m = mean(name), wide = Math.max(...m) - Math.min(...m); if (wide > 40) { expect(mid.indexOf(Math.max(...mid)), `${name}: strongest`).toBe(m.indexOf(Math.max(...m))); expect(mid.indexOf(Math.min(...mid)), `${name}: weakest`).toBe(m.indexOf(Math.min(...m))); }
      expect(Math.abs(luma(mid) - luma(m)), `${name}: as light as the drawing`).toBeLessThan(62);
    }
  });
  it("tells the shader for each drawing which picture it is, and for each block whether it fills its cell", () => {
    const data = buildPalette(); expect(data.length).toBe(PALETTE_WIDE * (SHAPE_ROW + 1) * 4);
    LAND_NAMES.forEach((name, layer) => { const picture = PICTURES.indexOf(name); if (picture >= 0) { expect(data[layer * 4 + 1] >>> 24, name).toBe(picture); expect(data[layer * 4 + 2] >>> 24, name).toBe(CUT.drawn); } });
    const part = (key: string): number => data[(SHAPE_ROW * PALETTE_WIDE + BLOCK[key]) * 4]; expect(part("stone")).toBe(0); expect(part("oak_slab")).toBe(1); expect(PATTERN_SPAN).toBeGreaterThan(1);
  });
  it("paints every picture of the land with its own hand, in the colours and the place of the drawing", () => {
    expect(paintedByToon("no such drawing", 64)).toBeNull();
    // Not one is an enlarged drawing of 16 squares any more.
    expect(PICTURES.filter((name) => !OWN_NAMES.includes(name))).toEqual([]);
    for (const name of OWN_NAMES) {
      expect(Object.hasOwn(DRAWINGS, name), name).toBe(true); expect(PICTURES, name).toContain(name);
      const size = 64, own = paintedByToon(name, size)!, t = tileOf(name), m = mean(name), s = [0, 0, 0]; let n = 0, small = 0; expect(own.length).toBe(size * size * 4);
      for (let i = 0; i < size * size; i++) if (own[i * 4 + 3] > 0) { n++; for (let c = 0; c < 3; c++) s[c] += own[i * 4 + c]; }
      for (let i = 0; i < 256; i++) if (t.alpha[i] > 127) small++;
      // As much of it is there as in the other looks, as light, and what is a full face there is one here.
      expect(Math.abs(n / (size * size) - small / 256), `${name}: how much`).toBeLessThan(0.16); expect(n === size * size, `${name}: full`).toBe(small === 256);
      expect(Math.abs(luma(s.map((v) => v / n)) - luma(m)), `${name}: as light`).toBeLessThan(45);
      expect(Buffer.compare(paintedByToon(name, size)!, own), `${name}: the same each time`).toBe(0);
    }
  });
  it("copies a drawing in round shapes: its colours stay, its holes stay, and it still meets itself at its edges", () => {
    for (const name of ["bricks", "bookshelf", "poppy"]) {
      const card = cutNames().has(name), size = 64, big = enlarged(tileOf(name), size, !card), t = tileOf(name), open = (a: ArrayLike<number>, n: number, k: number, o: number): number => { let c = 0; for (let i = 0; i < n; i++) if (a[i * k + o] < 40) c++; return c / n; };
      expect(Math.abs(open(big, size * size, 4, 3) - open(t.alpha, 256, 1, 0)), name).toBeLessThan(0.1);
      const m = mean(name), s = [0, 0, 0]; let n = 0; for (let i = 0; i < size * size; i++) if (big[i * 4 + 3] > 100) { n++; for (let c = 0; c < 3; c++) s[c] += big[i * 4 + c]; } for (let c = 0; c < 3; c++) expect(Math.abs(s[c] / n - m[c]), `${name} ${c}`).toBeLessThan(14);
      if (card) continue;
      const jump = (x: number): number => { let d = 0; for (let y = 0; y < size; y++) d += Math.abs(big[(y * size + x) * 4] - big[(y * size + ((x + 1) % size)) * 4]); return d; };
      expect(jump(size - 1), name).toBeLessThanOrEqual(Math.max(...Array.from({ length: size - 1 }, (_, x) => jump(x))) * 1.1);
    }
  });
});
