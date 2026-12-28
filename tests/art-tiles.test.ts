/** The drawings themselves: sixteen texels a side, calm where nature is, natural in colour, closed at their edges. */
import { describe, expect, it } from "vitest";
import { BLOCKS } from "../src/content/blocks";
import { linearToOklab, srgbToLinear } from "../src/art/color";
import { facesOf, isDrawn, namesInUse, VARIANTS } from "../src/art/shown";
import { DRAWINGS, DRAWING_NAMES, tileOf } from "../src/art/tiles";
import { CRACK_STEPS } from "../src/art/tiles/cracks";
import { bled, cutNames, landNames, packTiles, placesOf, shownTable, TABLE_WIDE } from "../src/art/tiles/pack";
import { SIDE, type Tile } from "../src/art/tiles/tile";

const N = SIDE * SIDE, all = (t: Tile): number[][] => Array.from({ length: N }, (_, i) => [t.rgb[i * 3], t.rgb[i * 3 + 1], t.rgb[i * 3 + 2]]).filter((_, i) => t.alpha[i] > 127);
const lab = (c: readonly number[]): number[] => linearToOklab([srgbToLinear(c[0] / 255), srgbToLinear(c[1] / 255), srgbToLinear(c[2] / 255)]);
const mean = (list: number[][]): number[] => list[0].map((_, k) => list.reduce((s, c) => s + c[k], 0) / list.length);
const spread = (v: number[]): number => { const m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length); };
/** What covers whole hillsides, and so must read as one material from ten metres. */
const WIDE = ["dirt", "grass_top", "coarse_dirt", "litter_top", "snow", "sand", "red_sand", "gravel", "clay", "mud", "stone", "granite", "diorite", "andesite", "limestone", "dark_stone", "sandstone_top", "red_sandstone_top"];

describe("a drawing", () => {
  it("is sixteen by sixteen texels in every plane, for every picture it has", () => {
    expect(SIDE).toBe(16);
    for (const name of DRAWING_NAMES) for (let f = 0; f < DRAWINGS[name].frames; f++) {
      const t = tileOf(name, f);
      expect(t.rgb.length, name).toBe(N * 3); for (const plane of [t.alpha, t.glow, t.green, t.high]) expect(plane.length, name).toBe(N);
      expect(t.alpha.some((a) => a > 127) || /^(crack|glass)/.test(name), name).toBe(true);
    }
  });
  it("has no hole on a block one cannot see through, and holes on leaves, plants and bars", () => {
    const cut = cutNames();
    for (const b of BLOCKS) if (b.id && b.bucket === "opaque") for (let v = 0; v < VARIANTS; v++) for (const s of facesOf(b, v).slice(0, 6)) if (!cut.has(s.tile)) expect(tileOf(s.tile).alpha.every((a) => a === 255), `${b.key}: ${s.tile}`).toBe(true);
    for (const name of ["oak_leaves", "birch_leaves", "spruce_leaves"]) { const open = tileOf(name).alpha.filter((a) => a < 128).length / N; expect(open, name).toBeGreaterThan(0.06); expect(open, name).toBeLessThan(0.45); }
    for (const name of ["short_grass", "fern", "poppy", "dandelion", "oak_sapling", "wheat_7", "ladder", "iron_bars", "flames"]) expect(tileOf(name).alpha.filter((a) => a < 128).length / N, name).toBeGreaterThan(0.2);
  });
  it("is like no other one", () => {
    const seen = new Map<string, string>();
    for (const name of DRAWING_NAMES) { const t = tileOf(name), key = `${t.rgb.join()}|${t.alpha.join()}|${t.glow.join()}`; expect(seen.get(key), name).toBeUndefined(); seen.set(key, name); }
  });
});

