/** Items lying in the world and shot in flight. Both run at 20 Hz and are drawn through one interpolated list. */
import { followWolf } from "./creatures/fetch";
import { isLamp } from "./variants";
import { blockDef } from "../content/blocks";
import { CREATURES } from "../content/creatures";
import { EMBER_SPARK, isStory, itemDef } from "../content/items";
import type { Sim } from "./sim";
import type { WorldPort } from "./world-port";
import { moveBody, liquidAt } from "./body";
import { rayBox } from "./hands";
import { isSafe } from "./hush";
import { addItem, limitOf } from "./inventory";
import { len2, len3 } from "./num";
import { BODY, DROP, SDT } from "./tuning";
import type { Creature } from "./creatures/brain";
import type { Maker } from "./maker";
import { boxOf, untouchable } from "./creatures/index";

export interface Drop {
  id: number; item: string; count: number;
  x: number; y: number; z: number; px: number; py: number; pz: number;
  vx: number; vy: number; vz: number;
  age: number; hold: number; ground: boolean;
  /** A remote shot follows the room's track. The guest never simulates a second hit. */
  inFlight?: boolean;
  /** Uses a tool or a piece of armor has behind it. */
  wear?: number;
  /** Lost in a faint: it lies there much longer than what was thrown away. */
  fell?: boolean;
  /** Who let it fall, in a world with several makers. */
  by?: number;
  /** Thrown away on purpose, and by whom (0 where there is only one maker). `out`: it has been out of arm's reach of them since. */
  cast?: { by: number; out: boolean };
  /** One tame wolf may chase this throw and carry it back. */
  fetch?: { wolf: number; carrying: boolean };
}
export interface Shot {
  id: number; item: string;
  x: number; y: number; z: number; px: number; py: number; pz: number;
  vx: number; vy: number; vz: number;
  age: number; damage: number; light: boolean; weight: number;
  /** Actor that loosed it. */
  from: number;
  /** An arrow somebody paid for: one that misses can be picked up again. */
  keep?: boolean;
}

const SIZE = 0.13;

/** Whether the middle of a thing is inside something solid. Only the middle counts: its rim may touch land that is not there yet. */
function inside(w: WorldPort, x: number, y: number, z: number): boolean {
  const cx = Math.floor(x), cy = Math.floor(y + SIZE), cz = Math.floor(z);
  if (!blockDef(w.get(cx, cy, cz)).solid) return false;
  const u = x - cx, v = y + SIZE - cy, t = z - cz;
  return w.boxesAt(cx, cy, cz).some((b) => u > b.x0 && u < b.x1 && v > b.y0 && v < b.y1 && t > b.z0 && t < b.z1);
}
/** A block was set where it lay: it comes out on top of that, or else beside it, or else at the next free place above. */
function comeOut(w: WorldPort, d: Drop): void {
  const x = Math.floor(d.x), y = Math.floor(d.y + SIZE), z = Math.floor(d.z);
  const free = (a: number, b: number, c: number) => w.isLoaded(a, c) && !inside(w, a + 0.5, b + 0.05, c + 0.5);
  let up = y + 2;
  while (up < 128 && !free(x, up, z)) up++;
  const near: [number, number, number][] = [[x, y + 1, z], [x + 1, y, z], [x - 1, y, z], [x, y, z + 1], [x, y, z - 1]], at = near.find((s) => free(...s)) ?? [x, up, z];
  d.x = at[0] + 0.5; d.y = at[1] + 0.05; d.z = at[2] + 0.5; d.vx = d.vy = d.vz = 0;
}

/** Picked up, or left lying for too long. What the story needs lies there until somebody comes for it. */
const done = (d: Drop): boolean => d.count <= 0 || (d.age > (d.fell ? DROP.fell : DROP.life) && !isStory(d.item));

/** So far from a thing nothing draws it any more. */
const PULL = DROP.reach + DROP.pull;
/** A thrown thing counts as let go of from here on, and as wanted back when its thrower comes this close again. */
const LET_GO = 1.3, WANTED = 1;
/**
 * Whoever throws something away does not want it back: it neither drifts after them nor jumps into their pack. That ends when they have
 * walked off, or when they step onto it. Friends may take it at once.
 */
export function tendCast(d: Drop, thrower: { x: number; y: number; z: number } | undefined): void {
  if (!d.cast) return;
  if (!thrower) { delete d.cast; return; }
  const flat = len2(thrower.x - d.x, thrower.z - d.z);
  if (flat >= LET_GO) d.cast.out = true;
  if (len3(flat, thrower.y + 0.7 - d.y, 0) > PULL || (d.cast.out && flat < WANTED && Math.abs(thrower.y - d.y) < DROP.reach)) delete d.cast;
}

