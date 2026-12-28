/**
 * A world that has no room to grow, because the database is full or the world itself is as large as one may be. Whatever
 * somebody carries, puts into a chest or builds is in one place before and in one place after everybody has gone home.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import "../server/testing/quiet";
import { SLOT, CHEST, makeState, stateId, stateVariant } from "../src/contract";
import { BLOCK, blockDef } from "../src/content/blocks";
import { NO_INPUT, type Slots } from "../src/sim";
import { decodeEdits } from "../src/world";
import { Rng } from "../src/sim/num";
import { V_DOOR_TOP, WAYLAMP_LIT, isDimmed, isLamp, setDimmed } from "../src/sim/variants";
import { restoreWorld } from "../server/keeping";
import { Land } from "../server/land";
import { Member, loadMember } from "../server/member";
import { WorldRoom } from "../server/room";
import { SharedSim } from "../server/shared-sim";
import { MongoStore, QUOTA, type Quota } from "../server/store/mongo";
import { FakeDatabase } from "../server/testing/fake-mongo";
import { numberFor } from "../server/testing/sign-in.mjs";
import { Bot, sleep, until } from "../server/testing/bots";
import { openBox } from "../server/testing/hall";
import { openHost, type Host } from "../server/testing/host";
import { Vault } from "../server/vault";

let host: Host | null = null;
const bots: Bot[] = [];
type JoinArgs = Parameters<typeof Bot.join> extends [string, ...infer R] ? R : never;
const join = async (...a: JoinArgs): Promise<Bot> => { const b = await Bot.join(host!.url, ...a); bots.push(b); return b; };
const leave = async (...list: Bot[]) => { for (const b of list) { await b.leave(); const i = bots.indexOf(b); if (i >= 0) bots.splice(i, 1); } };
afterEach(async () => { await leave(...bots.slice()); await host?.stop(); host = null; vi.restoreAllMocks(); });

const here = (code: string) => WorldRoom.open.get(code)!;
const memberOf = (code: string, id: string) => [...here(code).sim.members].find((m) => m.userId === String(numberFor(id)))!;
const sum = (slots: Slots | undefined, item: string) => (slots ?? []).reduce((n, s) => n + (s?.item === item ? s.count : 0), 0);
const STILL = { primary: false, secondary: false };
/** The two ways to run out of room. */
const FULL: [string, Partial<Quota>][] = [["the world is as large as one may be", { world: 1 }], ["the database is over its limit", { hard: -1 }]];

/** Ann on a stone floor high above the land, with a chest in front of her and nothing else about. */
async function stage(quota: Quota, saveEveryMs = 250) {
  const code = Bot.code(), db = new FakeDatabase(), told: string[] = [], floor = 90;
  host = await openHost(0, async () => new MongoStore(db, quota), { saveEveryMs });
  const ann = await join("Ann", code, { create: { seed: 42, mode: "journey", name: "Full" }, id: "ann" }), sim = here(code).sim, m = memberOf(code, "ann");
  ann.play.on("notice", (n) => told.push(n.kind));
  sim.lively = false; sim.creatures = []; sim.dayTick = 3000;
  for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) sim.land.setBlock(x, floor, z, makeState(BLOCK.stone_bricks));
  sim.land.setBlock(0, floor + 1, -2, makeState(BLOCK.chest));
  const id = `0,${floor + 1},-2`, box = () => here(code).sim.containers.get(id);
  sim.containers.set(id, Array.from({ length: CHEST }, () => null));
  Object.assign(m.maker, { x: 0.5, y: floor + 1, z: 0.5, vx: 0, vy: 0, vz: 0, peak: floor + 1, home: { x: 0.5, y: floor + 1, z: 0.5 } }); m.moved++;
  await until("Ann on the stage", () => Math.abs(ann.sim.player.y - floor - 1) < 0.01 && ann.world.edits.size === sim.land.edits.size);
  await here(code)["save"]();
  /** Everybody goes home, the room ends, and Ann comes back to what was stored. */
  const again = async (): Promise<Bot> => {
    await leave(ann);
    await until("the room to end", () => !here(code));
    return join("Ann", code, { id: "ann" });
  };
  return { code, db, told, floor, ann, sim, m, id, box, again };
}
const has = (b: Bot, item: string) => sum(b.sim.player.slots, item);

