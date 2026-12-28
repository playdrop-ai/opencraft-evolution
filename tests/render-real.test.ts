import { describe, expect, it } from "vitest";
import { HEIGHT, makeState, type WorldView } from "../src/contract";
import { BLOCK, BLOCKS } from "../src/content/blocks";
import { lightAtGround, skyIrradiance, solveSkyRows, SKY_ROWS, SKY_WIDTH } from "../src/render/styles/real/atmosphere";
import { buildLooks, COLUMNS, ROWS } from "../src/render/styles/real/looks";
import { Occupancy, SPAN } from "../src/render/styles/real/occupancy";
import { RECIPE_NAMES } from "../src/render/styles/real/recipes";

/** A small world held in a map: enough for what the light tracer asks. */
class Cells {
  private readonly cells = new Map<string, number>();
  private readonly key = (x: number, y: number, z: number): string => `${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`;
  put(x: number, y: number, z: number, block: string | 0): void { this.cells.set(this.key(x, y, z), block === 0 ? 0 : makeState(BLOCK[block])); }
  fill(a: number[], b: number[], block: string | 0): void { for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) for (let x = a[0]; x <= b[0]; x++) this.put(x, y, z, block); }
  get = (x: number, y: number, z: number): number => this.cells.get(this.key(x, y, z)) ?? 0;
  view = { get: this.get, light: () => 0xf000, isLoaded: () => true, top: () => HEIGHT - 1 } as unknown as WorldView;
}
function room(): Cells {
  const w = new Cells(); w.fill([-6, 40, -6], [6, 50, 6], "stone"); w.fill([-5, 41, -5], [5, 49, 5], 0); return w;
}
function loaded(w: Cells, x = 0, z = 0): Occupancy { const o = new Occupancy(); for (let i = 0; i < 40; i++) o.follow(w.view, x, z, 8); return o; }
const ball = (i: number, n: number): [number, number, number] => { const y = 1 - ((i + 0.5) / n) * 2, r = Math.sqrt(1 - y * y), a = i * 2.399963; return [Math.cos(a) * r, y, Math.sin(a) * r]; };

describe("real style: air and sun", () => {
  it("reddens and dims a low sun", () => {
    const noon = lightAtGround(1), low = lightAtGround(0.04);
    expect(noon[1]).toBeGreaterThan(low[1]);
    expect(low[0] / low[2]).toBeGreaterThan((noon[0] / noon[2]) * 2);
  });
  it("lights the ground with a blue sky by day and almost nothing at night", () => {
    const day = new Float32Array(SKY_WIDTH * SKY_ROWS * 4), night = new Float32Array(SKY_WIDTH * SKY_ROWS * 4);
    solveSkyRows(day, 0.8, 0, SKY_ROWS); solveSkyRows(night, -0.6, 0, SKY_ROWS);
    const d = skyIrradiance(day, 0.8).up, n = skyIrradiance(night, -0.6).up;
    expect(d[2]).toBeGreaterThan(d[0]);
    expect(n[1]).toBeLessThan(d[1] * 0.001);
    expect(d.every(Number.isFinite)).toBe(true);
  });
});

describe("real style: surface tables", () => {
  const { numbers, mean } = buildLooks(), data = numbers.image.data as ArrayLike<number>;
  it("gives every side of every block a recipe that exists and finite numbers", () => {
    for (let row = 0; row < ROWS; row++) {
      const at = row * COLUMNS * 4, layer = data[at];
      expect(Number.isInteger(layer) && layer >= 0 && layer < RECIPE_NAMES.length, `row ${row}`).toBe(true);
      for (let i = 0; i < COLUMNS * 4; i++) expect(Number.isFinite(data[at + i])).toBe(true);
    }
  });
  it("never reflects more light than arrives, so bounces die out", () => {
    for (let row = 0; row < ROWS; row++) for (let c = 0; c < 3; c++) { expect(mean[row * 8 + c]).toBeGreaterThanOrEqual(0); expect(mean[row * 8 + c]).toBeLessThan(0.95); }
  });
  it("covers every block", () => { expect(mean.length).toBe(BLOCKS.length * 3 * 8); });
});

