/**
 * Shared worlds that outlive their room. MongoDB is not installed on the machine this was written on, so the store is
 * injected and talks to a stand-in; no test here has touched a real database.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import "../server/testing/quiet";
import { GENERATOR_VERSION, World } from "../src/world";
import { BLOCK } from "../src/content/blocks";
import type { Sim } from "../src/sim";
import { mercy, rouse } from "../src/sim/deep";
import { DEEP, deepLamp } from "../src/sim/ring";
import { SLOT, makeState } from "../src/contract";
import { WAYLAMP_LIT } from "../src/sim/variants";
import { befriendOrFeed } from "../src/sim/creatures/index";
import { bringWorld, restoreWorld, stateOf } from "../server/keeping";
import { Land } from "../server/land";
import { Member } from "../server/member";
import { SharedSim } from "../server/shared-sim";
import { MongoStore } from "../server/store/mongo";
import { LEASE_MS, WORLDS_EACH } from "../server/store/types";
import { WorldRoom } from "../server/room";
import { FakeDatabase } from "../server/testing/fake-mongo";
import { openBox } from "../server/testing/hall";
import { Bot, Line, sleep, until } from "../server/testing/bots";
import { openHost, type Host } from "../server/testing/host";
import { TUNING, type Tuning } from "../server/tuning";

let host: Host | null = null;
const bots: Bot[] = [];
const join = async (...a: Parameters<typeof Bot.join> extends [string, ...infer R] ? R : never): Promise<Bot> => { const b = await Bot.join(host!.url, ...a); bots.push(b); return b; };
const leave = async (...list: Bot[]) => { for (const b of list) { await b.leave(); bots.splice(bots.indexOf(b), 1); } };
const start = async (db: FakeDatabase, tuning: Partial<Tuning> = {}) => { host = await openHost(0, async () => new MongoStore(db), tuning); };
afterEach(async () => { await leave(...bots.slice()); await host?.stop(); host = null; vi.restoreAllMocks(); });

const make = (mode: "journey" | "workshop") => ({ create: { seed: 42, mode, name: "Kept" } });
const settled = (list: Bot[]) => until("all worlds to agree", () => new Set(list.map((b) => b.world.hash())).size === 1 && list.every((b) => b.sim.ledger.guessing === 0));
/** Turns on the spot, looking up and down, until a block fits somewhere: on a hillside one may stand in a nook with a step all around. */
const build = async (b: Bot, item: string) => {
  // Plants grow by themselves, so what counts is this very block, and not that something has changed.
  const standing = () => b.world.edits.list().filter((c) => c.state % 1024 === BLOCK[item as keyof typeof BLOCK]).length, n = standing();
  b.commands.push({ type: "take", item: item, count: 12 });
  const slot = () => b.sim.player.slots.findIndex((s, i) => i < 9 && s?.item === item);
  await until("it to be on the belt", () => slot() >= 0);
  let yaw = b.play.you;
  b.plan = () => b.hold({ slot: slot(), pitch: -0.7 + 0.4 * Math.cos(yaw * 5), yaw: (yaw += 0.02), secondary: standing() === n });
  await until("it to stand", () => standing() > n);
  b.plan = null; b.hold({ secondary: false });
  await sleep(400);
};
const here = (code: string) => WorldRoom.open.get(code);

