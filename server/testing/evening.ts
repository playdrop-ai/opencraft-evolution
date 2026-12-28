/**
 * An ordinary evening: eight friends in one real room, each with a line of their own, on a clock that runs as fast as the machine can. They
 * walk about, dig, build, craft, share baskets, throw things down, feed animals, fight, sleep, chat, drop out, go home and come back. Every few
 * minutes all of them hold still for a moment, and what each one sees is laid beside what the room knows.
 */
import { Cable } from "./cable";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { FastClock, cableConnector, realNow } from "./fast";
import { CHEST, SLOT, makeState, type PlayerInput } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { CREATURES } from "../../src/content/creatures";
import { RECIPES } from "../../src/content/recipes";
import { EMOTES, PINGS } from "../../src/net/emotes";
import { NO_INPUT } from "../../src/sim";
import { almanac } from "../../src/sim/almanac";
import { partner } from "../../src/sim/laying";
import { Rng, len2, len3, yawTo } from "../../src/sim/num";
import { DAY_TICKS } from "../../src/contract";
import { World } from "../../src/world";
import { worldHash } from "../../src/world/world";
import type { Member } from "../member";
import { WorldRoom } from "../room";
import { MemoryStore } from "../store/memory";
import { Bot, memoryTokens } from "./bots";
import { memberOf } from "./hall";
import { openHost, type Host } from "./host";

export const NAMES = ["Ann", "Bo", "Cy", "Di", "Ed", "Flo", "Gus", "Hal"] as const;
const KIT: readonly [string, number][] = [["diamond_pickaxe", 1], ["diamond_sword", 1], ["bow", 1], ["stone_bricks", 60], ["glass_pane", 40], ["torch", 12], ["cooked_beef", 20], ["chest", 3], ["oak_door", 4], ["glow_arrow", 40], ["wheat", 30], ["seeds", 30], ["oak_planks", 40], ["cobblestone", 40]];
/** How often something is chosen, against the others. */
const JOBS = { walk: 6, sail: 2, dig: 5, build: 6, chest: 4, craft: 3, scatter: 2, feed: 3, fight: 3, chat: 2, rest: 1, idle: 2, hiccup: 1.5, cut: 0.7, home: 0.35 } as const;
type Job = keyof typeof JOBS;
// Measuring what is kept needs the garbage gone first, and asking for that needs a flag.
setFlagsFromString("--expose-gc");
const tidyHeap = runInNewContext("gc") as () => void;
const one = <T>(rng: Rng, l: readonly T[]): T => l[rng.int(0, l.length - 1)];

class Friend {
  bot: Bot | null = null;
  readonly cable: Cable; readonly rng: Rng;
  /** What they are doing, and the ticks it still takes. */
  job: Job = "walk"; left = 0; private n = 0; private to = { x: 0, z: 0 }; private stuck = 0; private turn = 0;
  /** Virtual time at which somebody who went home comes back. */
  back = 0; coming = false;
  readonly done: Partial<Record<Job, number>> = {};
  constructor(readonly name: string, i: number, private readonly party: Evening) {
    this.cable = new Cable((raw, request) => party.host.accept(raw, request), 15 + i * 12);
    this.rng = new Rng(party.seed * 31 + i);
  }

  async come(create: boolean): Promise<void> {
    this.coming = true;
    try {
      const b = await Bot.join("", this.name, this.party.code, { connector: cableConnector(this.cable, this.name, this.name.toLowerCase()), tokens: memoryTokens(), ...(create ? { create: { seed: 42, mode: "journey" as const, name: "Evening" } } : {}) });
      this.bot = b; b.plan = () => this.think(b); this.left = 0;
    } catch (e) { this.party.refused(`${this.name} was not let in: ${String(e)}`, String(e).includes("world_locked")); this.back = this.party.clock.now + 30_000; } finally { this.coming = false; }
  }
  async leave(): Promise<void> { const b = this.bot; this.bot = null; if (b) { b.plan = null; await b.leave(); } }

