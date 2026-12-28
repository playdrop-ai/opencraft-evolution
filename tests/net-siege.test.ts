/**
 * The room as somebody with a changed client sees it, and as somebody who is woken at three in the morning because of it:
 * floods, odd values, people who come and go without end, clients that do not read, rules that break, and what the log says.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../server/testing/quiet";
import { Protocol, Room } from "@colyseus/core";
import { CHEST, makeState } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { decodeInputs, encodeInputs } from "../src/net/inputs";
import { CLOSE } from "../src/net/limits";
import { soloBytes } from "../src/net";
import { NO_INPUT, Sim } from "../src/sim";
import { BEHAVIOUR } from "../src/sim/creatures/index";
import { Rng } from "../src/sim/num";
import { World } from "../src/world";
import { checkCommand, cleanName } from "../server/guard";
import { bringWorld } from "../server/keeping";
import { Land } from "../server/land";
import { note, out, reason, worldMark } from "../server/log";
import { loadMember, type Member } from "../server/member";
import { WorldRoom } from "../server/room";
import { SharedSim } from "../server/shared-sim";
import { MemoryStore } from "../server/store/memory";
import { MongoStore } from "../server/store/mongo";
import type { WorldStore } from "../server/store/types";
import { FakeDatabase } from "../server/testing/fake-mongo";
import { Bot, sleep, until } from "../server/testing/bots";
import { openHost, type Host } from "../server/testing/host";
import { HELLO, Raw } from "../server/testing/raw";
import { numberFor } from "../server/testing/sign-in.mjs";
import type { Tuning } from "../server/tuning";

let host: Host | null = null;
const bots: Bot[] = [], raws: Raw[] = [];
type JoinArgs = Parameters<typeof Bot.join> extends [string, ...infer R] ? R : never;
const join = async (...a: JoinArgs): Promise<Bot> => { const b = await Bot.join(host!.url, ...a); bots.push(b); return b; };
const raw = async (name: string, code: string, more?: { confirm?: boolean }): Promise<Raw> => { const r = await Raw.join(host!.url, name, { key: code }, more); raws.push(r); return r; };
const leave = async (...list: Bot[]) => { for (const b of list) { await b.leave(); const i = bots.indexOf(b); if (i >= 0) bots.splice(i, 1); } };
const start = async (store: WorldStore = new MemoryStore(), tuning: Partial<Tuning> = {}) => { host = await openHost(0, async () => store, { farewellMs: 300, ...tuning }); };
beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => undefined); });
afterEach(async () => { for (const r of raws.splice(0)) r.cut(); await leave(...bots.slice()); await host?.stop(); host = null; vi.restoreAllMocks(); });

const make = (mode: "journey" | "workshop" = "workshop") => ({ create: { seed: 42, mode, name: "Siege" } });
const here = (code: string) => WorldRoom.open.get(code)!;
const seatOf = (code: string, id: string) => [...here(code).seats].find((s) => s.member.userId === String(numberFor(id)));
const bad = (h: Host) => h.log.filter((l) => /\[world\] (warn|error)/.test(l));
/** Somebody honest is there the whole time, and has to notice nothing. */
const undisturbed = async (code: string, ann: Bot) => {
  const at = ann.sim.tick, tick = here(code).sim.tick;
  // Four tenths of a second of the game, on both ends. A crowded machine takes longer for them.
  await until("Ann and the room to go on", () => ann.sim.tick >= at + 24 && here(code).sim.tick >= tick + 24);
  expect(ann.play.status).toBe("playing");
  expect([...here(code).sim.members].every(sound)).toBe(true);
};
const sound = (m: Member) => { const p = m.maker; return [p.x, p.y, p.z, p.vx, p.vy, p.vz, p.yaw, p.pitch, p.health, p.food, p.air, p.lasting].every(Number.isFinite) && p.slots.every((s) => s === null || (Number.isInteger(s.count) && s.count > 0 && s.count <= 9999)); };

