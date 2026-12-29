/**
 * Light of caves in Real, where it is followed through the world and where it is not (WebGL 2, phones): the colour that the flood fill gives a lamp far off, against the volume, whose word counts,
 * and what rock hands on to rock where the flood fill has ended. The caves are lit as the game lights them, and the shaders are those of the game, run on the processor.
 */
import { lights } from "three/tsl";
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { makeState, stateId, type FrameView, type WorldView } from "../../src/contract";
import { BLOCK, blockDef } from "../../src/content/blocks";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { Around, BUDGET, WAYS, lampLightAt } from "../../src/render/styles/real/around";
import { cell } from "../../src/render/styles/real/cell";
import { LAMP_STAND_IN, RealLight, lampLight, registerLight } from "../../src/render/styles/real/light";
import { matterOf } from "../../src/render/styles/real/occupancy";
import type { Sky } from "../../src/render/styles/real/sky";
import { useCell } from "../../src/render/styles/real/surface";
import { matterTable } from "../../src/render/styles/real/tracer";
import { Fn, float, instanceIndex, output, property, storage, uniform, vec3, vec4 } from "../../src/render/styles/real/tsl";
import { sunDirection } from "../../src/sim/clock";
import { World } from "../../src/world";
import { ask, cameraFor, luma, rays, type V3 } from "./fire-rig";
import { Boxes, MIDNIGHT, NOON, Rig, colours } from "./light-rig";
import { skyOn } from "./real-sky";
import { Stages } from "./stage-run";
import { CpuCompute } from "./wgsl-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
const Y = 50, HALF = 15, HIGH = 10, EYE: V3 = [2.5, Y + 1.7, 6.5];
const noise = new THREE.DataTexture(new Uint8Array(32 * 32 * 4).fill(128), 32, 32); noise.generateMipmaps = true; noise.magFilter = THREE.LinearFilter; noise.minFilter = THREE.LinearMipmapLinearFilter;
const skyAt = (phase: number): Sky => { const sky = skyOn(noise); sky.update({ dayPhase: phase, sunDir: sunDirection(phase), dt: 1, hush: 0, camera: { x: 0, y: 0, z: 0 } } as unknown as FrameView); return sky; };

