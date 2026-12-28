/**
 * What a shared world tells each maker besides the picture: the lines of the game, the small signs, the Waylamps, whose work
 * a change is, and the numbers of the almanac. Each goes to whom it concerns, once, and never faster than a line can carry.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import "../server/testing/quiet";
import { CHEST, makeState } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { almanac, titleOf } from "../src/sim/almanac";
import { shedSparks } from "../src/sim/deep";
import { advanceGuide, guideView } from "../src/sim/guide";
import { deepLamp } from "../src/sim/ring";
import { isSound } from "../src/sim/rescue";
import { newStats, type Stats } from "../src/sim/snapshot";
import { AIR, setDimmed } from "../src/sim/variants";
import { decodeSigns } from "../src/net/signs";
import { DOWN } from "../src/net/messages";
import { countOf } from "../src/sim/inventory";
import { boxesBySquare, regionsToSave, restoreWorld, squareOf } from "../server/keeping";
import { Land } from "../server/land";
import { Member, loadMember, saveMember } from "../server/member";
import { MemoryStore } from "../server/store/memory";
import { WorldRoom } from "../server/room";
import { SharedSim } from "../server/shared-sim";
import { Bot, sleep, until } from "../server/testing/bots";
import { Ear, goBelow, memberOf, put } from "../server/testing/hall";
import { openHost, type Host } from "../server/testing/host";

let host: Host;
const bots: Bot[] = [], ears: Ear[] = [];
beforeAll(async () => { const store = new MemoryStore(100); host = await openHost(0, async () => store); });
afterEach(async () => { ears.splice(0).forEach((e) => e.stop()); await Promise.all(bots.splice(0).map((b) => b.leave())); });
afterAll(async () => { await host.stop(); });

async function party(...names: string[]) {
  const code = Bot.code(), list: { b: Bot; e: Ear }[] = [];
  for (const name of names) { const b = await Bot.join(host.url, name, code, bots.length ? {} : { create: { seed: 42, mode: "journey", name: "Words" } }); bots.push(b); const e = new Ear(b); ears.push(e); list.push({ b, e }); }
  // A bot loads its land with its first turn. What changes before that is put into its land without a word, as for anybody whose hills are not there yet.
  for (const { b } of list) await until(`${b.name} to have land`, () => b.world.isLoaded(b.sim.player.x, b.sim.player.z));
  const room = WorldRoom.open.get(code)!;
  room.sim.lively = false; room.sim.dayTick = 3000;
  return { room, sim: room.sim, code, list };
}
const look = (b: Bot, x: number, y: number, z: number) => { const p = b.sim.player; return { yaw: Math.atan2(p.x - x, p.z - z), pitch: Math.atan2(y - p.y - 1.62, Math.hypot(x - p.x, z - p.z)) }; };
const stands = (b: Bot, x: number, z: number) => until(`${b.name} to stand there`, () => Math.hypot(b.sim.player.x - x, b.sim.player.z - z) < 0.1);

/** A shared world without a line, with makers that stand where they are put. */
function table(...at: { x: number; y: number; z: number }[]) {
  const sim = new SharedSim(new Land(42), "journey");
  sim.lively = false;
  const makers = at.map((p, i) => { const m = new Member(11 + i, String(i), `M${i}`, sim.newMaker(p)); Object.assign(m.maker, p); m.present = true; sim.members.add(m); return m; });
  return { sim, makers };
}
const told = (sim: SharedSim, m: Member) => sim.said.filter((s) => s.to === m).map((s) => s.id);

