/**
 * The soft edges of lamp shadows in Real: how soon a few pictures agree on them, on surfaces and in the air, against the numbers by chance that aimed the rays before.
 * All light here comes from the shaders of the game, run on the processor.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { LAMP_CORE } from "../../src/render/styles/real/bounce";
import { ROUND, lotAt, surfaceLots } from "../../src/render/styles/real/even";
import { FALL, HALO, INNER } from "../../src/render/styles/real/mist";
import type { Lamp } from "../../src/render/styles/real/occupancy";
import { dot, float, fract, hash33, int, length, max, min, uniform, uvec3, vec3, vec4, type N } from "../../src/render/styles/real/tsl";
import { V_DOOR_TOP, V_OPEN, V_WALL } from "../../src/world/variants";
import { ask, rays } from "./fire-rig";
import { Boxes, MIDNIGHT, Rig, type Asked } from "./light-rig";
import { shaderText } from "./shader-text";

type P3 = readonly [number, number, number];
const Y = 70, UP: P3 = [0, 1, 0], EYE: P3 = [0.5, Y + 1.7, 5.5];
const mean = (all: readonly number[]): number => all.reduce((s, v) => s + v, 0) / all.length, rms = (all: readonly number[]): number => Math.sqrt(mean(all.map((v) => v * v)));
const part = (v: number): number => v - Math.floor(v), list = <T>(n: number, of: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => of(i));
/** What the shader gives the pixel at x, y in a picture. */
const lots = (at: readonly P3[]): number[][] => { const given = new Float32Array(at.length * 4); at.forEach((p, i) => given.set(p, i * 4)); const out = ask(at.length, [given], (p) => vec4(lotAt(p.xy, p.z), 1)); return at.map((_, i) => [...out.subarray(i * 4, i * 4 + 3)]); };
/** The number a pixel had before, `pixelNoise` as light.ts hands it on. */
const chance = (x: number, y: number, frame: number): number => { const s = frame * 5.588238; return part(52.9829189 * part((x + s) * 0.06711056 + (y + s) * 0.00583715)); };

/** Two rooms in the rock with an open doorway between them. The eye is in the large one, and a torch hangs in the small one, on the wall across from it. */
const rooms = (): Boxes => { const w = new Boxes(110).fill([-3, Y, 0], [3, Y + 3, 6], 0).fill([-1, Y, -5], [1, Y + 2, -2], 0).fill([0, Y, -1], [0, Y + 1, -1], 0); w.put(0, Y + 1, -5, "torch", V_WALL | 2); return w; };
/** A wide room with a torch high on its west wall. */
const hall = (w = new Boxes(110)): Boxes => { w.fill([-5, Y, -5], [5, Y + 4, 5], 0); w.put(-5, Y + 2, 0, "torch", V_WALL); return w; };
const rig = (w: Boxes): Rig => { const r = new Rig(w, EYE, MIDNIGHT).run(10); r.volume.share.value = 1; return r; };
const only = (r: Rig): Lamp => { const all = r.volume.occupancy.nearestLamps(...EYE, 4); expect(all).toHaveLength(1); return all[0]; };
/** The way from a place to a lamp, from where its ray starts, and the red light of the lamp there without the angle and without a shadow. */
const toward = (l: Lamp, p: P3, n: P3): { cos: number; full: number } => { const to = [l.x, l.y, l.z].map((c, k) => c - p[k] - n[k] * 0.03), far2 = to[0] ** 2 + to[1] ** 2 + to[2] ** 2, reach2 = (1 + 15 * Math.max(l.r, l.g, l.b) ** (1 / 2.2)) ** 2; return { cos: (to[0] * n[0] + to[1] * n[1] + to[2] * n[2]) / Math.sqrt(far2), full: (LAMP_CORE * l.r * Math.max(0, 1 - far2 / reach2)) / (far2 + 1) }; };

