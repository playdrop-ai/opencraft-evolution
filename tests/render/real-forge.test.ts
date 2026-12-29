/**
 * The head of a pick as forged tool steel, in the Real look: drawn out along its arm, planished to a few shallow marks and ground at its ends. It was crumpled foil: ridges ran in swirls over
 * all of it, and the bar under them changed its height and width with every row of the net. The matter and the mesh run here as they are; only the sum of the light is the rig's.
 */
import * as TSL from "three/tsl";
import { describe, expect, it } from "vitest";
import { wear } from "../../src/actors/draw/wear";
import { itemModel } from "../../src/actors/items";
import { fitting, pickArm } from "../../src/actors/items/forged";
import { buildLook } from "../../src/actors/mesh/build";
import type { Prim } from "../../src/actors/sculpt/prims";
import type { N } from "../../src/render/types";
import { LOW, NOON, held, look, meadow, onScreen, sheet, shown, under, type Seen, type Shown, type V3 } from "./steel-rig";

const { float, vec3, vec4 } = TSL as unknown as Record<string, N>;
const mean = (a: ArrayLike<number>): number => Array.from(a).reduce((s, v) => s + v, 0) / a.length, at = (a: ArrayLike<number>, t: number): number => Array.from(a).sort((x, y) => x - y)[Math.floor(t * (a.length - 1))], spread = (a: ArrayLike<number>): number => { const m = mean(a); return Math.sqrt(mean(Array.from(a, (v) => (v - m) ** 2))); };
const linear = (hex: string): V3 => [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as unknown as V3;
const sunAt = (round: number, high: number): V3 => { const a = (round * Math.PI) / 180, h = (high * Math.PI) / 180; return [Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h)]; };
const DEG = 180 / Math.PI, angle = (a: readonly number[], b: readonly number[]): number => Math.acos(Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / Math.hypot(...a) / Math.hypot(...b))) * DEG;
/** Paint of iron as the hammer left it, and as a stone did. A point of the picture at 1080 lines, in metres of the thing. */
const IRON = linear("#b9bcc2"), HONED = linear("#ececec"), NEAR = 0.00065, WIDE = 120, TALL = 56;

