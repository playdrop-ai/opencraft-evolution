/** Whose world it is: who may make a new one, what happens to everybody when it is deleted, and what others are told meanwhile. */
import { afterEach, describe, expect, it } from "vitest";
import { Bot, Line, memoryTokens, sleep, until } from "../server/testing/bots";
import { openHost, type Host } from "../server/testing/host";
import { Raw } from "../server/testing/raw";
import { numberFor } from "../server/testing/sign-in.mjs";
import { WorldRoom } from "../server/room";
import { MemoryStore } from "../server/store/memory";
import { MongoStore } from "../server/store/mongo";
import { FakeDatabase } from "../server/testing/fake-mongo";
import type { Tuning } from "../server/tuning";
import type { WorldStore } from "../server/store/types";
import { Together, TogetherError, type NewWorld } from "../src/net";
import { localConnector } from "../src/net/local";
import { DAY_TICKS } from "../src/contract";
import { World } from "../src/world";
import { Friends } from "../src/app/friends";

let host: Host | null = null;
const bots: Bot[] = [], lines: Line[] = [], raws: Raw[] = [];
const start = async (store: WorldStore = new MemoryStore(), tuning: Partial<Tuning> = {}) => { host = await openHost(0, async () => store, { farewellMs: 400, ...tuning }); };
const join = async (name: string, code: string, more: Parameters<typeof Bot.join>[3] = {}, url = host!.url) => { const b = await Bot.join(url, name, code, more); bots.push(b); return b; };
afterEach(async () => { await Promise.all(bots.splice(0).map((b) => b.leave())); for (const l of lines.splice(0)) l.close(); for (const r of raws.splice(0)) r.bye(); await sleep(50); await host?.stop(); host = null; });

