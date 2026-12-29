/** Lamp light in the air of Real: it stays in the room of its lamp, falls through a door as a wedge, and is where the light on surfaces is. Asked of the shaders of the game on the processor. */
import { describe, expect, it } from "vitest";
import { LAMP_CORE } from "../../src/render/styles/real/bounce";
import { lotAt, ROUND } from "../../src/render/styles/real/even";
import { FALL, HALO, INNER } from "../../src/render/styles/real/mist";
import type { Lamp } from "../../src/render/styles/real/occupancy";
import { dot, float, max, vec2, vec3, vec4 } from "../../src/render/styles/real/tsl";
import { V_DOOR_TOP, V_OPEN, V_UPPER, V_WALL } from "../../src/world/variants";
import { cameraFor, rays } from "./fire-rig";
import { Boxes, MIDNIGHT, Rig, type Asked } from "./light-rig";

type P3 = readonly [number, number, number];
/** A line of sight: from where, which way and how far. */
interface Look { p: P3; n: P3; end: number }
const Y = 70, EYE: P3 = [0.5, Y + 1.7, 5.5], W = 48, H = 27;
/** Two rooms in the rock with a wall of one block between them, at z = -1. The eye is in the large one, and a torch hangs in the small one, on the wall across from it. */
const rooms = (lamp = true): Boxes => { const w = new Boxes(110).fill([-3, Y, 0], [3, Y + 3, 6], 0).fill([-1, Y, -5], [1, Y + 2, -2], 0); if (lamp) w.put(0, Y + 1, -5, "torch", V_WALL | 2); return w; };
const doorway = (w: Boxes, block: string | 0 = 0, variant = 0): Boxes => { w.put(0, Y, -1, block, variant); w.put(0, Y + 1, -1, block, block ? variant | V_DOOR_TOP : 0); return w; };
/** Lamps are found within a few frames. What walls hand on takes longer, and is not asked for here. */
const rig = (w: Pick<Boxes, "view">, eye = EYE): Rig => { const r = new Rig(w, eye, MIDNIGHT).run(10); r.volume.share.value = 1; return r; };
const unit = (v: P3): P3 => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
/** Legacy noise for comparison and for exercising arbitrary offsets in the volume. */
const noise = (x: number, y: number, frame: number): number => { const f = (v: number): number => v - Math.floor(v), s = 31 + frame * 5.588238; return f(52.9829189 * f((x + 0.5 + s) * 0.06711056 + (y + 0.5 + s) * 0.00583715)); };
/** The red light that the air sends along some lines of sight, each with a number of its own. */
const air = (r: Rig): ((looks: readonly Look[], number: (i: number) => number) => number[]) => { const ask = r.ask((p, n) => vec4(r.volume.halo(p.xyz, n.xyz, n.w, p.w), 1)); return (looks, number) => ask(...looks.map(({ p, n, end }, i): Asked => ({ p, n, w: number(i), v: end }))).map((c) => c[0]); };
/** Sample one complete cycle at the first pixel, including the fog pass's offset.
 * A clipped ray grazing a stair may dominate a shorter average. */
