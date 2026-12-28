/** Things on the ground of a shared world: crowds, faints and closing rooms take nothing from anybody. */
import { describe, expect, it } from "vitest";
import "../server/testing/quiet";
import { CHEST, DAY_TICKS, GRID, MOST, SLOT, makeState, type Command, type PlayerInput } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { Rng } from "../src/sim/num";
import { BODY, DROP } from "../src/sim/tuning";
import { blocked } from "../src/sim/body";
import { addItem } from "../src/sim/inventory";
import { harm } from "../src/sim/vitals";
import { partner } from "../src/sim/laying";
import { restoreWorld, stateOf } from "../server/keeping";
import { Land } from "../server/land";
import { loadMember, type Member } from "../server/member";
import { SharedSim } from "../server/shared-sim";

const F = 90, NIGHT = Math.floor(DAY_TICKS * 0.7), DAY = Math.floor(DAY_TICKS * 0.2);
const still = (o: Partial<PlayerInput> = {}): PlayerInput => ({ tick: 1, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, jump: false, sprint: false, crouch: false, primary: false, secondary: false, slot: 0, flyToggle: false, ...o });
/** A stone floor high above the land, with a maker at each of the places. */
function room(...at: number[]): { sim: SharedSim; all: Member[] } {
  const sim = new SharedSim(new Land(42), "journey");
  sim.lively = false;
  const all = at.map((x, i) => {
    const m = loadMember(i, String(i + 1), `M${i}`, { x: x + 0.5, y: F + 1, z: 0.5 }, null);
    m.present = true; m.maker.home = { x: x + 0.5, y: F + 1, z: 0.5 }; sim.members.add(m); sim.land.ground(x, 0);
    for (let a = -12; a <= 12; a++) for (let z = -12; z <= 12; z++) sim.land.setBlock(x + a, F, z, makeState(BLOCK.stone_bricks));
    return m;
  });
  return { sim, all };
}
const step = (sim: SharedSim, m: Member | null = null, commands: Command[] = [], input = still()) => { for (let i = 0; i < 3; i++) if (m) sim.play(m, input, i ? [] : commands, i, 0); sim.advance(); };
describe("things on the ground of a shared world", () => {
  it("are still there when the room closes: whose they were, worn as they were, and as long as they would have lain", () => {
    const { sim, all: [ann] } = room(0), next = room(30).sim;
    addItem(ann.maker.slots, "iron_pickaxe", 1, 40); addItem(ann.maker.slots, "wayspark", 1);
    sim.as(ann, 1, () => harm(sim, sim.player, 99, "fall"));
    restoreWorld(next, { regions: [], state: JSON.parse(JSON.stringify(stateOf(sim))) } as never);
    expect(next.drops.map((d) => [d.item, d.count, d.wear ?? 0, d.fell]).sort()).toEqual([["iron_pickaxe", 1, 40, true], ["wayspark", 1, 0, true]]);
    // Ten minutes on they are still there. What somebody merely threw down is long gone by then.
    next.toss("dirt", 5, 24.5, F + 1, 0.5, false);
    for (const d of next.drops) d.age = DROP.life - 1;
    for (let i = 0; i < 60; i++) step(next);
    expect(next.drops.map((d) => d.item).sort()).toEqual(["iron_pickaxe", "wayspark"]);
  });

  it("stay above the limit when the story needs them, whoever has the most", () => {
    const { sim, all: [ann] } = room(0);
    sim.as(ann, 1, () => { sim.toss("umbrite", 3, 4.5, F + 1.2, 4.5, false); });
    const kinds = Object.keys(BLOCK).filter((k) => k !== "air" && k !== "umbrite_ore");
    for (let i = 0; i < DROP.cap + 40; i++) { sim.as(ann, 1, () => sim.toss(kinds[i % kinds.length], 1, -10 + (i % 21), F + 1.2, -10 + (i * 5) % 20, false)); if (i % 4 === 0) step(sim); }
    step(sim);
    expect(sim.drops.length).toBeLessThanOrEqual(DROP.cap);
    expect(sim.drops.filter((d) => d.item === "umbrite").map((d) => d.count)).toEqual([3]);
  });

  it("stay when a friend covers the ground with single pellets", () => {
    const { sim, all: [ann, bo] } = room(0, 60);
    sim.as(ann, 1, () => { sim.toss("diamond_pickaxe", 1, 4.5, F + 1.2, 4.5, false); sim.toss("umbrite", 30, 4.5, F + 1.2, -4.5, false); });
    // Every kind of block there is, so that few piles find a twin, and a lot of pellets.
    const kinds = Object.keys(BLOCK).filter((k) => k !== "air" && k !== "umbrite_ore");
    for (let i = 0; i < 400; i++) { sim.as(bo, 1, () => sim.toss(i % 2 ? "arrow" : kinds[(i / 2) % kinds.length], 1, 50.5 + (i % 23), F + 1.2, -10 + (i * 7) % 21, false)); step(sim); }
    expect(sim.drops.length).toBeLessThanOrEqual(DROP.cap);
    expect(sim.drops.filter((d) => d.by === ann.id).map((d) => [d.item, d.count])).toEqual([["diamond_pickaxe", 1], ["umbrite", 30]]);
  });

  it("nobody wakes inside a tower that friends built over their home", () => {
    const { sim, all: [ann] } = room(0), p = ann.maker;
    for (let y = 1; y < 36; y++) for (let x = -1; x < 2; x++) for (let z = -1; z < 2; z++) sim.land.setBlock(40 + x, F + y - 30, z, makeState(BLOCK.stone_bricks));
    sim.land.ground(40, 0);
    for (let y = 60; y < 127; y++) for (let x = -1; x < 2; x++) for (let z = -1; z < 2; z++) sim.land.setBlock(40 + x, y, z, makeState(BLOCK.stone_bricks));
    p.home = p.camp = { x: 40.5, y: 64, z: 0.5 };
    sim.as(ann, 1, () => harm(sim, sim.player, 99, "fall"));
    sim.land.load(40, 0, 3);
    for (let i = 0; i < 20; i++) step(sim, ann);
    expect(blocked(sim.world, ann.maker.x, ann.maker.y, ann.maker.z, BODY.half, BODY.height)).toBe(false);
  });

  it("go to a friend when they are thrown to one, and not back to the thrower", () => {
    for (const gap of [2.4, 3.4]) {
      const { sim, all: [ann, bo] } = room(0, gap), stock = () => [ann, bo].map((m) => m.maker.slots.reduce((n, s) => n + (s?.item === "umbrite" ? s.count : 0), 0));
      for (let i = 0; i < 30; i++) step(sim);
      addItem(ann.maker.slots, "umbrite", 6); const slot = ann.maker.slots.findIndex((s) => s?.item === "umbrite"), way = -Math.PI / 2;
      step(sim, ann, [{ type: "dropStack", slot, count: 6 }], still({ yaw: way, pitch: 0 }));
      expect(sim.drops[0].cast).toEqual({ by: ann.id, out: false });
      for (let i = 0; i < 600; i++) step(sim);
      expect([stock(), sim.drops.length], `${gap} apart`).toEqual([[0, 6], 0]);
    }
  });
  it("wait for their thrower while no friend wants them, and stop waiting once the thrower has left", () => {
    const { sim, all: [ann, bo] } = room(0, 40), have = (m: Member) => m.maker.slots.reduce((n, s) => n + (s?.item === "umbrite" ? s.count : 0), 0);
    for (let i = 0; i < 30; i++) step(sim);
    addItem(ann.maker.slots, "umbrite", 6); const slot = ann.maker.slots.findIndex((s) => s?.item === "umbrite");
    step(sim, ann, [{ type: "dropStack", slot, count: 6 }], still({ pitch: 0 }));
    for (let i = 0; i < 600; i++) step(sim);
    expect([have(ann), sim.drops.length]).toEqual([0, 1]);
    ann.maker.x = sim.drops[0].x; ann.maker.z = sim.drops[0].z; for (let i = 0; i < 30; i++) step(sim);
    expect([have(ann), sim.drops.length]).toEqual([6, 0]);
    step(sim, ann, [{ type: "dropStack", slot: ann.maker.slots.findIndex((s) => s?.item === "umbrite"), count: 6 }], still({ pitch: 0 }));
    ann.present = false; for (let i = 0; i < 60; i++) step(sim, bo);
    expect(sim.drops[0].cast).toBeUndefined(); expect(have(bo)).toBe(0);
  });

  it("add up, whatever eight makers do to them", () => {
    const KINDS = ["wayspark", "umbrite", "raw_iron", "storm_veil", "iron_helmet"], r = new Rng(7), { sim, all } = room(0, 30, 60, 90, 120, 150, 180, 210), met: Record<string, number> = {}, boxes = all.map((_, i) => [i * 30 + 3, F + 1, 3] as const);
    for (const m of all) for (const k of KINDS) addItem(m.maker.slots, k, k === "iron_helmet" ? 1 : 5);
    for (const [x, y, z] of boxes) { sim.land.setBlock(x, y, z, makeState(BLOCK.chest)); sim.containerAt(x, y, z); }
    const total = () => { const n: Record<string, number> = Object.fromEntries(KINDS.map((k) => [k, 0])); for (const s of [...sim.drops, ...all.flatMap((m) => m.maker.slots), ...[...sim.containers.values()].flat()]) if (s && s.item in n) n[s.item] += s.count; return n; };
    const first = total();
    let left: Member | null = null;
    for (let t = 0; t < Number(import.meta.env.VITE_LONG ?? 2400); t++) {
      if (t % 200 === 0) sim.dayTick = r.next() < 0.6 ? NIGHT : DAY;
      for (const m of all) {
        const p = m.maker, orders: Command[] = [];
        if (r.next() < 0.1) orders.push({ type: "dropStack", slot: r.int(0, 45), count: r.next() < 0.8 ? 1 : 99 });
        // They look into the chest beside them, or into the one of a friend who stands there too, and shove things about.
        const at = (): number => (r.next() < 0.4 ? SLOT.box + r.int(0, CHEST - 1) : r.int(0, SLOT.grid + GRID - 1)), box = boxes.find(([x]) => Math.abs(x - p.x) < 5);
        if (box && !m.open && r.next() < 0.05) { m.open = { station: "chest", x: box[0], y: box[1], z: box[2] }; met.boxes = (met.boxes ?? 0) + 1; }
        if (r.next() < 0.2) orders.push(r.next() < 0.3 ? { type: "sendStack", from: at() } : { type: "moveStack", from: at(), to: at(), count: r.int(1, 9) });
        if (r.next() < 0.02) orders.push(r.next() < 0.5 ? { type: "closeContainer" } : { type: "clearGrid" });
        if (r.next() < 0.01) { const o = all[r.int(0, 7)].maker; p.x = o.x; p.z = o.z; met.visits = (met.visits ?? 0) + 1; }
        if (r.next() < 0.002) { p.shield = 0; sim.as(m, 1, () => harm(sim, sim.player, 99, "fall")); met.faints = (met.faints ?? 0) + 1; }
        const away = m === left;
        for (let i = 0; i < 3; i++) if (away) sim.idle(m, i); else sim.play(m, still({ moveX: r.int(-1, 1), moveZ: r.int(-1, 1), yaw: r.range(-3, 3), jump: r.next() < 0.2 }), i ? [] : orders, i, 0);
        m.present = !away; if (away) p.shield = Math.max(p.shield, 60);
        if (Math.abs(p.z) > 11 || p.y < F) { p.x = p.home.x; p.y = p.peak = F + 1; p.z = 0.5; }
      }
      if (t % 300 === 0) left = r.next() < 0.5 ? all[r.int(0, 7)] : null;
      for (const o of sim.drops) o.age = Math.min(o.age, 200);                // nothing wears away in this one
      sim.advance();
      const now = total();
      for (const k of KINDS) if (now[k] !== first[k]) throw new Error(`step ${t}: ${k} went from ${first[k]} to ${now[k]}`);
      expect(sim.drops.length).toBeLessThanOrEqual(DROP.cap);
    }
    for (const k of ["faints", "boxes", "visits"]) expect(met[k], k).toBeGreaterThan(2);
  }, 300_000);
});