describe("a changed client", () => {
  it("that never confirms being in gets nothing, nothing piles up for it, and it has to go", async () => {
    const code = Bot.code();
    // Time enough to come in and say hello, however crowded the machine is. Eve's time runs out when the test says so.
    await start(undefined, { helloMs: 600_000 });
    const ann = await join("Ann", code, make()), eve = await raw("eve", code, { confirm: false });
    eve.say("hi", HELLO);
    await until("the hello", () => seatOf(code, "eve")?.hello != null);
    const seat = seatOf(code, "eve")!, kept = (seat.client as unknown as { _enqueuedMessages: unknown[] })._enqueuedMessages;
    // Fifteen steps of the room are three quarters of a second, and Ann is told of what goes on in all of them.
    const steps = () => here(code)["steps"], from = steps();
    await until("the room to go on", () => steps() >= from + 15);
    expect(kept.length).toBeLessThan(5);
    expect([seat.welcomed, eve.code]).toEqual([false, 0]);
    WorldRoom.tuning.helloMs = Date.now() - seat.opened + 500;
    const last = seat.opened + WorldRoom.tuning.helloMs;
    await until("the end", () => seat.closing);
    expect(Date.now()).toBeGreaterThan(last);
    await until("Eve to hear of it", () => eve.code !== 0);
    expect(eve.code).toBe(CLOSE.silent);
    await undisturbed(code, ann);
    expect(host!.log.some((l) => l.includes("sent_away") && l.includes("why=never_confirmed"))).toBe(true);
  }, 300_000);

  it("that does not read what it is sent has to go before it fills the memory", async () => {
    const code = Bot.code();
    await start(undefined, { unreadBytes: 2 ** 20 });
    const ann = await join("Ann", code, make()), eve = await raw("eve", code);
    eve.say("hi", HELLO);
    await until("the world to arrive", () => seatOf(code, "eve")?.live === true);
    eve.stopReading();
    const { client } = seatOf(code, "eve")!, ref = client.ref as unknown as { bufferedAmount: number };
    let most = 0;
    // The system between the two takes a few megabytes before anything waits on our side.
    for (let i = 0; i < 400 && seatOf(code, "eve")?.closing === false; i++) { client.sendBytes("edits", new Uint8Array(256 * 1024)); most = Math.max(most, ref.bufferedAmount); await sleep(15); }
    expect(seatOf(code, "eve")?.closing ?? true).toBe(true);
    expect(most).toBeLessThan(24 * 2 ** 20);
    await undisturbed(code, ann);
    expect(host!.log.some((l) => l.includes("why=does_not_read"))).toBe(true);
  }, 300_000);

  it("that floods is cut off, whatever it floods with", async () => {
    const code = Bot.code();
    await start(undefined, { holdSeconds: 1 });
    const ann = await join("Ann", code, make());
    const batch = encodeInputs({ first: 1, seen: 1, ticks: [{ input: NO_INPUT, commands: [] }] });
    const floods: ((r: Raw) => void)[] = [(r) => r.say("emote", 1), (r) => r.say("ping", { kind: "look", x: 0, y: 0, z: 0 }), (r) => r.sayBytes("in", batch), (r) => r.say("door", { lock: true }), (r) => r.bytes(new Uint8Array([Protocol.PING]))];
    for (const flood of floods) {
      const eve = await raw("eve", code);
      eve.say("hi", HELLO);
      await until("Eve to be in", () => seatOf(code, "eve")?.live === true);
      for (let i = 0; i < 300; i++) flood(eve);
      await until("the end", () => eve.code !== 0);
      await until("the seat to be free", () => !seatOf(code, "eve")?.connected);
    }
    await undisturbed(code, ann);
    expect(bad(host!)).toEqual([]);
  }, 300_000);

  it("cannot bring the room down with bytes that mean nothing", async () => {
    const code = Bot.code(), rng = new Rng(7), { ROOM_DATA: D, ROOM_DATA_BYTES: B } = Protocol;
    await start(undefined, { holdSeconds: 1 });
    const ann = await join("Ann", code, make());
    const nest = (n: number, by: number) => new Uint8Array(n).fill(by), hi = [0xa2, 0x68, 0x69];
    const frames: Uint8Array[] = [
      [], [0], [255], [D], [B], [D, 0xdb, 255, 255, 255, 255], [D, 0xa5, 1], [D, 0xc0], [D, 0xcb, 0x7f, 0xf8, 0, 0, 0, 0, 0, 0], [B, 0xda, 255, 255], [D, ...hi], [D, ...hi, 0xc1],
      [D, ...hi, 0xdd, 255, 255, 255, 255], [D, ...hi, 0xdf, 255, 255, 255, 255], [D, ...hi, 0xdb, 255, 255, 255, 255], [D, ...hi, 0xc6, 255, 255, 255, 255], [D, ...hi, 0xc9, 255, 255, 255, 255, 1],
      [D, 0xa9, ...Buffer.from("__proto__"), 1], [D, 0xab, ...Buffer.from("constructor"), 1], [D, 0xa1, 0x2a, 1], [B, 0xa2, 0x69, 0x6e, 255, 255, 255, 255, 255, 255], [B, 0xa5, ...Buffer.from("bring"), 1, 2, 3],
    ].map((b) => new Uint8Array(b));
    // Lists in lists in lists, a hundred thousand deep.
    for (const by of [0x91, 0x81]) frames.push(new Uint8Array([D, ...hi, ...nest(100_000, by)]));
    for (let i = 0; i < 200; i++) {
      const b = new Uint8Array(rng.int(1, 60));
      for (let j = 0; j < b.length; j++) b[j] = rng.int(0, 255);
      if (rng.chance(0.7)) b[0] = rng.chance(0.5) ? D : B;
      if (rng.chance(0.5)) b.set(hi.slice(0, b.length - 1), 1);
      frames.push(b);
    }
    let eve = await raw("eve", code), sent = 0;
    for (const f of frames) {
      // A few on each line, or the rate limit alone would keep them out.
      if (eve.code || sent >= 12) { eve.cut(); await until("the line to end", () => !seatOf(code, "eve")?.connected); eve = await raw("eve", code); sent = 0; }
      eve.bytes(f); sent++;
      if (sent % 4 === 0) await sleep(5);
    }
    await undisturbed(code, ann);
    expect(host!.log.filter((l) => /error/.test(l))).toEqual([]);
  }, 300_000);

  it("cannot bring a maker into a state that is no state", () => {
    const rng = new Rng(11), sim = new SharedSim(new Land(42), "workshop"), m = loadMember(0, "1", "Eve", sim.land.spawn, null);
    sim.land.ground(m.maker.x, m.maker.z);
    Object.assign(m.maker, { ...sim.newMaker(sim.land.spawn), id: m.id });
    sim.members.add(m); m.present = true;
    const wild = [NaN, Infinity, -1, 1e308, 0.5, 2 ** 53, "7", null, undefined, {}, [], true], pick = <T>(l: readonly T[]) => l[rng.int(0, l.length - 1)];
    const orders = ["craft", "moveStack", "sendStack", "layRecipe", "clearGrid", "take", "dropStack", "eat", "rest", "closeContainer", "__proto__", 5];
    const order = () => ({ type: pick(orders), recipe: pick(["stick", "chest", "__proto__", "constructor", "", ...wild]), item: pick(["dirt", "chest", "iron_helmet", "__proto__", "constructor", ...wild]), all: pick([true, false, ...wild]), count: pick([0, 1, 99, 999, ...wild]), from: pick([0, 5, 26, 36, 41, 50, 64, 90, ...wild]), to: pick([0, 5, 26, 40, 41, 50, 64, 66, undefined, ...wild]), slot: pick([0, 3, 50, ...wild]) });
    let played = 0, refused = 0;
    for (let round = 0; round < 6000; round++) {
      const good = encodeInputs({ first: round * 4 + 1, seen: pick([0, sim.tick, 4e9]), ticks: Array.from({ length: rng.int(1, 4) }, () => ({ input: { ...NO_INPUT, moveX: rng.range(-1, 1), moveZ: rng.range(-1, 1), yaw: rng.range(-9, 9), pitch: rng.range(-2, 2), jump: rng.chance(0.3), crouch: rng.chance(0.1), flyToggle: rng.chance(0.1), primary: rng.chance(0.4), secondary: rng.chance(0.4), slot: rng.int(0, 8) }, commands: rng.chance(0.3) ? [order() as never] : [] })) });
      const bytes = rng.chance(0.5) ? good : good.map((b) => (rng.chance(0.08) ? rng.int(0, 255) : b));
      let batch;
      try { batch = decodeInputs(bytes); } catch { refused++; continue; }
      batch.ticks.forEach((t, i) => sim.play(m, t.input, t.commands.flatMap((c) => checkCommand(c, sim.mode) ?? []), Math.min(i, 2), batch.seen));
      sim.advance(); played++;
      if (!sound(m)) throw new Error(`round ${round}: ${JSON.stringify(m.maker)}`);
    }
    expect(played).toBeGreaterThan(3000); expect(refused).toBeGreaterThan(300);
    for (const id of sim.containers.keys()) expect(id).toMatch(/^-?\d+,\d+,-?\d+$/);
  }, 300_000);

  it("cannot make everybody listen to a door that is locked and unlocked without end, nor save each time", async () => {
    const code = Bot.code(), db = new FakeDatabase(), store = new MongoStore(db), told: string[] = [];
    await start(store, { hurryMs: 400 });
    const ann = await join("Ann", code, make());
    // The 25 raw lock messages a second must test the door's own allowance. Sending movement as well
    // would take the bot over the room's 30 messages a second and exercise the separate flood cutoff.
    ann.sim.frozen = true;
    const bo = await join("Bo", code), save = vi.spyOn(store, "save"), room = here(code), from = room["steps"], began = performance.now();
    bo.play.on("notice", (n) => told.push(n.kind));
    for (let i = 0; i < 50; i++) { ann.link!.send("door", { lock: i % 2 === 0 }); await sleep(40); }
    // Six at once and one a second of the room after that, over two seconds and a bit, or longer on a crowded machine.
    expect(told.length).toBeGreaterThanOrEqual(6); expect(told.length).toBeLessThanOrEqual(6 + Math.ceil((room["steps"] - from) / 20));
    expect(save.mock.calls.length).toBeLessThanOrEqual((performance.now() - began) / 400 + 2);
    expect([ann, bo].every((b) => b.play.status === "playing")).toBe(true);
    expect(ann.busiest).toBeLessThanOrEqual(room.maxMessagesPerSecond);
    expect(ann.statuses).toEqual([]);
    expect(bo.statuses).toEqual([]);
    // Start with a confirmed open door. The burst above may already have left it locked.
    const stored = () => String(db.table("worlds").get(code)?.state);
    for (const lock of [false, true]) {
      const at = room["steps"], before = told.length;
      await until("one more door change", () => room["steps"] >= at + 21);
      ann.link!.send("door", { lock });
      await until("the change to reach the other maker", () => told.length > before && told.at(-1) === (lock ? "locked" : "unlocked"));
      await until("the change to be stored", () => (lock ? /"shut":"\d+"/ : /"shut":""/).test(stored()));
    }
  }, 300_000);
});

