/** The way back into a shared world: over a reload of the page, a move into the next room, and a network that stands still for a moment. */
import { afterEach, describe, expect, it, vi } from "vitest";
import "../server/testing/quiet";
import { World } from "../src/world";
import { Together, type Connector, type TokenBox } from "../src/net";
import { localConnector } from "../src/net/local";
import type { RoomLink } from "../src/net/connect";
import { Friends } from "../src/app/friends";
import { MemoryStore } from "../server/store/memory";
import { WorldRoom } from "../server/room";
import { Bot, Line, memoryTokens, sleep, stopwatch, until } from "../server/testing/bots";
import { openHost, type Host } from "../server/testing/host";

let host: Host | null = null;
const plays: Together[] = [], bots: Bot[] = [];
afterEach(async () => { for (const p of plays.splice(0)) await p.leave(); for (const b of bots.splice(0)) await b.leave(); await host?.stop(); host = null; vi.restoreAllMocks(); });

const make = { create: { seed: 42, mode: "workshop" as const, name: "Way" } };
const land = (seed: number, edits: Uint8Array) => { const w = new World(seed); w.importEdits(edits); return w; };
const start = async (tuning = {}) => { const store = new MemoryStore(); host = await openHost(0, async () => store, { farewellMs: 300, ...tuning }); };
/** One tab of a browser: what it keeps outlives the page. */
const tab = (): TokenBox & { now(): string | null } => { const box = memoryTokens(); return { ...box, now: () => box.read() }; };
/** The page goes away without a word: its connection ends and nothing of it runs any more. What the tab keeps stays. */
const reload = (play: Together) => { const p = play as unknown as { link: RoomLink | null; tokens: TokenBox; status: string }; p.tokens = memoryTokens(); void play.leave(); };

/** A connection that does only what the test says. */
class Fake implements RoomLink {
  reconnectionToken = "room:fake"; connection = { isOpen: true, close(): void { /* nothing to close */ } };
  on: Record<string, (code: number) => void> = {}; left = 0;
  send(): void { /* nobody listens */ } sendBytes(): void { /* nobody listens */ }
  onMessage(): void { /* it never says anything */ } onReconnect(): void { /* nor comes back */ } onError(): void { /* nor fails */ }
  onDrop(f: (code: number) => void): void { this.on.drop = f; }
  onLeave(f: (code: number) => void): void { this.on.leave = f; }
  async leave(): Promise<void> { this.left++; }
  end(code: number): void { this.connection.isOpen = false; this.on.leave(code); }
}
/** Plays in a real room through a door that the test may close or replace. */
const visit = async (more: { tokens?: TokenBox; back?: boolean } = {}) => {
  const door = localConnector(host!.url, "Ann", "ann"), code = Bot.code(), links: Fake[] = [];
  const o = { fake: 0, refuse: null as string | null, joins: 0, bye: null as ((m: unknown) => void) | null };
  const connector: Connector = {
    ...door,
    reconnect: async () => { throw new Error("not found"); },
    join: async (options) => {
      o.joins++;
      if (o.refuse) throw new Error(o.refuse);
      if (o.fake > 0) { o.fake--; const f = new Fake(); links.push(f); return f; }
      const real = await door.join(options), on = real.onMessage.bind(real);
      real.onMessage = (type, f) => { if (type === "bye") o.bye = f as never; return on(type, f); };
      return real;
    },
  };
  const play = await Together.open({ connector, code, ...make, tokens: memoryTokens(), makeWorld: land, ...more });
  plays.push(play);
  return { play, code, links, o, connector };
};

describe("a held place that the room no longer knows", () => {
  it.each([522, 524])("rejoins the same world once by code after a %i refusal", async (code) => {
    await start();
    const tokens = tab(), { connector, play } = await visit({ tokens });
    const room = play.code;
    const reconnect = vi.spyOn(connector, "reconnect").mockRejectedValue(Object.assign(new Error("seat refused"), { code }));
    const join = vi.spyOn(connector, "join");
    [...WorldRoom.open.get(room)!.seats][0].client.leave(4500);
    await until("the player to be back in the world", () => join.mock.calls.length > 0 && play.status === "playing", 10_000);
    expect(reconnect).toHaveBeenCalledTimes(1);
    expect(join).toHaveBeenCalledTimes(1);
    expect(join.mock.calls[0][0]).toEqual({ key: room });
    expect(Friends.returnCode(tokens.now())).toBe(room);
    expect(play.sim.frozen).toBe(false);
  }, 20_000);
});