const make: NewWorld = { seed: 42, mode: "workshop", name: "Ann's" };
interface Inside { owner: string; phase: string; sim: { dayTick: number; members: Set<{ name: string; maker: { rest: number } }> }; handOver(): Promise<void> }
const inside = (code: string) => WorldRoom.open.get(code) as unknown as Inside | undefined;
/** Asks for a place and does not take it yet, like a page whose line is slow. */
const reserve = async (name: string, options: object): Promise<string> => {
  const r = await fetch(`${host!.url.replace("ws:", "http:")}/matchmake/joinOrCreate/world`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer dev:${name}@${name}` }, body: JSON.stringify(options) });
  const a = await r.json() as { sessionId?: string; error?: string };
  return a.sessionId ? "placed" : a.error ?? "refused";
};
const raw = async (name: string, options: Parameters<typeof Raw.join>[2]) => { const r = await Raw.join(host!.url, name, options); raws.push(r); return r; };
const why = (p: Promise<unknown>) => p.then(() => "in", (e: unknown) => (e instanceof TogetherError ? e.why : String((e as Error).message)));

describe("a new world", () => {
  it("never goes to a friend whose line opens before the founder's", async () => {
    await start(new MemoryStore(), { founderMs: 500 });
    const code = Bot.code();
    expect(await reserve("ann", { key: code, create: { ...make, mark: "a" } })).toBe("placed");
    const bo = why(raw("bo", { key: code }));
    await sleep(200);
    expect(inside(code)!.owner).toBe("");
    expect(await bo).not.toBe("in");
  }, 300_000);
  it("goes to the one whose request opened the room, also when two asked for it", async () => {
    await start();
    const code = Bot.code();
    expect(await reserve("ann", { key: code, create: { ...make, mark: "a" } })).toBe("placed");
    const cy = why(raw("cy", { key: code, create: { ...make, mark: "c" } }));
    const bo = why(raw("bo", { key: code }));
    await sleep(200);
    await raw("ann", { key: code, create: { ...make, mark: "a" } });
    expect(inside(code)!.owner).toBe(String(numberFor("ann")));
    expect(await bo).toBe("in");
    expect(await cy).not.toBe("in");                                         // code_taken: that client then comes in as a guest
  }, 300_000);
  it("goes to a party member after a while if the host keeps to itself what they asked for", async () => {
    await start(new MemoryStore(), { founderMs: 300 });
    const code = Bot.code();
    // The pretend host lets a party in without options, by the room's number.
    const { matchMaker } = await import("@colyseus/core");
    const room = await matchMaker.createRoom("world", { key: code, create: make });
    const { Client } = await import("@colyseus/sdk");
    const c = new Client(host!.url); c.auth.token = `party:ann@ann:${room.roomId}:77`;
    const r = await c.joinById(room.roomId, {}); r.onMessage("*", () => undefined);
    expect(inside(code)!.owner).toBe(String(numberFor("ann")));
    await r.leave(true);
  }, 300_000);
});

/** A store that cannot delete anything for as long as `down` is set. */
class Stubborn extends MemoryStore { down = false; override async remove(...a: Parameters<MemoryStore["remove"]>) { await sleep(150); if (this.down) throw new Error("no answer"); return super.remove(...a); } }

describe("deleting a world", () => {
  for (const [what, store] of [["in memory", () => { const s = new Stubborn(); return { s, down: (v: boolean) => { s.down = v; } }; }], ["in the database", () => { const db = new FakeDatabase(); return { s: new MongoStore(db), down: (v: boolean) => { db.broken = v ? "no answer" : null; } }; }]] as const) {
    it(`that does not work leaves everybody where they are, with everything they did, and tells the owner (${what})`, async () => {
      const { s, down } = store(), told: string[] = [];
      await start(s, { saveEveryMs: 60_000, hurryMs: 60_000 });
      const code = Bot.code(), ann = await join("Ann", code, { create: make }), bo = await join("Bo", code);
      for (const b of [ann, bo]) b.play.on("notice", (n) => { if (n.kind === "not_removed") told.push(b.name); });
      ann.commands.push({ type: "take", item: "sandstone", count: 40 });
      const tiles = (b: Bot) => b.sim.player.slots.reduce((n, x) => n + (x?.item === "sandstone" ? x.count : 0), 0);
      await until("the tiles", () => tiles(ann) === 40);
      down(true);
      expect(ann.play.removeWorld()).toBe(true);
      await until("the owner to be told", () => told.length > 0);
      await sleep(600);
      expect(told).toEqual(["Ann"]); expect(ann.statuses.concat(bo.statuses).filter((x) => x !== "playing" && x !== "joining")).toEqual([]);
      down(false);
      // Whatever happens next, nothing is lost: the room still saves, and gives the world back in time.
      void inside(code)!.handOver();
      await until("both in the next room", () => [ann, bo].every((b) => b.statuses.includes("moving") && b.play.status === "playing"), 15000);
      expect(tiles(ann)).toBe(40);
      // And it can still be deleted.
      expect(ann.play.removeWorld()).toBe(true);
      await until("the end", () => [ann, bo].every((b) => b.play.why === "world_removed"));
    }, 300_000);
  }
  it("is told to whoever is loading, whoever has lost the line and whoever knocks later", async () => {
    await start(new Stubborn(), { holdSeconds: 20, helloMs: 8000 });
    const code = Bot.code(), cable = await Line.open(host!.url); lines.push(cable);
    const ann = await join("Ann", code, { create: make }), bo = await join("Bo", code, {}, cable.url);
    // Cy has a place, but the land has not come yet.
    const door = localConnector(host!.url, "Cy", "cy");
    const cy = why(Together.open({ connector: { join: async (o) => { const l = await door.join(o), send = l.send.bind(l); l.send = (type, m) => { if (type !== "hi") send(type, m); }; return l; }, reconnect: door.reconnect }, code, tokens: memoryTokens(), makeWorld: () => new World(42) }));
    await until("Cy to have a place", () => ann.play.crew.length === 3);
    cable.cut(1500);
    await until("Bo to be gone", () => bo.play.status === "reconnecting");
    ann.play.removeWorld();
    expect(await cy).toBe("world_removed");
    await until("Bo to hear of it", () => bo.play.status === "closed", 15000);
    expect(bo.play.why).toBe("world_removed");
    await until("the room to end", () => !inside(code));
    expect(await why(Bot.join(host!.url, "Dan", code))).toBe("world_removed");
    // The list of worlds one knows lets go of it as well.
    let list: unknown = null;
    const friends = new Friends({ pref: () => list, setPref: (_: string, v: unknown) => { list = v; }, makeWorld: () => new World(42), say: () => undefined, announce: () => undefined, changed: () => undefined, ended: () => undefined } as unknown as ConstructorParameters<typeof Friends>[0]);
    friends.remember({ code, name: "Ann's", mode: "workshop" });
    friends.door = localConnector(host!.url, "Eve", "eve");
    expect(friends.worlds).toHaveLength(1);
    expect(await why(friends.enter({ code }))).toBe("world_removed");
    expect(friends.worlds).toEqual([]);
  }, 300_000);
});

describe("a room that is being prepared", () => {
  it("is busy, not full, and whoever knocks meanwhile gets in", async () => {
    class Slow extends MemoryStore { slow = false; override async open(...a: Parameters<MemoryStore["open"]>) { if (this.slow) await sleep(1200); return super.open(...a); } }
    const store = new Slow(); await start(store);
    const code = Bot.code(), first = await join("Ann", code, { create: make });
    await first.leave(); bots.length = 0;
    await until("the room to end", () => !inside(code));
    store.slow = true;
    const ann = join("Ann", code);
    await until("the next one to begin", () => !!inside(code));
    expect(await reserve("bo", { key: code })).toContain("world_busy");
    const bo = await join("Bo", code); await ann;
    expect(bo.play.crew.map((c) => c.name).sort()).toEqual(["Ann", "Bo"]);
  }, 300_000);
  it("is called full only when eight are inside", async () => {
    await start();
    const code = Bot.code(); await join("Ann", code, { create: make });
    for (let i = 0; i < 7; i++) await join(`B${i}`, code);
    expect(await reserve("ninth", { key: code })).toContain("room_full");
  }, 300_000);
});

describe("resting together", () => {
  it("says how many rest while the night waits for the others, and stops when nobody does", async () => {
    await start();
    const code = Bot.code(), all = [await join("Ann", code, { create: { ...make, mode: "journey" } }), await join("Bo", code), await join("Cy", code)], { sim } = inside(code)!;
    const rest = (name: string, v: number) => { for (const m of sim.members) if (m.name === name) m.maker.rest = v; };
    await until("everybody to be here", () => all.every((b) => b.sim.others().length === 2));
    rest("Ann", 2); await sleep(400);
    expect(all.map((b) => b.play.resting)).toEqual([null, null, null]);        // by day one may rest alone
    sim.dayTick = Math.round(DAY_TICKS * 0.7);
    rest("Ann", 2);
    await until("everybody to know", () => all.every((b) => b.play.resting?.n === 1));
    expect(all[1].play.resting).toEqual({ n: 1, of: 3 });
    rest("Bo", 2);
    await until("the second", () => all.every((b) => b.play.resting?.n === 2));
    rest("Ann", 0); rest("Bo", 0);
    await until("the end of it", () => all.every((b) => b.play.resting === null));
  }, 300_000);
});