describe("a line of the game", () => {
  it("goes to whom it concerns, by what it is about", () => {
    const { deep } = new Land(42), hall = { x: deep.x + 4.5, y: deep.y, z: deep.z + 0.5 }, up = { x: deep.x + 4.5, y: deep.plate.y + 1, z: deep.z + 0.5 };
    const { sim, makers: [below, near, above] } = table(hall, { ...hall, x: deep.x - 4.5 }, up);
    for (const w of sim.waylamps) w.state = "lit";
    for (let i = 0; i < 12; i++) { Object.assign(below.maker, hall); Object.assign(near.maker, { ...hall, x: deep.x - 4.5 }); Object.assign(above.maker, up); sim.advance(); }
    sim.said = [];
    // One of them does something, so it is their turn; the storm tears over both, and the ring concerns everybody.
    sim.as(below, below.id, () => { sim.say("storm_sheds"); sim.say("shot_through"); sim.say("ring_burns"); sim.sayNext("proud_deep"); });
    expect(told(sim, below)).toEqual(["storm_sheds", "shot_through", "ring_burns", "proud_deep"]);
    expect(told(sim, near)).toEqual(["storm_sheds", "ring_burns", "proud_deep"]);
    expect(told(sim, above)).toEqual(["ring_burns"]);
    expect(sim.said.filter((s) => s.next).map((s) => s.id)).toEqual(["proud_deep", "proud_deep"]);
    // Whoever wakes the storm once more is told that it has grown kinder, and so is everybody at their side.
    sim.said = []; sim.as(near, near.id, () => { sim.say("deep_again"); });
    expect([told(sim, below), told(sim, near), told(sim, above)]).toEqual([["deep_again"], ["deep_again"], []]);
    // It lies down when nobody has troubled it for a while, and both of them see it go.
    sim.said = []; sim.as(below, below.id, () => { sim.say("deep_rests"); });
    expect([told(sim, below), told(sim, near), told(sim, above)]).toEqual([["deep_rests"], ["deep_rests"], []]);
  });

  it("about a proud win reaches both who stood there, and nobody at the camp", () => {
    const l = new Land(42).waylamps[0], { sim, makers: [one, two, home] } = table({ x: l.x + 4.5, y: l.y, z: l.z + 0.5 }, { x: l.x - 3.5, y: l.y, z: l.z + 0.5 }, new Land(42).spawn), w = sim.waylamps[0];
    for (let i = 0; i < 12; i++) sim.advance();
    expect(w.raised).toBe(true);
    w.sparked = true; w.state = "awake"; sim.said = [];
    for (const [x, y, z] of w.braziers) sim.setBlock(x, y, z, setDimmed(sim.land.get(x, y, z), false), 0);
    for (let i = 0; i < 12; i++) sim.advance();
    expect(w).toMatchObject({ state: "lit", proud: true });
    expect([told(sim, one), told(sim, two), told(sim, home)]).toEqual([["proud_win"], ["proud_win"], []]);
  });

  it("about Glow Shot behind a pillar goes to everybody in the hall who runs short, whoever's turn it is", () => {
    const { deep } = new Land(42), at = (x: number) => ({ x: deep.x + x, y: deep.y, z: deep.z + 0.5 }), { sim, makers: [rich, poor] } = table(at(4.5), at(-4.5));
    for (const w of sim.waylamps) w.state = "lit";
    rich.maker.slots[0] = { item: "glow_arrow", count: 9 };
    for (let i = 0; i < 12; i++) { Object.assign(rich.maker, at(4.5)); Object.assign(poor.maker, at(-4.5)); sim.advance(); }
    sim.said = [];
    sim.as(rich, rich.id, () => shedSparks(sim, deepLamp(sim)!, 0, 4));
    expect([told(sim, rich), told(sim, poor)]).toEqual([[], ["sparks_fall"]]);
  });

  it("about the last Glow Shot is said once, to the one who shot it", async () => {
    const { sim, room, list: [ann, bo] } = await party("Ann", "Bo");
    for (const w of sim.waylamps) w.state = "lit";
    await until("the fifth lamp", () => !!deepLamp(sim), 15000);
    await goBelow(room, [ann.b, bo.b]);
    const w = deepLamp(sim)!, m = memberOf(room, "Ann");
    w.sparked = true; w.state = "awake";
    m.maker.slots[0] = { item: "bow", count: 1 }; m.maker.slots[1] = { item: "glow_arrow", count: 1 };
    await until("the bow", () => ann.b.sim.player.slots[1]?.item === "glow_arrow" && deepLamp(ann.b.sim)?.state === "awake");
    ann.b.hold({ slot: 0, secondary: true });
    await sleep(1200);                                                         // drawn, and let go
    ann.b.hold({ secondary: false });
    await until("the line", () => ann.e.heard("out_of_glow") > 0);
    await sleep(1500);
    expect(ann.e.heard("out_of_glow")).toBe(1); expect(bo.e.heard("out_of_glow")).toBe(0);
  }, 300_000);

  it("is not repeated in every tick while the hands go on", async () => {
    const { sim, room, list: [ann, bo] } = await party("Ann", "Bo"), { deep } = sim.land, m = memberOf(room, "Ann");
    // Ann stands on the lid with a pick that is too soft for it. Everything else in the shaft is out of the way.
    for (let y = deep.lid.high + 1; y < deep.lid.high + 5; y++) for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) sim.setBlock(deep.x + x, y, deep.z + z, AIR, 0);
    m.maker.slots[0] = { item: "stone_pickaxe", count: 1 };
    put(room, m, deep.x + 0.5, deep.lid.high + 1, deep.z + 0.5); put(room, memberOf(room, "Bo"), deep.x + 1.4, deep.lid.high + 1, deep.z + 0.5);
    await stands(ann.b, deep.x + 0.5, deep.z + 0.5);
    let sent = 0;
    const seat = [...room.seats].find((s) => s.member === m)!, send = seat.client.send;
    seat.client.send = function (this: typeof seat.client, type: never, ...a: never[]) { if (type === DOWN.lines) sent++; return (send as (...x: unknown[]) => void).call(this, type, ...a); } as typeof send;
    ann.b.hold({ pitch: -1.55, slot: 0, primary: true });
    await until("the lid to ring", () => ann.e.heard("lid_hard") > 0);
    await sleep(2500);
    expect(ann.e.heard("lid_hard")).toBe(1); expect(sent).toBeLessThanOrEqual(1); expect(bo.e.lines).toEqual([]);
  }, 300_000);

  it("comes after the one that is being read, and the guide shows it as in a solo game", async () => {
    const { sim, room, list: [ann] } = await party("Ann"), m = memberOf(room, "Ann");
    sim.said.push({ id: "ring_whole", next: false, to: m }, { id: "proud_last", next: true, to: m });
    // The ear listens in its own time, a little after the game knows.
    await until("the first", () => guideView(ann.b.sim)!.id === "say.ring_whole" && ann.e.lines.length > 0);
    expect(ann.e.lines).toEqual(["ring_whole"]);
    await until("the second", () => guideView(ann.b.sim)!.id === "say.proud_last" && ann.e.lines.length > 1, 9000);
    expect(ann.e.lines).toEqual(["ring_whole", "proud_last"]);
  }, 300_000);
});