type Look = (l: Lamp, all: readonly { p: P3; n: P3; a: number; b?: number }[]) => number[];
/** How much of its lamp a place sees in one look, 0 to about 1. `now` by two even numbers, `before` by the one that was mixed until nothing of its evenness was left. */
function looks(r: Rig): { now: Look; before: Look } {
  const { tracer, relight } = r.volume as unknown as { tracer: { seek: (...a: N[]) => N }; relight: { places: N } };
  const even = r.ask((p, n) => { const sum = vec3(0).toVar(); r.volume.lamps(p.xyz, n.xyz, float(0), float(0.5), vec3(0), (dir, light) => { sum.addAssign(light.mul(max(dot(n.xyz, dir), 0))); }, vec3(p.w, n.w, 0.5)); return vec4(sum, 1); });
  const mixed = r.ask((p, n) => {
    const at = p.xyz.add(n.xyz.mul(0.03)).toVar(), mid = relight.places.element(int(0)).xyz.sub(at).toVar();
    const to = mid.add(hash33(uvec3(fract(p.w.mul(vec3(1, 7.13, 13.7))).mul(65535))).sub(0.5).mul(min(length(mid).mul(0.25), 0.3))).toVar(), far = length(to).toVar(), dir = to.div(far).toVar();
    return vec4(tracer.seek(at, dir, far.sub(0.5).max(0).toVar(), float(0.5), vec4(mid, far).toVar()).w.oneMinus().mul(max(dot(n.xyz, dir), 0)), 0, 0, 1);
  });
  const asked = (all: Parameters<Look>[1]): Asked[] => all.map(({ p, n, a, b = 0 }) => ({ p, n, w: a, v: b }));
  return {
    now: (l, all) => even(...asked(all)).map((c, i) => { const { cos, full } = toward(l, all[i].p, all[i].n); return c[0] / full / cos; }),
    before: (l, all) => mixed(...asked(all)).map((c, i) => c[0] / toward(l, all[i].p, all[i].n).cos),
  };
}

describe("the numbers", () => {
  /** The widest gap between numbers on a round from 0 to 1. */
  const widest = (all: readonly number[]): number => { const s = [...all].sort((a, b) => a - b); return s.reduce((most, v, i) => Math.max(most, i ? v - s[i - 1] : v + 1 - s[s.length - 1]), 0); };
  it("lie about equally far apart in any three by three pixels, and in any sixteen pictures of one pixel", () => {
    for (const [x, y] of [[0.5, 0.5], [711.5, 402.5], [1918.5, 1077.5]]) {
      for (const turn of [0, 13, 63]) { const all = lots(list(9, (i): P3 => [x + (i % 3), y + Math.floor(i / 3), turn])); for (const k of [0, 1]) expect(widest(all.map((l) => l[k])), `number ${k} around ${x} ${y} in picture ${turn}`).toBeLessThan(0.14); }
      // Also where the count of the pictures starts over.
      for (const from of [0, 11, 40, 56]) { const all = lots(list(16, (i): P3 => [x, y, (from + i) % ROUND])); for (const k of [0, 1, 2]) expect(widest(all.map((l) => l[k])), `number ${k} at ${x} ${y} from picture ${from}`).toBeLessThan(0.115); }
    }
  });
  it("are those of the pixel in a picture, and come from the one that is brought along where there is none", () => {
    const turn = uniform(0), m = new THREE.MeshBasicNodeMaterial(); m.colorNode = surfaceLots(turn, float(0.5)); const text = shaderText(m, false, false);
    expect(text.fragment).toMatch(/fragCoord\.xy \+ vec2<f32>\( 0\.0 \)/); expect(text.reads(turn)).toBe(true);
    const out = ask(2, [Float32Array.of(0.5, 0, 0, 0, 0.3, 0, 0, 0)], (p) => vec4(surfaceLots(float(9), p.x), 1)); for (const k of [0, 1, 2]) expect(out[k]).toBeCloseTo(0.5, 5); expect(out[5]).toBeCloseTo(0.3, 5);
  });
});