  private choose(b: Bot): void {
    const { rng } = this, all = Object.entries(JOBS) as [Job, number][], home = b.sim.player.home, wide = rng.chance(0.25) ? 260 : 60;
    let at = rng.next() * all.reduce((n, [, w]) => n + w, 0);
    this.job = all.find(([, w]) => (at -= w) < 0)?.[0] ?? "walk";
    this.done[this.job] = (this.done[this.job] ?? 0) + 1;
    this.n = 0; this.stuck = 0; this.turn = rng.range(-3, 3);
    this.left = 60 * rng.int(4, 25);
    this.to = { x: home.x + rng.range(-wide, wide), z: home.z + rng.range(-wide, wide) };
    if (this.job === "chest" || this.job === "rest") this.to = { x: home.x + rng.range(-3, 3), z: home.z + rng.range(-3, 3) };
    if (this.job === "hiccup") { this.cable.stall(rng.int(200, 2500)); this.left = 200; }
    if (this.job === "cut") { this.cable.cut(rng.chance(0.15) ? rng.int(50_000, 90_000) : rng.int(200, 15_000)); this.left = 300; }
    if (this.job === "home") { this.back = this.party.clock.now + rng.int(20, 300) * 1000; void this.leave(); }
  }
  /** One tick. Decides what the hands and feet do, as a person would with keys and a mouse. */
  private think(b: Bot): void {
    b.input = { ...NO_INPUT, yaw: b.sim.player.yaw, slot: b.sim.player.slot };
    if (this.party.still) { this.left = 0; return; }
    if (this.left-- <= 0) this.choose(b);
    if (!this.bot) return;
    const n = this.n++, { sim } = b, p = sim.player, { rng } = this, set = (c: Partial<PlayerInput>) => { b.input = { ...b.input, ...c }; };
    const slotOf = (...keys: string[]) => p.slots.findIndex((s, i) => i < 9 && !!s && keys.includes(s.item));
    const walk = (x: number, z: number, more: Partial<PlayerInput> = {}): boolean => {
      const dx = x - p.x, dz = z - p.z;
      if (len2(dx, dz) < 1.2) return true;
      this.stuck = len2(p.vx, p.vz) < 0.6 ? this.stuck + 1 : 0;
      // Whoever runs against something jumps, and after a while tries another way round.
      const way = yawTo(dx, dz) + (this.stuck > 90 ? this.turn : 0);
      if (this.stuck > 200) this.stuck = 0;
      set({ yaw: way, moveZ: 1, jump: this.stuck > 6 && this.stuck % 40 < 20, sprint: n % 600 < 200, ...more });
      return false;
    };
    const look = (x: number, y: number, z: number) => ({ yaw: yawTo(x - p.x, z - p.z), pitch: Math.atan2(y - p.y - 1.62, len2(x - p.x, z - p.z)) });
    switch (this.job) {
      case "walk": if (walk(this.to.x, this.to.z)) this.left = 0; break;
      case "sail": walk(this.to.x, this.to.z, { jump: n % 90 < 4 || (n % 90 > 12 && n % 90 < 80), sprint: true }); break;
      case "dig": set({ slot: Math.max(0, slotOf("diamond_pickaxe")), yaw: this.turn + n / 400, pitch: n % 500 < 250 ? -0.5 : -1.2, primary: true, moveZ: n % 120 < 40 ? 0.6 : 0 }); break;
      case "build": {
        const slot = slotOf("stone_bricks", "glass_pane", "torch", "oak_door", "chest", "limestone", "dirt", "shale");
        if (slot < 0) { this.left = 0; break; }
        // Half of the time blow by blow, half of the time a row with the button held.
        const t = n % 90, row = n % 360 < 180;
        set({ slot: n % 700 < 500 ? slot : (slot + 1) % 9, yaw: this.turn + n / 120, pitch: -0.75 + Math.sin(n / 70) * 0.3, secondary: row ? t > 10 && t < 75 : n % 16 < 6, moveX: row ? 0 : t < 30 ? 0.5 : 0 });
        break;
      }
      case "chest": {
        const [x, y, z] = this.party.chest;
        if (len2(x + 0.5 - p.x, z + 0.5 - p.z) > 2.6) { walk(x + 0.5, z + 0.5); break; }
        const empty = p.slots.findIndex((s, i) => i < 9 && !s);
        set({ ...look(x + 0.5, y + 0.4, z + 0.5), slot: empty < 0 ? 0 : empty, secondary: n % 60 < 8 });
        const o = sim.open;
        if (o?.station === "chest" && n % 20 === 0) {
          const into = rng.chance(0.55), mine = rng.int(3, SLOT.armor - 1), theirs = SLOT.box + rng.int(0, CHEST - 1);
          b.commands.push(rng.chance(0.2) ? { type: "sendStack", from: into ? mine : theirs } : { type: "moveStack", from: into ? mine : theirs, to: into ? theirs : mine, count: rng.int(1, 12) });
        }
        break;
      }
      case "craft": if (n % 30 === 0) b.commands.push({ type: "layRecipe", recipe: one(rng, RECIPES).id, all: rng.chance(0.3) }, { type: "craft", all: rng.chance(0.3) }); if (n % 300 === 299) b.commands.push({ type: "clearGrid" }); break;
      case "scatter": if (n % 24 === 0) b.commands.push({ type: "dropStack", slot: rng.int(3, 35), count: rng.int(1, 6) }); set({ yaw: this.turn + n / 60, moveZ: 0.5 }); break;
      case "feed": case "fight": {
        const c = sim.creatures.filter((o) => CREATURES[o.kind].hostile === (this.job === "fight")).sort((a, o) => len2(a.x - p.x, a.z - p.z) - len2(o.x - p.x, o.z - p.z))[0];
        if (!c) { walk(this.to.x, this.to.z); break; }
        const near = len2(c.x - p.x, c.z - p.z) < 2.4;
        if (!near) walk(c.x, c.z);
        if (this.job === "fight") set({ ...look(c.x, c.y + 0.5, c.z), slot: Math.max(0, slotOf(near ? "diamond_sword" : "bow")), primary: near && n % 30 < 4, secondary: !near && n % 90 < 70 });
        else if (near) set({ ...look(c.x, c.y + 0.4, c.z), slot: Math.max(0, slotOf("wheat", "seeds", "oak_planks")), secondary: n % 40 < 4, moveZ: 0 });
        break;
      }
      case "chat":
        if (n === 5) b.play.emote(one(rng, EMOTES).id);
        if (n === 90) b.play.ping(one(rng, PINGS).id, p.x + rng.range(-20, 20), p.y, p.z + rng.range(-20, 20));
        if (n === 200 && b.play.keeper && rng.chance(0.3)) { b.play.lock(true); this.party.shutAt = this.party.clock.now; setTimeout(() => { b.play.lock(false); }, 4000); }
        if (n > 220) this.left = 0;
        break;
      case "rest": if (!p.rest && walk(this.party.bed[0] + 0.5, this.party.bed[2] + 0.5) && n % 60 === 0) b.commands.push({ type: "rest" }); break;
      case "idle": case "hiccup": case "cut": case "home": break;
    }
    if (n % 400 === 399 && p.food < 18) { const s = p.slots.findIndex((i) => i?.item === "cooked_beef"); if (s >= 0) b.commands.push({ type: "eat", slot: s }); }
  }
}

