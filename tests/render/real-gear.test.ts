/**
 * What is held before the eye in the Real look, as an art director found it wanting: hammered iron that broke the sun into marble, a hard line beside the eye of a pick, planks of a
 * shield with the mud of a haft on them, a grip like a worm, and grey green crumb. The matter runs here as it is; only the sum of the light is the rig's.
 */
import * as TSL from "three/tsl";
import { describe, expect, it } from "vitest";
import { wear, brushed, sunned } from "../../src/actors/draw/wear";
import { itemModel } from "../../src/actors/items";
import { haftGirth, hide } from "../../src/actors/items/forged";
import { BOARD, FOOD, scored } from "../../src/actors/items/grown";
import { buildLook } from "../../src/actors/mesh/build";
import { SUBSTANCES } from "../../src/actors/sculpt/model";
import type { N } from "../../src/render/types";
import { LOW, NOON, held, look, onScreen, sheet, shown, under, type Seen, type V3 } from "./steel-rig";

const { float, int, vec2, vec3, vec4 } = TSL as unknown as Record<string, N>;
const mean = (a: ArrayLike<number>): number => Array.from(a).reduce((s, v) => s + v, 0) / a.length, at = (a: ArrayLike<number>, t: number): number => Array.from(a).sort((x, y) => x - y)[Math.floor(t * (a.length - 1))];
const linear = (hex: string): V3 => [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as unknown as V3;
const light = (r: number, g: number, b: number): number => 0.3 * r + 0.55 * g + 0.15 * b;
const sunAt = (round: number, high: number): V3 => { const a = (round * Math.PI) / 180, h = (high * Math.PI) / 180; return [Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h)]; };
/** Paint of iron as the hammer left it, and as a stone did. A point of the picture at 1080 lines, in metres of the thing. */
const IRON = linear("#b9bcc2"), HONED = linear("#ececec"), NEAR = 0.00065;

/** One flat piece, brushed along X, that looks at the eye along Z. */
const piece = sheet({ light: 3, paint: 3, dull: 1 }, (h) => {
  const n = vec3(0, 0, 1), to = h.light.normalize().toVar() as N, b = brushed(n, vec2(1, 0), { across: vec3(1, 0, 0), down: vec3(0), det: float(1) }, float(1), to, float(1)), s = sunned({ normal: n, turnX: vec3(0), turnY: vec3(0), side: b.side, sound: b.sound, toLight: to, color: h.paint, paint: h.paint, rough: h.dull, metal: float(1), day: float(1), much: float(1) });
  return [vec4(s.glint, s.keep, s.rough, 1)];
});
/** What the flats of a piece send to an eye right above it, for a light whose middle way with the eye is so many degrees off along the brush or across it. */
const flats = (degrees: readonly number[], paint: V3, dull: number, along: boolean): number[] => {
  const n = degrees.length, all = (v: readonly number[]): Float32Array => Float32Array.from({ length: n * v.length }, (_, i) => v[i % v.length]), ways = degrees.flatMap((d) => { const t = (2 * d * Math.PI) / 180; return along ? [Math.sin(t), 0, Math.cos(t)] : [0, Math.sin(t), Math.cos(t)]; });
  const [a] = piece({ light: Float32Array.from(ways), paint: all(paint), dull: all([dull]), v_positionView: all([0, 0, -1]) }, n); return degrees.map((_, i) => a[i * 4]);
};
/** A level side of a pick as the picture shows it, square before the eye: `z` runs to the left and `y` up. `z0` is where its right border lies. */
function side(z0: number, y0: number, wide: number, tall: number, paint: V3): Seen {
  const count = wide * tall, make = (): Float32Array => new Float32Array(count * 3), of = { rest: make(), dx: make(), dy: make(), skin: make(), px: make(), py: make(), view: make(), paint: make() };
  for (let i = 0; i < count; i++) {
    const x = (i % wide) - wide / 2, y = tall / 2 - Math.floor(i / wide), put = (a: Float32Array, v: V3): void => a.set(v, i * 3);
    put(of.rest, [0.018, y0 + y * NEAR, z0 - (i % wide) * NEAR]); put(of.dx, [0, 0, -NEAR]); put(of.dy, [0, -NEAR, 0]); put(of.skin, [0, 0, 1]); put(of.px, [NEAR, 0, 0]); put(of.py, [0, -NEAR, 0]); put(of.view, [x * NEAR, y * NEAR, -0.6]); put(of.paint, paint);
  }
  return { count, wide, tall, at: Int32Array.from({ length: count }, (_, i) => i), tri: new Int32Array(count), of, open: new Float32Array(count).fill(1), zoom: new Float32Array(count).fill(1) };
}

