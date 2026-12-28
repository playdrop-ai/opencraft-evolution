/** The game's side of a shared world, against the real room: names, pings, words, the way back, and every refusal in words. */
import { afterEach, describe, expect, it, vi } from "vitest";
import "../server/testing/quiet";
import { MemoryStore } from "../server/store/memory";
import { FakeDatabase } from "../server/testing/fake-mongo";
import { WorldRoom } from "../server/room";
import { BLOCK } from "../src/content/blocks";
import { MongoStore } from "../server/store/mongo";
import { Line, sleep, until } from "../server/testing/bots";
import { openHost, type Host } from "../server/testing/host";
import { mayRetry } from "../src/app/course";
import { Friends, endText, gateText, noticeText, partyLine, PING_STAYS, type FriendsNeeds } from "../src/app/friends";
import { localConnector } from "../src/net/local";
import { newCode, readCode, type Notice, type Refusal } from "../src/net";
import { read, setLanguage } from "../src/ui";
import { writeLaunch } from "../src/platform/launch";
import { codeText, inviteCode } from "../src/ui/screens/friends";
import { World } from "../src/world";

/** Written as a record, so that a new refusal without words does not compile. */
const REFUSALS = Object.keys({ world_not_found: 1, code_taken: 1, world_busy: 1, world_locked: 1, kicked: 1, room_full: 1, too_many_worlds: 1, storage_full: 1, storage_down: 1, bad_request: 1, version_mismatch: 1, replaced: 1, signed_out: 1, unreachable: 1, world_removed: 1, bad_upload: 1, old_land: 1 } satisfies Record<Refusal, 1>) as Refusal[];
let host: Host | null = null, clock = 0;
const all: Player[] = [];
class Player {
  readonly prefs = new Map<string, unknown>(); readonly said: string[] = []; readonly over: [Refusal | null, string][] = []; changes = 0;
  readonly friends: Friends;
  constructor(readonly name: string) {
    const needs: FriendsNeeds = {
      pref: (k) => this.prefs.get(k), setPref: (k, v) => { this.prefs.set(k, v); }, say: (x) => { this.said.push(read(x)); }, announce: (x) => { this.said.push(read(x)); }, now: () => clock,
      makeWorld: (seed, edits) => { const w = new World(seed); if (edits.length) w.importEdits(edits); return w; }, changed: () => { this.changes++; }, ended: (why, code) => { this.over.push([why, code]); },
    };
    this.friends = new Friends(needs);
    this.friends.door = localConnector(host!.url, name, name);
    all.push(this);
  }
  /** Runs its simulation for a while, as the frames of a page would. */
  async run(ms: number): Promise<void> { for (let t = 0; t < ms; t += 16) { this.friends.play?.sim.step(); await sleep(16); } }
}
afterEach(async () => { for (const p of all.splice(0)) await p.friends.leave().catch(() => undefined); await host?.stop(); host = null; vi.restoreAllMocks(); });
/** One store for all rooms, and one that says it keeps what it is given. */
class Lasting extends MemoryStore { override readonly durable = true; }
const openLasting = async () => { const store = new Lasting(); host = await openHost(0, async () => store, { farewellMs: 300 }); };
const open = async () => { host = await openHost(0, async () => new MemoryStore(), { farewellMs: 300 }); };

