/**
 * An hour of ordinary play in a room of eight, on a clock of its own: the real rules of the room (server/shared-sim), the real pictures and
 * messages, and at your end the real GuestSim that the app draws. Only the sockets are missing. In their place is a line that takes its time,
 * shakes a little and now and then stands still and lets everything through at once. Eight pairs of hands follow simple scripts through the same
 * inputs that a person has, so nothing here is made up for the ear: what the director is told is what the game would tell it.
 */
import type { PlayerInput, SimEvent } from "../../src/contract";
import type { SoundView } from "../../src/audio";
import { dice } from "../../src/audio/synth";
import { BLOCK, blockDef } from "../../src/content/blocks";
import { decodeChanges, encodeChanges, type CellChange } from "../../src/net/edits";
import { GuestSim } from "../../src/net/guest-sim";
import { Ledger } from "../../src/net/ledger";
import { BATCH_TICKS, NET_VERSION, SNAP_STEPS, STEP_TICKS } from "../../src/net/limits";
import { decodePicture, encodePicture, selfOf } from "../../src/net/picture";
import { decodeSigns, encodeSigns } from "../../src/net/signs";
import type { SharedCue } from "../../src/net";
import { NO_INPUT, type Mode } from "../../src/sim";
import type { Maker } from "../../src/sim/maker";
import { eyeHeight } from "../../src/sim/maker";
import { freeSpot } from "../../src/sim/movement";
import { len2, len3, yawTo } from "../../src/sim/num";
import { World } from "../../src/world";
import { Land } from "../../server/land";
import { Member, packSlots } from "../../server/member";
import { Pictures } from "../../server/pictures";
import { Seat } from "../../server/seat";
import { SharedSim } from "../../server/shared-sim";

/** What a pair of hands is busy with. */
export type Job = "roam" | "dig" | "build" | "row" | "hop" | "fight" | "swim" | "stand" | "fly" | "sail" | "doors";
export interface Chapter {
  name: string; seconds: number; mode: Mode; seed: number;
  /** Time of day at the start, 0 to 1. */ day: number;
  /** Where, from the start of the world, and what everybody finds there. */ at: [x: number, z: number]; below?: boolean;
  /** What you do, and what the seven others do, with how likely each is. */
  you: Partial<Record<Job, number>>; them: Partial<Record<Job, number>>;
  /** How far from the middle people go. */ wide: number;
}
/** Twelve times five minutes: a whole day of a village that is being built, two caves, a lake, a night outside, a workshop. */
export const HOUR: Chapter[] = [
  { name: "camp", seconds: 300, mode: "journey", seed: 2127, day: 0.08, at: [0, 0], wide: 9, you: { roam: 3, dig: 3, build: 2, stand: 1 }, them: { roam: 3, dig: 3, build: 2, hop: 1, stand: 2 } },
  { name: "village", seconds: 300, mode: "journey", seed: 2127, day: 0.25, at: [0, 0], wide: 6, you: { build: 4, row: 3, roam: 1 }, them: { build: 4, row: 3, roam: 2, dig: 1, doors: 1 } },
  { name: "quarry", seconds: 300, mode: "journey", seed: 2127, day: 0.4, at: [24, 8], wide: 5, you: { dig: 6, roam: 1 }, them: { dig: 6, roam: 1, build: 1 } },
  { name: "mine", seconds: 300, mode: "journey", seed: 2127, day: 0.45, at: [10, 30], below: true, wide: 6, you: { dig: 5, roam: 2, build: 1 }, them: { dig: 5, roam: 2, build: 1 } },
  { name: "lake", seconds: 300, mode: "journey", seed: 991, day: 0.3, at: [0, 0], wide: 14, you: { swim: 4, roam: 2, stand: 1 }, them: { swim: 4, roam: 3, hop: 1 } },
  { name: "walk", seconds: 300, mode: "journey", seed: 991, day: 0.5, at: [40, 40], wide: 40, you: { roam: 6, hop: 1 }, them: { roam: 6, hop: 2 } },
  { name: "dusk", seconds: 300, mode: "journey", seed: 2127, day: 0.66, at: [-20, 12], wide: 10, you: { fight: 3, roam: 2, build: 1 }, them: { fight: 4, roam: 2, stand: 1 } },
  { name: "night", seconds: 300, mode: "journey", seed: 2127, day: 0.8, at: [-20, 12], wide: 12, you: { fight: 5, roam: 2 }, them: { fight: 5, roam: 2, dig: 1 } },
  { name: "workshop", seconds: 300, mode: "workshop", seed: 77, day: 0.2, at: [0, 0], wide: 10, you: { build: 2, row: 4, dig: 2, fly: 2 }, them: { build: 2, row: 4, dig: 2, fly: 3 } },
  { name: "towers", seconds: 300, mode: "workshop", seed: 77, day: 0.35, at: [30, -20], wide: 14, you: { fly: 3, sail: 3, row: 1 }, them: { fly: 2, sail: 4, row: 2, hop: 1 } },
  { name: "crowd", seconds: 300, mode: "journey", seed: 77, day: 0.3, at: [0, 30], wide: 3, you: { stand: 2, build: 1, dig: 1, roam: 1 }, them: { hop: 2, dig: 3, build: 3, row: 2, roam: 3 } },
  { name: "alone among them", seconds: 300, mode: "journey", seed: 991, day: 0.15, at: [-30, 0], wide: 5, you: { stand: 1 }, them: { dig: 3, build: 3, row: 2, roam: 3, hop: 1, stand: 1 } },
];
const TOOLS = ["stone_pickaxe", "stone_shovel", "stone_axe", "stone_sword", "stone_bricks", "oak_planks", "thatch", "oak_door"] as const, PICK = 0, GLAIVE = 3, DOOR = 7;
const NAMES = ["You", "Ada", "Bo", "Cleo", "Dan", "Eve", "Finn", "Gil"];

