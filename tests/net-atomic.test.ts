/**
 * One save is many writes, and the line to the database or the whole process can end after any of them. Whoever reads the
 * world afterwards has to find the whole save or the whole one before it, never the land of one and the packs of the other.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../server/testing/quiet";
import { CONTENT_MARK, NET_VERSION } from "../src/net/limits";
import { SLOT, CHEST, makeState } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import type { Slots } from "../src/sim";
import { Rng } from "../src/sim/num";
import { restoreWorld } from "../server/keeping";
import { Land } from "../server/land";
import { loadMember, type Member, type SavedMember } from "../server/member";
import { WorldRoom } from "../server/room";
import { SharedSim } from "../server/shared-sim";
import { Vault } from "../server/vault";
import { MongoStore } from "../server/store/mongo";
import { LEASE_MS, type SaveBatch } from "../server/store/types";
import { FakeDatabase } from "../server/testing/fake-mongo";
import { Bot, sleep, until } from "../server/testing/bots";
import { openBox } from "../server/testing/hall";
import { openHost, type Host } from "../server/testing/host";

/** What the saves say about themselves is looked at in net-siege.test.ts. */
beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => undefined); vi.spyOn(console, "error").mockImplementation(() => undefined); });
afterEach(() => { vi.restoreAllMocks(); });

const CODE = "AAAA";
const info = { code: CODE, owner: "1", name: "W", seed: 1, gen: 1, mode: "journey" as const };
const square = (key: string, fill: number, boxes = "") => ({ key, edits: new Uint8Array(12).fill(fill), boxes });
const pack = (n: number) => ({ goal: n }) as unknown as SavedMember;
/** Three saves in which squares and makers change, appear and go away. Every number in one of them names that save. */
const moment = (n: 1 | 2 | 3): SaveBatch => ({
  epoch: "e", rev: n * 10, state: { tick: n, dayTick: 0, days: 0, rng: 1, nextId: 100, editHash: 5, waylamps: [], creatures: [], drops: [], wet: [], loose: [], dying: [], grows: [], kegs: [] },
  regions: n === 1 ? [square("0,0", 1, "[1]"), square("1,0", 1)] : n === 2 ? [square("0,0", 2, "[2]"), { key: "1,0", edits: new Uint8Array(0), boxes: "" }, square("-1,2", 2)] : [square("0,0", 3), square("-1,2", 3), { key: "1,0", edits: new Uint8Array(0), boxes: "" }],
  members: (n === 1 ? ["1", "2"] : ["1", "2", "3"]).map((userId) => ({ userId, data: pack(n) })),
});
/** What a room started later finds. */
const WHOLE = {
  1: { rev: 10, tick: 1, squares: { "0,0": "1[1]", "1,0": "1" }, packs: [1, 1, null] },
  2: { rev: 20, tick: 2, squares: { "-1,2": "2", "0,0": "2[2]" }, packs: [2, 2, 2] },
  3: { rev: 30, tick: 3, squares: { "-1,2": "3", "0,0": "3" }, packs: [3, 3, 3] },
};
/** Another process, after the reservation of the first has run out. */
async function read(db: FakeDatabase, at: number, room = "later") {
  const store = new MongoStore(db, undefined, () => at), got = await store.open(CODE, room);
  if (!got.ok) throw new Error(got.why);
  const { rev, state, regions } = got.world, packs: (number | null)[] = [];
  for (const id of ["1", "2", "3"]) packs.push((await store.member(CODE, id))?.goal ?? null);
  return { store, seen: { rev, tick: state?.tick, squares: Object.fromEntries(regions.map((r) => [r.key, r.edits[0] + r.boxes] as const).sort(([a], [b]) => (a < b ? -1 : 1))), packs } };
}
const rows = (db: FakeDatabase) => ["worlds", "world_regions", "world_members"].map((t) => db.table(t).size);

async function started() {
  const db = new FakeDatabase(), store = new MongoStore(db, undefined, () => 0);
  expect(await store.create(info, "e", "first")).toBe("ok");
  expect(await store.save(CODE, "first", moment(1))).toEqual({ lost: false, full: false });
  return { db, store };
}
/** Number of documents a whole save touches. */
async function length(): Promise<number> { const { db, store } = await started(); db.writes = 0; await store.save(CODE, "first", moment(2)); return db.writes; }