it("sixteen pictures agree on the edge of a shadow at least twice as well as by chance, and it is as light as before", () => {
  const doors = rig(rooms()), wide = rig(hall()), eyes = new Map([[doors, looks(doors)], [wide, looks(wide)]]), leaf = (w: Boxes): void => { w.put(0, Y, -1, "oak_door", 3 | V_OPEN); w.put(0, Y + 1, -1, "oak_door", 3 | V_OPEN | V_DOOR_TOP); };
  // Each line runs from one side of an edge to the other: on the floor, or through the air on a card that faces the lamp.
  const edges: { told: string; r: Rig; set?: (w: Boxes) => void; a: P3; b: P3; n: P3 }[] = [
    { told: "left side of a doorway", r: doors, a: [-0.9, Y, 2], b: [0.4, Y, 2], n: UP },
    { told: "right side, farther off", r: doors, a: [0.8, Y, 4], b: [2.2, Y, 4], n: UP },
    { told: "lintel", r: doors, a: [0.5, Y + 1.5, 4], b: [0.5, Y + 3, 4], n: [0, 0, -1] },
    { told: "leaf of an open door", r: doors, set: leaf, a: [0.4, Y, 2], b: [1.8, Y, 2], n: UP },
    { told: "top of a block", r: wide, set: (w) => { hall(w).put(0, Y, 0, "stone"); }, a: [2.5, Y, 0.5], b: [5.5, Y, 0.5], n: UP },
    { told: "top of a wall, aslant", r: wide, set: (w) => { hall(w).fill([-5, Y, 2], [5, Y, 2], "stone"); }, a: [-1, Y, 3.2], b: [-1, Y, 5.6], n: UP },
    { told: "under a block, steep", r: wide, set: (w) => { hall(w).put(-4, Y + 1, 0, "stone"); }, a: [-4.6, Y, 0.8], b: [-3.2, Y, 0.8], n: UP },
  ];
  // A small sample of the old random distribution biases the reference at grazing
  // edges. Integrate it more densely than the new two-dimensional sequence.
  const N = 48, TRUE = 377, CHANCES = 2048, all = { now: [] as number[], before: [] as number[] }, told: string[] = [];
  edges.forEach(({ told: name, r, set, a, b, n }, row) => {
    if (set) { r.edit(set).run(3); r.volume.share.value = 1; }
    const l = only(r), { now, before } = eyes.get(r)!, long = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), at = (t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    // The middle of the flame alone says where the edge is. The places lie within 30 cm of it.
    const hard = now(l, list(129, (i) => ({ p: at(i / 128), n, a: 0.5, b: 0.5 }))).map((v) => v > 0.5), edge = hard.findIndex((v, i) => i > 0 && v !== hard[i - 1]); expect(edge, `${name}: an edge`).toBeGreaterThan(0);
    const places = list(N, (i) => at((edge - 0.5) / 128 + (((i + 0.5) / N - 0.5) * 0.6) / long)), split = (v: readonly number[], each: number): number[][] => places.map((_, i) => v.slice(i * each, (i + 1) * each));
    const truth = split(now(l, places.flatMap((p) => list(TRUE, (k) => ({ p, n, a: (k + 0.5) / TRUE, b: part((k * 89 + 0.5) / TRUE) })))), TRUE).map(mean), was = split(before(l, places.flatMap((p) => list(CHANCES, (k) => ({ p, n, a: (k + 0.5) / CHANCES })))), CHANCES).map(mean);
    const pixel = (i: number): [number, number] => [400.5 + i, 300.5 + row * 11], lot = lots(places.flatMap((_, i) => list(ROUND, (f): P3 => [...pixel(i), f])));
    const seen = split(now(l, places.flatMap((p, i) => list(ROUND, (f) => ({ p, n, a: lot[i * ROUND + f][0], b: lot[i * ROUND + f][1] })))), ROUND), had = split(before(l, places.flatMap((p, i) => list(ROUND, (f) => ({ p, n, a: chance(...pixel(i), f) })))), ROUND);
    const soft = places.flatMap((_, i) => ([truth[i], was[i]].some((v) => v > 0.02 && v < 0.98) ? [i] : [])); expect(soft.length, `${name}: places in half shade`).toBeGreaterThan(5);
    const off = (v: readonly number[][], due: readonly number[]): number[] => soft.flatMap((i) => list(8, (s) => mean(list(16, (f) => v[i][(s * 8 + f) % ROUND])) - due[i])), one = off(seen, truth), two = off(had, was); all.now.push(...one); all.before.push(...two);
    const light = mean(truth) / mean(was); told.push(`${name}: ${rms(two).toFixed(3)} by chance, ${rms(one).toFixed(3)} now, light ${light.toFixed(3)}`);
    expect(Math.abs(light - 1), told[row]).toBeLessThan(0.05); expect(rms(one) / rms(two), told[row]).toBeLessThan(0.75);
  });
  told.push(`all: ${rms(all.before).toFixed(3)} by chance, ${rms(all.now).toFixed(3)} now, ${(rms(all.now) / rms(all.before)).toFixed(2)} of it`); console.info(told.join("\n"));
  expect(rms(all.now) / rms(all.before), told.join("\n")).toBeLessThan(0.5);
}, 120_000);

