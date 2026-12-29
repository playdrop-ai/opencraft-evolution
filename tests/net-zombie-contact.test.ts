/** A zombie's blow over a line: its hands are down in the moment in which it hurts, however far in the past the others are drawn. Real clients, a real room, a clock of their own. */
import { FastRooms } from "../server/testing/fast-room";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import "../server/testing/quiet";
import { TICK_HZ, ZOMBIE_WINDUP, makeState } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { CREATURES } from "../src/content/creatures";
import { newCode } from "../src/net";
import { Blow } from "../src/net/playout";
import { holds, type Creature } from "../src/sim/creatures/brain";
import { WorldRoom } from "../server/room";
import type { Bot } from "../server/testing/bots";

const FLOOR = 90, TICK = 1 / TICK_HZ;
interface Frame { tick: number; action: string; time: number; x: number; z: number; hurt: boolean; flinch: number; behind: number }

describe("a zombie's blow over a line", () => {
  let rooms: FastRooms;
  const until = (...a: Parameters<FastRooms["until"]>) => rooms.until(...a), sleep = (ms: number) => rooms.sleep(ms);
  beforeAll(async () => { rooms = await FastRooms.open(); }, 300_000);
  afterEach(() => rooms.clear());
  afterAll(async () => { expect(await rooms.close()).toEqual([]); });

  /** Night on a flat floor high above the land. Everybody stands three steps from the next, and nothing else is alive. */
  async function stage(names: string[], delay: number) {
    const code = newCode(), bots: Bot[] = [];
    for (const [i, name] of names.entries()) bots.push(await rooms.join(name, code, delay, i ? {} : { create: { seed: 42, mode: "journey", name: "Stage" } }));
    const { sim } = WorldRoom.open.get(code)!, members = names.map((n) => [...sim.members].find((m) => m.name === n)!);
    sim.lively = false; sim.creatures = []; sim.dayTick = 14000;
    for (let x = -6; x <= 8; x++) for (let z = -6; z <= 6; z++) sim.land.setBlock(x, FLOOR, z, makeState(BLOCK.stone_bricks));
    members.forEach((m, i) => { Object.assign(m.maker, { x: 0.5 + i * 3, y: FLOOR + 1, z: 0.5, vx: 0, vy: 0, vz: 0, peak: FLOOR + 1 }); m.moved++; });
    await until("everyone on the stage", () => bots.every((b, i) => Math.abs(b.sim.player.y - FLOOR - 1) < 0.01 && Math.abs(b.sim.player.x - 0.5 - i * 3) < 0.01 && b.world.edits.size === sim.land.edits.size));
    return { sim, members, bots };
  }
  /** One zombie comes at Ann and strikes once. What each page draws of it, tick by tick. `seen` runs once, as soon as Ann sees the arms go up. */
  async function blow(s: Awaited<ReturnType<typeof stage>>, seen: (c: Creature) => void = () => undefined) {
    for (const m of s.members) m.maker.shield = 0;
    const c = s.sim.addCreature("zombie", 0.5, FLOOR + 1, -3); Object.assign(c, { ground: true, angry: 5, yaw: Math.PI, pyaw: Math.PI });
    const films = s.bots.map((): Frame[] => []); let told = false;
    s.bots.forEach((b, i) => { b.plan = () => {
      const hurt = b.sim.drain().some((e) => e.type === "hurt" && e.target === b.sim.player.id), a = b.sim.view(1).actors.find((o) => o.id === c.id);
      if (c.action === "strike") c.cool = 99;                                 // one is enough
      if (!a) return;
      films[i].push({ tick: b.sim.tick, action: a.action, time: a.actionTime, x: a.x, z: a.z, hurt, flinch: b.sim.others()[0]?.hurt ?? 0, behind: b.sim.playout.latest - b.sim.playout.at });
      if (!i && !told && a.action === "strike") { told = true; seen(c); }
    }; });
    await until("the arms to go up", () => told); await sleep(1600);
    for (const b of s.bots) b.plan = null;
    return films;
  }
  /** The frames of its one blow: in one piece, forward only, and with the body never off its smooth way. */
  function whole(film: Frame[]): Frame[] {
    const from = film.findIndex((f) => f.action === "strike"), rest = film.slice(from), n = rest.findIndex((f) => f.action !== "strike"), list = rest.slice(0, n);
    expect(from).toBeGreaterThan(0); expect(n).toBeGreaterThan(0);
    expect(rest.slice(n).filter((f) => f.action === "strike"), "it strikes once").toEqual([]);
    for (let i = 1; i < list.length; i++) expect(list[i].time).toBeGreaterThanOrEqual(list[i - 1].time - 1e-9);
    for (let i = 1; i < film.length; i++) if (film[i].tick === film[i - 1].tick + 1) expect(Math.hypot(film[i].x - film[i - 1].x, film[i].z - film[i - 1].z), `step at ${film[i].tick}`).toBeLessThan(CREATURES.zombie.run * TICK * 2);
    return list;
  }
  // The stage puts Ann at (.5, .5) before knockback. The zombie stops
  // one arm's reach away with its weight 20 cm forward.
  const gap = (hit: Frame) => Math.hypot(hit.x - 0.5, hit.z - 0.5) - (holds("zombie") - 0.2);
  const contact = (list: Frame[]) => { const hits = list.filter((f) => f.hurt); expect(hits).toHaveLength(1); return hits[0]; };

  it.each([2, 50, 130])("has its hands down when it hurts, and shows its arms at once, with %i ms each way", async (delay) => {
    const [film] = await blow(await stage(["Ann"], delay)), list = whole(film), hit = contact(list);
    // The first picture of it comes a step or two after it began. Playout alone would show it nine ticks later still.
    expect(list[0].time).toBeLessThan(7 * TICK); expect(Math.abs(hit.time - ZOMBIE_WINDUP)).toBeLessThan(2.5 * TICK);
    expect(Math.abs(gap(hit))).toBeLessThan(0.08);
    expect(hit.behind).toBeGreaterThan(3); expect(hit.tick - list[0].tick).toBeGreaterThanOrEqual(11);
    // The hands stay on for a moment, and then it goes on.
    const end = list[list.length - 1]; expect(end.time).toBeGreaterThan(ZOMBIE_WINDUP + 0.12); expect(end.time).toBeLessThan(ZOMBIE_WINDUP + 0.4);
  }, 300_000);

  it("does so as well when an uneven line has put everybody far into the past", async () => {
    const s = await stage(["Ann"], 40), [cable] = rooms.cables;
    for (let i = 0; i < 3; i++) { cable.stall(300); await sleep(500); }
    const [film] = await blow(s), list = whole(film), hit = contact(list);
    expect(Math.abs(gap(hit))).toBeLessThan(0.08);
    expect(s.bots[0].sim.playout.delay).toBeGreaterThan(9); expect(hit.behind).toBeGreaterThan(12);
    expect(list[0].time).toBeLessThan(7 * TICK); expect(Math.abs(hit.time - ZOMBIE_WINDUP)).toBeLessThan(2.5 * TICK);
  }, 300_000);

  it("keeps its hands in the contact while the word of it is late", async () => {
    const s = await stage(["Ann"], 40), [film] = await blow(s, () => rooms.cables[0].stall(400)), list = whole(film), hit = contact(list);
    const waits = list.filter((f) => f.tick < hit.tick && Math.abs(f.time - ZOMBIE_WINDUP) < 1.5 * TICK);
    expect(waits.length).toBeGreaterThan(6); expect(Math.abs(hit.time - ZOMBIE_WINDUP)).toBeLessThan(2.5 * TICK);
  }, 300_000);

  it("uses the visible zombie's tick when a player counters a lunge after a burst of late packets", async () => {
    const { sim, members: [m], bots: [b] } = await stage(["Ann"], 40);
    m.maker.slots[0] = { item: "iron_sword", count: 1 };
    for (let i = 0; i < 3; i++) { rooms.cables[0].stall(300); await sleep(500); }
    expect(b.sim.player.slots[0]?.item).toBe("iron_sword");
    expect(b.sim.playout.delay).toBeGreaterThan(18);
    m.maker.shield = 0;
    const c = sim.addCreature("zombie", 0.5, FLOOR + 1, -3);
    Object.assign(c, { ground: true, angry: 5, yaw: Math.PI, pyaw: Math.PI });
    let raised = -1, seq = -1, background = 0;
    const played = vi.spyOn(sim, "play");
    b.plan = () => {
      const foe = b.sim.view(1).actors.find(a => a.id === c.id);
      if (raised < 0 && foe?.action === "strike") raised = b.sim.tick;
      b.hold({ yaw: 0, pitch: -0.1, primary: raised >= 0 && b.sim.tick === raised + 5 });
      if (b.sim.player.stroke?.left === 1) {
        seq = b.sim.seq + 1;
        background = b.sim.playout.at;
      }
    };
    await until("the reply to the counter", () => seq > 0 && b.sim.answered >= seq);
    b.plan = null;
    const turn = played.mock.calls.find(([, input]) => input.tick === seq);
    played.mockRestore();
    expect(turn).toBeDefined();
    expect(turn![4] - background).toBeGreaterThan(4);
    expect(c.health).toBeLessThan(CREATURES.zombie.health);
  }, 300_000);

  it("lowers its arms as soon as the blow is broken off, and does not raise them again out of the past", async () => {
    const [film] = await blow(await stage(["Ann"], 20), (c) => Object.assign(c, { mood: "idle", clock: 0, action: "idle", cool: 99 })), list = whole(film);
    expect(film.some((f) => f.hurt)).toBe(false); expect(list[list.length - 1].time).toBeLessThan(ZOMBIE_WINDUP);
  }, 300_000);

  it("at a friend it stays in the past, where the friend is seen to flinch", async () => {
    const [mine, theirs] = await blow(await stage(["Ann", "Bo"], 50)), own = whole(mine), far = whole(theirs), hit = contact(own);
    expect(Math.abs(hit.time - ZOMBIE_WINDUP)).toBeLessThan(2.5 * TICK); expect(theirs.some((f) => f.hurt)).toBe(false);
    const flinch = far.find((f) => f.flinch > 0.5)!; expect(flinch).toBeDefined();
    expect(flinch.time).toBeGreaterThan(ZOMBIE_WINDUP - 4 * TICK); expect(flinch.time).toBeLessThan(ZOMBIE_WINDUP + 5 * TICK);
  }, 300_000);
});

