/** Placed and carried lamps of Real as light sources: where their light starts, which way it goes and what is in its way, asked of the shaders of the game on the processor. */
import { describe, expect, it } from "vitest";
import { makeState } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { LAMP_CORE } from "../../src/render/styles/real/bounce";
import { lampAt, type Lamp } from "../../src/render/styles/real/occupancy";
import { dot, float, max, vec3, vec4 } from "../../src/render/styles/real/tsl";
import { FACING_X, FACING_Z, V_DIMMED, V_DOOR_TOP, V_WALL } from "../../src/world/variants";
import { Boxes, MIDNIGHT, Rig, luma } from "./light-rig";

type P3 = readonly [number, number, number];
const Y = 70, UP: P3 = [0, 1, 0], EYE: P3 = [0.5, Y + 1.7, 0.5], FACINGS = [0, 1, 2, 3] as const;
/** A closed room of stone, seven blocks wide and four high: its walls are at -3 and 4. */
const hall = (): Boxes => new Boxes(110).fill([-3, Y, -3], [3, Y + 3, 3], 0);
const rig = (w: Boxes, high = true): Rig => new Rig(w, EYE, MIDNIGHT, high);
/** What pixels add for the lamps, as the mean of many frames. */
const direct = (r: Rig, frames = 16): ((...at: { p: P3; n: P3 }[]) => number[]) => {
  const ask = r.ask((p, n) => { const sum = vec3(0).toVar(); r.volume.lamps(p.xyz, n.xyz, float(0), p.w, vec3(0), (dir, light) => { sum.addAssign(light.mul(max(dot(n.xyz, dir), 0))); }); return vec4(sum, 1); });
  return (...at) => { const all = ask(...at.flatMap(({ p, n }) => Array.from({ length: frames }, (_, i) => ({ p, n, w: (i + 0.5) / frames })))); return at.map((_, k) => all.slice(k * frames, (k + 1) * frames).reduce((s, l) => s + l[0] / frames, 0)); };
};
const only = (r: Rig): Lamp => { const all = r.volume.occupancy.nearestLamps(...EYE, 4); expect(all).toHaveLength(1); return all[0]; };
/** By hand: the red light of a lamp at a place, without a shadow. */
const due = (l: Lamp, p: P3, n: P3): number => {
  const to = [l.x - p[0], l.y - p[1], l.z - p[2]], far2 = to[0] ** 2 + to[1] ** 2 + to[2] ** 2, far = Math.sqrt(far2), reach = 1 + 15 * Math.max(l.r, l.g, l.b) ** (1 / 2.2), side = -1 - l.foot;
  const out = l.foot < 0 ? Math.max(0, -(to[0] * FACING_X[side] + to[2] * FACING_Z[side]) / far) : 1;
  return ((LAMP_CORE * l.r) / (far2 + 1)) * Math.max(0, 1 - far2 / reach ** 2) * Math.max(0, (to[0] * n[0] + to[1] * n[1] + to[2] * n[2]) / far) * out;
};