describe("iron that a hammer has left, in the sun", () => {
  it("has a soft light that a dent of four degrees leans and does not switch off, and a ground blade keeps its narrow one", () => {
    for (const dull of [0.56, 0.6, 0.66]) {
      const [on, off] = flats([0, 4], IRON, dull, true), [a, b] = flats([0, 4], IRON, dull, false), said = `${dull}: ${on.toFixed(3)} to ${off.toFixed(3)} along, ${a.toFixed(3)} to ${b.toFixed(3)} across`;
      expect(on / off, said).toBeLessThan(1.6); expect(a / b, said).toBeLessThan(1.6); expect(on, said).toBeGreaterThan(0.05);
      // It is still a light and no even grey: at twenty degrees next to nothing of it is left.
      expect(flats([20], IRON, dull, true)[0], said).toBeLessThan(0.25 * on);
    }
    const [on, off] = flats([0, 4], HONED, 0.56, true); expect(on / off).toBeGreaterThan(2.5); expect(on).toBeGreaterThan(0.8);
  });
  it("has no line where the brush turns from up the haft to out along the arm", () => {
    // Two points to either side of the place where it turns, over both arms and forty centimetres of iron. This is the sum of the light. `real-forge.test.ts` looks at what is drawn there, row by row.
    const HALF = 2, WIDE = 24, TALL = 220, turn = 0.0545, steps: string[] = []; let most = 0;
    for (const [round, high, power] of [[180, 20, LOW], [180, 45, NOON], [150, 35, NOON], [205, 25, LOW], [240, 52, NOON]] as const) {
      const sums = [0, 0];
      for (const y of [0.4, 0.55]) for (const way of [1, -1]) {
        const s = side(way * turn + (WIDE / 2 - 0.5) * NEAR, y, WIDE, TALL, IRON), l = under(s, sunAt(round, high)), v = shown(s, l, power).sun;
        for (let i = 0; i < s.count; i++) { const z = Math.abs(s.of.rest[i * 3 + 2]) - turn; if (Math.abs(z) < HALF * NEAR) sums[+(z > 0)] += v[i]; }
      }
      const step = Math.abs(sums[1] - sums[0]) / Math.max(...sums); most = Math.max(most, step); steps.push(`${round}/${high} ${(step * 100).toFixed(1)}%`);
    }
    expect(most, steps.join(", ")).toBeLessThan(0.1);
  });
  it("shows soft hammer marks and no marble, and is still far lighter in the sun than turned away from it", () => {
    // Seven centimetres by four of the broad side of an arm, with the sun at noon so many degrees off the place where it would be mirrored, along the brush or across it. A level sky lies in
    // it too. Numbers of the screen from the darkest twentieth to the lightest: they were 83 to 128, and the light itself went up and down eightfold from dent to dent.
    const s = side(0.147, 0.463, 110, 60, IRON), seen = (off: number, along: boolean): { range: number; mid: number; light: number; rough: number } => {
      const t = (2 * off * Math.PI) / 180, l = under(s, along ? [Math.sin(t), 0, Math.cos(t)] : [0, Math.sin(t), Math.cos(t)]), v = shown(s, l, NOON), tone = Float32Array.from(v.sun, (x, i) => onScreen(x + v.f0[i] * 0.94 * 0.2)); return { range: at(tone, 0.95) - at(tone, 0.05), mid: at(tone, 0.5), light: at(v.sun, 0.95) / at(v.sun, 0.05), rough: at(l.rough, 0.95) - at(l.rough, 0.05) };
    };
    for (const along of [true, false]) {
      for (const off of [0, 5, 10]) { const o = seen(off, along), said = `${along ? "along" : "across"} ${off}: ${JSON.stringify(o)}`; expect(o.range, said).toBeLessThan(65); expect(o.range, said).toBeGreaterThan(20); expect(o.light, said).toBeLessThan(3.2);
        // Half of what tells a dent from a ridge is left, or iron is plastic. All of it was 0.16.
        expect(o.rough, said).toBeGreaterThan(0.05); expect(o.rough, said).toBeLessThan(0.1); }
      expect(seen(0, along).mid).toBeGreaterThan(1.5 * seen(22, along).mid);
    }
  });
  it("flashes where a stone has begun to polish an arm", async () => {
    // The outer end of it at noon, over all sides that the sun may come from. As dull as the rest of the arm it was light grey there and no more.
    const s = look(await held("iron_pickaxe"), 6, (_x, _y, z) => Math.abs(z) > 0.18); let best = 0; for (let round = 0; round < 360; round += 30) best = Math.max(best, mean(Array.from(shown(s, under(s, sunAt(round, 52)), NOON).glint, (v) => +(v > 1)))); expect(best).toBeGreaterThan(0.02);
  });
  it("is as dull as it was for lamps, in a cave and at night", () => {
    const of = sheet({ much: 1, day: 1, dull: 1 }, (h) => { const n = vec3(0, 0, 1), s = sunned({ normal: n, turnX: vec3(0), turnY: vec3(0), side: vec3(0, 1, 0), sound: float(1), toLight: vec3(0, 0.6, 0.8), color: vec3(...IRON), paint: vec3(...IRON), rough: h.dull, metal: float(1), day: h.day, much: h.much }); return [vec4(s.rough, s.keep, s.glint, 1)]; }), dull = Float32Array.of(0.46, 0.55, 0.62);
    const ask = (much: number, day: number): number[][] => { const [a] = of({ much: new Float32Array(3).fill(much), day: new Float32Array(3).fill(day), dull, v_positionView: Float32Array.from({ length: 9 }, (_, i) => (i % 3 === 2 ? -1 : 0)) }, 3); return [0, 1, 2].map((k) => [0, 1, 2].map((i) => a[i * 4 + k])); };
    for (const day of [0, 1]) expect(ask(0, day)).toEqual([[...dull], [1, 1, 1], [0, 0, 0]]); expect(ask(1, 0)[0]).toEqual([...dull]);
  });
});