for (const unheard of [false, true]) describe(unheard ? "a save whose last write was made but never confirmed" : "a save that ends before one of its writes", () => {
  it("leaves the whole save or the whole one before, after every single write", async () => {
    const most = await length(), found: number[] = [];
    expect(most).toBeGreaterThan(6);
    for (let after = 0; after < most; after++) {
      const { db, store } = await started();
      db.cut = { after, unheard };
      const kept = await store.save(CODE, "first", moment(2)).then((r) => !r.lost, () => false);
      db.mend();
      const { store: next, seen } = await read(db, LEASE_MS + 1), which = seen.tick as 1 | 2;
      expect(seen, `cut after ${after} of ${most}`).toEqual(WHOLE[which]);
      if (kept) expect(which).toBe(2);
      found.push(which);
      // The next room carries on from there, and its first save leaves nothing behind that belongs to neither.
      expect(await next.save(CODE, "later", moment(3))).toEqual({ lost: false, full: false });
      expect((await read(db, 2 * LEASE_MS + 2, "last")).seen).toEqual(WHOLE[3]);
      expect(rows(db)).toEqual([1, 2, 3]);
    }
    // Both ends were seen, and from the moment the new save counts it goes on counting.
    expect(found).toEqual([...found].sort());
    expect(new Set(found)).toEqual(new Set([1, 2]));
  });

  it("is made good by the next save of the same room, after every single write", async () => {
    for (let after = 0, most = await length(); after < most; after++) {
      const { db, store } = await started();
      db.cut = { after, unheard };
      await store.save(CODE, "first", moment(2)).catch(() => undefined);
      db.mend();
      expect(await store.save(CODE, "first", moment(3)), `cut after ${after}`).toEqual({ lost: false, full: false });
      expect((await store.member(CODE, "2"))?.goal).toBe(3);
      expect((await read(db, LEASE_MS + 1)).seen).toEqual(WHOLE[3]);
      expect(rows(db)).toEqual([1, 2, 3]);
    }
  });
});

describe("a save among others", () => {
  it("changes nothing when it arrives after a later one", async () => {
    const { db, store } = await started(), worlds = db.collection("worlds"), late: (() => Promise<{ matchedCount: number }>)[] = [];
    // The line swallows the update that makes the second save count, and hands it over much later.
    const slow = new MongoStore({ command: (c) => db.command(c), collection: (n) => (n !== "worlds" ? db.collection(n) : { ...worlds, updateOne: async (f, u) => {
      if ((u.$set as { rev?: number }).rev !== 20) return worlds.updateOne(f, u);
      late.push(() => worlds.updateOne(f, u));
      throw new Error("timed out");
    } }) }, undefined, () => 0);
    await store.release(CODE, "first");
    expect((await slow.open(CODE, "first")).ok).toBe(true);
    await expect(slow.save(CODE, "first", moment(2))).rejects.toThrow("timed out");
    expect(await slow.save(CODE, "first", moment(3))).toEqual({ lost: false, full: false });
    expect(await late[0]()).toEqual({ matchedCount: 0 });
    expect((await read(db, LEASE_MS + 1)).seen).toEqual(WHOLE[3]);
  });

  it("counts when the driver had to send it twice", async () => {
    const db = new FakeDatabase(), worlds = db.collection("worlds");
    const twice = new MongoStore({ command: (c) => db.command(c), collection: (n) => (n !== "worlds" ? db.collection(n) : { ...worlds, updateOne: async (f, u) => { await worlds.updateOne(f, u); return worlds.updateOne(f, u); } }) }, undefined, () => 0);
    await twice.create(info, "e", "first");
    for (const n of [1, 2, 3] as const) expect(await twice.save(CODE, "first", moment(n))).toEqual({ lost: false, full: false });
    expect((await read(db, LEASE_MS + 1)).seen).toEqual(WHOLE[3]);
    expect(rows(db)).toEqual([1, 2, 3]);
  });

  it("leaves nothing of itself when another room has taken the world meanwhile", async () => {
    const { db, store } = await started(), members = db.collection("world_members"), other = new MongoStore(db, undefined, () => LEASE_MS + 1);
    const outrun = new MongoStore({ command: (c) => db.command(c), collection: (n) => (n !== "world_members" ? db.collection(n) : { ...members, insertMany: async (d) => { await members.insertMany(d); await other.open(CODE, "second"); } }) }, undefined, () => 0);
    await store.release(CODE, "first");
    await outrun.open(CODE, "first");
    expect(await outrun.save(CODE, "first", moment(2))).toEqual({ lost: true, full: false });
    expect(rows(db)).toEqual([1, 2, 2]);
    expect(outrun.holding).toBe(0);
    expect((await read(db, 3 * LEASE_MS)).seen).toEqual(WHOLE[1]);
  });

  it("is not opened with holes in it: a square or a maker that should be there and is not is an error", async () => {
    const said = vi.mocked(console.error);
    const { db } = await started(), squares = db.table("world_regions"), makers = db.table("world_members");
    makers.delete([...makers.keys()].find((k) => k.startsWith(`${CODE}:1:`))!);
    const store = new MongoStore(db, undefined, () => LEASE_MS + 1);
    expect((await store.open(CODE, "second")).ok).toBe(true);
    await expect(store.member(CODE, "1")).rejects.toThrow("missing");
    expect((await store.member(CODE, "2"))?.goal).toBe(1);
    expect(await store.member(CODE, "3")).toBeNull();
    await store.release(CODE, "second");
    squares.delete([...squares.keys()][0]);
    await expect(store.open(CODE, "second")).rejects.toThrow("1 of 2 squares are missing");
    expect(squares.size).toBe(1);                                              // nothing was cleared away because of it
    expect(db.table("worlds").get(CODE)!.room).toBe("");
    expect(said).toHaveBeenCalled();
  });
});