export interface Leg {
  minute: number; here: number; heapMb: number; stepMs: number; slowestMs: number;
  /** Largest things: what somebody sent and got in one second, and the largest single message each way. */
  up: { busiest: number; largest: number; most: number }; down: { busiest: number; largest: number; most: number; perSecond: number };
  /** How often the room put somebody right, how far at most, and how many of their guessed blocks it took back. */
  corrected: { times: number; farthest: number; refused: number };
  sizes: Record<string, number>;
  differences: string[];
}

export class Evening {
  readonly clock = new FastClock(); readonly code = Bot.code(); readonly legs: Leg[] = []; readonly trouble: string[] = [];
  host!: Host; friends: Friend[] = [];
  still = false; chest: readonly [number, number, number] = [0, 0, 0]; bed: readonly [number, number, number] = [0, 0, 0];
  private kits = new Set<string>(); private spent = 0; private steps = 0; private slowest = 0;
  constructor(readonly seed = 7) {}

  get room(): WorldRoom { return WorldRoom.open.get(this.code)!; }

  async open(): Promise<void> {
    this.host = await openHost(0, async () => new MemoryStore());
    this.clock.install(); Bot.every = 16;
    this.friends = NAMES.map((n, i) => new Friend(n, i, this));
    await this.wait(this.friends[0].come(true));
    const { sim } = this.room, s = sim.land.spawn, y = (x: number, z: number) => sim.land.top(x, z) + 1, bx = Math.floor(s.x) + 4, bz = Math.floor(s.z), hx = Math.floor(s.x) - 5;
    this.chest = [bx, y(bx, bz), bz]; this.bed = [hx, y(hx, bz), bz];
    sim.setBlock(...this.chest, makeState(BLOCK.chest), 0); sim.containers.set(this.chest.join(), Array.from({ length: CHEST }, () => null));
    const foot = makeState(BLOCK.bed), head = partner(foot, ...this.bed)!;
    for (const [x, z] of [[hx, bz], [head.x, head.z]]) for (let up = -1; up < 3; up++) sim.setBlock(x, this.bed[1] + up, z, up < 0 ? BLOCK.dirt : 0, 0);
    sim.setBlock(...this.bed, foot, 0); sim.setBlock(head.x, head.y, head.z, head.state, 0);
    const room = this.room as unknown as { step(): void }, step = room.step.bind(room);
    room.step = () => { const from = realNow(); step(); const ms = realNow() - from; this.spent += ms; this.steps++; this.slowest = Math.max(this.slowest, ms); };
    for (const f of this.friends.slice(1)) { await this.wait(f.come(false)); await this.clock.run(3000); }
  }
  /** Lets time go by until a promise is done. */
  /** When a keeper last closed the gate, which they do for four seconds. Whoever knocks meanwhile has to be sent away, and at no other time. */
  shutAt = -Infinity; readonly atTheGate: string[] = [];
  refused(what: string, gate: boolean): void { (gate && this.clock.now - this.shutAt < 6000 ? this.atTheGate : this.trouble).push(what); }
  private async wait(p: Promise<unknown>): Promise<void> { let done = false; void p.finally(() => { done = true; }); if (!await this.clock.run(120_000, () => done)) throw new Error("waited two minutes for nothing"); await p; }

