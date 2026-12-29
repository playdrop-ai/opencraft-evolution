/**
 * Clumps of leaves in the crowns of Real, asked of their own shaders. Is the light behind them the one that a walk through the leaves would find, does a tree stay as bright as it was,
 * does it get depth where its cards were flat, and does all stay as it was near the eye, on phones and in the wind.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { BOW, Clumps, FROM, FULL, SHARE, SLOW, TOWARD_SKY, WAVES, crossing, towardSun, type Crossing } from "../../src/render/styles/real/ground/clumps";
import { THROUGH } from "../../src/render/styles/real/ground/habit";
import { LAND } from "../../src/render/styles/real/light";
import { Fn, attribute, float, uniform, vec4, type N } from "../../src/render/styles/real/tsl";
import { BIRCHES, FOREST, PEAKS, alive, sky, stand, type Grown, type Look, type Place } from "./foliage-rig";
import { shaderText } from "./shader-text";
import { Stages, type Numbers } from "./stage-run";

type Three = [number, number, number];
const TURN = Math.PI * 2, sum = (list: number[]): number => list.reduce((a, b) => a + b, 0), mean = (list: number[]): number => sum(list) / list.length, middle = (list: number[]): number => [...list].sort((a, b) => a - b)[list.length >> 1];
const dot = (a: ArrayLike<number>, b: ArrayLike<number>, i = 0): number => a[i] * b[0] + a[i + 1] * b[1] + a[i + 2] * b[2], unit = (v: Three): Three => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; }, spread = (list: number[]): number => { const m = mean(list); return Math.sqrt(mean(list.map((x) => (x - m) ** 2))); };
const SUNS: readonly (readonly [string, Three])[] = [["over head", [0, 1, 0]], ["before noon", unit([0.35, 0.82, 0.45])], ["low in the evening", unit([-0.93, 0.21, 0.3])]];
/** Places all over a wood, the same at every run. */
const places = (count: number): Three[] => Array.from({ length: count }, (_, i) => [((i * 0.7548776662) % 1) * 190 - 95, ((i * 0.5698402909) % 1) * 24 + 48, ((i * 0.3819660113) % 1) * 190 - 95]);
/** Turns that each wave has made up to a place: `straight`, `bent` by its slow one, and as the shader has it in a `block`, where the bow goes on straight from the middle. */
type Run = (p: Three) => number[];
const straight: Run = (p) => WAVES.map((w) => dot(w, p)), bent: Run = (p) => WAVES.map((w, i) => dot(w, p) + BOW * Math.sin(TURN * dot(SLOW[i], p)));
const block = (p: Three, corner = p.map(Math.floor)): number[] => { const m = corner.map((x) => x + 0.5), off = p.map((x, k) => x - m[k]); return WAVES.map((w, i) => { const at = TURN * dot(SLOW[i], m); return dot(w, p) + BOW * (Math.sin(at) + Math.cos(at) * TURN * dot(SLOW[i], off)); }); };
/** How thick the leaves stand at a place, against the mean. */
const dense = (p: Three, run: Run): number => sum(run(p).map((t, i) => SHARE[i] * Math.sin(TURN * t)));
const power = (c: Crossing, p: Three, run: Run): number => sum(run(p).map((t, i) => c.sine[i] * Math.sin(TURN * t) + c.cosine[i] * Math.cos(TURN * t)));
const alike = (a: number[], b: number[]): number => { const x = mean(a), y = mean(b); return mean(a.map((v, i) => (v - x) * (b[i] - y))) / (spread(a) * spread(b)); };

