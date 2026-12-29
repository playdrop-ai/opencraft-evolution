/** Shared body and mind parts for every creature. Each kind adds its own `think` on top, at 20 Hz. */
import { ZOMBIE_WINDUP, type ActionId, type CreatureKind, type Vec3 } from "../../contract";
import { blockDef } from "../../content/blocks";
import { CREATURES } from "../../content/creatures";
import type { Sim } from "../sim";
import type { Maker } from "../maker";
import { blocked, liquidAt, moveBody, type Contact } from "../body";
import { approach, clamp, cos, len2, len3, sin, turn, wrap, yawTo } from "../num";
import { BODY, BROOD, SDT, SPAWN } from "../tuning";
import { lampLight } from "../hush";
import { inPeace } from "../peace";
import { harm } from "../vitals";
import { isAjar } from "../variants";
import { cellOf, findWay, straight, type Step } from "./ground";

/** Plain numbers and strings only, so a creature saves and hashes as it stands. */
export interface Creature {
  id: number; kind: CreatureKind;
  x: number; y: number; z: number; px: number; py: number; pz: number;
  yaw: number; pyaw: number; pitch: number; ppitch: number;
  vx: number; vy: number; vz: number;
  action: ActionId; actionTick: number;
  stride: number; hurt: number; tint: number;
  health: number; ground: boolean; stuck: number;
  /** Highest point since it left the ground. */
  peak: number;
  /** What it is up to, and seconds left before it thinks again. */
  mood: string; clock: number;
  /** Seconds until it can use its special trick again. */
  cool: number;
  tx: number; ty: number; tz: number;
  herd: number;
  trust: number; friend: boolean;
  /** Whose friend it is, as Sim.whose() says, and whether it was told to stay. */
  owner: string; sit: boolean;
  /** Seconds it still burns, and seconds until its wool has grown again or its next egg comes. */
  fire: number; bare: number;
  /** Seconds it stays angry, and the creature it goes for, or 0 for a maker. */
  angry: number; prey: number;
  /** Harm the Dimming has taken over a flame. */
  carried: number;
  age: number;
  /** The way it walks, and seconds until it looks for another. */
  way: Step[]; ask: number;
  /** Fed by somebody, or born to such a one: it does not go when everybody is far away. */
  kept: boolean;
  /** Seconds it stays in the mood for a young one, seconds until it can be again, seconds until it is grown itself, and whom it follows till then. */
  fond: number; rest: number; young: number; parent: number;
}
/** What saves from before animals could be raised do not know. */
export function complete(c: Creature): Creature { c.kept ??= false; c.fond ??= 0; c.rest ??= 0; c.young ??= 0; c.parent ??= 0; return c; }

export interface Behaviour {
  /** `d` is the flat distance to the maker. */
  think(sim: Sim, c: Creature, d: number): void;
  /** Changes incoming damage, or reacts to it. `light` marks a Glow Arrow. */
  struck?(sim: Sim, c: Creature, amount: number, fromX: number, fromZ: number, light: boolean): number;
}

export function createCreature(sim: Sim, kind: CreatureKind, x: number, y: number, z: number, herd = 0): Creature {
  const yaw = sim.rng.range(-3.1, 3.1), lays = CREATURES[kind].lays;
  return {
    id: sim.newId(), kind, x, y, z, px: x, py: y, pz: z, yaw, pyaw: yaw, pitch: 0, ppitch: 0, vx: 0, vy: 0, vz: 0,
    action: "idle", actionTick: sim.tick, stride: 0, hurt: 0, tint: sim.rng.next(), health: CREATURES[kind].health, ground: false, stuck: 0, peak: y,
    mood: "idle", clock: sim.rng.range(0.5, 2.5), cool: 0, tx: x, ty: y, tz: z, herd, trust: 0, friend: false, owner: "", sit: false,
    fire: 0, bare: lays ? sim.rng.range(lays.every[0], lays.every[1]) : 0, angry: 0, prey: 0, carried: 0, age: 0, way: [], ask: 0,
    kept: false, fond: 0, rest: 0, young: 0, parent: 0,
  };
}

export function act(sim: Sim, c: Creature, action: ActionId): void { if (c.action !== action) { c.action = action; c.actionTick = sim.tick; } }
export function feel(c: Creature, mood: string, secs: number): void { c.mood = mood; c.clock = secs; }
export const far = (c: { x: number; z: number }, x: number, z: number) => len2(c.x - x, c.z - z);
export const makerSeen = (sim: Sim) => sim.player.health > 0 && sim.player.shield < 60 && sim.mode === "journey" && !inPeace(sim.player, sim.player.x, sim.player.z);
/** Nothing solid between two pairs of eyes. */
export function sees(sim: Sim, c: Creature, p: { x: number; y: number; z: number }, high = BODY.eye): boolean {
  const ey = c.y + boxOf(c).height * 0.85, dx = p.x - c.x, dy = p.y + high - ey, dz = p.z - c.z, d = len3(dx, dy, dz);
  return d < 0.8 || sim.world.raycast(c.x, ey, c.z, dx / d, dy / d, dz / d, d - 0.4) === null;
}

