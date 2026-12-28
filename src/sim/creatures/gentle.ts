/** Cow, pig, sheep, chicken, fish, horse and wolf: those that mean no harm, unless somebody harms a wolf. */
import type { PlayerInput } from "../../contract";
import { CREATURES } from "../../content/creatures";
import { itemDef } from "../../content/items";
import type { Sim } from "../sim";
import { heldItem, type Maker } from "../maker";
import { blocked, liquidAt, moveBody } from "../body";
import { takeFrom } from "../inventory";
import { approach, clamp, cos, len2, sin, turn } from "../num";
import { DT, SDT } from "../tuning";
import { WATER } from "../variants";
import { stateId } from "../../contract";
import { wear } from "../vitals";
import { act, blow, face, fall, far, feel, fly, goTo, makerSeen, mostHealth, runFrom, wander, type Behaviour, type Creature } from "./brain";
import { courts, keep, nourish, raised, sated, trots } from "./brood";
import { retrieve } from "./fetch";
import { stands } from "./ground";

/** A pig will follow either scent. Only the raw crop is feed. */
const favourite = (c: Creature, item: string | null): boolean =>
  item !== null && (item === CREATURES[c.kind].likes || (c.kind === "pig" && item === "carrot"));

/** Steps from which an animal sees what somebody holds. */
const NOTICES = 9;
const tempted = (sim: Sim, c: Creature, d: number): boolean => {
  const p = sim.player;
  return !c.friend && d < NOTICES && Math.abs(p.y - c.y) < 4 && p.health > 0 && favourite(c, heldItem(p));
};
/** Runs from whatever struck it, together with those of its herd that saw it. */
function scare(sim: Sim, c: Creature, x: number, z: number): void {
  for (const o of sim.creatures) if (o === c || (o.kind === c.kind && o.herd === c.herd && c.herd && far(o, c.x, c.z) < 8)) { feel(o, "scared", o === c ? 5 : 2.5); o.tx = x; o.tz = z; o.way = []; }
}
/** What all of them do. True when that was all there was to do in this step. */
function common(sim: Sim, c: Creature, d: number): boolean {
  const def = CREATURES[c.kind], p = sim.player;
  if (c.fire > 0 && c.mood !== "scared") { feel(c, "scared", 2); c.tx = c.x + sin(c.id) * 3; c.tz = c.z + cos(c.id) * 3; }
  if (c.mood === "scared") { if (c.clock > 0) { runFrom(sim, c, c.tx, c.tz, def.run); return true; } feel(c, "idle", 1); }
  if (courts(sim, c)) return true;
  if (!tempted(sim, c, d)) return trots(sim, c);
  if (d > 2) goTo(sim, c, p.x, p.y, p.z, def.walk * 1.6); else face(sim, c, p.x, p.z);
  return true;
}
const flees = (sim: Sim, c: Creature, amount: number, x: number, z: number): number => { scare(sim, c, x, z); return amount; };

const grazer: Behaviour = { think(sim, c, d) { if (!common(sim, c, d)) wander(sim, c, CREATURES[c.kind].walk, 8); }, struck: flees };
export const cow = grazer, pig = grazer;

/** Shorn, it looks for grass, and every mouthful brings its wool nearer. */
export const sheep: Behaviour = {
  think(sim, c, d) {
    c.bare = Math.max(0, c.bare - SDT);
    if (common(sim, c, d)) return;
    if (c.mood === "graze") { face(sim, c, c.x, c.z, "eat"); if (c.clock <= 0) { c.bare = Math.max(0, c.bare - 40); feel(c, "idle", 2); } return; }
    wander(sim, c, CREATURES.sheep.walk, 8);
    if (c.mood === "idle" && c.clock <= SDT && sim.rng.chance(c.bare > 0 ? 0.5 : 0.15) && sim.familyUnder(c.x, c.y, c.z) === "earth") feel(c, "graze", 2);
  },
  struck: flees,
};
export const chicken: Behaviour = {
  think(sim, c, d) {
    const { item, every } = CREATURES.chicken.lays!;
    if (c.young <= 0) c.bare -= SDT;
    if (c.bare <= 0) { c.bare = sim.rng.range(every[0], every[1]); sim.toss(item, 1, c.x, c.y + 0.3, c.z); }
    if (!common(sim, c, d)) wander(sim, c, CREATURES.chicken.walk, 7);
  },
  struck: flees,
};