describe("a world from before saves were whole", () => {
  it("is not opened, and nothing of it is thrown away", async () => {
    const db = new FakeDatabase(), s = new MongoStore(db);
    // One document per square and per maker, under a name without a version, and no index.
    await db.collection("worlds").insertOne({ _id: "OLDW", owner: "1", name: "W", seed: 42, gen: 1, mode: "journey", epoch: "e", rev: 3, state: null, room: "", until: 0, touched: 0, made: 0 });
    await db.collection("world_regions").insertOne({ _id: "OLDW:0,0", code: "OLDW", key: "0,0", edits: new Uint8Array(10), boxes: "" });
    await db.collection("world_members").insertOne({ _id: "OLDW:1", code: "OLDW", userId: "1", data: "{}" });
    expect(await s.open("OLDW", "a")).toEqual({ ok: false, why: "old" });
    await s.sweep();
    expect(["worlds", "world_regions", "world_members"].map((t) => db.table(t).size)).toEqual([1, 1, 1]);
    expect(db.table("worlds").get("OLDW")).toMatchObject({ owner: "1", rev: 3, room: "" });
  });
});

describe("a world from a later server", () => {
  it("is not opened as empty land when its index is a text as well, and nothing of it is thrown away", async () => {
    for (const parts of ['{"regions":["0,0:a1"]}', '{"layout":2,"squares":{"0,0":"a1"},"makers":{"1":"a1"}}', "0,0:a1", ""]) {
      const { db, store } = await started(), kept = () => JSON.stringify([...db.rows.values()].map((t) => [...t.values()].map(({ touched: _t, ...d }) => d)));
      await store.release(CODE, "first"); db.table("worlds").get(CODE)!.parts = parts;
      const before = kept(), next = new MongoStore(db, undefined, () => 0);
      expect(await next.open(CODE, "second"), parts).toEqual({ ok: false, why: "old" });
      await next.sweep();
      expect(kept(), parts).toBe(before);
    }
  });

  it("opens the published 2.1.8 world index after an upgrade", async () => {
    // Keep this fixture across item and recipe changes. If the content table
    // changes, migrate it or advance the storage edition before shipping.
    const { db, store } = await started();
    await store.release(CODE, "first");
    const row = db.table("worlds").get(CODE)!;
    const { squares, makers } = JSON.parse(String(row.parts));
    row.parts = JSON.stringify({ edition: 2, wire: 5, content: 430618719, squares, makers });
    const next = new MongoStore(db, undefined, () => 0);
    expect(await next.open(CODE, "upgraded")).toMatchObject({ ok: true });
    expect(await next.member(CODE, "1")).not.toBeNull();
  });

  it("loads both generations of world index and protects the first save containing new items", async () => {
    const db = new FakeDatabase(), store = new MongoStore(db, undefined, () => 0), row = () => db.table("worlds").get(CODE)!;
    await store.create(info, "e", "first");
    expect(JSON.parse(String(row().parts))).toMatchObject({ wire: NET_VERSION, content: CONTENT_MARK, squares: {}, makers: {} });
    expect(String(row().parts).startsWith('{"squares":')).toBe(false);
    await store.save(CODE, "first", moment(1));
    await store.release(CODE, "first");
    const { squares, makers } = JSON.parse(String(row().parts));
    row().parts = JSON.stringify({ squares, makers });
    const next = new MongoStore(db, undefined, () => 0);
    expect(await next.open(CODE, "next")).toMatchObject({ ok: true, world: { rev: WHOLE[1].rev } });
    expect((await next.member(CODE, "1"))?.goal).toBe(1);
    await next.save(CODE, "next", moment(2));
    expect(String(row().parts).startsWith('{"edition":')).toBe(true);
    expect((await read(db, LEASE_MS * 2)).seen).toEqual(WHOLE[2]);
  });

  it("distinguishes an incompatible live room from one still winding down", async () => {
    const { db } = await started(), next = new MongoStore(db, undefined, () => 0);
    const row = db.table("worlds").get(CODE)!;
    expect(await next.open(CODE, "other")).toEqual({ ok: false, why: "busy" });
    row.leaseBuild = JSON.stringify({ wire: NET_VERSION + 1 });
    expect(await next.open(CODE, "other")).toEqual({ ok: false, why: "version" });
    row.leaseBuild = JSON.stringify({ edition: 2, content: CONTENT_MARK, wire: NET_VERSION - 1 });
    expect(await next.open(CODE, "other")).toEqual({ ok: false, why: "busy" });
    row.leaseBuild = JSON.stringify({ edition: 2, content: CONTENT_MARK, wire: NET_VERSION + 1 });
    expect(await next.open(CODE, "other")).toEqual({ ok: false, why: "version" });
    row.leaseBuild = JSON.stringify({ edition: 0, wire: NET_VERSION - 1 });
    expect(await next.open(CODE, "other")).toEqual({ ok: false, why: "busy" });
    delete row.leaseBuild; // A legacy room still has the seat after a reload.
    expect(await next.open(CODE, "other")).toEqual({ ok: false, why: "busy" });
    row.until = -1;
    expect((await next.open(CODE, "other")).ok).toBe(true);
  });

  it("never vacuums a world when the index is missing its makers", async () => {
    const { db, store } = await started();
    await store.release(CODE, "first");
    db.table("worlds").get(CODE)!.parts = '{"squares":{}}';
    const before = [...db.table("world_members").values()];
    expect(before.length).toBeGreaterThan(0);
    await expect(store.open(CODE, "other")).rejects.toThrow(/bad world index/);
    expect([...db.table("world_members").values()]).toEqual(before);
    expect(db.table("worlds").get(CODE)!.room).toBe("");
  });
});

