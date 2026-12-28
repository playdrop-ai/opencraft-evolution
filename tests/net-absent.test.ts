/** What the makers of one world may count on from each other and from the room: a fair share of the ground, and no harm while the line is gone. */
import { describe, expect, it, vi } from "vitest";
import "../server/testing/quiet";
import { MOST, makeState, type PlayerInput } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { ITEMS } from "../src/content/items";
import { NO_INPUT } from "../src/sim";
import { DROP } from "../src/sim/tuning";
import { AIR, WATER } from "../src/sim/variants";
import { restoreWorld, stateOf } from "../server/keeping";
import { Land } from "../server/land";
import { Member, saveMember } from "../server/member";
import { MemoryStore } from "../server/store/memory";
import { WorldRoom } from "../server/room";
import { SharedSim } from "../server/shared-sim";
import { Bot, Line, sleep, until } from "../server/testing/bots";
import { memberOf, put } from "../server/testing/hall";
import { openHost } from "../server/testing/host";

/** A stone floor high over the camp, with makers on it, `apart` blocks from each other. */
function table(n: number, apart = 3) {
  const sim = new SharedSim(new Land(42), "journey"), s = sim.land.spawn, y = Math.floor(s.y) + 24, x = Math.floor(s.x), z = Math.floor(s.z);
  sim.lively = false; sim.dayTick = 3000;
  const makers = Array.from({ length: n }, (_, i) => {
    const at = { x: x + i * apart + 0.5, y, z: z + 0.5 }, m = new Member(i, String(i + 1), `M${i}`, sim.newMaker(at));
    for (let a = -2; a <= 2; a++) for (let c = -2; c <= 2; c++) sim.setBlock(x + i * apart + a, y - 1, z + c, makeState(BLOCK.stone_bricks), 0);
    Object.assign(m.maker, at); m.maker.peak = y; m.present = true; sim.members.add(m);
    return m;
  });
  return { sim, makers, x, y, z };
}

describe("things on the ground", () => {
  const kinds = ITEMS.map((i) => i.key).filter((k) => k !== "umbrite").slice(0, 60);
  /** The second maker empties a pack that never ends, one kind of thing after another, `far` blocks from the first. */
  const clutter = (far: number) => {
    const { sim, makers: [ann, bo], y, z } = table(2, far), at = bo.maker;
    ann.maker.x -= 1.9; ann.maker.shield = bo.maker.shield = 0;
    sim.as(ann, 1, () => { sim.toss("umbrite", 30, ann.maker.x + 3.5, y, z + 1.8, false); sim.toss("diamond_pickaxe", 1, ann.maker.x + 3.5, y, z - 0.8, false); });
    for (let i = 0; i < 400; i++) {
      sim.as(bo, 1, () => { for (let k = 0; k < 4; k++) sim.toss(kinds[(i * 4 + k) % kinds.length], 1, at.x + 30 + i % 97, y, z - 30 + (i * 4 + k) % 61, false); });
      sim.advance();
      expect(sim.drops.length).toBeLessThanOrEqual(DROP.cap + 4);
    }
    return { sim, ann, bo };
  };
  const hers = (sim: SharedSim) => sim.drops.filter((d) => d.item === "umbrite" || d.item === "diamond_pickaxe").map((d) => [d.item, d.count]).sort();

  for (const far of [80, 6]) it(`of one maker are not swept away by what a friend throws down ${far === 6 ? "beside them" : "far away"}`, () => {
    const { sim } = clutter(far);
    expect(sim.drops.length).toBeGreaterThan(DROP.cap - 8);
    expect(hers(sim)).toEqual([["diamond_pickaxe", 1], ["umbrite", 30]]);
  });

  it("know who let them fall, but not in the next room, where the seats are given out anew", () => {
    const { sim, makers: [, bo] } = table(2);
    const own = sim.as(bo, 1, () => sim.toss("umbrite", 1, bo.maker.x, bo.maker.y, bo.maker.z)), world = sim.toss("umbrite", 1, 0, 90, 0);
    expect([own, world].map((d) => (d as { by?: number }).by)).toEqual([bo.id, undefined]);
    const next = new SharedSim(new Land(42), "journey");
    restoreWorld(next, { code: "AAAA", owner: "1", name: "W", seed: 42, gen: 1, mode: "journey", epoch: "e", rev: 1, state: JSON.parse(JSON.stringify(stateOf(sim))), regions: [] });
    expect(next.drops.map((d) => (d as { by?: number }).by)).toEqual([undefined, undefined]);
  });
});

