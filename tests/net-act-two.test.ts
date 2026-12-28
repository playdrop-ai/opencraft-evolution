/**
 * The second act with friends: three makers in a real room, one of whom comes late and one of whom goes and comes back.
 * Everybody has the same guide, the same story, the same words and the same moments as somebody alone, and the same world
 * after it was saved and loaded again.
 */
import { afterEach, expect, it, vi } from "vitest";
import "../server/testing/quiet";
import { makeState } from "../src/contract";
import { almanac, titleOf } from "../src/sim/almanac";
import { guideView } from "../src/sim/guide";
import { DEEP, deepLamp, goldFlames } from "../src/sim/ring";
import { WAYLAMP_LIT, isDimmed } from "../src/sim/variants";
import { MongoStore } from "../server/store/mongo";
import { WorldRoom } from "../server/room";
import { worldHash } from "../src/world/world";
import { FakeDatabase } from "../server/testing/fake-mongo";
import { Bot, sleep, until } from "../server/testing/bots";
import { Ear, fighter, goBelow, memberOf, put } from "../server/testing/hall";
import { openHost, type Host } from "../server/testing/host";

let host: Host | null = null;
const bots: Bot[] = [], ears: Ear[] = [];
afterEach(async () => { ears.splice(0).forEach((e) => e.stop()); await Promise.all(bots.splice(0).map((b) => b.leave())); await host?.stop(); host = null; vi.restoreAllMocks(); });

/** Waits until both are the same. News reaches each player with a message of their own, and on a busy machine one may come much later. */
async function same(what: string, one: () => unknown, other: () => unknown, ms = 8000): Promise<void> {
  let why: unknown;
  await until(what, () => { try { expect(one(), what).toEqual(other()); return true; } catch (e) { why = e; return false; } }, ms).catch(() => { throw why; });
}
/** What a client knows of the story, without what only counts down or only holds for one visit to the storm. */
const story = (b: Bot) => b.sim.allLamps.map(({ away: _a, vain: _v, fresh: _f, tried: _t, ...w }) => w);
const look = (b: Bot, x: number, y: number, z: number) => { const p = b.sim.player; return { yaw: Math.atan2(p.x - x, p.z - z), pitch: Math.atan2(y - p.y - 1.62, Math.hypot(x - p.x, z - p.z)) }; };
const goal = (b: Bot) => guideView(b.sim)?.id;
/** The line of the guide under whatever is said right now. */
const goalNow = async (b: Bot) => { await until(`${b.name} to have read the line`, () => !goal(b)?.startsWith("say."), 14000); return goal(b); };