/** The broad side of an arm, square before the eye and laid out along its bend: `z` runs to the right from `z0`, and up is across the arm. */
function arm(z0: number, paint: V3 = IRON, pitch = NEAR): Seen {
  const count = WIDE * TALL, make = (): Float32Array => new Float32Array(count * 3), of = { rest: make(), dx: make(), dy: make(), skin: make(), px: make(), py: make(), view: make(), paint: make() };
  for (let i = 0; i < count; i++) {
    const x = i % WIDE, y = TALL / 2 - Math.floor(i / WIDE), z = z0 + x * pitch, put = (a: Float32Array, v: V3): void => a.set(v, i * 3), long = Math.hypot(1, 3.04 * z);
    put(of.rest, [0.018, 0.4845 - 1.52 * z * z + y * pitch, z]); put(of.dx, [0, (-3.04 * z * pitch) / long, pitch / long]); put(of.dy, [0, -pitch / long, (-3.04 * z * pitch) / long]); put(of.skin, [0, 0, 1]); put(of.px, [pitch, 0, 0]); put(of.py, [0, -pitch, 0]); put(of.view, [(x - WIDE / 2) * pitch, y * pitch, -0.6]); put(of.paint, paint);
  }
  return { count, wide: WIDE, tall: TALL, at: Int32Array.from({ length: count }, (_, i) => i), tri: new Int32Array(count), of, open: new Float32Array(count).fill(1), zoom: new Float32Array(count).fill(1) };
}
/** Numbers of the screen with the sun and the land in it. The land is as blurred as steel of this dullness shows it. */
const LEAN: readonly number[] = [-0.4, -0.2, 0, 0.2, 0.4];
const tones = (v: Shown): Float32Array => Float32Array.from(v.sun, (x, i) => onScreen(x + v.f0[i] * 0.94 * LEAN.reduce((s, d) => s + meadow(v.mirror[i * 3 + 1] + d), 0) / LEAN.length));
/** Means over squares of so many points each way. */
function soft(a: ArrayLike<number>, by: number): Float32Array {
  const pass = (from: ArrayLike<number>, x: number, y: number): Float32Array => Float32Array.from({ length: from.length }, (_, i) => { const c = i % WIDE, r = Math.floor(i / WIDE); let s = 0, n = 0; for (let k = -by; k <= by; k++) { const p = c + k * x, q = r + k * y; if (p >= 0 && p < WIDE && q >= 0 && q < TALL) { s += from[q * WIDE + p]; n++; } } return s / n; }); return pass(pass(a, 1, 0), 0, 1);
}
/** What is left of a picture between the fine hair of a brush and the slow roll of its light: patches from four millimetres to sixteen. `along`: how much of its rise runs along the arm, for each part that runs across. */
function patches(tone: ArrayLike<number>): { size: number; along: number } {
  const fine = soft(tone, 2), slow = soft(tone, 12), left = fine.map((v, i) => v - slow[i]); let x = 0, y = 0; for (let r = 0; r < TALL - 1; r++) for (let c = 0; c < WIDE - 1; c++) { const i = r * WIDE + c; x += (left[i + 1] - left[i]) ** 2; y += (left[i + WIDE] - left[i]) ** 2; } return { size: spread(left), along: x / y };
}
/** Where a light stands whose middle way with the eye is so many degrees off the side, along the arm or across it. */
const off = (degrees: number, along: boolean): V3 => { const t = (2 * degrees) / DEG; return along ? [Math.sin(t), 0, Math.cos(t)] : [0, Math.sin(t), Math.cos(t)]; };

