/** Who may come in, as whom, and what waits for them there: signing in, arriving together, moving house, locked doors. */
import { afterEach, describe, expect, it, vi } from "vitest";
import "../server/testing/quiet";
import { Sim } from "../src/sim";
import { World } from "../src/world";
import { Together, playdropConnector, showCode, soloBytes, type Connector, type TokenBox, type TogetherOptions } from "../src/net";
import { UP } from "../src/net/messages";
import { localConnector } from "../src/net/local";
import { accountOf } from "../server/player";
import { WorldRoom } from "../server/room";
import { MemoryStore } from "../server/store/memory";
import { MongoStore } from "../server/store/mongo";
import type { WorldStore } from "../server/store/types";
import { FakeDatabase } from "../server/testing/fake-mongo";
import { numberFor, signIn } from "../server/testing/sign-in.mjs";
import { Bot, memoryTokens, sleep, until } from "../server/testing/bots";
import { openHost, type Host } from "../server/testing/host";

let host: Host | null = null;
const bots: Bot[] = [];
type JoinArgs = Parameters<typeof Bot.join> extends [string, ...infer R] ? R : never;
const join = async (...a: JoinArgs): Promise<Bot> => { const b = await Bot.join(host!.url, ...a); bots.push(b); return b; };
const leave = async (...list: Bot[]) => { for (const b of list) { await b.leave(); const i = bots.indexOf(b); if (i >= 0) bots.splice(i, 1); } };
const start = async (store: WorldStore, tuning = {}) => { host = await openHost(0, async () => store, { farewellMs: 300, ...tuning }); };
afterEach(async () => { await leave(...bots.slice()); await host?.stop(); host = null; vi.restoreAllMocks(); });

const make = (mode: "journey" | "workshop") => ({ create: { seed: 42, mode, name: "Visit" } });
const here = (code: string) => WorldRoom.open.get(code)!;
const memberOf = (code: string, id: string) => [...here(code).sim.members].filter((m) => m.userId === String(numberFor(id)));
const count = (b: Bot, item: string) => b.sim.player.slots.reduce((n, s) => n + (s?.item === item ? s.count : 0), 0);
/** Ends this room the way the four-hour limit does, and waits until these players stand in the next one. */
const nextRoom = async (code: string, ...list: Bot[]) => {
  const old = here(code);
  void old.handOver();
  await until("everybody in the next room", () => here(code) !== old && list.every((b) => b.play.status === "playing" && b.statuses.includes("moving") && b.play.crew.length >= list.length), 15000);
};
/** How far the room lets this maker walk in the time given. */
const walk = async (b: Bot, code: string, id: string, ms = 1200, least = 1.1) => {
  const p = () => ({ ...memberOf(code, id)[0].maker }), from = p();
  const far = () => Math.hypot(p().x - from.x, p().z - from.z);
  b.hold({ moveZ: 1, yaw: 0.6 });
  // A computer with much to do needs longer for the same steps. Whoever is not heard stands still, however long one waits.
  for (let t = 0; t < ms || (far() <= least && t < 4 * ms); t += 100) await sleep(100);
  b.hold({ moveZ: 0 });
  return far();
};

describe("an account", () => {
  it("is the number PlayDrop gives, and only that", async () => {
    expect(accountOf(signIn("dev:Ann@12345"))).toBe("12345");
    for (const userId of [undefined, null, 0, -3, 1.5, NaN, 2 ** 60, "12345", {}]) expect(accountOf({ userId } as never)).toBeNull();
    expect(accountOf(undefined)).toBeNull();

    const db = new FakeDatabase(), code = Bot.code();
    await start(new MongoStore(db));
    await join("Ann", code, { ...make("journey"), id: "12345" });
    expect(memberOf(code, "12345").length).toBe(1);
    expect(db.table("worlds").get(code)!.owner).toBe("12345");
  }, 300_000);

  it("is refused when nobody is signed in", async () => {
    await start(new MemoryStore());
    Object.defineProperty(WorldRoom, "onAuth", { configurable: true, value: async () => ({ ...signIn("dev:Ann@1"), userId: "1" }) });
    await expect(Bot.join(host!.url, "Ann", Bot.code(), make("journey"))).rejects.toMatchObject({ why: "signed_out" });
  }, 300_000);
});