it("three friends play it together, one comes late, one leaves and returns, and the world is kept", async () => {
  const db = new FakeDatabase(), code = Bot.code();
  host = await openHost(0, async () => new MongoStore(db));
  const join = async (name: string, more = {}) => { const b = await Bot.join(host!.url, name, code, more), e = new Ear(b); bots.push(b); ears.push(e); return { b, e }; };
  const leave = async (b: Bot, e: Ear) => { e.stop(); await b.leave(); bots.splice(bots.indexOf(b), 1); };
  const ann = await join("Ann", { create: { seed: 42, mode: "journey", name: "Act two" } }), bo = await join("Bo");
  let room = WorldRoom.open.get(code)!, sim = room.sim;
  sim.lively = false; sim.dayTick = 3000;

  // Three burn. At the fourth the storm is about, and both stand by when the last brazier catches.
  const last = sim.waylamps[3], pair = [ann, bo];
  for (const w of sim.waylamps.slice(0, 3)) w.state = "lit";
  // Half way along the last trail an old camp stands. Ann wakes its lamp with her own hands while Bo looks on.
  const road = sim.land.roads[3], mid = road[road.length >> 1];
  put(room, memberOf(room, "Ann"), mid.x + 2.5, mid.y, mid.z + 0.5); put(room, memberOf(room, "Bo"), mid.x - 2.5, mid.y, mid.z + 0.5);
  await until("the camp to stand on every screen", () => pair.every(({ b }) => !!b.sim.allLamps[3].camp && b.world.isLoaded(b.sim.allLamps[3].camp.x, b.sim.allLamps[3].camp.z)));
  const camp = last.camp!;
  put(room, memberOf(room, "Ann"), camp.x + 0.5, camp.y, camp.z + 2.4);
  await until("Ann to stand before it", () => Math.hypot(ann.b.sim.player.x - camp.x - 0.5, ann.b.sim.player.z - camp.z - 2.4) < 0.1);
  ann.b.plan = (b) => b.hold({ ...look(b, camp.x + 0.5, camp.y + 0.5, camp.z + 0.5), slot: 8, secondary: true });
  await until("the camp to be awake for both", () => pair.every(({ b, e }) => b.sim.allLamps[3].camp!.found && e.heard("waycamp_lit") === 1 && e.signs("waycampLit").length === 1));
  ann.b.plan = null; ann.b.hold({ secondary: false });
  // Bo saw a friend do it and not the wind, and Ann knows that it was her.
  const caught = (e: Ear) => e.events.filter((x) => x.type === "blockChanged" && x.edit.x === camp.x && x.edit.y === camp.y && x.edit.z === camp.z && !isDimmed(x.edit.state)).map((x) => (x as { by: number }).by);
  await same("Ann's own hand", () => caught(ann.e), () => [ann.b.sim.player.id]); await same("a friend's hand", () => caught(bo.e), () => [ann.b.play.you]);

  put(room, memberOf(room, "Ann"), last.x + 4.5, last.y, last.z + 0.5); put(room, memberOf(room, "Bo"), last.x - 3.5, last.y, last.z + 0.5);
  await until("the site to stand", () => last.raised);
  last.sparked = true; last.state = "awake";
  for (const [x, y, z] of last.braziers) sim.setBlock(x, y, z, makeState(sim.land.get(x, y, z) % 1024), 0);
  await until("the ring to be whole on every screen", () => pair.every(({ b }) => b.sim.allLamps.filter((w) => w.state === "lit").length === 4), 12000);
  // The guide points home, whether the fifth lamp has risen there already or not.
  await until("both to have heard both lines", () => pair.every(({ e }) => e.heard("ring_whole") === 1 && e.heard("proud_last") === 1), 15000);
  for (const { b } of [ann, bo]) {
    expect(await goalNow(b)).toBe("lights_home");
    expect(guideView(b.sim)!.marker).toEqual({ x: sim.land.deep.x + 0.5, y: sim.land.deep.plate.y, z: sim.land.deep.z + 0.5 });
    await same("the proud win", () => b.sim.allLamps[3].proud, () => true);
  }
  // Bo walks there first. Ann, far away, learns of the lamp as well.
  put(room, memberOf(room, "Bo"), sim.land.spawn.x, sim.land.spawn.y, sim.land.spawn.z);
  await until("both to know the fifth lamp", () => pair.every(({ b }) => !!deepLamp(b.sim)), 12000);
  expect(await goalNow(ann.b)).toBe("lights_home");

  // Cleo comes now. She has done nothing yet, and starts where the story stands.
  const cleo = await join("Cleo");
  expect(["lights_home", "glow_arrows"]).toContain(await goalNow(cleo.b));
  await same("the story for Cleo and Ann", () => story(cleo.b), () => story(ann.b));
  expect(cleo.e.lines).toEqual([]);

  const all = [ann, bo, cleo];

  // Down in the hall. The first who stands there meets it for everybody.
  await goBelow(room, all.map((a) => a.b));
  await until("the hall to be met", () => all.every(({ b }) => deepLamp(b.sim)!.met === true));
  for (const [i, { b }] of all.entries()) {
    const p = memberOf(room, b.name).maker;
    p.slots[0] = { item: "bow", count: 1 };
    for (let k = 1; k < 5; k++) p.slots[k] = { item: "glow_arrow", count: 40 };
    if (!i) { p.slots[5] = { item: "wayspark", count: 1 }; p.slots[6] = { item: "umbrite", count: 3 }; }
  }
  await until("the packs", () => all.every(({ b }) => b.sim.player.slots[4]?.item === "glow_arrow"));
  // Ann walks up and touches the lamp with her own hands.
  const w = deepLamp(sim)!;
  put(room, memberOf(room, "Ann"), w.x + 2.6, w.y - 1, w.z + 0.5);
  await until("Ann to stand before the lamp", () => Math.abs(ann.b.sim.player.x - w.x - 2.6) < 0.1);
  ann.b.hold({ ...look(ann.b, w.x + 0.5, w.y + 0.5, w.z + 0.5), slot: 5, secondary: true });
  await until("the storm to wake", () => w.state === "awake");
  ann.b.hold({ secondary: false });
  await until("everybody to be told", () => all.every(({ b, e }) => deepLamp(b.sim)!.state === "awake" && e.heard("deep_wakes") === 1 && e.signs("woken").filter((c) => c.type === "woken" && c.kind === "dimming").length === 1));

  // Whose shot it was each time the storm let one through.
  const wide: string[] = [], say = sim.say.bind(sim);
  sim.say = (id) => { if (id === "shot_through") wide.push(sim["who"]!.name); say(id); };
  // They fight, one of them badly. Bo has to go in the middle of it, and finds the same fight on coming back.
  const nurse = setInterval(() => { for (const m of sim.members) m.maker.health = Math.max(m.maker.health, 16); }, 100);
  try {
    ann.b.plan = fighter({ strike: true, light: true }); bo.b.plan = fighter({ waste: true }); cleo.b.plan = fighter({ strike: true });
    await until("the first flame to turn to gold", () => goldFlames(sim, w) >= 1, 40000);
    await until("all three to hear of it", () => all.every(({ e }) => e.heard("flame_gold") === 1), 10000);
    await until("Bo to hear why nothing happens", () => bo.e.heard("shot_through") > 0, 30000);
    const goals = bo.b.sim.goal;
    await leave(bo.b, bo.e);
    const back = await join("Bo"); all[1] = back;
    await same("the fight goes on", () => deepLamp(back.b.sim)?.state, () => "awake");
    await same("the story for Bo and Ann", () => story(back.b), () => story(ann.b));
    expect(back.b.sim.goal).toBe(goals);
    await until("the lamp to burn", () => w.state === "lit", 90000);
  } finally { clearInterval(nurse); }
  for (const { b } of all) b.plan = null;
  await until("everybody to see it", () => all.every(({ b, e }) => deepLamp(b.sim)!.state === "lit" && e.heard("ring_burns") === 1), 15000);

  // The Well opened in front of everybody: each cell of its lid that fell was told, by nobody's hand.
  const { lid } = sim.land.deep, fell = (e: Ear) => e.events.filter((x) => x.type === "blockChanged" && x.edit.state === 0 && x.by === 0 && x.edit.y >= lid.low && x.edit.y <= lid.high && Math.hypot(x.edit.x - w.x, x.edit.z - w.z) < 3.3).length;
  for (const { b, e } of all) await same(b.name, () => fell(e), () => 111);
  // What concerned everybody was heard by everybody who was there, once. Shots that went through the storm were told to whoever shot them.
  expect(wide).toContain("Bo"); for (const { b, e } of [ann, cleo]) await same(`${b.name} hears of her own shots alone`, () => e.heard("shot_through") > 0, () => wide.includes(b.name));
  const shared = ["waycamp_lit", "ring_whole", "proud_last", "deep_wakes", "flame_gold", "storm_sheds", "ring_burns"];
  await same("what Ann heard", () => ann.e.lines.filter((l) => shared.includes(l)), () => shared);
  await same("what Cleo heard", () => cleo.e.lines.filter((l) => shared.includes(l)), () => shared.slice(3));
  await same("what Bo heard", () => [...bo.e.lines, ...all[1].e.lines].filter((l) => shared.includes(l)), () => shared);
  // Four flames turned to gold, and whoever was there saw each of them once.
  for (const { e } of [ann, cleo]) {
    await same("the golden flames", () => e.signs("flameGold").map((c) => (c as { gold: number }).gold), () => [1, 2, 3, 4]);
    for (const t of ["flameHolds", "stormBreath", "woken"] as const) expect(e.signs(t).length, t).toBeGreaterThan(0);
  }
  // The guide only ever went on, for everybody.
  for (const { b, e } of all) expect(e.goals, b.name).toEqual([...new Set(e.goals)].sort((a, c) => a - c));
  for (const { b } of all) { expect(await goalNow(b)).toBe("free"); await same("the title", () => titleOf(b.sim)?.id, () => "ringkeeper"); }

  // Everybody goes home, the server starts again, and it is all as it was.
  await until("all worlds to agree", () => new Set(all.map(({ b }) => b.world.hash())).size === 1);
  await sleep(3500);
  const before = all.map(({ b }) => ({ story: story(b), goal: b.sim.goal, almanac: almanac(b.sim), stats: { ...b.sim.stats, sailNext: 0 } }));
  for (const { b, e } of all) await leave(b, e);
  await until("the room to end", () => !WorldRoom.open.get(code), 15000);
  // Grass and glowcaps go on growing in every room, so the land is compared as it was at the last tick and before the next one.
  const hash = sim.land.hash(), prepare = WorldRoom.prototype["prepare"]; let brought = "";
  vi.spyOn(WorldRoom.prototype as unknown as { prepare: typeof prepare }, "prepare").mockImplementation(async function (this: WorldRoom, ...a) { await prepare.apply(this, a); brought = this.sim.land.hash(); });
  await host.stop();
  host = await openHost(0, async () => new MongoStore(db));
  const again = [await join("Ann"), await join("Bo"), await join("Cleo")];
  room = WorldRoom.open.get(code)!; sim = room.sim;
  expect(brought, "the land after the restart").toBe(hash);
  for (const [i, { b }] of again.entries()) {
    await same("the land", () => b.world.hash(), () => sim.land.hash());
    await same(b.name, () => ({ story: story(b), goal: b.sim.goal, almanac: almanac(b.sim), stats: { ...b.sim.stats, sailNext: 0 } }), () => before[i]);
    expect(titleOf(b.sim)!.id).toBe("ringkeeper");
  }
  await until("every guest to have the land of the room", () => again.every(({ b }) => b.world.hash() === worldHash(sim.land.seed, sim.land.edits)));
  expect(sim.sites().find((s) => s.index === DEEP)).toMatchObject({ state: "lit", met: true });
  expect(sim.land.get(w.x, w.y, w.z) % 1024).toBe(WAYLAMP_LIT);
}, 300_000);