describe("the side of a pick between its eye and its ends", () => {
  it("has bands that run along the arm and no swirls, in the sun and in the shade, and is no even grey", () => {
    // In numbers of the screen: patches were 10 to 16 of them in the sun and 4 to 5 out of it, and ran along the arm as much as across it.
    for (const z0 of [0.06, 0.1, 0.135]) for (const [name, light, most] of [["mirrored", off(0, true), 8.5], ["8 degrees along", off(8, true), 8.5], ["10 degrees across", off(10, false), 8.5], ["high", [0.3, 0.8, 0.52], 3.6], ["behind", [0, 0.5, -1], 3.6]] as const) {
      const s = arm(z0), t = tones(shown(s, under(s, light as V3), NOON)), p = patches(t), range = at(t, 0.95) - at(t, 0.05), said = `${z0} ${name}: patches ${p.size.toFixed(2)}, along ${p.along.toFixed(2)}, range ${range.toFixed(1)}`;
      expect(p.size, said).toBeLessThan(most); expect(p.along, said).toBeLessThan(0.2); expect(range, said).toBeGreaterThan(18); expect(range, said).toBeLessThan(80);
    }
  });
  it("shows no seam where the brush turns from up the haft to out along the arm", () => {
    // From one point to the next, row by row, so that nothing on one side makes up for something on the other. The seam lies between two columns, and is held against all other pairs of them.
    const TURN = 0.0545, s = arm(TURN - 40.5 * NEAR), said: string[] = []; let most = 0;
    for (const [name, light] of [["mirrored", off(0, true)], ["8 degrees along", off(8, true)], ["10 degrees across", off(10, false)], ["behind", [0, 0.5, -1]]] as const) {
      const t = tones(shown(s, under(s, light as V3), NOON)), step = (c: number): number => mean(Array.from({ length: TALL }, (_, r) => Math.abs(t[r * WIDE + c + 1] - t[r * WIDE + c]))), rest = Array.from({ length: WIDE - 1 }, (_, c) => c).filter((c) => c > 70).map(step), by = step(40) / mean(rest); most = Math.max(most, by); said.push(`${name} ${step(40).toFixed(2)} against ${mean(rest).toFixed(2)}`);
    }
    expect(s.of.rest[40 * 3 + 2]).toBeLessThan(TURN); expect(s.of.rest[41 * 3 + 2]).toBeGreaterThan(TURN); expect(most, said.join(", ")).toBeLessThan(1.5);
  });
  it("has the dark of the forge in its grooves on iron alone: gold, copper and ground steel have none", () => {
    // How far the lightness of the matter itself goes up and down between two points across the brush, as a share of all of it.
    const uneven = (paint: V3): number => { const s = arm(0.1, paint), { color } = under(s, off(0, true), 0), l = Array.from({ length: s.count }, (_, i) => 0.3 * color[i * 3] + 0.55 * color[i * 3 + 1] + 0.15 * color[i * 3 + 2]); return mean(l.slice(WIDE).map((v, i) => Math.abs(v - l[i]))) / mean(l); }, iron = uneven(IRON);
    for (const [name, paint] of [["gold", linear("#f0c332")], ["copper", linear("#cf7449")], ["ground", HONED]] as const) expect(uneven(paint), `${name} ${uneven(paint).toFixed(3)}, iron ${iron.toFixed(3)}`).toBeLessThan(0.4 * iron);
  });
  it("leans by half of what it did, in a cave as well", () => {
    for (const z0 of [0.06, 0.1, 0.135]) { const s = arm(z0), { normal } = under(s, off(0, true), 0), lean = Array.from({ length: s.count }, (_, i) => Math.acos(Math.min(1, normal[i * 3 + 2])) * DEG), said = `${z0}: ${at(lean, 0.5).toFixed(2)} ${at(lean, 0.95).toFixed(2)}`; expect(at(lean, 0.95), said).toBeLessThan(2.8); expect(at(lean, 0.5), said).toBeGreaterThan(0.5); }
  });
  it("carries a few marks of the hammer, each shallow, none where a stone has been and none from far off", () => {
    // Nothing but a mark leans the steel along the arm by much.
    const along = (s: Seen): number[] => { const { normal } = under(s, off(0, true), 0); return Array.from({ length: s.count }, (_, i) => Math.abs(Math.asin(normal[i * 3])) * DEG); }, share = (a: number[]): number => mean(a.map((v) => +(v > 0.45)));
    const all = [0.06, 0.1, 0.135].flatMap((z) => along(arm(z))), said = `${(share(all) * 100).toFixed(1)}% up to ${Math.max(...all).toFixed(2)}`; expect(share(all), said).toBeGreaterThan(0.05); expect(share(all), said).toBeLessThan(0.3); expect(Math.max(...all), said).toBeGreaterThan(1.1); expect(Math.max(...all), said).toBeLessThan(2.2);
    expect(Math.max(...along(arm(0.1, HONED))), "ground").toBeLessThan(1.1);
    // A point of the picture is 7 mm wide there, and the sheet runs on past the end of the arm and far above and below it.
    const far = arm(0.06, IRON, 0.007), seen = along(far).filter((_, i) => i % WIDE < 20 && Math.abs(TALL / 2 - Math.floor(i / WIDE)) < 6); expect(seen.length).toBe(220); expect(share(seen), "far").toBeLessThan(0.01);
  });
});

