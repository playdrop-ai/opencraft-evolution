/**
 * The last blocks before somebody goes. A block stands on the page at once and in the room a moment later, so whoever leaves in that moment has seen
 * something the room has not played yet. However they go, it has to be there for the friends, and for themselves when they come back, as far as the
 * line had a chance to carry it. Rooms, lines and players run on a clock of their own, so every run is the same run.
 */
import { FastRooms } from "../server/testing/fast-room";
import "../server/testing/quiet";
import { Cable } from "../server/testing/cable";
import { cableConnector } from "../server/testing/fast";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { makeState } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { encodeInputs } from "../src/net/inputs";
import { CLIENT_RATE, LONGEST_HOLE, MAX_BATCH } from "../src/net/limits";
import { startPlatform } from "../src/platform";
import { MockPage } from "../src/platform/testing/mock-page";
import { NO_INPUT } from "../src/sim";
import { MOVE } from "../src/sim/tuning";
import { WorldRoom } from "../server/room";
import type { Seat } from "../server/seat";
import { MemoryStore } from "../server/store/memory";
import { Bot } from "../server/testing/bots";
import { memberOf, put } from "../server/testing/hall";

let rooms: FastRooms;
const store = new MemoryStore(100);
beforeAll(async () => { rooms = await FastRooms.open(async () => store); }, 300_000);
afterEach(async () => { await rooms.clear(); await rooms.sleep(70_000); });
afterAll(async () => { expect(await rooms.close()).toEqual([]); });

const TICK = 1000 / 60, here = (code: string): WorldRoom => WorldRoom.open.get(code)!;
type Edits = { edits: { list(): { cx: number; cz: number; index: number; state: number }[] } };
/** Every brick that stands in this land, by its place. The floor below is of something else. */
const bricks = (land: Edits): string[] => land.edits.list().filter((c) => c.state % 1024 === BLOCK.stone_bricks).map((c) => `${c.cx * 16 + (c.index & 15)},${c.index >> 8},${c.cz * 16 + ((c.index >> 4) & 15)}`).sort();
const inBag = (b: { slots: readonly ({ item: string; count: number } | null)[] }): number => b.slots.reduce((n, s) => n + (s?.item === "stone_bricks" ? s.count : 0), 0);

/** The same Ann each time she comes to this world, over a line of her own. */
async function ann(code: string, delay: number, create = false): Promise<{ b: Bot; line: Cable }> {
  const line = new Cable((raw, request) => rooms.host.accept(raw, request), delay); rooms.cables.push(line);
  return { b: await rooms.join("Ann", code, delay, { connector: cableConnector(line, "Ann", `ann-${code}`), ...(create && { create: { seed: 42, mode: "journey", name: "Last" } }) }), line };
}
/** Sets Ann down with bricks in her hand on a bare floor high above the land, where nothing is in the way of any block. */
async function floor(code: string, b: Bot, count = 50): Promise<void> {
  const { sim } = here(code), s = sim.land.spawn, x = Math.floor(s.x), z = Math.floor(s.z), y = Math.floor(s.y) + 30, m = memberOf(here(code), "Ann");
  sim.lively = false; sim.dayTick = 3000;
  for (let i = -6; i <= 6; i++) for (let k = -6; k <= 6; k++) for (let h = 0; h < 5; h++) sim.setBlock(x + i, y - 1 + h, z + k, h ? 0 : makeState(BLOCK.sandstone), 0);
  m.maker.slots[0] = { item: "stone_bricks", count }; put(here(code), m, x + 0.5, y, z + 0.5);
  b.hold({ ...NO_INPUT, slot: 0 });
  await rooms.until("Ann on the floor", () => Math.abs(b.sim.player.y - y) < 0.01 && inBag(b.sim.player) === count && b.world.get(x, y - 1, z) % 1024 === BLOCK.sandstone && !bricks(b.world).length);
  await rooms.sleep(1100);
}
/** One brick more, in another direction. It is over in the very tick in which the brick stands on the page. */
let turn = 0;
async function lay(b: Bot): Promise<void> {
  const n = bricks(b.world).length;
  for (let tries = 0; bricks(b.world).length === n; tries++) {
    if (tries > 60) throw new Error("no place for another brick");
    turn += 0.7; b.hold({ yaw: turn, pitch: -0.55 - 0.4 * ((turn * 3) % 1), secondary: false }); await rooms.sleep(2 * TICK);
    b.hold({ secondary: true }); await rooms.clock.run(3 * TICK, () => bricks(b.world).length > n);
  }
  b.hold({ secondary: false });
}
/** Nothing of this page runs any more. */
function still(b: Bot): void { const page = b as unknown as { timer: ReturnType<typeof setInterval> | null }; if (page.timer) clearInterval(page.timer); page.timer = null; }
/** The browser takes the page away: it says so, and then it closes the line, after everything that was sent before. */
function takeAway(b: Bot, says: (page: MockPage) => void): void {
  const page = new MockPage(), platform = startPlatform({ page }), { link } = b;
  platform.onAway.on(() => b.play.sendRest());
  still(b); says(page);
  link!.reconnection!.enabled = false; (link!.connection as unknown as { close(code: number): void }).close(1001);
}
/** A server that is far too short of time: a turn every 700 ms, and no more than four steps of them are made up for. Goes on until a good half second of Ann's ticks waits. */
async function crowded(room: WorldRoom): Promise<void> {
  const r = room as unknown as { tickOver(ms: number): void }, tickOver = r.tickOver.bind(room); let saved = 0;
  r.tickOver = (ms) => { if ((saved += ms) < 699) return; const all = saved; saved = 0; tickOver(all); };
  await rooms.until("the room to fall behind", () => [...room.seats].some((s) => s.queue.length > 40), 20_000);
}

