/** What gets written and when, and what happens when there is too much of it, no room for it, or no answer at all. */
import { afterEach, describe, expect, it, vi } from "vitest";
import "../server/testing/quiet";
import { BLOCK } from "../src/content/blocks";
import { ByteWriter } from "../src/net/bytes";
import { Sim } from "../src/sim";
import { CELLS } from "../src/world/chunks";
import { GENERATOR_VERSION, World, decodeEdits } from "../src/world";
import { soloBytes } from "../src/net";
import { bringWorld } from "../server/keeping";
import { Land } from "../server/land";
import { SharedSim } from "../server/shared-sim";
import { Vault, type Moment } from "../server/vault";
import { WorldRoom } from "../server/room";
import { MongoStore, QUOTA } from "../server/store/mongo";
import type { SaveBatch, SaveResult, WorldStore } from "../server/store/types";
import type { SavedMember } from "../server/member";
import { FakeDatabase } from "../server/testing/fake-mongo";
import { numberFor } from "../server/testing/sign-in.mjs";
import { Bot, sleep, stopwatch, startServer, until } from "../server/testing/bots";
import { openHost, type Host } from "../server/testing/host";
import type { Tuning } from "../server/tuning";

let host: Host | null = null;
const bots: Bot[] = [];
type JoinArgs = Parameters<typeof Bot.join> extends [string, ...infer R] ? R : never;
const join = async (...a: JoinArgs): Promise<Bot> => { const b = await Bot.join(host!.url, ...a); bots.push(b); return b; };
const leave = async (...list: Bot[]) => { for (const b of list) { await b.leave(); const i = bots.indexOf(b); if (i >= 0) bots.splice(i, 1); } };
const start = async (store: WorldStore, tuning: Partial<Tuning> = {}) => { host = await openHost(0, async () => store, { farewellMs: 300, ...tuning }); };
afterEach(async () => { await leave(...bots.slice()); await host?.stop(); host = null; vi.restoreAllMocks(); });

const make = (mode: "journey" | "workshop") => ({ create: { seed: 42, mode, name: "Kept" } });
const here = (code: string) => WorldRoom.open.get(code)!;
const count = (b: Bot, item: string) => b.sim.player.slots.reduce((n, s) => n + (s?.item === item ? s.count : 0), 0);
const quiet = () => vi.spyOn(console, "error").mockImplementation(() => undefined);

const solo = () => { const w = new World(42); return { w, sim: new Sim({ world: w, mode: "workshop", spawn: w.spawn, waylamps: w.waylamps }) }; };
/** An upload of a few bytes that claims this many whole chunks of brick. */
const bomb = (chunks: number): Uint8Array => {
  const e = new ByteWriter(1024);
  e.byte(79).byte(69).byte(1).uint(GENERATOR_VERSION).int(42).uint(1).uint(BLOCK.stone_bricks).uint(chunks);
  for (let i = 0; i < chunks; i++) e.int(1).int(0).uint(1).uint(0).uint(CELLS - 1).uint(0);
  const edits = e.done();
  return new ByteWriter(1024).uint(edits.length).raw(edits).text(JSON.stringify(solo().sim.snapshot())).done();
};

