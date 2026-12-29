/** What hands look like over a line: a blow that misses, one that lands, and the pick of a friend who crouches. Played by real clients against a real room. */
import { FastRooms } from "../server/testing/fast-room";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import "../server/testing/quiet";
import { DIG_AT, DIG_SWING, STRIKE_AT, STRIKE_SECONDS, TICK_HZ, makeState, type ActorView, type SimEvent, type Vec3 } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { newCode } from "../src/net";
import { HandMarks } from "../src/net/hand-marks";
import type { ThingState } from "../src/net/picture";
import { Track } from "../src/net/playout";
import { BODY } from "../src/sim/tuning";
import { WorldRoom } from "../server/room";
import type { Bot } from "../server/testing/bots";
import { FakeWorld, FLOOR as GROUND } from "./sim-fake-world";

const STILL = { moveX: 0, moveZ: 0, primary: false, secondary: false, jump: false, sprint: false, crouch: false, flyToggle: false }, FLOOR = 90;

describe("over a line", () => {
  let rooms: FastRooms;
  const until = (...a: Parameters<FastRooms["until"]>) => rooms.until(...a), sleep = (ms: number) => rooms.sleep(ms);
  beforeAll(async () => { rooms = await FastRooms.open(); }, 300_000);
  afterEach(() => rooms.clear());
  afterAll(async () => { expect(await rooms.close()).toEqual([]); });

  /** Everybody on a flat floor high above the land, with nothing alive around. */
  async function stage(names: string[], delay: number) {
    const code = newCode(), bots: Bot[] = [];
    for (const [i, name] of names.entries()) bots.push(await rooms.join(name, code, delay, i ? {} : { create: { seed: 42, mode: "journey", name: "Stage" } }));
    const { sim } = WorldRoom.open.get(code)!, members = names.map((n) => [...sim.members].find((m) => m.name === n)!);
    sim.lively = false; sim.creatures = []; sim.dayTick = 3000;
    for (let x = -6; x <= 8; x++) for (let z = -6; z <= 6; z++) sim.land.setBlock(x, FLOOR, z, makeState(BLOCK.stone_bricks));
    members.forEach((m, i) => { Object.assign(m.maker, { x: 0.5 + i * 3, y: FLOOR + 1, z: 0.5, vx: 0, vy: 0, vz: 0, peak: FLOOR + 1 }); m.moved++; });
    await until("everyone on the stage", () => bots.every((b, i) => Math.abs(b.sim.player.y - FLOOR - 1) < 0.01 && Math.abs(b.sim.player.x - 0.5 - i * 3) < 0.01 && b.world.edits.size === sim.land.edits.size));
    return { sim, members, bots };
  }

  /** One swing of a sword at a sheep. `then` runs in every tick from the swing on, with its number. */
  async function swing(delay: number, then: (n: number, b: Bot, room: Awaited<ReturnType<typeof stage>>["sim"]) => void) {
    const { sim, members: [m], bots: [b] } = await stage(["Ann"], delay), c = sim.addCreature("sheep", 0.5, FLOOR + 1, -1.1), health = c.health;
    m.maker.slots[0] = { item: "iron_sword", count: 1 };
    await until("the sheep and the sword", () => b.sim.creatures.some((k) => k.id === c.id) && b.sim.player.slots[0]?.item === "iron_sword");
    const aim = () => { const k = b.sim.creatures.find((t) => t.id === c.id), p = b.sim.player; if (k) b.hold({ ...STILL, yaw: Math.atan2(p.x - k.x, p.z - k.z), pitch: Math.atan2(k.y + 0.5 - p.y - BODY.eye, Math.hypot(k.x - p.x, k.z - p.z)) }); };
    const seen: { age: number; shown: number; missed: boolean; contact?: Vec3 }[] = [], heard: SimEvent[] = [];
    let start = 0;
    b.plan = () => {
      const p = b.sim.player; heard.push(...b.sim.drain());
      if (!start) { aim(); if (b.sim.meleeAim?.armed) { b.hold({ primary: true }); start = b.sim.tick + 1; } return; }
      b.hold({ primary: false });
      for (const a of [0, 0.5, 1]) { const me = b.sim.view(a).actors[0]; if (me.action === "strike" && p.actionTick === start) seen.push({ age: (b.sim.tick + a - start) / TICK_HZ, shown: me.actionTime, missed: !!me.missed, contact: me.contact && { ...me.contact } }); }
      then(b.sim.tick - start, b, sim);
    };
    await until("the swing", () => start > 0); await sleep(900); b.plan = null;
    return { seen, hit: heard.find((e) => e.type === "hit" && e.target === c.id) as Extract<SimEvent, { type: "hit" }> | undefined, hurt: health - c.health };
  }
  const after = <T extends { age: number }>(list: T[]) => list.filter((s) => s.age > STRIKE_AT + 1e-6);

  it("a sword that turns away before the contact swings on at its own pace", async () => {
    const { seen, hit, hurt } = await swing(50, (n, b) => { if (n === 2) b.hold({ yaw: b.input.yaw + Math.PI }); });
    expect(hit).toBeUndefined(); expect(hurt).toBe(0);
    expect(after(seen).length).toBeGreaterThan(20);
    for (const s of seen) expect(s.shown, `at ${s.age.toFixed(4)}`).toBeCloseTo(s.age, 6);
    for (const s of after(seen)) { expect(s.missed).toBe(true); expect(s.contact).toBeUndefined(); }
  }, 300_000);

  it("a sword that lands still waits in the target, and shows the very point the room struck", async () => {
    const { seen, hit, hurt } = await swing(50, () => undefined);
    expect(hurt).toBeGreaterThan(0); expect(hit).toBeDefined();
    const held = after(seen).filter((s) => s.age < STRIKE_AT + 0.05); expect(held.length).toBeGreaterThan(3);
    for (const s of held) { expect(s.shown).toBeLessThan(STRIKE_AT + 0.026); expect(s.shown).toBeLessThan(s.age); }
    for (const s of after(seen)) { expect(s.missed).toBe(false); expect(s.contact).toBeDefined(); }
    expect(seen[seen.length - 1].contact).toMatchObject({ x: hit!.x, y: hit!.y, z: hit!.z });
    for (let i = 1; i < seen.length; i++) expect(seen[i].shown).toBeGreaterThanOrEqual(seen[i - 1].shown - 1e-9);
    expect(Math.max(...seen.map((s) => s.shown))).toBeGreaterThan(STRIKE_SECONDS - 0.03);
  }, 300_000);

  it("a sword is let go as soon as the room has answered the contact without a hit", async () => {
    // The sheep is gone for the room and still stands there for Ann.
    let freed = 0;
    const { seen, hit } = await swing(2, (n, b, room) => { if (n === 0) room.creatures = []; const { blade } = b.sim as unknown as { blade: { reply: number } }; if (!freed && blade.reply < Infinity) freed = blade.reply; });
    expect(hit).toBeUndefined();
    expect(freed).toBeGreaterThan(STRIKE_AT); expect(freed).toBeLessThan(STRIKE_AT + 0.15);
    for (let i = 1; i < seen.length; i++) { expect(seen[i].shown).toBeGreaterThanOrEqual(seen[i - 1].shown - 1e-9); expect(seen[i].shown - seen[i - 1].shown).toBeLessThan(0.02); }
    for (const s of seen.filter((s) => s.age > freed + 0.02 && s.age < STRIKE_AT + 0.15)) expect(s.shown, `at ${s.age.toFixed(4)}`).toBeGreaterThan(STRIKE_AT + 0.15 / 6);
  }, 300_000);

  it("counts a strike seen in reach before the creature retreats on a 260 ms round trip", async () => {
    // It recedes at 3 m/s starting just as the button is pressed. When the
    // room receives the fifth tick of the swing it is already out of reach.
    const { hit, hurt } = await swing(130, (n, _b, room) => {
      const c = room.creatures[0];
      if (c && n < 28) c.z = -1.1 - 3 * n / TICK_HZ;
    });
    expect(hit?.amount).toBeGreaterThan(0);
    expect(hurt).toBeGreaterThan(0);
  }, 300_000);

  it("a friend sees and hears one hit at contact, and sees a miss swing through", async () => {
    const { sim, members: [m], bots: [b, o] } = await stage(["Ann", "Bo"], 50);
    const c = sim.addCreature("sheep", 0.5, FLOOR + 1, -1.1);
    m.maker.slots[0] = { item: "stone_sword", count: 1 };
    await until("the sword and its target in both windows", () => b.sim.player.slots[0]?.item === "stone_sword" &&
      o.sim.others()[0]?.held === "stone_sword" && [b, o].every(x => x.sim.creatures.some(k => k.id === c.id)));
    const shown: { action?: string; time?: number; point?: Vec3 }[] = [];
    let missed = false, earlyFlash = false;
    o.plan = () => {
      const actor = o.sim.others()[0];
      for (const e of o.sim.drain()) if (e.type === "hit" && e.target === c.id) {
        shown.push({ action: actor?.action, time: actor?.actionTime, point: actor?.contact && { ...actor.contact } });
      }
      if (!shown.length && o.sim.creatures.some(k => k.id === c.id && k.hurt > 0.1)) earlyFlash = true;
      if (actor?.action === "strike" && actor.actionTime > STRIKE_AT && actor.missed && !actor.contact) missed = true;
    };
    b.hold({ ...STILL, yaw: 0, pitch: Math.atan2(0.5 - BODY.eye, 1.6), primary: true });
    await sleep(100); b.hold({ primary: false });
    await sleep(900);
    expect(shown).toHaveLength(1);
    expect(shown[0].action).toBe("strike");
    expect(shown[0].time!).toBeGreaterThanOrEqual(STRIKE_AT - 0.02);
    expect(shown[0].time!).toBeLessThan(STRIKE_AT + 0.055);
    expect(shown[0].point).toBeDefined();
    expect(earlyFlash).toBe(false);
    expect(missed).toBe(false);
    b.hold({ yaw: Math.PI, primary: true }); await sleep(100); b.hold({ primary: false });
    await sleep(800); o.plan = null;
    expect(missed).toBe(true);
    expect(shown).toHaveLength(1);
  }, 300_000);

  it("the pick of a friend who crouches lands on the block it digs, and follows when they stand up", async () => {
    const { sim, members: [m], bots: [b, o] } = await stage(["Ann", "Bo"], 50), pitch = -Math.atan(0.3);
    // From 1.5 blocks away this look meets the lower block from a crouch and the upper one from a stand. Nothing here breaks obsidian in time.
    for (const y of [1, 2, 3]) for (let x = -1; x <= 1; x++) sim.land.setBlock(x, FLOOR + y, -2, makeState(BLOCK.obsidian));
    m.maker.slots[0] = { item: "wood_pickaxe", count: 1 };
    await until("the wall", () => [b, o].every((k) => k.world.edits.size === sim.land.edits.size) && b.sim.player.slots[0]?.item === "wood_pickaxe");
    const LOW = FLOOR + 1 + BODY.crouchEye - 0.45, HIGH = FLOOR + 1 + BODY.eye - 0.45;
    let list: { phase: number; stroke: number; y: number; z: number }[] = [];
    o.plan = () => { const a = o.sim.others()[0]; if (a?.action === "dig" && a.contact) list.push({ phase: a.actionTime % DIG_SWING, stroke: Math.floor(a.actionTime / DIG_SWING), y: a.contact.y, z: a.contact.z }); };
    const all = (y: number, from: typeof list) => { expect(from.length).toBeGreaterThan(10); for (const s of from) { expect(s.y, `stroke ${s.stroke} at ${s.phase.toFixed(3)}`).toBeCloseTo(y, 1); expect(s.z).toBeCloseTo(-1, 1); } };

    // Crouching first: the pose before the dig says it, from the first moment on.
    b.hold({ ...STILL, yaw: 0, pitch, crouch: true }); await sleep(500);
    b.hold({ primary: true }); await sleep(900); expect(m.maker.dig).toMatchObject({ y: FLOOR + 1 }); all(LOW, list);
    b.hold({ ...STILL }); await sleep(700);

    // Crouching and digging in the same tick: only the block that the room names gives it away, and it does before the pick lands.
    list = []; b.hold({ crouch: true, primary: true }); await sleep(1100); expect(m.maker.dig).toMatchObject({ y: FLOOR + 1 });
    all(LOW, list.filter((s) => s.stroke > 0 || s.phase >= DIG_AT));

    // Up again with the button held: the pose stays that of a dig, and the block is another one.
    b.hold({ crouch: false }); await sleep(900); list = []; await sleep(900); expect(m.maker.dig).toMatchObject({ y: FLOOR + 2 }); all(HIGH, list);
  }, 300_000);
});