describe("input ticks", () => {
  it("count on in the next room, however long somebody has played", async () => {
    const code = Bot.code();
    await start(new MemoryStore());
    const ann = await join("Ann", code, make("workshop")), bo = await join("Bo", code);
    // As after eighty minutes and more; the count belongs to the page, so a test can wind it forward.
    for (const b of [ann, bo]) b.play.on("status", (s) => { if (s === "moving") b.sim.seq = 300_000; });
    await nextRoom(code, ann, bo);
    expect(await walk(bo, code, `Bo-${code}`)).toBeGreaterThan(1);
    expect([ann, bo].map((b) => [b.play.status, b.play.why])).toEqual([["playing", null], ["playing", null]]);
  }, 300_000);

  it("of a second page are heard at once, not only when it has caught up with the first", async () => {
    const code = Bot.code();
    await start(new MemoryStore());
    const first = await join("Ann", code, { ...make("workshop"), id: "ann" });
    await sleep(4000);
    const second = await join("Ann", code, { id: "ann" });
    await until("the first page to stop", () => first.play.status === "closed");
    await sleep(200);
    expect(await walk(second, code, "ann")).toBeGreaterThan(1);
  }, 300_000);
});

describe("arriving together", () => {
  /** A database that needs a moment to find somebody's maker. */
  const slow = (ms = 60) => { const s = new MemoryStore(), read = s.member.bind(s); s.member = async (...a) => { await sleep(ms); return read(...a); }; return s; };

  it("gives everybody a place of their own", async () => {
    const code = Bot.code();
    await start(slow());
    const ann = await join("Ann", code, make("journey"));
    const others = await Promise.all(["Bo", "Cy", "Di"].map((n) => join(n, code)));
    const all = [ann, ...others];
    expect(new Set(all.map((b) => b.play.you)).size).toBe(4);
    await until("everybody to see everybody", () => all.every((b) => b.play.crew.length === 4 && b.sim.others().length === 3));
  }, 300_000);

  it("gives one person one maker, even from two pages at the same moment", async () => {
    const code = Bot.code();
    await start(slow());
    await join("Ann", code, make("journey"));
    const both = await Promise.allSettled([join("Bo", code, { id: "bo" }), join("Bo", code, { id: "bo" })]);
    await until("one of them to win", () => both.filter((r) => r.status === "fulfilled" && r.value.play.status === "playing").length === 1);
    for (const r of both) if (r.status === "rejected") expect(r.reason.why).toBe("replaced");
    expect(memberOf(code, "bo").length).toBe(1);
    expect(here(code).seats.size).toBe(2);
    // The one that is in can play.
    const winner = both.find((r) => r.status === "fulfilled" && r.value.play.status === "playing") as PromiseFulfilledResult<Bot>;
    await sleep(300);
    expect(await walk(winner.value, code, "bo")).toBeGreaterThan(1);
  }, 300_000);

  it("does not let somebody in who was sent away while their maker was being fetched", async () => {
    const code = Bot.code(), store = slow(500);
    await start(store);
    const ann = await join("Ann", code, { ...make("journey"), id: "ann" }), bo = await join("Bo", code, { id: "bo" });
    await until("both", () => ann.play.crew.length === 2);
    await leave(bo);
    await until("Bo to be gone", () => ann.play.crew.length === 1);
    await until("the save", () => !here(code)["vault"]["left"].size);
    const back = Bot.join(host!.url, "Bo", code, { id: "bo" });
    await sleep(200);
    here(code)["banned"].add(String(numberFor("bo")));
    await expect(back).rejects.toMatchObject({ why: "kicked" });
    expect(here(code).seats.size).toBe(1);
    // Nothing stays reserved: the place is free for the next one.
    expect((await join("Cy", code)).play.you).toBe(12);
  }, 300_000);
});