describe("a strip of leather", () => {
  it("is darker where the next turn covers it, and no black groove", () => {
    // The same place on the handle, down in the overlap and up on the lip.
    const LIES = 0.0003, LAPS = 0.0015, girth = haftGirth(-0.17 - 0.0185, 0.528), paint = hide("#6a3f2b", -0.112, girth, 0.0158) as (x: number, y: number, z: number) => string, sum = (hex: string): number => [1, 3, 5].reduce((s, i) => s + parseInt(hex.slice(i, i + 2), 16), 0), ratios: number[] = [];
    for (let i = 0; i < 300; i++) { const y = -0.1 + (i / 300) * 0.2, t = i * 2.4, [a, b] = girth(y), on = (off: number): number => sum(paint(Math.sin(t) * (a + off), y, Math.cos(t) * (b + off))); ratios.push(on(LIES) / on(LIES + LAPS)); }
    const said = `${at(ratios, 0.05).toFixed(2)} ${mean(ratios).toFixed(2)} ${at(ratios, 0.95).toFixed(2)}`; expect(at(ratios, 0.05), said).toBeGreaterThan(0.42); expect(at(ratios, 0.95), said).toBeLessThan(0.7);
  });
});

const WOOD = SUBSTANCES.findIndex((x) => x.id === "wood");
describe("planks of a shield", () => {
  it("say what they are to Real alone, and no haft says so", () => {
    for (const detail of [0, 1, 2] as const) {
      const said = (key: string): Set<number> => { const { finish } = buildLook(itemModel(key).sculpt, "real", detail).solid, out = new Set<number>(); for (let i = 0; i < finish.length; i += 4) if (finish[i] === WOOD) out.add(finish[i + 1]); return out; }, rest = buildLook(itemModel("shield").sculpt, "real", detail).solid.finish;
      expect([...said("shield")], `${detail}`).toEqual([BOARD]); for (const key of ["iron_pickaxe", "torch", "bow"]) expect([...said(key)], key).toEqual([255]);
      for (let i = 0; i < rest.length; i += 4) if (rest[i] !== WOOD) expect(rest[i + 1]).toBe(255);
    }
    expect(Object.values(FOOD)).not.toContain(BOARD);
  });
  it("are the planks they were in all else: the same skin in Real, and no word of it to the other looks", () => {
    const { sculpt } = itemModel("shield"), planks = sculpt.groups.filter((g) => g.name.startsWith("plank")), of = (look: string): typeof planks => planks.filter((g) => g.looks?.includes(look as never)); expect(of("real").length).toBe(3); expect(of("toon").length).toBe(3); expect(of("pixel").length).toBe(0);
    of("real").forEach((g, i) => { const o = of("toon")[i]; expect([g.name, g.color, g.sub]).toEqual([o.name, o.color, o.sub]); expect(g.add[0].min).toEqual(o.add[0].min); expect(g.add[0].max).toEqual(o.add[0].max); });
    // Toon has a drawing of a shield and does not ask these planks for their skin. Without it, it does, and 255 is what all wood says that is no board.
    for (const detail of [0, 1, 2] as const) { const { finish } = buildLook({ ...sculpt, icon: undefined }, "toon", detail).solid, told = new Set<number>(); for (let i = 0; i < finish.length; i += 4) if (finish[i] === WOOD) told.add(finish[i + 1]); expect([...told], `toon ${detail}`).toEqual([255]); }
    for (const look of ["pixel", "voxel", "toon"] as const) for (const detail of [0, 1, 2] as const) {
      // As one group for all looks, which is what they were.
      const now = buildLook(sculpt, look, detail).solid, was = buildLook({ ...sculpt, groups: sculpt.groups.flatMap((g) => (!g.name.startsWith("plank") ? [g] : g.looks!.includes("real") ? [] : [{ ...g, looks: undefined }])) }, look, detail).solid;
      expect(now.position, `${look} ${detail}`).toEqual(was.position); expect(now.paint).toEqual(was.paint); expect(now.finish).toEqual(was.finish); expect(now.index).toEqual(was.index);
    }
    const real = buildLook(sculpt, "real", 0).solid, plain = buildLook({ ...sculpt, groups: sculpt.groups.filter((g) => !g.name.startsWith("plank") || !g.looks!.includes("real")).map((g) => (g.name.startsWith("plank") ? { ...g, looks: undefined } : g)) }, "real", 0).solid; expect(real.position).toEqual(plain.position); expect(real.normal).toEqual(plain.normal); expect(real.paint).toEqual(plain.paint); expect(real.index).toEqual(plain.index);
  });
  it("carry no mud of a foot down where a haft would stand on the ground, and a haft still does", () => {
    const wood = sheet({ at: 3, dx: 3, dy: 3, kind: 1 }, (h) => { const w = wear({ at: h.at, dx: h.dx, dy: h.dy, bow: float(0), iron: float(0), timber: float(1), leather: float(0), food: int(0), kind: int(h.kind.add(0.5)), color: vec3(...linear("#84592f")), rough: float(0.76), metal: float(0), open: float(1) }); return [vec4(w.color, w.rough)]; });
    /** The back of a plank from `y` up: how dark its darkest tenth is against its middle, and how light it is. */
    const back = (x: number, y: number, kind: number): { spots: number; mean: number } => { const S = 80, n = S * S, a = new Float32Array(n * 3), dx = new Float32Array(n * 3), dy = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a.set([x + (i % S) * NEAR, y + Math.floor(i / S) * NEAR, 0.007], i * 3); dx[i * 3] = NEAR; dy[i * 3 + 1] = NEAR; } const [c] = wood({ at: a, dx, dy, kind: new Float32Array(n).fill(kind) }, n), l = Array.from({ length: n }, (_, i) => light(c[i * 4], c[i * 4 + 1], c[i * 4 + 2])); return { spots: at(l, 0.1) / at(l, 0.5), mean: mean(l) }; };
    for (const x of [-0.13, 0.01, 0.1]) {
      const low = back(x, -0.26, BOARD), high = back(x, 0.24, BOARD), mud = back(x, -0.26, 255), said = `${x}: low ${low.spots.toFixed(2)} ${low.mean.toFixed(3)}, high ${high.spots.toFixed(2)} ${high.mean.toFixed(3)}, as a haft ${mud.spots.toFixed(2)} ${mud.mean.toFixed(3)}`;
      expect(low.mean / high.mean, said).toBeGreaterThan(0.88); expect(low.mean / high.mean, said).toBeLessThan(1.14); expect(Math.abs(low.spots - high.spots), said).toBeLessThan(0.1); expect(mud.mean, said).toBeLessThan(0.93 * low.mean);
      // Up there nothing changes, to the last digit.
      expect(high).toEqual(back(x, 0.24, 255));
    }
  });
});

