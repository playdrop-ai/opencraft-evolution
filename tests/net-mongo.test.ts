/**
 * Shared worlds in a real MongoDB, over the connection the game itself makes and with a user who may do nothing but read and write this
 * one database. Everywhere else a stand-in takes its place. Left out unless OC_MONGO holds an address, see server/testing/real-mongo.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../server/testing/quiet";
import type { CommandStartedEvent, Db, MongoClient } from "mongodb";
import { BLOCK } from "../src/content/blocks";
import { ITEMS } from "../src/content/items";
import { CHEST, makeState } from "../src/contract";
import { Rng } from "../src/sim/num";
import { keyOf } from "../src/world/chunks";
import { restoreWorld, stateOf } from "../server/keeping";
import { Land } from "../server/land";
import { loadMember, saveMember, type Member, type SavedMember } from "../server/member";
import { SharedSim } from "../server/shared-sim";
import { QUOTA, type MongoStore, type Quota } from "../server/store/mongo";
import { LEASE_MS, WORLDS_EACH, type SaveBatch } from "../server/store/types";
import { Bot, Line, sleep, startServer, until, type LocalServer } from "../server/testing/bots";
import { MONGO, realDatabase, type RealDatabase } from "../server/testing/real-mongo";
import { TUNING } from "../server/tuning";
import { Vault } from "../server/vault";

const TABLES = ["worlds", "world_regions", "world_members"] as const, MIB = 2 ** 20;
let real: RealDatabase;
const clients: MongoClient[] = [], bots: Bot[] = [];
let server: LocalServer | null = null, line: Line | null = null;
const clientOf = (s: MongoStore) => (s["db"] as unknown as Db).client;

/** The store as a server that has just started opens it: nothing is left over from another one. `own` gives it another clock or other limits. */
async function open(own: { now?: () => number; quota?: Quota } = {}, url = real.url): Promise<MongoStore> {
  vi.resetModules(); vi.stubEnv("PLAYDROP_MONGO_URL", url);
  const store = await (await import("../server/store/index")).openStore() as MongoStore;
  clients.push(clientOf(store)); Object.assign(store as object, own);
  return store;
}
/** So late that every reservation of the `n` servers before has run out. */
const later = (n = 1) => ({ now: () => Date.now() + n * (LEASE_MS + 1000) });

const info = (code: string, owner = "1") => ({ code, owner, name: "W", seed: 42, gen: 1, mode: "journey" as const });
const square = (key: string, fill: number) => ({ key, edits: new Uint8Array(fill && 12).fill(fill), boxes: "" });
/** A save in which everything names its turn: a square that is always there, one that comes and one that goes, and three makers. */
const moment = (n: number): SaveBatch => ({
  epoch: "e", rev: n, state: { tick: n, dayTick: n, days: 0, rng: 1, nextId: 100, editHash: 5, waylamps: [], creatures: [], drops: [], wet: [], loose: [], dying: [], grows: [], kegs: [] },
  regions: [square("0,0", n), square("1,0", n % 2 && n), square("-1,2", n % 2 ? 0 : n)], members: ["1", "2", "3"].map((userId) => ({ userId, data: { goal: n } as unknown as SavedMember })),
});
const whole = (n: number) => ({ rev: n, dayTick: n, squares: { "0,0": n, [n % 2 ? "1,0" : "-1,2"]: n }, packs: [n, n, n] });
/** What the server `by` finds when it opens the world, which it may only do when nobody else has it. */
async function found(by: MongoStore, code: string, room: string) {
  const got = await by.open(code, room);
  if (!got.ok) throw new Error(got.why);
  const { rev, state, regions } = got.world, packs = await Promise.all(["1", "2", "3"].map(async (id) => (await by.member(code, id))?.goal));
  return { rev, dayTick: state?.dayTick, squares: Object.fromEntries(regions.map((r) => [r.key, r.edits[0]])), packs };
}
/** A world with one save in it, held by `room`. Its owner has no other. */
async function begin(store: MongoStore, code: string, room = "first"): Promise<void> {
  expect(await store.create(info(code, code), "e", room)).toBe("ok"); expect(await store.save(code, room, moment(1))).toEqual({ lost: false, full: false });
}
const rows = (code: string) => Promise.all(TABLES.map((t) => real.db.collection(t).countDocuments(t === "worlds" ? { _id: code as never } : { code })));
/** An address that leads over `line`, which has 20 ms of delay each way. */
function over(to: Line): string { const url = new URL(real.url); url.port = new URL(to.url).port; url.search = "directConnection=true&monitorCommands=true"; return url.href; }
/** Calls `then` when the store sends its command number `n` from now on. What the driver asks for itself does not count. */
function atCommand(store: MongoStore, n: number, then: () => void): void {
  clientOf(store).on("commandStarted", (e) => { if (/^(find|insert|update|delete|aggregate|dbStats)$/.test(e.commandName) && n-- === 0) then(); });
}