describe("worlds of one person", () => {
  it("are five at most, also when many are asked for in the same moment", async () => {
    const db = new FakeDatabase(), stores = Array.from({ length: 9 }, () => new MongoStore(db, undefined, () => 7)), codes = stores.map((_, i) => `WRLD${i}`);
    const got = await Promise.all(stores.map((s, i) => s.create({ ...info, code: codes[i] }, "e", `r${i}`)));
    expect(got.filter((r) => r === "ok").length).toBeLessThanOrEqual(5);
    expect(await stores[0].owned("1", info.gen)).toEqual(codes.filter((_, i) => got[i] === "ok"));
    expect(await new MongoStore(db).create({ ...info, owner: "2", code: "OTHR" }, "e", "r")).toBe("ok");
  });

  it("are gone at once when they are removed, and what a cut leaves behind is cleared away later", async () => {
    const whole = await started();
    whole.db.writes = 0; await whole.store.remove(CODE, "first");
    expect(rows(whole.db)).toEqual([0, 0, 0]);
    const said = vi.mocked(console.error);
    for (const unheard of [false, true]) for (let after = 0; after < whole.db.writes; after++) for (const by of ["sweep", "open"] as const) {
      const { db, store } = await started();
      db.cut = { after, unheard };
      const done = await store.remove(CODE, "first").then(() => true, () => false);
      db.mend();
      const next = new MongoStore(db, undefined, () => LEASE_MS + 1), there = (await next.owned("1", info.gen)).length === 1;
      if (done) expect(there).toBe(false);
      if (there) expect((await read(db, LEASE_MS + 1)).seen).toEqual(WHOLE[1]);
      else {
        if (by === "sweep") await next.sweep(); else expect(await next.open(CODE, "second")).toEqual({ ok: false, why: "missing" });
        expect(rows(db), `cut after ${after}`).toEqual([0, 0, 0]);
      }
    }
    expect(said.mock.calls.flat().join("\n")).not.toContain(CODE);
  });
});