describe("a solo world brought along", () => {
  it("cannot burst the room by claiming more than it holds", async () => {
    const server = await startServer(0, {}, ["--max-old-space-size=512"]);
    try {
      const bytes = bomb(4000), bo = await Bot.join(server.url, "Bo", Bot.code(), make("journey"));
      bots.push(bo);
      expect(bytes.length).toBeLessThan(60_000);
      await expect(Bot.join(server.url, "Eve", Bot.code(), { ...make("workshop"), bring: bytes })).rejects.toMatchObject({ why: "bad_upload" });
      await sleep(500);
      expect(bo.play.status).toBe("playing");
      expect(server.log.filter((l) => /FATAL|exception/i.test(l))).toEqual([]);
    } finally { await leave(...bots.slice()); await server.stop(); }
  }, 300_000);

  it("is refused when it was built on land of another shape, which would then lie under it for good", () => {
    const { w, sim } = solo(), into = () => new SharedSim(new Land(42), "workshop"), snap = sim.snapshot();
    w.setBlock(3, 90, 3, BLOCK.stone_bricks);
    expect(() => bringWorld(into(), soloBytes(w, snap))).not.toThrow();
// "OE", the version of the format, and then the version of the land.
    const older = { exportEdits: () => { const b = w.exportEdits(); b[3] = GENERATOR_VERSION - 1; return b; } };
    expect(() => bringWorld(into(), soloBytes(older, snap))).toThrow("another shape");
  });

  it("is refused with more chests than a shared one keeps, instead of losing some", () => {
    const { w, sim } = solo(), into = () => { const s = new SharedSim(new Land(42), "workshop"); s.mostBoxes = 3; return s; };
    for (let i = 0; i < 3; i++) sim.containers.set(`${i},60,0`, [{ item: "dirt", count: i + 1 }]);
    const good = into();
    bringWorld(good, soloBytes(w, sim.snapshot()));
    expect(good.containers.size).toBe(3);
    sim.containers.set("3,60,0", []);
    expect(() => bringWorld(into(), soloBytes(w, sim.snapshot()))).toThrow("chests");
  });
});