describe.skipIf(!MONGO)("shared worlds in a real MongoDB", () => {
  beforeEach(async () => { real = await realDatabase(); });
  afterEach(async () => {
    for (const b of bots.splice(0)) await b.leave();
    await server?.stop(); line?.close(); server = line = null;
    for (const c of clients.splice(0)) await c.close();
    vi.unstubAllEnvs(); vi.restoreAllMocks();
    await real.drop();
  });

  it("find an empty database, and two servers that start together give it its indexes", async () => {
    const [store] = await Promise.all([open(), open()]), { version } = await real.db.admin().serverInfo(), { setName } = await real.db.admin().command({ hello: 1 });
    console.log(`MongoDB ${version}, ${setName ? `replica set ${setName}` : "a single server"}`);
    await open();
    expect(await Promise.all(TABLES.map(async (t) => (await real.db.collection(t).indexes()).map((i) => i.name)))).toEqual([["_id_", "owner_1"], ["_id_", "code_1"], ["_id_", "code_1"]]);
    // The user really is one who may do no more than that, or none of this would show a right that is missing.
    await expect(clientOf(store).db("app_other").collection("worlds").findOne()).rejects.toMatchObject({ codeName: "Unauthorized" });
    await expect(store["db"].command({ serverStatus: 1 })).rejects.toMatchObject({ codeName: "Unauthorized" });
  });

  it("know how full the database is", async () => {
    const store = await open();
    await begin(store, "AAAA");
    // One byte is too much for these two, and they learn of it from the database alone.
    expect(await (await open({ quota: { ...QUOTA, soft: 1 } })).create(info("BBBB"), "e", "r")).toBe("full");
    const tight = await open({ quota: { ...QUOTA, hard: 1 }, ...later() });
    expect(await tight.open("AAAA", "next")).toMatchObject({ ok: true, full: true });
    expect(await tight.save("AAAA", "next", moment(2))).toEqual({ lost: false, full: true });
  });

  it.each([[1, "in one square"], [20, "all over the land"]])("are kept when they are as large as they may be, %i squares each way", async (side) => {
    const sim = largest(side), makers = Array.from({ length: 200 }, (_, i) => traveller(sim, i)), first = await open();
    const look = () => ({ epoch: "e", rev: 9, members: makers.slice(0, 8), door: { shut: "1", out: ["7"], inside: ["1", "2"] } }), vault = new Vault(first, "BIGW", "r", sim, look);
    expect(await first.create(info("BIGW"), "e", "r")).toBe("ok");
    for (const m of makers.slice(8)) vault.leaves(m);
    vault.touchedAll();
    const took = async (work: () => Promise<unknown>) => { const from = performance.now(); await work(); return Math.round(performance.now() - from); };
    const all = await took(() => vault.save());
    // The next one is a save like any other: eight makers and the square they stand in.
    vault.touched([{ x: 1, y: 60, z: 1, state: 0, gone: false }]);
    const one = await took(() => vault.save());
    expect([vault.health, vault.saves.done]).toEqual(["ok", 2]);
    await vault.release();

    const store = await open(), next = new SharedSim(new Land(42), "journey");
    let got!: Awaited<ReturnType<MongoStore["open"]>>;
    const read = await took(async () => { got = await store.open("BIGW", "next"); });
    if (!got.ok) throw new Error(got.why);
    const build = await took(async () => { if (got.ok) restoreWorld(next, got.world); });
    expect(got).toMatchObject({ full: false, world: { ...info("BIGW"), epoch: "e", rev: 9 } });
    expect(got.world.state).toEqual({ ...stateOf(sim), door: look().door });
    expect(next.land.edits.size).toBe(TUNING.cells); expect(next.land.hash()).toBe(sim.land.hash());
    expect([...next.containers].sort()).toEqual([...sim.containers].sort());
    expect(next.creatures.filter((c) => c.friend).length).toBe(TUNING.tame); expect([next.dayTick, next.days]).toEqual([sim.dayTick, sim.days]);
    for (const m of makers) expect(await store.member("BIGW", m.userId)).toEqual(saveMember(m));

    const most = await Promise.all(TABLES.map(async (t) => (await real.db.collection(t).aggregate([{ $group: { _id: null, n: { $sum: 1 }, most: { $max: { $bsonSize: "$$ROOT" } }, all: { $sum: { $bsonSize: "$$ROOT" } } } }]).toArray())[0]));
    console.log(`${got.world.regions.length} squares: all of it saved in ${all} ms, one square in ${one} ms, read in ${read} ms, put together in ${build} ms; ${TABLES.map((t, i) => `${t} ${most[i].n} x at most ${most[i].most} bytes, ${most[i].all} in all`).join("; ")}`);
    expect(most.map((m) => m.n)).toEqual([1, got.world.regions.length, 200]);
    // MongoDB refuses 16 MiB. A quarter of that is still far from what a world may hold.
    for (const m of most) expect(m.most).toBeLessThan(4 * MIB);
    for (const ms of [all, one, read]) expect(ms).toBeLessThan(5000);
  });

  it.each([[false, "before it gets there"], [true, "after it was carried out, but before anybody hears of it"]])("are found whole by the next server when the line of the last one goes dead at any command (%s: %s)", async (unheard) => {
    const next = await open(later()), last = await open(later(2)), which: number[] = [];
    for (let n = 0, cut = true; cut; n++) {
      const code = `CUT${n}`, own = line = await Line.open(real.url, 20), store = await open({}, over(own));
      await begin(store, code);
      cut = false;
      atCommand(store, n, () => setTimeout(() => { cut = true; own.close(); }, unheard ? 30 : 10));
      const kept = store.save(code, "first", moment(2)).then((r) => !r.lost, () => false);
      await Promise.race([kept, until("the cut", () => cut)]);
      await sleep(60);                                                        // what did get there is carried out
      const seen = await found(next, code, "second");
      expect(seen, `cut at command ${n}`).toEqual(whole(seen.rev));
      which.push(seen.rev);
      // The next one carries on, and leaves nothing behind that belongs to neither.
      expect(await next.save(code, "second", moment(3))).toEqual({ lost: false, full: false });
      expect(await found(last, code, "third")).toEqual(whole(3));
      expect(await rows(code)).toEqual([1, 2, 3]);
      await clientOf(store).close(); own.close();
    }
    console.log(`cut ${unheard ? "after" : "before"} each command: the save found was ${which.join(" ")}`);
    expect(which.length).toBeGreaterThan(5);
    expect(which).toEqual([...which].sort()); expect(new Set(which)).toEqual(new Set([1, 2]));
  });

  it("are saved by the next try when the line comes back", async () => {
    const after = await open(later()), went: string[] = [];
    for (let n = 0; n < 6; n++) {
      const code = `BACK${n}`, own = line = await Line.open(real.url, 20), store = await open({}, over(own));
      await begin(store, code);
      atCommand(store, n, () => setTimeout(() => own.cut(300), 30));
      went.push(await store.save(code, "first", moment(2)).then(() => "kept", () => "failed"));
      expect(await store.save(code, "first", moment(3)), `cut at command ${n}`).toEqual({ lost: false, full: false });
      expect(await found(after, code, "second")).toEqual(whole(3));
      expect(await rows(code)).toEqual([1, 2, 3]);
      await clientOf(store).close(); own.close();
    }
    console.log(`a cut of 300 ms at each command: the save itself was ${went.join(" ")}`);
  });

  it("do not keep a room waiting for a database that is silent, or not there", async () => {
    const own = line = await Line.open(real.url), store = await open({}, over(own)), nobody = new URL(real.url), from = performance.now();
    nobody.port = "1";
    await begin(store, "AAAA");
    own.stall(60_000);
    await Promise.all([expect(store.save("AAAA", "first", moment(2))).rejects.toThrow(), expect(open({}, nobody.href)).rejects.toThrow()]);
    expect(performance.now() - from).toBeLessThan(15_000);
  });

  it("belong to one server at a time, whoever asks in the same moment", async () => {
    const all = await Promise.all(Array.from({ length: 6 }, () => open())), next = await Promise.all(Array.from({ length: 6 }, () => open(later())));
    await begin(all[0], "AAAA", "r0");
    expect(await all[1].open("AAAA", "r1")).toEqual({ ok: false, why: "busy" });
    for (const stores of [all, next]) {
      if (stores === all) await all[0].release("AAAA", "r0");
      const got = await Promise.all(stores.map((s, i) => s.open("AAAA", `${stores === all ? "a" : "n"}${i}`)));
      expect(got.map((g) => (g.ok ? "ok" : g.why)).sort()).toEqual(["busy", "busy", "busy", "busy", "busy", "ok"]);
    }
  });

  it("are not mixed when a server saves while another one takes them over", async () => {
    const first = await open(), second = await open(later()), third = await open(later(2)), began: number[] = [];
    for (let i = 0; i < 40; i++) {
      const code = `RACE${i}`;
      await begin(first, code);
      const [mine, theirs] = await Promise.all([first.save(code, "first", moment(2)), sleep(i / 4).then(() => found(second, code, "second"))]);
      expect(theirs).toEqual(whole(theirs.rev)); expect(mine.lost, `round ${i}`).toBe(theirs.rev === 1);
      began.push(theirs.rev);
      const [late, own] = await Promise.all([first.save(code, "first", moment(4)), second.save(code, "second", moment(3))]);
      expect([late.lost, own]).toEqual([true, { lost: false, full: false }]);
      expect(await found(third, code, "third")).toEqual(whole(3)); expect(await rows(code)).toEqual([1, 2, 3]);
    }
    console.log(`taken over while saving: ${began.filter((n) => n === 1).length} times before the save counted, ${began.filter((n) => n === 2).length} times after`);
  });

  it.each([["an earlier", undefined], ["an unknown", { layout: 2, squares: ["0,0"] }], ["a later", '{"regions":["0,0:a1"]}']])("stay shut and as they are when they were written in %s layout", async (_name, parts) => {
    const store = await open(later()), old = { _id: "OLDW" as never, ...info("OLDW"), epoch: "e", rev: 3, state: null, ...(parts && { parts }), room: "", until: 0, touched: 0, made: 0 };
    await real.db.collection("worlds").insertOne(old);
    await real.db.collection("world_regions").insertOne({ _id: "OLDW:0,0" as never, code: "OLDW", key: "0,0", edits: new Uint8Array(10), boxes: "" });
    await real.db.collection("world_members").insertOne({ _id: "OLDW:1" as never, code: "OLDW", userId: "1", data: "{}" });
    expect(await store.open("OLDW", "r")).toEqual({ ok: false, why: "old" });
    await store.sweep();
    expect(await rows("OLDW")).toEqual([1, 1, 1]);
    expect(await real.db.collection("worlds").findOne({})).toEqual({ ...old, touched: expect.any(Number) });
  });

  it("keeps future items and their regions intact across a mixed-version deployment", async () => {
    const store = await open(), next = await open(), code = "ROLL";
    const worlds = real.db.collection("worlds"), filter = { _id: code as never };
    await begin(store, code);
    await worlds.updateOne(filter, { $set: { leaseBuild: "other" } });
    expect(await next.open(code, "next")).toEqual({ ok: false, why: "version" });
    await store.release(code, "first");
    const { squares, makers } = JSON.parse((await worlds.findOne(filter))!.parts);
    const parts = JSON.stringify({ edition: 999, squares, makers });
    await worlds.updateOne(filter, { $set: { parts } });
    const packs = real.db.collection("world_members");
    const future = JSON.stringify({ maker: { slots: [{ item: "unknown_future_item", count: 2 }] } });
    await packs.updateOne({ code, userId: "1" }, { $set: { data: future } });
    const before = await rows(code);
    expect(await next.open(code, "next")).toEqual({ ok: false, why: "version" });
    await next.sweep();
    expect(await rows(code)).toEqual(before);
    expect(await worlds.findOne(filter)).toMatchObject({ parts, room: "", until: 0 });
    expect(await packs.findOne({ code, userId: "1" })).toMatchObject({ data: future });
  });

  it("are five for each owner", async () => {
    const stores = await Promise.all(Array.from({ length: 9 }, () => open())), kept: number[] = [];
    for (let i = 0; i < WORLDS_EACH; i++) expect(await stores[0].create(info(`MINE${i}`), "e", "r")).toBe("ok");
    expect(await stores[1].create(info("MORE"), "e", "r")).toBe("too_many");
    expect(await stores[1].create(info("OTHR", "2"), "e", "r")).toBe("ok"); expect(await stores[1].create(info("OTHR", "3"), "e", "r")).toBe("taken");
    expect((await stores[2].owned("1", 1)).sort()).toEqual(Array.from({ length: WORLDS_EACH }, (_, i) => `MINE${i}`));
    await stores[0].remove("MINE0", "r");
    expect(await stores[1].create(info("MORE"), "e", "r")).toBe("ok");
    for (let round = 0; round < 40; round++) {
      const owner = String(100 + round), got = await Promise.all(stores.map((s, i) => s.create(info(`W${round}-${i}`, owner), "e", "r"))), there = await stores[0].owned(owner, 1);
      expect(there.length).toBe(got.filter((r) => r === "ok").length);
      // Each of the nine looks once. One whose rivals are still on their way may stay as a sixth, but the first five never go, and nobody comes in later.
      expect(there.length).toBeGreaterThanOrEqual(WORLDS_EACH); expect(await stores[0].create(info(`L${round}`, owner), "e", "r")).toBe("too_many");
      kept.push(there.length);
    }
    console.log(`nine worlds asked for at once: ${kept.join(" ")} were made`);
  });

  it("are gone with everything in them when they are erased, also when the server dies over it", async () => {
    const next = await open(later());
    for (let n = 0, cut = true; cut; n++) {
      const own = line = await Line.open(real.url, 20), store = await open({}, over(own)), [gone, stays] = [`GONE${n}`, `STAY${n}`];
      for (const code of [gone, stays]) await begin(store, code);
      cut = false;
      atCommand(store, n, () => setTimeout(() => { cut = true; own.close(); }, 30));
      await Promise.race([store.remove(gone, "first").catch(() => undefined), until("the cut", () => cut)]);
      await sleep(60);
      expect(await next.owned(gone, 1), "it is off the list with the first write").toEqual([]);
      if (cut) await next.sweep();
      expect(await rows(gone), `cut at command ${n}`).toEqual([0, 0, 0]);
      expect(await found(next, stays, "next")).toEqual(whole(1));
      await clientOf(store).close(); own.close();
    }
  });

  it("are never looked for by going through everybody's", async () => {
    const many = Array.from({ length: 300 }, (_, i) => `X${i}`), sent: CommandStartedEvent[] = [], store = await open({}, `${real.url}?monitorCommands=true`);
    await real.db.collection("worlds").insertMany(many.map((code) => ({ ...info(code, code), _id: code as never, room: "", until: 0 })));
    for (const t of ["world_regions", "world_members"]) await real.db.collection(t).insertMany(many.flatMap((code) => [0, 1, 2].map((i) => ({ _id: `${code}:${i}` as never, code }))));
    clientOf(store).on("commandStarted", (e) => sent.push(e));
    // Everything a world goes through, from the first day to the last.
    await begin(store, "AAAA"); await store.save("AAAA", "first", moment(2)); await store.release("AAAA", "first"); await store.open("AAAA", "second");
    await store.member("AAAA", "1"); await store.owned("AAAA", 1); await store.remove("AAAA", "second"); await store.sweep(); await begin(store, "AAAA");
    const plans = new Map<string, number>();
    for (const { commandName, command } of sent.filter((e) => ["find", "aggregate", "update", "delete"].includes(e.commandName))) {
      const { lsid: _l, $db: _d, $clusterTime: _c, txnNumber: _t, maxTimeMS: _m, $readPreference: _p, writeConcern: _w, ...asked } = command as Record<string, unknown>;
      const plan = JSON.stringify(await store["db"].command({ explain: asked, verbosity: "executionStats" })), stages = [...new Set([...plan.matchAll(/"stage":"(\w+)"/g)].map((m) => m[1]))], read = Math.max(...[...plan.matchAll(/"totalDocsExamined":(\d+)/g)].map((m) => Number(m[1])));
      const what = `${commandName} ${String(asked[commandName])} ${stages.join("<")}`;
      expect(stages.some((s) => /IXSCAN|IDHACK/.test(s)) && !stages.includes("COLLSCAN"), `${what} ${JSON.stringify(asked)}`).toBe(true);
      plans.set(what, Math.max(plans.get(what) ?? 0, read));
    }
    console.log(`rows read, among ${many.length} worlds: ${[...plans].map(([what, n]) => `${what} ${n}`).join("; ")}`);
    expect(plans.size).toBeGreaterThan(8);
    for (const [what, n] of plans) expect(n, what).toBeLessThan(6);
  });

  it("are all there after the server that is uploaded was stopped and started again, and after it was killed", async () => {
    const code = Bot.code(), start = async () => { vi.stubEnv("PLAYDROP_MONGO_URL", real.url); server = await startServer(0, { saveEveryMs: 500 }); };
    const join = async (name: string, more: Parameters<typeof Bot.join>[3] = {}) => { const b = await Bot.join(server!.url, name, code, more); bots.push(b); return b; };
    const settled = (...list: Bot[]) => until("both worlds to agree", () => new Set(list.map((b) => b.world.hash())).size === 1 && list.every((b) => b.sim.ledger.guessing === 0));
    const standing = (b: Bot) => b.world.edits.list().filter((c) => [BLOCK.stone_bricks, BLOCK.sandstone].includes(c.state % 1024));
    const kept = (b: Bot) => { const p = b.sim.player; return { slots: structuredClone(p.slots), x: expect.closeTo(p.x, 0), y: expect.closeTo(p.y, 0), z: expect.closeTo(p.z, 0) }; };
    const lease = async () => (await real.db.collection("worlds").findOne({ _id: code as never }))!;
    await start();
    const ann = await join("Ann", { create: { seed: 42, mode: "workshop", name: "Kept" } }), bo = await join("Bo");
    expect(ann.play.info.saved).toBe(true);
    await Promise.all([build(ann, "stone_bricks"), build(bo, "sandstone")]);
    await settled(ann, bo);
    const hash = bo.world.hash(), blocks = standing(bo), were = [kept(ann), kept(bo)], day = bo.sim.dayTick;
    expect(blocks.length).toBeGreaterThan(1);
    for (const b of bots.splice(0)) await b.leave();
    await vi.waitUntil(async () => (await lease()).room === "", { timeout: 10_000 });
    await server!.stop();

    await start();
    const [ann2, bo2] = [await join("Ann"), await join("Bo")];
    await settled(ann2, bo2);
    expect(standing(bo2)).toEqual(blocks); expect(bo2.world.hash()).toBe(hash);
    expect([ann2.sim.player, bo2.sim.player]).toMatchObject(were);
    expect(Math.abs(bo2.sim.dayTick - day)).toBeLessThan(1200); expect(bo2.play.info.name).toBe("Kept");

    await Promise.all([build(ann2, "sandstone"), build(bo2, "stone_bricks")]);
    await settled(ann2, bo2);
    const more = standing(bo2);
    expect(more.length).toBeGreaterThan(blocks.length);
    await sleep(1500);                                                        // two saves go by
    process.kill(server!.pid, "SIGKILL");
    for (const b of bots.splice(0)) await b.leave();
    await start();
    // Nobody has said that the world is free, so it opens when the reservation has run out.
    await expect(join("Ann")).rejects.toMatchObject({ why: "world_busy" });
    const left = Number((await lease()).until) - Date.now();
    expect(left).toBeLessThan(LEASE_MS);
    await sleep(Math.max(0, left) + 100);
    expect(standing(await join("Ann"))).toEqual(more);
    console.log(`${blocks.length} blocks after the stop, ${more.length} after the kill; server log:\n${server!.log.join("\n")}`);
  });
});

