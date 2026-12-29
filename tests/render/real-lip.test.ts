/** Where turf ends at an edge (`lipAt` and `underLip` in `ground/tone.ts`): how far it hangs over the earth, what light it leaves there, and that its blades keep to the same line. */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { BASE, alike, blockRig, mean, type Seen, type Side, type V3 } from "./block-rig";
import { FOREST, PLAIN, alive, noise as land, stand } from "./foliage-rig";
import type { Stages } from "./stage-run";

vi.stubGlobal("document", { baseURI: "http://localhost/" });
const FROM = 98, WIDE = 28, Z = 110, COLS = 6, ROWS = 40, HIGH: V3 = [0.1, 0.85, 0.52], LOW: V3 = [0.1, 0.1, 0.99];
let rig: Awaited<ReturnType<typeof blockRig>>, stages: Stages;
beforeAll(async () => { rig = await blockRig(); stages = rig.stages(); }, 120_000);

const clamp = (v: number): number => Math.min(1, Math.max(0, v)), ease = (a: number, b: number, x: number): number => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };
/** `lipAt` in plain numbers, read from the picture itself as a card reads it. */
function lip(x: number, z: number): number {
  const { data, width: n } = land.image as { data: Uint8Array; width: number }, u = (x * 0.31 + 0.17) * n - 0.5, v = (z * 0.31 + 0.17) * n - 0.5, i = Math.floor(u), j = Math.floor(v), at = (a: number, b: number): number => data[((((b % n) + n) % n) * n + (((a % n) + n) % n)) * 4] / 255, f = u - i, g = v - j;
  return ease(0.3, 0.68, (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g);
}
/** The front of a long step, in columns from its top down. `foot`: what the ground before it is where that lies just one block lower, 0 where there is none. `at`: where in a block its columns are. */
function columns(block: number, sun: V3, foot: (i: number) => number = () => 0, at = (c: number): number => (c + 0.5) / COLS): Seen[][] {
  const all = rig.build(Array.from({ length: WIDE }, (_, i) => [[FROM + i, BASE + 1, Z, block], [FROM + i, BASE, Z, BLOCK.dirt], ...(foot(i) ? [[FROM + i, BASE, Z + 1, foot(i)]] : [])] as [number, number, number, number][]).flat()), of = new Map<number, Side>(all.filter((o) => o.face === 4 && o.y === BASE + 1).map((o) => [o.x, o]));
  const got = rig.ask(stages, Array.from({ length: WIDE * COLS * ROWS }, (_, i) => { const c = Math.floor(i / ROWS); return { side: of.get(FROM + Math.floor(c / COLS))!, s: at(c % COLS), r: 1 - ((i % ROWS) + 0.5) / ROWS }; }), sun); return Array.from({ length: WIDE * COLS }, (_, c) => got.slice(c * ROWS, (c + 1) * ROWS));
}
const green = (p: Seen): boolean => p.color[1] > p.color[0];
/** Rows from the top down to where the last turf ends, and what lies from `a` to `b` metres below that. */
const ends = (c: Seen[]): number => c.reduce((n, p, i) => (green(p) ? i + 1 : n), 0), below = (all: Seen[][], a: number, b: number, of: (p: Seen) => number): number => mean(all.flatMap((c) => { const e = ends(c); return c.filter((_, i) => (i - e) / ROWS >= a && (i - e) / ROWS < b).map(of); }));

describe("a lip of turf", () => {
  it("hangs deep in one place and is worn off in the next, in the same places as the noise that its blades ask", () => {
    for (const bank of [false, true]) {
      const all = columns(BLOCK.grass_block, HIGH, bank ? () => BLOCK.dirt : undefined), deep = all.map((c) => ends(c) / ROWS), sorted = [...deep].sort((a, b) => a - b), at = (k: number): number => sorted[Math.floor((sorted.length - 1) * k)], own = all.map((c) => lip(c[0].place[0], c[0].place[2])), what = `bank ${bank}: ${[0, 0.1, 0.5, 0.9, 1].map((k) => at(k).toFixed(2)).join(" ")}, alike ${alike(deep, own).toFixed(2)}`;
      expect(at(0.1), what).toBeLessThan(at(0.5) * 0.7); expect(at(0.9), what).toBeGreaterThan(at(0.5) * 1.35); expect(at(1), what).toBeLessThan(0.95); expect(alike(deep, own), what).toBeGreaterThan(0.4);
    }
  }, 60_000);

  it("grows on down a low step to the same turf at its foot, with gaps in it, and leaves its earth to every other step", () => {
    const shares = (foot?: () => number): number[] => columns(BLOCK.grass_block, HIGH, foot).map((c) => mean(c.map((p) => +(green(p) && p.color[2] < p.color[1])))), over = shares(() => BLOCK.grass_block), dug = shares(() => BLOCK.dirt), snowy = shares(() => BLOCK.snowy_grass), cliff = shares(), gaps = mean(over.map((v) => +(v < 0.4)));
    const what = `turf ${mean(over).toFixed(3)} with ${gaps.toFixed(3)} gaps, earth ${mean(dug).toFixed(3)}, snow ${mean(snowy).toFixed(3)}, cliff ${mean(cliff).toFixed(3)}`;
    expect(mean(over), what).toBeGreaterThan(0.5); expect(mean(over), what).toBeLessThan(0.78); expect(gaps, what).toBeGreaterThan(0.1); expect(mean(dug), what).toBeLessThan(0.42); expect(mean(snowy), what).toBeLessThan(0.42); expect(mean(cliff), what).toBeLessThan(mean(dug));
  }, 60_000);

  it("shows no border between blocks where the turf at the foot ends", () => {
    // Two columns a millimetre apart, one on each side of a border.
    const all = columns(BLOCK.grass_block, HIGH, (i) => (i % 4 < 2 ? BLOCK.grass_block : BLOCK.dirt), (c) => (c === 0 ? 0.0005 : c === COLS - 1 ? 0.9995 : c / (COLS - 1))), apart = (a: Seen[], b: Seen[]): number => mean(a.map((p, i) => Math.abs(p.color[1] - b[i].color[1]) / (p.color[1] + b[i].color[1])));
    const borders = Array.from({ length: WIDE - 1 }, (_, i) => apart(all[i * COLS + COLS - 1], all[(i + 1) * COLS])), across = Array.from({ length: WIDE }, (_, i) => apart(all[i * COLS], all[i * COLS + COLS - 1])), what = `${Math.max(...borders).toFixed(4)} at a border, ${mean(across).toFixed(4)} across a block`;
    expect(Math.max(...borders), what).toBeLessThan(0.02); expect(mean(across), what).toBeGreaterThan(0.03);
  }, 60_000);

  it("keeps sky and sun off the earth right below it, and leaves the foot of the wall as it was", () => {
    const all = columns(BLOCK.grass_block, HIGH), light = (p: Seen): number => p.relief, open = (p: Seen): number => p.open, tone = (p: Seen): number => p.color[1], near = [light, open, tone].map((f) => below(all, 0.02, 0.08, f)), foot = [light, open, tone].map((f) => mean(all.flatMap((c) => c.slice(-5).map(f)))), what = `${near.map((v) => v.toFixed(3)).join(" ")} | ${foot.map((v) => v.toFixed(3)).join(" ")}`;
    expect(near[0], what).toBeLessThan(0.72); expect(near[1], what).toBeLessThan(foot[1] - 0.12); expect(near[2], what).toBeLessThan(foot[2] * 0.85); expect(foot[0], what).toBeGreaterThan(0.97); expect(foot[1], what).toBeGreaterThan(0.9);
    // Nothing goes dark all at once from one row to the next, or it would be a painted line.
    const steps = all.flatMap((c) => { const e = ends(c); return c.slice(e + 1).map((p, i) => Math.abs(p.relief - c[e + i].relief)); }).sort((a, b) => a - b); expect(steps[Math.floor(steps.length * 0.99)]).toBeLessThan(0.3);
  }, 60_000);

  it("throws a shade that goes with the sun: far down from a high one, none from one that stands low before the wall", () => {
    const shaded = (sun: V3): number => mean(columns(BLOCK.grass_block, sun).map((c) => c.slice(ends(c)).filter((p) => p.relief < 0.85).length / ROWS)), [high, low] = [HIGH, LOW].map(shaded), what = `${high.toFixed(3)} ${low.toFixed(3)} m`; expect(high, what).toBeGreaterThan(0.06); expect(high, what).toBeLessThan(0.4); expect(low, what).toBeLessThan(0.01);
  }, 60_000);

  it("is known to nothing but living turf: bare earth, stone, and earth under needles or snow keep all their light", () => {
    for (const block of [BLOCK.dirt, BLOCK.stone, BLOCK.forest_floor, BLOCK.snowy_grass]) for (const c of columns(block, HIGH)) for (const p of c) expect(p.relief).toBe(1);
  }, 60_000);

  it("has its blades where its earth says: long and many in a mat, short, few and high up in a gap", () => {
    const mats: number[] = [], gaps: number[] = []; let blades = 0, most = 0;
    for (const [place, yaw] of [[FOREST, 40], [PLAIN, 160]] as const) for (const o of alive(stand(place, { to: 8, yaw, pitch: -20 }), "meadow")) {
      const p = o.g.getAttribute("position"), words = o.g.getAttribute("skinA").array, feet = Array.from({ length: o.each }, (_, k) => k).filter((k) => p.getY(k) === 0 && p.getX(k) < 0);
      for (let i = 0; i < o.count; i++) { const face = (words[i * 4] >>> 18) & 7; if (face === 2 || face === 3) continue; for (const k of feet) { const at = o.at(i * o.each + k), deep = ((words[i * 4] >>> 10) & 255) + 1 - at[1], m = lip(at[0], at[2]); blades++; most = Math.max(most, deep); if (m > 0.8) mats.push(deep); else if (m < 0.2) gaps.push(deep); } }
    }
    const what = `${blades} blades, ${mats.length} at ${mean(mats).toFixed(3)} m, ${gaps.length} at ${mean(gaps).toFixed(3)} m, none below ${most.toFixed(3)} m`; expect(most, what).toBeGreaterThan(0.6); expect(most, what).toBeLessThan(0.8); expect(mats.length, what).toBeGreaterThan(200); expect(gaps.length, what).toBeGreaterThan(200); expect(mean(mats), what).toBeGreaterThan(mean(gaps) * 1.8);
  }, 60_000);
});