describe("natural ground and rock", () => {
  it("is calm: a handful of close tones and no big mark", () => {
    for (const name of WIDE) {
      const t = tileOf(name), list = all(t), tones = new Set(list.map((c) => c.join())).size, l = list.map((c) => lab(c)[0]);
      expect(tones, name).toBeGreaterThanOrEqual(3); expect(tones, name).toBeLessThanOrEqual(9);
      expect(spread(l), name).toBeLessThan(0.07);
      // Four quarters of the tile are equally light, or their difference would come back as a chequerboard on a hill.
      const part = [0, 1, 2, 3].map((q) => mean(Array.from({ length: 64 }, (_, i) => [lab([...t.rgb.subarray((((q >> 1) * 8 + (i >> 3)) * 16 + (q & 1) * 8 + (i & 7)) * 3).subarray(0, 3)])[0]]))[0]);
      expect(Math.max(...part) - Math.min(...part), name).toBeLessThan(0.03);
    }
  });
  it("meets itself at its edges: the step over the edge is no greater than steps inside", () => {
    for (const name of [...WIDE, "cobblestone", "mossy_cobblestone", "stone_bricks", "bricks", "oak_planks", "water", "lava"]) {
      const t = tileOf(name), at = (x: number, y: number): number => lab([...t.rgb.subarray((y * 16 + x) * 3, (y * 16 + x) * 3 + 3)])[0];
      const step = (k: number, down: boolean): number => { let d = 0; for (let i = 0; i < 16; i++) d += down ? Math.abs(at(i, k) - at(i, (k + 1) % 16)) : Math.abs(at(k, i) - at((k + 1) % 16, i)); return d; };
      for (const down of [false, true]) { const inside = Math.max(...Array.from({ length: 15 }, (_, k) => step(k, down))); expect(step(15, down), `${name} ${down ? "down" : "across"}`).toBeLessThanOrEqual(inside * 1.2); }
    }
  });
  it("has the colours of nature: green grass on brown dirt, grey stone, tan sand, blue water", () => {
    const hue = (name: string): { h: number; c: number; l: number } => { const [l, a, b] = lab(mean(all(tileOf(name)))); return { h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360, c: Math.hypot(a, b), l }; };
    for (const name of ["grass_top", "oak_leaves", "short_grass", "spruce_leaves", "birch_leaves", "fern"]) { const { h, c } = hue(name); expect(h, name).toBeGreaterThan(105); expect(h, name).toBeLessThan(160); expect(c, name).toBeGreaterThan(0.03); }
    for (const name of ["dirt", "oak_bark", "spruce_bark", "oak_planks", "farmland_dry"]) { const { h, c } = hue(name); expect(h, name).toBeGreaterThan(45); expect(h, name).toBeLessThan(90); expect(c, name).toBeGreaterThan(0.025); }
    for (const name of ["stone", "cobblestone", "stone_bricks", "gravel", "andesite", "furnace_side"]) expect(hue(name).c, name).toBeLessThan(0.02);
    for (const name of ["sand", "sandstone"]) { const { h, l } = hue(name); expect(h, name).toBeGreaterThan(75); expect(h, name).toBeLessThan(105); expect(l, name).toBeGreaterThan(0.75); }
    const water = hue("water"); expect(water.h).toBeGreaterThan(240); expect(water.h).toBeLessThan(275);
    expect(hue("snow").l).toBeGreaterThan(0.93); expect(hue("lava").h).toBeLessThan(75);
  });
  it("puts green on top of the dirt of a grass block, and leaves the foot of its side plain dirt", () => {
    const side = tileOf("grass_side"), dirt = tileOf("dirt"), row = (t: Tile, y: number): number[] => mean(Array.from({ length: 16 }, (_, x) => lab([...t.rgb.subarray((y * 16 + x) * 3, (y * 16 + x) * 3 + 3)])));
    expect(row(side, 0)[1], "green").toBeLessThan(-0.03); expect(row(side, 0)[1]).toBeCloseTo(row(tileOf("grass_top"), 0)[1], 1);
    for (let y = 8; y < 16; y++) expect(row(side, y), `row ${y}`).toEqual(row(dirt, y));
    expect(side.green.slice(0, 16).every((g) => g > 0) && side.green.slice(128).every((g) => g === 0)).toBe(true);
  });
  it("sets every ore as grains of its own colour into the stone around it", () => {
    for (const [name, rock] of [["coal_ore", "stone"], ["iron_ore", "stone"], ["copper_ore", "stone"], ["gold_ore", "stone"], ["diamond_ore", "stone"], ["umbrite_ore", "dark_stone"]] as const) {
      const t = tileOf(name), r = tileOf(rock); let same = 0;
      for (let i = 0; i < N; i++) if ([0, 1, 2].every((c) => t.rgb[i * 3 + c] === r.rgb[i * 3 + c])) same++;
      expect(same / N, name).toBeGreaterThan(0.5); expect(same / N, name).toBeLessThan(0.88);
      let cut = 0; for (let k = 0; k < 16; k++) for (const i of [k, 240 + k, k * 16, k * 16 + 15]) if (t.rgb[i * 3] !== r.rgb[i * 3]) cut++;
      expect(cut / 64, `${name}: hardly a grain is cut by the edge`).toBeLessThan(0.15);
    }
  });
});

describe("made things", () => {
  it("are drawn with few inks, as by hand", () => {
    for (const name of ["oak_planks", "birch_planks", "spruce_planks", "cobblestone", "stone_bricks", "bricks", "furnace_side"]) expect(new Set(all(tileOf(name)).map((c) => c.join())).size, name).toBeLessThanOrEqual(9);
    for (const name of DRAWING_NAMES) if (DRAWINGS[name].frames === 1) expect(new Set(all(tileOf(name)).map((c) => c.join())).size, name).toBeLessThanOrEqual(26);
  });
});