function pixelMean(r: Rig, looks: readonly Look[]): number[] {
  const sample = r.ask((p, n) => vec4(r.volume.halo(p.xyz, n.xyz, n.w, p.w, lotAt(vec2(31.5, 31.5), p.w)), 1));
  const rays = looks.flatMap(({ p, n, end }) => Array.from({ length: ROUND }, (_, frame): Asked => ({ p, n, v: end, w: frame })));
  const red = sample(...rays).map((color) => color[0]);
  return looks.map((_, i) => red.slice(i * ROUND, (i + 1) * ROUND).reduce((s, v) => s + v / ROUND, 0));
}
/** The same as the mean of many frames. */
const mean = (r: Rig, frames = 32): ((looks: readonly Look[]) => number[]) => { const ask = air(r); return (looks) => { const all = ask(looks.flatMap((l) => Array.from({ length: frames }, () => l)), (i) => ((i % frames) + 0.5) / frames); return looks.map((_, k) => all.slice(k * frames, (k + 1) * frames).reduce((s, v) => s + v / frames, 0)); }; };
/** What an eye sees, a line for each pixel of a small mist picture. `deeper`: metres that they go on behind the face of a block, as in a dent. */
const view = (r: Rig, at: P3, eye = EYE, deeper = 0): Look[] => { const d = rays({ eye, at, w: W, h: H }); return Array.from({ length: W * H }, (_, i) => { const n: P3 = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]; return { p: eye, n, end: (r.volume.occupancy.march(...eye, ...n, 60)?.t ?? 60) + deeper }; }); };
/** By hand, in five hundred steps along the line: the red light of a lamp, with a look from every step at the flame. */
const due = (r: Rig, l: Lamp, { p, n, end }: Look, walls = true, fall: number = FALL.roof): number => {
  const to = [l.x - p[0], l.y - p[1], l.z - p[2]], mid = to[0] * n[0] + to[1] * n[1] + to[2] * n[2], miss = Math.max(0, to[0] ** 2 + to[1] ** 2 + to[2] ** 2 - mid * mid), core = INNER * (1 + 15 * Math.max(l.r, l.g, l.b) ** (1 / 2.2)) ** 2; if (miss >= core) return 0;
  const half = Math.sqrt(core - miss), a = Math.max(0, mid - half), b = Math.min(end, mid + half), N = 500; let sum = 0;
  for (let i = 0; i < N && b > a; i++) for (let c = 0; c < (walls ? 8 : 1); c++) {
    const t = a + ((i + 0.5) / N) * (b - a), q = [p[0] + n[0] * t, p[1] + n[1] * t, p[2] + n[2] * t], s = walls ? Math.min(Math.hypot(l.x - q[0], l.y - q[1], l.z - q[2]) * 0.25, 0.3) * 0.29 : 0, g = [l.x + (c & 1 ? s : -s) - q[0], l.y + (c & 2 ? s : -s) - q[1], l.z + (c & 4 ? s : -s) - q[2]], far = Math.hypot(...g);
    if (!walls || far < 0.75 || !r.volume.occupancy.march(q[0], q[1], q[2], g[0] / far, g[1] / far, g[2] / far, far - 0.5)) sum += (b - a) / N / (walls ? 8 : 1) / (1 + miss + (t - mid) ** 2);
  }
  return sum * LAMP_CORE * HALO * l.r * (1 - miss / core) ** fall;
};
const lamp = (r: Rig): Lamp => { const all = r.volume.occupancy.nearestLamps(...EYE, 4); expect(all).toHaveLength(1); return all[0]; };
const most = (all: readonly number[]): number => all.reduce((a, b) => Math.max(a, b), 0);

