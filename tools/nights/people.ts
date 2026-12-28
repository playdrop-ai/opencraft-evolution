/**
 * People of four kinds who live through one night. They have what a person has: keys, a view that turns, eyes that see less in the dark and
 * a moment to think. They never read what a monster is up to, only where it stands once they have seen or heard it.
 */
import { DAY_TICKS, SLOT, makeState, stateId, type PlayerInput } from "../../src/contract";
import { BLOCK, blockDef } from "../../src/content/blocks";
import { CREATURES } from "../../src/content/creatures";
import { itemDef } from "../../src/content/items";
import { NO_INPUT, Sim } from "../../src/sim";
import { Rng, atan2, clamp, cos, len2, len3, sin, turn, wrap, yawTo } from "../../src/sim/num";
import { partner } from "../../src/sim/laying";
import { World } from "../../src/world";

export type Skill = "careless" | "average" | "careful" | "runner";
export type Dress = "bare" | "leather" | "iron";
/** Where the night is spent: on an open meadow, inside a ring of earth without a roof, or in a small house with a door and a torch. */
export type Place = "open" | "fence" | "house";

interface Kind {
  /** Seconds to notice and decide, steps one sees in the dark, how far a hand is off the mark (radians). */
  think: number; sees: number; off: number;
  /** Health at which they run, and at which they turn round again. */
  flees: number; brave: number;
  /** How many they take on at once, and whether they step back between two blows. */
  most: number; steps: boolean;
  /** Steps they stay away from what they do not want to fight. */
  wary: number;
  /** Health or food below which they eat, once nothing is close. */
  eats: number;
  /** How far they stroll while nothing happens. */
  roams: number;
}
export const KINDS: Readonly<Record<Skill, Kind>> = {
  careless: { think: 0.8, sees: 9, off: 0.16, flees: 0, brave: 0, most: 99, steps: false, wary: 0, eats: 9, roams: 24 },
  average: { think: 0.45, sees: 15, off: 0.08, flees: 9, brave: 15, most: 2, steps: false, wary: 8, eats: 15, roams: 12 },
  careful: { think: 0.25, sees: 22, off: 0.04, flees: 14, brave: 18, most: 1, steps: true, wary: 14, eats: 18, roams: 4 },
  /** Never lifts a hand and only gets out of the way. */
  runner: { think: 0.4, sees: 18, off: 0.08, flees: 20, brave: 21, most: 0, steps: false, wary: 16, eats: 18, roams: 6 },
};
export interface Night {
  /** Lived to see the sun, or the minute of the night in which it ended. */
  lived: boolean; minute: number;
  /** Points of harm taken, by whom, and the lowest health. */
  harm: number; by: Record<string, number>; low: number;
  beaten: number; /** Most monsters within 42 steps at once, and on average, and how many of them were after the player. */ crowd: number; mean: number; after: number;
  eaten: number;
}

/** The flattest open grass near the start, as somebody would choose to stand on. */
export function meadow(w: World): [number, number, number] {
  const { x: sx, z: sz } = w.spawn; let best: [number, number, number] = [Math.floor(sx), w.top(sx, sz) + 1, Math.floor(sz)], least = Infinity;
  w.load(sx, sz, 5);
  for (let dx = -56; dx <= 56; dx += 4) for (let dz = -56; dz <= 56; dz += 4) {
    const x = Math.floor(sx) + dx, z = Math.floor(sz) + dz; let lo = 999, hi = 0, bad = 0;
    for (let a = -10; a <= 10; a += 2) for (let b = -10; b <= 10; b += 2) {
      let y = w.top(x + a, z + b); while (y > 1 && !blockDef(w.get(x + a, y, z + b)).solid && blockDef(w.get(x + a, y, z + b)).shape !== "liquid") y--;
      const d = blockDef(w.get(x + a, y, z + b)); lo = Math.min(lo, y); hi = Math.max(hi, y); if (d.key !== "grass_block") bad++;
    }
    const cost = (hi - lo) * 3 + bad + len2(dx, dz) * 0.02;
    if (cost < least) { least = cost; let y = w.top(x, z); while (!blockDef(w.get(x, y, z)).solid) y--; best = [x, y + 1, z]; }
  }
  return best;
}
const RING = [[2, 0], [-2, 0], [0, 2], [0, -2], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [-1, 2], [1, -2], [-1, -2], [2, 2], [2, -2], [-2, 2], [-2, -2]] as const;
/** Clears a floor of three by three and builds round it. */
export function shelter(sim: Sim, [x, y, z]: readonly [number, number, number], what: Place): void {
  if (what === "open") return;
  // Two blocks above the ground outside, so one more where the land rises beside it: nothing on foot gets up two.
  let rise = 0; for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (Math.max(Math.abs(a), Math.abs(b)) === 3) for (let h = 0; h < 3; h++) if (blockDef(sim.world.get(x + a, y + h, z + b)).solid) rise = Math.max(rise, h + 1);
  const wall = what === "fence" ? BLOCK.dirt : BLOCK.oak_planks, high = what === "fence" ? 2 + rise : 3;
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { sim.setBlock(x + a, y - 1, z + b, BLOCK.dirt, 0); for (let h = 0; h < 6; h++) sim.setBlock(x + a, y + h, z + b, 0, 0); }
  for (const [a, b] of RING) for (let h = 0; h < high; h++) sim.setBlock(x + a, y + h, z + b, wall, 0);
  if (what === "fence") return;
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) sim.setBlock(x + a, y + 3, z + b, wall, 0);
  const foot = makeState(BLOCK.oak_door, 0), head = partner(foot, x + 2, y, z)!;
  for (let h = 0; h < 2; h++) sim.setBlock(x + 2, y + h, z, 0, 0);
  sim.half = [x + 2, y + 1, z]; sim.setBlock(x + 2, y, z, foot, 0); sim.setBlock(head.x, head.y, head.z, head.state, 0); sim.half = null;
  sim.setBlock(x - 1, y, z - 1, BLOCK.torch, 0);
}