export function updateDrops(sim: Sim): void {
  const p = sim.player, who = sim.dropper();
  for (const d of sim.drops) {
    d.px = d.x; d.py = d.y; d.pz = d.z; d.age += SDT; d.hold = Math.max(0, d.hold - SDT);
    if (d.fetch && followWolf(sim, d)) continue;
    // Land that is not there holds nothing up. Whatever lies on it waits until it is back, and only its age goes on.
    if (!sim.world.isLoaded(Math.floor(d.x), Math.floor(d.z))) continue;
    const dx = p.x - d.x, dy = p.y + 0.7 - d.y, dz = p.z - d.z, dist = len3(dx, dy, dz);
    if (d.cast?.by === who) tendCast(d, p);
    const free = d.hold <= 0 && d.cast?.by !== who;
    if (free && dist < DROP.reach && p.health > 0) {
      const left = addItem(p.slots, d.item, d.count, d.wear);
      if (left < d.count) { sim.gained(d.item, d.count - left); d.count = left; }
      if (d.count <= 0) continue;
    }
    // Drift gently toward a maker who is close, so nobody has to sweep the ground.
    if (free && dist < PULL && dist > 0.1) { d.vx += dx / dist * 0.9; d.vz += dz / dist * 0.9; }
    if (inside(sim.world, d.x, d.y, d.z)) comeOut(sim.world, d);
    const liquid = liquidAt(sim.world, d.x, d.y + 0.1, d.z), wet = liquid !== 0;
    // Lava takes everything but what the story needs.
    if (liquid === 3 && !isStory(d.item)) { d.count = 0; continue; }
    const drag = wet || d.ground ? 0.7 : 0.97;
    d.vx *= drag; d.vz *= drag;
    d.vy = wet ? Math.min(1.2, d.vy + 0.9) : Math.max(-20, d.vy - 20 * SDT);
    const b = { x: d.x, y: d.y, z: d.z, half: SIZE, height: SIZE * 2 };
    const hit = moveBody(sim.world, b, d.vx * SDT, d.vy * SDT, d.vz * SDT, 0, false);
    d.x = b.x; d.y = b.y; d.z = b.z;
    if (hit.floor || hit.ceiling) d.vy = 0;
    if (hit.x) d.vx = 0;
    if (hit.z) d.vz = 0;
    d.ground = hit.floor;
    // Out of the world is no place for anything: it comes to lie on top of the land.
    if (d.y < -8) { d.y = d.py = sim.world.top(Math.floor(d.x), Math.floor(d.z)) + 1.2; d.vx = d.vy = d.vz = 0; }
  }
  // Neighbouring drops of one kind become a single pile.
  for (let i = 0; i < sim.drops.length; i++) for (let j = i + 1; j < sim.drops.length; j++) {
    const a = sim.drops[i], b = sim.drops[j];
    // What was thrown away stays apart from what is still wanted.
    if (a.item !== b.item || a.fetch || b.fetch || a.wear || b.wear || limitOf(a.item) < 2 || a.count <= 0 || b.count <= 0 || a.cast?.by !== b.cast?.by) continue;
    if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z) < 0.9) { a.count += b.count; a.age = Math.min(a.age, b.age); a.fell ||= b.fell; b.count = 0; }
  }
  if (sim.drops.some(done)) sim.drops = sim.drops.filter((d) => !done(d));
  sim.drops = trimDrops(sim.drops);
}

/**
 * Keeps the ground from filling up. Whoever has the most piles gives way, so nobody ever sweeps up what somebody else put down. Of theirs the
 * oldest joins the nearest pile of its own kind, which loses nothing. Only where each kind lies there once does something go: loose
 * goods before tools, and never what the story needs.
 */
export function trimDrops(drops: Drop[], cap: number = DROP.cap): Drop[] {
  const rank = (d: Drop) => (isStory(d.item) ? 2 : d.fell || d.wear || ["tool", "armor"].includes(itemDef(d.item)?.group ?? "") ? 1 : 0);
  let left = drops;
  while (left.length > cap) {
    const shares = new Map<number, Drop[]>();
    for (const d of left) { const s = shares.get(d.by ?? 0); if (s) s.push(d); else shares.set(d.by ?? 0, [d]); }
    const most = [...shares.values()].reduce((a, b) => (b.length > a.length ? b : a)).sort((a, b) => rank(a) - rank(b) || b.age - a.age || a.id - b.id);
    const kinds = new Map<string, number>(), piles = (d: Drop) => !d.fetch && !d.wear && limitOf(d.item) > 1;
    for (const d of most) if (piles(d)) kinds.set(d.item, (kinds.get(d.item) ?? 0) + 1);
    const goes = most.find((d) => (kinds.get(d.item) ?? 0) > 1 && piles(d)) ?? (rank(most[0]) < 2 ? most[0] : null);
    if (!goes) break;
    const away = (d: Drop) => len3(d.x - goes.x, d.y - goes.y, d.z - goes.z), twins = piles(goes) ? most.filter((d) => d !== goes && d.item === goes.item && piles(d)) : [];
    if (twins.length) { const to = twins.reduce((a, b) => (away(b) < away(a) ? b : a)); to.count += goes.count; to.age = Math.min(to.age, goes.age); }
    left = left.filter((d) => d !== goes);
  }
  return left;
}