describe("the marks of a friend's pick", () => {
  const Y = GROUND + 1, SINCE = 100, BLOW = SINCE + Math.ceil(DIG_AT * TICK_HZ);
  const state = (action: ThingState["action"], since: number, more: Partial<ThingState> = {}): ThingState => ({
    id: 12, kind: "maker", x: 0.5, y: Y, z: 0.5, yaw: 0, pitch: -Math.atan(0.3), action, since, stride: 0, hurt: 0, tint: 0.5, item: "wood_pickaxe", count: 1, friend: false, away: false, burning: false, shorn: false,
    offhand: null, worn: [null, null, null, null], draw: 0, rider: 0, owner: 0, hurting: false, young: false, fond: false, rests: false, ...more,
  });
  const actor = (s: ThingState, tick: number): ActorView => ({ ...s, kind: "maker", held: s.item, vx: 0, vy: 0, vz: 0, actionTime: (tick - s.since) / TICK_HZ }) as unknown as ActorView;
  const cell = (y: number): Vec3 => ({ x: 0, y, z: -2 }), at = (y: number) => ({ x: expect.closeTo(0.5), y: expect.closeTo(y), z: expect.closeTo(-1) });
  const LOW = Y + BODY.crouchEye - 0.45, HIGH = Y + BODY.eye - 0.45;
  const wall = () => { const w = new FakeWorld(); w.fill(0, Y, -2, 0, Y + 2, -2, "stone"); return w; };

  it("take the height of the eyes from the last pose that shows it", () => {
    const world = wall(), marks = new HandMarks(), track = new Track(0, state("idle", 0)), dig = (since: number) => marks.at(track, actor(state("dig", since), since), since, world);
    expect(dig(SINCE)).toEqual(at(HIGH));
    marks.at(track, actor(state("sneak", 200), 201), 200, world); expect(dig(210)).toEqual(at(LOW));
    // A blow or a meal in between says nothing about it, and neither does a jump.
    for (const [i, a] of (["place", "eat", "jump"] as const).entries()) { marks.at(track, actor(state(a, 300 + i * 100), 301 + i * 100), 300 + i * 100, world); expect(dig(310 + i * 100), a).toEqual(at(LOW)); }
    marks.at(track, actor(state("walk", 700), 701), 700, world); expect(dig(710)).toEqual(at(HIGH));
  });

  it("follow the room's word before the pick lands, and stay where they are after it", () => {
    const world = wall(), dug = state("dig", SINCE), marks = new HandMarks(), track = new Track(SINCE, dug);
    expect(marks.at(track, actor(dug, SINCE), SINCE, world)).toEqual(at(HIGH));
    marks.dug(track, BLOW + 2, cell(Y), world);
    const point = marks.at(track, actor(dug, SINCE + 5), SINCE, world); expect(point).toEqual(at(LOW));
    for (let t = SINCE + 6; t < SINCE + 25; t++) expect(marks.at(track, actor(dug, t), SINCE, world)).toBe(point);
    // The next stroke knows it from the start.
    expect(marks.at(track, actor(dug, SINCE + 26), SINCE, world)).toEqual(at(LOW));

    const late = new HandMarks(), other = new Track(SINCE, dug), first = late.at(other, actor(dug, SINCE), SINCE, world);
    late.dug(other, BLOW + 2, cell(Y), world);
    expect(late.at(other, actor(dug, BLOW), SINCE, world)).toBe(first);
    expect(late.at(other, actor(dug, SINCE + 26), SINCE, world)).toEqual(at(LOW));
  });

  it("stay on a block that broke meanwhile, and on the one the room names when no look meets it", () => {
    const world = wall(), dug = state("dig", SINCE), marks = new HandMarks(), track = new Track(SINCE, dug);
    world.setBlock(0, Y, -2, 0); marks.dug(track, BLOW + 2, cell(Y), world);
    expect(marks.at(track, actor(dug, SINCE + 5), SINCE, world)).toEqual(at(LOW));
    const top = new HandMarks(); top.dug(track, BLOW + 2, cell(Y + 2), world);
    const p = top.at(track, actor(dug, SINCE + 5), SINCE, world)!;
    expect(p.y).toBeCloseTo(Y + 2); expect(p.x).toBeCloseTo(0.5); expect(p.z).toBeGreaterThanOrEqual(-2); expect(p.z).toBeLessThanOrEqual(-1);
    // Nothing in the word of the room makes a mark for somebody who no longer digs.
    const idle = new Track(SINCE, state("idle", SINCE)), none = new HandMarks(); none.dug(idle, BLOW, cell(Y), world);
    expect(none.at(idle, actor(state("idle", SINCE), SINCE + 5), SINCE, world)).toBeUndefined();
  });
});