/** How large it is as a share of a grown one. */
export const share = (c: { young: number }): number => (c.young > 0 ? BROOD.size : 1);
/** Half its width and its height, as blades and arrows find it. A young one has less of both. */
export const boxOf = (c: Creature): { half: number; height: number } => { const { half, height } = CREATURES[c.kind], k = share(c); return { half: half * k, height: height * k }; };
/** Health of one that nothing has happened to. */
export const mostHealth = (c: Creature): number => { const def = CREATURES[c.kind]; return Math.max(1, Math.round(((c.friend && def.tameHealth) || def.health) * share(c))); };
/** Everybody on foot is slim enough for a gap of one block, whatever their picture looks like. */
export const girth = (c: Creature) => Math.min(CREATURES[c.kind].half, 0.45) * share(c);
const cells = (c: Creature) => Math.ceil(boxOf(c).height - 0.05);

/** Stops a walker at the brink of a long drop, at deep water, at whatever burns or stings, or where the world has not loaded. */
function footing(sim: Sim, c: Creature, yaw: number, wade: boolean): boolean {
  const reach = girth(c) + 0.55, x = Math.floor(c.x - sin(yaw) * reach), z = Math.floor(c.z - cos(yaw) * reach), y = Math.floor(c.y + 0.2);
  if (!sim.world.isLoaded(x, z)) return false;
  for (let d = -1; d <= 3; d++) {
    const s = sim.world.get(x, y - d, z), def = blockDef(s);
    if (def.hurts !== undefined || def.key === "lava") return false;
    if (def.shape === "liquid") return wade;
    if (def.solid && !isAjar(s)) return true;
  }
  return false;
}

/** One 20 Hz step on foot: turn, push forward, fall, float in water, hop up a block when stuck. */
export function walk(sim: Sim, c: Creature, yaw: number, speed: number, opts: { wade?: boolean; turn?: number } = {}): Contact {
  c.yaw = turn(c.yaw, yaw, (opts.turn ?? 6) * SDT);
  // Whoever is wet already may wade on, or it would never get out again.
  const wet = liquidAt(sim.world, c.x, c.y + 0.2, c.z) !== 0;
  const facing = Math.abs(wrap(yaw - c.yaw)) < 1.2 ? 1 : 0.25, go = speed > 0 && footing(sim, c, c.yaw, wet || (opts.wade ?? false));
  const s = go ? speed * facing * (wet ? 0.6 : 1) : 0;
  c.vx = approach(c.vx, -sin(c.yaw) * s, 26 * SDT); c.vz = approach(c.vz, -cos(c.yaw) * s, 26 * SDT);
  if (speed > 0 && !go) c.stuck += SDT;
  const hit = fall(sim, c);
  if (speed > 0 && (hit.x || hit.z) && (c.ground || wet)) {
    // Up a single block, and never a hop at a wall or a fence that is too high anyway.
    if (wet || !blocked(sim.world, c.x - sin(c.yaw) * 0.4, c.y + 1.02, c.z - cos(c.yaw) * 0.4, girth(c), boxOf(c).height)) c.vy = 7.6;
    c.stuck += SDT * 2;
  } else if (go) c.stuck = Math.max(0, c.stuck - SDT * 0.5);
  return hit;
}
/** Gravity and collision for a body on foot. */
export function fall(sim: Sim, c: Creature): Contact {
  const { height } = boxOf(c), wet = liquidAt(sim.world, c.x, c.y + height * 0.4, c.z) !== 0;
  c.vy = wet ? approach(c.vy, 1.6, 30 * SDT) : Math.max(c.kind === "chicken" ? -2 : -30, c.vy - 24 * SDT);
  const b = { x: c.x, y: c.y, z: c.z, half: girth(c), height };
  const hit = moveBody(sim.world, b, c.vx * SDT, c.vy * SDT, c.vz * SDT, 0.55, c.ground && c.vy <= 0);
  c.stride += len2(b.x - c.x, b.z - c.z);
  c.x = b.x; c.y = b.y; c.z = b.z; c.ground = hit.floor;
  if (hit.floor || hit.ceiling) c.vy = 0;
  if (hit.x) c.vx = 0;
  if (hit.z) c.vz = 0;
  if (wet || c.kind === "chicken" || c.kind === "spider") c.peak = c.y;
  else if (!hit.floor) c.peak = Math.max(c.peak, c.y);
  else { sim.trample(c.x, c.y, c.z, c.peak - c.y); const deep = Math.ceil(c.peak - c.y - 3.5); c.peak = c.y; if (deep > 0) sim.wound(c, deep); }
  return hit;
}
/** One 20 Hz step in the air toward a wanted velocity. */
export function fly(sim: Sim, c: Creature, gx: number, gy: number, gz: number, accel: number, faceMove = true): Contact {
  const dx = gx - c.vx, dy = gy - c.vy, dz = gz - c.vz, d = len3(dx, dy, dz), step = accel * SDT, k = d <= step ? 1 : step / d;
  c.vx += dx * k; c.vy += dy * k; c.vz += dz * k;
  const def = CREATURES[c.kind], b = { x: c.x, y: c.y, z: c.z, half: Math.min(def.half, 0.7), height: Math.min(def.height, 1.8) };
  const hit = moveBody(sim.world, b, c.vx * SDT, c.vy * SDT, c.vz * SDT, 0, false);
  c.stride += len3(b.x - c.x, b.y - c.y, b.z - c.z);
  c.x = b.x; c.y = b.y; c.z = b.z; c.ground = hit.floor; c.peak = c.y;
  if (faceMove && len2(c.vx, c.vz) > 0.3) c.yaw = turn(c.yaw, yawTo(c.vx, c.vz), 4 * SDT);
  c.pitch = clamp(c.vy * 0.08, -0.6, 0.6);
  return hit;
}
/** Flies toward a point, easing in, and climbs when a wall is in the way. */
export function flyTo(sim: Sim, c: Creature, x: number, y: number, z: number, speed: number, accel: number, faceMove = true): number {
  const dx = x - c.x, dy = y - c.y, dz = z - c.z, d = len3(dx, dy, dz), s = d < 0.01 ? 0 : Math.min(speed, d * 2) / d;
  const hit = fly(sim, c, dx * s, dy * s, dz * s, accel, faceMove);
  if (hit.x || hit.z) c.vy = Math.max(c.vy, speed * 0.7);
  return d;
}