describe("a small sign", () => {
  it("is given once to the one who lit the flame and once to the friend beside it, and not to one far away", async () => {
    const { sim, room, list: [ann, bo, cleo] } = await party("Ann", "Bo", "Cleo"), w = sim.waylamps[0];
    put(room, memberOf(room, "Ann"), w.x + 4.5, w.y, w.z + 0.5); put(room, memberOf(room, "Bo"), w.x - 3.5, w.y, w.z + 0.5);
    await until("the site", () => w.raised && !!ann.b.sim.waylamps[0].raised);
    memberOf(room, "Ann").maker.slots[5] = { item: "wayspark", count: 1 };
    put(room, memberOf(room, "Ann"), w.x + 2.6, w.y, w.z + 0.5);
    await stands(ann.b, w.x + 2.6, w.z + 0.5);
    ann.b.hold({ ...look(ann.b, w.x + 0.5, w.y + 0.5, w.z + 0.5), slot: 5, secondary: true });
    await until("the storm to wake", () => w.state === "awake" && ann.b.sim.waylamps[0].state === "awake");
    ann.b.hold({ secondary: false });
    await until("both to notice", () => [ann, bo].every(({ e }) => e.signs("woken").length > 0));
    const [x, y, z] = w.braziers[0], storm = sim.creatures.find((c) => c.kind === "dimming")!;
    put(room, memberOf(room, "Ann"), x - 1.2, y, z + 0.5);
    await stands(ann.b, x - 1.2, z + 0.5);
    ann.b.plan = (b) => b.hold({ ...look(b, x + 0.5, y + 0.5, z + 0.5), slot: 8, secondary: true });
    await until("the flame to hold", () => [ann, bo].every(({ e }) => e.signs("flameHolds").length > 0));
    ann.b.plan = null; ann.b.hold({ secondary: false });
    // The picture of the flame knows how long it still holds, on both screens, and it runs out there too.
    await until("the flame in the picture", () => [ann, bo].every(({ b }) => (b.sim.waylamps[0].fresh?.[0] ?? 0) > 0));
    await sleep(700);
    for (const { e } of [ann, bo]) {
      expect(e.signs("woken")).toEqual([expect.objectContaining({ id: storm.id, kind: "dimming" })]);
      expect(e.signs("flameHolds")).toEqual([expect.objectContaining({ lamp: 0, x: x + 0.5, y: y + 0.5, z: z + 0.5 })]);
    }
    expect(cleo.e.cues.filter((c) => c.type !== "footfall")).toEqual([]);
    await until("it to run out", () => [ann, bo].every(({ b }) => b.sim.waylamps[0].fresh!.every((f) => f === 0)), 6000);
  }, 300_000);

  it("keeps to a few a second, whatever goes on in the room", async () => {
    const { sim, room, list: [ann] } = await party("Ann"), m = memberOf(room, "Ann"), p = m.maker, seat = [...room.seats].find((s) => s.member === m)!;
    let messages = 0, signs = 0, bytes = 0;
    const send = seat.client.sendBytes;
    seat.client.sendBytes = function (this: typeof seat.client, type: never, b: never, ...a: never[]) { if (type === DOWN.signs) { messages++; bytes += (b as Uint8Array).length; signs += decodeSigns(b).signs.length; } return (send as (...x: unknown[]) => void).call(this, type, b, ...a); } as typeof send;
    const flood = setInterval(() => { for (let i = 0; i < 40; i++) sim.cue({ type: "flameHolds", lamp: 0, secs: 3, x: p.x + i, y: p.y, z: p.z }); }, 20);
    const from = room["steps"];
    await until("three seconds of the room", () => room["steps"] >= from + 60); clearInterval(flood);
    expect(signs).toBeGreaterThan(12); expect(signs).toBeLessThan(12 + 6 * 3.5); expect(messages).toBeLessThan(35); expect(bytes).toBeLessThan(1000);
    expect(ann.e.signs("flameHolds").length).toBeGreaterThan(0);
  }, 300_000);
});