describe("a wall between the eye and a lamp", () => {
  it("keeps all of its light out of the air, also where the line of sight ends in a dent of that wall", () => {
    const r = rig(rooms()), ask = air(r), l = lamp(r); r.run(1); r.volume.share.value = 1;
    for (const deeper of [0, 0.05, 0.3, 0.6]) {
      const looks = view(r, [0.5, Y + 1.5, -1], EYE, deeper);
      expect(most(looks.map((v) => due(r, l, v, false))), "without the wall the air would glow").toBeGreaterThan(5);
      for (const frame of [0, 1, 2, 3]) expect(most(ask(looks, (i) => noise(i % W, Math.floor(i / W), frame))), `${deeper} deep, frame ${frame}`).toBe(0);
    }
    // Close to the wall, along it, and from its corners.
    for (const [eye, at] of [[[0.5, Y + 1.5, 0.2], [3.9, Y + 1, 0.05]], [[-2.9, Y + 0.1, 0.1], [0.5, Y + 1.7, -1]], [[3.9, Y + 3.9, 0.1], [0.5, Y + 1.7, -1]]] as [P3, P3][]) for (const deeper of [0, 0.1]) expect(most(ask(view(r, at, eye, deeper), (i) => noise(i % W, Math.floor(i / W), 7)))).toBe(0);
  }, 60_000);

  it.each<[string, (w: Boxes) => void, P3, P3, (n: P3, eye: P3) => number]>([
    // The leaf stands on the far side of its cell, so the air before it belongs to the dark room.
    ["a door that is shut", (w) => { doorway(w, "oak_door", 3); }, EYE, [0.5, Y + 1, -0.8], (n, eye) => (-0.8 - eye[2]) / n[2]],
    // The torch burns under the floor. Over each slab the upper half of its cell is air of the room above.
    ["a floor of slabs", (w) => { w.fill([-1, Y - 1, 1], [1, Y - 1, 3], "stone_slab").fill([-1, Y - 4, 1], [1, Y - 2, 3], 0); w.put(0, Y - 4, 2, "torch"); }, [0.5, Y + 1.7, 2.5], [0.5, Y - 0.5, 2.6], (n, eye) => (Y - 0.5 - eye[1]) / n[1]],
    ["a ceiling of slabs", (w) => { w.fill([-1, Y + 4, 1], [1, Y + 4, 3], "stone_slab", V_UPPER).fill([-1, Y + 5, 1], [1, Y + 7, 3], 0); w.put(0, Y + 5, 2, "torch"); }, [0.5, Y + 1.7, 2.5], [0.5, Y + 4.5, 2.6], (n, eye) => (Y + 4.5 - eye[1]) / n[1]],
    // A stair and a chest share their cell with air as well, and the line of sight ends in there, over the tread or the lid.
    ["a doorway shut with stairs", (w) => { w.fill([0, Y, -1], [0, Y + 1, -1], "stone_stairs", 3); }, EYE, [0.5, Y + 1, -0.5], (n, eye) => (-0.5 - eye[2]) / n[2]],
    ["a floor of stairs", (w) => { w.fill([-1, Y - 1, 1], [1, Y - 1, 3], "stone_stairs").fill([-1, Y - 4, 1], [1, Y - 2, 3], 0); w.put(0, Y - 4, 2, "torch"); }, [0.5, Y + 1.7, 2.5], [0.5, Y - 0.5, 2.6], (n, eye) => (Y - 0.5 - eye[1]) / n[1]],
    ["a ceiling of stairs", (w) => { w.fill([-1, Y + 4, 1], [1, Y + 4, 3], "stone_stairs", V_UPPER).fill([-1, Y + 5, 1], [1, Y + 7, 3], 0); w.put(0, Y + 5, 2, "torch"); }, [0.5, Y + 1.7, 2.5], [0.5, Y + 4.5, 2.6], (n, eye) => (Y + 4.5 - eye[1]) / n[1]],
    ["a floor of chests", (w) => { w.fill([-1, Y - 1, 1], [1, Y - 1, 3], "chest").fill([-1, Y - 4, 1], [1, Y - 2, 3], 0); w.put(0, Y - 4, 2, "torch"); }, [0.5, Y + 1.7, 2.5], [0.5, Y - 0.125, 2.6], (n, eye) => (Y - 0.125 - eye[1]) / n[1]],
  ])("is as tight as rock where it is %s, up to its very surface", (_, build, eye, at, reach) => {
    const w = rooms(false), side = at[1] === Y + 1; if (side) w.put(0, Y + 1, -5, "torch", V_WALL | 2); build(w); const r = rig(w), l = lamp(r), ask = air(r), looks = Array.from({ length: 200 }, (_, i): Look => { const n = unit([at[0] - eye[0] + ((i * 0.7549) % 1 - 0.5) * 0.9, at[1] - eye[1] + (side ? ((i * 0.5698) % 1 - 0.5) * 1.8 : 0), at[2] - eye[2] + (side ? 0 : ((i * 0.5698) % 1 - 0.5) * 0.9)]); return { p: eye, n, end: reach(n, eye) }; });
    expect(most(looks.map((v) => due(r, l, v, false)))).toBeGreaterThan(5); for (const k of [0, 1, 2, 3, 4, 5, 6, 7]) expect(most(ask(looks, (i) => (i * 0.618034 + k / 8) % 1))).toBe(0);
  }, 60_000);

  it("holds back a torch that somebody carries right up to a shut door, and leaves them its glow on their own side", () => {
    // The leaf stands on the side of the dark room, so the flame is in the cell of the door, a hand's width behind it.
    const r = rig(doorway(rooms(false), "oak_door", 2)), hand = r.volume.carried; hand.begin(); hand.show(4, "torch", { place: [0.5, Y + 0.85, -0.23], spin: [0, 0, 0, 1], zoom: 1 }); hand.finish(); r.run(2); r.volume.share.value = 1;
    const l = hand.current[0], ask = air(r), dark = view(r, [0.5, Y + 1.2, 0]); expect(l.y).toBeCloseTo(Y + 1.2, 5); expect(most(dark.map((v) => due(r, l, v, false)))).toBeGreaterThan(5);
    for (const frame of [0, 1, 2, 3]) expect(most(ask(dark, (i) => noise(i % W, Math.floor(i / W), frame)))).toBe(0);
    const p: P3 = [0.5, Y + 1.5, -4.5], own = Array.from({ length: 60 }, (_, i): Look => { const n = unit([((i * 0.7549) % 1 - 0.5) * 0.6, ((i * 0.5698) % 1) * 0.7 - 0.35, 4.3]); return { p, n, end: 4.3 / n[2] }; });
    mean(r)(own).forEach((v, i) => { const wish = due(r, l, own[i], false); expect(wish).toBeGreaterThan(5); expect(v / wish, `line ${i}`).toBeCloseTo(1, 1); });
  }, 60_000);

  it("holds it back at the border of the blocks that are known, too", () => {
    // A hut without a door, four metres before that border. The line of sight goes over its roof and on, to where nobody knows what stands between the air and the lamp.
    const eye: P3 = [8.5, 70.5, 0.5], w = new Boxes(60).fill([-47, 68, -3], [-41, 72, 3], "limestone").fill([-45, 69, -1], [-43, 71, 1], 0); w.put(-44, 69, 0, "torch");
    const r = new Rig(w, eye, MIDNIGHT); r.volume.occupancy.follow(w.view, eye[0], eye[2], 64); r.run(10); r.volume.share.value = 1; const [l] = r.volume.occupancy.nearestLamps(...eye, 1), looks = Array.from({ length: 40 }, (_, i): Look => ({ p: eye, n: unit([-52.5, 3 + (i % 8) * 0.2, ((i * 0.7549) % 1 - 0.5) * 3]), end: 72 }));
    expect(r.volume.occupancy.origin.x).toBe(-48); expect(most(looks.map((v) => due(r, l, v, false)))).toBeGreaterThan(20); for (const k of [0.1, 0.35, 0.6, 0.85, 0.99]) expect(most(air(r)(looks, (i) => (i * 0.618034 + k) % 1))).toBe(0);
  }, 60_000);
});