/** Whether a wild animal that goes there would be the second one around somebody. A herd grazes in sight, not between the feet. */
function crowds(sim: Sim, c: Creature, x: number, z: number): boolean {
  const p = sim.player;
  if (c.friend || c.kept || CREATURES[c.kind].hostile || len2(x - p.x, z - p.z) >= SPAWN.room) return false;
  return sim.creatures.some((o) => o !== c && !o.friend && !o.kept && !CREATURES[o.kind].hostile && !CREATURES[o.kind].spawn.water && far(o, p.x, p.z) < SPAWN.room);
}
/** Idle, then stroll to a new spot near home, then idle again. `drawn` is the share of strolls that lead somewhere: to where a maker is, by smell. */
export function wander(sim: Sim, c: Creature, speed: number, range: number, opts: { wade?: boolean; drawn?: number } = {}): void {
  const r = sim.rng, p = sim.player;
  if (c.mood !== "stroll" && c.mood !== "idle") feel(c, "idle", 0.5);
  if (c.clock <= 0 || c.stuck > 1.2) {
    c.stuck = 0;
    if (c.mood === "idle") { const drawn = !!opts.drawn && r.chance(opts.drawn), a = drawn ? yawTo(c.x - p.x, c.z - p.z) + r.range(-0.6, 0.6) : r.range(0, 6.28), d = drawn ? range : r.range(2, range); c.tx = c.x + sin(a) * d; c.tz = c.z + cos(a) * d; if (crowds(sim, c, c.tx, c.tz)) { const l = far(c, p.x, p.z) || 1; c.tx = c.x + ((c.x - p.x) / l) * d; c.tz = c.z + ((c.z - p.z) / l) * d; } feel(c, "stroll", r.range(2, 6)); }
    else feel(c, "idle", r.range(1.5, 5));
  }
  if (c.mood === "stroll" && far(c, c.tx, c.tz) > 0.8) { walk(sim, c, yawTo(c.tx - c.x, c.tz - c.z), speed, opts); act(sim, c, "walk"); }
  else { if (c.mood === "stroll") feel(c, "idle", r.range(1.5, 5)); walk(sim, c, c.yaw, 0); act(sim, c, "idle"); }
}
export function runFrom(sim: Sim, c: Creature, x: number, z: number, speed: number): void {
  // Dodge sideways when the straight way out is blocked.
  const side = c.stuck > 0.4 ? (c.id % 2 ? 1.2 : -1.2) : 0;
  walk(sim, c, yawTo(c.x - x, c.z - z) + side, speed, { turn: 9 });
  act(sim, c, "run");
}
/** Seconds between two searches for a way. */
const ASK = 1;
/** Walks toward a place, straight where that works and round whatever is in the way where it does not. Returns the flat distance that is left. */
export function goTo(sim: Sim, c: Creature, x: number, y: number, z: number, speed: number, wade = false): number {
  const w = sim.world;
  c.ask -= SDT;
  if (c.ask <= 0) {
    c.ask = ASK + (c.id % 5) * 0.06;
    c.way = straight(w, c.x, c.y, c.z, x, z, cells(c), wade) ? [] : findWay(w, cellOf(c.x, c.y, c.z), cellOf(x, y, z), cells(c), wade);
    c.stuck = 0;
  }
  while (c.way.length && far(c, c.way[0][0] + 0.5, c.way[0][2] + 0.5) < 0.35 && Math.abs(c.way[0][1] - c.y) < 1.1) c.way.shift();
  const next = c.way[0], gx = next ? next[0] + 0.5 : x, gz = next ? next[2] + 0.5 : z;
  walk(sim, c, yawTo(gx - c.x, gz - c.z), speed, { wade, turn: 9 });
  if (c.stuck > 1.5) { c.stuck = 0; c.ask = Math.min(c.ask, 0.2); c.way = []; }
  act(sim, c, speed > CREATURES[c.kind].walk * 1.3 ? "run" : "walk");
  return far(c, x, z);
}
/** Stands still and looks at somebody. */
export function face(sim: Sim, c: Creature, x: number, z: number, action: ActionId = "idle"): void {
  if (far(c, x, z) > 0.2) c.yaw = turn(c.yaw, yawTo(x - c.x, z - c.z), 6 * SDT);
  c.vx = approach(c.vx, 0, 26 * SDT); c.vz = approach(c.vz, 0, 26 * SDT);
  fall(sim, c); act(sim, c, action);
}
/** Whether nothing that a body bumps into stands between two who are in reach of each other. Leaves and grass that only hide are no wall. */
export function openReach(sim: Sim, c: Creature, p: Vec3, high: number): boolean {
  const w = sim.world, y = c.y + Math.min(high, boxOf(c).height * 0.85), dx = p.x - c.x, dy = p.y + high - y, dz = p.z - c.z, n = Math.ceil(len3(dx, dy, dz) / 0.12);
  for (let i = 1; i < n; i++) {
    const x = c.x + dx * i / n, v = y + dy * i / n, z = c.z + dz * i / n, a = Math.floor(x), b = Math.floor(v), e = Math.floor(z);
    if (w.boxesAt(a, b, e).some((k) => x > a + k.x0 && x < a + k.x1 && v > b + k.y0 && v < b + k.y1 && z > e + k.z0 && z < e + k.z1)) return false;
  }
  return true;
}
/** Whether a blow would arrive: near enough, about as high, and never through a wall or a closed door. */
function reaches(sim: Sim, c: Creature, p: Maker, d: number, most: number): boolean {
  if (d > most || p.y > c.y + CREATURES[c.kind].height + 0.4 || p.y + BODY.height < c.y - 0.4) return false;
  return openReach(sim, c, p, BODY.eye) || openReach(sim, c, p, BODY.height / 2);
}
/** A blow at the maker, if one is due and in reach. Wolves of theirs take note of who it was. */
export function blow(sim: Sim, c: Creature, p: Maker, d: number, push = 6): boolean {
  const def = CREATURES[c.kind];
  if (c.cool > 0 || !reaches(sim, c, p, d, holds(c.kind) + 0.12)) return false;
  c.cool = def.pause; act(sim, c, "strike"); c.actionTick = sim.tick;
  if (harm(sim, p, def.harm, "hit", c.x, c.z, push, c.kind)) sim.defend(p, c);
  return true;
}
/** Seconds before the end of that from which it turns after nobody, and seconds it stays bent over the blow. */
const BOUND = 0.15, SPENT = 0.2;
/** Metres it comes nearer than its arm's length for a blow, and how far beside a body its hands still find it. */
const LUNGE = 0.2, WIDE = 0.25;
const mauls = (c: Creature): boolean => c.mood === "maul" || c.mood === "spent";
/**
 * A blow with the whole body behind it: the arms go up, it comes on, and what stands before it when they are down is hurt. Whoever is out of
 * the way by then, behind a wall or behind a raised shield, is not. The pause begins with the arms, so blows follow each other as fast as ever.
 * True for as long as it is at it. All it has to remember is in `mood`, `clock` and the place it goes for, which every save knows.
 */
