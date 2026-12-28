/**
 * What a room makes of the pace of its players: whoever digs in step is guessed right every time, also over a slow line, and nobody gets ahead by
 * sending more ticks than time has passed. In real time a crowded machine takes ticks away from one player and not from the other, and
 * then such a measure says nothing. So the room, the line and the players run on a clock of their own, and every run is the same run.
 */
import { FastRooms } from "../server/testing/fast-room";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { Bot } from "../server/testing/bots";
import { memberOf, put } from "../server/testing/hall";
import { WorldRoom } from "../server/room";
import { MOVE } from "../src/sim/tuning";

let rooms: FastRooms;
const until = (...a: Parameters<FastRooms["until"]>) => rooms.until(...a), sleep = (ms: number) => rooms.sleep(ms);
const join = (name: string, code: string, delay: number, mode?: "journey" | "workshop") => rooms.join(name, code, delay, mode && { create: { seed: 42, mode, name: "Pace" } });
const settled = (list: Bot[]) => until("all worlds to agree", () => new Set(list.map((b) => b.world.hash())).size === 1 && list.every((b) => b.sim.ledger.guessing === 0));
beforeAll(async () => { rooms = await FastRooms.open(); }, 300_000);
afterEach(() => rooms.clear());
afterAll(async () => { expect(await rooms.close()).toEqual([]); });

describe("players in step with the room", () => {
  it("two who dig at the same time are never put right", async () => {
    const code = Bot.code(), ann = await join("Ann", code, 1, "journey"), bo = await join("Bo", code, 1);
    await until("both to see each other", () => ann.sim.others().length === 1 && bo.sim.others().length === 1);
    for (const b of [ann, bo]) b.hold({ pitch: -1.5, primary: true });
    await until("some digging", () => ann.world.edits.size >= 6 && bo.world.edits.size >= 6, 20_000);
    for (const b of [ann, bo]) b.hold({ primary: false });
    await settled([ann, bo]);
    for (const b of [ann, bo]) expect(b.sim.corrections, b.name).toEqual({ count: 0, largest: 0, refused: 0 });
  }, 300_000);

  it("a slow line feels like no line at all to the one who digs, builds and walks", async () => {
    const code = Bot.code(), ann = await join("Ann", code, 1, "workshop"), bo = await join("Bo", code, 70);
    await until("both", () => ann.sim.others().length === 1);
    bo.commands.push({ type: "take", item: "dirt", count: 50 });
    await sleep(700);
    let n = 0;
    bo.plan = () => { n++; bo.hold({ yaw: n * 0.02, pitch: -1.1, moveZ: 1, sprint: n % 200 < 60, jump: n % 90 < 5, primary: n % 120 < 50, secondary: n % 120 > 60 }); };
    const size = bo.world.edits.size;
    await until("a block to change here before the room can have answered", () => bo.world.edits.size > size && bo.sim.ledger.guessing > 0);
    await sleep(5000);
    bo.plan = null; bo.hold({ moveZ: 0, primary: false, secondary: false, jump: false, sprint: false });
    await settled([ann, bo]);
    expect(bo.world.edits.size).toBeGreaterThan(8);
    expect(bo.sim.corrections).toEqual({ count: 0, largest: 0, refused: 0 });
  }, 300_000);
});

describe("a client that sends more ticks than time has passed", () => {
  it("is hardly faster than an honest one, and is sent away when it goes on", async () => {
    const code = Bot.code(), ann = await join("Ann", code, 1, "workshop"), eve = await join("Eve", code, 1), room = WorldRoom.open.get(code)!;
    await until("both", () => ann.sim.others().length === 1);
    /** Blocks that the room moves this body in two seconds, high above the land. For each tick of time the client plays `times` ticks. */
    const fly = async (b: Bot, times: number): Promise<number> => {
      const m = memberOf(room, b.name), { maker } = m, s = room.sim.land.spawn;
      put(room, m, s.x, 112, s.z);
      b.hold({ flyToggle: true }); await sleep(100); b.hold({ flyToggle: false }); await sleep(900);
      expect(maker.y, `${b.name} is up there`).toBeGreaterThan(100);
      const from = { x: maker.x, z: maker.z };
      b.hold({ moveZ: 1 });
      if (times > 1) b.plan = () => { for (let i = 1; i < times; i++) b.sim.step(b.input); };
      await sleep(2000);
      return Math.hypot(maker.x - from.x, maker.z - from.z);
    };
    const honest = await fly(ann, 1), fast = await fly(eve, 3);
    console.log(`two seconds of flight: honest ${honest.toFixed(1)} blocks, tripled ticks ${fast.toFixed(1)} blocks`);
    // The honest one gets all that time gives, or the comparison would be worth nothing.
    expect(honest).toBeGreaterThan(2 * MOVE.fly * 0.9);
    // The room allows a twentieth more than real time and forty ticks at once for catching up, which is 1.4 times in two seconds.
    expect(fast).toBeLessThan(honest * 1.45);
    // What is too many is lost, and whoever goes on like that has to go.
    await until("the room to hang up", () => eve.play.status === "closed");
    expect(eve.play.why).toBe("bad_request"); expect(ann.play.status).toBe("playing");
  }, 300_000);
});