describe("a torch on a wall", () => {
  /** The cell it hangs in, one for each way it can look, and places on the wall behind it, so far to the side. */
  const cell = (f: number): P3 => [-3 * FACING_X[f], Y + 1, -3 * FACING_Z[f]], n = (f: number): P3 => [FACING_X[f], 0, FACING_Z[f]];
  const wall = (f: number, side: number, up = 1.7675): P3 => (f < 2 ? [f ? 4 : -3, Y + up, 0.5 + side] : [0.5 + side, Y + up, f === 3 ? 4 : -3]);
  it("lights the wall behind it most right where it hangs, on all four walls, and less with every step", () => {
    const w = hall(), r = rig(w), lit = direct(r);
    for (const f of FACINGS) {
      r.edit(() => { w.fill([-3, Y, -3], [3, Y + 3, 3], 0); w.put(...cell(f), "torch", V_WALL | f); }).run(8);
      const l = only(r), off = Math.abs(f < 2 ? l.x - wall(f, 0)[0] : l.z - wall(f, 0)[2]); expect(off, "from the wall to the flame").toBeCloseTo(5 / 16, 5);
      const steps = [0, 0.15, 0.3, 0.45, 0.6, 0.8, 1, 1.3, 1.7, 2.2], seen = lit(...steps.map((s) => ({ p: wall(f, s), n: n(f) })));
      // Far more than a step away, and still no more than the flame has.
      expect(seen[0], `wall ${f}`).toBeGreaterThan(seen[6] * 2.5); expect(seen[0]).toBeLessThan(LAMP_CORE);
      seen.slice(1).forEach((v, i) => { expect(v, `wall ${f}, ${steps[i + 1]} to the side`).toBeLessThan(seen[i] * 1.03); expect(v).toBeGreaterThan(0); });
      // Nor is there a dark spot on the wall below it, or on the floor under it.
      const [seat, low, foot, on] = lit({ p: wall(f, 0), n: n(f) }, { p: wall(f, 0, 1.2), n: n(f) }, { p: [l.x, Y, l.z], n: UP }, { p: [l.x + n(f)[0] * 0.6, Y, l.z + n(f)[2] * 0.6], n: UP });
      expect(low).toBeGreaterThan(seat * 0.25); expect(foot, "floor under it").toBeGreaterThan(on * 0.95);
    }
  }, 60_000);
  it("is as bright there on high settings as on medium", () => {
    const [fine, plain] = [true, false].map((high) => { const w = hall(); w.put(...cell(2), "torch", V_WALL | 2); return rig(w, high).run(36); }), lit = direct(fine), spots = [0, 1, 2, 3, 4].flatMap((i) => [0, 1, 2, 3, 4].map((k) => ({ p: [0.1 + i / 5, Y + 1.1 + k / 5, -3] as P3, n: n(2) })));
    const mean = (all: number[]): number => all.reduce((a, b) => a + b, 0) / all.length, own = mean(lit(...spots)) + mean(fine.light(...spots).map((c) => c[0])), ratio = own / mean(plain.light(...spots).map((c) => c[0]));
    expect(ratio).toBeGreaterThan(0.6); expect(ratio).toBeLessThan(1.6);
  }, 60_000);
});