const inWater = (sim: Sim, x: number, y: number, z: number) => stateId(sim.world.get(Math.floor(x), Math.floor(y), Math.floor(z))) === WATER;
/** Keeps to its water, turns at the shore, and darts off when somebody swims close. On dry land it does not last. */
export const fish: Behaviour = {
  think(sim, c, d) {
    const p = sim.player, r = sim.rng;
    if (!inWater(sim, c.x, c.y + 0.1, c.z)) {
      if (c.ground) c.vy = 3;
      fall(sim, c); act(sim, c, "hurt"); c.stuck += SDT;
      if (c.stuck > 8) { c.stuck = 6; sim.wound(c, 1); }
      return;
    }
    if (c.stuck > 0) c.stuck = 0;
    if (d < 2.5 && c.mood !== "scared" && Math.abs(p.y - c.y) < 2.5) { feel(c, "scared", 1.5); c.tx = c.x * 2 - p.x; c.tz = c.z * 2 - p.z; c.ty = c.y; }
    if (c.clock <= 0) { feel(c, "swim", r.range(2, 5)); const a = r.range(0, 6.28); c.tx = c.x + sin(a) * 5; c.tz = c.z + cos(a) * 5; c.ty = c.y + r.range(-1.5, 1.5); }
    const speed = c.mood === "scared" ? CREATURES.fish.run : CREATURES.fish.walk, l = len2(c.tx - c.x, c.tz - c.z) || 1;
    let gx = (c.tx - c.x) / l * speed, gz = (c.tz - c.z) / l * speed, gy = clamp(c.ty - c.y, -0.6, 0.6);
    if (l < 0.6 || !inWater(sim, c.x + gx * 0.4 + Math.sign(gx) * 0.3, c.y, c.z + gz * 0.4 + Math.sign(gz) * 0.3)) { gx = gz = 0; c.clock = Math.min(c.clock, 0.3); }
    if (gy > 0 && !inWater(sim, c.x, c.y + 0.6, c.z)) gy = c.vy = 0;
    fly(sim, c, gx, gy, gz, 6);
    act(sim, c, "swim");
  },
};

/** Room that a horse and whoever sits on it take up together, and how high that is. */
export const RIDER = { half: 0.45, height: 2.9, seat: 1.15 } as const;
export const horse: Behaviour = {
  think(sim, c, d) {
    if (sim.player.ride === c.id) return;                                // steered at 60 Hz by ridden()
    if (common(sim, c, d)) return;
    // A tame one waits about where it was left.
    wander(sim, c, CREATURES.horse.walk, c.friend ? 3 : 10);
  },
  struck: flees,
};
export const roomToRide = (sim: Sim, c: Creature): boolean => !blocked(sim.world, c.x, c.y + 0.05, c.z, RIDER.half, RIDER.height);
/**
 * One 60 Hz step on a horse: forward and back with the keys, always toward where the rider looks. It steps up a block without a
 * jump and clears one and a half with it.
 */