for (const [name, limit] of FULL) describe(`when ${name}`, () => {
  it("a chest takes nothing more, the player is told, and what they hold stays in their pack", async () => {
    const quota = { ...QUOTA }, s = await stage(quota), { ann, told, code } = s;
    s.m.maker.slots[0] = { item: "diamond", count: 40 }; s.box()![1] = { item: "poppy", count: 7 };
    await until("the slats", () => has(ann, "diamond") === 40);
    Object.assign(quota, limit);
    await until("the warning", () => told.includes("world_full"));
    ann.hold({ yaw: 0, pitch: -0.5, secondary: true });                       // opens the chest
    await until("the chest to open", () => sum(ann.sim.hud().container ?? undefined, "poppy") === 7);
    ann.hold(STILL);
    ann.commands.push({ type: "moveStack", from: 0, to: SLOT.box + 3, count: 40 });
    await sleep(600);
    // The room and the player's own screen say the same.
    expect([sum(s.m.maker.slots, "diamond"), sum(s.box(), "diamond")]).toEqual([40, 0]);
    expect([has(ann, "diamond"), sum(ann.sim.hud().container ?? undefined, "diamond")]).toEqual([40, 0]);
    const back = await s.again();
    expect([has(back, "diamond"), sum(here(code).sim.containers.get(s.id), "diamond")]).toEqual([40, 0]);
  }, 300_000);

  it("what is taken out of a chest is gone from it afterwards", async () => {
    const quota = { ...QUOTA }, s = await stage(quota), { ann, told, code } = s;
    s.box()![0] = { item: "diamond", count: 40 }; s.box()![1] = { item: "poppy", count: 7 };
    await here(code)["save"]();
    Object.assign(quota, limit);
    await until("the warning", () => told.includes("world_full"));
    await openBox(here(code), ann, 0, s.floor + 1, -2);
    ann.commands.push({ type: "moveStack", from: SLOT.box, to: 5, count: 40 });
    await until("the slats", () => sum(s.m.maker.slots, "diamond") === 40);
    const back = await s.again();
    expect([has(back, "diamond"), sum(here(code).sim.containers.get(s.id), "diamond"), sum(here(code).sim.containers.get(s.id), "poppy")]).toEqual([40, 0, 7]);
  }, 300_000);

  it("nothing can be built, what stands can be taken down, and no brick is lost or doubled", async () => {
    const quota = { ...QUOTA }, s = await stage(quota), { ann, told, code, floor } = s;
    const bricks = (b: Bot) => has(b, "sandstone") + here(code).sim.land.edits.list().filter((e) => e.state % 1024 === BLOCK.sandstone).length + here(code).sim.drops.reduce((n, d) => n + (d.item === "sandstone" ? d.count : 0), 0);
    s.m.maker.slots[0] = { item: "sandstone", count: 12 }; s.m.maker.slots[1] = { item: "diamond_pickaxe", count: 1 };
    await until("the tiles", () => has(ann, "sandstone") === 12);
    // Press after press: a held button lays one block and then draws a row toward where she looks.
    let yaw = 0, n = 0;
    ann.plan = () => ann.hold({ slot: 0, yaw: (yaw += 0.03), pitch: -0.9, secondary: n++ % 16 < 8 });
    await until("some building", () => sum(s.m.maker.slots, "sandstone") <= 9);
    // From now on there is no room, and the next save finds a square that has grown since the last one.
    Object.assign(quota, limit);
    await until("the warning", () => told.includes("world_full"));
    const left = sum(s.m.maker.slots, "sandstone"), cells = s.sim.land.edits.size;
    expect(left).toBeGreaterThan(0);
    await sleep(1200);
    expect([sum(s.m.maker.slots, "sandstone"), s.sim.land.edits.size]).toEqual([left, cells]);
    ann.plan = null; ann.hold(STILL);
    await until("the guesses to be put right", () => ann.sim.ledger.guessing === 0 && has(ann, "sandstone") === left);
    // Taking one down again is no growth.
    const tile = s.sim.land.edits.list().find((e) => e.state % 1024 === BLOCK.sandstone)!, at = { x: tile.cx * 16 + (tile.index & 15), y: tile.index >> 8, z: tile.cz * 16 + ((tile.index >> 4) & 15) };
    const dx = at.x + 0.5 - s.m.maker.x, dy = at.y + 0.5 - (s.m.maker.y + 1.58), dz = at.z + 0.5 - s.m.maker.z;
    ann.hold({ slot: 1, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), primary: true });
    await until("one tile to come down", () => s.sim.land.get(at.x, at.y, at.z) !== BLOCK.sandstone);
    ann.hold(STILL);
    expect(bricks(ann)).toBe(12);
    const now = { cells: s.sim.land.edits.size, pack: sum(s.m.maker.slots, "sandstone") }, back = await s.again();
    expect(bricks(back)).toBe(12);
    expect(here(code).sim.land.edits.size).toBe(now.cells);
    expect(has(back, "sandstone")).toBeGreaterThanOrEqual(now.pack);
    expect(here(code).sim.land.get(0, floor, 0)).toBe(makeState(BLOCK.stone_bricks));
  }, 300_000);
});

