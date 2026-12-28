/** Real: worn blocks far out, soft shadow edges, stones in groups, a camp on phone water, and a switch that shows what arrives. */
import { describe, expect, it } from "vitest";
import * as THREE from "three/webgpu";
import { makeState, type WorldView } from "../../src/contract";
import { BLOCK, BLOCKS } from "../../src/content/blocks";
import { V_DIMMED } from "../../src/world/variants";
import { LampWatch, LightsOnWater, lampAt } from "../../src/render/core/camps";
import { Compositor } from "../../src/render/core/compositor";
import { profileFor } from "../../src/render/core/quality";
import { stonesOf } from "../../src/render/styles/real/bits";
import { COLUMNS, SLOTS, buildLooks } from "../../src/render/styles/real/looks";
import { RIM_SPAN } from "../../src/render/styles/real/rim-reach";
import { GRID, REACH, reachFor } from "../../src/render/styles/real/rims";
import { seedOf } from "../../src/render/styles/real/shadows";
import { shaderText } from "./shader-text";

describe("Real's worn edges", () => {
  it("reach thirty metres on a desktop and stay inside the table that says which plain faces are left out", () => {
    expect(reachFor(profileFor("high", false))[0]).toBeGreaterThanOrEqual(30);
    for (const [ground, trunks, fine] of Object.values(REACH)) { expect(Math.max(ground, trunks)).toBeLessThanOrEqual(RIM_SPAN / 2 - 1); expect(fine).toBeLessThan(ground / 2); }
  });
  it("hand a fine sheet over to a coarse one without a gap: its rows have slid onto those of the coarse one", () => {
    for (const { rows, rest, far } of Object.values(GRID)) {
      expect(rest).toHaveLength(rows.length); expect(far.length).toBeLessThan(rows.length);
      expect([...new Set(rest)]).toEqual(far); expect([rest[0], rest[rest.length - 1]]).toEqual([0, 1]);
      for (let i = 1; i < rest.length; i++) expect(rest[i]).toBeGreaterThanOrEqual(rest[i - 1]);
    }
  });
});

describe("Real's shadow edges", () => {
  it("are looked up evenly all over the disc, so no pattern is left", () => {
    for (const count of [9, 16]) {
      const at = Array.from({ length: count }, (_, i) => seedOf(i, count)), mean = (k: 0 | 1): number => at.reduce((s, p) => s + p[k], 0) / count;
      expect(Math.hypot(mean(0), mean(1))).toBeLessThan(0.1);
      for (const [x, y] of at) expect(Math.hypot(x, y)).toBeLessThan(1);
      // Half of the looks lie in the inner half of the disc's area.
      expect(at.filter(([x, y]) => x * x + y * y < 0.5).length / count).toBeCloseTo(0.5, 0);
      for (let i = 0; i < count; i++) for (let j = 0; j < i; j++) expect(Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1])).toBeGreaterThan(0.9 / Math.sqrt(count));
    }
  });
});

describe("Real's stones", () => {
  it("lie in groups of at least three sizes, the large ones sunk in", () => {
    let seed = 1; const r = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 40; i++) {
      const g = stonesOf(0.06 + r() * 0.08, r), large = g[0].size, middle = g.filter((s) => s.size < large * 0.65 && s.size > large * 0.35), grit = g.filter((s) => s.size <= large * 0.3);
      expect(middle.length).toBeGreaterThanOrEqual(2); expect(grit.length).toBeGreaterThanOrEqual(3); expect(g).toHaveLength(1 + middle.length + grit.length);
      expect(g[0].sunk).toBeGreaterThan(0.3); for (const s of middle) { expect(s.sunk).toBeGreaterThan(0.1); expect(s.away).toBeGreaterThan(large); }
    }
  });
});

/** Where the share of moss stands in a row of numbers. */
const MOSS = 11;
describe("Real's moss", () => {
  it("leaves the red bands of a cairn free, and grows less on banded rock than on the green one", () => {
    const { numbers } = buildLooks(), data = numbers.image.data as Float32Array, width = numbers.image.width * 4, moss = (id: number): number => data[(id * SLOTS.length) * width + MOSS];
    expect(width).toBe(COLUMNS * 4); expect(moss(BLOCK.red_sandstone)).toBeLessThan(0.2); expect(moss(BLOCK.stone)).toBeGreaterThan(moss(BLOCK.red_sandstone) * 3);
  });
});

describe("the lamps a phone knows of", () => {
  const lamp = makeState(BLOCK.lantern), glow = BLOCKS[BLOCK.lantern].glow, lamps = new Map([["40,42,8", lamp], ["43,42,9", lamp], ["41,42,12", lamp]]);
  const world = (lit = lamps): WorldView => ({
    get: (x: number, y: number, z: number) => lit.get(`${x},${y},${z}`) ?? 0, top: () => 41, isLoaded: () => true,
    light: (x: number, y: number, z: number) => { let far = 99; for (const k of lit.keys()) { const [a, b, c] = k.split(",").map(Number); far = Math.min(far, Math.abs(a - x) + Math.abs(b - y) + Math.abs(c - z)); } return glow.reduce((w, g) => (w << 4) | Math.max(0, g - far), 0); },
  }) as unknown as WorldView;
  const round = (w: LampWatch, of: WorldView): LampWatch => { for (let i = 0; i < 150; i++) w.step(of, 8, 8); return w; };
  it("are found by their light, each once, and forgotten when they go", () => {
    const w = round(new LampWatch(80), world()); expect(w.lamps.map((l) => Math.floor(l.x)).sort()).toEqual([40, 41, 43]);
    const v = w.version; round(w, world()); expect(w.version).toBe(v);
    round(w, world(new Map())); expect(w.lamps).toEqual([]); expect(w.version).toBeGreaterThan(v);
  });
  it("burn: one that was put out is none", () => {
    expect(lampAt(0, 0, 0, lamp)).not.toBeNull(); expect(lampAt(0, 0, 0, makeState(BLOCK.lantern, V_DIMMED))).toBeNull(); expect(lampAt(0, 0, 0, makeState(BLOCK.stone))).toBeNull();
  });
  it("lay one road on the water before a player who looks at the camp", () => {
    const w = round(new LampWatch(80), world()), l = new LightsOnWater();
    for (let i = 0; i < 40; i++) l.update(w.lamps, w.version, { x: 8, y: 43, z: 9 }, -Math.PI / 2, world(), 0.1);
    expect(l.spots.filter((s) => s.w > 0.1)).toHaveLength(1);
  });
});

describe("the wall that turns when the style changes", () => {
  it("knows which style arrives, and keeps what it knew when nobody says", () => {
    const c = new Compositor(), kind = (c as unknown as { kind: { value: number } }).kind, t = new THREE.Texture();
    c.set(t, null, 0.5, "toon"); expect(kind.value).toBe(2); c.set(t, null, 1); expect(kind.value).toBe(2); c.set(t, null, 0.5, "real"); expect(kind.value).toBe(3);
    for (const webgl of [true, false]) expect(shaderText((c.warmObject().object as THREE.Mesh).material as THREE.Material, webgl, false).reads(kind)).toBe(true);
    c.dispose();
  });
});