describe("a database without room to grow", () => {
  const info = { code: "AAAA", owner: "1", name: "W", seed: 1, gen: 1, mode: "journey" as const };
  const state = (tick: number) => ({ tick, dayTick: 3, days: 0, rng: 1, nextId: 100, editHash: 5, waylamps: [], creatures: [], drops: [], wet: [], loose: [], dying: [], grows: [], kegs: [] });
  const square = (key: string, bytes: number, fill = 1) => ({ key, edits: new Uint8Array(bytes).fill(fill), boxes: "" });
  const pack = (n: number) => ({ goal: n }) as unknown as SavedMember;

  it("still takes the makers, the day and every square together, and says that nothing more may grow", async () => {
    let now = 0;
    const db = new FakeDatabase(), s = new MongoStore(db, { soft: 5_000, hard: 1e9, world: 1_000 }, () => now);
    await s.create(info, "e", "r");
    const save = (rev: number, regions: SaveBatch["regions"]) => s.save("AAAA", "r", { epoch: "e", rev, state: state(rev), regions, members: [{ userId: "1", data: pack(rev) }] });
    const stored = async () => { const got = await s.open("AAAA", "r"); if (!got.ok) throw new Error(got.why); return { full: got.full, epoch: got.world.epoch, tick: got.world.state!.tick, sizes: Object.fromEntries(got.world.regions.map((r) => [r.key, r.edits.length])), goal: (await s.member("AAAA", "1"))!.goal }; };

    expect(await save(1, [square("0,0", 500), square("1,0", 400)])).toEqual({ lost: false, full: false });
    expect(await stored()).toEqual({ full: false, epoch: "e", tick: 1, sizes: { "0,0": 500, "1,0": 400 }, goal: 1 });
    // Squares, makers and the day are from one moment, so what moved between them is there once. That is why nothing is left out.
    expect(await save(2, [square("1,0", 900), square("2,0", 300), square("0,0", 100)])).toEqual({ lost: false, full: true });
    expect(await stored()).toEqual({ full: true, epoch: "e", tick: 2, sizes: { "0,0": 100, "1,0": 900, "2,0": 300 }, goal: 2 });
    expect(await save(3, [square("1,0", 0)])).toEqual({ lost: false, full: false });
    // The whole database being full is told in the same way.
    db.ballast = 2e9; now += 61_000;
    expect(await save(4, [square("0,0", 101)])).toEqual({ lost: false, full: true });
    expect(await stored()).toEqual({ full: true, epoch: "e", tick: 4, sizes: { "0,0": 101, "2,0": 300 }, goal: 4 });
    db.ballast = 0; now += 61_000;
    expect(await save(5, [])).toEqual({ lost: false, full: false });
  });

  it("keeps packs and land alike, says that there is no room, and says so again when there is", async () => {
    const db = new FakeDatabase(), quota = { ...QUOTA, world: 60 }, code = Bot.code(), told: string[] = [];
    await start(new MongoStore(db, quota), { saveEveryMs: 300 });
    const ann = await join("Ann", code, { ...make("workshop"), id: "ann" }), land = here(code).sim.land, s = land.spawn;
    ann.play.on("notice", (n) => told.push(n.kind));
    for (let i = 0; i < 300; i++) land.setBlock(Math.floor(s.x) + 2 + (i * 7) % 11, Math.floor(s.y) + 3 + i % 13, Math.floor(s.z) + 2 + (i * 5) % 9, i % 2 ? BLOCK.stone_bricks : BLOCK.dirt);
    await until("the warning", () => told.includes("world_full"));
    ann.commands.push({ type: "take", item: "diamond", count: 40 });
    await until("the skysteel", () => count(ann, "diamond") === 40);
    const kept = () => String([...db.table("world_members").values()].find((d) => d.userId === String(numberFor("ann")))?.data ?? "");
    await until("the pack in the database", () => /"diamond","count":40/.test(kept()), 3000);
    const cells = [...db.table("world_regions").values()].reduce((n, r) => n + decodeEdits(new Uint8Array((r.edits as { buffer: Uint8Array }).buffer)).cells.length, 0);
    expect(cells).toBe(land.edits.size);
    quota.world = QUOTA.world;
    await until("the all-clear", () => told.includes("room_again"));
    expect(told).toEqual(["world_full", "room_again"]);
  }, 300_000);

  it("is never reached by chests: a world holds a fixed number of them", async () => {
    const code = Bot.code(), told: string[] = [];
    await start(new MongoStore(new FakeDatabase()), { boxes: 1 });
    const ann = await join("Ann", code, make("workshop")), room = here(code);
    ann.play.on("notice", (n) => told.push(n.kind));
    ann.commands.push({ type: "take", item: "chest", count: 5 });
    await until("chests to hold", () => count(ann, "chest") > 0);
    // A chest is a single placement. Holding the first press isn't an attempt at a second one.
    const slot = ann.sim.player.slots.findIndex((x) => x?.item === "chest");
    ann.hold({ slot, pitch: -0.9, yaw: 0, secondary: true });
    await until("the first chest", () => room.sim.containers.size === 1);
    let yaw = Math.PI;
    ann.hold({ yaw });
    await sleep(350);
    expect(told).not.toContain("world_full");
    ann.hold({ secondary: false });
    await until("the first press to end", () => !room.sim.present()[0].maker.pressDone);
    ann.hold({ secondary: true });
    await until("the limit", () => told.includes("world_full"));
    await sleep(1500);
    ann.hold({ secondary: false });
    expect(room.sim.containers.size).toBe(1);
    expect(room.sim.land.edits.list().filter((e) => e.state % 1024 === BLOCK.chest).length).toBe(1);
    await until("the guesses to be put right", () => ann.sim.ledger.guessing === 0 && ann.world.edits.size === room.sim.land.edits.size);
    // Everything else can still be built.
    const n = room.sim.land.edits.size;
    ann.commands.push({ type: "take", item: "dirt", count: 5 });
    await until("dirt", () => count(ann, "dirt") > 0);
    ann.plan = () => ann.hold({ slot: Math.max(0, ann.sim.player.slots.findIndex((x) => x?.item === "dirt")), pitch: -0.9, yaw: (yaw += 0.03), secondary: true });
    await until("a block of dirt", () => room.sim.land.edits.size > n);
  }, 300_000);
});

describe("a new world", () => {
  it("is not taken for lost when a save falls due before it has been made", async () => {
    // Whoever asks for it may be slow on the way in, and so may the database. Here it takes longer than the time between two saves.
    const store = new MongoStore(new FakeDatabase()), really = store.create.bind(store), code = Bot.code();
    let asked!: () => void, go!: () => void;
    const reached = new Promise<void>((r) => { asked = r; }), held = new Promise<void>((r) => { go = r; });
    vi.spyOn(store, "create").mockImplementation(async (...a) => { asked(); await held; return really(...a); });
    await start(store, { saveEveryMs: 100 });
    const coming = join("Ann", code, { ...make("journey"), id: "ann" });
    await reached;
    const room = here(code), from = room["steps"];
    await until("time for several saves", () => room["steps"] >= from + 10);
    go();
    const ann = await coming;
    await until("a save", () => room["vault"].saves.done > 0 || room["vault"].health !== "ok");
    expect([room["vault"].health, room.phase, ann.play.status]).toEqual(["ok", "running", "playing"]);
  }, 300_000);
});