describe("a changed client at the door", () => {
  /** Asks for a place and never opens the connection. */
  const reserve = async (name: string, key: string): Promise<string> => {
    const r = await fetch(`${host!.url.replace("ws:", "http:")}/matchmake/joinOrCreate/world`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer dev:${name}@${name}` }, body: JSON.stringify({ key }) });
    const a = await r.json() as { sessionId?: string; error?: string };
    return a.sessionId ? "placed" : a.error ?? "refused";
  };

  it("cannot open a world under another spelling of its code and so keep its owner out", async () => {
    const code = Bot.code();
    await start();
    await leave(await join("Ann", code, make()));
    await until("the room to end", () => !here(code));
    for (const key of [code.toLowerCase(), `${code.slice(0, 4)}-${code.slice(4)}`, ` ${code}`]) {
      expect(await reserve("eve", key), key).toContain("bad_request");
      expect(here(code), key).toBeUndefined();
    }
    expect((await join("Ann", code)).play.status).toBe("playing");
  }, 300_000);

  it("holds one place at most, however often it asks", async () => {
    const code = Bot.code();
    await start();
    const ann = await join("Ann", code, make());
    here(code).seatReservationTimeout = 600;                                  // her place must not run out while the others come in, which takes long on a crowded machine
    for (let i = 0; i < 12; i++) await reserve("eve", code);
    for (let i = 0; i < 6; i++) await join(`B${i}`, code);
    // Eve may still come in, and that makes eight.
    expect(await reserve("ninth", code)).toContain("room_full");
    await undisturbed(code, ann);
  }, 300_000);

  it("holds none once it was sent away, or while the door is locked", async () => {
    const code = Bot.code();
    await start();
    const ann = await join("Ann", code, make()), eve = await join("Eve", code, { id: "eve" });
    await until("both", () => ann.play.crew.length === 2);
    for (let i = 0; i < 6; i++) await join(`B${i}`, code);
    ann.play.sendAway(eve.play.you);
    await until("Eve to be gone", () => here(code).seats.size === 7);
    for (let i = 0; i < 9; i++) await reserve("eve", code);
    await expect(Bot.join(host!.url, "Eve", code, { id: "eve" })).rejects.toMatchObject({ why: "kicked" });
    const bo = await join("Bo", code);
    expect(bo.play.crew.length).toBe(8);
    await leave(bo);
    await until("seven again", () => here(code).seats.size === 7);
    ann.play.lock(true);
    await until("the lock", () => here(code)["shut"] !== "");
    for (const who of ["s1", "s2", "s3"]) await reserve(who, code);
    await expect(Bot.join(host!.url, "Cy", code)).rejects.toMatchObject({ why: "world_locked" });
    expect((await join("Bo", code)).play.crew.length).toBe(8);               // was inside this evening
  }, 300_000);

  it("never gets a ninth maker in, also when the door opens for many who wait before it", async () => {
    const code = Bot.code();
    await start();
    const ann = await join("Ann", code, make());
    ann.play.lock(true);
    await until("the lock", () => here(code)["shut"] !== "");
    const waiting = await Promise.all(Array.from({ length: 10 }, (_, i) => Raw.reserve(host!.url, `s${i}`, { key: code })));
    ann.play.lock(false);
    await until("the door to open", () => here(code)["shut"] === "");
    const came = await Promise.allSettled(waiting.map(async (seat) => { raws.push(await Raw.enter(host!.url, seat)); }));
    expect(came.filter((r) => r.status === "fulfilled").length).toBe(7);
    expect(here(code).seats.size).toBe(8);
    expect(Math.max(...[...here(code).seats].map((s) => s.member.seat))).toBe(7);
    await undisturbed(code, ann);
  }, 300_000);

  it("is told that eight are inside, also after a place that did not count has run out", async () => {
    const code = Bot.code();
    await start();
    const ann = await join("Ann", code, make());
    for (let i = 0; i < 6; i++) await join(`B${i}`, code, { id: `B${i}` });
    const usual = here(code).seatReservationTimeout;
    here(code).seatReservationTimeout = 2;
    expect(await reserve("B0", code)).toBe("placed");
    here(code).seatReservationTimeout = usual;                                // only this place runs out, and nobody else has to hurry
    const last = await join("B6", code);
    await sleep(2500);
    expect(await reserve("ninth", code)).toContain("room_full");
    await leave(last);
    await until("seven", () => here(code).seats.size === 7);
    expect((await join("Bo", code)).play.crew.length).toBe(8);
    await undisturbed(code, ann);
  }, 300_000);

  it("finds a full room full, whatever Colyseus keeps its places in", async () => {
    const code = Bot.code(), eight = (place: (id: number) => unknown) => Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`s${i}`, place(i)]));
    await start();
    await join("Ann", code, make());
    // The list of places is private to Colyseus, and PlayDrop runs another version of it than the tests do. Colyseus' own count stays right in each of them.
    const room = here(code), own = room["_reservedSeats"], person = (i: number) => ({ userId: 900 + i });
    vi.spyOn(Room.prototype, "hasReachedMaxClients").mockReturnValue(true);
    const full = (places: unknown) => { try { room["_reservedSeats"] = places as typeof own; return room.hasReachedMaxClients(); } finally { room["_reservedSeats"] = own; } };
    expect({ known: full(eight((i) => [{}, person(i)])), oneAccount: full(eight(() => [{}, person(0)])) }).toEqual({ known: true, oneAccount: false });
    const odd: Record<string, unknown> = { missing: undefined, null: null, empty: {}, map: new Map(Object.entries(eight((i) => [{}, person(i)]))), list: Array.from({ length: 8 }, (_, i) => [{}, person(i)]), objects: eight((i) => ({ auth: person(i) })), swapped: eight((i) => [person(i), {}]), words: eight(() => "taken"), nothing: eight(() => null), holes: eight(() => undefined) };
    for (const [name, places] of Object.entries(odd)) expect(full(places), name).toBe(true);
  }, 300_000);
});

describe("an honest client after a hole in the line", () => {
  it("sends every order that waited, in messages the room takes", async () => {
    const code = Bot.code();
    await start();
    const ann = await join("Ann", code, make()), link = ann.link!, sent: Uint8Array[] = [];
    vi.spyOn(link, "sendBytes").mockImplementation((_, b) => { sent.push(b); });
    // As after eight tenths of a second with the most orders a tick can hold.
    const rest = { type: "closeContainer" as const };
    ann.sim.outgoing = Array.from({ length: 48 }, (_, i) => ({ input: { ...NO_INPUT, tick: 1000 + i }, commands: [rest, rest, rest, rest] }));
    for (let i = 0; i < 100 && ann.sim.outgoing.length; i++) { ann.play.budget["sent"].length = 0; ann.play["answeredAt"] = performance.now(); ann.play["easyUntil"] = 0; ann.play["flush"](); }
    expect(ann.sim.outgoing).toHaveLength(0);
    const got = sent.map(decodeInputs), ticks = got.flatMap((b) => b.ticks.map((t, i) => [b.first + i, t.commands.length]));
    expect(ticks).toEqual(Array.from({ length: 48 }, (_, i) => [1000 + i, 4]));
  }, 300_000);
});

describe("coming and going without end", () => {
  it("leaves no ghosts, no pile of saves and no maker behind", async () => {
    const code = Bot.code(), db = new FakeDatabase(), store = new MongoStore(db);
    await start(store, { hurryMs: 500, holdSeconds: 1 });
    const ann = await join("Ann", code, make()), save = vi.spyOn(store, "save"), from = performance.now();
    await Promise.all(["eve", "fay", "gus"].map(async (who, n) => {
      for (let i = 0; i < 12; i++) { const r = await Raw.join(host!.url, who, { key: code }).catch(() => null); if (!r) continue; if (i % 3 === n) r.say("hi", HELLO); await sleep(i % 4 * 12); if (i % 2) r.cut(); else r.bye(); }
    }));
    await until("everybody to be gone", () => here(code).seats.size === 1, 15000);
    expect(here(code).sim.members.size).toBe(1);
    expect(here(code)["arriving"].size).toBe(0);
    expect(save.mock.calls.length).toBeLessThanOrEqual((performance.now() - from) / 500 + 2);
    await until("the last save", () => here(code)["vault"]["left"].size === 0);
    await undisturbed(code, ann);
    expect(bad(host!)).toEqual([]);
  }, 300_000);

  it("leaves nobody behind who went while their maker was still being fetched", async () => {
    const code = Bot.code(), store = new MemoryStore(), member = store.member.bind(store);
    await start(store, { holdSeconds: 1 });
    const ann = await join("Ann", code, make());
    let asked = 0;
    store.member = async (c, u) => { asked++; await sleep(400); return member(c, u); };
    const eve = Raw.join(host!.url, "eve", { key: code }).catch(() => null);
    await until("the question", () => asked === 1);
    // The line breaks before the answer is there.
    const { clients } = here(code) as unknown as { clients: { ref: { terminate(): void } }[] };
    clients[clients.length - 1].ref.terminate();
    await eve; await sleep(800);
    expect([here(code).seats.size, here(code).sim.members.size, here(code)["arriving"].size]).toEqual([1, 1, 0]);
    await undisturbed(code, ann);
  }, 300_000);

  it("does not keep a new world shut when its founder goes while it is being made", async () => {
    const code = Bot.code(), db = new FakeDatabase(), store = new MongoStore(db), create = store.create.bind(store);
    let making = 0;
    vi.spyOn(store, "create").mockImplementation(async (...a) => { making++; await sleep(500); return create(...a); });
    await start(store);
    const gone = Raw.join(host!.url, "ann", { key: code, ...make() }).catch(() => null);
    await until("the world to be made", () => making === 1);
    (here(code) as unknown as { clients: { ref: { terminate(): void } }[] }).clients[0].ref.terminate();
    await gone;
    await until("the room to end", () => !here(code), 15000);
    expect(db.table("worlds").get(code)?.room).toBe("");
    const ann = await join("Ann", code, { id: "ann" });
    expect(ann.play.status).toBe("playing");
  }, 300_000);

  it("does not keep it shut either when the server is stopped at that moment", async () => {
    const code = Bot.code(), db = new FakeDatabase(), store = new MongoStore(db), create = store.create.bind(store);
    let making = 0;
    vi.spyOn(store, "create").mockImplementation(async (...a) => { making++; await sleep(500); return create(...a); });
    await start(store);
    const gone = Raw.join(host!.url, "ann", { key: code, ...make() }).catch(() => null);
    await until("the world to be made", () => making === 1);
    await host!.stop(); host = null;
    await gone; await sleep(700);
    expect(db.table("worlds").get(code)?.room).toBe("");
  }, 300_000);

  it("lets somebody back in who left a moment ago, although the last save takes its time", async () => {
    const code = Bot.code(), store = new MemoryStore(), save = store.save.bind(store);
    await start(store);
    const ann = await join("Ann", code, { ...make(), id: "ann" });
    ann.commands.push({ type: "take", item: "poppy", count: 9 });
    await until("poppy", () => ann.sim.player.slots.some((s) => s?.item === "poppy"));
    await sleep(300);
    store.save = async (...a) => { await sleep(1500); return save(...a); };
    await leave(ann);
    await until("the last save", () => here(code)?.phase === "closing", 5000);
    const from = performance.now(), again = await join("Ann", code, { id: "ann" });
    expect(performance.now() - from).toBeGreaterThan(300);
    expect(again.sim.player.slots.some((s) => s?.item === "poppy" && s.count === 9)).toBe(true);
  }, 300_000);

  it("saves what the last one did even when the database stumbles just then", async () => {
    const code = Bot.code(), db = new FakeDatabase(), store = new MongoStore(db);
    await start(store, { lastTryMs: 6000 });
    const ann = await join("Ann", code, { ...make(), id: "ann" });
    ann.commands.push({ type: "take", item: "poppy", count: 9 });
    await until("poppy", () => here(code).sim.members.size === 1 && [...here(code).sim.members][0].maker.slots.some((s) => s?.item === "poppy"));
    db.broken = "gone for a moment";
    await leave(ann);
    await sleep(1200);
    expect(here(code)?.phase).toBe("closing");
    db.broken = null;
    await until("the room to end", () => !here(code));
    expect((await join("Ann", code, { id: "ann" })).sim.player.slots.some((s) => s?.item === "poppy" && s.count === 9)).toBe(true);
    expect(host!.log.some((l) => l.includes("saving_again"))).toBe(true);
  }, 300_000);
});

describe("four hours", () => {
  it("of eight makers flying apart keep only the land around them, however little time there is to load it", () => {
    const land = new Land(42), points = Array.from({ length: 8 }, (_, i) => ({ x: Math.cos(i) * 40, z: Math.sin(i) * 40 }));
    let most = 0;
    for (let step = 0; step < 1500; step++) {
      points.forEach((p, i) => { p.x += Math.cos(i) * 1.6; p.z += Math.sin(i) * 1.6; });
      land.follow(points, 0);                                                  // never enough time, as on a crowded machine
      most = Math.max(most, land["store"].map.size);
    }
    // Eleven by eleven around each, and what came in since it was last looked at.
    expect(most).toBeLessThan(8 * 121 + 40);
    land.follow([points[0]], 1000);
    for (let i = 0; i < 20; i++) land.follow([points[0]], 1000);
    expect(land["store"].map.size).toBeLessThanOrEqual(121);
  }, 300_000);                                                                // it counts, it does not time: seven seconds alone, a minute on a crowded machine

  it("of changes are not all kept for clients that might come back", async () => {
    const code = Bot.code();
    await start();
    const ann = await join("Ann", code, make()), room = here(code), s = room.sim.land.spawn, ring = room["ring"];
    let n = 0;
    room.sim.land.load(s.x + 16, s.z + 16, 3);
    for (; n < 80; n++) {
      for (let i = 0; i < 1000; i++) room.sim.land.setBlock(Math.floor(s.x) + i % 32, 100 + n % 2, Math.floor(s.z) + (i >> 5), makeState(n % 4 < 2 ? BLOCK.stone_bricks : BLOCK.dirt));
      room["sendEdits"]();
    }
    expect(ring.reduce((k, r) => k + r.cells.length, 0)).toBeLessThanOrEqual(60_000);
    expect(ring.length).toBeLessThan(n);
    await until("Ann to have it all", () => ann.world.hash() === room.sim.land.hash(), 20000);
  }, 300_000);
});

describe("a rule that breaks", () => {
  it("for one maker holds up nobody else, and that one goes if it does not stop", async () => {
    const code = Bot.code();
    await start();
    const ann = await join("Ann", code, make()), eve = await join("Eve", code, { id: "eve" }), { sim } = here(code), play = sim.play.bind(sim), id = seatOf(code, "eve")!.member.id;
    sim.play = (m, ...a) => { if (m.id === id) throw new Error(`no such thing as "${m.name}"`); play(m, ...a); };
    await until("Eve to be sent away", () => eve.play.status === "closed", 10000);
    await undisturbed(code, ann);
    const line = host!.log.find((l) => l.includes("maker_failed"))!;
    expect(line).toMatch(/error maker_failed room=\S+ world=[0-9a-f]{6} why="Error: no such thing as \(\.\.\) at .*net-siege/);
    expect(line).not.toContain("Eve");
    expect(host!.log.filter((l) => l.includes("maker_failed")).length).toBe(1);
  }, 300_000);

  it("for somebody just coming in keeps only them out", async () => {
    const code = Bot.code();
    await start();
    const ann = await join("Ann", code, make()), room = here(code) as unknown as { welcome(s: { member: Member }): void }, welcome = room.welcome.bind(room);
    room.welcome = (s) => { if (s.member.userId === String(numberFor("eve"))) throw new Error("a profile nobody can read"); welcome(s); };
    const eve = await raw("eve", code);
    eve.say("hi", HELLO);
    await until("Eve to be sent away", () => eve.code !== 0);
    expect(eve.code).toBe(CLOSE.nonsense);
    await undisturbed(code, ann);
    expect(host!.log.filter((l) => l.includes("step_failed"))).toEqual([]);
  }, 300_000);

  it("for a creature takes away that creature, and only a wild one", () => {
    const sim = new SharedSim(new Land(42), "journey"), said: string[] = [], m = loadMember(0, "1", "Ann", sim.land.spawn, null);
    sim.trouble = (what) => said.push(what); sim.lively = false;
    sim.land.load(m.maker.x, m.maker.z, 3); sim.members.add(m); m.present = true;
    const { x, y, z } = m.maker, kinds = Object.keys(BEHAVIOUR) as (keyof typeof BEHAVIOUR)[], kind = kinds[0], other = "horse" as const;
    const wild = sim.addCreature(kind, x + 6, y, z), tame = sim.addCreature(kind, x - 6, y, z), fine = sim.addCreature(other, x, y, z + 6);
    tame.friend = true; fine.friend = true;
    vi.spyOn(BEHAVIOUR[kind], "think").mockImplementation(() => { throw new Error("no way"); });
    const d = sim.toss("dirt", 3, x + 9, y + 3, z), high = d.y;
    sim.advance();
    expect(said).toEqual([kind, kind]);
    expect(sim.creatures).not.toContain(wild);
    expect(sim.creatures).toContain(tame); expect(sim.creatures).toContain(fine);
    expect(d.y).not.toBe(high);                                                // everything after it still had its turn
  });

  it("everywhere, again and again, ends in a fresh room with everything saved", async () => {
    const code = Bot.code(), store = new MemoryStore();
    await start(store, { wrongSteps: 20 });
    const ann = await join("Ann", code, make()), first = here(code), s = first.sim.land.spawn;
    first.sim.land.setBlock(Math.floor(s.x) + 3, 100, Math.floor(s.z), makeState(BLOCK.stone_bricks));
    await sleep(200);
    first.sim.advance = () => { throw new Error("stuck"); };
    await until("another room", () => here(code) !== undefined && here(code) !== first, 15000);
    await until("Ann to be there", () => ann.play.status === "playing", 15000);
    expect(here(code).sim.land.get(Math.floor(s.x) + 3, 100, Math.floor(s.z))).toBe(makeState(BLOCK.stone_bricks));
    await undisturbed(code, ann);
    expect(host!.log.filter((l) => l.includes("step_failed")).length).toBe(1);
    expect(host!.log.some((l) => l.includes("room_closed") && l.includes("end=broken"))).toBe(true);
  }, 300_000);
});

describe("the log", () => {
  it("tells the story of a bad night in a few lines, without a name, an account or a code", async () => {
    const code = Bot.code(), db = new FakeDatabase(), store = new MongoStore(db);
    await start(store, { saveEveryMs: 100, lastTryMs: 300 });
    const ann = await join("Marguerite", code, { ...make(), id: "marguerite" }), who = String(numberFor("marguerite"));
    // An invented address with an invented password. It must never reach a log.
    db.broken = `E11000 duplicate key { _id: "${code}:${who}:x" } at mongodb://game:secret@db.example.net/worlds, user Marguerite'${who}'`;
    await until("a few failures", () => here(code)["vault"].saves.failed >= 5, 10000);
    db.broken = null;
    await until("a good save", () => here(code)["vault"].health === "ok");
    await leave(ann);
    await until("the room to end", () => !here(code));
    const lines = host!.log.slice(), all = lines.join("\n");
    expect(lines.map((l) => l.split(" ").slice(1, 3).join(" "))).toEqual(["info room_open", "error save_failed", "info saving_again", "info room_closed"]);
    for (const secret of [code, `${code.slice(0, 4)}-${code.slice(4)}`, who, "secret", "example.net"]) expect(all).not.toContain(secret);
    expect(lines.every((l) => l.includes(`world=${worldMark(code)}`) && /room=[\w-]+/.test(l) && !l.includes("\n"))).toBe(true);
    expect(lines[2]).toMatch(/tries=\d+ after=\d+s$/);
    expect(lines[3]).toMatch(/end=empty minutes=0 visits=1 most=1 cells=\d+ saves=\d+ failed=\d+ slowest_save=\d+ms slowest_step=\d+ms$/);
  }, 300_000);

  it("says the same thing once a minute, and how often it did not", () => {
    const write = out.write, lines: string[] = [];
    let now = 1e6;
    out.write = (_, l) => { lines.push(l); }; vi.spyOn(out, "now").mockImplementation(() => now);
    try {
      for (let i = 0; i < 450; i++) { note("error", "save_failed", { room: "r-test", tries: i, why: `gave up after ${i} ms` }); now += 8000; }
      expect(lines.length).toBeLessThanOrEqual(60);
      expect(lines[1]).toBe('[world] error save_failed room=r-test tries=8 why="gave up after 8 ms" left_out=7');
      note("error", "save_failed", { room: "r-other" });
      expect(lines[lines.length - 1]).toContain("r-other");
      // A flood of different ones does not pile up either.
      for (let i = 0; i < 5000; i++) note("info", `e${i}`, { room: "x" });
    } finally { out.write = write; }
  });

  it("keeps where an error came from, and nothing of what somebody wrote", () => {
    const e = Object.assign(new TypeError("cannot read 'Marguerite' of 1234567890\n  at the door"), { code: "ERR_X" }), line = reason(e, true);
    expect(line).toMatch(/^TypeError ERR_X: cannot read \(\.\.\) of \(\.\.\) at the door at .*net-siege\.test\.ts:\d+:\d+/);
    expect(line).not.toContain("/Users");
    expect(reason("x".repeat(5000)).length).toBeLessThanOrEqual(200);
    expect(worldMark("ABCDEFGH")).toMatch(/^[0-9a-f]{6}$/);
  });
});

describe("names and uploads", () => {
  it("are cut between whole characters", () => {
    const name = cleanName(`${"a".repeat(23)}\u{1F98A}\u{1F98A}`, "x");
    expect(name).toBe(`${"a".repeat(23)}\u{1F98A}`);
    expect(/\p{Surrogate}/u.test(name)).toBe(false);
    expect(cleanName("\ud83e\u202eB\u0000o\n", "x")).toBe("Bo");
    expect(cleanName("  \u200b ", "x")).toBe("x");
  });

  it("bring no chest from outside the world", () => {
    const w = new World(42), sim = new Sim({ world: w, mode: "workshop", spawn: w.spawn, waylamps: w.waylamps }), into = new SharedSim(new Land(42), "workshop"), full = Array.from({ length: CHEST }, () => ({ item: "dirt", count: 9 }));
    for (const id of ["1,60,1", "1,999,1", "9999999,60,0", "0,60,-600000", "01,60,1", "-0,60,1", "1,60", "__proto__"]) sim.containers.set(id, full);
    bringWorld(into, soloBytes(w, sim.snapshot()));
    expect([...into.containers.keys()]).toEqual(["1,60,1"]);
  });
});