  /** So many minutes of the evening, then a look at everything. */
  async play(minutes: number): Promise<Leg> {
    for (let s = 0; s < minutes * 60; s++) { await this.clock.run(1000); this.tend(); if (s % 5 === 0) this.tidy(); }
    return this.look(this.clock.now);
  }
  private tend(): void {
    for (const f of this.friends) {
      const b = f.bot, now = this.clock.now;
      if (!b) { if (!f.coming && now > f.back) void f.come(false); continue; }
      if (b.play.status === "closed") { this.refused(`${f.name} at ${Math.round(now / 1000)} s: closed, ${b.play.why}`, b.play.why === "world_locked"); void f.leave(); f.back = now + 5000; continue; }
      if (b.play.status !== "playing" || this.kits.has(f.name)) continue;
      const m = this.member(f);
      if (m) { this.kits.add(f.name); KIT.forEach(([item, count], i) => { m.maker.slots[i] = { item, count }; }); }
    }
    // The shelves are filled up now and then, or the evening would run out of bricks.
    if (Math.floor(this.clock.now / 1000) % 60 === 0) for (const f of this.friends) { const m = f.bot && this.member(f), i = m ? m.maker.slots.findIndex((s, k) => k > 2 && k < 9 && (!s || s.count < 5)) : -1; if (m && i >= 0) m.maker.slots[i] = { item: f.rng.chance(0.7) ? "stone_bricks" : "cooked_beef", count: 40 }; }
  }
  private member(f: Friend): Member | undefined { return this.room && memberOf(this.room, f.name); }
  /** Browsers forget land that is far away. The headless world has to be told. */
  private tidy(): void {
    for (const f of this.friends) {
      const b = f.bot, w = b?.world;
      if (!b || !(w instanceof World)) continue;
      const { x, z } = b.sim.player;
      for (const c of [...w.store.map.values()]) if (Math.max(Math.abs(c.cx - Math.floor(x / 16)), Math.abs(c.cz - Math.floor(z / 16))) > 5) w.unloadChunk(c.cx, c.cz);
      b.sim.drain(); b.sim.drainCues(); b.traffic.times.length = 0;
    }
  }