const WAYS: Record<string, (b: Bot) => Promise<void> | void> = {
  "goes home": async (b) => { still(b); await rooms.wait(b.play.leave()); },
  // Its SDK leaves the very room object the game holds, and the page plays on until the room has said goodbye.
  "is taken out by PlayDrop when the party starts again": async (b) => { b.hold({ secondary: true }); await rooms.wait(b.link!.leave(true)); },
  "closes the tab": (b) => takeAway(b, (page) => page.leave()),
  "is on a phone that only hides the page before it is gone": (b) => takeAway(b, (page) => page.show(false)),
};
describe("the last blocks of somebody who", () => {
  for (const [how, go] of Object.entries(WAYS)) for (const delay of [1, 60]) it(`${how}, over a line of ${delay} ms`, async () => {
    const code = Bot.code(), lost: string[] = [];
    // Three in a row, so that not each of them can have a message of its own, and then at any moment between two messages and two steps of the room.
    for (let round = 0; round < 6; round++) {
      const { b } = await ann(code, delay, round === 0); await floor(code, b);
      for (let i = 0; i < 3; i++) await lay(b);
      await rooms.sleep(round * TICK);
      const room = here(code); await go(b);
      const seen = bricks(b.world), left = inBag(b.sim.player); still(b);
      await rooms.wait(b.play.leave()); await rooms.sleep(2 * delay + 200);
      if (room.seats.size) await rooms.until("the end of the room", () => !here(code), 70_000);
      const back = await ann(code, 1), now = new Set(bricks(back.b.world));     // the next room has read what the last one wrote
      lost.push(...seen.filter((c) => !now.has(c)).map((c) => `round ${round}: ${c}`)); if (inBag(back.b.sim.player) !== left) lost.push(`round ${round}: ${left} bricks in the bag, and then ${inBag(back.b.sim.player)}`);
      await rooms.clear(); await rooms.until("the end of the room", () => !here(code));
    }
    expect(lost).toEqual([]);
  }, 300_000);

  it("leaves a room that is a second behind", async () => {
    const code = Bot.code(), { b } = await ann(code, 1, true); await floor(code, b); await crowded(here(code));
    for (let i = 0; i < 6; i++) await lay(b);
    expect([...here(code).seats][0].queue.length).toBeLessThan(LONGEST_HOLE);
    const seen = bricks(b.world), { land } = here(code).sim; await rooms.wait(b.leave());
    expect(seen.filter((c) => !bricks(land).includes(c))).toEqual([]);
  }, 300_000);

  it("loses the line, as soon as it has carried them", async () => {
    const lost: string[] = [];
    for (const delay of [1, 60]) {
      const code = Bot.code(), { b, line } = await ann(code, delay, true); await floor(code, b);
      for (let round = 0; round < 8; round++) {
        await lay(b); await rooms.sleep(delay + 2 + round * 6);
        const seen = bricks(b.world); line.cut(300);
        await rooms.until("the break", () => b.play.status === "reconnecting"); await rooms.until("the way back", () => b.play.status === "playing", 20_000); await rooms.sleep(1100);
        const there = bricks(here(code).sim.land), page = bricks(b.world);
        lost.push(...seen.filter((c) => !there.includes(c)).map((c) => `${delay} ms, round ${round}, in the room: ${c}`), ...seen.filter((c) => !page.includes(c)).map((c) => `${delay} ms, round ${round}, on the page: ${c}`));
      }
      await rooms.clear();
    }
    expect(lost).toEqual([]);
  }, 300_000);

  it("stays while the room hands over to the next one", async () => {
    const code = Bot.code(), { b } = await ann(code, 1, true); await floor(code, b); const room = here(code); await crowded(room);
    for (let i = 0; i < 6; i++) await lay(b);
    await rooms.sleep(100); b.hold({ secondary: false });
    const seen = bricks(b.world); expect(bricks(room.sim.land).length).toBeLessThan(seen.length); await rooms.wait(room.handOver());
    await rooms.until("the next room", () => !!here(code) && here(code) !== room && b.play.status === "playing", 20_000);
    expect(seen.filter((c) => !bricks(here(code).sim.land).includes(c))).toEqual([]);
  }, 300_000);

  it("goes when everything else has been saved long ago", async () => {
    const code = Bot.code(), { b } = await ann(code, 1, true); await floor(code, b); await rooms.sleep(20_000);
    await lay(b); const seen = bricks(b.world); still(b); await rooms.wait(b.play.leave()); await rooms.until("the end of the room", () => !here(code), 70_000);
    const back = await ann(code, 1); expect(bricks(back.b.world)).toEqual(seen);
  }, 300_000);

  it("opens the world on another device, which takes the place over", async () => {
    const code = Bot.code(), { b } = await ann(code, 1, true); await floor(code, b); await crowded(here(code));
    for (let i = 0; i < 6; i++) await lay(b);
    await rooms.sleep(100);
    const seen = bricks(b.world);
    const { b: phone } = await ann(code, 1); await rooms.until("the first page to hear of it", () => b.play.status === "closed");
    expect([seen.filter((c) => !bricks(here(code).sim.land).includes(c)), seen.filter((c) => !bricks(phone.world).includes(c)), inBag(phone.sim.player)]).toEqual([[], [], 50 - seen.length]);
  }, 300_000);
});