describe("an open door", () => {
  const r = rig(doorway(rooms())), l = lamp(r), looks = view(r, [0.5, Y + 1.2, -1]);
  it("lets a wedge of light into the air of a dark room, as wide and as bright as rays by the hundred find it", () => {
    // Across the wedge, two metres before the door, and past it on both sides.
    const across = [-3, -2, -1.2, -0.6, 0, 0.5, 1, 1.6, 2.2, 3, 4].flatMap((x) => [0.4, 1.2, 2.4].map((h): Look => { const n = unit([x - 2.9, Y + h - EYE[1], 1 - 5.5]), p: P3 = [2.9, EYE[1], 5.5]; return { p, n, end: r.volume.occupancy.march(...p, ...n, 60)!.t }; }));
    const seen = mean(r, 64)(across), wish = across.map((v) => due(r, l, v)), free = across.map((v) => due(r, l, v, false));
    seen.forEach((v, i) => expect(Math.abs(v - wish[i]), `line ${i}: ${v} for ${wish[i]}`).toBeLessThan(free[i] * 0.06 + 0.02));
    expect(wish.filter((v, i) => v > free[i] * 0.3).length, "some of them see the wedge").toBeGreaterThan(3); expect(wish.filter((v, i) => v < free[i] * 0.05).length, "and some only the dark").toBeGreaterThan(3);
  }, 60_000);
  it("has soft borders without grain once the mist picture is smoothed", () => {
    // Against the glow that would be there without the wall: a ray that is cut off takes all of it.
    const ask = air(r), truth = mean(r, 64)(looks), free = looks.map((v) => due(r, l, v, false)), smooth = (a: readonly number[], x: number, y: number): number => { let s = 0; for (const j of [-1, 0, 1]) for (const i of [-1, 0, 1]) s += a[(y + j) * W + x + i] / 9; return s; };
    let kept = new Array<number>(W * H).fill(0); const one: number[] = [], many: number[] = [], frames = 24;
    for (let f = 0; f < frames; f++) { const now = ask(looks, (i) => noise(i % W, Math.floor(i / W), f)); kept = kept.map((v, i) => v + now[i] / frames); if (f === 0) for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) one.push((smooth(now, x, y) - smooth(truth, x, y)) / (smooth(free, x, y) + 0.1)); }
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) many.push((smooth(kept, x, y) - smooth(truth, x, y)) / (smooth(free, x, y) + 0.1));
    const off = (d: number[]): number => Math.sqrt(d.reduce((s, v) => s + v * v, 0) / d.length), inner = Array.from({ length: (W - 2) * (H - 2) }, (_, i) => smooth(free, 1 + (i % (W - 2)), 1 + Math.floor(i / (W - 2)))), strong = (d: number[]): number[] => d.filter((_, i) => inner[i] > 2 && inner[i] < 40);
    // Measured: 0.045 in one picture and 0.009 as the mean of 24, as steadying takes it. With one ray it was 0.070 and 0.015.
    expect(strong(one).length).toBeGreaterThan(300); expect(off(strong(one)), "one picture").toBeLessThan(0.06); expect(off(strong(many)), "24 of them").toBeLessThan(0.013); expect(most(strong(many).map(Math.abs)), "the worst place in 24").toBeLessThan(0.05);
  }, 60_000);
  it("is shut and opened again within a few frames", () => {
    const w = doorway(rooms()), s = rig(w), ask = mean(s), sum = (): number => ask(looks.filter((_, i) => i % 7 === 0)).reduce((a, b) => a + b, 0), open = sum(); expect(open).toBeGreaterThan(5);
    s.edit((b) => doorway(b, "limestone")).run(2); expect(sum()).toBeLessThan(open * 0.5); s.edit((b) => doorway(b, "oak_door", 3 | V_OPEN)).run(2);
    // Its leaf stands at the side of the doorway now and keeps a strip of the wedge to itself, as if it had never been shut.
    const ajar = mean(rig(doorway(rooms(), "oak_door", 3 | V_OPEN)))(looks.filter((_, i) => i % 7 === 0)).reduce((a, b) => a + b, 0), now = sum(); expect(now / ajar).toBeCloseTo(1, 1); expect(now / open).toBeGreaterThan(0.7); expect(now / open).toBeLessThan(1.01);
  }, 60_000);
});