describe("the bar that it is made of", () => {
  /** Draws one part of a head. `kinks`: how far each row of a strip looks off the middle of the rows before and after it, in degrees, but for the last `ends` of them. */
  function drawn(part: Prim, ROWS: number, ends: number): { kinks: number[]; corners: number; triangles: number } {
    const to: number[][] = [], kinks: number[] = []; let triangles = 0; part.exact!({ vertex: (_x: number, _y: number, _z: number, a: number, b: number, c: number) => to.push([a, b, c]) - 1, tri: () => { triangles++; } } as never, 0.01);
    for (let strip = 0; strip < 4; strip++) { const n = (i: number): number[] => { const v = to[(strip * ROWS + i) * 2].map((x, k) => x + to[(strip * ROWS + i) * 2 + 1][k]), l = Math.hypot(...v); return v.map((x) => x / l); }; for (let i = 1; i < ROWS - 1 - ends; i++) kinks.push(angle(n(i), n(i - 1).map((v, k) => v + n(i + 1)[k]))); }
    return { kinks, corners: to.length, triangles };
  }
  it("runs on from row to row, and has as many corners as it had", () => {
    // An arm runs out into a point or an edge, where its last rows turn. Its sides were off by 1.2 degrees on the whole and by up to 2.9.
    for (const way of [1, -1] as const) for (const worn of [false, true]) { const { kinks, corners, triangles } = drawn(pickArm(way, 1, worn), 23, 4), said = `${way} ${worn ? "edges" : "sides"}: ${mean(kinks).toFixed(2)} up to ${Math.max(...kinks).toFixed(2)}`; expect(mean(kinks), said).toBeLessThan(0.45); expect(Math.max(...kinks), said).toBeLessThan(1.2); expect(corners, said).toBe(worn ? 184 : 192); expect(triangles, said).toBe(worn ? 176 : 182); }
  });
  it("runs on through the eye as well, that the arms grow out of", () => {
    // It swells round the haft and narrows to both sides of it alike, and that takes a turn at every row. What one side turns and the other does not is no shape. With a height and a width of
    // its own for each row, its sides were off by 1.6 degrees on the whole and by up to 4.2.
    for (const worn of [false, true]) {
      const { kinks, corners } = drawn(fitting("eye", 1, worn, 0.483), 17, 0), own = kinks.map((k, i) => { const row = i % 15; return Math.abs(k - kinks[i - row + 14 - row]); }), said = `${worn ? "edges" : "sides"}: ${mean(kinks).toFixed(2)} up to ${Math.max(...kinks).toFixed(2)}, unlike by ${mean(own).toFixed(2)} up to ${Math.max(...own).toFixed(2)}`;
      expect(kinks.length).toBe(60); expect(mean(kinks), said).toBeLessThan(1); expect(Math.max(...kinks), said).toBeLessThan(2.8); expect(mean(own), said).toBeLessThan(0.2); expect(Math.max(...own), said).toBeLessThan(0.6); expect(corners, said).toBe(worn ? 136 : 152);
    }
  });
  it("still flashes at its sharpened ends as the sun goes round, and is satin between them", async () => {
    const s = look(await held("iron_pickaxe"), 6), z = Array.from({ length: s.count }, (_, i) => Math.abs(s.of.rest[i * 3 + 2])), of = (g: Float32Array, from: number, to: number): number => mean(Array.from(g).filter((_, i) => z[i] > from && z[i] < to).map((v) => +(v > 1)));
    for (const [high, power, least] of [[52, NOON, 0.04], [17, LOW, 0.12]] as const) { let tip = 0, side = 0; for (let round = 0; round < 360; round += 15) { const { glint } = shown(s, under(s, sunAt(round, high)), power); tip = Math.max(tip, of(glint, 0.18, 1)); side = Math.max(side, of(glint, 0.055, 0.16)); } const said = `${high}: ends ${(tip * 100).toFixed(1)}%, sides ${(side * 100).toFixed(1)}%`; expect(tip, said).toBeGreaterThan(least); expect(side, said).toBeLessThan(0.03); }
  });
});