interface Seen { id: number; kind: string; x: number; y: number; z: number; d: number; until: number }
export class Person {
  readonly k: Kind; readonly rng: Rng; readonly sim: Sim;
  private known = new Map<number, Seen>(); private yaw = 0; private pitch = 0; private to = 0; private next = 0; private goal: [number, number] | null = null;
  private running = false; private plan: Partial<PlayerInput> = {}; private last = 20; private back = 0;
  constructor(readonly w: World, sim: Sim, skill: Skill, readonly home: readonly [number, number, number], readonly place: Place, seed: number) { this.sim = sim; this.k = KINDS[skill]; this.rng = new Rng(seed * 977 + 13); }

  /** What stands in front of the eyes, or makes a noise close by. */
  private look(): void {
    const { sim, k } = this, p = sim.player, now = sim.tick;
    for (const c of sim.creatures) {
      if (!CREATURES[c.kind].hostile) continue;
      const dx = c.x - p.x, dz = c.z - p.z, d = len3(dx, c.y - p.y, dz), ahead = Math.abs(wrap(yawTo(dx, dz) - p.yaw)) < 1.05;
      if (d > k.sees || (!ahead && d > 6)) continue;
      const l = d || 1, ey = p.y + 1.62, ty = c.y + CREATURES[c.kind].height * 0.7;
      if (d > 3 && this.w.raycast(p.x, ey, p.z, dx / l, (ty - ey) / l, dz / l, d - 0.5)) continue;
      this.known.set(c.id, { id: c.id, kind: c.kind, x: c.x, y: c.y, z: c.z, d, until: now + 240 });
    }
    for (const [id, s] of this.known) {
      const c = sim.creatures.find((o) => o.id === id);
      if (!c || s.until < now) { this.known.delete(id); continue; }
      if (s.until - now > 200) { s.x = c.x; s.y = c.y; s.z = c.z; }
      s.d = len2(s.x - p.x, s.z - p.z);
    }
  }
  /** Whether somebody can walk a few steps this way: up one, down three, no water, no wall. 0 is free, 1 is closed. */
  private closed(yaw: number, far = 3.2): number {
    const { w } = this, p = this.sim.player; let y = Math.floor(p.y + 0.2), cost = 0;
    for (let r = 0.8; r <= far; r += 0.8) {
      const x = Math.floor(p.x - sin(yaw) * r), z = Math.floor(p.z - cos(yaw) * r), solid = (h: number) => this.w.boxesAt(x, h, z).length > 0;
      if (!w.isLoaded(x, z)) return 1;
      if (solid(y)) { if (solid(y + 1) || solid(y + 2) || blockDef(w.get(x, y, z)).shape === "rail") return clamp(1.3 - r / far, 0.3, 1); y++; cost += 0.05; } else if (solid(y + 1)) return clamp(1.3 - r / far, 0.3, 1);
      let down = 0; while (down < 4 && !solid(y - 1)) { if (blockDef(w.get(x, y - 1, z)).shape === "liquid") return 0.7; y--; down++; }
      if (down > 3) return 0.9;
      const key = blockDef(w.get(x, y, z)).key; if (key === "cactus" || key === "berry_bush" || key === "campfire") return 0.9;
    }
    return cost;
  }
  /** The best of sixteen ways: toward a goal, away from what is dangerous. */
  private way(goal: readonly [number, number] | null, shun: readonly Seen[]): { yaw: number; good: boolean } {
    const p = this.sim.player; let best = p.yaw, at = -Infinity;
    for (let i = 0; i < 16; i++) {
      const yaw = -Math.PI + (i / 16) * Math.PI * 2, x = p.x - sin(yaw) * 5, z = p.z - cos(yaw) * 5; let v = -this.closed(yaw) * 6;
      if (goal) { const l = len2(goal[0] - p.x, goal[1] - p.z) || 1; v += ((goal[0] - p.x) / l * -sin(yaw) + (goal[1] - p.z) / l * -cos(yaw)) * (shun.length ? 0.35 : 1.5); }
      for (const f of shun) { const d = Math.min(len2(f.x - x, f.z - z), len2(f.x - (p.x + x) / 2, f.z - (p.z + z) / 2) + 1); v -= 14 / (d + 1) * (f.kind === "skeleton" ? 0.7 : 1); }
      v += 0.12 * cos(wrap(yaw - this.to));
      if (v > at) { at = v; best = yaw; }
    }
    return { yaw: best, good: at > -5 };
  }
  private slot(test: (key: string) => boolean): number { return this.sim.player.slots.findIndex((s, i) => i < SLOT.pack && !!s && test(s.item)); }