it("light is in the air exactly where a surface at the same place would have it", () => {
  const r = rig(doorway(rooms())), l = lamp(r), glow = mean(r, 16), lit = r.ask((p, n) => { const sum = vec3(0).toVar(); r.volume.lamps(p.xyz, n.xyz, float(0), p.w, vec3(0), (dir, light) => { sum.addAssign(light.mul(max(dot(n.xyz, dir), 0))); }); return vec4(sum, 1); });
  const places = Array.from({ length: 400 }, (_, i): P3 => [-2.95 + ((i * 0.7549) % 1) * 6.9, Y + 0.05 + ((i * 0.5698) % 1) * 3.9, 0.05 + ((i * 0.4302) % 1) * 6.9]), looks = places.map((p): Look => ({ p, n: unit([l.x - p[0], l.y - p[1], l.z - p[2]]), end: 0.05 }));
  const inAir = glow(looks), on = lit(...looks.flatMap(({ p, n }) => Array.from({ length: 16 }, (_, k): Asked => ({ p, n, w: (k + 0.5) / 16 })))); let bright = 0, dark = 0;
  places.forEach((p, i) => { const surface = on.slice(i * 16, (i + 1) * 16), all = surface.every((c) => c[0] > 0), none = surface.every((c) => c[0] === 0), free = due(r, l, looks[i], false); if (free < 1e-3) return; if (none) { dark++; expect(inAir[i], `dark at ${p}`).toBeLessThan(free * 0.13 + 1e-6); } else if (all) { bright++; expect(inAir[i] / free, `bright at ${p}`).toBeGreaterThan(0.87); } });
  expect(bright).toBeGreaterThan(15); expect(dark).toBeGreaterThan(200);
}, 60_000);