describe.each(["furnace", "jack_o_lantern"] as const)("the open side of a %s", (key) => {
  it("lights what lies before it, whichever way it looks, and nothing beside or behind it", () => {
    const w = hall(), r = rig(w), lit = direct(r);
    for (const f of FACINGS) {
      r.edit((b) => b.put(0, Y, 0, key, f)).run(8); const l = only(r), X = FACING_X[f], Z = FACING_Z[f], at = (ahead: number, side: number, y: number): P3 => [0.5 + X * ahead - Z * side, y, 0.5 + Z * ahead + X * side], back: P3 = [-X, 0, -Z], front: P3 = [X, 0, Z];
      const before = [{ p: at(3.5, 0, l.y), n: back }, { p: at(3.5, 1.5, Y + 1.5), n: back }, { p: at(1.6, 0, Y), n: UP }, { p: at(2.5, 1, Y), n: UP }, { p: at(2, 0, Y + 4), n: [0, -1, 0] as P3 }], seen = lit(...before);
      before.forEach(({ p, n }, i) => { expect(seen[i] / due(l, p, n), `facing ${f}, place ${i}`).toBeGreaterThan(0.9); expect(seen[i] / due(l, p, n), `facing ${f}, place ${i}`).toBeLessThan(1.1); });
      // Its own front and back, the wall and the floor behind it, the floor at its side, and the ceiling over it.
      const dark = lit({ p: at(0.5, 0.2, Y + 0.6), n: front }, { p: at(-0.5, 0, Y + 0.5), n: back }, { p: at(-3.5, 0, l.y), n: front }, { p: at(-1.5, 0, Y), n: UP }, { p: at(0, 1.2, Y), n: UP }, { p: at(0, 0, Y + 4), n: [0, -1, 0] }); dark.forEach((v, i) => expect(v, `facing ${f}, dark place ${i}`).toBeLessThan(1e-4));
    }
    r.edit((b) => b.put(0, Y, 0, key, V_DIMMED)).run(8); expect(r.volume.occupancy.nearestLamps(...EYE, 4), "gone out").toEqual([]);
  }, 60_000);
  it("is shut by a block that is set before it, down to the corners beside that block", () => {
    const w = hall(); w.put(0, Y, 0, key, 0); w.put(1, Y, 0, "stone"); const r = rig(w).run(8), spots = [1.1, 1.3, 1.6, 2.3, 3.2].flatMap((x) => [1.05, 1.15, 1.4, 2.2].flatMap((z) => [{ p: [x, Y, z] as P3, n: UP }, { p: [x, Y, 1 - z] as P3, n: UP }])); expect(only(r).foot).toBe(-1);
    direct(r)(...spots).forEach((v, i) => expect(v, `${spots[i].p}`).toBeLessThan(1e-4));
    // Nor do the faces of the floor hold any of it, which hand it on to the walls and are all that medium settings show.
    for (const z of [-1, 1, 2]) for (const x of [1, 2, 3]) expect(luma(r.face(x, Y, z, 2)!.lamps), `floor at ${x}, ${z}`).toBeLessThan(1e-4);
    // From a pit under that block the way through it is shortest. Neither the ground there nor a mirror sees the fire.
    r.edit((b) => b.fill([1, Y - 2, 0], [1, Y - 1, 0], 0)).run(12); const pit: P3 = [1.5, Y - 2, 0.5]; expect(direct(r)({ p: pit, n: UP })[0]).toBeLessThan(1e-4); expect(luma(r.face(1, Y - 2, 0, 2)!.lamps), "floor of the pit").toBeLessThan(1e-4);
    expect(luma(r.ask((p, n) => vec4(r.volume.glints(p.xyz, n.xyz, p.w, () => float(1)), 1))({ p: pit, n: UP, w: 0.4 })[0]), "mirrored in the pit").toBeLessThan(1e-4);
  }, 60_000);
  it("leaves the room behind it to the light that walls hand on, on medium settings too, and has no glow in the air around it", () => {
    for (const high of [true, false]) {
      const w = hall(); w.put(0, Y, 0, key, 0); const r = rig(w, high).run(40), all = (p: P3, n: P3): number => luma(r.light({ p, n })[0]) + (high ? luma([direct(r)({ p, n })[0], 0, 0]) : 0), front = all([4, Y + 0.5, 0.5], [-1, 0, 0]), back = all([-3, Y + 0.5, 0.5], [1, 0, 0]);
      expect(back, "not black").toBeGreaterThan(0); expect(front / back, high ? "high" : "medium").toBeGreaterThan(2);
      const glow = r.ask((p, n) => vec4(r.volume.halo(p.xyz, n.xyz, float(6)), 1)); expect(luma(glow({ p: [-2.5, Y + 1.2, 0.5], n: [1, 0, 0] })[0])).toBe(0);
    }
  }, 60_000);
});

it("a slab before a gourd hides its grin and not its eyes, and one before an oven hides its fire", () => {
  const w = hall(), r = rig(w), lit = direct(r), wall = { p: [4, Y + 1.5, 0.5] as P3, n: [-1, 0, 0] as P3 }; w.put(1, Y, 0, "oak_slab");
  w.put(0, Y, 0, "jack_o_lantern", 0); r.run(12); const [seen] = lit(wall), sum = due(only(r), wall.p, wall.n); expect(seen / sum).toBeGreaterThan(0.35); expect(seen / sum).toBeLessThan(0.95); expect(r.face(3, Y + 1, 0, 1)!.lamps[0] / sum, "the wall itself, which medium settings show").toBeGreaterThan(0.6);
  r.edit((b) => b.put(0, Y, 0, "furnace", 0)).run(12); expect(lit(wall)[0]).toBeLessThan(1e-4); expect(r.face(3, Y + 1, 0, 1)!.lamps[0]).toBeLessThan(1e-4);
}, 60_000);