/** Lays one row of bricks after the other and never stops. Returns every brick that has stood on the page since then. */
function rows(b: Bot): Set<string> {
  const seen = new Set<string>(); let n = 0;
  b.plan = () => {
    const t = ++n % 58, k = Math.floor(n / 58) % 8, dz = [-5, -4, -3, -2, 5, 4, 3, 2][k], dx = (k % 2 ? -1 : 1) * (Math.min(1, t / 48) * 9 - 4.5);
    b.hold({ yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(-1.58, Math.hypot(dx, dz)), secondary: t > 1 && t < 54 });
    for (const c of bricks(b.world)) seen.add(c);
  };
  return seen;
}
describe("a line that stands still", () => {
  for (const ms of [2600, 6000, 9500]) it(`for ${ms} ms, and then carries everything, takes no brick away`, async () => {
    const lost: string[] = [];
    for (const then of ["stays", "goes at once", "goes a little later"] as const) {
      const code = Bot.code(), { b, line } = await ann(code, 40, true); await floor(code, b); const { land } = here(code).sim, seen = rows(b);
      await rooms.sleep(1000); line.stall(ms); await rooms.sleep(ms + (then === "goes a little later" ? 1500 : -5));
      for (const c of bricks(b.world)) seen.add(c);
      b.plan = null; b.hold({ secondary: false }); expect(seen.size).toBeGreaterThan(ms / 230);
      if (then === "stays") { await rooms.sleep(20_000); const page = new Set(bricks(b.world)); lost.push(...[...seen].filter((c) => !page.has(c)).map((c) => `${then}, on the page: ${c}`)); }
      else { still(b); await rooms.wait(b.play.leave()); await rooms.sleep(500); }
      const there = new Set(bricks(land)); lost.push(...[...seen].filter((c) => !there.has(c)).map((c) => `${then}: ${c}`)); expect(b.sim.corrections.refused).toBe(0);
      await rooms.clear();
    }
    expect(lost).toEqual([]);
  }, 300_000);

  it("is taken for a dead one after ten seconds without a word, and until there is a new one nobody builds for nothing", async () => {
    const code = Bot.code(), { b, line } = await ann(code, 40, true); await floor(code, b); await rooms.sleep(1000);
    const seen = rows(b), room = here(code); line.die(40_000); await rooms.sleep(8000); expect(b.play.status).toBe("playing");
    await rooms.sleep(3000); expect(b.play.status).toBe("reconnecting");
    const { size } = seen; await rooms.sleep(20_000); expect([b.play.status, seen.size]).toEqual(["reconnecting", size]);
    b.plan = null; b.hold({ secondary: false }); await rooms.until("the way back", () => b.play.status === "playing", 30_000); await rooms.sleep(3000);
    // The place was held all the time: Ann was alone here, and a room that nobody is in ends.
    expect(here(code)).toBe(room); expect([b.world.hash(), inBag(b.sim.player), room.seats.size]).toEqual([room.sim.land.hash(), inBag(memberOf(room, "Ann").maker), 1]);
    // The page has sent what it had before it gave the line up, and this line carried it in the end.
    const there = bricks(b.world), { answered } = b.sim; expect([...seen].filter((c) => !there.includes(c))).toEqual([]);
    await rooms.sleep(1000); expect(b.sim.answered).toBeGreaterThan(answered + 50);
  }, 300_000);
});