/** One pair of hands. It sees its own maker and the land, and says what it presses. */
class Hands {
  private job: Job = "stand"; private until = 0; private t = 0; private yaw = 0; private pitch = 0; private goal: { x: number; z: number } | null = null; private cell: [number, number, number] | null = null; private since = 0;
  private last = { x: 0, z: 0 }; private still = 0; private slot = 0; private press = 0; private side = 1; private pace = 1;
  constructor(private readonly r: () => number, private readonly jobs: Partial<Record<Job, number>>, private readonly middle: { x: number; z: number }, private readonly wide: number) { this.t = Math.floor(r() * 200); }
  get busy(): Job { return this.job; }
  private choose(): void {
    const all = Object.entries(this.jobs) as [Job, number][]; let left = this.r() * all.reduce((a, [, n]) => a + n, 0); this.job = all[0][0];
    for (const [j, n] of all) { left -= n; if (left <= 0) { this.job = j; break; } }
    this.until = this.t + 60 * (6 + this.r() * 18); this.goal = this.cell = null; this.since = this.t; this.side = this.r() < 0.5 ? -1 : 1; this.pace = 0.8 + this.r() * 0.5;
    this.slot = this.job === "dig" ? Math.floor(this.r() * 2) : this.job === "fight" ? GLAIVE : this.job === "doors" ? DOOR : 4 + Math.floor(this.r() * 3);
  }
  private spot(): { x: number; z: number } { const a = this.r() * 6.283, d = Math.sqrt(this.r()) * this.wide; return { x: this.middle.x + Math.cos(a) * d, z: this.middle.z + Math.sin(a) * d }; }
  /** Turns like a wrist, not like a machine. */
  private look(p: Maker, x: number, y: number, z: number, quick = 0.22): number {
    const dx = x - p.x, dz = z - p.z, yaw = yawTo(dx, dz), pitch = Math.atan2(y - p.y - eyeHeight(p), len2(dx, dz)); let turn = yaw - this.yaw; while (turn > Math.PI) turn -= 2 * Math.PI; while (turn < -Math.PI) turn += 2 * Math.PI;
    this.yaw += turn * quick; this.pitch += (pitch - this.pitch) * quick; return Math.abs(turn) + Math.abs(pitch - this.pitch);
  }
  private go(p: Maker, fast: boolean): Partial<PlayerInput> {
    if (!this.goal || len2(this.goal.x - p.x, this.goal.z - p.z) < 1) this.goal = this.spot();
    this.look(p, this.goal.x, p.y + 1.4, this.goal.z, 0.12); this.still = len2(p.x - this.last.x, p.z - this.last.z) < 0.01 ? this.still + 1 : 0; this.last = { x: p.x, z: p.z };
    // A hop over what is in the way, or else through it, and at last another way.
    if (this.still > 240) { this.goal = null; this.still = 0; } if (this.still > 40) this.pitch = this.still % 120 < 60 ? 0.02 : -0.5;
    return { moveZ: 1, sprint: fast, jump: this.still > 4 && this.still % 24 < 6, primary: this.still > 40 };
  }
  play(p: Maker, world: World, near: { x: number; y: number; z: number } | null): PlayerInput {
    this.t++; if (this.t >= this.until) this.choose();
    const t = this.t - this.since, get = (x: number, y: number, z: number) => blockDef(world.get(x, y, z)), hard = (x: number, y: number, z: number) => { const b = get(x, y, z); return b.solid && b.toughness < 9; }; let does: Partial<PlayerInput> = {};
    // Whoever has got far away goes back to the others first.
    const away = len2(p.x - this.middle.x, p.z - this.middle.z) > this.wide * 1.6 + 4, job = away ? "roam" : this.job;
    if (job === "roam") does = this.go(p, this.side > 0 && t % 400 < 260);
    else if (job === "hop") does = { ...this.go(p, true), jump: t % Math.round(48 * this.pace) < 6 };
    else if (job === "stand") { if (t % 170 === 1) this.goal = this.spot(); if (this.goal) this.look(p, this.goal.x, p.y + 1, this.goal.z, 0.05); if (t % 400 > 380) does = { moveZ: 0.6 }; }
    else if (job === "swim") {
      let wet = false; for (const d of [0, 3, 6]) if (get(Math.floor(p.x - Math.sin(this.yaw) * d), Math.floor(p.y - 1), Math.floor(p.z - Math.cos(this.yaw) * d)).key === "water") wet = true;
      does = { ...this.go(p, false) }; if (wet || p.liquid) does.jump = p.liquid ? t % 90 < 55 : t % 40 < 6;
    } else if (job === "dig") {
      if (this.cell && (!hard(...this.cell) || t % 420 === 0)) this.cell = null;
      if (!this.cell && t % 9 === 0) {
        // The next block within reach, mostly at foot or eye height, never the one below the feet.
        for (let i = 0; i < 12 && !this.cell; i++) { const a = this.yaw + (this.r() - 0.5) * 3, d = 1 + this.r() * 2, x = Math.floor(p.x - Math.sin(a) * d), z = Math.floor(p.z - Math.cos(a) * d), y = Math.floor(p.y) + [0, 1, -1, 0, 1, 2][Math.floor(this.r() * 6)]; if (hard(x, y, z) && (x !== Math.floor(p.x) || z !== Math.floor(p.z))) this.cell = [x, y, z]; }
        if (!this.cell && this.r() < 0.2) { this.goal = this.spot(); }
      }
      if (this.cell) { const [x, y, z] = this.cell, off = this.look(p, x + 0.5, y + 0.5, z + 0.5); does = { primary: off < 0.12 || t % 2 === 0 && off < 0.3 }; } else if (this.goal) does = this.go(p, false);
    } else if (job === "build" || job === "doors") {
      const beat = Math.round((job === "doors" ? 80 : 34) * this.pace);
      if (t % (beat * 7) === 1 || !this.goal) { const a = this.r() * 6.283; this.goal = { x: p.x + Math.cos(a) * 2.6, z: p.z + Math.sin(a) * 2.6 }; }
      const gx = Math.floor(this.goal.x + (Math.floor(t / beat) % 3) - 1), gz = Math.floor(this.goal.z), empty = (h: number) => { const b = get(gx, h, gz); return !b.solid && b.key !== "water"; }; let y = Math.floor(p.y) + 1; while (y > p.y - 4 && empty(y)) y--;
      // Not into somebody, not under water, and not where a wall hides the spot.
      const free = len2(gx + 0.5 - p.x, gz + 0.5 - p.z) > 1.3 && get(gx, y, gz).solid && get(gx, y + 1, gz).key !== "water";
      const off = this.look(p, gx + 0.5, y + 1, gz + 0.5); if (t % beat === beat - 1 && off < 0.2 && free) this.press = 5; does = { secondary: this.press-- > 0 && y < p.y + 1 };
      if (y >= p.y + 1 && t % beat === 0) this.goal = null; if (len2(p.x - this.middle.x, p.z - this.middle.z) > this.wide) does = this.go(p, false);
    } else if (job === "row") {
      // A line of blocks in one stroke: the button goes down on the ground and the view sweeps on.
      const long = Math.round(130 * this.pace), k = t % long; if (k === 1) { this.goal = { x: this.r() * 6.283, z: 0 }; this.slot = 4 + Math.floor(this.r() * 3); }
      const a = this.goal?.x ?? 0, along = Math.min(1, Math.max(0, (k - 25) / (long - 45))) * 5 - 2.5, x = p.x + Math.cos(a) * 2.6 - Math.sin(a) * along * this.side, z = p.z + Math.sin(a) * 2.6 + Math.cos(a) * along * this.side;
      this.look(p, x, Math.floor(p.y - 0.01), z, 0.3); does = { secondary: k > 20 && k < long - 18 };
      if (k > long - 18) does = { moveX: this.side, jump: k % 9 < 3 };
    } else if (job === "fight") {
      if (!near || len2(near.x - p.x, near.z - p.z) > 14) does = this.go(p, false);
      else { const d = len2(near.x - p.x, near.z - p.z); this.look(p, near.x, near.y + 0.5, near.z, 0.3); does = { moveZ: d > 2.2 ? 1 : 0, moveX: d < 3 ? this.side * 0.5 : 0, sprint: d > 6, primary: d < 3.4 && t % Math.round(34 * this.pace) < 4, jump: t % 97 < 4 }; }
    } else if (job === "fly") does = { ...this.go(p, t % 300 < 120), flyToggle: t === 1 || (p.flying && this.until - this.t < 90 && this.until - this.t > 84), jump: p.flying && t % 260 < 60, crouch: p.flying && t % 260 > 170 };
    else if (job === "sail") { const k = t % 700; does = { ...this.go(p, true), flyToggle: (k === 2 && !p.flying) || (k === 160 && p.flying), jump: k < 150 ? k > 5 : k > 200 && (k % 90 < 70) }; }
    // Out of the water, out of a hole that they have dug themselves.
    if (p.liquid && job !== "swim") does = { ...does, jump: true, moveZ: 1 }; else if (this.t % 600 < 4 && job !== "stand" && !p.flying) does = { ...does, jump: true };
    return { ...NO_INPUT, yaw: this.yaw, pitch: Math.max(-1.5, Math.min(1.5, this.pitch)), slot: this.slot === PICK ? this.dug(p, world) : this.slot, ...does };
  }
  /** Earth with the spade, wood with the hatchet, the rest with the pick. */
  private dug(_p: Maker, world: World): number { const f = this.cell ? blockDef(world.get(...this.cell)).family : ""; return f === "earth" || f === "sand" ? 1 : f === "wood" || f === "leaf" ? 2 : 0; }
}