describe("a world without room", () => {
  it("keeps the same notice while someone repeatedly places and removes the last available block", async () => {
    const s = await stage({ ...QUOTA }, 60_000), room = here(s.code), { land } = s.sim;
    const told: string[] = [];
    s.ann.play.on("notice", (n) => told.push(n.kind));
    const y = s.floor + 4, before = land.get(0, y, 0);
    land.limit = land.edits.size + 1;
    for (let i = 0; i < 5; i++) {
      for (const state of [makeState(BLOCK.stone_bricks), before]) {
        const start = room["steps"];
        land.setBlock(0, y, 0, state);
        expect(land.full).toBe(state !== before);
        await until("at least one simulation step", () => room["steps"] > start);
      }
    }
    await until("the all-clear", () => told.includes("room_again"));
    expect(told).toEqual(["world_full", "room_again"]);
  }, 30_000);

  it("for one more friend among the creatures says so, and a minute later that there is room to build", async () => {
    const s = await stage({ ...QUOTA }, 60_000), room = here(s.code), told: string[] = [];
    s.ann.play.on("notice", (n) => told.push(n.kind));
    room.sim.refusedFull = true;                                             // what befriended() leaves behind
    await until("the word", () => told.length === 1);
    room["clearAfter"] -= 1190;                                               // most of the minute goes by
    await until("the word that takes it back", () => told.length === 2);
    await sleep(300);
    expect(told).toEqual(["world_full", "room_again"]);
  }, 300_000);

  it("keeps what was put away in the moment before the room knew", async () => {
    const quota = { ...QUOTA }, s = await stage(quota, 60_000), { ann, code } = s;
    s.m.maker.slots[0] = { item: "diamond", count: 40 };
    await until("the slats", () => has(ann, "diamond") === 40);
    await openBox(here(code), ann, 0, s.floor + 1, -2);
    quota.world = 1;
    ann.commands.push({ type: "moveStack", from: 0, to: SLOT.box + 3, count: 40 });
    await until("the slats in the chest", () => sum(s.box(), "diamond") === 40);
    const back = await s.again();
    expect([has(back, "diamond"), sum(here(code).sim.containers.get(s.id), "diamond")]).toEqual([0, 40]);
  }, 300_000);

  it("is known from the first step of a new room, and forgotten when there is room again", async () => {
    const quota = { ...QUOTA }, s = await stage(quota), { code } = s;
    s.m.maker.slots[0] = { item: "sandstone", count: 12 };
    await until("the tiles", () => has(s.ann, "sandstone") === 12);
    quota.world = 1;
    const back = await s.again(), told: string[] = [], cells = here(code).sim.land.edits.size;
    expect(back.play.info.full).toBe(true);
    back.play.on("notice", (n) => told.push(n.kind));
    let yaw = 0;
    back.plan = () => back.hold({ slot: 0, yaw: (yaw += 0.03), pitch: -0.9, secondary: true });
    await until("the reason", () => told.includes("world_full"));
    await sleep(500);
    expect(here(code).sim.land.edits.size).toBe(cells);
    quota.world = QUOTA.world;
    await until("the good news", () => told.includes("room_again"));
    expect(back.play.info.full).toBe(false);
    await until("a tile", () => here(code).sim.land.edits.size > cells);
    expect(told).toEqual(["world_full", "room_again"]);
  }, 300_000);

  it("still opens baskets for somebody with a block in hand", async () => {
    const quota = { ...QUOTA, world: 1 }, s = await stage(quota), { ann } = s;
    s.box()![2] = { item: "poppy", count: 7 };
    s.m.maker.slots[0] = { item: "sandstone", count: 12 };
    await until("the tiles", () => has(ann, "sandstone") === 12);
    await until("the room to know", () => s.sim.land.full);
    ann.hold({ slot: 0, yaw: 0, pitch: -0.5, secondary: true });
    await until("the chest and what is in it", () => sum(ann.sim.hud().container ?? undefined, "poppy") === 7);
    ann.hold(STILL);
    expect(sum(s.m.maker.slots, "sandstone")).toBe(12);
  }, 300_000);

  it("gives nothing for fresh ground, which stays, and gives back all that a broken chest held", () => {
    const sim = new SharedSim(new Land(42), "journey"), m = new Member(0, "1", "Ann", sim.newMaker({ x: 0.5, y: 91, z: 0.5 })), p = m.maker;
    sim.lively = false; sim.creatures = []; m.present = true; sim.members.add(m); sim.land.ground(0, 0);
    let top = 120; while (!sim.land.get(3, top, 3)) top--;
    for (const [x, z] of [[2, 3], [3, 3], [4, 3], [3, 4], [2, 4], [4, 4]]) for (let y = top + 1; y < top + 4; y++) if (sim.land.get(x, y, z)) sim.land.setBlock(x, y, z, 0);
    const dig = (steps: number, until: () => boolean) => { for (let i = 0; i < steps && !until(); i++) { sim.play(m, { ...NO_INPUT, slot: 0, pitch: -1.55, primary: true }, [], 0, 0); sim.advance(); } };
    const stand = (y: number) => Object.assign(p, { x: 3.5, y, z: 3.5, vx: 0, vy: 0, vz: 0, peak: y });
    p.slots[0] = { item: "diamond_pickaxe", count: 1 };
    const things = () => JSON.stringify([p.slots.filter((s) => s && s.item !== "diamond_pickaxe"), sim.drops.length]);
    stand(top + 1); sim.land.tight = true;
    const ground = sim.land.get(3, top, 3), before = [things(), sim.land.edits.size];
    dig(400, () => sim.land.get(3, top, 3) !== ground);
    expect([sim.land.get(3, top, 3), things(), sim.land.edits.size]).toEqual([ground, ...before]);
    // Nor does it cost anything: neither the tool nor whoever holds it wears out on ground that stays.
    expect([p.slots[0], p.effort]).toEqual([{ item: "diamond_pickaxe", count: 1 }, 0]);
    expect(sim.refusedFull).toBe(true);
    // The same dig works as soon as there is room, so it was the limit that stopped it.
    sim.land.tight = false;
    dig(400, () => sim.land.get(3, top, 3) !== ground);
    expect(sim.land.get(3, top, 3)).not.toBe(ground);

    const id = `3,${top},3`, slats = () => [p.slots, ...sim.containers.values()].reduce((n, s) => n + sum(s, "diamond"), 0) + sim.drops.reduce((n, d) => n + (d.item === "diamond" ? d.count : 0), 0);
    sim.land.setBlock(3, top, 3, makeState(BLOCK.chest)); sim.containers.set(id, Array.from({ length: CHEST }, (_, i) => (i === 4 ? { item: "diamond", count: 40 } : null)));
    stand(top + 1); sim.land.tight = true;
    dig(400, () => !sim.containers.has(id));
    expect([sim.containers.has(id), slats()]).toEqual([false, 40]);
  });

  it("sets no half door with the last cell that is left, and a whole one with the last two", () => {
    const sim = new SharedSim(new Land(42), "journey"), m = new Member(0, "1", "Ann", sim.newMaker({ x: 0.5, y: 91, z: 0.5 })), p = m.maker;
    sim.lively = false; sim.creatures = []; m.present = true; sim.members.add(m); sim.land.ground(0, 0);
    for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) sim.land.setBlock(x, 90, z, makeState(BLOCK.stone_bricks));
    p.slots[0] = { item: "oak_door", count: 2 };
    const cells = sim.land.edits.size, doors = () => sim.land.edits.list().filter((e) => stateId(e.state) === BLOCK.oak_door).length;
    // The land itself stands still meanwhile: a plant that spreads would take one of the cells.
    const press = () => { for (let i = 0; i < 30; i++) sim.play(m, { ...NO_INPUT, slot: 0, pitch: -0.7, secondary: i === 10 }, [], 0, 0); };
    sim.land.limit = cells + 1;
    press();
    expect([doors(), sum(p.slots, "oak_door"), sim.land.edits.size, sim.refusedFull]).toEqual([0, 2, cells, true]);
    sim.land.limit = cells + 2;
    press();
    expect([doors(), sum(p.slots, "oak_door"), sim.land.edits.size]).toEqual([2, 1, cells + 2]);
  });

  it("grows a whole tree or none", () => {
    for (const kind of ["oak", "birch", "spruce"]) {
      const sim = new SharedSim(new Land(42), "journey"), m = new Member(0, "1", "Ann", sim.newMaker({ x: 0.5, y: 91, z: 8.5 })), tree = () => sim.land.edits.list().filter((e) => /_(log|leaves)$/.test(blockDef(e.state).key)).length;
      sim.lively = false; sim.creatures = []; m.present = true; sim.members.add(m); sim.land.ground(0, 0); sim.dayTick = 3000;
      for (let x = -6; x <= 6; x++) for (let z = -6; z <= 6; z++) sim.land.setBlock(x, 90, z, makeState(BLOCK.dirt));
      const wait = () => { sim.setBlock(0, 91, 0, makeState(BLOCK[`${kind}_sapling`]), 1); sim.planted(0, 91, 0); sim.tick += 60 * 400; for (let i = 0; i < 400; i++) { m.maker.shield = 99; sim.advance(); } };
      sim.land.limit = sim.land.edits.size + 12; wait();
      expect([kind, tree(), blockDef(sim.land.get(0, 91, 0)).key]).toEqual([kind, 0, `${kind}_sapling`]);
      sim.land.limit = Infinity; wait(); expect(tree()).toBeGreaterThan(20);
    }
  });

  it("still lets a Waylamp be lit, and its state and its blocks agree", () => {
    const sim = new SharedSim(new Land(42), "journey"), w = sim.waylamps[0];
    sim.lively = false; sim.land.tight = true;
    const m = new Member(0, "1", "Ann", sim.newMaker({ x: w.x + 3.5, y: w.y + 1, z: w.z + 0.5 }));
    m.present = true; sim.members.add(m);
    for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) sim.land.ground(w.x + x * 16, w.z + z * 16);
    sim.advance();
    expect(w.raised && w.braziers.length === 4 && w.braziers.every(([x, y, z]) => isLamp(sim.land.get(x, y, z)))).toBe(true);
    w.state = "awake"; w.sparked = true;
    for (const [x, y, z] of w.braziers) sim.setBlock(x, y, z, setDimmed(sim.land.get(x, y, z), false), m.id);
    expect(w.braziers.some(([x, y, z]) => isDimmed(sim.land.get(x, y, z)))).toBe(false);
    sim.advance();
    expect([w.state, sim.land.get(w.x, w.y, w.z) % 1024]).toEqual(["lit", WAYLAMP_LIT]);
  });
});

