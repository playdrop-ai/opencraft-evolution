/** Tables behind the photo ground: every block has matter and pictures, every plant a recipe, and the rings of nets never leave a gap. */
import { describe, expect, it } from "vitest";
import { BLOCKS } from "../../src/content/blocks";
import { shownOn } from "../../src/art/shown";
import { tileOf } from "../../src/art/tiles";
import { CraftTable, crafted, craftedKeys, dressedKeys } from "../../src/render/styles/real/ground/craft";
import { meanOf, wished } from "../../src/render/styles/real/ground/maps";
import { clumpParts, completePlants } from "../../src/render/styles/real/ground/plants";
import { cookbook, CUT, GORES, KINDS, PARTS, ROWS, TEXELS } from "../../src/render/styles/real/ground/recipes";
import { SLACK, STEP, countedFrom, reachOf, slidesOf } from "../../src/render/styles/real/ground/sheets";
import { TILES } from "../../src/render/styles/real/stuff";
import type { QualityProfile } from "../../src/render/types";
import { ORES } from "../../src/render/styles/real/ground/minerals";
import { LEAVES, MATTER, MATTERS, ORE, PLANTS, named } from "../../src/world/matter";

/** Blocks without a photo of their own, and why. Whatever is not in here has to have one. */
const OTHERWISE: Record<string, string> = {
  air: "nothing to see", ice: "drawn as thick clear glass with the light in it", glass: "drawn as a pane that mirrors", glass_pane: "drawn as a pane that mirrors", amber_glass: "drawn as a pane that mirrors",
  water: "drawn by the water of Real", lava: "drawn by the lava of Real", glowspring: "drawn by the water of Real",
};