/** Runs a colour for every row of numbers in `rows`, which it gets as three attributes at a corner. */
function ask(rows: number[][], colour: (at: N, more: N) => N): Float32Array {
  const m = new THREE.MeshBasicNodeMaterial(), g = new THREE.BufferGeometry(); m.colorNode = Fn(() => colour(attribute("at", "vec3"), attribute("more", "vec3")))();
  g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(rows.length * 3), 3)); g.setAttribute("at", new THREE.Float32BufferAttribute(rows.flatMap((r) => r.slice(0, 3)), 3)); g.setAttribute("more", new THREE.Float32BufferAttribute(rows.flatMap((r) => [r[3] ?? 0, r[4] ?? 0, r[5] ?? 0]), 3));
  const st = new Stages(m, g), v = st.vertex.inputs.length ? st.vertex.geometry(g, 1) : {}, given: Record<string, Numbers> = {}; for (const slot of st.pixel.inputs) given[slot.name] = v[slot.name] ?? new Float32Array(rows.length * slot.size); return st.pixel.run(given, rows.length).color.slice();
}
/** What a crown is told about its clumps at places, for a light from `to`. */
function told(list: Three[], to: Three, strength: number): { sun: number; sky: number; lean: Three; hue: Three }[] {
  const clumps = new Clumps(uniform(new THREE.Vector3(...to))), run = (pick: (c: ReturnType<Clumps["light"]>) => N): Float32Array => ask(list, (at) => vec4(pick(clumps.light(Clumps.wave(at, at.floor()), float(strength))), 1)), light = run((c) => vec4(c.sun, c.sky, 0, 0).xyz), lean = run((c) => c.lean), hue = run((c) => c.hue), three = (a: Float32Array, i: number): Three => [a[i * 4], a[i * 4 + 1], a[i * 4 + 2]];
  return list.map((_, i) => ({ sun: light[i * 4], sky: light[i * 4 + 1], lean: three(lean, i), hue: three(hue, i) }));
}

const GRID = 6;
/** Pixels all over the cards of the crowns in sight, filled in between their corners as a graphics card would do it. */
function pixels(o: Grown): { given: Record<string, Numbers>; count: number; /** Card of a pixel. */ card: number[]; at: Three[] } {
  const columns = o.each / 4 === 9 ? 3 : 2, rows = o.each / 4 / columns, card: number[] = [], from: [number, number][][] = [], point = (k: number): Three => [0, 1, 2].map((x) => o.v.vCrownPlace[k * 3 + x]) as Three;
  for (let i = 0; i < o.count; i++) for (let c = 0; c < 4; c++) {
    const corner = (row: number, column: number): number => i * o.each + (c * rows + row) * columns + column, foot = point(corner(0, 0)); if ([corner(0, columns - 1), corner(rows - 1, 0)].some((k) => Math.hypot(...point(k).map((x, a) => x - foot[a])) < 0.3)) continue;
    for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) {
      const u = (0.16 + (0.68 * x) / (GRID - 1)) * (columns - 1), t = (0.2 + (0.7 * y) / (GRID - 1)) * (rows - 1), u0 = Math.min(columns - 2, Math.floor(u)), t0 = Math.min(rows - 2, Math.floor(t)), p = u - u0, q = t - t0;
      from.push([[corner(t0, u0), (1 - p) * (1 - q)], [corner(t0, u0 + 1), p * (1 - q)], [corner(t0 + 1, u0), (1 - p) * q], [corner(t0 + 1, u0 + 1), p * q]]); card.push(i * 4 + c);
    }
  }
  const between = (v: Float32Array, size: number, k: number, i: number): number => sum(from[i].map(([a, w]) => v[a * size + k] * w)), given: Record<string, Numbers> = {};
  for (const slot of o.st.pixel.inputs) { const v = o.v[slot.name]; given[slot.name] = new (slot.whole ? Uint32Array : Float32Array)(from.length * slot.size).map((_, i) => (v ? between(v, slot.size, i % slot.size, Math.floor(i / slot.size)) : /front/i.test(slot.name) ? 1 : 0)); }
  return { given, count: from.length, card, at: from.map((_, i) => [0, 1, 2].map((k) => between(o.v.vCrownPlace, 3, k, i)) as Three) };
}
const paint = (o: Grown, given: Record<string, Numbers>, count: number): Record<string, Float32Array> => Object.fromEntries(Object.entries(o.st.pixel.run(given, count)).map(([k, v]) => [k, v.slice()]));