describe("real style: rays through the blocks", () => {
  it("lets no ray out of a sealed room", () => {
    const o = loaded(room());
    for (let i = 0; i < 4000; i++) expect(o.march(0.31, 45.2, -0.47, ...ball(i, 4000), 52), `ray ${i}`).not.toBeNull();
  });
  it("lets light in through a hole in the roof, and only there", () => {
    const w = room(); w.put(0, 50, 0, 0); const o = loaded(w);
    expect(o.march(0.5, 45, 0.5, 0, 1, 0, 60)).toBeNull();
    let out = 0; for (let i = 0; i < 4000; i++) if (!o.march(0.5, 45, 0.5, ...ball(i, 4000), 52)) out++;
    expect(out).toBeGreaterThan(0); expect(out).toBeLessThan(60);
  });
  it("finds the same first block as testing the ray against every block", () => {
    const w = new Cells(), solid: number[][] = []; let seed = 7; const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 1500; i++) { const c = [Math.floor(rnd() * 30) - 15, 35 + Math.floor(rnd() * 30), Math.floor(rnd() * 30) - 15]; if (Math.max(Math.abs(c[0]), Math.abs(c[1] - 50), Math.abs(c[2])) > 1) { w.put(c[0], c[1], c[2], "stone"); solid.push(c); } }
    const o = loaded(w), from = [0.52, 50.47, 0.51]; let hits = 0;
    for (let i = 0; i < 1500; i++) {
      const d = ball(i, 1500), hit = o.march(from[0], from[1], from[2], ...d, 24); let exact = Infinity;
      for (const c of solid) {
        let near = 0, far = Infinity;
        for (let k = 0; k < 3; k++) { const a = (c[k] - from[k]) / d[k], b = (c[k] + 1 - from[k]) / d[k]; near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b)); }
        // Grazing an edge by less than a hair may go either way.
        if (far - near > 1e-6 && near < exact) exact = near;
      }
      if (exact > 23.99) { expect(hit === null || hit.t > 23.9, `ray ${i}`).toBe(true); continue; }
      hits++; expect(hit, `ray ${i}`).not.toBeNull(); expect(Math.abs(hit!.t - exact), `ray ${i}`).toBeLessThan(1e-4);
    }
    expect(hits).toBeGreaterThan(500);
  });
  it("forgets what lay behind once the window has wrapped around", () => {
    const w = room(), o = loaded(w), far = SPAN;
    expect(o.idAt(6, 45, 0)).not.toBe(0);
    for (let i = 0; i < 60; i++) o.follow(w.view, far, 0, 8);
    expect(o.idAt(far + 6, 45, 0)).toBe(0);
  });
  it("notices a block dug or placed without being told", () => {
    const w = room(), o = loaded(w), seen: string[] = []; o.takeRanges();
    w.put(3, 41, 2, "stone"); w.put(0, 50, 0, 0);
    for (let f = 0; f < 4; f++) o.findEdits(w.view, 0, 45, 0, f, (x, y, z) => seen.push(`${x},${y},${z}`));
    expect(seen.sort()).toEqual(["0,50,0", "3,41,2"]);
    expect(o.takeRanges().length).toBeGreaterThan(0);
  });
  it("keeps track of lamps", () => {
    const w = room(); w.put(2, 47, 2, "torch"); const o = loaded(w);
    expect(o.nearestLamps(0, 45, 0, 16)).toHaveLength(1);
    w.put(2, 47, 2, 0); for (let f = 0; f < 2; f++) o.findEdits(w.view, 0, 45, 0, f, () => undefined);
    expect(o.nearestLamps(0, 45, 0, 16)).toHaveLength(0);
  });
});