describe("in the room of the lamp itself", () => {
  it("the glow has no grain at all, and is as bright as before anything was asked", () => {
    const w = new Boxes(110).fill([-3, Y, -3], [3, Y + 3, 6], 0); w.put(0, Y + 1, -3, "torch", V_WALL | 2); const r = rig(w), l = lamp(r), ask = air(r), looks = view(r, [0.5, Y + 1.5, -2]);
    for (const k of [0.03, 0.31, 0.64, 0.97]) ask(looks, () => k).forEach((v, i) => { const wish = due(r, l, looks[i], false); expect(Math.abs(v - wish), `line ${i} at ${k}`).toBeLessThan(wish * 0.01 + 0.02); });
  }, 60_000);
  it("the air over the treads of stairs is as bright as any other, and so is all of it for an eye close under a stair in the ceiling", () => {
    const w = rooms(false).fill([-1, Y - 1, 1], [1, Y - 1, 3], "stone_stairs").fill([-1, Y + 4, 1], [1, Y + 4, 3], "stone_stairs", V_UPPER); w.put(0, Y + 1, 0, "torch", V_WALL | 2);
    for (const [p, to] of [[[0.5, Y + 1.7, 4.5], [0.5, Y - 0.5, 2]], [[0.5, Y + 4.2, 2.5], [0.5, Y + 1.5, 0.5]]] as [P3, P3][]) {
      const r = rig(w, p), l = lamp(r), looks = Array.from({ length: 60 }, (_, i): Look => { const d: P3 = [to[0] - p[0] + ((i * 0.7549) % 1 - 0.5) * 0.8, to[1] - p[1], to[2] - p[2] + ((i * 0.5698) % 1 - 0.5) * 0.8]; return { p, n: unit(d), end: Math.hypot(...d) }; });
      expect(most(looks.map((v) => due(r, l, v, false)))).toBeGreaterThan(5);
      const average = pixelMean(r, looks);
      average.forEach((v, i) => { const wish = due(r, l, looks[i], false); expect(Math.abs(v - wish), `line ${i} from ${p}: ${v} for ${wish}`).toBeLessThan(wish * 0.03 + 0.02); });
    }
  }, 60_000);
  it("the grain turns with every picture, for steadying to average", () => {
    const r = rig(rooms()), { turn } = r.volume as unknown as { turn: { value: number } }, before = turn.value; r.run(3); expect(turn.value).toBe(before + 3); turn.value = 63; r.run(1); expect(turn.value).toBe(0);
  }, 60_000);
  it("under the open sky the glow keeps close to its lamp, and goes on over the top of the world, where nothing is known of any block", () => {
    const eye: P3 = [0.5, 126.7, 5.5], w = new Boxes(124); w.put(0, 125, 0, "torch"); const r = rig({ view: Object.assign(Object.create(w.view) as typeof w.view, { top: () => 126 }) }, eye), [l] = r.volume.occupancy.nearestLamps(...eye, 1), looks = Array.from({ length: 60 }, (_, i): Look => ({ p: eye, n: unit([((i * 0.7549) % 1 - 0.5) * 2, 1 + (i % 6) * 0.8, -5]), end: 60 })), seen = mean(r)(looks);
    looks.forEach((v, i) => { const wish = due(r, l, v, false, FALL.sky); expect(Math.abs(seen[i] - wish), `line ${i}`).toBeLessThan(wish * 0.03 + 0.02); }); expect(most(seen)).toBeGreaterThan(5);
  }, 60_000);
  it("a second lamp behind rock takes nothing from it and adds nothing", () => {
    const w = rooms(); w.put(3, Y + 1, 3, "torch", V_WALL | 1); const r = rig(w), [own, other] = [...r.volume.occupancy.nearestLamps(...EYE, 4)], looks = view(r, [3, Y + 1.2, 0]).filter((_, i) => i % 5 === 0), seen = mean(r, 64)(looks);
    expect(own.z).toBeGreaterThan(0); expect(most(looks.map((v) => due(r, other, v, false)))).toBeGreaterThan(2); looks.forEach((v, i) => { const wish = due(r, own, v, false); expect(Math.abs(seen[i] - wish), `line ${i}`).toBeLessThan((wish + due(r, other, v, false)) * 0.04 + 0.02); });
  }, 60_000);
  it("the foot of a lantern shades the air below it as it shades the floor", () => {
    const w = new Boxes(110).fill([-3, Y, 0], [3, Y + 5, 6], 0); w.put(0, Y + 2, 2, "lantern"); const r = rig(w), l = lamp(r), at = (h: number): Look => ({ p: [l.x - 0.4, l.y + h, l.z], n: [1, 0, 0], end: 0.8 }), [over, under] = mean(r)([at(1), at(-1)]);
    expect(over / due(r, l, at(1), false)).toBeCloseTo(1, 1); expect(under).toBeLessThan(over * 0.2);
  }, 60_000);
});