const clamp = (x: number): number => Math.min(1, Math.max(0, x)), ramp = (a: number, b: number, x: number): number => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); }, value = (u: unknown): Three => { const v = (u as { value: THREE.Vector3 }).value; return [v.x, v.y, v.z]; };
/** Light that a pixel sends to the eye, put together as `light.ts` does it for leaves, with nothing but the crown itself between it and the sun. */
function lit(p: Record<string, Float32Array>, i: number, at: Three, eye: Three, tree: number): Three {
  const through = THROUGH[tree - 1], L = value(sky.lightDir), sun = value(sky.lightColor), s = value(sky.sunDir), n: Three = [p.realNormal[i * 3], p.realNormal[i * 3 + 1], p.realNormal[i * 3 + 2]], thin = p.realThin[i], side = dot(n, unit([s[0] + 1e-5, 1e-5, s[2] + 1e-5])) * 0.5 + 0.5, look = unit([at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]]);
  const up = clamp(n[1]), passes = thin * Math.max(clamp(-dot(n, L) * 0.7 + 0.35), ramp(-0.1, 0.95, dot(look, L)) * 0.8);
  return [0, 1, 2].map((c) => {
    const wall = value(sky.away)[c] * (1 - side) + value(sky.toward)[c] * side, open = (wall * (1 - up) + value(sky.up)[c] * up) * clamp(n[1] + 1) + value(sky.ground)[c] * LAND[c] * clamp((1 - n[1]) / 2) * (1 - clamp(-n[1]) * 0.35);
    return (p.color[i * 4 + c] / Math.PI) * (sun[c] * p.realRelief[i] * Math.max(dot(n, L), 0) + (sun[c] * through[c] * passes + open * (1 + [0.95, 1.15, 0.5][c] * thin)) * p.realOpen[i]);
  }) as Three;
}
const bright = (c: ArrayLike<number>): number => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
/** Trees that stand around a place, seen from `BACK` metres away. Birches and spruces stand close around the places named after them, too close for clumps to show from there. */
const BACK = 27, across = (ground: Place, yaw: number, pitch: number, phase: number): [Place, Look] => { const turn = (yaw * Math.PI) / 180; return [[ground[0] + Math.sin(turn) * BACK, ground[1], ground[2] + Math.cos(turn) * BACK], { ground, to: 20, yaw, pitch, phase }]; };
/** The crowns in sight from 21 metres on, as they are and as they would be if they had no clumps. `kind`: only this tree, or 0 for all. `toward`: how far a pixel's side of its block faces the sun. `trees`: pixels of oaks, birches and spruces. */
function seen(place: Place, look: Look, kind = 0): { before: Three[]; after: Three[]; card: string[]; toward: number[]; at: Three[]; trees: Three } {
  const s = stand(place, look), eye = s.eye.toArray() as Three, L = value(sky.lightDir), out: ReturnType<typeof seen> = { before: [], after: [], card: [], toward: [], at: [], trees: [0, 0, 0] };
  for (const [m, o] of alive(s, "crowns").entries()) {
    const x = pixels(o); if (!x.count) continue; const after = paint(o, x.given, x.count), before = paint(o, { ...x.given, vCrownBulk: new Float32Array(x.count) }, x.count);
    for (let i = 0; i < x.count; i++) if (after.kept[i]) { const tree = Math.round(Math.abs(x.given.vCrownSide[i * 4 + 3])); if ((kind && tree !== kind) || Math.hypot(...x.at[i].map((p, k) => p - eye[k])) < 21) continue; out.trees[tree - 1]++; out.before.push(lit(before, i, x.at[i], eye, tree)); out.after.push(lit(after, i, x.at[i], eye, tree)); out.card.push(`${m}:${x.card[i]}`); out.toward.push(dot(x.given.vCrownWay, L, i * 4)); out.at.push(x.at[i]); }
  }
  return out;
}
/** How much the light differs on one card, as a share of its mean, over all cards. */
function depth(light: Three[], card: string[]): number { const by = new Map<string, number[]>(); light.forEach((c, i) => { const l = by.get(card[i]); if (l) l.push(bright(c)); else by.set(card[i], [bright(c)]); }); return mean([...by.values()].filter((l) => l.length > GRID).map((l) => spread(l) / mean(l))); }