describe("two friends", () => {
  it("see each other, talk, point, close the gate and part", async () => {
    setLanguage("en"); clock = 0;
    await open();
    const ann = new Player("Ann"), bo = new Player("Bo"), code = newCode();
    await ann.friends.enter({ code, create: { seed: 5, mode: "workshop", name: "Copper Brook" } });
    expect(ann.friends.crew).toMatchObject({ name: "Copper Brook", mode: "workshop", owner: true, keeper: true, locked: false });
    expect(ann.friends.worlds).toEqual([{ code: ann.friends.play!.code, name: "Copper Brook", mode: "workshop", mine: true }]);
    await bo.friends.enter({ code: ann.friends.play!.code });
    await until("Bo in Ann's list", () => ann.friends.crew!.members.length === 2);
    expect(ann.said.some((s) => s.includes("Bo"))).toBe(true); expect(bo.friends.crew!.owner).toBe(false);

    // For half a minute each of them sees the way to the other.
    const eye = { x: 0, y: 60, z: 0, yaw: 0, pitch: 0, fov: 70 } as never, from = (p: Player, far: number) => { const o = p.friends.play!.sim.others()[0]; return p.friends.way({ x: o.x + far, y: o.y, z: o.z }, eye, 1.6); };
    await until("each sees the other", () => [ann, bo].every((p) => { const { sim } = p.friends.play!; sim.step(); sim.view(1); return sim.others().length === 1; }));
    expect(from(ann, 40)?.name).toBe("Bo"); expect(from(bo, 40)?.name).toBe("Ann"); clock = 29_000; expect(from(ann, 40)?.name).toBe("Bo"); clock = 31_000; expect(from(ann, 40)).toBeNull();
    clock = 0; expect(from(ann, 40), "over is over").toBeNull();

    bo.friends.play!.emote("hail"); bo.friends.play!.ping("gather", 3, 60, 4);
    await until("the ping", () => ann.friends.pings.length === 1);
    expect(ann.friends.marks().map((m) => m.kind)).toContain("ping");
    clock = PING_STAYS + 1; ann.friends.tidy(); expect(ann.friends.pings.length).toBe(0);

    ann.friends.play!.lock(true);
    await until("the lock", () => bo.friends.crew!.locked && ann.friends.crew!.locked);
    expect(await bo.friends.openForInvite(bo.friends.play!)).toBe(false);
    expect(await ann.friends.openForInvite(ann.friends.play!)).toBe(true);
    expect(ann.friends.crew!.locked).toBe(false);
    await until("the gate to open", () => !bo.friends.crew!.locked);
    ann.friends.play!.sendAway(ann.friends.crew!.members.find((m) => !m.you)!.id);
    await until("Bo outside", () => bo.over.length === 1);
    expect(bo.over[0][0]).toBe("kicked"); expect(bo.friends.crew).toBeNull(); expect(bo.friends.worlds).toEqual([]);
    ann.friends.play!.removeWorld();
    await until("the world gone", () => ann.over.length === 1);
    expect(ann.over[0][0]).toBe("world_removed"); expect(ann.friends.worlds).toEqual([]);
  }, 300_000);
  it("cannot open two gates at once, and hear why a gate is shut", async () => {
    await open();
    const cy = new Player("Cy"), first = cy.friends.enter({ code: "ABCDEFGH" });
    await expect(cy.friends.enter({ code: "ABCDEFGH" })).rejects.toMatchObject({ why: "world_busy" });
    await expect(first).rejects.toMatchObject({ why: "world_not_found" });
    expect(cy.friends.busy).toBe(false); expect(cy.friends.worlds).toEqual([]);
  }, 300_000);
});

describe("the list of known worlds", () => {
  it("counts durable current worlds only and retains old and temporary names", async () => {
    await open();
    const ann = new Player("Ann");
    for (let i = 0; i < 5; i++) ann.friends.remember({ code: newCode(), name: "Visit " + i, mode: "journey", mine: true });
    expect(ann.friends.atLimit).toBeNull();
    const old = Array.from({ length: 5 }, () => [newCode(), "Old land", "journey", 1, 1, 1]);
    ann.prefs.set("shared", old);
    expect(ann.friends.atLimit).toBeNull();
    expect(ann.friends.worlds).toHaveLength(5);
    for (let i = 0; i < 5; i++) ann.friends.remember({ code: newCode(), name: "Visit " + i, mode: "journey", mine: true }, true);
    expect(ann.friends.atLimit?.name).toBe("Visit 4");
  });
  it("never pushes out a world of one's own, because its code is the only way to it", async () => {
    await open();
    const ann = new Player("Ann"), own = newCode();
    await ann.friends.enter({ code: own, create: { seed: 1, mode: "workshop", name: "Mine" } });
    for (let i = 0; i < 9; i++) ann.friends.remember({ code: newCode(), name: `Visit ${i}`, mode: "journey" });
    expect(ann.friends.worlds.map((w) => w.code)).toContain(own);
    expect(ann.friends.worlds.filter((w) => !w.mine).map((w) => w.name)).toEqual(["Visit 8", "Visit 7", "Visit 6", "Visit 5", "Visit 4", "Visit 3"]);
  }, 300_000);
  it("gets own worlds back when the room names them", async () => {
    await openLasting();
    const ann = new Player("Ann"), codes: string[] = [];
    for (let i = 0; i < 5; i++) { const code = newCode(); codes.push(code); await ann.friends.enter({ code, create: { seed: i, mode: "workshop", name: `World ${i}` } }); await ann.friends.leave(); }
    ann.friends.forget(codes[0]);
    await expect(ann.friends.enter({ create: { seed: 9, mode: "workshop", name: "Sixth" } })).rejects.toMatchObject({ why: "too_many_worlds" });
    expect(ann.friends.worlds.filter((w) => w.mine).map((w) => w.code).sort()).toEqual([...codes].sort());
    await ann.friends.enter({ code: codes[0] });
    expect(ann.friends.crew!.name).toBe("World 0");
  }, 300_000);
  it("keeps the code when the room cannot be found after a break, and says what happened in the right words", async () => {
    await open(); setLanguage("en");
    const ann = new Player("Ann"), code = newCode();
    await ann.friends.enter({ code, create: { seed: 1, mode: "workshop", name: "Copper" } });
    const { port } = new URL(host!.url);
    await host!.stop(); host = await openHost(Number(port), async () => new MemoryStore(), { farewellMs: 300 });
    await until("the end of the visit", () => ann.over.length === 1, 25000);
    expect(ann.over).toEqual([["world_not_found", code]]);
    expect(ann.friends.worlds.map((w) => w.code)).toEqual([code]);
    expect(endText("world_not_found")).not.toBe(gateText("world_not_found"));
    expect(endText("world_not_found")).toContain("closed");
  }, 300_000);
});