  private decide(): void {
    const { sim, k } = this, p = sim.player, foes = [...this.known.values()].sort((a, b) => a.d - b.d), close = foes.filter((f) => f.d < 12), inside = this.place !== "open", hx = this.home[0] + 0.5, hz = this.home[2] + 0.5;
    const hit = p.health < this.last - 0.4; this.last = p.health;
    this.running = this.running ? p.health < k.brave && foes.some((f) => f.d < 24) : p.health <= k.flees && foes.length > 0;
    const sword = Math.max(0, this.slot((i) => i.endsWith("_sword"))), bread = this.slot((i) => !!itemDef(i)?.meal), out: Partial<PlayerInput> = { slot: sword };
    const near = foes.find((f) => f.d < 3.4 && Math.abs(f.y - p.y) < 2.2), shun = this.running ? foes : foes.length > k.most ? close : k.wary > 10 && p.health < k.flees ? foes.filter((f) => f.kind === "skeleton" && f.d < 20) : [];
    const hungry = bread >= 0 && p.food < 20 && (p.health < k.eats || p.food < 8 || (k.eats > 14 && p.food < 18));
    const strike = (f: Seen): void => { const t = CREATURES[f.kind as "zombie"].height * 0.6; this.to = yawTo(f.x - p.x, f.z - p.z) + this.rng.range(-k.off, k.off); this.pitch = clamp(atan2(f.y + t - p.y - 1.62, Math.max(0.3, f.d)), -1.2, 1.2) + this.rng.range(-k.off, k.off) * 0.6; out.primary = true; };
    if (inside) {
      // Behind walls one stays where one is, and strikes whatever gets in.
      if (near && this.w.raycast(p.x, p.y + 1.6, p.z, (near.x - p.x) / near.d, 0, (near.z - p.z) / near.d, Math.max(0.1, near.d - 0.1)) === null) strike(near); // not the door in front of it
      else if (hungry) { out.slot = bread; out.secondary = true; } else this.to = p.yaw + this.rng.range(-1.2, 1.2);
      this.plan = out; return;
    }
    if (hungry && !foes.some((f) => f.d < (k.wary ? 7 : 4)) && !(this.running && foes.some((f) => f.kind === "skeleton" && f.d < 14))) { out.slot = bread; out.secondary = true; if (foes.length) { this.to = this.way(null, foes).yaw; out.moveZ = 1; } this.plan = out; return; }
    if (shun.length && (this.running || k.wary)) {
      const { yaw, good } = this.way([hx, hz], shun);
      if (good || !near) { this.to = yaw; out.moveZ = 1; out.sprint = p.food > 8 && (this.running || shun[0].d < 7); this.pitch = 0; this.plan = out; return; }
    }
    if (near) { strike(near); out.moveZ = near.d > 2.6 ? 1 : k.steps && p.cooldown > 6 && near.d < 2.5 && this.closed(p.yaw + Math.PI, 1.6) < 0.3 ? -1 : 0; this.plan = out; return; }
    // Somebody comes: an average hand goes to meet it, a careful one waits with the sword up, a careless one has not noticed.
    const foe = foes[0];
    if (foe && (k.wary || hit)) { this.to = yawTo(foe.x - p.x, foe.z - p.z); this.pitch = 0; out.moveZ = foe.d > 3 && (!k.steps || foe.kind === "skeleton") && (foe.kind !== "skeleton" || foe.d < 14) ? 1 : 0; if (out.moveZ && this.closed(this.to) > 0.3) this.to = this.way([foe.x, foe.z], []).yaw; this.plan = out; return; }
    if (hit && !foe) { this.to = p.yaw + 2; this.plan = out; return; }
    if (!this.goal || len2(this.goal[0] - p.x, this.goal[1] - p.z) < 1.5 || this.back < sim.tick) {
      const a = this.rng.range(0, 6.28), r = this.rng.range(0, k.roams); this.goal = [hx + sin(a) * r, hz + cos(a) * r]; this.back = sim.tick + 60 * this.rng.int(4, 14);
    }
    this.to = this.rng.chance(0.25) ? p.yaw + this.rng.range(-1, 1) : this.way(this.goal, []).yaw; this.pitch = -0.1; out.moveZ = this.rng.chance(0.7) ? 1 : 0;
    this.plan = out;
  }
  input(): PlayerInput {
    const { sim } = this, p = sim.player;
    if (sim.tick % 15 === 0) this.look();
    if (sim.tick >= this.next) { this.decide(); this.next = sim.tick + Math.round(this.k.think * 60 * this.rng.range(0.7, 1.3)); }
    // A hand turns the view by five radians a second at most.
    this.yaw = turn(p.yaw, this.to, 5 / 60);
    const { plan } = this, moving = (plan.moveZ ?? 0) !== 0, x = Math.floor(p.x - sin(this.yaw) * 0.75), z = Math.floor(p.z - cos(this.yaw) * 0.75), y = Math.floor(p.y + 0.2);
    const step = moving && p.ground && this.w.boxesAt(x, y, z).length > 0 && this.w.boxesAt(x, y + 1, z).length === 0;
    return { ...NO_INPUT, tick: sim.tick, yaw: this.yaw, pitch: this.pitch, ...plan, jump: step || p.liquid !== 0 };
  }
}