describe("light among clumps", () => {
  it.each(SUNS)("is what a walk through the leaves would find, with the sun %s", (_, to) => {
    const lost = 1.6, reach = 0.8, rise = 1.15, STEPS = 80, c = crossing({ x: to[0], y: to[1], z: to[2] }, lost, reach, rise);
    const walk = (p: Three, run: Run): number => { let leaf = 0; for (let k = 0; k < STEPS; k++) { const t = ((k + 0.5) / STEPS) * reach; leaf += dense([p[0] + to[0] * t, p[1] + to[1] * t, p[2] + to[2] * t], run) * (reach / STEPS); } return rise * dense(p, run) - lost * leaf; };
    for (const p of places(60)) expect(power(c, p, straight)).toBeCloseTo(walk(p, straight), 3);
    // The waves of a crown are bent, and are taken for straight over the way to the light. That is not the last word, but close to it.
    const some = places(1500); expect(alike(some.map((p) => power(c, p, bent)), some.map((p) => walk(p, bent)))).toBeGreaterThan(0.97);
    // And the shader comes to the same, far from the middle of the world too.
    const used = towardSun({ x: to[0], y: to[1], z: to[2] }), list = [...places(200), ...places(200).map((p): Three => [p[0] + 9000, p[1], p[2] - 7000])], near = told(list, to, 0.7);
    near.forEach((x, i) => { const p = list[i].map(Math.fround) as Three; expect(Math.abs(Math.log(x.sun) - (power(used, p, block) * 0.7 - used.quiet * 0.49))).toBeLessThan(0.02); expect(Math.abs(Math.log(x.sky) - (power(TOWARD_SKY, p, block) * 0.7 - TOWARD_SKY.quiet * 0.49))).toBeLessThan(0.02); });
  });

  it("falls in no rows, and goes on from block to block", () => {
    // Straight waves come round to nearly the same sum after two metres, and again after every two more.
    const some = places(700), here = some.map((p) => dense(p, straight)), now = some.map((p) => dense(p, block)), after = (run: Run, was: number[], by: Three): number => alike(was, some.map((p) => dense([p[0] + by[0], p[1] + by[1], p[2] + by[2]], run)));
    const step: Three = [1.267, -1.504, -0.36], far: Three = [step[0] * 3, step[1] * 3, step[2] * 3]; expect(after(straight, here, step)).toBeGreaterThan(0.98); expect(after(straight, here, far)).toBeGreaterThan(0.9); expect(after(block, now, step)).toBeLessThan(0.75); expect(after(block, now, far)).toBeLessThan(0.5);
    // Over a canopy, whichever way one looks.
    let most = 0; for (let turn = 0; turn < 24; turn++) for (let d = 2.5; d < 7; d += 0.4) most = Math.max(most, after(block, now, [Math.cos((turn * Math.PI) / 24) * d, 0, Math.sin((turn * Math.PI) / 24) * d])); expect(most).toBeLessThan(0.6);
    // Two blocks tell nearly the same of the side that they share, and of what grows a little over it.
    for (const [x, y, z] of places(400)) for (const over of [-0.3, 0, 0.3]) { const c = [x, y, z].map(Math.floor), p: Three = [c[0] + over, y, z], next = block(p, c); block(p, [c[0] - 1, c[1], c[2]]).forEach((t, k) => expect(Math.abs(t - next[k])).toBeLessThan(over ? 0.05 : 0.03)); }
  });

  it.each(SUNS)("takes nothing from a crown as a whole and gives it nothing, with the sun %s", (_, to) => {
    for (const strength of [0.4, 1]) { const all = told(places(6000), to, strength); expect(mean(all.map((x) => x.sun))).toBeCloseTo(1, 1.7); expect(mean(all.map((x) => x.sky))).toBeCloseTo(1, 1.7); for (const c of [0, 1, 2]) { expect(mean(all.map((x) => x.hue[c]))).toBeCloseTo(1, 1.7); expect(mean(all.map((x) => x.lean[c]))).toBeCloseTo(0, 1.7); } }
  });

  it.each(SUNS)("is brighter on the side of a clump that faces the sun, and turns that side toward it, with the sun %s", (_, to) => {
    const all = told(places(4000), to, 1), side = (sign: number): number => mean(all.filter((x) => dot(x.lean, to) * sign > 0.1).map((x) => x.sun)); expect(side(-1)).toBeGreaterThan(side(1) * 1.3);
    // What leans from a clump is its outside: a step along it leads to where fewer leaves stand.
    for (const [i, p] of places(200).entries()) { const l = all[i].lean, d = Math.hypot(...l); if (d > 0.2) expect(dense([p[0] - (l[0] / d) * 0.02, p[1] - (l[1] / d) * 0.02, p[2] - (l[2] / d) * 0.02], bent)).toBeLessThan(dense(p, bent)); }
  });
});

