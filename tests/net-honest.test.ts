/**
 * Whoever is only slow is never sent away. A page that stands still, a line that hands over everything at once and a server that is short of time look
 * much like a client that sends too much. These players are what the game itself runs, `Friends` and `Session`, and the room is the real one. All of
 * them live on a clock of their own, so ten minutes take seconds and every run is the same run.
 */
import { SLOT } from "../src/contract";
import { FastRooms } from "../server/testing/fast-room";
import { Cable } from "../server/testing/cable";
import { cableConnector } from "../server/testing/fast";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { memoryTokens } from "../server/testing/bots";
import { memberOf } from "../server/testing/hall";
import { WorldRoom } from "../server/room";
import type { Seat } from "../server/seat";
import { Friends, endText, gateText } from "../src/app/friends";
import { Session } from "../src/app/session";
import type { Command, PlayerInput } from "../src/contract";
import { newCode, type Refusal } from "../src/net";
import { encodeInputs } from "../src/net/inputs";
import { MAX_BATCH } from "../src/net/limits";
import { NO_INPUT } from "../src/sim";
import { Rng } from "../src/sim/num";
import { setLanguage } from "../src/ui";
import { World } from "../src/world";

let rooms: FastRooms;
const all: Player[] = [];
beforeAll(async () => { rooms = await FastRooms.open(); }, 300_000);
afterEach(async () => { for (const p of all.splice(0)) await p.leave(); await rooms.sleep(3000); });
afterAll(async () => { expect(await rooms.close()).toEqual([]); });

/** A line whose delay is never the same. Whatever was sent first still arrives first. */
class Rough extends Cable {
  jitter = 0; private last = 0; private readonly rng = new Rng(5);
  override arrives(): number { return (this.last = Math.max(this.last, super.arrives() + this.rng.next() * this.jitter)); }
}
/** One page: its frames, its list of worlds, and what it is told when a visit ends. */
class Player {
  readonly over: [Refusal | null, string][] = []; readonly line: Rough; readonly friends: Friends;
  /** What the hands do in each tick, how often each tick is played, and how much faster than time the clock of this page runs. */
  hands: (n: number) => Partial<PlayerInput> = () => ({}); times = 1; rate = 1;
  /** The most strikes the room ever counted against this player. */
  worst = 0;
  private session: Session | null = null; private n = 0; private last = 0; private frozen = 0; private timer: ReturnType<typeof setInterval> | null = null;
  constructor(readonly name: string, delay: number) {
    const prefs = new Map<string, unknown>();
    this.line = new Rough((raw, request) => rooms.host.accept(raw, request), delay);
    this.friends = new Friends({
      pref: (k) => prefs.get(k), setPref: (k, v) => { prefs.set(k, v); }, say: () => undefined, announce: () => undefined, changed: () => undefined, tokens: memoryTokens(),
      makeWorld: (seed, edits) => { const w = new World(seed); w.importEdits(edits); return w; }, ended: (why, code) => { this.over.push([why, code]); },
    });
    this.friends.door = cableConnector(this.line, name, `${name.toLowerCase()}-honest-${all.push(this)}-${newCode()}`);
  }
  get play() { return this.friends.play!; }
  get listed(): string[] { return this.friends.worlds.map((w) => w.code); }
  get seat(): Seat | undefined { return [...WorldRoom.open.get(this.play.code)?.seats ?? []].find((s) => s.member.name === this.name); }
  async enter(code: string, create = false): Promise<this> {
    const play = await rooms.wait(this.friends.enter(create ? { code, create: { seed: 42, mode: "workshop", name: "Honest" } } : { code }));
    this.session = new Session({ world: play.world as World, mode: "workshop", sim: play.sim }); this.last = performance.now();
    this.timer ??= setInterval(() => this.frame(), 1000 / 60);
    return this;
  }
  order(c: Command): void { this.session!.command(c); }
  private frame(): void {
    const now = performance.now(), { play } = this.friends;
    if (now < this.frozen || !play) return;
    const dt = Math.min(0.25, (now - this.last) / 1000) * this.rate, { player } = play.sim;
    this.last = now;
    (play.world as World).load(player.x, player.z, 2);
    this.session!.frame(dt, () => {
      const input = { ...NO_INPUT, yaw: player.yaw, slot: player.slot, ...this.hands(this.n++) };
      for (let i = 1; i < this.times; i++) play.sim.step(input);
      return input;
    }, () => undefined, () => undefined);
    this.worst = Math.max(this.worst, this.seat?.strikes["n"] ?? 0);
  }
  /** No frames for so long, and nothing that arrives is looked at. */
  freeze(ms: number): void { this.frozen = performance.now() + ms; this.line.stall(ms); }
  async leave(): Promise<void> { if (this.timer) clearInterval(this.timer); await rooms.wait(this.friends.leave()); this.line.close(); }
}
/** Lets the room stand still for a while, or have a turn only every so often. Whatever is sent to it waits until then. */
function crowded(room: WorldRoom, lines: readonly Cable[]) {
  const r = room as unknown as { tickOver(ms: number): void }, tickOver = r.tickOver.bind(room); let until = 0, saved = 0;
  const machine = { every: 0, stop: (ms: number) => { until = performance.now() + ms; for (const l of lines) l.stall(ms); } };
  r.tickOver = (ms) => {
    saved += ms;
    if (performance.now() < until || saved < machine.every - 1) return;
    const all = saved; saved = 0;
    if (machine.every) for (const l of lines) l.stall(machine.every - 0.5);
    tickOver(all);
  };
  return machine;
}
/** Digs, builds and walks at once. */
const work = (n: number): Partial<PlayerInput> => ({ yaw: n * 0.02, pitch: -1.1, moveZ: 1, sprint: n % 200 < 60, jump: n % 90 < 5, primary: n % 120 < 50, secondary: n % 120 > 60 });
const alone = async (delay: number) => { const code = newCode(), ann = await new Player("Ann", delay).enter(code, true), room = WorldRoom.open.get(code)!; return { code, ann, room, machine: crowded(room, [ann.line]) }; };
/** Still inside, with nothing held against them, and after a moment of rest both ends have the same land. */
async function fine(p: Player, room: WorldRoom): Promise<void> {
  expect([p.over, p.worst]).toEqual([[], 0]);
  p.hands = () => ({}); await rooms.sleep(8000);
  expect([p.play.status, p.listed, (p.play.world as World).hash()]).toEqual(["playing", [room.code], room.sim.land.hash()]);
}