type Lamps = "crystals" | "lava" | "both" | "none";
/** Thirty metres each way and ten high, deep in the rock. All lamps are on the side of -x, so the other one lies past the end of their flood fill. */
function cavern(lamps: Lamps): Boxes {
  const w = new Boxes(100).fill([-HALF, Y, -HALF], [HALF - 1, Y + HIGH - 1, HALF - 1], 0);
  if (lamps === "crystals" || lamps === "both") for (const [x, y, z] of [[-9, Y + HIGH, -6], [-12, Y + HIGH, 3], [-4, Y + HIGH, -11], [-HALF - 1, Y + 3, -2], [-HALF - 1, Y + 4, 6]]) w.put(x, y, z, "glow_crystal");
  return lamps === "lava" || lamps === "both" ? w.fill([-8, Y - 1, -4], [-3, Y - 1, 1], "lava") : w;
}
/** The flood fill of `world/light.ts` for lamps, packed as the world packs it: one step less for every cell, each colour by itself. */
function flood(w: Boxes): (x: number, y: number, z: number) => number {
  const wide = 2 * HALF + 4, at = (x: number, y: number, z: number): number => ((y - Y + 2) * wide + z + HALF + 2) * wide + x + HALF + 2, all = new Uint16Array(wide * wide * (HIGH + 4)), inside = (x: number, y: number, z: number): boolean => Math.min(x, z) >= -HALF - 2 && Math.max(x, z) <= HALF + 1 && y >= Y - 2 && y <= Y + HIGH + 1;
  for (const channel of [8, 4, 0]) {
    let edge: [number, number, number, number][] = []; const has = (i: number): number => (all[i] >> channel) & 15, set = (i: number, v: number): void => { all[i] = (all[i] & ~(15 << channel)) | (v << channel); };
    for (let y = Y - 2; y <= Y + HIGH + 1; y++) for (let z = -HALF - 2; z <= HALF + 1; z++) for (let x = -HALF - 2; x <= HALF + 1; x++) { const s = w.get(x, y, z), glow = s ? blockDef(s).glow[2 - channel / 4] : 0; if (glow) { set(at(x, y, z), glow); edge.push([x, y, z, glow]); } }
    while (edge.length) { const next: typeof edge = []; for (const [x, y, z, v] of edge) for (const [i, j, k] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const p = [x + i, y + j, z + k] as const; if (!inside(...p)) continue; const s = w.get(...p); if ((s && stateId(s) !== BLOCK.lava) || v - 1 <= has(at(...p))) continue; set(at(...p), v - 1); next.push([...p, v - 1]); } edge = next; }
  }
  return (x, y, z) => (inside(x, y, z) ? all[at(x, y, z)] : 0);
}
const lit = (w: Boxes, light = flood(w)): WorldView => ({ seed: 0, get: w.get, isLoaded: () => true, light, top: () => 127 });
const split = (l: number): V3 => [((l >> 8) & 15) / 15, ((l >> 4) & 15) / 15, (l & 15) / 15], xyz = ([x, y, z]: V3) => ({ x, y, z });
/** The surroundings of an eye that has stood there for a while, on a device that follows no light. */
function settled(view: WorldView, eye: V3 = EYE, frames = 180, sky = skyAt(MIDNIGHT), few = false): Around { const a = new Around(sky, colours(), true, few), [y, z, w] = split(view.light(...(eye.map(Math.floor) as [number, number, number]))); for (let i = 0; i < frames; i++) a.update(view, xyz(eye), { x: 0, y, z, w }, 1 / 60, false); return a; }
const list = (all: readonly (readonly number[])[]): Float32Array => Float32Array.from(all.flatMap(([a, b, c]) => [a, b, c, 0]));
const handed = (a: Around, at: readonly { p: V3; n: V3 }[]): number[][] => { const r = ask(at.length, [list(at.map(({ p }) => p)), list(at.map(({ n }) => n))], (p, n) => vec4(a.handed(p.xyz, n.xyz), 1)); return at.map((_, i) => [...r.subarray(i * 4, i * 4 + 3)]); };
/** The same as brightness, to be asked again and again while the eye moves. */
function arriving(a: Around, at: readonly { p: V3; n: V3 }[]): () => number[] {
  const out = new Float32Array(at.length * 4), to = storage(new THREE.StorageBufferAttribute(out, 4), "vec4", at.length), [p, n] = [list(at.map((s) => s.p)), list(at.map((s) => s.n))].map((v) => storage(new THREE.StorageBufferAttribute(v, 4), "vec4", at.length).toReadOnly()), cpu = new CpuCompute();
  const node = (Fn(() => { to.element(instanceIndex).assign(vec4(a.handed(p.element(instanceIndex).xyz, n.element(instanceIndex).xyz), 1)); })() as any).compute(at.length); return () => { cpu.compute(node); return at.map((_, i) => luma(out, i * 4)); };
}
/** All six ways that a side of a block can look, at the eye. */
const ROUND = [0, 1, 2].flatMap((k) => [1, -1].map((s) => ({ p: EYE, n: [0, 1, 2].map((i) => (i === k ? s : 0)) as unknown as V3 })));
const lamp = (levels: readonly V3[]): number[][] => { const r = ask(levels.length, [list(levels)], (l) => vec4(lampLight(l.xyz), 1)); return levels.map((_, i) => [...r.subarray(i * 4, i * 4 + 3)]); };
/** What `lampLight` said of a warm lamp before: a fixed step added back to each colour, whatever the distance. */
const before = ([r, g, b]: V3): number[] => { const top = Math.max(r, g, b, 1e-3), warm = Math.min(1, Math.max(0, ((r - b) / top) * 2.6)), k = (top ** 2.2 * 8) / (top + 0.45); return [(r + 0.45) * (1 + 0.05 * warm) * k, (g + 0.45) * (1 - 0.26 * warm) * k, (b + 0.45) * (1 - 0.62 * warm) * k]; };
/** How far two colours lie apart, in stops, whatever their brightness. */
const apart = (a: readonly number[], b: readonly number[]): number => Math.hypot(Math.log2((a[1] / a[0]) / (b[1] / b[0])), Math.log2((a[2] + 0.02 * a[0]) / a[0] / ((b[2] + 0.02 * b[0]) / b[0])));
const mean = (v: readonly number[]): number => v.reduce((s, x) => s + x, 0) / v.length;
/** Places on the floor and on the wall at the back of the cavern, with the cell before each. */
const PLACES = (() => { const at: { p: V3; n: V3; cell: V3 }[] = []; for (let i = -14; i < 15; i += 2) { for (let k = -14; k < 15; k += 2) if (i < -8 || i > -3 || k < -4 || k > 1) at.push({ p: [i + 0.5, Y, k + 0.5], n: [0, 1, 0], cell: [i, Y, k] }); at.push({ p: [i + 0.5, Y + 4.5, -HALF], n: [0, 0, 1], cell: [i, Y + 4, -HALF] }); } return at; })();