it("an oven or a gourd never takes the shadow map of figures from a torch, and keeps its place in the list", () => {
  const w = hall(); w.put(0, Y, 0, "furnace", 0); w.put(-3, Y + 1, 2, "torch", V_WALL); const { sources } = rig(w).run(8).volume, all = sources.filter((l) => l !== null); expect(sources[0]).not.toBeNull(); expect(all).toHaveLength(2);
  for (const l of all) if (l.foot < 0) expect(l.r).toBe(0); else expect(l.r).toBeGreaterThan(0.5);
}, 60_000);

it("the pixels, the walls and the processor agree on what a lamp lights: one formula, one way through the blocks", () => {
  const w = hall().fill([2, Y, 1], [2, Y + 3, 1], "stone"); let seed = 7; const luck = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647, r = rig(w), lit = direct(r, 24);
  for (const [key, variant, at] of [["torch", V_WALL, [-3, Y + 1, 0]], ["furnace", 0, [-1, Y, 0]], ["jack_o_lantern", 2, [1, Y, -2]]] as [string, number, P3][]) {
    r.edit((b) => { b.fill([-3, Y, -3], [1, Y + 3, 3], 0); b.put(...at, key, variant); }).run(8);
    const l = only(r), o = r.volume.occupancy, open = (p: P3, n: P3): boolean[] => [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => { const q = p.map((v, k) => v + n[k] * 0.03), s = i < 8 ? 0.16 : 0, to = [l.x + (i & 1 ? s : -s) - q[0], l.y + (i & 2 ? s : -s) - q[1], l.z + (i & 4 ? s : -s) - q[2]], far = Math.hypot(...to); return !o.march(q[0], q[1], q[2], to[0] / far, to[1] / far, to[2] / far, Math.max(0, far - 0.5)); });
    let free = 0, shut = 0; const spots = Array.from({ length: 80 }, (_, i) => { const a = -2.95 + luck() * 6.9, b = luck(); return i % 2 ? { p: [a, Y, -2.95 + b * 6.9] as P3, n: UP } : { p: [4, Y + b * 4, a] as P3, n: [-1, 0, 0] as P3 }; }).filter(({ p }) => !o.body(Math.floor(p[0] - (p[0] === 4 ? 0.1 : 0)), Math.floor(p[1]), Math.floor(p[2]))), seen = lit(...spots);
    spots.forEach(({ p, n }, i) => {
      // Where the edge of a shadow runs over a place the flame is seen in part, and there is nothing to compare.
      const rays = open(p, n), sum = due(l, p, n); if (rays.every((v) => v)) { free++; expect(Math.abs(seen[i] - sum), `${key} at ${p}`).toBeLessThan(sum * 0.12 + 0.03); } else if (!rays.some((v) => v)) { shut++; expect(seen[i], `${key} behind the pillar at ${p}`).toBeLessThan(0.01); }
    });
    expect(free, key).toBeGreaterThan(20); if (key !== "jack_o_lantern") expect(shut, key).toBeGreaterThan(0);
  }
}, 60_000);

it("ovens are dim and red, gourds are mellow, and a torch and a lantern outshine both", () => {
  const [oven, gourd, torch, lantern] = (["furnace", "jack_o_lantern", "torch", "lantern"] as const).map((k) => lampAt(0, 0, 0, makeState(BLOCK[k])));
  expect(oven.r).toBeLessThan(gourd.r); expect(gourd.r).toBeLessThan(torch.r * 0.5); expect(torch.r).toBeLessThan(lantern.r); expect(oven.g / oven.r).toBeLessThan(gourd.g / gourd.r); for (const l of [oven, gourd]) { expect(l.r).toBeGreaterThan(l.g); expect(l.g).toBeGreaterThan(l.b); }
  // Only an opening has a side. All others shine around themselves or have a foot.
  for (const f of FACINGS) { expect(lampAt(0, 0, 0, makeState(BLOCK.furnace, f)).foot).toBe(-1 - f); expect(lampAt(0, 0, 0, makeState(BLOCK.torch, V_WALL | f)).foot).toBe(0); } expect(torch.foot).toBeGreaterThan(0);
});