export function ridden(sim: Sim, p: Maker, c: Creature, input: PlayerInput): void {
  c.px = c.x; c.py = c.y; c.pz = c.z; c.pyaw = c.yaw; c.ppitch = c.pitch;
  const mz = clamp(input.moveZ, -1, 1), mx = clamp(input.moveX, -1, 1), wet = liquidAt(sim.world, c.x, c.y + 0.7, c.z) !== 0, def = CREATURES.horse;
  c.yaw = turn(c.yaw, p.yaw - mx * 0.7, 3.4 * DT);
  const speed = (mz > 0 || (mx && !mz) ? (input.sprint || mz <= 0 ? def.run * (mz > 0 ? 1 : 0.4) : def.run * 0.8) : mz < 0 ? -2 : 0) * (wet ? 0.35 : 1), pull = (c.ground ? 13 : 4) * DT;
  c.vx = approach(c.vx, -sin(c.yaw) * speed, pull); c.vz = approach(c.vz, -cos(c.yaw) * speed, pull);
  if (input.jump && c.ground && !p.jumpWas) { c.vy = 9.4; c.ground = false; }
  c.vy = wet ? approach(c.vy, 1.4, 20 * DT) : Math.max(-40, c.vy - 28 * DT);
  const was = c.ground, b = { x: c.x, y: c.y, z: c.z, half: RIDER.half, height: RIDER.height };
  const hit = moveBody(sim.world, b, c.vx * DT, c.vy * DT, c.vz * DT, 1.05, was && c.vy <= 0), gone = len2(b.x - c.x, b.z - c.z);
  c.stride += gone; c.x = b.x; c.y = b.y; c.z = b.z; c.ground = hit.floor;
  if (hit.floor || hit.ceiling) c.vy = 0;
  if (hit.x) c.vx = 0;
  if (hit.z) c.vz = 0;
  if (hit.floor && !was) { const deep = c.peak - c.y; sim.trample(c.x, c.y, c.z, deep, p.id); if (deep > 5) sim.landed(p, deep - 2.5); }
  c.peak = hit.floor || wet ? c.y : Math.max(c.peak, c.y);
  c.pitch = clamp(c.vy * 0.05, -0.35, 0.35);
  const pace = len2(c.vx, c.vz);
  act(sim, c, !c.ground && !wet ? "jump" : pace > 4.5 ? "run" : pace > 0.3 ? "walk" : "idle");
  sim.stats.ridden += gone;
  p.x = c.x; p.y = c.y + RIDER.seat; p.z = c.z; p.vx = c.vx; p.vy = c.vy; p.vz = c.vz; p.peak = p.y; p.ground = false; p.ease = 0;
  p.gliding = p.climbing = p.sprinting = p.crouching = false; p.liquid = 0; p.under = liquidAt(sim.world, p.x, p.y + 1.62, p.z) !== 0;
}

/** How far a tame wolf lets its maker go before it runs after them, and before it is simply there. */
const HEEL = 3, LEFT = 18;
export const wolf: Behaviour = {
  think(sim, c, d) {
    const p = sim.player, def = CREATURES.wolf;
    c.angry = Math.max(0, c.angry - SDT);
    if (c.friend) { if (c.sit || !courts(sim, c)) atHeel(sim, c, d); return; }
    if (c.angry > 0 && makerSeen(sim) && d < 28) {
      if (!blow(sim, c, p, d) && d > 0.9) goTo(sim, c, p.x, p.y, p.z, def.run); else if (d <= 0.9) face(sim, c, p.x, p.z, c.cool > def.pause - 0.3 ? "strike" : "idle");
      return;
    }
    if (!common(sim, c, d)) wander(sim, c, def.walk, 10);
  },
  /** A wild one brings its whole pack along. */
  struck(sim, c, amount) {
    if (c.friend) { c.sit = false; return amount; }
    for (const o of sim.creatures) if (o.kind === "wolf" && !o.friend && far(o, c.x, c.z) < 16) { o.angry = 25; o.way = []; o.ask = 0; }
    return amount;
  },
};
function atHeel(sim: Sim, c: Creature, d: number): void {
  const p = sim.player, def = CREATURES.wolf;
  if (c.sit) { c.prey = 0; face(sim, c, c.x, c.z, "sit"); return; }
  if (c.young > 0) c.prey = 0;                                          // too small to help
  const prey = c.prey ? sim.creatures.find((o) => o.id === c.prey) : undefined;
  if (!prey || far(prey, p.x, p.z) > 20) c.prey = 0;
  else {
    const q = far(c, prey.x, prey.z), at = def.half + CREATURES[prey.kind].half + 0.7;
    if (q > at) goTo(sim, c, prey.x, prey.y, prey.z, def.run, true);
    else if (c.cool > 0) face(sim, c, prey.x, prey.z, c.cool > def.pause - 0.3 ? "strike" : "idle");
    else if (Math.abs(prey.y - c.y) < 2) { c.cool = def.pause; act(sim, c, "strike"); sim.strike(prey, def.harm, c.x, c.z, false, p.id); }
    return;
  }
  if (sim.drops.length && retrieve(sim, c, d)) return;
  if (d > LEFT && p.ground) { if (catchUp(sim, c, p)) return; }
  if (d > HEEL || Math.abs(p.y - c.y) > 3) goTo(sim, c, p.x, p.y, p.z, d > 7 ? def.run : 4, true);
  else face(sim, c, p.x, p.z);
}
/** Comes out from behind something close to the maker, where there is room to stand. */
function catchUp(sim: Sim, c: Creature, p: Maker): boolean {
  const y = Math.floor(p.y + 0.2);
  for (const [a, b] of [[2, 0], [-2, 0], [0, 2], [0, -2], [2, 2], [-2, -2], [2, -2], [-2, 2]]) {
    const x = Math.floor(p.x) + a, z = Math.floor(p.z) + b;
    if (!sim.world.isLoaded(x, z)) continue;
    for (const h of [0, 1, -1]) if (stands(sim.world, x, y + h, z, 1, false)) {
      c.x = c.px = x + 0.5; c.y = c.py = c.peak = y + h; c.z = c.pz = z + 0.5; c.vx = c.vy = c.vz = 0; c.way = []; c.ask = 0;
      return true;
    }
  }
  return false;
}