describe("a line that breaks again and again", () => {
  it("has each tick that reached the room played once, and afterwards both ends have the same land and the same bag", async () => {
    const code = Bot.code(), { b, line } = await ann(code, 40, true); await floor(code, b);
    const { sim, seats } = here(code), [seat] = seats, heard: number[] = [], played: number[] = [], push = seat.push.bind(seat), play = sim.play.bind(sim);
    seat.push = (first, seen, ticks) => { const from = seat.heard; push(first, seen, ticks); for (let s = from + 1; s <= seat.heard; s++) heard.push(s); };
    sim.play = (m, input, ...rest) => { if (input.tick) played.push(input.tick); play(m, input, ...rest); };
    for (let round = 0; round < 25; round++) {
      let n = 0; b.plan = () => { n++; b.hold({ yaw: round + n * 0.05, pitch: -0.9, moveZ: n % 50 < 10 ? 1 : 0, primary: n % 60 < 20, secondary: n % 60 > 30 }); };
      await rooms.sleep(700 + (round * 137) % 400); line.cut(100 + (round * 71) % 900);
      await rooms.until("the way back", () => b.play.status === "playing" && [...seats][0].live, 20_000);
    }
    b.plan = null; b.hold({ ...NO_INPUT, slot: 0 }); await rooms.sleep(3000);
    const waiting = new Set(seat.queue.map((q) => q.seq));                      // the newest are still on their way
    expect([heard.filter((s) => !played.includes(s) && !waiting.has(s)).length, played.length - new Set(played).size, played.every((s, i) => !i || s > played[i - 1])]).toEqual([0, 0, true]); expect(heard.length).toBeGreaterThan(600);
    expect([b.world.hash(), b.sim.ledger.guessing, inBag(b.sim.player)]).toEqual([sim.land.hash(), 0, inBag(memberOf(here(code), "Ann").maker)]);
  }, 300_000);
});

describe("a page that sends the block at once", () => {
  it("still stays within its messages, and sends as regularly as before", async () => {
    const code = Bot.code(), { b } = await ann(code, 1, true); await floor(code, b);
    // One brick after the other, as fast as hands can, and somebody who waves on top of it.
    let n = 0; b.traffic.times.length = 0; b.plan = () => { n++; b.hold({ yaw: n * 0.11, pitch: -0.55 - 0.4 * ((n * 0.03) % 1), secondary: n % 4 < 2 }); if (n % 100 === 0) b.play.emote("hail"); };
    await rooms.sleep(5000); b.plan = null;
    const { times } = b.traffic, gaps = times.slice(1).map((t, i) => t - times[i]); console.log(`${bricks(b.world).length} bricks, ${b.busiest} messages in the busiest second, ${Math.round(Math.max(...gaps))} ms between two at most`);
    expect(bricks(b.world).length).toBeGreaterThan(12); expect(b.busiest).toBeLessThanOrEqual(CLIENT_RATE); expect(Math.max(...gaps)).toBeLessThan(120);
  }, 300_000);
});