describe("moving to the next room", () => {
  it("goes on when the line of the next room ends before its welcome", async () => {
    await start();
    for (const how of [1006, 4002, 4104]) {
      const v = await visit();
      v.o.fake = 1;
      v.o.bye!({ why: "rotate" });
      await until("the next room to answer", () => !!v.links[0]?.on.leave, 5000);
      expect(v.play.status).toBe("moving");
      if (how === 4002) v.links[0].on.drop(1006);
      v.links[0].end(how);
      await until(`the maker to walk again after ${how}`, () => v.play.status === "playing", 15000);
      expect(v.play.sim.frozen).toBe(false);
    }
  }, 300_000);

  it("ends with the reason the next room gives", async () => {
    await start();
    for (const [code, why] of [[4101, "version_mismatch"], [4102, "kicked"], [4107, "bad_request"], [4100, "replaced"]] as const) {
      const v = await visit();
      v.o.fake = 1;
      v.o.bye!({ why: "rotate" });
      await until("the next room to answer", () => !!v.links[0]?.on.leave, 5000);
      v.links[0].end(code);
      expect([v.play.status, v.play.why]).toEqual(["closed", why]);
    }
  }, 300_000);

  it("does not knock without a pause at a room that throws everybody out at once", async () => {
    await start();
    const v = await visit();
    v.o.fake = 99;
    v.o.bye!({ why: "rotate" });
    const from = v.o.joins, busy = setInterval(() => { for (const l of v.links) if (l.connection.isOpen && l.on.leave) l.end(1006); }, 5);
    await until("the first knock", () => v.links.length > 0, 5000);
    await sleep(2500);
    clearInterval(busy);
    expect(v.play.status).not.toBe("closed");
    expect(v.o.joins - from).toBeGreaterThan(1);
    expect(v.o.joins - from).toBeLessThan(8);
  }, 300_000);
});