describe("a long evening with the limit coming and going", () => {
  const info = { code: "AAAA", owner: "1", name: "W", seed: 42, gen: 1, mode: "journey" as const };
  const ITEMS = ["diamond", "sandstone", "torch", "oak_door"], FLOOR = 90;
  /** Cells that are this item set down. A door stands in two cells and counts once. */
  const standing = (sim: SharedSim, item: string) => sim.land.edits.list().filter((e) => stateId(e.state) === BLOCK[item] && !(item === "oak_door" && stateVariant(e.state) & V_DOOR_TOP)).length;
  /** Everything that counts as this item, wherever it is: packs, baskets, the ground, and the land. */
  const total = (sim: SharedSim, packs: Slots[], item: string): number =>
    [...packs, ...sim.containers.values()].reduce((n, s) => n + sum(s, item), 0) + sim.drops.reduce((n, d) => n + (d.item === item ? d.count : 0), 0) + standing(sim, item);

  it("never loses or doubles anything, whoever goes home when", async () => {
    let now = 0, refused = 0, fullSaves = 0, moved = 0;
    const built = new Map<string, number>();
    for (let round = 0; round < 6; round++) {
      const r = new Rng(900 + round), db = new FakeDatabase(), quota = { ...QUOTA }, store = new MongoStore(db, quota, () => now);
      await store.create(info, "e", "r0");
      let sim = new SharedSim(new Land(42), "journey"), makers: Member[] = [];
      let rev = 0;
      const dress = () => { sim.lively = false; sim.creatures = []; };
      dress();
      // The floor spans two stored squares, x below and above zero, with a chest in each.
      sim.land.ground(0, 0);
      for (let x = -5; x <= 5; x++) for (let z = -5; z <= 5; z++) sim.land.setBlock(x, FLOOR, z, makeState(BLOCK.stone_bricks));
      const baskets = [[-3, 3], [3, -3]].map(([x, z]) => { sim.land.setBlock(x, FLOOR + 1, z, makeState(BLOCK.chest)); sim.containers.set(`${x},${FLOOR + 1},${z}`, Array.from({ length: CHEST }, () => null)); return `${x},${FLOOR + 1},${z}`; });
      const come = async (userId: string, seat: number): Promise<Member> => {
        const kept = await vault.recall(userId), at = { x: seat * 2 - 0.5, y: FLOOR + 1, z: 0.5 }, m = loadMember(seat, userId, `M${seat}`, at, kept);
        sim.land.ground(m.maker.x, m.maker.z); m.present = true; m.maker.home = at;
        sim.members.add(m);
        return m;
      };
      const open = (room: string) => new Vault(store, "AAAA", room, sim, () => ({ epoch: "e", rev, members: [...sim.members], door: { shut: "", out: [], inside: [] } }));
      let vault = open("r0");
      vault.touchedAll();
      makers = [await come("1", 0), await come("2", 1)];
      makers[0].maker.slots[0] = { item: "diamond", count: 40 }; makers[0].maker.slots[1] = { item: "sandstone", count: 30 };
      makers[1].maker.slots[0] = { item: "sandstone", count: 30 }; makers[1].maker.slots[2] = { item: "diamond_pickaxe", count: 1 };
      makers[0].maker.slots[2] = { item: "torch", count: 20 }; makers[1].maker.slots[1] = { item: "oak_door", count: 9 };
      const want = ITEMS.map((i) => total(sim, makers.map((m) => m.maker.slots), i));
      expect(want).toEqual([40, 60, 20, 9]);

      for (let evening = 0; evening < 5; evening++) {
        for (let step = 0; step < 160; step++) {
          if (r.chance(0.02)) { quota.world = r.chance(0.5) ? 1 : QUOTA.world; quota.hard = r.chance(0.3) ? -1 : QUOTA.hard; }
          for (const m of makers) {
            const p = m.maker, slot = r.int(0, 8), act = r.int(0, 9), id = baskets[r.int(0, 1)], before = JSON.stringify([p.slots, [...sim.containers.values()]]);
            const at = (inPack: boolean) => (inPack ? r.int(0, 8) : SLOT.box + r.int(0, 5));
            const commands = act < 5 ? [{ type: "moveStack" as const, from: at(act < 3), to: at(act >= 3), count: r.int(1, 40) }] : act === 5 ? [{ type: "dropStack" as const, slot: r.int(0, 8), count: r.int(1, 9) }] : [];
            const input = { ...NO_INPUT, slot, yaw: r.range(-3, 3), pitch: r.range(-1.3, -0.4), primary: act === 6 || act === 7, secondary: act >= 8, moveZ: r.chance(0.3) ? 1 : 0 };
            for (let i = 0; i < 3; i++) sim.play(m, input, i ? [] : commands, i, 0);
            if (commands.length && JSON.stringify([p.slots, [...sim.containers.values()]]) !== before) moved++;
            if (p.y < FLOOR - 1) Object.assign(p, { x: 0.5, y: FLOOR + 2, z: 0.5, vx: 0, vy: 0, vz: 0, peak: FLOOR + 2 });
          }
          sim.advance();
          for (const d of sim.drops) if (d.y < FLOOR - 1) Object.assign(d, { x: 0.5, y: FLOOR + 2, z: 0.5, vx: 0, vy: 0, vz: 0 });
          const cells = sim.land.take();
          if (cells.length) { rev++; vault.touched(cells); }
          if (step % 40 === 39) for (const i of ITEMS) built.set(i, Math.max(built.get(i) ?? 0, standing(sim, i)));
          if (sim.refusedFull) { refused++; sim.refusedFull = false; }
          if (step % 20 === 19) { await vault.save(); now += 20_000; if (sim.land.tight) fullSaves++; }
        }
        // One goes home first, the other a little later; then the next room opens from what is stored.
        expect(ITEMS.map((i) => total(sim, makers.map((m) => m.maker.slots), i))).toEqual(want);
        const [first, last] = r.chance(0.5) ? makers : [...makers].reverse();
        vault.leaves(first); sim.members.delete(first); void vault.save();
        for (let i = 0; i < 9; i++) { sim.play(last, { ...NO_INPUT, slot: 1, yaw: r.range(-3, 3), pitch: -0.8, secondary: true }, [], 0, 0); sim.advance(); const cells = sim.land.take(); if (cells.length) { rev++; vault.touched(cells); } }
        vault.leaves(last); sim.members.delete(last); await vault.save();
        await vault.release();

        const got = await store.open("AAAA", `r${evening + 1}`);
        if (!got.ok) throw new Error(got.why);
        sim = new SharedSim(new Land(42), "journey"); restoreWorld(sim, got.world); sim.land.tight = got.full; dress(); rev = got.world.rev;
        sim.land.ground(0, 0);
        vault = open(`r${evening + 1}`);
        makers = [await come("1", 0), await come("2", 1)];
        expect(ITEMS.map((i) => total(sim, makers.map((m) => m.maker.slots), i))).toEqual(want);
      }
      // What is stored can be read by itself as well.
      for (const row of db.table("world_regions").values()) decodeEdits(new Uint8Array((row.edits as { buffer: Uint8Array }).buffer));
    }
    console.log(`long evening: ${moved} moves, ${fullSaves} saves without room, refused in ${refused} steps, most standing at once ${JSON.stringify([...built])}`);
    for (const i of ITEMS.slice(1)) expect(built.get(i)).toBeGreaterThan(0);
    expect(Math.min(moved, fullSaves, refused)).toBeGreaterThan(20);
  }, 300_000);
});