it("leaves less grain in the steadied picture, at rest and on the move", () => {
  // A patch of floor across the edge of a doorway's light, one place a pixel. While the camera moves, other pixels see the same places. Steadying is that of post.ts for a single colour, without the look further off that it has at rest: that one is in real-even-grid.test.ts.
  const r = rig(rooms()), l = only(r), { now, before } = looks(r), W = 24, H = 10, SIZE = W * H, places = list(SIZE, (i): P3 => [-0.36 + (i % W) * 0.0125, Y, 2 + Math.floor(i / W) * 0.0125]);
  const steady = (pictures: readonly number[][], keep: number, due: readonly number[], from: number): number[] => {
    let held = new Array<number>(SIZE).fill(0), age = 0; const off: number[] = [];
    pictures.forEach((c, f) => {
      const k = Math.min(keep, age / (age + 1)); age = 1 / (1 - k);
      held = held.map((past, i) => {
        const x = i % W, y = Math.floor(i / W), near = [-1, 0, 1].flatMap((v) => [-1, 0, 1].map((u) => c[Math.min(H - 1, Math.max(0, y + v)) * W + Math.min(W - 1, Math.max(0, x + u))])), m = mean(near), dev = Math.sqrt(Math.max(0, mean(near.map((q) => q * q)) - m * m)) * 1.15;
        const low = Math.max(Math.min(...near), m - dev), high = Math.min(Math.max(...near), m + dev), kept = Math.min(high + 0.001, Math.max(low - 0.001, past)); return c[i] + (kept - c[i]) * k;
      });
      if (f >= from) held.forEach((v, i) => { if (i % W > 0 && i % W < W - 1 && i >= W && i < SIZE - W) off.push(v - due[i]); });
    });
    return off;
  };
  const play = (vx: number, vy: number, frames: number, keep: number, from: number): { now: number[]; before: number[] } => {
    const pixel = (i: number, f: number): [number, number] => [600.5 + (i % W) + vx * f, 400.5 + Math.floor(i / W) + vy * f], lot = lots(list(frames * SIZE, (q): P3 => [...pixel(q % SIZE, Math.floor(q / SIZE)), Math.floor(q / SIZE) % ROUND]));
    const cut = (v: readonly number[]): number[][] => list(frames, (f) => v.slice(f * SIZE, (f + 1) * SIZE));
    return { now: steady(cut(now(l, lot.map(([a, b], q) => ({ p: places[q % SIZE], n: UP, a, b })))), keep, truth, from), before: steady(cut(before(l, lot.map((_, q) => ({ p: places[q % SIZE], n: UP, a: chance(...pixel(q % SIZE, Math.floor(q / SIZE)), Math.floor(q / SIZE)) })))), keep, was, from) };
  };
  const due = (look: Look, n: number, b: (k: number) => number): number[] => { const all = look(l, places.flatMap((p) => list(n, (k) => ({ p, n: UP, a: (k + 0.5) / n, b: b(k) })))); return places.map((_, i) => mean(all.slice(i * n, (i + 1) * n))); };
  const truth = due(now, 89, (k) => part((k * 55 + 0.5) / 89)), was = due(before, 128, () => 0);
  const rest = play(0, 0, ROUND, 0.93, 24), moves = [[3, 1], [7, 2], [-5, 3], [2, -4]].map(([x, y]) => play(x, y, 32, 0.72, 10)), [moved, had] = [rms(moves.flatMap((m) => m.now)), rms(moves.flatMap((m) => m.before))];
  const told = `at rest ${rms(rest.before).toFixed(3)} by chance, ${rms(rest.now).toFixed(3)} now; on the move ${had.toFixed(3)} by chance, ${moved.toFixed(3)} now`; console.info(told);
  // On the move a point is seen by other pixels every time, and at some speeds those agree no sooner than by chance. What is left to gain there comes from the neighbours.
  expect(rms(rest.now) / rms(rest.before), told).toBeLessThan(0.65); expect(moved / had, told).toBeLessThan(0.95);
}, 120_000);

it("the lamps that share one ray come up as often as they give light", () => {
  const w = hall(); w.put(5, Y + 2, -2, "torch", V_WALL | 1); w.put(0, Y + 2, -5, "torch", V_WALL | 2); w.put(2, Y + 2, 5, "torch", V_WALL | 3);
  const r = rig(w), p: P3 = [1.3, Y, -0.7], COUNT = 256, picked = r.ask((q, n) => { const last = float(-1).toVar(); r.volume.lamps(q.xyz, n.xyz, float(0), float(0.5), vec3(0), (_, __, id) => { last.assign(float(id)); }, vec3(0.5, 0.5, q.w)); return vec4(last, 0, 0, 1); });
  const ids = picked(...list(COUNT, (k): Asked => ({ p, n: UP, w: (k + 0.5) / COUNT }))).map((c) => Math.round(c[0])), lamps = r.volume.sources.filter((l) => l !== null), power = lamps.map((l) => toward(l, p, UP).full), first = power.indexOf(Math.max(...power)), rest = power.reduce((s, v, i) => s + (i === first ? 0 : v), 0);
  expect(lamps).toHaveLength(4); power.forEach((v, i) => expect(Math.abs(ids.filter((id) => id === i).length / COUNT - (i === first ? 0 : v / rest)), `lamp ${i} with ${v} of ${rest}`).toBeLessThan(0.03));
}, 60_000);