// ---- the same with a real world: whatever somebody owns is in one place --------------------------------------------------

const SLAT = "diamond", BASKET_AT = "0,91,-2";
const slats = (slots: Slots | undefined | null) => (slots ?? []).reduce((n, s) => n + (s?.item === SLAT ? s.count : 0), 0);
const everywhere = (sim: SharedSim, makers: Member[]) => makers.reduce((n, m) => n + slats(m.maker.slots), 0) + [...sim.containers.values()].reduce((n, b) => n + slats(b), 0) + sim.drops.reduce((n, d) => n + (d.item === SLAT ? d.count : 0), 0);

/** A room without its network: the land, two makers and the vault that keeps them. */
async function room(db: FakeDatabase, name: string, at: () => number) {
  const store = new MongoStore(db, undefined, at), sim = new SharedSim(new Land(42), "journey"), got = await store.open(CODE, name);
  if (got.ok) restoreWorld(sim, got.world); else await store.create({ ...info, seed: 42 }, "e", name);
  const makers = await Promise.all(["1", "2"].map(async (id, i) => loadMember(i, id, id, { x: 0.5, y: 91, z: 0.5 }, await store.member(CODE, id))));
  for (const m of makers) sim.members.add(m);
  let rev = got.ok ? got.world.rev : 0;
  const vault = new Vault(store, CODE, name, sim, () => ({ epoch: "e", rev: ++rev, members: [...sim.members], door: { shut: "", out: [], inside: [] } }));
  return { sim, makers, vault };
}

describe("what somebody carries", () => {
  it("is in one place after a save that was cut anywhere, whichever way it went", async () => {
    const seen = new Set<string>();
    for (const unheard of [false, true]) for (const into of [true, false]) for (let after = 0; ; after++) {
      let now = 0;
      const db = new FakeDatabase(), { sim, makers: [ann, bo], vault } = await room(db, "one", () => now);
      sim.land.setBlock(0, 91, -2, makeState(BLOCK.chest));
      vault.touched(sim.land.take());
      sim.containers.set(BASKET_AT, Array.from({ length: CHEST }, () => null));
      const box = sim.containers.get(BASKET_AT)!, held = { item: SLAT, count: 40 };
      if (into) ann.maker.slots[0] = held; else box[3] = held;
      await vault.save();
      if (into) { ann.maker.slots[0] = null; box[3] = held; } else { box[3] = null; bo.maker.slots[2] = held; }
      db.cut = { after, unheard };
      await vault.save();
      const cut = db.cut.after < 0;
      db.mend(); now += LEASE_MS + 1;
      const next = await room(db, "two", () => now);
      expect(everywhere(next.sim, next.makers), `${into ? "into" : "out of"} the chest, cut after ${after}`).toBe(40);
      seen.add(`${into} ${slats(next.sim.containers.get(BASKET_AT))}`);
      if (!cut) break;
    }
    expect([...seen].sort()).toEqual(["false 0", "false 40", "true 0", "true 40"]);
  });

  it("is never lost nor doubled by an evening of moving things about while the database comes and goes", async () => {
    for (let seed = 1; seed <= 12; seed++) {
      const rng = new Rng(seed), db = new FakeDatabase();
      let now = 0, name = 0, r = await room(db, "r0", () => now), restarts = 0;
      r.makers[0].maker.slots[0] = { item: SLAT, count: 50 };
      await r.vault.save();
      for (let turn = 0; turn < 60; turn++) {
        now += 8000;
        // One pile goes from wherever it is to somewhere else: a pack, one of three baskets in different squares, or the ground.
        const { sim, makers } = r, piles: Slots[] = [...makers.map((m) => m.maker.slots), ...sim.containers.values()], from = piles.find((p) => slats(p) > 0 && rng.chance(0.6));
        if (from) {
          const i = from.findIndex((s) => s?.item === SLAT), n = rng.int(1, from[i]!.count);
          from[i] = from[i]!.count > n ? { item: SLAT, count: from[i]!.count - n } : null;
          const to = rng.int(0, 5), key = `${(to - 2) * 200},60,0`;
          if (to === 5) sim.toss(SLAT, n, 0.5, 91, 0.5, false);
          else {
            const box = to < 2 ? makers[to].maker.slots : sim.containers.get(key) ?? sim.containers.set(key, Array.from({ length: CHEST }, () => null)).get(key)!;
            box[box.findIndex((s) => !s)] = { item: SLAT, count: n };
          }
        }
        if (rng.chance(0.4)) db.cut = { after: rng.int(0, 9), unheard: rng.chance(0.5) };
        await r.vault.save();
        expect(everywhere(r.sim, r.makers)).toBe(50);
        if (rng.chance(0.5)) db.mend();
        if (!rng.chance(0.2)) continue;
        // The process dies. What the next one finds is some moment that really was.
        db.mend(); now += LEASE_MS + 1; restarts++;
        r = await room(db, `r${++name}`, () => now);
        expect(everywhere(r.sim, r.makers), `seed ${seed}, turn ${turn}`).toBe(50);
      }
      expect(restarts).toBeGreaterThan(3);
      db.mend(); await r.vault.save();
      expect(r.vault.health).toBe("ok");
      // Whatever the evening left lying about has been cleared away: two makers, and no square twice.
      expect(rows(db)[2]).toBe(2);
      expect(new Set([...db.table("world_regions").values()].map((d) => d.key)).size).toBe(rows(db)[1]);
    }
  }, 300_000);
});