describe("a founder who brought a world along", () => {
  it("comes back as they left, not as they were in the solo world", async () => {
    const solo = new World(42), code = Bot.code();
    solo.load(solo.spawn.x, solo.spawn.z, 2);
    const sim = new Sim({ world: solo, spawn: solo.spawn, waylamps: solo.waylamps, mode: "workshop" });
    sim.player.slots[0] = { item: "poppy", count: 7 };
    await start(new MemoryStore());
    const ann = await join("Ann", code, { ...make("workshop"), id: "ann", bring: soloBytes(solo, sim.snapshot()) }), bo = await join("Bo", code);
    expect(count(ann, "poppy")).toBe(7);
    ann.commands.push({ type: "dropStack", slot: 0, count: 7 }, { type: "take", item: "sandstone", count: 40 });
    await until("tiles", () => count(ann, "sandstone") === 40);
    expect(await walk(ann, code, "ann", 1500, 2.1)).toBeGreaterThan(2);
    await until("both ends to agree", () => Math.hypot(ann.sim.player.x - memberOf(code, "ann")[0].maker.x, ann.sim.player.z - memberOf(code, "ann")[0].maker.z) < 0.01);
    const at = { ...ann.sim.player }, poppy = count(ann, "poppy");
    await leave(ann);
    await until("Ann to be gone", () => bo.play.crew.length === 1);
    const again = await join("Ann", code, { id: "ann" });
    expect([count(again, "sandstone"), count(again, "poppy")]).toEqual([40, poppy]);
    expect(Math.hypot(again.sim.player.x - at.x, again.sim.player.z - at.z)).toBeLessThan(0.1);
  }, 300_000);
});

describe("a world code", () => {
  it("may be typed as it was read out", async () => {
    const code = Bot.code();
    await start(new MemoryStore());
    await join("Ann", code, make("journey"));
    const bo = await join("Bo", ` ${showCode(code).toLowerCase()} `, { id: "bo" });
    expect(bo.play.code).toBe(code);
    expect(here(code).seats.size).toBe(2);
  }, 300_000);

  it("that cannot be one is turned down without knocking", async () => {
    const knocks: unknown[] = [], connector: Connector = { join: async (o) => { knocks.push(o); throw new Error("world_not_found"); }, reconnect: async (t) => { knocks.push(t); throw new Error("not found"); } };
    for (const code of ["", "ABC", "ABCD-EFG0", "nonsense!"]) await expect(Together.open({ connector, code, tokens: memoryTokens(), makeWorld: () => new World(1) })).rejects.toMatchObject({ why: "world_not_found" });
    expect(knocks).toEqual([]);
  });
});