it("the wedge of light in the air has no more grain than it had by chance, in one picture and in the mean of twenty-four", () => {
  // The view and the measure of "soft borders without grain" in real-mist.test.ts, where the numbers by chance were taken.
  const W = 48, H = 27, r = rig(rooms()), l = only(r), d = rays({ eye: EYE, at: [0.5, Y + 1.2, -1], w: W, h: H }), ways = list(W * H, (i) => { const n: P3 = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]; return { n, end: r.volume.occupancy.march(...EYE, ...n, 60)?.t ?? 60 }; });
  const air = r.ask((p, n) => vec4(r.volume.halo(vec3(...EYE), n.xyz, n.w, float(0.5), p.xyz), 1)), glow = (lot: readonly number[][]): number[] => air(...lot.map((p, q): Asked => ({ p: p as unknown as P3, n: ways[q % ways.length].n, v: ways[q % ways.length].end }))).map((c) => c[0]);
  const TRUE = 89, FRAMES = 24, pictures = (n: number, of: (i: number, f: number) => number[]): number[][] => list(n, (f) => glow(ways.map((_, i) => of(i, f)))), middle = (all: readonly number[][]): number[] => ways.map((_, i) => mean(all.map((c) => c[i])));
  const truth = middle(pictures(TRUE, (_, k) => [part((k * 12 + 0.5) / TRUE), (k + 0.5) / TRUE, part((k * 55 + 0.5) / TRUE)])), given = lots(list(FRAMES * ways.length, (q): P3 => [31.5 + ((q % ways.length) % W), 31.5 + Math.floor((q % ways.length) / W), Math.floor(q / ways.length)])), seen = pictures(FRAMES, (i, f) => given[f * ways.length + i]);
  // What would be there without the wall: a ray that is cut off takes all of it.
  const free = ways.map(({ n, end }) => { const to = [l.x - EYE[0], l.y - EYE[1], l.z - EYE[2]], mid = to[0] * n[0] + to[1] * n[1] + to[2] * n[2], miss = Math.max(0, to[0] ** 2 + to[1] ** 2 + to[2] ** 2 - mid * mid), core = INNER * (1 + 15 * Math.max(l.r, l.g, l.b) ** (1 / 2.2)) ** 2; if (miss >= core) return 0; const half = Math.sqrt(core - miss), wide = Math.sqrt(1 + miss), a = Math.max(0, mid - half), b = Math.min(end, mid + half); return b > a ? ((Math.atan((b - mid) / wide) - Math.atan((a - mid) / wide)) / wide) * LAMP_CORE * HALO * l.r * (1 - miss / core) ** FALL.roof : 0; });
  const smooth = (v: readonly number[], x: number, y: number): number => mean([-1, 0, 1].flatMap((j) => [-1, 0, 1].map((i) => v[(y + j) * W + x + i]))), inner = list((W - 2) * (H - 2), (i): [number, number] => [1 + (i % (W - 2)), 1 + Math.floor(i / (W - 2))]).filter(([x, y]) => { const f = smooth(free, x, y); return f > 2 && f < 40; });
  const off = (v: readonly number[]): number[] => inner.map(([x, y]) => (smooth(v, x, y) - smooth(truth, x, y)) / (smooth(free, x, y) + 0.1)), one = off(seen[0]), many = off(middle(seen)), told = `one picture ${rms(one).toFixed(4)}, ${FRAMES} of them ${rms(many).toFixed(4)}, their light ${(mean(middle(seen)) / mean(truth)).toFixed(3)}`; console.info(told);
  // By chance it was 0.045 and 0.009, as written down there.
  expect(inner.length).toBeGreaterThan(300); expect(rms(one), told).toBeLessThan(0.05); expect(rms(many), told).toBeLessThan(0.01); expect(mean(middle(seen)) / mean(truth), told).toBeCloseTo(1, 1);
}, 120_000);