describe("a database that does not answer", () => {
  it("has at most one save waiting, taken when its turn comes", async () => {
    const sim = new SharedSim(new Land(42), "journey"), batches: SaveBatch[] = [], answers: ((r: SaveResult) => void)[] = [];
    const store = { save: async (_c: string, _r: string, b: SaveBatch) => { batches.push(b); return new Promise<SaveResult>((done) => answers.push(done)); } } as unknown as WorldStore;
    let rev = 0, looks = 0;
    const vault = new Vault(store, "AAAA", "r", sim, (): Moment => { looks++; return { epoch: "e", rev, members: [], door: { shut: "", out: [], inside: [] } }; });
    const done: number[] = [];
    // An hour of saves every eight seconds.
    for (let i = 0; i < 450; i++) { rev = i; void vault.save().then(() => done.push(i)); }
    await sleep(20);
    expect([batches.length, looks]).toEqual([1, 1]);
    rev = 1000;
    answers[0]({ lost: false, full: false });
    await sleep(20);
    expect([batches.map((b) => b.rev), done]).toEqual([[0, 1000], [0]]);
    answers[1]({ lost: false, full: false });
    await sleep(20);
    expect([batches.length, done.length]).toEqual([2, 450]);
    void vault.save();
    expect(batches.length).toBe(3);
  });

  it("is given up on, and the game goes on and saves when it is back", async () => {
    const db = new FakeDatabase(), impatient = new MongoStore(db, undefined, undefined, 80);
    db.silent = true;
    const watch = stopwatch();
    for (const call of [() => impatient.open("AAAA", "r"), () => impatient.member("AAAA", "1"), () => impatient.owned("1", GENERATOR_VERSION), () => impatient.prepare()]) await expect(call()).rejects.toThrow("did not answer");
    expect(watch.stop()).toBeLessThan(2000);
    db.silent = false;

    quiet();
    const code = Bot.code(), told: string[] = [];
    await start(new MongoStore(db, undefined, undefined, 250), { saveEveryMs: 200 });
    const ann = await join("Ann", code, { ...make("workshop"), id: "ann" });
    ann.play.on("notice", (n) => told.push(n.kind));
    await leave(await join("Bo", code, { id: "bo" }));
    await until("Bo to be stored", () => db.table("world_members").size === 2 && here(code).seats.size === 1 && here(code)["vault"]["left"].size === 0);
    db.silent = true;
    await until("the warning", () => told.includes("not_saving"), 5000);
    // Somebody whose maker cannot be read is told why instead of starting with an empty pack.
    await expect(Bot.join(host!.url, "Bo", code, { id: "bo" })).rejects.toMatchObject({ why: "storage_down" });
    // Somebody who has never been here has none to be read.
    await leave(await join("Cy", code));
    ann.commands.push({ type: "take", item: "poppy", count: 9 });
    // Ann's own page shows it a moment before the room has done it. Whoever leaves within that moment never had it, whatever the database does.
    await until("poppy", () => count(ann, "poppy") === 9 && ann.sim.answered >= ann.sim["bagSeq"]);
    db.silent = false;
    await until("the all-clear", () => told.includes("saving_again"), 5000);
    await leave(ann);
    await until("the room to end", () => !here(code));
    expect(count(await join("Ann", code, { id: "ann" }), "poppy")).toBe(9);
  }, 300_000);

  it("is not waited for when a world cannot be opened", async () => {
    quiet();
    const db = new FakeDatabase(), code = Bot.code();
    await start(new MongoStore(db, undefined, undefined, 150));
    db.silent = true;
    await expect(Bot.join(host!.url, "Ann", code)).rejects.toMatchObject({ why: "storage_down" });
    await expect(Bot.join(host!.url, "Ann", code, make("journey"))).rejects.toMatchObject({ why: "storage_down" });
  }, 300_000);
});