// ---- what somebody can do with them ----------------------------------------------------------------------------------

const isMeat = (item: string): boolean => item === "bone" || /_(beef|pork|mutton|chicken)$/.test(item);
export type Care = "shear" | "tame" | "heal" | "feed" | "sit" | "ride";
/** What a press on an animal comes to with this in the hand, or null when it does not care. */
export function care(sim: Sim, c: Creature, p: Maker, item: string | null): Care | null {
  const def = CREATURES[c.kind], tool = item ? itemDef(item)?.tool?.kind : undefined;
  if (def.shear && tool === "shears") return c.bare > 0 || c.young > 0 ? null : "shear";
  if (!def.trust) return favourite(c, item) && sated(sim, c) !== "rests" ? "feed" : null;
  const full = c.health >= mostHealth(c), food = item !== null && (item === def.likes || (c.kind === "wolf" && isMeat(item)));
  if (!c.friend) return item === def.likes && c.angry <= 0 ? "tame" : null;
  if (food && !full) return "heal";
  // A bone is a treat for a wolf and no meal.
  if (food && item !== "bone" && raised(c) && sated(sim, c) !== "rests") return "feed";
  if (def.ride) return p.ride || food || c.young > 0 ? null : "ride";
  return c.kind === "wolf" && c.owner === sim.whose() && !food ? "sit" : null;
}
/** Carries it out. */
export function tend(sim: Sim, c: Creature, p: Maker, what: Care): boolean {
  const def = CREATURES[c.kind], eats = () => { if (sim.mode === "journey") takeFrom(p.slots, p.slot, 1); act(sim, c, "eat"); c.actionTick = sim.tick; };
  if (what === "ride") {
    if (!roomToRide(sim, c)) { sim.say("ride_tight"); return true; }
    p.ride = c.id; p.grapple = null; p.flying = false; p.jumpWas = true; feel(c, "ridden", 1); c.way = [];
    return true;
  }
  if (what === "shear") {
    const { item, min, max, regrow } = def.shear!;
    c.bare = regrow;
    sim.toss(item, sim.rng.int(min, max), c.x, c.y + 0.7, c.z);
    sim.emit({ type: "sheared", target: c.id, x: c.x, y: c.y, z: c.z });
    wear(sim, p, p.slot);
  } else if (what === "tame") {
    eats(); c.trust++;
    // Two in three have had enough of their food after as many bites as the table says. Nobody is kept waiting for long.
    keep(sim, c);
    if (c.trust >= def.trust || (c.trust >= def.trust - 1 && sim.rng.chance(0.35))) sim.befriended(c);
  } else if (what === "feed") {
    if (sated(sim, c) === "full") { sim.say("pen_full"); return true; }
    eats(); nourish(sim, c);
  } else if (what === "heal") { eats(); c.health = Math.min(mostHealth(c), c.health + 6); } else { c.sit = !c.sit; c.prey = 0; c.way = []; }
  return true;
}