describe("a maker whose line is gone", () => {
  it("does not drown while the place is held, and somebody who dives for that long does", () => {
    const { sim, makers: [away, diver], x, y, z } = table(2, 6);
    for (const [m, i] of [[away, 0], [diver, 6]] as const) {
      for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) for (let b = 0; b < 9; b++) sim.land.setBlock(x + i + a, y + b, z + c, makeState(a || c ? BLOCK.stone_bricks : WATER));
      sim.land.setBlock(x + i, y + 9, z, makeState(BLOCK.stone_bricks));
      m.maker.y = y + 3;
    }
    away.present = false;
    let fainted = false;
    for (let step = 0; step < 60 * 20; step++) {
      away.maker.shield = 60;                                                // as the room does it
      for (let i = 0; i < 3; i++) { sim.idle(away, i); if (!fainted) sim.play(diver, { ...NO_INPUT, crouch: true }, [], i, 0); }
      fainted ||= diver.stats.faints > 0;
      sim.advance();
    }
    expect(away.maker.under).toBe(true);
    expect([away.stats.faints, away.maker.health]).toEqual([0, MOST.health]);
    expect(fainted).toBe(true);
  });
});

describe("a moment without news from the hands", () => {
  const holding = (m: Member, x: number, y: number, z: number): PlayerInput => { const p = m.maker, dx = x - p.x, dz = z - p.z; return { ...NO_INPUT, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(y - p.y - 1.62, Math.hypot(dx, dz)), slot: p.slot, secondary: true }; };

  it("does not press a button again that was down all the time", () => {
    const { sim, makers: [ann], x, y, z } = table(1);
    sim.setBlock(x + 2, y, z, makeState(BLOCK.chest), 0);
    const input = holding(ann, x + 2.1, y + 0.4, z + 0.5), hold = (n: number) => { for (let i = 0; i < n; i++) sim.play(ann, input, [], i % 3, 0); };
    hold(6);
    expect(ann.open?.station).toBe("chest");
    ann.open = null;
    for (let gap = 0; gap < 5; gap++) { for (let i = 0; i < 9; i++) sim.idle(ann, i % 3); hold(3); }
    expect(ann.open).toBeNull();
    // Let go, and the next touch is a new one.
    sim.play(ann, { ...input, secondary: false }, [], 0, 0); hold(2);
    expect(ann.open).toMatchObject({ station: "chest" });
  });

  it("does not end a row of blocks", () => {
    const { sim, makers: [ann], x, y, z } = table(1);
    ann.maker.slots[0] = { item: "stone_bricks", count: 40 };
    const input = holding(ann, x + 1.8, y, z + 0.5);
    for (let i = 0; i < 12; i++) sim.play(ann, input, [], i % 3, 0);
    const { row } = ann.maker;
    expect(row).toBeTruthy();
    for (let i = 0; i < 12; i++) sim.idle(ann, i % 3);
    expect(ann.maker.row).toBe(row);
    sim.play(ann, input, [], 0, 0);
    expect(ann.maker.row).toBe(row);
    // Nobody comes back to a row that is half drawn.
    ann.maker.pressDone = true;
    expect(saveMember(ann).maker).toMatchObject({ row: null, pressDone: false, useWas: false });
  });

  it("lets no arrow go, no bite fall and no block mend", () => {
    const { sim, makers: [ann], x, y, z } = table(1), p = ann.maker, quiet = () => { for (let i = 0; i < 60; i++) sim.idle(ann, i % 3); };
    const hold = (n: number, more: Partial<PlayerInput>) => { for (let i = 0; i < n; i++) sim.play(ann, { ...NO_INPUT, slot: p.slot, pitch: 0.4, ...more }, [], i % 3, 0); };
    const have = (item: string) => p.slots.reduce((n, s) => n + (s?.item === item ? s.count : 0), 0);
    p.slots[0] = { item: "bow", count: 1 }; p.slots[1] = { item: "arrow", count: 5 };
    hold(30, { secondary: true }); const { draw } = p; quiet();
    expect([p.draw, sim.shots.length]).toEqual([draw, 0]);
    hold(40, { secondary: true }); hold(1, {}); expect([sim.shots.length, have("arrow")]).toEqual([1, 4]);
    // A bite takes as long as ever, and one loaf is one loaf.
    p.slots[0] = { item: "bread", count: 5 }; p.food = 6; hold(20, { secondary: true });
    const left = p.meal!.left; quiet(); expect([p.meal?.left, have("bread")]).toEqual([left, 5]);
    hold(left + 90, { secondary: true }); expect([have("bread"), p.food > 9]).toEqual([4, true]);
    // The furnace two steps ahead comes down with the same strokes as without the silence.
    const work = (silent: boolean) => {
      sim.setBlock(x + 2, y, z, makeState(BLOCK.furnace), 0); p.slots[0] = { item: "stone_pickaxe", count: 1 }; hold(30, {}); // the breath after the last block is over
      const input = { ...holding(ann, x + 2.1, y + 0.4, z + 0.5), secondary: false, primary: true }; let n = 0;
      for (; sim.land.get(x + 2, y, z) !== AIR && n < 900; n++) { sim.play(ann, input, [], n % 3, 0); if (silent && n === 20) quiet(); }
      return n;
    };
    const strokes = work(false); expect(strokes).toBeGreaterThan(30); expect(work(true)).toBe(strokes);
    // Whoever is gone altogether is not seen digging for ever.
    sim.setBlock(x + 2, y, z, makeState(BLOCK.furnace), 0); hold(10, {}); hold(12, { ...holding(ann, x + 2.1, y + 0.4, z + 0.5), secondary: false, primary: true });
    expect(p.dig).toBeTruthy(); ann.present = false; quiet(); expect([p.dig, ann.digging?.amount]).toEqual([null, 0]);
  });

  it("ends with the line, and then both ends begin with empty hands", async () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const host = await openHost(0, async () => new MemoryStore()), line = await Line.open(host.url), code = Bot.code();
    const ann = await Bot.join(line.url, "Ann", code, { create: { seed: 42, mode: "journey", name: "Hands" } });
    try {
      const room = WorldRoom.open.get(code)!, { sim } = room, s = sim.land.spawn, x = Math.floor(s.x), y = Math.floor(s.y) + 24, z = Math.floor(s.z);
      sim.lively = false; sim.dayTick = 3000;
      for (let a = -2; a <= 3; a++) for (let c = -2; c <= 2; c++) sim.setBlock(x + a, y - 1, z + c, makeState(BLOCK.stone_bricks), 0);
      const me = memberOf(room, "Ann"), wall = () => [sim.land, ann.world].map((w) => [1, 2, 3].filter((a) => w.get(x + a, y, z) !== AIR));
      me.maker.slots[0] = { item: "stone_bricks", count: 9 };
      put(room, me, x + 0.5, y, z + 0.5);
      await until("Ann up there with her bricks", () => Math.abs(ann.sim.player.y - y) < 0.1 && ann.sim.player.slots[0]?.count === 9);
      await sleep(1100);                                                     // Colyseus mends no younger line
      ann.hold({ ...holding(me, x + 3.2, y, z + 0.5), slot: 0 });
      await until("the first brick", () => wall().every((w) => w.join() === "3"));
      line.cut(150);
      await until("the cut", () => ann.play.status === "reconnecting");
      await until("the way back", () => ann.play.status === "playing", 9000);
      await until("the second brick on both ends", () => wall().every((w) => w.join() === "2,3"));
      await sleep(500);
      expect(wall()).toEqual([[2, 3], [2, 3]]);
    } finally { await ann.leave(); line.close(); await host.stop(); vi.restoreAllMocks(); }
  }, 300_000);
});