describe("the ticket back to a held place", () => {
  type Who = { user: string; build: string } | null;
  /** Plays for a moment as `who` and returns the ticket a reload would find. */
  const ticketOf = async (code: string, who: Who): Promise<string | null> => {
    const box = memoryTokens(), door = localConnector(host!.url, "Ann", "ann");
    let kept: string | null = null;
    const b = await join("Ann", code, { ...make("journey"), tokens: { ...box, write: (v) => { kept = v; box.write(v); } }, connector: { ...door, who: () => who } });
    await leave(b);
    expect(box.read()).toBeNull();                                           // leaving throws it away
    return kept;
  };
  /** Which doors a page tries that finds this ticket. */
  const tries = async (ticket: string | null, code: string, who: Who): Promise<{ knocks: string[]; left: string | null }> => {
    let kept = ticket;
    const knocks: string[] = [], tokens: TokenBox = { read: () => kept, write: (v) => { kept = v; }, clear: () => { kept = null; } };
    const connector: Connector = { join: async () => { knocks.push("join"); throw new Error("world_not_found"); }, reconnect: async () => { knocks.push("reconnect"); throw new Error("not found"); }, who: () => who };
    await Together.open({ connector, code, tokens, makeWorld: () => new World(1) }).catch(() => undefined);
    return { knocks, left: kept };
  };

  it("is good for the same player on the same version only", async () => {
    const code = Bot.code(), ann = { user: "1", build: "7@0.1.0" };
    await start(new MemoryStore());
    const ticket = await ticketOf(code, ann);
    expect(ticket).not.toBeNull();
    expect((await tries(ticket, code, ann)).knocks).toEqual(["reconnect", "join"]);
    for (const who of [{ ...ann, user: "2" }, { ...ann, build: "7@0.2.0" }, null]) expect(await tries(ticket, code, who)).toEqual({ knocks: ["join"], left: null });
    expect((await tries(ticket, Bot.code(), ann)).knocks).toEqual(["join"]);
  }, 300_000);

  it("is not written down while it is not known who plays", async () => {
    await start(new MemoryStore());
    expect(await ticketOf(Bot.code(), null)).toBeNull();
  }, 300_000);

  it("goes, and the player with it, when somebody else signs in", async () => {
    const code = Bot.code(), tokens = memoryTokens();
    await start(new MemoryStore());
    let state = { isLoggedIn: true, userId: 5 as number | null, username: "ann" }, tell: ((s: typeof state) => void) | null = null, stopped = false;
    const local = localConnector(host!.url, "Ann", "ann");
    const sdk = {
      multiplayer: { join: async (_room: string, o?: Record<string, unknown>) => await local.join(o as never), reconnect: async (_room: string, t: string) => await local.reconnect(t) },
      me: { get userId() { return state.userId; }, onAuthChange: (f: (s: typeof state) => void) => { tell = f; return () => { stopped = true; }; } },
      app: { id: 7, version: "0.1.0" },
    };
    const connector = playdropConnector(sdk);
    expect(connector.who!()).toEqual({ user: "5", build: "7@0.1.0" });
    const ann = await join("Ann", code, { ...make("journey"), connector, tokens } as Partial<TogetherOptions>);
    expect(tokens.read()).not.toBeNull();
    state = { ...state, username: "ann2" }; tell!(state);                     // a new name is still the same person
    expect(ann.play.status).toBe("playing");
    state = { isLoggedIn: false, userId: null, username: "" }; tell!(state);
    expect([ann.play.status, ann.play.why, tokens.read(), stopped]).toEqual(["closed", "signed_out", null, true]);
    await until("the room to notice", () => !here(code) || here(code).seats.size === 0);
  }, 300_000);
});