describe("a shared world", () => {
  it("is all there after everyone left and the server was started again", async () => {
    const db = new FakeDatabase(), code = Bot.code();
    await start(db);
    const ann = await join("Ann", code, make("workshop"));
    expect(ann.play.info.saved).toBe(true);
    await build(ann, "chest");
    const e = ann.world.edits.list().find((c) => c.state % 1024 === BLOCK.chest)!, id = `${e.cx * 16 + (e.index & 15)},${e.index >> 8},${e.cz * 16 + ((e.index >> 4) & 15)}`;
    ann.commands.push({ type: "take", item: "poppy", count: 9 });
    await sleep(300);
    const [x, y, z] = id.split(",").map(Number); await openBox(here(code)!, ann, x, y, z);
    const from = ann.sim.player.slots.findIndex((s) => s?.item === "poppy");
    ann.commands.push({ type: "moveStack", from, to: SLOT.box + 4, count: 5 });
    await sleep(400);
    const hash = ann.world.hash(), pack = JSON.stringify(ann.sim.player.slots), day = ann.sim.dayTick;
    await leave(ann);
    await until("the room to end", () => !here(code));
    await host!.stop();

    await start(db);
    const again = await join("Ann", code), bo = await join("Bo", code);
    await settled([again, bo]);
    expect(again.world.hash()).toBe(hash);
    expect(JSON.stringify(again.sim.player.slots)).toBe(pack);
    expect(Math.abs(again.sim.dayTick - day)).toBeLessThan(600);
    expect(here(code)!.sim.containers.get(id)![4]).toEqual({ item: "poppy", count: 5 });
    expect(again.play.info.name).toBe("Kept");
  }, 300_000);

  it("moves to a fresh room before the host's time limit, and nobody loses anything", async () => {
    const db = new FakeDatabase(), code = Bot.code();
    // Far longer than all of this takes on a slow machine. The next room has the same limit, and if that ran out in the middle of the last
    // building, everybody would be on the move once more.
    await start(db, { lifetimeMs: 120_000, warnAt: [3000], farewellMs: 600 });
    const ann = await join("Ann", code, make("workshop")), bo = await join("Bo", code), told: string[] = [];
    bo.play.on("notice", (n) => told.push(`${n.kind} ${n.ms! > 2000 && n.ms! <= 3000}`));
    await build(ann, "stone_bricks"); await build(bo, "sandstone");
    await settled([ann, bo]);
    const before = here(code), size = ann.world.edits.size, pack = JSON.stringify(bo.sim.player.slots), at = { ...bo.sim.player };
    let parts = 0;
    bo.play.on("status", (s) => { if (s === "moving") for (const w of [ann, bo]) { const f = w.sim.ledger.replace.bind(w.sim.ledger); w.sim.ledger.replace = (b) => { parts++; f(b); }; } });
    before!["startedAt"] = Date.now() - 120_000 + 3500;                       // and now its time is nearly up
    await until("the move", () => [ann, bo].every((b) => b.statuses.join().includes("moving")), 9000);
    await until("both in the next room", () => [ann, bo].every((b) => b.play.status === "playing" && b.play.crew.length === 2), 12000);
    expect(told).toEqual(["closing_soon true"]);
    expect(here(code)).not.toBe(before);
    await settled([ann, bo]);
    expect(ann.world.edits.size).toBe(size);
    expect(JSON.stringify(bo.sim.player.slots)).toBe(pack);
    expect(Math.hypot(bo.sim.player.x - at.x, bo.sim.player.z - at.z)).toBeLessThan(0.5);
    // The land was already level, so nothing was downloaded a second time.
    expect(parts).toBe(0);
    await build(bo, "dirt");
    await settled([ann, bo]);
  }, 300_000);

  it("keeps playing while the database is away, says so, and saves when it is back", async () => {
    const db = new FakeDatabase(), code = Bot.code(), told: string[] = [];
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await start(db, { saveEveryMs: 400 });
    const ann = await join("Ann", code, make("workshop"));
    ann.play.on("notice", (n) => told.push(n.kind));
    db.broken = "connection lost";
    await until("the warning", () => told.includes("not_saving"));
    await build(ann, "stone_bricks");
    db.broken = null;
    await until("the all-clear", () => told.includes("saving_again"));
    const hash = ann.world.hash();
    await leave(ann);
    await until("the room to end", () => !here(code));
    const again = await join("Ann", code);
    expect(again.world.hash()).toBe(hash);
  }, 300_000);

  it("does not open an existing world empty when the database is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    host = await openHost(0, async () => { throw new Error("no route"); });
    await expect(Bot.join(host.url, "Ann", Bot.code())).rejects.toMatchObject({ why: "storage_down" });
    const ann = await join("Ann", Bot.code(), make("journey"));
    expect(ann.play.info.saved).toBe(false);
  }, 300_000);

  it("steps aside when another server has taken the world over", async () => {
    const db = new FakeDatabase(), code = Bot.code();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await start(db, { saveEveryMs: 300, farewellMs: 300 });
    const ann = await join("Ann", code, make("workshop"));
    await build(ann, "dirt");
    const row = db.table("worlds").get(code)!;
    row.room = "elsewhere"; row.until = Date.now() + 1500;
    // The other room holds it for a moment and then lets go, as one that crashed would.
    await until("the move", () => ann.statuses.includes("moving"));
    await until("Ann to be back in", () => ann.play.status === "playing", 15000);
    expect(row).toBeDefined();
    expect(db.table("worlds").get(code)!.room).not.toBe("elsewhere");
  }, 300_000);

  it("can begin as a solo world somebody brings along", async () => {
    const { Sim } = await import("../src/sim"), { soloBytes } = await import("../src/net");
    const solo = new World(42); solo.load(solo.spawn.x, solo.spawn.z, 2);
    const sim = new Sim({ world: solo, spawn: solo.spawn, waylamps: solo.waylamps, mode: "journey" }), s = solo.spawn, top = Math.floor(s.y);
    for (let i = 0; i < 400; i++) solo.setBlock(Math.floor(s.x) + 3 + i % 20, top + Math.floor(i / 20), Math.floor(s.z) + 3, BLOCK.stone_bricks);
    sim.player.slots[0] = { item: "poppy", count: 7 };
    const db = new FakeDatabase(), code = Bot.code();
    await start(db);
    const ann = await join("Ann", code, { ...make("journey"), bring: soloBytes(solo, sim.snapshot()) }), bo = await join("Bo", code);
    expect(ann.world.hash()).toBe(solo.hash());
    expect(ann.sim.player.slots[0]).toEqual({ item: "poppy", count: 7 });
    expect(bo.sim.player.slots.some(Boolean)).toBe(false);
    await settled([ann, bo]);
  }, 300_000);

  it("can be brought along over a line that breaks on the way, and begins again after every cut", async () => {
    const { solo, bytes } = await heavy();
    const code = Bot.code();
    await start(new FakeDatabase());
    const line = await Line.open(host!.url);
    try {
      // A second and a bit, because Colyseus mends no line that breaks sooner. By then two of the four slices have arrived.
      line.breakAt = { up: 1_000_000, after: 1200, ms: 300 };
      const door = Bot.join(line.url, "Ann", code, { ...make("journey"), bring: bytes });
      door.catch(() => undefined);                                            // a check that fails below says so itself
      // Looked at while the line stands still: later it may be through already, and how soon is for the machine to say.
      let got = 0;
      await until("the line to stand still with some of it over there", () => line.breakAt === null && (got = WorldRoom.open.get(code)?.["brought"]?.got ?? 0) > 0);
      expect(got).toBeLessThan(bytes.length);
      const ann = await door; bots.push(ann);
      expect(line.carried.up).toBeGreaterThan(bytes.length + 900_000);
      expect(ann.world.hash()).toBe(solo.hash());
      expect(ann.sim.player.slots[0]).toEqual({ item: "poppy", count: 7 });
    } finally { line.close(); }
  }, 300_000);

  it("can be brought along over a slow line that breaks twice before it is through, by one and the same room", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { solo, bytes } = await heavy(-1_280_000), code = Bot.code(), db = new FakeDatabase();
    await start(db);
    const line = await Line.open(host!.url);
    line.pace = 30_000;                                                       // about four seconds for all of it
    try {
      const door = Bot.join(line.url, "Ann", code, { ...make("journey"), bring: bytes }), cuts: number[] = [];
      door.catch(() => undefined);
      for (const _ of [1, 2]) {
        const from = line.carried.up, got = () => WorldRoom.open.get(code)?.["brought"]?.got ?? 0;
        await until("some of it to be on its way", () => line.carried.up - from > 45_000, 12_000);
        expect(got()).toBeLessThan(bytes.length); cuts.push(line.carried.up);
        line.cut(400);                                                        // what goes up from here on is the next try
      }
      const room = WorldRoom.open.get(code)!, ann = await door; bots.push(ann);
      expect(cuts).toHaveLength(2);
      expect(WorldRoom.open.get(code), "the room has waited").toBe(room); expect(room["sum"].visits, "and has kept the place").toBe(1);
      expect(host!.log.filter((l) => l.includes("room_open"))).toHaveLength(1);
      expect(ann.world.hash()).toBe(solo.hash()); expect(ann.sim.player.slots[0]).toEqual({ item: "poppy", count: 7 });
      expect(ann.statuses.at(-1) ?? "playing").toBe("playing");
    } finally { line.close(); }
  }, 300_000);

  it("opens after all when the line breaks in the very moment of joining, before a room can hold a place", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined); vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { solo, bytes } = await heavy(-1_390_000), db = new FakeDatabase();
    await start(db);
    for (const after of [0, 15, 40, 90]) {
      const line = await Line.open(host!.url, 20), code = Bot.code();
      try {
        const door = Bot.join(line.url, "Ann", code, { ...make("journey"), id: `ann${after}`, bring: bytes });
        await until("the first knock", () => line.carried.up > 0); await sleep(after); line.cut(400);
        const ann = await door; bots.push(ann);
        expect(ann.world.hash(), `cut after ${after} ms`).toBe(solo.hash());
        await leave(ann);
      } finally { line.close(); }
    }
    expect(db.table("worlds").size, "no half-made world is left behind").toBe(4);
  }, 300_000);

  it("can be brought along by a page that was loaded again, also when it has grown since", async () => {
    const { solo, bytes } = await heavy(), code = Bot.code(), make2 = make("journey");
    await start(new FakeDatabase());
    const line = await Line.open(host!.url);
    try {
      line.breakAt = { up: 1_000_000, after: 200, ms: 60_000 };
      const first = Bot.join(line.url, "Ann", code, { ...make2, id: "ann", bring: bytes }).then(() => "in", () => "out");
      expect(await first).toBe("out");
      const { bytes: more } = await heavy(200_000), ann = await join("Ann", code, { ...make2, id: "ann", bring: more });
      expect(ann.world.hash()).toBe(solo.hash());
    } finally { line.close(); }
  }, 300_000);

  it("is given up when nothing more of it comes, but not while it is on its way, and begins anew once the line is back", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { solo, bytes } = await heavy(), code = Bot.code(), db = new FakeDatabase();
    await start(db);
    const line = await Line.open(host!.url);
    try {
      line.breakAt = { up: 1_000_000, after: 1100, ms: 2500 };
      const why = Bot.join(line.url, "Ann", code, { ...make("journey"), bring: bytes }).then((ann) => { bots.push(ann); return "in"; }, (e: { why?: string }) => e.why);
      await until("the cut partway through", () => line.breakAt === null && (WorldRoom.open.get(code)?.["brought"]?.got ?? 0) > 0);
      const room = WorldRoom.open.get(code)!, partial = room["brought"]!;
      expect(partial.got).toBeLessThan(bytes.length);
      // Use the production timeout. Age the room and then its last slice separately, without racing the first
      // upload against a one-second timer on a busy machine. The cut and the return still use real sockets.
      room["startedAt"] -= TUNING.bringMs * 2;
      room["step"]();
      expect(room.phase).toBe("waiting");
      partial.at -= TUNING.bringMs + 1;
      room["step"]();
      expect(room.phase).toBe("closing");
      await until("the world to be gone", () => db.table("worlds").size === 0);
      expect(await why).toBe("in");
      expect(bots.at(-1)!.world.hash()).toBe(solo.hash());
      expect(bots.at(-1)!.sim.player.slots[0]).toEqual({ item: "poppy", count: 7 });
      expect(WorldRoom.open.get(code)).not.toBe(room); expect(db.table("worlds").size).toBe(1);
      expect(host!.log.some((l) => l.includes("upload_failed"))).toBe(true);
    } finally { line.close(); }
  }, 300_000);
});
/** A solo world that takes several slices to send. */
async function heavy(more = 0): Promise<{ solo: World; bytes: Uint8Array }> {
  const { Sim } = await import("../src/sim"), { soloBytes } = await import("../src/net");
  const solo = new World(42); solo.load(solo.spawn.x, solo.spawn.z, 2);
  const sim = new Sim({ world: solo, spawn: solo.spawn, waylamps: solo.waylamps, mode: "journey" }), s = solo.spawn;
  for (let i = 0; i < 40; i++) solo.setBlock(Math.floor(s.x) + 3 + i % 20, Math.floor(s.y) + Math.floor(i / 20), Math.floor(s.z) + 3, BLOCK.stone_bricks);
  sim.player.slots[0] = { item: "poppy", count: 7 };
  return { solo, bytes: soloBytes(solo, { ...sim.snapshot(), padding: "x".repeat(1_400_000 + more) } as ReturnType<Sim["snapshot"]>) };
}