describe("two friends at one block, and one who falls through warm air", () => {
  it("strike for themselves", async () => {
    const { list: [{ b, e }] } = await party("Ann"), { sim } = b, p = sim.player, x = Math.floor(p.x), z = Math.floor(p.z), at = { x, y: b.world.top(x, z), z };
    e.cues.length = 0;
    // Ten times a second, by the ticks of the game: a crowded machine stretches a tenth of a second.
    let n = 0; b.plan = () => { if (n % 6 === 0 && n < 24) sim.takeEvents([12, 13].map((by) => ({ type: "digProgress", ...at, amount: n / 30 + 0.2, by }) as const)); n++; };
    await until("four cracks", () => n > 30); b.plan = null; await sleep(20);
    const by = e.signs("digStroke").map((c) => c.by);
    expect([12, 13].map((id) => by.filter((o) => o === id).length)).toEqual([2, 2]);
  }, 300_000);

  it("is told by a sign with a name, without a splash beside it that has none", () => {
    const { sim, makers: [falls] } = table(new Land(42).spawn), { x, y, z } = falls.maker;
    sim.as(falls, 1, () => { sim.tell({ type: "splash", x, y, z, strength: 0.2 }, { type: "warmAir", speed: 14, x, y, z }); });
    expect([sim.told, sim.signs]).toEqual([[], [{ cue: { type: "warmAir", speed: 14, x, y, z, by: falls.id }, not: falls }]]);
    sim.as(falls, 1, () => { sim.emit({ type: "splash", x, y, z, strength: 0.5 }); });
    // Water has no sign, so the splash itself says who fell in.
    expect(sim.told).toEqual([{ event: { type: "splash", x, y, z, strength: 0.5, by: falls.id }, not: falls }]);
  });
});