describe("a night in a low room", () => {
  it("ends with everybody inside, also for whoever waited for the others and whoever got up early", () => {
    for (const early of [false, true]) {
      const { sim, all } = room(0, 2), put = (x: number, y: number, z: number, key: string) => sim.land.setBlock(x, y, z, makeState(BLOCK[key]));
      for (let x = -3; x <= 5; x++) for (let z = -3; z <= 3; z++) for (let y = 1; y <= 3; y++) put(x, F + y, z, y === 3 || x === -3 || x === 5 || Math.abs(z) === 3 ? "stone_bricks" : "air");
      for (const x of [0, 3]) { const foot = [0, 1, 2, 3].map((v) => makeState(BLOCK.bed, v)).find((b) => partner(b, x, F + 1, 2)!.z === 1)!; sim.land.setBlock(x, F + 1, 2, foot); sim.land.setBlock(x, F + 1, 1, partner(foot, x, F + 1, 2)!.state); }
      sim.setBlock(1, F + 1, 2, makeState(BLOCK.lantern), 1); sim.dayTick = NIGHT; sim.advance();
      sim.as(all[0], all[0].id, () => sim.beginRest(sim.player, { x: 0, y: F + 1, z: 2 })); if (!early) sim.as(all[1], all[1].id, () => sim.beginRest(sim.player, { x: 3, y: F + 1, z: 2 }));
      expect(all.map((m) => m.maker.rest > 0)).toEqual([true, !early]);
      for (let i = 0; i < 120; i++) { for (const m of all) for (let k = 0; k < 3; k++) sim.play(m, still({ jump: early && i === 100 }), [], k, 0); sim.advance(); }
      expect(sim.phase < 0.1).toBe(!early); expect(all.map((m) => m.maker.health)).toEqual([MOST.health, MOST.health]);
      for (const { maker: p } of all) { expect(p.rest).toBe(0); expect(p.y).toBeLessThan(F + 1.6); expect([p.x > -2, p.x < 5, Math.abs(p.z) < 3]).toEqual([true, true, true]); }
    }
  });
});