describe("a shared world on land of another shape", () => {
  /** Builds a world and lets it go, then puts it back into the shape an older or newer server left it in. */
  const left = async (db: FakeDatabase, change: (row: Record<string, unknown>) => void) => {
    const code = Bot.code();
    await start(db);
    const ann = await join("Ann", code, { ...make("workshop"), id: "ann" });
    await build(ann, "stone_bricks");
    await leave(ann);
    await until("the room to end", () => !here(code));
    await host!.stop();
    change(db.table("worlds").get(code)!);
    return code;
  };
  /** Everything that is stored, without the time of the last knock. */
  const stored = (db: FakeDatabase) => JSON.stringify([...db.rows].map(([name, t]) => [name, [...t.values()].map(({ touched: _t, ...d }) => d)]));

  it.each([
    ["older land", (row: Record<string, unknown>) => { row.gen = GENERATOR_VERSION - 1; }, "old_land"],
    ["an older layout", (row: Record<string, unknown>) => { row.gen = GENERATOR_VERSION - 1; delete row.parts; }, "old_land"],
    ["a later layout", (row: Record<string, unknown>) => { row.parts = `{"layout":2,${String(row.parts).slice(1)}`; }, "old_land"],
    // A newer server made it, so this one is the old one, and a reload brings the newer game.
    ["newer items", (row: Record<string, unknown>) => { row.parts = JSON.stringify({ ...JSON.parse(String(row.parts)), edition: 999 }); }, "version_mismatch"],
    ["a different item table", (row: Record<string, unknown>) => { row.parts = JSON.stringify({ ...JSON.parse(String(row.parts)), content: -1 }); }, "version_mismatch"],
    ["newer land", (row: Record<string, unknown>) => { row.gen = GENERATOR_VERSION + 1; }, "version_mismatch"],
  ])("%s stays shut, says so, and is not touched", async (_name, change, why) => {
    const db = new FakeDatabase(), code = await left(db, change), before = stored(db);
    await start(db, { saveEveryMs: 200 });
    for (const more of [{}, make("workshop")]) await expect(Bot.join(host!.url, "Ann", code, { ...more, id: "ann" })).rejects.toMatchObject({ why });
    await sleep(500);
    expect(here(code)).toBeUndefined();
    expect(stored(db), "nothing is written, and nobody holds it").toBe(before);
  }, 300_000);

  it("does not take one of the places its owner has for worlds", async () => {
    const db = new FakeDatabase(), s = new MongoStore(db), info = (code: string, gen: number) => ({ code, owner: "1", name: "W", seed: 1, gen, mode: "journey" as const });
    for (let i = 0; i < WORLDS_EACH; i++) expect(await s.create(info(`OLD${i}`, GENERATOR_VERSION - 1), "e", "r")).toBe("ok");
    for (let i = 0; i < WORLDS_EACH; i++) expect(await s.create(info(`NEW${i}`, GENERATOR_VERSION), "e", "r"), `place ${i}`).toBe("ok");
    expect(await s.create(info("MORE", GENERATOR_VERSION), "e", "r")).toBe("too_many");
    expect(await s.owned("1", GENERATOR_VERSION), "only gates that open are named").toEqual(Array.from({ length: WORLDS_EACH }, (_, i) => `NEW${i}`));
  });
});