describe("a player who is only slow", () => {
  it("stays when the server is short of time", async () => {
    // A room that gets a turn every 300 ms can make up for 200 of them, so it falls behind for as long as this goes on.
    const { ann, room, machine } = await alone(40);
    ann.order({ type: "take", item: "dirt", count: 50 }); ann.hands = work; machine.every = 300;
    await rooms.sleep(120_000);
    machine.every = 0; await fine(ann, room);
  }, 300_000);

  it("stays through ten minutes in which the page, the line and the server stand still in turn", async () => {
    const { ann, room, machine } = await alone(150), rng = new Rng(3);
    ann.line.jitter = 200; ann.rate = 1.005; ann.hands = (n) => { if (n % 900 === 5) ann.order({ type: "take", item: "dirt", count: 50 }); if (n % 400 === 200) ann.play.emote("hail"); return work(n); };
    for (let i = 0; i < 60; i++) { const ms = [1000, 3000, 6000, 10_000][rng.int(0, 3)]; if (i % 3 === 0) ann.freeze(ms); else if (i % 3 === 1) ann.line.stall(ms); else machine.stop(ms); await rooms.sleep(10_000); }
    await rooms.sleep(10_000); await fine(ann, room);
  }, 300_000);

  it("may point at something far away while the room is still behind", async () => {
    const { ann, room } = await alone(40);
    ann.hands = (n) => {
      const { player: p } = ann.play.sim, yaw = Math.floor(n / 1200);
      if (n % 60 === 0) ann.play.ping("look", p.x - Math.sin(yaw) * 60, p.y, p.z - Math.cos(yaw) * 60);
      return { yaw, moveZ: 1, sprint: true, flyToggle: n >= 30 && n < 36, jump: n > 60 && n < 200 };
    };
    for (let i = 0; i < 12; i++) { ann.line.stall(3000); await rooms.sleep(8000); }
    await fine(ann, room);
  }, 300_000);

  it("may order what is not there any more", async () => {
    const { ann, room } = await alone(40);
    for (let i = 0; i < 30; i++) for (const c of [{ type: "moveStack", from: 0, to: SLOT.box + 5, count: 5 }, { type: "sendStack", from: SLOT.box }, { type: "eat", slot: 7 }, { type: "dropStack", slot: 9, count: 3 }, { type: "layRecipe", recipe: "stick", all: true }, { type: "craft", all: true }, { type: "clearGrid" }, { type: "rest" }, { type: "closeContainer" }] satisfies Command[]) ann.order(c);
    await rooms.sleep(5000); await fine(ann, room);
  }, 300_000);
});