describe("a crown with clumps", () => {
  it.each<[string, Place, Look, number]>([["a forest by day", FOREST, { from: 22, to: 32, yaw: 40, pitch: 20, phase: 0.25 }, 0], ["the same from its other side", FOREST, { from: 22, to: 32, yaw: 220, pitch: 20, phase: 0.25 }, 0], ["a forest in the evening", FOREST, { from: 22, to: 32, yaw: 40, pitch: 20, phase: 0.45 }, 0],
    ["birches", ...across(BIRCHES, 20, 5, 0.2), 2], ["spruces", ...across(PEAKS, 20, 0, 0.2), 3]])("has more depth on every card and is as bright and as green as before: %s", (name, place, look, kind) => {
    const s = seen(place, look, kind), ratio = (keep: (i: number) => boolean): number => mean(s.after.filter((_, i) => keep(i)).map(bright)) / mean(s.before.filter((_, i) => keep(i)).map(bright)), was = depth(s.before, s.card), is = depth(s.after, s.card);
    const each = s.after.map((c, i) => bright(c) / bright(s.before[i])).sort((a, b) => a - b), at = (q: number): number => each[Math.floor(q * (each.length - 1))], report = `${name}: ${s.trees.join(" + ")} pixels, all ${ratio(() => true).toFixed(3)}, sunny ${ratio((i) => s.toward[i] > 0.4).toFixed(3)}, shady ${ratio((i) => s.toward[i] < -0.4).toFixed(3)}, depth ${was.toFixed(3)} to ${is.toFixed(3)}, tenths ${at(0.1).toFixed(2)} ${at(0.9).toFixed(2)}`;
    expect(s.after.length, report).toBeGreaterThan(5000); expect(Math.abs(ratio(() => true) - 1), report).toBeLessThan(0.06); for (const keep of [(i: number) => s.toward[i] > 0.4, (i: number) => s.toward[i] < -0.4]) expect(Math.abs(ratio(keep) - 1), report).toBeLessThan(0.08);
    const colour = (list: Three[]): number[] => { const c = [0, 1, 2].map((k) => mean(list.map((x) => x[k]))); return c.map((x) => x / bright(c)); }, green = colour(s.before); colour(s.after).forEach((x, k) => expect(Math.abs(x / green[k] - 1), report).toBeLessThan(0.03));
    expect(is, report).toBeGreaterThan(was * 1.4); expect(at(0.9) / at(0.1), report).toBeGreaterThan(2); expect(at(0.01), "no clump is a black hole").toBeGreaterThan(0.25); expect(at(0.99), "and none glows").toBeLessThan(2.8);
  });

  it("lets a clump go on from one card to the next", () => {
    const s = seen(FOREST, { from: 22, to: 30, yaw: 40, pitch: 20 }), of = (i: number): number => Math.log(bright(s.after[i]) / bright(s.before[i])), close: number[] = [], apart: number[] = [], cells = new Map<string, number[]>();
    s.at.forEach((p, i) => { const key = p.map((x) => Math.floor(x * 12)).join(), l = cells.get(key); if (l) l.push(i); else cells.set(key, [i]); });
    for (const l of cells.values()) for (let k = 1; k < l.length; k++) if (s.card[l[k]] !== s.card[l[k - 1]]) close.push(Math.abs(of(l[k]) - of(l[k - 1])));
    for (let i = 0; i + 977 < s.at.length; i += 7) apart.push(Math.abs(of(i) - of(i + 977))); expect(close.length).toBeGreaterThan(200); expect(middle(close)).toBeLessThan(middle(apart) * 0.55);
  });

  it("is what it was within ten metres of the eye", () => {
    // A leaf counts by where it is itself, and not by its block.
    const s = stand(FOREST, { from: 8, to: 14, yaw: 40, pitch: 20 }), eye = s.eye.toArray(); let close = 0, begun = 0; for (const o of alive(s, "crowns")) for (let i = 0; i < o.total; i++) { const bulk = o.v.vCrownBulk[i]; if (Math.hypot(...eye.map((x, k) => x - o.v.vCrownPlace[i * 3 + k])) < 10) { close++; expect(bulk).toBeLessThan(0.002); } else if (bulk > 0.01) begun++; }
    expect(close).toBeGreaterThan(500); expect(begun).toBeGreaterThan(500);
    let count = 0; for (const o of alive(stand(FOREST, { to: FROM - 0.05, yaw: 40, pitch: 20 }), "crowns")) {
      for (let i = 0; i < o.total; i++) expect(o.v.vCrownBulk[i]).toBe(0); const x = pixels(o); if (!x.count) continue; count += x.count;
      // Whatever the waves say there, nothing of it comes out.
      const a = paint(o, x.given, x.count), b = paint(o, { ...x.given, vCrownWave: Float32Array.from({ length: x.count * 4 }, (_, i) => Math.sin(i * 12.9898) * 3) }, x.count); for (const what of ["color", "realNormal", "realOpen", "realRelief", "realThin"]) expect(b[what], what).toEqual(a[what]);
    }
    expect(count).toBeGreaterThan(1000);
  });

  it("asks the shadow maps from the same place in a gap as on a clump, under snow too", () => {
    // How far toward the light a leaf asks goes by what it lets through (`light.ts`). Less than all of that way, and leaf cubes would lay their shade on it once more.
    const way = (thin: number): number => ramp(0.12, 0.3, thin) * 1.25; const all = alive(stand(...across(PEAKS, 20, 0, 0.2)), "crowns").map((o) => ({ o, x: pixels(o) })).filter(({ x }) => x.count);
    for (const snow of [0, 0.25, 0.5, 1]) {
      let count = 0, short = 0; for (const { o, x } of all) {
        const given = { ...x.given, vCrownTint: Float32Array.from(x.given.vCrownTint, (v, i) => (i % 4 === 3 ? snow : v)) }, after = paint(o, given, x.count).realThin, before = paint(o, { ...given, vCrownBulk: new Float32Array(x.count) }, x.count).realThin;
        for (let i = 0; i < x.count; i++) { count++; if (way(before[i]) - way(after[i]) > (snow ? 0.3 : 1e-3)) short++; }
      }
      expect(count).toBeGreaterThan(1000); expect(short / count, `with ${snow} of snow`).toBeLessThan(snow === 0.25 ? 0.01 : 1e-9);
    }
  });

  it.each([["where they are there in full", 26, 32], ["where they begin, and cards lose their bulge", 12.5, 20.5]] as const)("carries its clumps along in the wind, and does not move them when one walks, %s", (_, from, to) => {
    const s = stand(FOREST, { from, to, yaw: 40, pitch: 20 }), all = alive(s, "crowns"); expect(all.length).toBeGreaterThan(0); let blown = 0, slid = 0, stronger = 0, count = 0;
    const was = all.map((o) => ({ wave: o.v.vCrownWave, place: o.v.vCrownPlace, bulk: o.v.vCrownBulk })); s.clock.value = 13.7; const later = all.map((o) => o.run()); s.clock.value = 12;
    // A step of a running player between two pictures.
    s.eye.x += 0.06; s.eye.z -= 0.06; const next = all.map((o) => o.run());
    all.forEach((o, m) => { for (let i = 0; i < o.total; i++) { blown = Math.max(blown, Math.abs(later[m].vCrownPlace[i * 3] - was[m].place[i * 3])); stronger = Math.max(stronger, Math.abs(next[m].vCrownBulk[i] - was[m].bulk[i])); count++; for (let k = 0; k < 4; k++) { expect(later[m].vCrownWave[i * 4 + k]).toBe(was[m].wave[i * 4 + k]); slid = Math.max(slid, Math.abs(next[m].vCrownWave[i * 4 + k] - was[m].wave[i * 4 + k])); } } });
    expect(count).toBeGreaterThan(1000); expect(blown).toBeGreaterThan(0.01); expect(slid, "turned by a thirtieth of a wave at the most").toBeLessThan(0.2); expect(stronger).toBeLessThan(0.02);
  });

  it("comes in slowly, and is gone before a clump could flicker", () => {
    // Half a pixel at a metre, on a picture of 1080 lines.
    const half = Math.tan((75 * Math.PI) / 360) / 1080, at = (away: number, facing = 1): number => ask([[away, facing, 1]], (x) => vec4(Clumps.strength(x.x, float(half), x.y, x.z), 0, 0, 1))[0], finest = 1 / Math.max(...WAVES.map((w) => Math.hypot(...w)));
    expect(at(FROM)).toBe(0); expect(at(FULL)).toBeGreaterThan(0.9); expect(at(60)).toBeGreaterThan(0.75); for (let r = 1; r < 200; r++) expect(Math.abs(at(r + 0.1) - at(r))).toBeLessThan(0.012);
    // Seen from the front, and by a card that is all but turned to its edge: where the finest wave comes down to three pixels little of it is left.
    const small = finest / (3 * 2 * half); expect(at(small)).toBeLessThan(0.35); expect(at(small * 0.3, 0.3)).toBeLessThan(0.35); expect(at(57.7, 0.2)).toBeLessThan(0.1);
  });

  it("asks for no picture more than a phone, which goes without clumps", () => {
    const text = (mobile: boolean): string => { const [m] = stand(FOREST, { to: 5, mobile }).crowns.meshes; return shaderText(m.material as THREE.Material, false, m.geometry).fragment; }, reads = (t: string): number => [...t.matchAll(/textureSample\w*|textureLoad/g)].length, desk = text(false), phone = text(true);
    expect(reads(desk)).toBeGreaterThan(1); expect(reads(desk)).toBe(reads(phone)); expect(desk).toMatch(/vCrownWave/); expect(phone).not.toMatch(/vCrownWave|vCrownBulk/);
  });
});