describe("the colour of a warm lamp by the flood fill", () => {
  it.each([["crystals", 0.6], ["lava", 0.5]] as const)("is nearer to that of light which was followed from there: %s", (lamps, most) => {
    const w = cavern(lamps), light = flood(w), rig = new Rig({ view: lit(w, light) }, EYE, MIDNIGHT, false).run(50), some = PLACES.map((a) => ({ ...a, level: split(light(...a.cell)) })).filter(({ level }) => level[0] * 15 >= 3), truth = rig.light(...some), now = lamp(some.map(({ level }) => level));
    expect(some.length).toBeGreaterThan(12); for (const t of truth) expect(t[3]).toBeGreaterThan(0.9);
    const off = mean(truth.map((t, i) => apart(now[i], t))), was = mean(truth.map((t, i) => apart(before(some[i].level), t))), told = `${lamps}: ${off.toFixed(2)} stops of colour off, before ${was.toFixed(2)}`;
    expect(off / was, told).toBeLessThan(most); rig.dispose();
  }, 60000);
  it("has no pink in it at any distance: blue stays well below green, and below a fifth of red", () => {
    for (const key of ["glow_crystal", "lava", "torch", "campfire", "brazier", "furnace"] as const) { const g = blockDef(BLOCK[key]).glow, levels = Array.from({ length: g[0] - 1 }, (_, d): V3 => [g[0] - d, Math.max(0, g[1] - d), Math.max(0, g[2] - d)].map((v) => v / 15) as unknown as V3); lamp(levels).forEach(([r, gr, b], d) => { expect(b / r, `${key} ${d}`).toBeLessThan(0.2); expect(b / gr, `${key} ${d}`).toBeLessThan(0.36); }); }
  });
  it("keeps the red of every lamp as strong as it was, and turns from step to step without a jump", () => {
    for (const key of ["glow_crystal", "lava", "torch", "lantern"] as const) {
      const g = blockDef(BLOCK[key]).glow, levels = Array.from({ length: 80 }, (_, i): V3 => g.map((v) => Math.max(0, v - i * 0.15) / 15) as unknown as V3), all = lamp(levels);
      all.forEach((c, i) => { expect(c[0] / before(levels[i])[0], `${key} ${i}`).toBeCloseTo(1, 1); if (i) expect(Math.abs(Math.log2(c[1] / c[0] / (all[i - 1][1] / all[i - 1][0]))), `${key} ${i}`).toBeLessThan(0.16); });
    }
  });
  it("leaves lamps that are no flames as they were: a Waylamp, a mushroom, a spring, umbrite", () => {
    for (const [r, g, b] of [[15, 15, 13], [8, 8, 6], [1, 1, 0], [2, 1, 5]] as const) { const level: V3 = [r / 15, g / 15, b / 15], [now] = lamp([level]), violet = b > r; const was = before(level); if (!violet) for (let c = 0; c < 3; c++) expect(now[c] / was[c], `${level}`).toBeCloseTo(1, 4); else expect(now[2]).toBeGreaterThan(2 * now[0]); }
    const [spring] = lamp([[3 / 15, 11 / 15, 10 / 15]]); expect(spring[1]).toBeGreaterThan(3 * spring[0]);
  });
});