describe("somebody else signing in while the door is still being answered", () => {
  type Link = Awaited<ReturnType<Connector["join"]>>;
  /** A connection that leads nowhere and only counts how often it was left. */
  const deadEnd = () => {
    const none = () => undefined, seen = { left: 0 };
    const link: Link = { reconnectionToken: "room:late", connection: { isOpen: true, close: none }, reconnection: { enabled: true, minUptime: 0, maxEnqueuedMessages: 9, maxRetries: 9, maxDelay: 9 }, send: none, sendBytes: none, onMessage: none, onDrop: none, onReconnect: none, onLeave: none, onError: none, leave: async () => { seen.left++; } };
    return { link, seen };
  };
  /** A page of Ann's whose doors answer when the test says so, and where Bob can sign in at any moment. */
  const page = (code: string, ticket: string | null) => {
    let user = "ann", changed: () => void = () => undefined;
    let kept = ticket && JSON.stringify({ code, token: ticket, at: Date.now(), user, build: "b" });
    const knocks: string[] = [], answers: { open: (l: Link) => void; refuse: (e: Error) => void }[] = [];
    const door = (name: string) => () => { knocks.push(name); return new Promise<Link>((open, refuse) => { answers.push({ open, refuse }); }); };
    const connector: Connector = { join: door("join"), reconnect: door("reconnect"), who: () => ({ user, build: "b" }), onWho: (f) => { changed = f; return () => { changed = () => undefined; }; } };
    const opened = Together.open({ connector, code, tokens: { read: () => kept, write: (v) => { kept = v; }, clear: () => { kept = null; } }, makeWorld: () => new World(1) }).then(() => "open", (e) => e.why as string);
    // `quietly`: the host has not said so yet, but would if asked.
    return { knocks, answers, opened, ticket: () => kept, bob: (quietly = false) => { user = "bob"; if (!quietly) changed(); }, keep: (v: string) => { kept = v; } };
  };

  it("does not leave the first one's maker standing in the room", async () => {
    const code = Bot.code(), tokens = memoryTokens();
    await start(new MemoryStore());
    await join("Own", code, make("workshop"));
    const door = localConnector(host!.url, "Ann", "ann");
    let user = "ann", changed: () => void = () => undefined, came = 0;
    const connector: Connector = { ...door, join: async (o) => { const link = await door.join(o); came = memberOf(code, "ann").length; user = "bob"; changed(); return link; }, who: () => ({ user, build: "b" }), onWho: (f) => { changed = f; return () => undefined; } };
    await expect(Together.open({ connector, code, tokens, makeWorld: () => new World(1) })).rejects.toMatchObject({ why: "signed_out" });
    expect(came).toBe(1);
    await until("Ann's place to be free", () => memberOf(code, "ann").length === 0, 3000);
    expect(here(code).seats.size).toBe(1);
    expect(tokens.read()).toBeNull();
  }, 300_000);

  for (const ticket of [null, "room:held"]) for (const quietly of [false, true]) it(`leaves a connection that arrives late, ${ticket ? "to a held place" : "by the front door"}${quietly ? ", even before the host tells" : ""}`, async () => {
    const p = page(Bot.code(), ticket), { link, seen } = deadEnd();
    p.bob(quietly);
    if (!quietly) expect(await p.opened).toBe("signed_out");
    p.answers[0].open(link);
    expect(await p.opened).toBe("signed_out");
    await sleep(20);
    expect([p.knocks, seen.left, link.reconnection!.enabled, p.ticket()]).toEqual([[ticket ? "reconnect" : "join"], 1, false, null]);
  });

  it("does not knock again in the name of the other one, nor touch their ticket", async () => {
    for (const [ticket, refusal] of [["room:held", "not found"], [null, "world_busy"]] as const) {
      const p = page(Bot.code(), ticket);
      p.bob();
      expect(await p.opened).toBe("signed_out");
      p.keep("Bob's own");                                                     // Bob has begun a visit of his own meanwhile
      p.answers[0].refuse(new Error(refusal));
      await sleep(700);
      expect([p.knocks.length, p.ticket()]).toEqual([1, "Bob's own"]);
    }
  });

  it("holds just as well when the line of a running game is being mended", async () => {
    await start(new MemoryStore());
    const door = localConnector(host!.url, "Ann", "ann"), answers: { open: (l: Link) => void; refuse: (e: Error) => void }[] = [];
    for (const late of ["refused", "opened"] as const) {
      const code = Bot.code();
      let user = "ann", changed: () => void = () => undefined, kept: string | null = null;
      const connector: Connector = { ...door, reconnect: () => new Promise<Link>((open, refuse) => { answers.push({ open, refuse }); }), who: () => ({ user, build: "b" }), onWho: (f) => { changed = f; return () => undefined; } };
      const ann = await join("Ann", code, { ...make("workshop"), id: "ann", connector, tokens: { read: () => kept, write: (v) => { kept = v; }, clear: () => { kept = null; } } });
      const n = answers.length, { link, seen } = deadEnd();
      [...here(code).seats][0].client.leave(4500);                             // a line that broke for no reason the game knows
      await until("the knock for the held place", () => answers.length > n);
      user = "bob"; changed();
      expect([ann.play.status, ann.play.why, kept]).toEqual(["closed", "signed_out", null]);
      kept = "Bob's own";
      if (late === "opened") answers[n].open(link); else answers[n].refuse(new Error("not found"));
      await sleep(50);
      expect([seen.left, kept, answers.length]).toEqual([late === "opened" ? 1 : 0, "Bob's own", n + 1]);
    }
  }, 300_000);
});