/** Steps around the place of a faint in which its things are looked for. */
const PILE = 6;
/**
 * The way back to what a faint has cost, about once a second: it leads to the place of the last one while anything of it lies there,
 * then to what fell before that, and it is over when the last thing is picked up or gone.
 */
export function tendLost(sim: Sim): void {
  const p = sim.player, who = sim.dropper(), mine = sim.drops.filter((d) => d.fell && d.count > 0 && (d.by ?? 0) === who);
  if (!mine.length) { p.fallen = null; return; }
  const by = (a: { x: number; y: number; z: number }) => (d: Drop) => Math.abs(d.x - a.x) < PILE && Math.abs(d.y - a.y) < PILE && Math.abs(d.z - a.z) < PILE;
  const away = (d: Drop) => len3(d.x - p.x, d.y - p.y, d.z - p.z), here = p.fallen && mine.some(by(p.fallen)) ? p.fallen : mine.reduce((a, b) => (away(b) < away(a) ? b : a));
  const wears = mine.filter(by(here)).filter((d) => !isStory(d.item)).map((d) => DROP.fell - d.age);
  p.fallen = { x: here.x, y: here.y, z: here.z, minutes: wears.length ? Math.max(1, Math.ceil(Math.min(...wears) / 60)) : 0 };
}

/** Lets an arrow that can be picked up again lie where its flight ends, `back` from there. A Glow Arrow bursts, and those of the night leave nothing. */
export function layDown(sim: Sim, s: Shot, back: readonly number[] = [0, 0, 0]): void {
  if (s.keep && !s.light) sim.toss(s.item, 1, s.x - back[0], s.y - back[1], s.z - back[2], false).hold = 0.3;
}
/** One arrow or spark, for one slow tick. False when its flight is over. */
function fly(sim: Sim, s: Shot): boolean {
  s.px = s.x; s.py = s.y; s.pz = s.z; s.age += SDT;
  s.vy -= s.weight * SDT;
  const mx = s.vx * SDT, my = s.vy * SDT, mz = s.vz * SDT, far = len3(mx, my, mz);
  // Where the land ends that is there right now it waits as a thing on the ground does, and falls once somebody comes for it.
  if (far < 1e-6 || s.age > 8 || s.y < -8 || !sim.world.isLoaded(Math.floor(s.x), Math.floor(s.z))) { layDown(sim, s); return false; }
  const d = [mx / far, my / far, mz / far];
  const wall = sim.world.raycast(s.x, s.y, s.z, d[0], d[1], d[2], far);
  // Loose plants do not stop a shot. A lamp stops a Glow Arrow, which is how a brazier out of reach is lit.
  const face = wall ? sim.world.get(wall.x, wall.y, wall.z) : 0;
  let at = wall && (blockDef(face).solid || (s.light && isLamp(face))) ? wall.distance : Infinity;
  let prey: Creature | null = null, victim: Maker | null = null;
  // Arrows of the night only look for makers, and those of makers only for creatures.
  if (sim.creatures.some((c) => c.id === s.from) || s.item === EMBER_SPARK) sim.eachMaker((p) => {
    const t = rayBox(s.x, s.y, s.z, d, p, BODY.half + 0.12, BODY.height);
    if (t <= far && t < at && p.health > 0) { at = t; victim = p; }
  });
  else for (const c of sim.creatures) {
    if (untouchable(c)) continue;
    const { half, height } = boxOf(c), t = rayBox(s.x, s.y, s.z, d, c, half + 0.15, height + 0.1);
    if (t <= far && t < at) { at = t; prey = c; }
  }
  if (at > far) { s.x += mx; s.y += my; s.z += mz; return true; }
  s.x += d[0] * at; s.y += d[1] * at; s.z += d[2] * at;
  // A spark goes out in lamplight, so whoever stands inside the circle is out of its reach.
  if (victim) { if (!(s.item === EMBER_SPARK && isSafe(sim, s.x, s.y, s.z))) sim.hurt(victim, s.damage, "shot", s.px, s.pz, 3, sim.creatures.find((c) => c.id === s.from)?.kind); }
  else if (prey) sim.strike(prey, s.damage, s.px, s.pz, s.light, s.from);
  else layDown(sim, s, [d[0] * 0.2, d[1] * 0.2, d[2] * 0.2]);
  if (s.light) sim.burst(s.x, s.y, s.z);
  return false;
}
export function updateShots(sim: Sim): void {
  if (!sim.shots.length) return;
  const gone = new Set<number>();
  for (const s of [...sim.shots]) if (!fly(sim, s)) gone.add(s.id);
  if (gone.size) sim.shots = sim.shots.filter((s) => !gone.has(s.id));
}