/** As much as tuning.ts lets one world hold, in so many squares each way: every cell another block, every chest full. */
function largest(side: number): SharedSim {
  const sim = new SharedSim(new Land(42), "journey"), { edits } = sim.land, rng = new Rng(side), blocks = Object.values(BLOCK).filter((b) => b && b !== BLOCK.chest), from = -128 * Math.floor(side / 2);
  const name = ITEMS.map((i) => i.key).reduce((a, b) => (b.length > a.length ? b : a));
  sim.creatures = [];
  while (edits.size < TUNING.cells) {
    const [x, y, z] = [rng.int(0, 128 * side - 1) + from, rng.int(1, 126), rng.int(0, 128 * side - 1) + from], chest = sim.containers.size < TUNING.boxes, id = `${x},${y},${z}`;
    if (sim.containers.has(id)) continue;
    edits.addUnseen(keyOf(x >> 4, z >> 4), (y << 8) | ((z & 15) << 4) | (x & 15), makeState(chest ? BLOCK.chest : blocks[rng.int(0, blocks.length - 1)]));
    if (chest) sim.containers.set(id, Array.from({ length: CHEST }, () => ({ item: name, count: 1 })));
  }
  for (let i = 0; i < TUNING.tame; i++) Object.assign(sim.addCreature("wolf", from + i / 3, 70, from), { friend: true, trust: 3, herd: i, owner: `maker ${i % 4}` });
  Object.assign(sim, { dayTick: 4321, days: 12, tick: 99_999 });
  return sim;
}
/** Somebody who has been here for a long time, with a full pack. */
function traveller(sim: SharedSim, i: number): Member {
  const m = loadMember(i % 8, String(1e9 + i), `M${i}`, { x: i, y: 70, z: -i }, null);
  m.maker.slots = m.maker.slots.map((_, s) => ({ item: ITEMS[(i + s) % ITEMS.length].key, count: 1 }));
  for (const item of ITEMS) { m.seen.add(item.key); m.stats.made[item.key] = m.stats.found[item.key] = i; }
  return m;
}
/** Turns on the spot, looking up and down, until a block fits somewhere. */
async function build(b: Bot, item: "stone_bricks" | "sandstone"): Promise<void> {
  const mine = () => b.sim.player.slots.reduce((n, s) => n + (s?.item === item ? s.count : 0), 0), slot = () => b.sim.player.slots.findIndex((s, i) => i < 9 && s?.item === item);
  b.commands.push({ type: "take", item: item, count: 12 });
  await until("it to be on the belt", () => slot() >= 0);
  let yaw = b.play.you;
  const n = b.world.edits.list().filter((c) => c.state % 1024 === BLOCK[item]).length, laid = () => b.world.edits.list().filter((c) => c.state % 1024 === BLOCK[item]).length > n;
  b.plan = () => b.hold({ slot: slot(), pitch: -0.7 + 0.4 * Math.cos(yaw * 5), yaw: (yaw += 0.02), secondary: !laid() });
  // The room refuses a block where a friend stands whom this maker does not see yet. Then the next one goes somewhere else.
  await until("it to stand", () => laid() && b.sim.ledger.guessing === 0);
  b.plan = null; b.hold({ secondary: false });
  await sleep(400);
  expect(mine()).toBeGreaterThan(0);
}