describe("one gate after another", () => {
  it("has left the world we stand in before the next one is asked, without a word about it, and the way back is open", async () => {
    await openLasting();
    const ann = new Player("Ann"), bo = new Player("Bo"), a = newCode(), b = newCode();
    await ann.friends.enter({ code: a, create: { seed: 1, mode: "workshop", name: "A" } }); await bo.friends.enter({ code: b, create: { seed: 2, mode: "workshop", name: "B" } });
    await expect(ann.friends.enter({ code: "ABCDEFGH" })).rejects.toMatchObject({ why: "world_not_found" });
    // PlayDrop's SDK lets a page be in one room at a time, so nobody stands in A any more. The world is kept, and nothing has ended that the player would have to hear of.
    expect([ann.friends.play, ann.over, ann.friends.worlds.map((w) => w.code)]).toEqual([null, [], [a]]);
    await ann.friends.enter({ code: a, back: true });
    expect([ann.friends.play?.code, ann.friends.play?.status, ann.friends.crew!.owner]).toEqual([a, "playing", true]);
    await ann.friends.enter({ code: b });
    await until("both in B", () => bo.friends.crew!.members.length === 2);
    expect([ann.friends.crew!.name, ann.over]).toEqual(["B", []]);
  }, 300_000);
  it("waits for a leader who is slower, and lets go at once when the player goes back", async () => {
    await open();
    const ann = new Player("Ann"), bo = new Player("Bo"), code = newCode();
    clock = 0;
    const coming = bo.friends.enter({ code, patience: () => 60_000 });
    await sleep(400);
    await ann.friends.enter({ code, create: { seed: 1, mode: "workshop", name: "A" } });
    await coming;
    expect(bo.friends.crew!.name).toBe("A");
    const cy = new Player("Cy"), lost = cy.friends.enter({ code: "ABCDEFGH", patience: () => 60_000 }).catch((e: unknown) => e);
    await sleep(100); cy.friends.cancel();
    expect(cy.friends.busy).toBe(false);
    await cy.friends.enter({ code });
    expect(await lost).toBeInstanceOf(Error); expect(cy.friends.crew!.members.length).toBe(3);
  }, 300_000);
  it("enters the same world once more without losing it", async () => {
    await openLasting();
    const ann = new Player("Ann"), code = newCode();
    await ann.friends.enter({ code, create: { seed: 1, mode: "workshop", name: "A" } });
    await ann.friends.enter({ code, anew: true });
    await ann.run(300);
    expect([ann.friends.play!.status, ann.friends.crew!.members.length]).toEqual(["playing", 1]);
  }, 300_000);
  it("stays in its world until the party has its room, and leaves at once when the line there breaks", async () => {
    await openLasting(); clock = 0;
    const ann = new Player("Ann"), bo = new Player("Bo"), a = newCode(), b = newCode(); let ready = false;
    await ann.friends.enter({ code: a, create: { seed: 1, mode: "workshop", name: "A" } }); await bo.friends.enter({ code: b, create: { seed: 2, mode: "workshop", name: "B" } });
    const follow = () => bo.friends.enter({ code: a, anew: true, patience: () => 60_000, meets: () => ready });
    // The start is called off: nothing has happened.
    const off = follow().catch((e: unknown) => e); await sleep(300); expect([bo.friends.busy, bo.friends.play?.status, bo.friends.play?.code]).toEqual([true, "playing", b]);
    bo.friends.cancel(); expect(await off).toBeInstanceOf(Error); expect([bo.friends.play?.status, bo.friends.play?.code]).toEqual(["playing", b]);
    // Mending the line would use up the seat that PlayDrop holds in the party's room.
    const coming = follow(); await sleep(100); (bo.friends.play as unknown as { link: { connection: { close(): void } } }).link.connection.close();
    await until("Bo to have left", () => bo.friends.play === null); ready = true; await coming;
    expect([bo.friends.play!.code, bo.over]).toEqual([a, []]);
  }, 300_000);
});