describe("beside a flame", () => {
  it("the bowl of a brazier is spared, and neither the floor, the wall nor the ceiling close to it is", () => {
    const w = hall().fill([-3, Y + 1, -3], [3, Y + 3, 3], "stone"); w.put(3, Y, 0, "brazier"); const r = rig(w).run(8), [rim, wall, ceiling, floor] = direct(r)({ p: [3.8, Y + 0.75, 0.5], n: UP }, { p: [4, Y + 0.8, 0.5], n: [-1, 0, 0] }, { p: [3.5, Y + 1, 0.5], n: [0, -1, 0] }, { p: [2.6, Y, 0.5], n: UP });
    expect(rim).toBeLessThan(0.5); expect(wall).toBeGreaterThan(20); expect(ceiling).toBeGreaterThan(20); expect(floor).toBeGreaterThan(5);
    // Whoever stands close to a lantern or a campfire has no dark band around the shin.
    for (const key of ["lantern", "campfire"]) { r.edit((b) => b.put(3, Y, 0, key)).run(8); const l = only(r), shin = direct(r)(...[0.02, 0.06, 0.1].map((down) => ({ p: [3.12, l.y - down, 0.5] as P3, n: [1, 0, 0] as P3 }))); for (const v of shin) expect(v, key).toBeGreaterThan(20); }
  }, 60_000);
  it("a carried torch lights the hand that holds it, the wall it is held to, and chips in the air as long as the eye sees it", () => {
    const w = hall(), r = rig(w).run(30), { carried } = r.volume, hold = (x: number, y: number, z: number): void => { carried.begin(); carried.show(1, "torch", { place: [x, y - 0.35, z], spin: [0, 0, 0, 1], zoom: 1 }); carried.finish(); r.run(8); }, lit = direct(r), dust = r.ask((p, n) => vec4(r.volume.airborne(p.xyz, n.xyz), 1));
    hold(3.88, Y + 1.4, 0.5); const [wall, hand, finger] = lit({ p: [4, Y + 1.4, 0.5], n: [-1, 0, 0] }, { p: [3.86, Y + 1.08, 0.5], n: UP }, { p: [3.8, Y + 1.7, 0.5], n: [0, -1, 0] }); for (const v of [wall, hand, finger]) { expect(v).toBeGreaterThan(5); expect(v).toBeLessThan(12); }
    // A chip that looks at the flame has all of its light, and one that looks away a quarter, for it tumbles.
    const p: P3 = [2.88, Y + 1.4, 0.5], [toward, away] = [[1, 0, 0], [-1, 0, 0]].map((n) => dust({ p, n: n as unknown as P3 })[0][0]); expect(toward / due(carried.current[0], p, [1, 0, 0])).toBeCloseTo(1, 1); expect(away / toward).toBeCloseTo(0.25, 2);
    // Held into the cell of a door that is shut, before its leaf, it is still in sight.
    r.edit((b) => b.put(0, Y + 1, 3, "oak_door", 2 | V_DOOR_TOP)).run(8); hold(0.5, Y + 1.4, 3.4); expect(dust({ p: [0.5, Y + 1.4, 2.4], n: [0, 0, 1] })[0][0], "before a door").toBeGreaterThan(1);
    r.edit((b) => b.fill([2, Y, -3], [2, Y + 3, 3], "stone")).run(8); hold(3.5, Y + 1.4, 0.5); expect(dust({ p: [1.5, Y + 1.4, 0.5], n: [1, 0, 0] })[0][0], "behind a wall").toBe(0);
    carried.clear(); r.run(2); expect(dust({ p, n: [1, 0, 0] })[0][0]).toBe(0);
  }, 60_000);
});