describe("the parts of the photo ground", () => {
  it("resolves a nonzero-scale photo for each minable seam and reserves the procedural crystal", () => {
    for (const block of BLOCKS) {
      if (block.key === "glow_crystal") expect(ORES[ORE[block.id]]).toBeNull();
      if (!block.key.endsWith("_ore")) continue;
      const name = ORES[ORE[block.id]];
      expect(name).toBe("ore_" + block.key.slice(0, -4));
      expect(TILES[name!].metres).toBeGreaterThan(0);
    }
  });
  it("no table names a block that the game does not have, or a picture that nobody made", () => {
    const keys = new Set(BLOCKS.map((b) => b.key)), strange = (list: string[]): string[] => list.filter((k) => !keys.has(k));
    expect(strange(craftedKeys())).toEqual([]); expect(strange(dressedKeys())).toEqual([]); expect(strange(named())).toEqual([]); expect(strange(Object.keys(OTHERWISE))).toEqual([]);
    expect([...crafted().map((c) => ({ of: c.key, tiles: c.tiles })), ...wished().map((w) => ({ of: w.matter, tiles: w.tiles }))].flatMap((x) => x.tiles.filter((t) => !Object.hasOwn(TILES, t)).map((t) => `${x.of}: ${t}`))).toEqual([]);
  });

  it("every block has its photo, its leaves or its plant, or a reason why not", () => {
    const made = new Set(craftedKeys()), lacks = BLOCKS.filter((b) => !MATTER[b.id] && !LEAVES[b.id] && !PLANTS[b.id] && !made.has(b.key));
    expect(lacks.map((b) => b.key).sort()).toEqual(Object.keys(OTHERWISE).sort());
  });

  it("a block has about the tone it has in the drawn looks", () => {
    const linear = (v: number): number => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }, light = (c: ArrayLike<number>): number => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
    // What is lit, painted by a motif or full of ore has no single tone.
    const table = new CraftTable({ when: () => Promise.resolve(false) } as never), mean = (table as unknown as { mean: Float32Array }).mean, skip = new Set([...dressedKeys(), "glow_crystal"]); let seen = 0;
    for (const b of BLOCKS) {
      if (b.key in OTHERWISE || LEAVES[b.id] || PLANTS[b.id] || skip.has(b.key) || b.family === "seam") continue;
      for (const [slot, face] of [[0, 0], [1, 2]]) {
        const t = tileOf(shownOn(b, 0, face).tile), sum = [0, 0, 0]; let n = 0; for (let i = 0; i < t.alpha.length; i++) if (t.alpha[i] > 127) { n++; for (let k = 0; k < 3; k++) sum[k] += linear(t.rgb[i * 3 + k]); }
        const real = mean.subarray((b.id * 3 + slot) * 3, (b.id * 3 + slot) * 3 + 3), share = (c: ArrayLike<number>): number[] => { const s = c[0] + c[1] + c[2]; return [c[0] / s, c[1] / s, c[2] / s]; }, r = share(real), d = share(sum), ratio = light(real) / (light(sum) / n); seen++;
        expect(ratio, `${b.key} is this many times lighter`).toBeGreaterThan(0.26); expect(ratio, `${b.key} is this many times lighter`).toBeLessThan(3.6);
        expect(Math.hypot(r[0] - d[0], r[1] - d[1], r[2] - d[2]), `${b.key} has another colour`).toBeLessThan(0.24);
      }
    }
    expect(seen).toBeGreaterThan(100); table.dispose();
  });

  it("where two nets meet the finer one has slid all the way into the coarser one, and that one has not begun to slide", () => {
    // How far a point of a side can lie from the eye while its block is counted at a given distance, measured and not taken from the constant.
    let most = 0; const dice = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
    for (let i = 0; i < 30000; i++) {
      const eye = [0, 1, 2].map(() => dice() * 40 - 20), was = eye.map((v) => v + (dice() - 0.5) * 2 * STEP), block = [0, 1, 2].map(() => Math.floor(dice() * 40 - 20)), point = block.map((b) => b + Math.round(dice()));
      if (Math.hypot(...eye.map((v, k) => v - was[k])) > STEP) continue;
      most = Math.max(most, Math.abs(Math.hypot(...point.map((p, k) => p - eye[k])) - Math.hypot(...block.map((b, k) => b + 0.5 - countedFrom(was[k])))));
    }
    expect(most).toBeGreaterThan(SLACK * 0.75); expect(most).toBeLessThanOrEqual(SLACK);
    for (const [mobile, tier] of [[false, "high"], [false, "medium"], [false, "low"], [true, "high"], [true, "low"]] as const) {
      const r = reachOf({ mobile, tier } as QualityProfile), s = slidesOf(r), name = `${tier} ${mobile}`;
      for (const [from, to] of Object.values(s)) { expect(from, name).toBeGreaterThan(0); expect(to - from, `${name} slides over an arm's length at least`).toBeGreaterThan(0.4); }
      expect(s.fine[1], name).toBeLessThanOrEqual(r.fine - SLACK); expect(s.near[0], name).toBeGreaterThanOrEqual(r.fine + SLACK);
      expect(s.near[1], name).toBeLessThanOrEqual(r.near - SLACK); expect(s.mid[0], name).toBeGreaterThanOrEqual(r.near + SLACK);
      // The coarse nets know nothing of the smallest lumps.
      expect(s.lumps[1], name).toBeLessThanOrEqual(r.near - SLACK); expect(s.mid[1], name).toBeLessThanOrEqual(r.mid + 1.5);
    }
  });

  it("earth, sand, rock and trunks belong to the ground, plants and leaves to their own, and nothing to two", () => {
    for (const b of BLOCKS) {
      const kinds = [MATTER[b.id], LEAVES[b.id], PLANTS[b.id]].filter(Boolean).length; expect(kinds, b.key).toBeLessThan(2);
      if (b.shape === "cube" && ["earth", "sand", "seam"].includes(b.family) && b.key !== "farmland" /* dug by hand */) expect(MATTER[b.id], b.key).toBeGreaterThan(0);
      if (b.family === "leaf") expect(LEAVES[b.id], b.key).toBeGreaterThan(0);
      if (b.shape === "plant") expect(PLANTS[b.id], b.key).toBeGreaterThan(0);
    }
  });

  it("no matter is brighter than the real thing", () => {
    for (const m of MATTERS) for (const c of meanOf(m)) { expect(c, m).toBeGreaterThan(0.005); expect(c, m).toBeLessThan(m === "snow" || m === "snowy_grass" ? 0.9 : 0.68); }
  });

  it("thins a carrot bed leaf by leaf and keeps all four plants, so roots never lose their tops", () => {
    const { count, data, width } = cookbook();
    for (const name of ["carrot_shoot", "carrot_leaves", "carrot_green", "carrot"] as const) {
      const row = ROWS.indexOf(name), ripe = name === "carrot";
      for (let i = 0; i < KINDS; i++) {
        const line = row * KINDS + i, n = count[line], cut = (p: number) => data[(line * width + p * TEXELS) * 4 + 11];
        const crown = (p: number) => { const o = (line * width + p * TEXELS) * 4; return (data[o] > 0 ? 1 : 0) + (data[o + 2] > 0 ? 2 : 0); };
        expect(n).toBeGreaterThan(0);
        expect(completePlants(row, 0, n)).toBe(0);
        let before = 0;
        for (let k = 1; k <= n; k++) {
          const keep = completePlants(row, k, n), kept = Array.from({ length: keep }, (_, p) => p);
          expect(keep).toBeGreaterThanOrEqual(before); expect(keep).toBeLessThanOrEqual(n); before = keep;
          for (let c = 0; c < 4; c++) {
            const own = kept.filter((p) => crown(p) === c), of = (what: number) => own.filter((p) => cut(p) === what).length;
            expect(own.length).toBe(keep / 4);
            expect(of(CUT.lace)).toBeGreaterThanOrEqual(3);
            expect(of(CUT.ball)).toBe(ripe ? 1 : 0);
            // The round root of close by is whole, or not there yet.
            expect([0, ripe ? GORES : 0]).toContain(of(CUT.dome));
          }
        }
        expect(before).toBe(n);
      }
    }
  });

  it("groups every ear with a stem and a leaf and sheds whole stalks with distance", () => {
    const { data, width, count } = cookbook();
    for (const name of ["wheat", "wheat_green"] as const) for (let i = 0; i < KINDS; i++) {
      const row = ROWS.indexOf(name) * KINDS + i;
      expect(count[row]).toBeLessThan(64); // six bits available in the instance
      expect(count[row] % 3).toBe(0);
      for (let j = 0; j < count[row]; j += 3) {
        const cut = (p: number) => data[(row * width + (j + p) * TEXELS) * 4 + 11];
        expect([cut(0), cut(1), cut(2)]).toEqual([CUT.stem, CUT.ear, CUT.blade]);
      }
      for (const clump of [1, 2]) {
        let previous = count[row];
        for (let d = 0; d <= 30; d++) {
          const parts = clumpParts(count[row], d, 15, clump);
          expect(parts % 3).toBe(0);
          expect(parts).toBeLessThanOrEqual(previous);
          previous = parts;
        }
        expect(previous).toBe(0);
      }
    }
  });

  it("every plant has parts, none more than fit, and none leans past the next block", () => {
    const { data, width, count } = cookbook();
    ROWS.forEach((name, k) => { if (name === "none") return; for (let v = 0; v < KINDS; v++) {
      const row = k * KINDS + v, n = count[row]; expect(n, name).toBeGreaterThan(0); expect(n, name).toBeLessThanOrEqual(PARTS);
      for (let i = 0; i < n; i++) { const o = (row * width + i * TEXELS) * 4; const from = data[o + 5], to = data[o + 6], lean = Math.min(from, to) < Math.PI / 2 && Math.max(from, to) > Math.PI / 2 ? 1 : Math.max(Math.abs(Math.sin(from)), Math.abs(Math.sin(to))); expect(Math.hypot(data[o], data[o + 2]) + data[o + 3] * lean, name).toBeLessThan(1.4); expect(data[o + 7], name).toBeGreaterThan(0); }
    } });
  });
});