describe("the Waylamps", () => {
  it("travel with all that a solo game knows of them, and only those that changed", () => {
    const { sim } = table(new Land(42).spawn), w = sim.waylamps[1];
    Object.assign(w, { met: true, tired: 3, proud: true, road: 5, shaken: true, vain: 2, away: 7, fresh: [0, 2.04, 0, 0], camp: { x: 1, y: 60, z: 2, box: [2, 60, 2], found: true } });
    const { away: _a, vain: _v, ...rest } = w;
    expect(sim.sites()[1]).toEqual({ ...rest, fresh: [0, 2, 0, 0] });
    expect(sim.sites()[0]).not.toHaveProperty("fresh");
  });

  it("are told again when something happens to them, and not while a flame burns down", async () => {
    const { sim, room, list: [ann] } = await party("Ann"), seen: number[][] = [], w = sim.waylamps[2];
    // Everything here goes by the steps of the room, which looks at the lamps in every fourth. A crowded machine stretches any other time.
    const steps = () => room["steps"], pass = async (n: number) => { const to = steps() + n; await until("the room to go on", () => steps() >= to, 60_000); };
    await pass(12);
    const take = ann.b.sim.takeLamps.bind(ann.b.sim);
    // Her page burns the flame down by itself, so it stands at three only in the moment it arrives.
    let caught = 0;
    ann.b.sim.takeLamps = (l) => { seen.push(l.map((s) => s.index)); take(l); caught = Math.max(caught, ann.b.sim.allLamps[2].fresh?.[0] ?? 0); };
    w.fresh = [3, 0, 0, 0];
    await until("the flame", () => caught === 3);
    for (let f = 2.9; f > 0; f -= 0.2) { w.fresh = [f, 0, 0, 0]; await pass(4); }
    expect(seen.filter((l) => l.length < 4), "all four come once, on arriving").toEqual([[2]]);
    w.tired = 1; w.proud = true;
    await until("the rest", () => ann.b.sim.allLamps[2].tired === 1 && ann.b.sim.allLamps[2].proud === true);
    // Posts along the trail come alight one after another, as fast as they can. They wait for each other: a second of the room between two messages.
    const from = seen.length, since = steps();
    for (let i = 0; i < 16; i++) { w.road = (w.road ?? 0) | (1 << i); await pass(2); }
    await until("the whole road", () => ann.b.sim.allLamps[2].road === 65535);
    expect(seen.length - from).toBeLessThanOrEqual(1 + Math.ceil((steps() - since) / 20)); expect(room.sim.waylamps[2]).toBe(w);
  }, 300_000);

  it("give a guest every marker of the guide", async () => {
    const { list: [ann] } = await party("Ann"), { sim } = ann.b, land = new Land(42);
    expect(sim.world.deep).toEqual(land.deep); expect(sim.world.landmarks).toEqual(land.landmarks); expect(sim.world.roads).toEqual(land.roads);
    sim.waylamps[0].state = "lit";
    const marks = new Map<string, unknown>();
    for (sim.goal = 0; sim.goal < 30; sim.goal++) { const g = guideView(sim); if (g?.done) break; marks.set(g!.id, g!.marker); }
    for (const id of ["first_lamp", "all_lamps", "lights_home", "lid", "descend", "deep_lamp"]) expect(marks.get(id), id).not.toBeNull();
    const road = land.roads.find((_, i) => i && Math.abs((marks.get("wayside") as { x: number }).x - land.roads[i][land.roads[i].length >> 1].x - 0.5) < 0.01);
    expect(road).toBeDefined();
  }, 300_000);
});

describe("whose work a change is", () => {
  it("is told with it: a friend's, one's own, or nobody's", async () => {
    const { sim, room, list: [ann, bo] } = await party("Ann", "Bo"), s = sim.land.spawn, x = Math.floor(s.x) + 3, y = Math.floor(s.y) + 3, z = Math.floor(s.z), id = memberOf(room, "Ann").id;
    const by = (e: Ear, at: number) => e.events.filter((c) => c.type === "blockChanged" && c.edit.x === at && c.edit.y === y && c.edit.z === z).map((c) => (c as { by: number }).by);
    sim.as(memberOf(room, "Ann"), 1, () => sim.setBlock(x, y, z, makeState(BLOCK.stone_bricks), 1));
    sim.setBlock(x + 1, y, z, makeState(BLOCK.stone_bricks), 0);
    sim.setBlock(x + 2, y, z, makeState(BLOCK.stone_bricks), 321);
    await until("the changes", () => [ann, bo].every(({ e }) => by(e, x + 2).length > 0));
    expect([by(bo.e, x), by(bo.e, x + 1), by(bo.e, x + 2)]).toEqual([[id], [0], [321]]);
    expect(by(ann.e, x)).toEqual([ann.b.sim.player.id]);
    sim.as(memberOf(room, "Ann"), 1, () => sim.breakBlock(x, y, z, 1, null));
    await until("it to be gone", () => by(bo.e, x).length === 2);
    expect(by(bo.e, x)).toEqual([id, id]); expect(sim.land.by).toBe(0);
  }, 300_000);
});