export function maul(sim: Sim, c: Creature, p: Maker, d: number, speed: number, push = 6): boolean {
  const def = CREATURES[c.kind];
  if (c.mood === "spent" && c.clock < SDT / 2) feel(c, "idle", 0);
  if (!mauls(c)) {
    if (c.cool > 0 || Math.abs(wrap(yawTo(p.x - c.x, p.z - c.z) - c.yaw)) > 0.6 || !reaches(sim, c, p, d, holds(c.kind) + 0.12)) return false;
    c.cool = def.pause; feel(c, "maul", ZOMBIE_WINDUP); act(sim, c, "strike"); c.actionTick = sim.tick;
  }
  const comes = c.mood === "maul";
  if (comes && c.clock > BOUND + SDT / 2) { c.tx = p.x; c.tz = p.z; }
  // Slower the nearer it is, so that it ends before them and not in them.
  walk(sim, c, yawTo(c.tx - c.x, c.tz - c.z), comes ? clamp((far(c, p.x, p.z) - holds(c.kind) + LUNGE) / (2 * SDT), 0, speed) : 0, { wade: true, turn: 9 });
  if (!comes || c.clock >= SDT / 2) return true;
  feel(c, "spent", SPENT);
  const dx = p.x - c.x, dz = p.z - c.z, s = sin(c.yaw), k = cos(c.yaw);
  const before = dx * s + dz * k < 0 && Math.abs(dx * k - dz * s) < BODY.half + WIDE;
  if (before && reaches(sim, c, p, len2(dx, dz), holds(c.kind)) && harm(sim, p, def.harm, "hit", c.x, c.z, push, c.kind)) sim.defend(p, c);
  return true;
}
/** Room that whoever attacks leaves between two bodies: an arm's length, so that everybody sees in full what hits them. */
export const ARM = 0.8;
/** From middle to middle: who strikes comes no closer than this, and is pushed back to it. */
export const holds = (kind: CreatureKind): number => CREATURES[kind].half + BODY.half + ARM;
/** How fast a body gives way to another that it stands in, in metres a second when both share one place. Before somebody who walks into it an attacker goes back as fast as they run. */
const GIVES = 3, YIELDS = 9;
/** Bodies do not stand in each other: whoever is too close to another creature or to the maker steps a little aside. It is the place that moves, for legs brake any push within a step. */
export function elbow(sim: Sim, c: Creature): void {
  const half = girth(c), p = sim.player, foe = CREATURES[c.kind].hostile; let ax = 0, az = 0, fast = GIVES;
  const from = (x: number, y: number, z: number, room: number, side: 1 | -1): void => {
    const dx = c.x - x, dz = c.z - z;
    if (Math.abs(y - c.y) > 1.5 || Math.abs(dx) >= room || Math.abs(dz) >= room) return;
    const l = len2(dx, dz), k = Math.max(0, 1 - l / (room * 1.5));
    ax += (l > 0.01 ? dx / l : side) * k; az += (l > 0.01 ? dz / l : 0) * k;
  };
  for (const o of sim.creatures) if (o !== c && !CREATURES[o.kind].flies) from(o.x, o.y, o.z, half + girth(o), c.id > o.id ? 1 : -1);
  if (p.health > 0 && !p.ride) { const x = ax, z = az; from(p.x, p.y, p.z, foe ? holds(c.kind) - 0.05 - (mauls(c) ? LUNGE : 0) : half + BODY.half, 1); if (foe && (x !== ax || z !== az)) fast = YIELDS; }
  if (!ax && !az) return;
  const l = Math.max(1, len2(ax, az)), b = { x: c.x, y: c.y, z: c.z, half, height: boxOf(c).height };
  moveBody(sim.world, b, ax / l * fast * SDT, 0, az / l * fast * SDT, 0, false);
  c.x = b.x; c.z = b.z;
}
/** Top of the ground under a flier, or its own height when nothing is loaded. */
export function groundBelow(sim: Sim, x: number, z: number, from: number): number {
  const bx = Math.floor(x), bz = Math.floor(z);
  if (!sim.world.isLoaded(bx, bz)) return from - 6;
  for (let y = Math.floor(from); y > 0; y--) { const d = blockDef(sim.world.get(bx, y, bz)); if (d.solid || (d.shape === "liquid" && d.id !== 0)) return y + 1; }
  return 0;
}
export const inLight = (sim: Sim, c: Creature) => lampLight(sim, c.x, c.y + 0.4, c.z);