describe("a night that waits for the others", () => {
  it("is explained even where a warning about the save is standing, and only then", async () => {
    await openLasting(); setLanguage("en");
    const ann = new Player("Ann");
    await ann.friends.enter({ create: { seed: 1, mode: "journey", name: "A" } });
    const play = ann.friends.play as unknown as { info: { saved: boolean }; resting: { n: number; of: number } | null; status: string };
    play.info = { ...play.info, saved: false };
    expect(ann.friends.banner).toMatchObject({ icon: "warn" });
    play.resting = { n: 1, of: 2 };
    expect(ann.friends.banner).toMatchObject({ icon: "rest", short: "1 of 2 in bed" });
    play.status = "reconnecting"; expect(ann.friends.banner).toMatchObject({ busy: true });
    play.status = "playing"; play.resting = null; expect(ann.friends.banner).toMatchObject({ icon: "warn" });
  }, 300_000);
});

describe("a save outage during a lost connection", () => {
  it("keeps the warning until a real save succeeds after rejoining", async () => {
    const db = new FakeDatabase(), store = new MongoStore(db);
    host = await openHost(0, async () => store, { saveEveryMs: 400, farewellMs: 300 });
    const cable = await Line.open(host.url), ann = new Player("Ann");
    ann.friends.door = localConnector(cable.url, "Ann", "Ann");
    try {
      const play = await ann.friends.enter({ create: { seed: 42, mode: "workshop", name: "Kept" } });
      expect(ann.friends.crew?.saved).toBe(true);
      vi.spyOn(console, "error").mockImplementation(() => {});
      db.broken = "connection lost";
      await until("storage warning", () => ann.friends.crew?.saved === false, 15_000);
      cable.cut(700);
      await until("disconnected", () => play.status === "reconnecting", 10_000);
      await until("back in the room", () => play.status === "playing", 15_000);
      expect(ann.friends.crew?.saved).toBe(false);
      expect(ann.friends.banner?.icon).toBe("warn");
      db.broken = null;
      await until("saving again", () => ann.friends.crew?.saved === true, 15_000);
      expect(ann.friends.banner).toBeNull();
    } finally { db.broken = null; await ann.friends.leave(); cable.close(); }
  }, 90_000);
});

describe("a world that is full", () => {
  it("clears a warning when the last block was removed while this player was offline", async () => {
    const store = new Lasting();
    host = await openHost(0, async () => store, { cells: 1, farewellMs: 300 });
    const cable = await Line.open(host.url), ann = new Player("Ann"), bo = new Player("Bo"), code = newCode();
    ann.friends.door = localConnector(cable.url, "Ann", "Ann");
    try {
      const play = await ann.friends.enter({ code, create: { seed: 42, mode: "workshop", name: "One brick" } });
      const { land } = WorldRoom.open.get(code)!.sim;
      const x = Math.floor(land.spawn.x), y = Math.floor(land.spawn.y) + 6, z = Math.floor(land.spawn.z);
      const before = land.get(x, y, z);
      land.setBlock(x, y, z, BLOCK.stone_bricks);
      await until("no space", () => ann.friends.worldFull);
      await bo.friends.enter({ code });
      expect(bo.friends.worldFull).toBe(true);
      cable.cut(1_300);
      await until("offline", () => play.status === "reconnecting", 10_000);
      land.setBlock(x, y, z, before);
      await until("the other player gets the all-clear", () => !bo.friends.worldFull);
      await until("back", () => play.status === "playing", 15_000);
      expect(ann.friends.worldFull).toBe(false);
      expect(ann.friends.banner).toBeNull();
    } finally { await ann.friends.leave(); cable.close(); }
  }, 60_000);
  it("says so once in full, and keeps a short word in sight until there is room again", async () => {
    await openLasting(); setLanguage("en");
    const ann = new Player("Ann");
    await ann.friends.enter({ create: { seed: 1, mode: "workshop", name: "A" } });
    const room = (n: Notice) => (ann.friends.play as unknown as { onNotice(n: Notice): void }).onNotice(n);
    room({ kind: "world_full" });
    expect(ann.said.at(-1)).toBe(noticeText({ kind: "world_full" }));
    expect(ann.friends.banner).toMatchObject({ short: "World is full" });
    room({ kind: "room_again" });
    expect([ann.friends.banner, ann.said.at(-1)]).toEqual([null, noticeText({ kind: "room_again" })]);
  }, 300_000);
});