describe("what rock hands on to rock without light that is followed", () => {
  const both = lit(cavern("both")), around = settled(both), REST = 0.0215 * 2.4 * 0.9;
  const past = PLACES.filter(({ cell: c }) => both.light(...c) === 0);
  it("reaches places past the end of the flood fill, with more than an eye makes out in the dark, and leaves them dark", () => {
    const got = handed(around, past).map((c) => luma(c)), near = past.map(({ p }, i) => [Math.hypot(p[0] - EYE[0], p[2] - EYE[2]), got[i]]).filter(([d]) => d < 9).map(([, v]) => v);
    expect(past.length).toBeGreaterThan(20); expect(mean(near) / REST, `near the eye ${mean(near).toFixed(3)}`).toBeGreaterThan(1.2); expect(Math.max(...got), "and stays dark").toBeLessThan(12 * REST);
  });
  it("comes from where the light is: rock that faces it has several times as much as rock that looks away", () => { const [to, off] = handed(around, [{ p: [8.5, Y + 2, 6.5], n: [-1, 0, 0] }, { p: [8.5, Y + 2, 6.5], n: [1, 0, 0] }]).map((c) => luma(c)); expect(to / off).toBeGreaterThan(4); });
  it("grows less with distance, so that a passage at the far end stays dark", () => { const [here, far] = handed(around, [{ p: [2.5, Y + 1, 6.5], n: [-1, 0, 0] }, { p: [2.5, Y + 1, 46.5], n: [-1, 0, 0] }]).map((c) => luma(c)); expect(far / here).toBeLessThan(0.15); });
  it("is nothing at all where no lamp burns, and nothing is left of the last cave after a leap", () => {
    // (`lampLight` leaves a millionth where the level is 0.)
    const none = lit(cavern("none")); expect(Math.max(...arriving(settled(none), [...ROUND, ...PLACES])())).toBeLessThan(1e-4 * REST);
    const leapt = settled(both, EYE, 60); leapt.update(none, xyz(EYE), { x: 0, y: 0, z: 0, w: 0 }, 1 / 60, true); expect(Math.max(...arriving(leapt, [...ROUND, ...PLACES])())).toBeLessThan(1e-4 * REST);
  });
  it.each([["", false], [" (phone)", true]] as const)("does not tremble while one walks, and stands still when one does%s", (_, few) => {
    // Asked of each wall and floor by itself, for the lights move as well as change.
    const budget = (few ? BUDGET.few : BUDGET.full).rays, a = settled(both, EYE, 180, skyAt(MIDNIGHT), few), look = arriving(a, past), light = split(both.light(2, Y + 1, 6)), at = (x: number): void => a.update(both, { x, y: EYE[1], z: EYE[2] }, { x: 0, y: light[0], z: light[1], w: light[2] }, 1 / 60, false), change = (now: number[], was: number[]): number => Math.max(...now.map((v, i) => Math.abs(v / was[i] - 1)));
    let was = look(), most = 0; for (let i = 0; i < 150; i++) { at(EYE[0] + i * 0.05); const now = look(); most = Math.max(most, change(now, was)); was = now; } expect(most, `most in one frame ${most.toFixed(4)}`).toBeLessThan(0.02);
    for (let i = 0; i < 400; i++) at(EYE[0] + 7.5); was = look(); let rays = 0; for (let i = 0; i < 2 * (WAYS / budget); i++) { at(EYE[0] + 7.5); rays = Math.max(rays, a.rays); } expect(change(look(), was)).toBeLessThan(5e-4); expect(rays).toBeLessThanOrEqual(2 * budget + 9);
  });
  it.each([["", false], [" (phone)", true]] as const)("goes out soon after its lamp is mined, in a white room as well, and after a crystal is walled off%s", (_, few) => {
    const eye: V3 = [0.5, Y + 1.7, 0.5], sides = ROUND.map(({ n }) => ({ p: eye, n })), after = (view: WorldView, change: () => void, dark: number): number => { const a = settled(view, eye, 400, skyAt(MIDNIGHT), few), look = arriving(a, sides); expect(Math.max(...look())).toBeGreaterThan(REST); change(); let n = 0; for (; n < 900 && Math.max(...look()) > dark; n++) a.update(view, xyz(eye), { x: 0, y: 0, z: 0, w: 0 }, 1 / 60, false); return n / 60; };
    for (const [block, most] of [["stone", 2], ["snow_block", 5]] as const) { let level = 0x852; const s = after(lit(new Boxes(100).fill([-5, Y - 1, -5], [5, Y + 6, 5], block).fill([-4, Y, -4], [4, Y + 5, 4], 0), () => level), () => { level = 0; }, 2 * REST); expect(s, `${block}, seconds`).toBeLessThan(most); }
    const w = new Boxes(100).fill([0, Y, 0], [10, Y + 1, 0], 0); w.put(11, Y + 1, 0, "glow_crystal"); expect(after(lit(w, () => 0), () => { w.fill([5, Y, 0], [5, Y + 1, 0], "stone"); }, REST / 2), "a crystal behind a new wall, seconds").toBeLessThan(1.3);
  });
  it.each([["", false], [" (phone)", true]] as const)("remembers a crystal flush in the roof that no ray meets any more, seen at a slant, and forgets one that was walled off or mined%s", (_, few) => {
    // From where the eye ends up no ray meets it: one that has never been anywhere else does not know of it.
    const w = cavern("none"), at: V3 = [-9, Y + HIGH, -6], below: V3 = [-8.5, EYE[1], -5.5]; w.put(...at, "glow_crystal"); const view = lit(w), held = (a: Around): number => ((a as any).embers as Map<number, unknown>).size, stay = (a: Around, eye: V3, frames: number): void => { for (let i = 0; i < frames; i++) a.update(view, xyz(eye), { x: 0, y: 0, z: 0, w: 0 }, 1 / 60, false); };
    const start = (eye: V3): Around => settled(view, eye, 180, skyAt(MIDNIGHT), few); expect(held(start(EYE))).toBe(0);
    const a = start(below); expect(held(a)).toBe(1); stay(a, EYE, 400); expect(held(a), "in sight for many rounds").toBe(1);
    w.fill([-4, Y, -HALF], [-4, Y + HIGH - 1, HALF - 1], "stone"); stay(a, EYE, 60); expect(held(a), "behind a wall").toBe(0);
    const b = start(below); expect(held(b)).toBe(1); w.put(...at, "stone"); stay(b, below, 1); expect(held(b), "mined").toBe(0);
  });
  it("loses no crystal in sight on the way through the cave", () => {
    const a = settled(both, [-6.5, EYE[1], 3.5]), all = (a as any).embers as Map<number, unknown>; let most = all.size; expect(most).toBeGreaterThan(2);
    for (let i = 0; i < 400; i++) { a.update(both, { x: -6.5 + i * 0.045, y: EYE[1], z: 3.5 }, { x: 0, y: 0, z: 0, w: 0 }, 1 / 60, false); expect(all.size, `${i}`).toBeGreaterThanOrEqual(most); most = all.size; }
  });
  it("gets brighter with every crystal more, also where a whole nest of them hangs close by, and never holds more than it can look after", () => {
    const relay = (count: number): [number, number] => { const w = cavern("none"); for (let i = 0; i < count; i++) w.put(-1 + (i % 8), Y + 5 + Math.floor(i / 8), 3, "glow_crystal"); const a = settled(lit(w, () => 0)); return [a.relay.reduce((s, { light }) => s + luma((light.value as THREE.Vector4).toArray()), 0), ((a as any).embers as Map<number, unknown>).size]; };
    const some = [1, 6, 11, 14, 24].map(relay); some.slice(1).forEach(([v], i) => expect(v, `${i}`).toBeGreaterThan(some[i][0])); expect(relay(40)[1]).toBeLessThanOrEqual(36);
  });
  it("leaves the day outside: ground in the sun before the mouth of a cave hands nothing on", () => {
    const w = cavern("none").fill([HALF, Y, -HALF], [HALF + 40, Y + 40, HALF - 1], 0), out = (x: number): boolean => x >= HALF, day = settled({ ...lit(w, (x) => (out(x) ? 0xf000 : 0)), top: (x) => (out(x) ? Y - 1 : 127) }, EYE, 120, skyAt(NOON));
    expect(Math.max(...arriving(day, [...ROUND, ...PLACES])())).toBeLessThan(1e-3 * REST);
    // And where the day falls off one level for each cell into the cave, what it leaves farther in is less than an eye makes out in the dark.
    const dusk = settled({ ...lit(w, (x) => Math.max(0, Math.min(15, x - HALF + 15)) << 12), top: (x) => (out(x) ? Y - 1 : 127) }, EYE, 120, skyAt(NOON)); expect(Math.max(...arriving(dusk, PLACES.filter(({ cell: c }) => c[0] <= 0))())).toBeLessThan(REST);
  });
  it("is no more than an even room gives, and settles, however white the walls: no light is made on the way from wall to wall", () => {
    const at: { p: V3; n: V3 }[] = [{ p: [0.5, Y, 0.5], n: [0, 1, 0] }, { p: [-3.9, Y, -3.9], n: [0, 1, 0] }, { p: [5, Y + 3, 0.5], n: [-1, 0, 0] }, { p: [5, Y + 0.1, -3.9], n: [-1, 0, 0] }, { p: [0.5, Y + 6, 4], n: [0, -1, 0] }];
    const lamps = [0, 0, 0]; lampLightAt(8 / 15, 5 / 15, 2 / 15, lamps); const direct = luma(lamps) * (1 + LAMP_STAND_IN);
    for (const block of ["stone", "white_wool", "snow_block"]) {
      const view = lit(new Boxes(100).fill([-5, Y - 1, -5], [5, Y + 6, 5], block).fill([-4, Y, -4], [4, Y + 5, 4], 0), () => 0x852), a = settled(view, [0.5, Y + 1.7, 0.5], 600), was = arriving(a, at)();
      // In a closed room of one colour, light that goes from wall to wall for ever comes to white / (1 - white) of what the lamps send, and half of the first step at least is there.
      const row = matterOf(makeState(BLOCK[block])) * 24, table = matterTable(colours()), shades = [0, 8, 16].flatMap((f) => [0, 1, 2].map((c) => table[row + f + c])), white = Math.max(...shades), least = Math.min(...shades);
      was.forEach((v, i) => { expect(v / direct, `${block} ${i}`).toBeLessThan(white / (1 - white)); expect(v / direct, `${block} ${i}`).toBeGreaterThan(least / 2); });
      for (let i = 0; i < 300; i++) a.update(view, { x: 0.5, y: Y + 1.7, z: 0.5 }, { x: 0, y: 8 / 15, z: 5 / 15, w: 2 / 15 }, 1 / 60, false); arriving(a, at)().forEach((v, i) => expect(v / was[i], `${block} ${i}`).toBeCloseTo(1, 2));
    }
  });
});