describe("a solo world that cannot be read", () => {
  it("is refused with a reason and leaves nothing behind", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const db = new FakeDatabase();
    await start(db);
    await expect(Bot.join(host!.url, "Ann", Bot.code(), { ...make("journey"), bring: new Uint8Array(500).fill(7) })).rejects.toMatchObject({ why: "bad_upload" });
    expect(db.table("worlds").size).toBe(0);
    await expect(Bot.join(host!.url, "Ann", Bot.code(), { ...make("journey"), bring: new Uint8Array(4 * 2 ** 20) })).rejects.toMatchObject({ why: "bad_request" });
  }, 300_000);
});

describe("the lamp under the camp", () => {
  /** A shared world whose four Waylamps above ground burn, with makers at the given heights in the middle of the camp. */
  const ring = (...heights: ((deep: number, camp: number) => number)[]) => {
    const sim = new SharedSim(new Land(42), "journey"), d = sim.land.deep;
    sim.lively = false;
    for (const w of sim.waylamps) w.state = "lit";
    for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) sim.land.ground(d.x + x * 16, d.z + z * 16);
    const makers = heights.map((h, i) => {
      const m = new Member(i, String(i + 1), `M${i}`, sim.newMaker({ x: d.x + 3.5, y: 0, z: d.z + 0.5 }));
      m.maker.y = m.maker.peak = h(d.y, d.plate.y); m.present = true; sim.members.add(m);
      return m;
    });
    for (let i = 0; i < 12; i++) sim.advance();
    return { sim, d, makers };
  };
  /** The same world in the next room. */
  const again = (sim: SharedSim) => {
    const next = new SharedSim(new Land(42), "journey");
    restoreWorld(next, { code: "AAAA", owner: "1", name: "W", seed: 42, gen: 1, mode: "journey", epoch: "e", rev: 1, state: JSON.parse(JSON.stringify(stateOf(sim))), regions: [] });
    return next;
  };

  it("stays paid for, and remembers its road and its hall, when everybody goes home", () => {
    const { sim } = ring((_, camp) => camp + 1), lamp = deepLamp(sim)!;
    expect(lamp).toBeDefined();
    Object.assign(lamp, { sparked: true, state: "awake", met: true }); sim.waylamps[1].road = 5;
    const next = again(sim), kept = next.allLamps.filter((w) => w.index === DEEP);
    // Nobody is there to fight the storm when a room opens, but another try costs nothing.
    expect(kept).toEqual([expect.objectContaining({ x: lamp.x, y: lamp.y, z: lamp.z, braziers: lamp.braziers, sparked: true, state: "dark", met: true })]);
    expect(next.waylamps[1].road).toBe(5);
    expect(next.sites().map((s) => s.index)).toEqual([0, 1, 2, 3, DEEP]);
    for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) next.land.ground(lamp.x + x * 16, lamp.z + z * 16);
    const m = new Member(0, "1", "Ann", next.newMaker({ x: lamp.x + 3.5, y: 0, z: lamp.z + 0.5 })); m.present = true; next.members.add(m);
    for (let i = 0; i < 12; i++) next.advance();
    expect(next.allLamps.length).toBe(5);
  });

  it("keeps the story of every Waylamp, and a world from before that was kept still opens", () => {
    const { sim } = ring((_, camp) => camp + 1), lamp = deepLamp(sim)!, w = sim.waylamps[2], camp = { x: w.x + 9, y: 61, z: w.z, box: [w.x + 10, 61, w.z] as [number, number, number], found: true };
    Object.assign(w, { tired: 3, proud: true, camp }); Object.assign(sim.waylamps[1], { tired: 5, camp: { ...camp, box: null, found: false } }); Object.assign(lamp, { shaken: true, tired: 2, lost: 2 });
    const next = again(sim);
    expect(next.waylamps[2]).toMatchObject({ tired: 3, proud: true, camp }); expect(next.waylamps[1]).toMatchObject({ tired: 5, camp: { box: null, found: false } }); expect(next.waylamps[1].proud).toBeUndefined();
    expect(deepLamp(next)).toMatchObject({ shaken: true, tired: 2, lost: 2 });
    // The same world as an older server wrote it, and one that somebody has meddled with.
    const open = (change: (w: Record<string, unknown>) => void) => {
      const state = JSON.parse(JSON.stringify(stateOf(sim))) as { waylamps: Record<string, unknown>[] }, old = new SharedSim(new Land(42), "journey");
      state.waylamps.forEach(change);
      restoreWorld(old, { code: "AAAA", owner: "1", name: "W", seed: 42, gen: 1, mode: "journey", epoch: "e", rev: 1, state: state as never, regions: [] });
      return old;
    };
    const old = open((l) => { for (const k of ["camp", "tired", "proud", "shaken", "lost", "met", "road", "fresh"]) delete l[k]; });
    expect(old.sites().map((s) => s.state)).toEqual(sim.sites().map((s) => s.state));
    for (const l of old.waylamps) for (const k of ["camp", "tired", "proud", "shaken", "lost"] as const) expect(l[k], k).toBeUndefined();
    for (let i = 0; i < 12; i++) old.advance();
    const odd = open((l) => Object.assign(l, { camp: { x: "1", y: 61, z: 1e9 }, tired: "9", proud: 1, shaken: "yes", lost: "3" }));
    for (const l of odd.waylamps) for (const k of ["camp", "tired", "proud", "shaken", "lost"] as const) expect(l[k], k).toBeUndefined();
  });

  it("is as kind in the next room as it was in the last one, and a fight the end of a room broke off counts as lost", () => {
    const { sim } = ring((_, camp) => camp + 1), lamp = deepLamp(sim)!, next = (now: object): unknown[] => { delete lamp.lost; delete lamp.tried; Object.assign(lamp, now); const l = deepLamp(again(sim))!; return [l.state, l.lost, mercy(l)]; };
    lamp.tired = 60;
    for (const lost of [1, 3]) expect(next({ lost })).toEqual(["dark", lost, mercy({ ...lamp, lost })]);
    expect(next({ lost: 3 })[2]).toMatchObject({ need: 0.5 });
    expect(next({ state: "awake", tried: true, lost: 1 })).toEqual(["dark", 2, mercy({ ...lamp, lost: 2 })]);
    // Somebody had only just woken it and lit nothing yet.
    expect(next({ state: "awake", tried: false })[1]).toBeUndefined();
    for (const lost of ["3", NaN, 1.5]) expect(next({ state: "dark", lost })[1]).toBeUndefined();
    expect(next({ lost: 1e9 })[1]).toBe(99);
  });

  it("is not taken from a state that claims it before the ring is whole", () => {
    const { sim } = ring((_, camp) => camp + 1);
    deepLamp(sim)!.state = "lit"; sim.waylamps[2].state = "dark";
    expect(deepLamp(again(sim))).toBeUndefined();
  });

  it("keeps its storm for whoever fights below while a friend stands right above", () => {
    const { sim, makers: [up, down] } = ring((_, camp) => camp + 1, (deep) => deep), lamp = deepLamp(sim)!;
    // The one above stands in the very middle, so without height that would be the nearest.
    const hold = () => { Object.assign(up.maker, { x: lamp.x + 0.5, z: lamp.z + 0.5, vigor: 20 }); Object.assign(down.maker, { x: lamp.x + 5.5, y: lamp.y, z: lamp.z + 0.5, vigor: 20, vx: 0, vy: 0, vz: 0 }); };
    hold(); lamp.sparked = true; lamp.state = "awake";
    // Without a maker below, the storm would settle after STORM.leave / 0.15 seconds, about 53.
    // Glow Shot keeps flying below, or the storm would lie down after DEEP_STORM.patience, with the maker still there.
    for (let i = 0; i < 20 * 70; i++) { hold(); if (i % 200 === 0) rouse(sim, lamp); sim.advance(); }
    expect([lamp.state, lamp.away]).toEqual(["awake", 0]);
    expect(sim.creatures.some((c) => c.kind === "dimming" && c.herd === DEEP)).toBe(true);
    for (const [x, y, z] of lamp.braziers) sim.land.setBlock(x, y, z, makeState(WAYLAMP_LIT));
    for (let i = 0; i < 12; i++) { hold(); sim.advance(); }
    expect(lamp.state).toBe("lit");
  });
});