describe("the crumb of bread", () => {
  it("is warm where the lip shades it, as light is that has gone from crumb to crumb, and never olive under a blue sky", () => {
    const loaf = sheet({ at: 3, dx: 3, dy: 3 }, (h) => { const w = wear({ at: h.at, dx: h.dx, dy: h.dy, bow: float(0), iron: float(0), timber: float(0), leather: float(0), food: int(FOOD.crust), kind: int(FOOD.crust), color: vec3(...linear("#94582a")), rough: float(0.72), metal: float(0), open: float(1) }); return [vec4(w.color, w.rough)]; });
    const S = 90, n = S * S, a = new Float32Array(n * 3), dx = new Float32Array(n * 3), dy = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a.set([-0.028 + (i % S) * NEAR, 0.093, -0.03 + Math.floor(i / S) * NEAR], i * 3); dx[i * 3] = NEAR; dy[i * 3 + 2] = NEAR; } const [c] = loaf({ at: a, dx, dy }, n);
    const those = (from: number, to: number): V3 => { const on = Array.from({ length: n }, (_, i) => i).filter((i) => { const { q, deep } = scored(a[i * 3], a[i * 3 + 2]); return deep > 0.75 && q > from && q < to; }); expect(on.length).toBeGreaterThan(120); return [0, 1, 2].map((k) => mean(on.map((i) => c[i * 4 + k]))) as unknown as V3; };
    const shade = those(-0.92, -0.72), open = those(-0.4, -0.1), said = `${shade.map((v) => v.toFixed(3))} | ${open.map((v) => v.toFixed(3))}`;
    expect(shade[1] / shade[0], said).toBeLessThan(0.94 * (open[1] / open[0])); expect(shade[2] / shade[1], said).toBeLessThan(0.97 * (open[2] / open[1]));
    // A clear sky at noon, seen from the shade: with grey shade on it more green than red came back.
    const sky: V3 = [0.55, 0.75, 1]; expect(shade[0] * sky[0], said).toBeGreaterThan(1.02 * shade[1] * sky[1]);
    expect(light(...shade), said).toBeLessThan(0.95 * light(...open)); expect(light(...shade), said).toBeGreaterThan(0.7 * light(...open));
  });
});