describe("a room whose database fails for good in the middle of a save", () => {
  let host: Host | null = null, ann: Bot | null = null;
  afterEach(async () => { await ann?.leave(); await host?.stop(); host = ann = null; });

  it("gives back forty slats, not eighty, to whoever put them into a chest", async () => {
    // One store for the whole process, as in the game: the next room need not wait for the reservation of a dead one here.
    const code = Bot.code(), db = new FakeDatabase(), store = new MongoStore(db);
    host = await openHost(0, async () => store, { saveEveryMs: 250 });
    ann = await Bot.join(host.url, "Ann", code, { create: { seed: 42, mode: "journey", name: "Half" }, id: "ann" });
    const here = () => WorldRoom.open.get(code)!, { sim } = here(), m = [...sim.members][0], back = () => [slats(ann!.sim.player.slots), slats(here().sim.containers.get(BASKET_AT))];
    sim.lively = false; sim.creatures = [];
    for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) sim.land.setBlock(x, 90, z, makeState(BLOCK.stone_bricks));
    sim.land.setBlock(0, 91, -2, makeState(BLOCK.chest));
    sim.containers.set(BASKET_AT, Array.from({ length: CHEST }, () => null));
    Object.assign(m.maker, { x: 0.5, y: 91, z: 0.5, vx: 0, vy: 0, vz: 0, peak: 91, home: { x: 0.5, y: 91, z: 0.5 } }); m.moved++;
    m.maker.slots[0] = { item: SLAT, count: 40 };
    await until("the slats", () => slats(ann!.sim.player.slots) === 40 && ann!.sim.ledger.guessing === 0);
    await here()["save"]();
    // The reservation and the square still get through, the maker does not, and nothing does after that.
    sim.containers.get(BASKET_AT)![0] = { item: "poppy", count: 1 };
    await openBox(here(), ann, 0, 91, -2);
    db.cut = { after: 2 };
    ann.commands.push({ type: "moveStack", from: 0, to: SLOT.box + 3, count: 40 });
    await until("the chest to take them", () => slats(sim.containers.get(BASKET_AT)) === 40);
    await until("a failed save", () => here()["vault"].health === "failing");
    await sleep(600);
    await ann.leave();
    await until("the room to end", () => !here());
    db.mend();
    ann = await Bot.join(host.url, "Ann", code, { id: "ann" });
    await until("the chest", () => back()[0] + back()[1] > 0);
    expect(back()).toEqual([40, 0]);
    expect(host.log.some((l) => /error save_failed .*tries=1 /.test(l)) && host.log.some((l) => /error ended_unsaved /.test(l))).toBe(true);
  }, 300_000);
});
