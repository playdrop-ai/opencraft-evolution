/**
 * Where friends stand when they come into a world for the first time. The camp may lie on a ledge, so a fixed place beside the
 * waking spot can hang over a drop or lie in a notch. Each place is tried with the body the game moves, on the finished land.
 */
import { describe, expect, it } from "vitest";
import "../server/testing/quiet";
import { BLOCK } from "../src/content/blocks";
import { MAX_MAKERS } from "../src/net";
import { NO_INPUT } from "../src/sim";
import { arrivalPlace, wishOf } from "../server/arrival";
import { Land } from "../server/land";
import { loadMember, type Member } from "../server/member";
import { SharedSim } from "../server/shared-sim";
import { Nav } from "./nav";

const open = (seed: number) => { const land = new Land(seed), sim = new SharedSim(land, "journey"); land.load(0, 0, 2); sim.lively = false; return { land, sim }; };
/** Lets somebody in the way the room does. */
function enter(sim: SharedSim, seat: number): Member {
  const at = arrivalPlace(sim, seat), m = loadMember(seat, `u${seat}`, "N", at, null);
  Object.assign(m.maker, { ...sim.newMaker(at), id: m.id }); sim.members.add(m);
  return m;
}
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
/** Seconds the body needs to the middle of the camp, on foot and without digging, or Infinity. */
function walk(sim: SharedSim, land: Land, m: Member): number {
  const p = m.maker, way = new Nav(land).route({ x: Math.floor(p.x), y: Math.floor(p.y + 0.01), z: Math.floor(p.z) }, (x, _y, z) => x * x + z * z < 9, { x: 0, y: p.y, z: 0, reach: 3 }, { tool: () => undefined, noDig: true });
  if (!way) return Infinity;
  let t = 0;
  for (let i = 0; i < way.steps.length; t++) {
    if (t > 60 * 30) return Infinity;
    const s = way.steps[i], dx = s.x + 0.5 - p.x, dz = s.z + 0.5 - p.z, d = Math.hypot(dx, dz);
    if (d < 0.35 && Math.abs(p.y - s.y) < 0.8 && p.ground) { i++; continue; }
    sim.play(m, { ...NO_INPUT, yaw: Math.atan2(-dx, -dz), moveZ: Math.min(1, d * 3), jump: p.ground ? s.y > p.y + 0.6 && d < 1.3 : p.vy > 0 }, [], 0, 0);
  }
  return t / 60;
}

describe("a friend who arrives", () => {
  for (const seeds of [[42, 905, ...Array.from({ length: 12 }, (_, i) => i + 1)], Array.from({ length: 14 }, (_, i) => i + 13), Array.from({ length: 14 }, (_, i) => i + 27)]) it(`stands in the open, apart from the others, and a few steps from the camp, in worlds ${seeds[0]} to ${seeds.at(-1)}`, () => {
    const poor: string[] = [];
    for (const seed of seeds) {
      const { land, sim } = open(seed), at: { x: number; z: number }[] = [];
      for (let seat = 0; seat < MAX_MAKERS; seat++) {
        const m = enter(sim, seat), p = m.maker, y = p.y, x = Math.floor(p.x), z = Math.floor(p.z), flaw = (what: string) => poor.push(`${seed}/${seat}: ${what}`);
        if (at.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 1.4)) flaw("on top of somebody");
        at.push({ x: p.x, z: p.z });
        for (let i = 0; i < 30; i++) sim.play(m, NO_INPUT, [], 0, 0);
        if (!p.ground || p.y !== y) flaw(`does not stand, ${y} to ${p.y}`);
        if ([0, 1].some((h) => land.boxesAt(x, y + h, z).length)) flaw("no room");
        if (SIDES.filter(([a, b]) => !land.boxesAt(x + a, y, z + b).some((q) => q.y1 > 0.5)).length < 3) flaw("in a hole");
        const s = walk(sim, land, m); if (s > 5) flaw(`${s.toFixed(1)} s to the camp`);
      }
    }
    expect(poor).toEqual([]);
  }, 300_000);

  it("keeps a place clear of whoever stands there or has a home there", () => {
    const { sim } = open(1), a = enter(sim, 0), home = { ...a.maker.home };
    Object.assign(a.maker, arrivalPlace(sim, 4));                             // Ann has walked to the place the fifth would get
    const again = arrivalPlace(sim, 0), fifth = arrivalPlace(sim, 4);
    expect(Math.hypot(again.x - home.x, again.z - home.z)).toBeGreaterThanOrEqual(1.5);
    expect(Math.hypot(fifth.x - a.maker.x, fifth.z - a.maker.z)).toBeGreaterThanOrEqual(1.5);
  });
  it("finds a place where a pit was dug on the waking spot, and stands on what was built over it", () => {
    const { land, sim } = open(1), s = land.spawn, x = Math.floor(s.x), z = Math.floor(s.z);
    for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) land.setBlock(x + a, s.y - 1, z + b, 0);
    for (let seat = 0; seat < MAX_MAKERS; seat++) { const m = enter(sim, seat); for (let i = 0; i < 30; i++) sim.play(m, NO_INPUT, [], 0, 0); expect(m.maker.ground).toBe(true); expect(walk(sim, land, m), `seat ${seat}`).toBeLessThan(6); }
    const over = open(1);
    for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) for (let y = s.y; y < s.y + 5; y++) over.land.setBlock(x + a, y, z + b, BLOCK.stone_bricks);
    for (let seat = 0; seat < MAX_MAKERS; seat++) { const m = enter(over.sim, seat), y = m.maker.y; expect(y).toBe(s.y + 5); }
  });
  it("gets the place on the square where nothing speaks against it", () => {
    const { land, sim } = open(1);
    for (let x = -14; x <= 14; x++) for (let z = -14; z <= 14; z++) for (let y = land.spawn.y; y < land.spawn.y + 8; y++) land.setBlock(x, y, z, 0);
    for (let x = -14; x <= 14; x++) for (let z = -14; z <= 14; z++) land.setBlock(x, land.spawn.y - 1, z, BLOCK.dirt);
    for (let seat = 0; seat < MAX_MAKERS; seat++) { const m = enter(sim, seat), { x, y, z } = m.maker, wish = wishOf(land.spawn, seat); expect([x, y, z].map(Math.floor)).toEqual([wish.x, wish.y, wish.z].map(Math.floor)); }
  });
});