describe("tame creatures", () => {
  const herd = (n: number) => {
    const sim = new SharedSim(new Land(42), "journey"), s = sim.land.spawn;
    for (let i = 0; i < n; i++) { const c = sim.addCreature(i % 3 ? "wolf" : "horse", s.x + i % 20, s.y, s.z + Math.floor(i / 20)); Object.assign(c, { friend: true, trust: 3, herd: i, owner: `maker ${i % 4}` }); sim.addCreature("pig", s.x, s.y, s.z); }
    return sim;
  };
  const known = (sim: SharedSim) => sim.creatures.map((c) => [c.herd, c.kind, c.friend, c.trust, c.x, c.z, c.health, c.owner, c.tint]);
  it("are all there in the next room, however many there are, and wild ones do not take their places", () => {
    const sim = herd(180), state = JSON.parse(JSON.stringify(stateOf(sim))), next = new SharedSim(new Land(42), "journey");
    restoreWorld(next, { code: "AAAA", owner: "1", name: "W", seed: 42, gen: 1, mode: "journey", epoch: "e", rev: 1, state, regions: [] });
    expect(next.creatures.length).toBe(180);
    expect(known(next)).toEqual(known(sim).filter(([, , friend]) => friend));
    expect(JSON.stringify(state.creatures).length / 180).toBeLessThan(200);
  });

  it("come along with a solo world, also from behind a crowd of wild ones, or the world stays at home", async () => {
    const { Sim } = await import("../src/sim"), { soloBytes } = await import("../src/net");
    const solo = new World(42); solo.load(solo.spawn.x, solo.spawn.z, 1);
    const sim = new Sim({ world: solo, spawn: solo.spawn, waylamps: solo.waylamps, mode: "journey" }), s = solo.spawn, into = () => { const next = new SharedSim(new Land(42), "journey"); next.mostTame = 90; return next; };
    for (let i = 0; i < 70; i++) sim.addCreature("pig", s.x, s.y, s.z);
    for (let i = 0; i < 90; i++) Object.assign(sim.addCreature("wolf", s.x, s.y, s.z), { friend: true, trust: 3 });
    const full = into();
    bringWorld(full, soloBytes(solo, sim.snapshot()));
    expect(full.creatures.filter((c) => c.friend).length).toBe(90);
    Object.assign(sim.addCreature("wolf", s.x, s.y, s.z), { friend: true, trust: 3 });
    expect(() => bringWorld(into(), soloBytes(solo, sim.snapshot()))).toThrow("tame");
  });

  it("are no more than a world can keep, and whoever feeds one too many is told", () => {
    const sim = herd(5), p = sim.newMaker(sim.land.spawn), m = new Member(0, "1", "Ann", p), last = sim.addCreature("horse", p.x, p.y, p.z);
    m.present = true; sim.members.add(m); sim.mostTame = 5;
    p.slots[0] = { item: "apple", count: 9 };
    const feed = () => sim.as(m, 1, () => { befriendOrFeed(sim, last, m.maker, "apple"); });
    for (let i = 0; i < 4; i++) feed();
    expect(last.friend).toBe(false); expect(sim.refusedFull).toBe(true); expect(sim.signs).toEqual([]);
    sim.mostTame = 6; sim.refusedFull = false; feed();
    expect(last.friend).toBe(true); expect(sim.refusedFull).toBe(false);
  });
});