describe("the door", () => {
  it("stays locked, and who was sent away stays away, in the next room and after a restart", async () => {
    const db = new FakeDatabase(), code = Bot.code(), as = (id: string) => ({ id });
    await start(new MongoStore(db));
    const ann = await join("Ann", code, { ...make("journey"), ...as("ann") }), bo = await join("Bo", code, as("bo")), cy = await join("Cy", code, as("cy"));
    await until("everyone", () => ann.play.crew.length === 3);
    expect(ann.play.lock(true)).toBe(true);
    expect(ann.play.sendAway(cy.play.you)).toBe(true);
    await until("the lock", () => bo.play.info.locked);
    await until("Cy to be out", () => cy.play.status === "closed" && ann.play.crew.length === 2);
    await nextRoom(code, ann, bo);                                            // Bo was inside, so a locked door does not shut Bo out
    expect([ann.play.info.locked, bo.play.info.locked]).toEqual([true, true]);
    await expect(Bot.join(host!.url, "Cy", code, as("cy"))).rejects.toMatchObject({ why: "kicked" });
    await expect(Bot.join(host!.url, "Di", code, as("di"))).rejects.toMatchObject({ why: "world_locked" });

    await leave(bo, ann);
    await until("the room to end", () => !here(code));
    await host!.stop();
    // Later than the few minutes for which whoever was inside may still come back, see net-gate.test.ts.
    await start(new MongoStore(db), { followMs: -1 });
    await expect(Bot.join(host!.url, "Bo", code, as("bo"))).rejects.toMatchObject({ why: "world_locked" });
    await expect(Bot.join(host!.url, "Cy", code, as("cy"))).rejects.toMatchObject({ why: "kicked" });
    const back = await join("Ann", code, as("ann"));
    expect(back.play.info.locked).toBe(true);
    expect(back.play.lock(false)).toBe(true);
    await until("the door to open", () => !back.play.info.locked);
    await join("Bo", code, as("bo"));
    await expect(Bot.join(host!.url, "Cy", code, as("cy"))).rejects.toMatchObject({ why: "kicked" });
    expect(back.play.forgive()).toBe(true);
    await until("the list to be empty", () => here(code)["banned"].size === 0);
    await join("Cy", code, as("cy"));
  }, 300_000);

  it("is closed to newcomers only: whoever was inside this evening may come back, unless they were sent away", async () => {
    const code = Bot.code(), as = (id: string) => ({ id });
    await start(new MemoryStore());
    const ann = await join("Ann", code, { ...make("journey"), ...as("ann") }), bo = await join("Bo", code, as("bo"));
    await until("both", () => ann.play.crew.length === 2);
    expect(ann.play.lock(true)).toBe(true);
    await until("the lock", () => bo.play.info.locked);
    await leave(bo);                                                           // nobody holds a place for Bo any more
    await until("Ann to be alone", () => ann.play.crew.length === 1);
    await expect(Bot.join(host!.url, "Di", code, as("di"))).rejects.toMatchObject({ why: "world_locked" });
    const back = await join("Bo", code, as("bo"));
    await until("both again", () => ann.play.crew.length === 2);
    expect(back.play.info.locked).toBe(true);
    expect(ann.play.sendAway(back.play.you)).toBe(true);
    await until("Bo to be out", () => back.play.status === "closed" && ann.play.crew.length === 1);
    await expect(Bot.join(host!.url, "Bo", code, as("bo"))).rejects.toMatchObject({ why: "kicked" });
  }, 300_000);

  it("keeps the owner's lock through a change of keeper and an empty room", async () => {
    const code = Bot.code();
    await start(new MemoryStore());
    const ann = await join("Ann", code, { ...make("journey"), id: "ann" }), bo = await join("Bo", code, { id: "bo" });
    await until("both", () => ann.play.crew.length === 2);
    ann.play.lock(true);
    await until("owner's lock", () => !!bo.play.info.ownerLock);
    await leave(ann);
    await until("the new keeper", () => bo.play.keeper);
    expect(bo.play.lock(false)).toBe(false);
    // The room must enforce the same rule even if the UI doesn't.
    for (const lock of [false, true]) {
      expect(bo.play["say"](UP.door, { lock })).toBe(true);
      await sleep(120);
      expect(here(code)["shut"]).toBe(String(numberFor("ann")));
    }
    const stranger = () => Bot.join(host!.url, "Cy", code, { id: "cy" });
    await expect(stranger()).rejects.toMatchObject({ why: "world_locked" });
    await leave(bo); await until("the room to end", () => !here(code));
    await expect(stranger()).rejects.toMatchObject({ why: "world_locked" });
    const back = await join("Ann", code, { id: "ann" });
    expect(back.play.info.ownerLock).toBe(true);
    expect(back.play.lock(false)).toBe(true);
    await until("the lock to clear", () => !back.play.info.locked);
    await join("Cy", code, { id: "cy" });
  }, 300_000);

  it("that a stand-in locked does not shut the friends out for good", async () => {
    const code = Bot.code();
    await start(new MemoryStore());
    const ann = await join("Ann", code, make("journey")), bo = await join("Bo", code, { id: "bo" });
    await until("both", () => bo.play.crew.length === 2);
    await leave(ann);
    await until("Bo to hold the key", () => bo.play.keeper && bo.play.crew.length === 1);
    expect(bo.play.lock(true)).toBe(true);
    await until("the lock", () => bo.play.info.locked);
    await expect(Bot.join(host!.url, "Cy", code)).rejects.toMatchObject({ why: "world_locked" });
    await leave(bo);
    await until("the room to end", () => !here(code));
    expect((await join("Cy", code)).play.info.locked).toBe(false);
  }, 300_000);

  it("is shut to whom a stand-in sent away for as long as that room lasts, and the owner can open it at once", async () => {
    const code = Bot.code();
    await start(new MemoryStore());
    const ann = await join("Ann", code, { ...make("journey"), id: "ann" }), bo = await join("Bo", code, { id: "bo" }), cy = await join("Cy", code, { id: "cy" });
    await until("everyone", () => ann.play.crew.length === 3);
    await leave(ann);
    await until("Bo to hold the key", () => bo.play.keeper && bo.play.crew.length === 2);
    const sendCy = async (b: Bot): Promise<void> => { expect(bo.play.sendAway(b.play.you)).toBe(true); await until("Cy to be out", () => b.play.status === "closed"); };
    const knock = (): Promise<Bot> => Bot.join(host!.url, "Cy", code, { id: "cy" });
    await sendCy(cy);
    await expect(knock()).rejects.toMatchObject({ why: "kicked" });
    // The owner comes back into the same room and forgives.
    const back = await join("Ann", code, { id: "ann" });
    await expect(knock()).rejects.toMatchObject({ why: "kicked" });
    expect(back.play.forgive()).toBe(true);
    await sleep(250);
    const again = await join("Cy", code, { id: "cy" });
    await leave(back);
    await until("Bo to hold the key again", () => bo.play.keeper && bo.play.crew.length === 2);
    await sendCy(again);
    // Nobody has to come and undo it: the next room knows nothing of it.
    await nextRoom(code, bo);
    expect((await join("Cy", code, { id: "cy" })).play.status).toBe("playing");
  }, 300_000);
});