describe("the clock of one blow", () => {
  it("picks up an attack redirected during the windup, never after impact", () => {
    const b = new Blow(), contact = 100 + Math.round(ZOMBIE_WINDUP * TICK_HZ);
    b.begins(100, false, 93, 102);
    b.begins(100, true, 99, 108);
    expect(b.mine).toBe(true);
    expect(b.hands(112, 108, Infinity)).toBe(112);
    const observer = new Blow();
    observer.begins(100, false, 93, 102);
    observer.begins(100, true, contact - 8, contact);
    expect(observer.mine).toBe(false);
  });

  it("waits in the contact for the room, never goes back, stops with its owner, and starts anew with the next", () => {
    const b = new Blow(), LANDS = 100 + Math.round(ZOMBIE_WINDUP * TICK_HZ); b.begins(100, true);
    expect(b.hands(104, 102, Infinity)).toBe(104); expect(b.hands(101, 102, Infinity)).toBe(104);
    expect(b.hands(LANDS + 9, LANDS - 2, Infinity)).toBe(LANDS); expect(b.hands(LANDS + 9, LANDS, Infinity)).toBe(LANDS + 9);
    b.begins(100, false); expect([b.since, b.mine]).toEqual([100, true]);
    b.begins(170, true); expect(b.hands(173, 172, Infinity)).toBe(173); expect(b.hands(180, 178, 176)).toBe(176);
    b.begins(240, false); expect([b.mine, b.ahead]).toEqual([false, 170]);
  });
});