describe("nonsense", () => {
  /** The visit is over, and nobody says that a friend wanted it so. */
  const ended = (p: Player, code: string) => {
    expect([p.over, p.listed]).toEqual([[["bad_request", code]], [code]]);
    for (const l of ["fr", "en"] as const) { setLanguage(l); expect(endText("bad_request")).not.toBe(gateText("kicked")); expect(endText("bad_request")).not.toMatch(/owner|propriétaire|keeper|gardien/i); }
  };
  it("ends the visit, and the world stays in the list with everything the maker carries", async () => {
    const { code, ann, room } = await alone(40), bo = await new Player("Bo", 40).enter(code);
    bo.order({ type: "take", item: "sandstone", count: 7 }); await rooms.sleep(1000);
    bo.times = 3;
    await rooms.until("the room to hang up", () => bo.over.length > 0, 15_000);
    ended(bo, code); expect([ann.over, ann.worst]).toEqual([[], 0]);
    bo.times = 1; await rooms.sleep(1000); await bo.enter(code); await rooms.sleep(3000);
    expect([bo.play.status, ann.friends.crew!.members.length, memberOf(room, "Bo").maker.slots.some((s) => s?.item === "sandstone" && s.count === 7)]).toEqual(["playing", 2, true]);
  }, 300_000);

  it("is counted on when the page cuts its own line every few seconds, and nobody whose line breaks as often is taken for one of those", async () => {
    const { code, ann, room } = await alone(40), bo = await new Player("Bo", 40).enter(code);
    ann.hands = work; bo.times = 4;
    for (let i = 0; i < 12; i++) { await rooms.sleep(4000); for (const p of [ann, bo]) p.line.cut(20); }
    ended(bo, code); await rooms.sleep(4000); await fine(ann, room);
  }, 300_000);

  it("in a few very large messages ends it as well, although the host would let them pass", async () => {
    const { code, ann } = await alone(1), { link } = ann.play as unknown as { link: { sendBytes(type: string, b: Uint8Array): void } }; let first = ann.play.sim.seq + 1000;
    const timer = setInterval(() => { if (ann.over.length) return; link.sendBytes("in", encodeInputs({ first, seen: 1, ticks: Array.from({ length: MAX_BATCH }, () => ({ input: NO_INPUT, commands: [] })) })); first += MAX_BATCH; }, 100);
    try { await rooms.until("the room to hang up", () => ann.over.length > 0, 10_000); } finally { clearInterval(timer); }
    ended(ann, code);
  }, 300_000);

  it("is mended like a broken line by a page that has no name for it yet", async () => {
    const { code, room } = await alone(40), bo = await new Player("Bo", 40).enter(code), seen: string[] = []; bo.play.on("status", (s) => seen.push(s));
    (room as unknown as { end(s: Seat, code: number, why: string): void }).end(bo.seat!, 4199, "nonsense");
    await rooms.until("the way back", () => seen.at(-1) === "playing", 15_000);
    expect(seen).toEqual(["reconnecting", "playing"]); await fine(bo, room);
  }, 300_000);
});