/**
 * What really arrives at a place in the light of the flood fill, with all that stands in the way: rays from the place itself, evenly over the half sphere before it, by the walk and the surfaces of
 * `Around`. The six lights know nothing of what lies between them and a wall, so this is what they are held against.
 */
function gathered(view: WorldView, a: any, { p, n }: { p: V3; n: V3 }): number {
  const axis = n.findIndex((v) => v !== 0), from = p.map((v, k) => v + n[k] * 2e-3), side = 12; let sum = 0;
  for (let i = 0; i < side * side; i++) {
    const u = ((i % side) + 0.5) / side, turn = ((Math.floor(i / side) + 0.5) / side) * Math.PI * 2, d = [0, 0, 0]; d[axis] = n[axis] * Math.sqrt(1 - u); d[(axis + 1) % 3] = Math.sqrt(u) * Math.cos(turn); d[(axis + 2) % 3] = Math.sqrt(u) * Math.sin(turn);
    const state = a.walk(view, ...from, ...d, 60, false); if (!state) continue; const { t, x, y, z, axis: met } = a.hit, { glow } = blockDef(state);
    if (stateId(state) !== BLOCK.lava && Math.max(...glow) > 0) { const out = [0, 0, 0]; lampLightAt(glow[0] / 15, glow[1] / 15, glow[2] / 15, out); sum += luma(out) * (1 + LAMP_STAND_IN); } else { a.surface(view, state, met, view.light(x, y, z), ...d, ...from.map((v, k) => v + d[k] * t)); sum += luma(a.send); }
  }
  return (sum * Math.PI) / side ** 2;
}
/** Light on what the eye sees past the end of the flood fill, along these ways: what the style takes it for and what really arrives. */
function held(view: WorldView, eye: V3, ways: readonly V3[], most = 160): { now: number[]; truth: number[] } {
  const around = settled(view, eye, 120), a = around as any, at: { p: V3; n: V3 }[] = [];
  for (const d of ways) { if (!a.walk(view, ...eye, ...d, 60, false)) continue; const { t, axis, x, y, z } = a.hit, n = [0, 0, 0]; n[axis] = d[axis] > 0 ? -1 : 1; if (view.light(x, y, z) === 0) at.push({ p: eye.map((v, k) => v + d[k] * t) as unknown as V3, n: n as unknown as V3 }); }
  // The six lights are put out before the rays are sent, or what is asked about would be in the answer.
  const some = at.filter((_, i) => i % Math.ceil(at.length / most) === 0), now = arriving(around, some)(); for (const { light } of around.relay) (light.value as THREE.Vector4).setScalar(0); return { now, truth: some.map((s) => gathered(view, a, s)) };
}