describe("a page that is loaded again", () => {
  it("knows the way back while the room moves", async () => {
    await start();
    const tokens = tab(), v = await visit({ tokens });
    v.o.fake = 99;
    v.o.bye!({ why: "rotate" });
    expect(v.play.status).toBe("moving");
    expect(Friends.returnCode(tokens.now())).toBe(v.code);
    // The held place went with the old room, so nothing in there may pretend to lead to it.
    expect(tokens.now()).not.toContain("token");
  }, 300_000);

  it("knows the way back while the line is being mended, however long that takes, and not once the visit is over", async () => {
    await start();
    const tokens = tab(), v = await visit({ tokens });
    v.o.refuse = "unreachable";
    [...WorldRoom.open.get(v.code)!.seats][0].client.leave(4500);
    await until("the first refusal", () => v.o.joins > 1);
    // The place is gone and the page still looks for the front door: the time of the note goes on.
    const first = (JSON.parse(tokens.now()!) as { at: number }).at;
    await until("another try", () => (JSON.parse(tokens.now()!) as { at: number }).at > first, 8000);
    expect(Friends.returnCode(tokens.now())).toBe(v.code);
    await v.play.leave();
    expect(tokens.now()).toBeNull();
  }, 300_000);

  it("waits at the gate as patiently as the page before it, and gives up with a reason", async () => {
    await start();
    const tokens = tab(), v = await visit({ tokens });
    v.o.refuse = "unreachable"; reload(v.play);
    let refusals = 0;
    const why = ["unreachable", "world_busy", "room_full", "storage_down", "unreachable"], door = localConnector(host!.url, "Ann", "ann");
    const connector: Connector = { ...door, reconnect: async () => { throw new Error(why[refusals++ % why.length]); }, join: async (o) => { if (refusals < 5) throw new Error(why[refusals++]); return door.join(o); } };
    tokens.write(JSON.stringify({ code: v.code, at: Date.now(), user: "ann", build: "local" }));
    const again = await Together.open({ connector, code: v.code, back: true, tokens, makeWorld: land });
    plays.push(again);
    expect(again.status).toBe("playing"); expect(refusals).toBe(5);
    // Anybody else soon hears why the gate is shut: a line may break once or twice in the moment of joining, and then it is the line.
    refusals = 0;
    const shut: Connector = { ...door, join: async () => { refusals++; throw new Error("unreachable"); } }, asked = stopwatch();
    await expect(Together.open({ connector: shut, code: v.code, tokens: memoryTokens(), makeWorld: land })).rejects.toMatchObject({ why: "unreachable" });
    expect(refusals).toBe(4); expect(asked.stop()).toBeLessThan(5000);
    // A room that says no is not asked again.
    refusals = 0;
    const full: Connector = { ...door, join: async () => { refusals++; throw new Error("room_full"); } };
    await expect(Together.open({ connector: full, code: v.code, tokens: memoryTokens(), makeWorld: land })).rejects.toMatchObject({ why: "room_full" });
    expect(refusals).toBe(1);
    // No room will ever answer to this code, so there is nothing to wait for.
    await expect(Together.open({ connector: door, code: Bot.code(), back: true, tokens: memoryTokens(), makeWorld: land })).rejects.toMatchObject({ why: "world_not_found" });
  }, 300_000);

  it("keeps the note while it waits, so that one more reload does not lose it", async () => {
    const tokens = tab(), code = Bot.code(), stop = new AbortController();
    tokens.write(JSON.stringify({ code, token: "room:held", at: Date.now(), user: "ann", build: "b" }));
    const connector: Connector = { join: async () => { throw new Error("unreachable"); }, reconnect: async () => { throw new Error("not found"); }, who: () => ({ user: "ann", build: "b" }) };
    const waiting = Together.open({ connector, code, back: true, tokens, signal: stop.signal, makeWorld: land }).catch((e: { why: string }) => e.why);
    await sleep(200);
    expect(Friends.returnCode(tokens.now())).toBe(code);
    stop.abort(); await waiting;
    expect(tokens.now()).toBeNull();
  });
});

describe("a page that nobody looks at", () => {
  it("keeps what matters of what the room tells it, and not every sound", async () => {
    await start();
    const ann = await Bot.join(host!.url, "Ann", Bot.code(), make); bots.push(ann);
    clearInterval((ann as unknown as { timer: ReturnType<typeof setInterval> }).timer); ann.sim.drain();
    ann.sim.takeEvents([{ type: "dusk", step: 4 }, { type: "fainted", by: "fall", x: 0, y: 60, z: 0 }]);
    for (let i = 0; i < 5000; i++) ann.sim.takeEvents([{ type: "digProgress", x: 1, y: 60, z: 1, amount: 0.5 }]);
    ann.sim.takeEvents([{ type: "dawn" }]);
    const waiting = ann.sim.drain();
    expect(waiting.length).toBeLessThan(200);
    expect(waiting.map((e) => e.type).filter((type) => type !== "digProgress")).toEqual(["dusk", "fainted", "dawn"]);
  });
});

describe("a network that stands still for a moment", () => {
  it("is no reason to be thrown out", async () => {
    await start();
    const code = Bot.code(), line = await Line.open(host!.url);
    try {
      const ann = await Bot.join(line.url, "Ann", code, make); bots.push(ann);
      ann.hold({ moveZ: 1 });
      ann.plan = (b) => { b.input = { ...b.input, yaw: b.input.yaw + 0.01 }; };
      await sleep(1200);
      for (const ms of [900, 1500, 2500, 4000]) {
        line.stall(ms);
        await sleep(ms + 1500);
        expect([ms, ann.statuses.filter((s) => s !== "playing")]).toEqual([ms, []]);
      }
      // Whatever was held back is made up for, and the room listens again.
      const seat = [...WorldRoom.open.get(code)!.seats][0];
      ann.hold({ moveZ: 0 }); ann.plan = null;
      await until("both ends to agree", () => Math.hypot(ann.sim.player.x - seat.member.maker.x, ann.sim.player.z - seat.member.maker.z) < 0.05, 5000);
    } finally { line.close(); }
  }, 300_000);
});