describe("a chest that somebody has open", () => {
  it("closes on both ends when a friend takes it down, and nothing is made up in its place", async () => {
    const { sim, room, list: [ann, bo] } = await party("Ann", "Bo"), s = sim.land.spawn, x = Math.floor(s.x), z = Math.floor(s.z), y = Math.floor(s.y) + 30, id = `${x + 2},${y},${z}`;
    for (let a = -2; a < 6; a++) for (let c = -2; c <= 2; c++) sim.setBlock(x + a, y - 1, z + c, makeState(BLOCK.stone_bricks), 0);
    sim.setBlock(x + 2, y, z, makeState(BLOCK.chest), 0);
    sim.containers.set(id, Array.from({ length: CHEST }, (_, i) => (i < 3 ? { item: "umbrite", count: 5 } : null)));
    put(room, memberOf(room, "Ann"), x + 0.5, y, z + 0.5); put(room, memberOf(room, "Bo"), x + 4.5, y, z + 0.5);
    await until("both up there", () => [ann, bo].every(({ b }) => Math.abs(b.sim.player.y - y) < 0.1));
    ann.b.hold({ ...look(ann.b, x + 2.1, y + 0.3, z + 0.5), secondary: true });
    await until("Ann to look inside", () => ann.b.sim.containers.get(id)?.[2]?.count === 5);
    ann.b.hold({ secondary: false });
    expect([memberOf(room, "Ann").open?.station, ann.b.sim.open?.station]).toEqual(["chest", "chest"]);
    sim.as(memberOf(room, "Bo"), 1, () => sim.breakBlock(x + 2, y, z, 1, null));
    await until("the chest to go", () => ann.b.world.get(x + 2, y, z) === AIR);
    expect([memberOf(room, "Ann").open, ann.b.sim.open]).toEqual([null, null]);
    await sleep(300);
    expect([[...sim.containers.keys()], [...ann.b.sim.containers.keys()]]).toEqual([[], []]);
    expect(sim.drops.filter((d) => d.item === "umbrite").reduce((n, d) => n + d.count, 0) + [...sim.members].reduce((n, m) => n + countOf(m.maker.slots, "umbrite"), 0)).toBe(15);
  }, 300_000);

  it("and was saved without standing anywhere is not there in the next room, but the find of an old camp is", () => {
    const { sim } = table(new Land(42).spawn), s = sim.land.spawn, x = Math.floor(s.x), y = Math.floor(s.y) + 20, z = Math.floor(s.z), next = new SharedSim(new Land(42), "journey"), one = [{ item: "string", count: 1 }];
    sim.setBlock(x, y, z, makeState(BLOCK.chest), 0); sim.setBlock(x + 1, y, z, makeState(BLOCK.stone_bricks), 0);
    const { deep } = sim.land, find = `${deep.basket.x},${deep.basket.y},${deep.basket.z}`;
    for (const id of [`${x},${y},${z}`, `${x + 1},${y},${z}`, find]) sim.containers.set(id, one);
    const regions = regionsToSave(sim, new Set([squareOf(x, z), squareOf(deep.basket.x, deep.basket.z)]), boxesBySquare(sim));
    restoreWorld(next, { code: "AAAA", owner: "1", name: "W", seed: 42, gen: 1, mode: "journey", epoch: "e", rev: 1, state: null, regions });
    expect([...next.containers.keys()].sort()).toEqual([`${x},${y},${z}`, find].sort());
  });
});

describe("the creature that a guest rides", () => {
  it("is as tame and as coloured on the rider's own screen as on everybody else's", async () => {
    const { sim, room, list: [ann, bo] } = await party("Ann", "Bo"), m = memberOf(room, "Ann"), p = m.maker, ray = sim.addCreature("horse", p.x + 1, p.y + 1, p.z);
    Object.assign(ray, { friend: true, tint: 1 });
    p.ride = ray.id; m.moved++;
    await until("her to ride it", () => ann.b.sim.player.ride === ray.id && bo.b.sim.creatures.some((c) => c.id === ray.id));
    await sleep(500);
    for (const { b } of [ann, bo]) expect(b.sim.creatures.find((c) => c.id === ray.id)).toMatchObject({ friend: true, tint: 1 });
  }, 300_000);
  it("does not carry her where a rider has no room, on her page as in the room, and only she is told why", async () => {
    const { sim, room, list: [ann, bo] } = await party("Ann", "Bo"), m = memberOf(room, "Ann"), { x, z } = m.maker, X = Math.floor(x), Z = Math.floor(z), y = 100;
    for (let i = -7; i <= 7; i++) for (let k = -7; k <= 7; k++) for (const h of [y - 1, y + 2]) sim.setBlock(X + i, h, Z + k, makeState(BLOCK.stone_bricks), 0);
    put(room, m, X + 0.5, y, Z + 0.5); await until("her to stand there", () => Math.abs(ann.b.sim.player.y - y) < 0.1);
    const ray = sim.addCreature("horse", X + 0.5, y + 0.2, Z - 2); ray.friend = true;
    let rode = false;
    ann.b.plan = (b) => { const c = b.sim.creatures.find((o) => o.id === ray.id); rode ||= b.sim.player.ride > 0 || m.maker.ride > 0; if (c) b.hold({ ...look(b, c.x, c.y + 0.25, c.z), secondary: b.sim.tick % 12 < 3 }); };
    await until("the line", () => ann.e.heard("ride_tight") > 0);
    await sleep(1500);
    expect(rode).toBe(false); expect(new Set(ann.e.lines)).toEqual(new Set(["ride_tight"])); expect(bo.e.lines).toEqual([]);
  }, 300_000);
});