export interface Order { seed: number; skill: Skill; dress: Dress; place: Place; day?: number; sword?: string; bread?: number }
export const FROM = 0.5, TO = 0.995;
export function night({ seed, skill, dress, place, day = 0, sword = "stone_sword", bread = 6 }: Order, watch?: (sim: Sim, me: Person) => void): Night {
  const w = new World(seed), home = meadow(w), sim = new Sim({ world: w, spawn: { x: home[0] + 0.5, y: home[1], z: home[2] + 0.5 }, waylamps: w.waylamps });
  for (let i = 0; i < 3; i++) sim.step();
  const p = sim.player; p.x = home[0] + 0.5; p.y = p.peak = home[1]; p.z = home[2] + 0.5; shelter(sim, home, place);
  p.slots[0] = { item: sword, count: 1 }; p.slots[1] = { item: "bread", count: bread };
  if (dress !== "bare") ["helmet", "chestplate", "leggings", "boots"].forEach((k, i) => { p.slots[SLOT.armor + i] = { item: `${dress}_${k}`, count: 1 }; });
  sim.days = day; sim.dayTick = Math.round(FROM * DAY_TICKS); sim.rng = new Rng(seed * 7 + 1);
  const me = new Person(w, sim, skill, home, place, seed), out: Night = { lived: true, minute: 0, harm: 0, by: {}, low: 20, beaten: 0, crowd: 0, mean: 0, after: 0, eaten: 0 }, start = sim.tick; let looks = 0;
  while (sim.phase < TO && sim.phase >= FROM) {
    if (sim.tick % 60 === 0) w.load(p.x, p.z, 4);
    sim.step(me.input());
    for (const e of sim.drain()) {
      if (e.type === "hurt" && e.target === p.id) {
        out.harm += e.amount;
        const by = e.by === "hit" || e.by === "shot" ? (e.by === "shot" ? "skeleton" : sim.creatures.filter((c) => CREATURES[c.kind].hostile && c.action === "strike" && c.actionTick >= sim.tick - 3).sort((a, b) => len2(a.x - p.x, a.z - p.z) - len2(b.x - p.x, b.z - p.z))[0]?.kind ?? "hit") : e.by;
        out.by[by] = (out.by[by] ?? 0) + e.amount;
      }
    }
    sim.drainCues();
    if (sim.stats.faints) { out.lived = false; out.low = 0; break; }
    out.low = Math.min(out.low, p.health);
    if (sim.tick % 60 === 0) { const l = sim.creatures.filter((c) => CREATURES[c.kind].hostile && len2(c.x - p.x, c.z - p.z) < 42 && Math.abs(c.y - p.y) < 14); looks++; out.mean += l.length; out.crowd = Math.max(out.crowd, l.length); out.after += l.filter((c) => c.angry > 0).length; }
    watch?.(sim, me);
  }
  out.minute = (sim.tick - start) / 3600; out.mean /= Math.max(1, looks); out.after /= Math.max(1, looks);
  out.beaten = Object.values(sim.stats.beaten).reduce((a, b) => a + (b ?? 0), 0); out.eaten = sim.stats.meals;
  return out;
}
void stateId;