describe("light from rock to rock, against rays from the place itself", () => {
  const REST = 0.045, stops = ({ now, truth }: { now: number[]; truth: number[] }): number[] => now.map((v, i) => Math.log2((v + REST) / (truth[i] + REST))), size = (v: number[]): number => mean(v.map(Math.abs)), missed = ({ now, truth }: { now: number[]; truth: number[] }): number => now.filter((v, i) => v < REST && truth[i] > 2 * REST).length / now.length;
  const sphere = (n: number): V3[] => Array.from({ length: n }, (_, i) => { const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.399963; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
  it("leaves no black holes in the test cavern", () => { const h = held(lit(cavern("both")), EYE, sphere(900)), off = size(stops(h)); expect(h.now.length).toBeGreaterThan(100); expect(off, `${off.toFixed(2)} stops off`).toBeLessThan(0.65); expect(missed(h)).toBe(0); });
  it("lights the far walls of a real cave, whose lamps hang between them and the eye", () => {
    // The camera `caves` of tools/views/seed-7.json. With one light about the eye it was 1.9 stops off, and half of these places were black though light falls on them.
    const world = new World(7), eye: V3 = [96.5, 25.62, -95.5], [yaw, pitch] = [-120, -2].map((v) => (v * Math.PI) / 180), w = 40, h = 22; world.load(eye[0], eye[2], 4);
    const way = rays({ eye, at: [eye[0] - Math.sin(yaw) * Math.cos(pitch), eye[1] + Math.sin(pitch), eye[2] - Math.cos(yaw) * Math.cos(pitch)], w, h }), got = held(world, eye, Array.from({ length: w * h }, (_, i) => [...way.subarray(i * 4, i * 4 + 3)] as unknown as V3)), off = size(stops(got)), black = missed(got);
    expect(got.now.length).toBeGreaterThan(80); expect(off, `${off.toFixed(2)} stops off`).toBeLessThan(1.25); expect(black, `${(black * 100).toFixed(0)} of 100 black`).toBeLessThan(0.12);
  });
  it("keeps a dark hall dark beside a lit one, though the eye in the gap between them sees both", () => {
    const w = cavern("none").fill([0, Y, -HALF], [0, Y + HIGH - 1, 9], "stone"); for (const [x, y, z] of [[-9, Y + HIGH, -6], [-12, Y + HIGH, 3], [-4, Y + HIGH, -11], [-HALF - 1, Y + 3, -2], [-HALF - 1, Y + 4, 6]]) w.put(x, y, z, "glow_crystal");
    const h = held(lit(w), [0.5, Y + 1.7, 11.5], sphere(2400).filter(([x, , z]) => x > 0.12 && z < 0.1)), over = Math.max(...stops(h)); expect(h.now.length).toBeGreaterThan(100); expect(over, `at most ${over.toFixed(2)} stops too bright`).toBeLessThan(1.6); expect(Math.max(...h.now)).toBeLessThan(2.5 * REST);
  });
});

/** The whole light of the style on rock that looks back at the lamps, as WebGL 2 has it: no volume. What is told is the colour that leaves it. */
class Wall {
  private readonly given = { lamp: uniform(new THREE.Vector3()), sky: uniform(0), open: uniform(0) } as Record<string, any>; private readonly stages: Stages;
  constructor(around: Around | undefined, followed = false) {
    const { given } = this, sky = around ? (around as any).sky as Sky : skyAt(MIDNIGHT), m = new THREE.MeshStandardNodeMaterial(), nodes = new FrameUniforms().nodes, told = property("vec4", "toldOut"); Object.assign(sky, { cloudShade: () => float(1) });
    const bounce = followed ? { lampsApart: false, share: float(1), rooted: () => float(1), shore: () => float(0), amid: (p: unknown) => p, gather: () => vec4(0.1, 0.05, 0.01, 1), shine: () => vec4(0.03, 0.02, 0, 1), unlit: () => float(0) } : null;
    const light = new RealLight({ sky, around, openness: given.open, shadows: { visible: () => float(0) } as never, bounce: bounce as never, frame: float(1), pulse: nodes.pulse, hush: nodes.hush, time: nodes.time });
    let node!: new (light: THREE.Light) => unknown; registerLight({ library: { getLightNodeClass: () => null, addLight: (n: typeof node) => { node = n; } } } as never); (m as any).lightsNode = lights([new node(light)] as never);
    m.colorNode = Fn(() => {
      for (const c of ["corner", "stopped", "body", "sunk", "spark", "thin", "metal"] as const) cell[c].assign(0); for (const c of ["open", "relief", "rough"] as const) cell[c].assign(1); for (const c of ["toGrid", "glow"] as const) cell[c].assign(vec3(0));
      cell.sky.assign(given.sky); cell.lamp.assign(given.lamp); cell.normal.assign(vec3(-1, 0, 0)); cell.face.assign(vec3(-1, 0, 0)); return vec4(0.2, 0.2, 0.2, 1);
    })() as never;
    m.fog = false; m.userData = { loose: true }; useCell(m, nodes, false); m.outputNode = Fn(() => { told.assign(output); return output; })() as never;
    this.stages = new Stages(m, new THREE.PlaneGeometry(), cameraFor({ eye: EYE, at: [6.5, Y + 1.5, 6.5] }), ["toldOut"]);
  }
  see(lamp: V3 = [0, 0, 0], sky = 0, open = 0): number {
    this.given.lamp.value.set(...lamp); this.given.sky.value = sky; this.given.open.value = open;
    const { pixel } = this.stages, given: Record<string, readonly number[]> = { v_positionWorld: [6.5, Y + 1.5, 6.5], v_positionViewDirection: [0, 0, 1], v_positionView: [0, 0, -4], v_normalViewGeometry: [0, 0, 1], lod: [0], fragCoord: [80.5, 45.5, 0.5, 1] };
    return luma([...pixel.run(Object.fromEntries(pixel.inputs.map((s) => [s.name, Float32Array.from(given[s.name])])), 1).toldOut.subarray(0, 3)]);
  }
}

describe("the light of the style without a volume", () => {
  const both = lit(cavern("both")), sky = skyAt(NOON), wall = new Wall(settled(both, EYE, 180, sky)), bare = new Wall(settled(lit(cavern("none")), EYE, 5, skyAt(NOON)));
  it("fills a black hole beside bright rock by two stops or more, and leaves lit rock as it was", () => {
    const gain = Math.log2(wall.see() / bare.see()); expect(gain, `${gain.toFixed(2)} stops`).toBeGreaterThan(2); expect(gain).toBeLessThan(4);
    for (const level of [[8, 4, 0], [12, 8, 2], [14, 7, 1]] as const) { const at = level.map((v) => v / 15) as unknown as V3, more = wall.see(at) / bare.see(at); expect(more, `${level}`).toBeGreaterThanOrEqual(1); expect(more, `${level}`).toBeLessThan(1.06); }
    // It is still far darker than rock beside a lamp.
    expect(wall.see([8 / 15, 4 / 15, 0]) / wall.see()).toBeGreaterThan(3);
  }, 60000);
  it("adds nothing under the sky, nor for an eye that stands in the open", () => { for (const [s, open] of [[1, 1], [1, 0], [0.3, 0], [0, 1], [0, 0.4]]) expect(wall.see([0, 0, 0], s, open), `${s} ${open}`).toBe(bare.see([0, 0, 0], s, open)); }, 60000);
  it("asks for none of it where light is followed", () => { const a = settled(both), followed = new Wall(a, true), was = followed.see(); for (const { light } of a.relay) (light.value as THREE.Vector4).setScalar(5000); expect(followed.see()).toBe(was); }, 60000);
});