  private async look(at: number): Promise<Leg> {
    // Everybody stands still, whoever is on the way arrives, and all lines are whole again.
    this.still = true;
    const settled = () => this.friends.every((f) => !f.coming && (!f.bot || (f.bot.play.status === "playing" && !f.cable.broken && f.bot.sim.ledger.guessing === 0)));
    if (!await this.clock.run(100_000, settled)) this.trouble.push(`minute ${Math.round(at / 60_000)}: not everybody came to rest: ${this.friends.map((f) => f.bot?.play.status ?? "gone").join()}`);
    await this.clock.run(9000);
    const { room } = this, here = this.friends.filter((f) => f.bot?.play.status === "playing"), all = () => new Map(here.flatMap((f) => differ(room, this.member(f), f.bot!).map((d) => [`${f.name}: ${d.split(":")[0]}`, `${f.name}: ${d}`] as const)));
    // Water flows, animals walk and plants grow while everybody stands still, and word of it is on its way. Only what stays different counts.
    let wrong = all();
    for (let i = 0; i < 12 && wrong.size; i++) { await this.clock.run(370); const now = all(); wrong = new Map([...now].filter(([k]) => wrong.has(k))); }
    const differences = [...wrong.values()];
    tidyHeap();
    const up = this.friends.map((f) => f.cable.up.read()), down = this.friends.map((f) => f.cable.down.read()), max = (l: number[]) => Math.max(0, ...l), sizes = census(room, here.map((f) => f.bot!));
    const minutes = Math.max(1, (this.clock.now - (this.legs.at(-1)?.minute ?? 0) * 60_000) / 60_000);
    const corrected = { times: 0, farthest: 0, refused: 0 };
    for (const f of here) { const c = f.bot!.sim.corrections; corrected.times += c.count; corrected.farthest = Math.max(corrected.farthest, Math.round(c.largest * 100) / 100); corrected.refused += c.refused; c.count = c.largest = c.refused = 0; }
    const leg: Leg = {
      minute: Math.round(this.clock.now / 60_000 * 10) / 10, here: here.length, heapMb: Math.round(process.memoryUsage().heapUsed / 2 ** 20), stepMs: Math.round(this.spent / Math.max(1, this.steps) * 100) / 100, slowestMs: Math.round(this.slowest),
      up: { busiest: max(up.map((m) => m.busiest)), largest: max(up.map((m) => m.largest)), most: max(up.map((m) => m.most)) },
      down: { busiest: max(down.map((m) => m.busiest)), largest: max(down.map((m) => m.largest)), most: max(down.map((m) => m.most)), perSecond: Math.round(down.reduce((n, m) => n + m.bytes, 0) / minutes / 60 / Math.max(1, here.length)) },
      corrected, sizes, differences,
    };
    this.spent = this.steps = this.slowest = 0; this.legs.push(leg); this.still = false;
    return leg;
  }
  async close(): Promise<void> {
    try { for (const f of this.friends) if (f.bot) await this.wait(f.leave()); await this.clock.run(5000); for (const f of this.friends) f.cable.close(); } finally { Bot.every = 8; this.clock.remove(); }
    await this.host.stop();
  }
}