describe("the people of a party", () => {
  it("are named while they are on their way", () => {
    setLanguage("en");
    const who = (userId: number, state: string) => ({ userId, username: `user${userId}`, displayName: userId === 3 ? null : `P${userId}`, state });
    expect(partyLine(null, 1)).toBeNull(); expect(partyLine({ leaderUserId: 1 }, 1)).toBeNull();
    expect(partyLine({ leaderUserId: 1, participants: [who(1, "inGame"), who(2, "invited"), who(3, "invited"), who(4, "joining")] }, 1)).toBe("Inviting P2, user3");
    expect(partyLine({ leaderUserId: 1, participants: [who(1, "inGame"), who(4, "joining")] }, 1)).toBe("On the way: P4");
  });
});

describe("the way back", () => {
  const at = 1_000_000;
  it("counts for a reload and not for the next day", () => {
    const ticket = JSON.stringify({ code: "KMPR4T7W", at });
    expect(Friends.returnCode(ticket, at + 5_000)).toBe("KMPR4T7W");
    for (const [text, now] of [[ticket, at + 60_000], [null, at], ["{", at], [JSON.stringify({ code: "nope", at }), at], [JSON.stringify({ code: "KMPR4T7W" }), at]] as const) expect(Friends.returnCode(text, now)).toBeNull();
  });
});

describe("words", () => {
  it("exist for every refusal and notice in both languages", () => {
    for (const l of ["en", "fr"] as const) {
      setLanguage(l);
      for (const why of REFUSALS) { const text = gateText(why, ["KMPR4T7W"]); expect(text, `${l} ${why}`).not.toMatch(/^gate\.|\{|_/); expect(text.length).toBeGreaterThan(12); expect(endText(why), `${l} ${why}`).not.toMatch(/^gate\.|\{|_/); expect(typeof mayRetry(why)).toBe("boolean"); }
      for (const kind of ["closing_soon", "world_full", "room_again", "not_saving", "saving_again", "locked", "unlocked", "not_removed"]) expect(noticeText({ kind, ms: 60_000 }), `${l} ${kind}`).not.toMatch(/^net\.|\{|_/);
    }
    setLanguage("en");
  });
  it("keep a code in one piece where a line ends, and it can still be copied from there", () => {
    for (const l of ["en", "fr"] as const) {
      setLanguage(l);
      const text = gateText("too_many_worlds", ["ZKHB52TR", "KMPR4T7W"]), codes = text.split(/[\s,]+/).filter((w) => /^[A-Z0-9]{4}\W[A-Z0-9]{4}\.?$/.test(w));
      expect(codes.length, text).toBe(2);
      expect(text).not.toMatch(/[A-Z0-9]-[A-Z0-9]/);
      expect(codes.map((c) => readCode(c.replace(/\.$/, "")))).toEqual(["ZKHB52TR", "KMPR4T7W"]);
    }
    setLanguage("en");
  });
  it("extracts a room from a pasted invite without truncating a website into a code", () => {
    const room = "KMPR4T7W", payload = writeLaunch({ kind: "room", room });
    const page = "https://www.playdrop.ai/@mnouz/opencraft-evolution";
    expect(inviteCode(" kmpr-4t7w  ")).toBe(room);
    expect(inviteCode(page + "?v=2.1.0&p=" + payload + "&via=share")).toBe(room);
    expect(inviteCode("http://localhost:5199/#oce=" + payload)).toBe(room);
    const seed = writeLaunch({ kind: "world", seed: 123, mode: "journey" });
    for (const invalid of [page, page + "?p=" + seed, page + "?p=" + payload + "&p=" + payload, page + "?p=broken",
      "https://example.org/?p=" + payload, "01234567", "kmpr-4t7w-extra", "not a code", "a".repeat(3000)]) expect(inviteCode(invalid)).toBeNull();
  });
  it("read a code however it is typed", () => { expect(codeText("kmpr 4t7w")).toBe("KMPR-4T7W"); expect(codeText("kmpr-4t7w-extra")).toBe("KMPR-4T7W"); expect(codeText("km")).toBe("KM"); });
});