describe("the almanac of a guest", () => {
  const truth = (sim: SharedSim, m: Member) => { let out: unknown; sim.as(m, m.id, () => { out = [almanac(sim), titleOf(sim)]; }); return out; };
  it("has the same numbers as the room, also after a guess that the room refused", async () => {
    const { sim, room, list: [ann] } = await party("Ann"), m = memberOf(room, "Ann"), { b } = ann;
    Object.assign(m.stats, { meals: 7, placed: 41, rekindled: 9, dawns: 3, faints: 2 });
    Object.assign(m.stats.made, { wood_pickaxe: 1, stone_pickaxe: 2, bread: 1 }); m.stats.found.umbrite = 5; m.stats.placedOf.torch = 12;
    for (const k of ["a", "b", "c"]) m.seen.add(k);
    sim.waylamps[0].state = "lit"; sim.waylamps[0].proud = true;
    await until("the numbers", () => JSON.stringify([almanac(b.sim), titleOf(b.sim)]) === JSON.stringify(truth(sim, m)));
    expect(almanac(b.sim).find((a) => a.id === "bright_house")!.have).toBe(12); expect(titleOf(b.sim)!.id).toBe("lamplighter");
    // This end counts a lamp that the room never saw. Until the room has had its say it stands, and then it goes.
    b.sim.stats.placed += 3; b.sim.stats.placedOf.torch += 3; b.sim.emit({ type: "crafted", recipe: "torch", item: "torch", count: 1 });
    expect(almanac(b.sim).find((a) => a.id === "bright_house")!.have).toBe(15);
    await until("the truth again", () => almanac(b.sim).find((a) => a.id === "bright_house")!.have === 12, 9000);
    expect([almanac(b.sim), titleOf(b.sim)]).toEqual(truth(sim, m));
    // Word that comes after the room has played the guess settles it at once.
    b.sim.stats.placedOf.torch += 3; b.sim.emit({ type: "crafted", recipe: "torch", item: "torch", count: 1 });
    await sleep(300); m.stats.meals = 8; Object.assign(m.stats, { roofed: 1, framed: 2, flocks: 1 });
    await until("the news", () => b.sim.stats.meals === 8);
    expect(almanac(b.sim).find((a) => a.id === "door_windows")!.have).toBe(2);
    expect([almanac(b.sim), titleOf(b.sim)]).toEqual(truth(sim, m));
  }, 300_000);
});

describe("news of the almanac that overtake a guess", () => {
  it("raise every counter and lower none", async () => {
    const { list: [{ b }] } = await party("Ann"), { sim } = b, stats = { ...newStats(), roofed: 1, framed: 1, hooked: 2, horses: 1, sails: 1, sailNext: 77, made: { wood_pickaxe: 4 }, found: { umbrite: 1 } };
    Object.assign(sim.stats, { sails: 6, framed: 0, meals: 5 }); sim.stats.found.umbrite = 9; sim.stats.placed++;
    b.play["sim"]["countSeq"] = 1e9;
    sim.takeProfile({ ack: 0, seen: [], cards: [], stats, goal: 0, home: sim.player.home, camp: sim.player.camp, fallen: null });
    expect(sim.stats).toMatchObject({ roofed: 1, framed: 1, hooked: 2, horses: 1, sails: 6, meals: 5, made: { wood_pickaxe: 4 }, found: { umbrite: 9 } });
    expect(sim.stats.sailNext).toBe(Infinity);
  }, 300_000);
});