/** Everything that somebody sees otherwise than the room has it. */
export function differ(room: WorldRoom, m: Member | undefined, b: Bot): string[] {
  if (!m) return ["the room does not know them"];
  const out: string[] = [], { sim } = room, g = b.sim, p = g.player, q = m.maker, say = (what: string, mine: unknown, theirs: unknown) => { const [x, y] = [mine, theirs].map((v) => JSON.stringify(v)); if (x !== y) out.push(`${what}: ${x} instead of ${y}`); };
  say("land", b.world.hash(), worldHash(sim.land.seed, sim.land.edits));
  say("pack", p.slots.map((s) => s && [s.item, s.count]), q.slots.map((s) => s && [s.item, s.count]));
  // Whoever sinks or drifts is seen where they were a moment ago, and by themselves where they will be.
  const pace = (o: { vx: number; vy: number; vz: number }) => len3(o.vx, o.vy, o.vz) * 0.4, away = len3(p.x - q.x, p.y - q.y, p.z - q.z);
  if (away > 0.05 + pace(q)) out.push(`place: ${away.toFixed(2)} off`);
  say("hearts and food", [p.health, p.food], [q.health, q.food]);
  say("rest and ride", [p.rest > 0, p.ride], [q.rest > 0, q.ride]);
  say("open", g.open?.station ?? null, m.open?.station ?? null);
  const story = (l: readonly { index: number; state: string; raised?: boolean; proud?: boolean }[]) => l.map((w) => [w.index, w.state, !!w.raised, !!w.proud]);
  say("lamps", story(g.allLamps), story(sim.sites()));
  say("crew", b.play.crew.map((c) => [c.id, c.name, c.away]), [...room.seats].map((s) => [s.member.id, s.member.name, !s.connected]).sort((x, y) => Number(x[0]) - Number(y[0])));
  const late = Math.abs(((g.dayTick - sim.dayTick + DAY_TICKS * 1.5) % DAY_TICKS) - DAY_TICKS / 2);
  if (late > 60) out.push(`time of day: ${late} ticks off`);
  say("days", g.days, sim.days);
  for (const o of sim.members) if (o !== m) {
    const v = g.others().find((f) => f.id === o.id), far = v ? len3(v.x - o.maker.x, v.y - o.maker.y, v.z - o.maker.z) : Infinity;
    if (far > 0.3 + pace(o.maker)) out.push(`${o.name} stands somewhere else: ${far.toFixed(2)} off`);
  }
  // At the edge something may just come or go, so only what is well inside counts, and what is shown well outside.
  const near = <T extends { id: number; x: number; z: number }>(l: readonly T[], r: number) => l.filter((o) => len2(o.x - q.x, o.z - q.z) < r);
  say("creatures missing", near(sim.creatures, 84).filter((c) => !g.creatures.some((o) => o.id === c.id)).map((c) => c.kind), []);
  say("creatures too many", g.creatures.filter((c) => !near(sim.creatures, 100).some((o) => o.id === c.id)).map((c) => c.kind), []);
  say("tame or wild", sim.creatures.filter((c) => g.creatures.some((o) => o.id === c.id && o.friend !== c.friend)).map((c) => c.id), []);
  const things = (l: typeof sim.drops, r: number) => near(l, r).map((d) => [d.id, d.item, d.count]).sort((x, y) => Number(x[0]) - Number(y[0]));
  say("things", things(g.drops, 50), things(sim.drops, 50));
  // The next lesson about the coat is counted by the room alone, and a counter that nobody ever raised may be missing.
  const count = (s: object) => Object.entries(s).filter(([k, v]) => k !== "sailNext" && v !== 0 && v !== undefined && (typeof v !== "object" || Object.keys(v as object).length)).map(([k, v]) => [k, typeof v === "object" ? Object.entries(v as object).sort() : v]).sort((x, y) => (String(x[0]) < String(y[0]) ? -1 : 1));
  say("counters", count(g.stats), count(m.stats));
  say("goal", g.goal, m.goal);
  const mine = almanac(g), theirs = sim.as(m, m.id, () => almanac(sim));
  say("almanac", mine.map((a) => a.have), theirs.map((a) => a.have));
  return out;
}

/** How many entries every list, set and table of the room holds, and the largest of each among the friends' games. The land is left out. */
export function census(room: WorldRoom, bots: readonly Bot[]): Record<string, number> {
  const out: Record<string, number> = {}, note = (k: string, n: number) => { out[k] = Math.max(out[k] ?? 0, n); };
  const seen = new Set<object>();
  const walk = (v: unknown, path: string, depth: number): void => {
    if (!v || typeof v !== "object" || ArrayBuffer.isView(v) || seen.has(v) || depth > 7) return;
    seen.add(v);
    if (Array.isArray(v) || v instanceof Set) { const l = [...v]; note(path, l.length); if (l.length < 2000) for (const e of l) walk(e, `${path}[]`, depth + 1); return; }
    if (v instanceof Map) { note(path, v.size); if (v.size < 2000) for (const e of v.values()) walk(e, `${path}{}`, depth + 1); return; }
    for (const [k, e] of Object.entries(v)) if (!SKIP.has(k)) walk(e, `${path}.${k}`, depth + 1);
  };
  walk({ seats: [...room.seats].map(({ client: _c, ...s }) => s), sim: room.sim, pictures: room["pictures"], ring: room["ring"], vault: room["vault"], lamps: room["lampsSent"], expected: room["expected"], arriving: room["arriving"], banned: room["banned"] }, "room", 0);
  out["room edits"] = room.sim.land.edits.size; out["room chunks"] = room.sim.land.store.map.size; out["room rev"] = room["rev"] as number;
  for (const b of bots) { walk({ sim: b.sim, listeners: b.play["listeners"], parts: b.play["parts"] }, "guest", 0); note("guest chunks", (b.world as World).store.map.size); }
  return out;
}
const SKIP: ReadonlySet<string> = new Set(["land", "world", "generator", "store", "edits", "client", "blocks", "light", "clock"]);