/** What reached you in one frame, in the order in which the app passes it on. */
export interface Heard { cues: SharedCue[]; events: SimEvent[]; /** Ask once, after everything is told. */ view: () => SoundView }

export class Company {
  readonly guest: GuestSim; readonly sim: SharedSim; private readonly seat: Seat; private readonly hands = new Map<Member, Hands>(); private readonly pictures = new Pictures(); private readonly mine: World; private readonly me: Member; private readonly you: Hands;
  private ms = 0; private steps = 0; private rev = 0; private owed = 0; private readonly down: { at: number; run: () => void }[] = []; private readonly up: { at: number; run: () => void }[] = []; private reached = 0; private standstill = 0; private nextHole: number; private readonly r: () => number; private lamps = "";
  /** Longest wait of a message, in milliseconds, and how often the line stood still. */
  readonly line = { longest: 0, holes: 0 };
  /** What each of the others is busy with right now. */
  get busy(): Job[] { return [...this.hands.values()].map((h) => h.busy); }
  get doing(): Job { return this.you.busy; }
  private readonly middle: { x: number; z: number };
  constructor(readonly chapter: Chapter, dice0 = 5) {
    const c = chapter, r = (this.r = dice(dice0 * 1000 + c.seed + Math.round(c.day * 100))), land = new Land(c.seed); land.limit = Infinity; land.load(land.spawn.x + c.at[0], land.spawn.z + c.at[1], 4);
    const sim = (this.sim = new SharedSim(land, c.mode)), x = land.spawn.x + c.at[0], z = land.spawn.z + c.at[1]; this.middle = { x, z }; sim.dayTick = Math.round(c.day * 57600) % 57600; sim.trouble = () => undefined;
    const floor = c.below ? this.hollow(land, x, z) : 0, seven: Member[] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * 6.283, px = x + Math.cos(a) * Math.min(4, c.wide * 0.6), pz = z + Math.sin(a) * Math.min(4, c.wide * 0.6), m = new Member(i, `u${i}`, NAMES[i], sim.newMaker({ x: px, y: floor || land.top(px, pz) + 1, z: pz })); m.present = true; sim.members.add(m); this.stock(m.maker); m.maker.y = m.maker.py = m.maker.peak = floor || freeSpot(sim, px, land.top(px, pz) + 1, pz); if (i) seven.push(m);
    }
    this.me = [...sim.members][0]; for (const m of seven) this.hands.set(m, new Hands(dice(dice0 * 77 + m.id * 13 + c.seed), c.them, this.middle, c.wide)); this.you = new Hands(dice(dice0 * 79 + c.seed), c.you, this.middle, c.wide);
    this.seat = new Seat({} as never, this.me, 0); this.seat.live = true; this.nextHole = 20000 + r() * 30000; land.take();
    this.mine = new World(c.seed); this.mine.importEdits(land.exportEdits()); this.mine.load(x, z, 4); const p = this.me.maker, crew = [...sim.members].map((m) => ({ id: m.id, name: m.name, away: false, keeper: m === this.me, owner: m === this.me }));
    this.guest = new GuestSim(new Ledger(this.mine), { v: NET_VERSION, code: "", name: "", seed: c.seed, mode: c.mode, you: this.me.id, tick: sim.tick, dayTick: sim.dayTick, days: sim.days, epoch: "", rev: 0, sync: "level", parts: 0, saved: false, endsIn: 1e9,
      self: { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, slot: p.slot, health: p.health, food: p.food }, profile: this.me.profile(0), pack: this.me.pack(0), lamps: sim.sites(), crew, locked: false }, () => this.ms);
    this.guest.friendSteps = true;
  }
  /** A hall under the ground, with rock on all sides. */
  private hollow(land: Land, x: number, z: number): number { const y = 24; for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) for (let h = -1; h < 4; h++) land.setBlock(Math.floor(x) + a, y + h, Math.floor(z) + b, h < 0 ? BLOCK.stone : 0); return y; }
  private stock(p: Maker): void { TOOLS.forEach((item, i) => { p.slots[i] = { item, count: i < 4 ? 1 : 64 }; }); }
  /** What everybody within earshot has around them, so the tool can call a silence a silence. */
  family = (x: number, y: number, z: number): string => blockDef(this.mine.get(x, y, z)).family;

  /** Messages keep their order. Whatever comes while the line stands still arrives in one go afterwards. */
  private send(line: { at: number; run: () => void }[], run: () => void): void {
    const at = Math.max(this.ms + 45 + this.r() ** 3 * 60, this.standstill, line.at(-1)?.at ?? 0); line.push({ at, run }); this.line.longest = Math.max(this.line.longest, at - this.ms);
  }
  private deliver(line: { at: number; run: () => void }[]): void { while (line.length && line[0].at <= this.ms) line.shift()!.run(); }

  private step(): void {
    const { sim, seat, me } = this, now = ++this.steps; seat.step(); sim.land.follow([...sim.members].map((m) => m.maker), 4);
    if (now % 200 === 0) for (const m of sim.members) this.stock(m.maker);
    seat.take().forEach((q, i) => sim.play(me, q.input, q.commands, Math.min(i, STEP_TICKS - 1), q.seen));
    for (const [m, h] of this.hands) for (let i = 0; i < STEP_TICKS; i++) sim.play(m, h.play(m.maker, sim.land, this.prey(m.maker, sim.creatures)), [], i, sim.tick);
    sim.advance(); const p = me.maker;
    const signs = sim.signs.filter(({ cue: c, not }) => not !== me && len3(c.x - p.x, c.y - p.y, c.z - p.z) < 52 && seat.signs.take()).map((g) => g.cue); sim.signs = [];
    if (signs.length) { const bytes = encodeSigns({ tick: sim.tick, signs }); this.send(this.down, () => this.guest.takeSigns(decodeSigns(bytes)!)); }
    const cells = sim.land.take(); if (cells.length) { const bytes = encodeChanges({ rev: ++this.rev, cells: cells as CellChange[] }); this.send(this.down, () => this.guest.takeEdits(decodeChanges(bytes)!)); }
    const told = sim.told.filter((t) => (t.to ? t.to === me : t.not !== me) && (!["hit", "splash", "defeated"].includes(t.event.type) || len2((t.event as { x: number }).x - p.x, (t.event as { z: number }).z - p.z) < 64)).map((t) => structuredClone(t.event)); sim.told = []; sim.said = [];
    if (told.length) this.send(this.down, () => this.guest.takeEvents(told));
    if (now % SNAP_STEPS === 0) {
      this.pictures.refresh(sim); const cracks = [...sim.members].filter((m) => m.digging), { gone, things } = this.pictures.news(seat.known, me.id, p), pack = packSlots(p.slots), text = pack.join(), { ack } = seat;
      if (text !== seat.packSent) { seat.packSent = text; this.send(this.down, () => this.guest.takePack({ ack, slots: pack })); }
      const bytes = encodePicture({ tick: sim.tick, dayTick: sim.dayTick, days: sim.days, self: selfOf(p, ack, me.moved, null), gone, things }); this.send(this.down, () => this.guest.takePicture(decodePicture(bytes)!));
      const near = cracks.filter((o) => o !== me && len2(o.digging!.x - p.x, o.digging!.z - p.z) < 40).map((o) => ({ type: "digProgress", ...o.digging! }) as SimEvent); if (near.length) this.send(this.down, () => this.guest.takeEvents(near)); for (const m of cracks) m.digging = null;
    }
    if (now % 4 === 0) { const sites = sim.sites(), text = JSON.stringify(sites); if (text !== this.lamps) { this.lamps = text; const copy = structuredClone(sites); this.send(this.down, () => this.guest.takeLamps(copy)); } }
  }
  private prey(p: { x: number; y: number; z: number }, all: readonly { x: number; y: number; z: number; id: number }[]): { x: number; y: number; z: number } | null { let best = null, at = 16; for (const c of all) { const d = len3(c.x - p.x, c.y - p.y, c.z - p.z); if (d < at) { at = d; best = c; } } return best; }

  /** One frame of your game, `dt` seconds after the last. */
  frame(dt: number): Heard {
    this.owed += dt * 60; const g = this.guest;
    while (this.owed >= 1) {
      this.owed--; this.ms += 1000 / 60; if (this.ms > this.nextHole) { this.standstill = this.ms + 250 + this.r() * 450; this.nextHole = this.standstill + 25000 + this.r() * 40000; this.line.holes++; }
      this.deliver(this.down); this.mine.load(g.player.x, g.player.z, 2); g.step(this.you.play(g.player, this.mine, this.prey(g.player, g.creatures)));
      if (g.outgoing.length >= BATCH_TICKS) { const ticks = structuredClone(g.outgoing.splice(0)), seen = Math.max(0, Math.round(g.playout.at)); this.send(this.up, () => this.seat.push(ticks[0].input.tick, seen, ticks as never)); }
      this.deliver(this.up); if (++this.reached % STEP_TICKS === 0) this.step();
    }
    // As in the app: what happened is told first, and the picture is asked for after it. Its objects are used again, so asking earlier would show the ear a later moment.
    const cues = g.drainCues() as SharedCue[], events = g.drain();
    return { cues, events, view: () => { const v = g.view(this.owed); return { ...v, time: this.ms / 1000, dt, camera: { x: v.eye.x, y: v.eye.y, z: v.eye.z, yaw: v.eye.yaw, pitch: v.eye.pitch } } as unknown as SoundView; } };
  }
}