describe("MongoStore", () => {
  const info = (code: string, owner = "ann") => ({ code, owner, name: "W", seed: 1, gen: 1, mode: "journey" as const });
  const state = { tick: 3, dayTick: 3, days: 0, rng: 1, nextId: 100, editHash: 5, waylamps: [], creatures: [], drops: [], wet: [], loose: [], dying: [], grows: [], kegs: [] };
  const batch = (n: number, bytes = 10) => ({ epoch: "e", rev: n, state, regions: [{ key: "0,0", edits: new Uint8Array(bytes).fill(n), boxes: "" }], members: [] });

  const kept = { lost: false, full: false }, full = { lost: false, full: true }, lost = { lost: true, full: false };

  it("lets one room at a time write a world, and frees it when that room dies", async () => {
    let now = 1000;
    const s = new MongoStore(new FakeDatabase(), undefined, () => now);
    expect(await s.create(info("AAAA"), "e", "one")).toBe("ok");
    expect(await s.create(info("AAAA", "bo"), "e", "two")).toBe("taken");
    expect(await s.open("AAAA", "two")).toEqual({ ok: false, why: "busy" });
    expect(await s.save("AAAA", "two", batch(1))).toEqual(lost);
    expect(await s.save("AAAA", "one", batch(2))).toEqual(kept);
    now += LEASE_MS + 1;
    const got = await s.open("AAAA", "two");
    expect(got.ok && got.world.rev).toBe(2);
    expect(got.ok && got.world.regions[0].edits).toEqual(new Uint8Array(10).fill(2));
    expect(await s.save("AAAA", "one", batch(3))).toEqual(lost);
    expect(await s.open("BBBB", "two")).toEqual({ ok: false, why: "missing" });
  });

  it("stops new worlds early, says late that the others may not grow, and writes every save it is given", async () => {
    let now = 0;
    const db = new FakeDatabase(), s = new MongoStore(db, { soft: 5_000, hard: 10_000, world: 4_000 }, () => now);
    await s.create(info("AAAA"), "e", "r");
    const stored = async () => { const got = await s.open("AAAA", "r"); return got.ok && [got.full, got.world.rev, got.world.regions.map((r) => r.edits.length).join()]; };
    expect(await s.save("AAAA", "r", batch(1, 5_000))).toEqual(full);
    expect(await stored()).toEqual([true, 1, "5000"]);
    expect(await s.save("AAAA", "r", batch(1, 1_000))).toEqual(kept);
    db.ballast = 6_000; now += 61_000;
    expect(await s.create(info("CCCC", "bo"), "e", "r")).toBe("full");
    expect(await s.save("AAAA", "r", batch(2, 1_500))).toEqual(kept);
    db.ballast = 20_000; now += 61_000;
    expect(await s.save("AAAA", "r", batch(3, 1_600))).toEqual(full);
    expect(await stored()).toEqual([true, 3, "1600"]);
    expect(await s.save("AAAA", "r", batch(4, 0))).toEqual(full);              // the database is full, not this world
    expect(db.table("world_regions").size).toBe(0);
    db.ballast = 0; now += 61_000;
    expect(await s.save("AAAA", "r", batch(5, 1_600))).toEqual(kept);
  });

  it("rewrites only the squares that changed", async () => {
    const db = new FakeDatabase(), s = new MongoStore(db);
    await s.create(info("AAAA"), "e", "r");
    await s.save("AAAA", "r", { ...batch(1), regions: [0, 1, 2, 3].map((i) => ({ key: `${i},0`, edits: new Uint8Array(100).fill(i + 1), boxes: "" })) });
    db.writes = 0;
    await s.save("AAAA", "r", { ...batch(2), regions: [{ key: "2,0", edits: new Uint8Array(100).fill(9), boxes: "" }] });
    expect(db.writes).toBe(4);   // the reservation, one square, the world itself, and the old version of the square goes
    expect(db.table("world_regions").size).toBe(4);
    await s.remove("AAAA", "r");
    expect(["worlds", "world_regions", "world_members"].map((t) => db.table(t).size)).toEqual([0, 0, 0]);
  });
});