describe("a maker who comes back", () => {
  it("keeps how far the lesson about the coat has come, and starts from the top of a list that has changed", () => {
    const { sim, makers: [m] } = table(new Land(42).spawn);
    Object.assign(m.stats, { sails: 4, sailTold: 2, sailNext: 9000 }); m.goal = 7;
    const saved = JSON.parse(JSON.stringify(saveMember(m))) as ReturnType<typeof saveMember>, open = (s: unknown) => loadMember(1, "x", "X", sim.land.spawn, s), kept = open(saved);
    expect(kept.stats).toMatchObject({ sails: 4, sailTold: 2, sailNext: 9000 }); expect(kept.goal).toBe(7);
    // A save from before these were kept.
    const old = structuredClone(saved) as Partial<typeof saved> & { stats: Record<string, unknown> };
    delete old.guide; for (const k of ["sails", "sailTold", "sailNext"]) delete old.stats[k];
    const older = open(old);
    expect(older.goal).toBe(0); expect(older.stats.sails).toBe(0);
    sim.as(older, older.id, () => { advanceGuide(sim); });
    expect(older.goal).toBeLessThan(7);
  });

  it("has every counter there is, also those that other rules add", () => {
    const { sim, makers: [m] } = table(new Land(42).spawn), all: Required<Stats> = {
      faints: 1, meals: 2, placed: 3, rekindled: 4, dawns: 5, made: { wood_pickaxe: 6 }, found: { umbrite: 7 }, placedOf: { lantern: 8 }, eaten: { bread: 9 }, smelted: { iron_ingot: 10 }, beaten: { zombie: 11 },
      reaped: 12, ridden: 13, horses: 14, wolves: 15, hooked: 16, glided: 17, raised: 20, roofed: 1, framed: 1, worn: 1, iron: 1, shine: 1, sails: 18, sailTold: 1, sailNext: 19,
    };
    m.stats = structuredClone(all);
    const saved = JSON.parse(JSON.stringify(saveMember(m))) as ReturnType<typeof saveMember>, open = (s: unknown) => loadMember(1, "x", "X", sim.land.spawn, s).stats;
    expect(open(saved)).toEqual(all);
    // What was never counted stays open, and nonsense counts as nothing.
    expect(open({ ...saved, stats: { meals: 2 } })).toEqual({ ...newStats(), meals: 2 });
    expect(open({ ...saved, stats: { roofed: 9, framed: -1, hooked: "many", worn: 1e9, constructor: 5, made: { constructor: 5 } } })).toEqual({ ...newStats(), roofed: 1, framed: 0, hooked: 0, worn: 1 });
    expect(open({ ...saved, stats: "x" })).toEqual(newStats());
  });

  it("does not wake in solid rock", async () => {
    const { sim, room, code, list: [ann, bo] } = await party("Ann", "Bo"), p = memberOf(room, "Ann").maker, x = Math.floor(p.x), z = Math.floor(p.z), y = Math.floor(p.y);
    await ann.b.leave(); bots.splice(bots.indexOf(ann.b), 1); ann.e.stop();
    await until("Ann to be gone", () => ![...sim.members].some((m) => m.name === "Ann" && m.present));
    // Meanwhile Bo has walled up the place where Ann stood.
    for (let a = -3; a <= 3; a++) for (let c = -3; c <= 3; c++) for (let b = -1; b <= 3; b++) sim.setBlock(x + a, y + b, z + c, makeState(BLOCK.stone_bricks), 0);
    const back = await Bot.join(host.url, "Ann", code); bots.push(back);
    const q = back.sim.player, m = memberOf(room, "Ann");
    // The room looks as soon as it has the land around, which it makes a little at a time.
    const free = () => back.world.isLoaded(q.x, q.z) && isSound(back.sim, q) && isSound(sim, m.maker) && Math.hypot(q.x - m.maker.x, q.y - m.maker.y, q.z - m.maker.z) < 0.1;
    await until("Ann to stand free on both ends", free, 5000);
    expect(Math.hypot(q.x - x, q.y - y, q.z - z)).toBeLessThan(12);
    await sleep(500);
    expect(free()).toBe(true); expect(m.unsure).toBe(false); expect(back.sim.corrections.largest).toBeLessThan(0.5); expect(bo.b.play.status).toBe("playing");
  }, 300_000);
});