describe("the way of the brush", () => {
  const ask = sheet({ at: 3, dx: 3, dy: 3 }, (h) => { const w = wear({ at: h.at, dx: h.dx, dy: h.dy, bow: float(0), iron: float(1), timber: float(0), leather: float(0), color: vec3(...HONED), rough: float(0.38), metal: float(0.85), open: float(1) }); return [vec4(w.along, 0, 1)]; });
  /** Every triangle of the parts of a tool called so: where its middle is, how it looks and how it is brushed, all in the rest pose. */
  function brushes(key: string, names: readonly string[]): { at: number[]; n: number[]; way: number[] }[] {
    const { sculpt } = itemModel(key), m = buildLook({ ...sculpt, groups: sculpt.groups.filter((g) => names.includes(g.name) && g.looks?.includes("real")) }, "real", 0).solid, all: { at: number[]; n: number[]; e: number[]; f: number[] }[] = [];
    for (let t = 0; t < m.index.length; t += 3) {
      const c = [0, 1, 2].map((k) => [0, 1, 2].map((j) => m.position[m.index[t + k] * 3 + j])), a = c[1].map((v, j) => v - c[0][j]), b = c[2].map((v, j) => v - c[0][j]), n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...n), g = Math.hypot(...a); if (l < 1e-9 || g < 1e-6) continue;
      const u = n.map((v) => v / l), e = a.map((v) => v / g); all.push({ at: [0, 1, 2].map((j) => (c[0][j] + c[1][j] + c[2][j]) / 3), n: u, e, f: [u[1] * e[2] - u[2] * e[1], u[2] * e[0] - u[0] * e[2], u[0] * e[1] - u[1] * e[0]] });
    }
    const flat = (of: (x: (typeof all)[number]) => number[]): Float32Array => Float32Array.from(all.flatMap(of)), [o] = ask({ at: flat((x) => x.at), dx: flat((x) => x.e.map((v) => v * NEAR)), dy: flat((x) => x.f.map((v) => v * NEAR)) }, all.length); return all.map((x, i) => ({ at: x.at, n: x.n, way: x.e.map((v, k) => v * o[i * 4] + x.f[k] * o[i * 4 + 1]) }));
  }
  /** Degrees between two ways that have no front and no back, as they lie on a side that looks along `n`. */
  const apart = (way: readonly number[], to: readonly number[], n: readonly number[]): number => { const d = to[0] * n[0] + to[1] * n[1] + to[2] * n[2], a = angle(way, to.map((v, k) => v - n[k] * d)); return Math.min(a, 180 - a); };
  it("goes down all of the plate of a hoe, over its ridge as well", () => {
    // The flanks of the ridge were taken for an arm and brushed straight outward: a patch with its light across that of the plate round it.
    const TIP = 14 / DEG, plate = brushes("iron_hoe", ["head"]).filter((x) => Math.abs(x.n[1] * Math.sin(TIP) - x.n[2] * Math.cos(TIP)) > 0.6), ridge = plate.filter((x) => Math.abs(x.at[0]) < 0.03); expect(plate.length).toBeGreaterThan(200); expect(ridge.length).toBeGreaterThan(60);
    for (const x of plate) expect(apart(x.way, [0, 1, 0], x.n), `${x.at.map((v) => v.toFixed(3))} looks ${x.n.map((v) => v.toFixed(2))}`).toBeLessThan(1);
  });
  it("follows the bend of a pick and of an axe out to their ends, on every side of them", () => {
    for (const [key, names, least] of [["iron_pickaxe", ["head", "worn"], 300], ["iron_axe", ["head", "worn"], 80]] as const) {
      // The chisel ends in a face that looks the way the arm runs, and there is no way out along that.
      const sides = brushes(key, names).filter(({ at: [, , z], n }) => Math.abs(z) > 0.07 && (n[2] - 3.04 * z * n[1]) ** 2 / (1 + (3.04 * z) ** 2) < 0.7); expect(sides.length, key).toBeGreaterThan(least);
      for (const x of sides) expect(apart(x.way, [0, -3.04 * x.at[2], 1], x.n), `${key} ${x.at.map((v) => v.toFixed(3))} looks ${x.n.map((v) => v.toFixed(2))}`).toBeLessThan(1);
    }
  });
});