describe("a client that would win time by going", () => {
  const seatOf = (code: string): Seat => [...here(code).seats].find((s) => s.member.name === "Ann")!;
  /** So many ticks of flight in one go, which no honest page has at hand. */
  const flood = (b: Bot, seat: Seat, ticks: number) => { for (let i = 0; i < ticks; i += MAX_BATCH) b.link!.sendBytes("in", encodeInputs({ first: seat.heard + 1 + i, seen: 1, ticks: Array.from({ length: Math.min(MAX_BATCH, ticks - i) }, () => ({ input: { ...NO_INPUT, moveZ: 1, slot: 0 }, commands: [] })) })); };
  it("plays no more ticks than time gives, whether it cuts its line or goes home and comes back", async () => {
    for (const how of ["cuts", "leaves"] as const) {
      const code = Bot.code(); let { b, line } = await ann(code, 1, true); await rooms.join("Bo", code, 1); await floor(code, b);
      const { sim } = here(code), play = sim.play.bind(sim); let played = 0;
      sim.play = (m, input, ...rest) => { if (input.tick && m.name === "Ann") played++; play(m, input, ...rest); };
      const from = performance.now();
      for (let i = 0; i < 12; i++) {
        still(b); flood(b, seatOf(code), 90); await rooms.sleep(5);
        if (how === "cuts") { line.cut(20); await rooms.until("the break", () => b.play.status === "reconnecting"); await rooms.until("the way back", () => b.play.status === "playing", 20_000); }
        else { await rooms.wait(b.play.leave()); await rooms.sleep(20); ({ b, line } = await ann(code, 1)); }
      }
      const time = (performance.now() - from) * 0.06; console.log(`${how}: ${played} ticks played in the time of ${Math.round(time)}`);
      // As before: a twentieth more than time, and forty at once for whoever has just come in.
      expect(played).toBeLessThan(time * 1.05 + 45); expect(played).toBeGreaterThan(20);
      await rooms.clear();
    }
  }, 300_000);

  it("plays no more ticks than time gives when it holds them back, and at most twice as many at once", async () => {
    const code = Bot.code(), { b } = await ann(code, 1, true); await floor(code, b);
    const { sim } = here(code), play = sim.play.bind(sim); let played = 0; sim.play = (m, input, ...rest) => { if (input.tick) played++; play(m, input, ...rest); };
    still(b); const from = performance.now();
    for (let i = 0; i < 6; i++) { await rooms.sleep(4000); flood(b, seatOf(code), 300); const before = played; await rooms.sleep(1000); expect(played - before).toBeLessThan(130); await rooms.sleep(3000); }
    const time = (performance.now() - from) * 0.06; console.log(`holds back: ${played} ticks played in the time of ${Math.round(time)}`); expect(played).toBeLessThan(time * 1.05 + 45); expect(played).toBeGreaterThan(time * 0.5);
  }, 300_000);

  it("gets nothing out of it that its bag does not hold, and nothing beyond its reach", async () => {
    const code = Bot.code(), { b } = await ann(code, 1, true); await rooms.join("Bo", code, 1); await floor(code, b, 2);
    const { land } = here(code).sim, seat = seatOf(code), p = seat.member.maker, at = { x: p.x, y: p.y, z: p.z };
    still(b); b.link!.sendBytes("in", encodeInputs({ first: seat.heard + 1, seen: 1, ticks: Array.from({ length: MAX_BATCH }, (_, i) => ({ input: { ...NO_INPUT, slot: 0, yaw: i, pitch: -0.3 - (i % 5) * 0.2, secondary: i % 2 === 0 }, commands: [] })) }));
    await rooms.sleep(2); await rooms.wait(b.play.leave()); await rooms.sleep(200);
    const there = bricks(land).map((c) => c.split(",").map(Number)); expect(there.length).toBeLessThanOrEqual(2);
    for (const [x, y, z] of there) expect(Math.hypot(x + 0.5 - at.x, y + 0.5 - at.y - 1.6, z + 0.5 - at.z)).toBeLessThan(MOVE.fly);
  }, 300_000);

  it("and is sent away for it has no last word", async () => {
    const code = Bot.code(), { b } = await ann(code, 1, true), bo = await rooms.join("Bo", code, 1); await floor(code, b); await crowded(here(code));
    for (let i = 0; i < 4; i++) await lay(b);
    const { land } = here(code).sim, seat = seatOf(code), before = bricks(land); expect(before.length).toBeLessThan(bricks(b.world).length);
    (here(code) as unknown as { end(s: Seat, code: number, why: string): void }).end(seat, 4107, "nonsense"); await rooms.until("the end", () => b.play.status === "closed");
    expect(bricks(land)).toEqual(before); expect(bo.play.crew.length).toBe(1);
  }, 300_000);
});