describe("what moves and what grows", () => {
  it("runs round without a jump: water, lava, the furnace and the flames", () => {
    for (const name of ["water", "water_flow", "lava", "lava_flow", "glowspring"]) {
      const { frames, pace } = DRAWINGS[name]; expect(frames & (frames - 1), `${name}: a power of two`).toBe(0); expect(pace).toBeGreaterThan(0);
      const between = (a: number, b: number): number => { const p = tileOf(name, a).rgb, q = tileOf(name, b).rgb; let d = 0; for (let i = 0; i < p.length; i++) d += Math.abs(p[i] - q[i]); return d; };
      const steps = Array.from({ length: frames }, (_, f) => between(f, (f + 1) % frames));
      expect(Math.min(...steps), name).toBeGreaterThan(0); expect(steps[frames - 1], name).toBeLessThanOrEqual(Math.max(...steps.slice(0, -1)) * 1.3);
    }
  });
  it("cracks in ten steps, each with more of it than the last and all of the last still there", () => {
    expect(CRACK_STEPS).toBe(10); let before = 0;
    for (let k = 0; k < 10; k++) {
      const t = tileOf(`crack_${k}`), now = t.alpha.filter((a) => a > 0).length; expect(now, `step ${k}`).toBeGreaterThan(before); before = now;
      if (k) tileOf(`crack_${k - 1}`).alpha.forEach((a, i) => { if (a) expect(t.alpha[i], `step ${k}`).toBeGreaterThan(0); });
    }
    expect(before / N).toBeLessThan(0.7);
  });
  it("grows wheat and berries stage by stage", () => {
    const tall = (name: string): number => 16 - Math.floor(tileOf(name).alpha.findIndex((a) => a > 127) / 16);
    for (let k = 1; k < 8; k++) expect(tall(`wheat_${k}`), `wheat ${k}`).toBeGreaterThanOrEqual(tall(`wheat_${k - 1}`));
    expect(tall("wheat_0")).toBeLessThan(5); expect(tall("wheat_7")).toBeGreaterThan(12);
    const red = (k: number): number => all(tileOf(`berry_bush_${k}`)).filter(([r, g]) => r > g + 60).length; expect(red(0)).toBe(0); expect(red(3)).toBeGreaterThan(red(1));
  });
});

describe("the arrays for the graphics card", () => {
  it("hold every drawing that a block shows, and fit the 256 layers that every card has", () => {
    for (const name of namesInUse()) expect(isDrawn(name), name).toBe(true);
    const names = landNames(), { places, layers } = placesOf(names, true); expect(layers).toBeLessThanOrEqual(256);
    let next = 0; for (const name of names) { expect(places.get(name)!.layer, name).toBe(next); next += DRAWINGS[name].frames; }
  });
  it("say for each state of each block which layer, turn and mirror it shows", () => {
    const pack = packTiles(), table = shownTable(pack.places); expect(table.length).toBe(TABLE_WIDE * BLOCKS.length * 4);
    for (const b of BLOCKS) if (b.id) for (const v of [0, 1, 2, 3, 7, 21, 63]) facesOf(b, v).forEach((s, f) => {
      const o = (b.id * TABLE_WIDE + v * 8 + f) * 4; expect(table[o], `${b.key} ${v} ${f}`).toBe(pack.places.get(s.tile)!.layer); expect(table[o + 2] & 7).toBe(s.turn + (s.mirror ? 4 : 0));
    });
  });
  it("keep the leaves of a far tree as thick as near by, and calm rock at its own lightness", () => {
    const { places, color } = packTiles(), of = (name: string, k: number): Uint8Array => { const n = (color.size >> k) ** 2 * 4; return color.levels[k].subarray(places.get(name)!.layer * n, (places.get(name)!.layer + 1) * n); };
    expect(color.levels).toHaveLength(5);
    const share = (name: string, k: number): number => { const p = of(name, k); let n = 0; for (let i = 3; i < p.length; i += 4) if (p[i] > 127) n++; return n / (p.length / 4); };
    for (const name of ["oak_leaves", "birch_leaves", "spruce_leaves"]) for (const k of [1, 2]) expect(Math.abs(share(name, k) - share(name, 0)), `${name} ${k}`).toBeLessThan(0.16);
    for (const name of WIDE) {
      const light = (k: number): number => { const p = of(name, k), v: number[] = []; for (let i = 0; i < p.length; i += 4) v.push(srgbToLinear(p[i + 1] / 255)); return v.reduce((a, b) => a + b, 0) / v.length; };
      for (let k = 1; k < 5; k++) expect(light(k) / light(0), `${name} ${k}`).toBeCloseTo(1, 1);
    }
  });
  it("lay a tone of the plant itself under its holes, so that no black hair shows", () => {
    for (const name of ["oak_leaves", "poppy", "fern"]) {
      const t = tileOf(name), out = bled(t), dark = Math.min(...all(t).map(([r, g, b]) => r + g + b));
      for (let i = 0; i < N; i++) if (!t.alpha[i]) { expect(out[i * 4 + 3]).toBe(0); expect(out[i * 4] + out[i * 4 + 1] + out[i * 4 + 2], name).toBeGreaterThanOrEqual(dark - 3); }
    }
  });
});
