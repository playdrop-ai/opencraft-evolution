/** Zombie, skeleton and spider on foot, Emberwisp and Hushling in the air: what the dark is full of. */
import { CREATURES } from "../../content/creatures";
import { EMBER_SPARK } from "../../content/items";
import { DRAIN, SAFE_LIGHT, SDT } from "../tuning";
import { brightness, lampGuarded, nearestLamp, nearWaylamp } from "../hush";
import { isDimmed, isLamp, setDimmed } from "../variants";
import { approach, len2, len3, sin, cos, yawTo, turn } from "../num";
import type { Sim } from "../sim";
import { act, blow, face, fall, far, feel, fly, flyTo, goTo, groundBelow, holds, inLight, makerSeen, runFrom, sees, wander, type Behaviour, type Creature } from "./brain";

/** Veils and sparks fade once day has come, unless they are deep underground. */
export function fades(sim: Sim, c: Creature): boolean {
  return CREATURES[c.kind].hostile && CREATURES[c.kind].flies && c.kind !== "dimming" && sim.daylight > 0.45 && ((sim.world.light(Math.floor(c.x), Math.floor(c.y + 1), Math.floor(c.z)) >> 12) & 15) > 6;
}
/** Seconds something goes on looking for a maker it has lost sight of. */
const LOSES = 3.5;
/** Steps from which something on foot notices a maker it can see. Once it is after them it follows for a good part more. */
const SIGHT = 16, KEEPS = 1.4;
/** Whether it is after the maker. It has to see them first, keeps on for a while without, and gives up from far away. */
function hunts(sim: Sim, c: Creature, d: number, range: number): boolean {
  c.angry = Math.max(0, c.angry - SDT);
  if (!makerSeen(sim) || d > range * KEEPS || Math.abs(sim.player.y - c.y) > 16) { c.angry = 0; return false; }
  // One look in four steps is enough, and each looks at a time of its own.
  if ((sim.tick / 3 + c.id) % 4 < 1 && d < (c.angry > 0 ? range * KEEPS : range) && sees(sim, c, sim.player)) {
    if (c.angry <= 0) sim.cue({ type: "woken", id: c.id, kind: c.kind, x: c.x, y: c.y, z: c.z });
    c.angry = LOSES;
  }
  return c.angry > 0;
}
const roused = (_sim: Sim, c: Creature, amount: number): number => { c.angry = Math.max(c.angry, LOSES * 2); c.ask = 0; return amount; };

/**
 * A zombie that sees nobody still comes nearer, from this far and up to this close, so that a night is never empty for whoever stays in one
 * place. The nearest of them within `notices` walks straight up, and so every night begins with one that can be seen coming; the others come
 * now and then. Whoever walks on, faster than `still`, leaves no trail, and while one of them is after somebody already, no other is called.
 */
const SMELLS = { near: 12, notices: 36, far: 48, first: 0.8, share: 0.1, still: 3 };
function scent(sim: Sim, c: Creature, d: number): number {
  const p = sim.player;
  if (c.mood !== "idle" || c.clock > 0 || d < SMELLS.near || d > SMELLS.far || p.health <= 0 || p.vx * p.vx + p.vz * p.vz > SMELLS.still * SMELLS.still) return 0;
  if (sim.creatures.some((o) => o.angry > 0 && CREATURES[o.kind].hostile && far(o, p.x, p.z) < SMELLS.far)) return 0;
  return d <= SMELLS.notices && !sim.creatures.some((o) => o !== c && o.kind === "zombie" && far(o, p.x, p.z) < d) ? SMELLS.first : SMELLS.share;
}
/** Comes straight for whoever it sees, slower than a maker walks fast, and never gives up quickly. */
export const zombie: Behaviour = {
  think(sim, c, d) {
    const p = sim.player, def = CREATURES.zombie;
    if (!hunts(sim, c, d, SIGHT)) { wander(sim, c, def.walk, 9, { wade: true, drawn: scent(sim, c, d) }); return; }
    if (blow(sim, c, p, d)) { face(sim, c, p.x, p.z, "strike"); return; }
    if (d > holds("zombie") || Math.abs(p.y - c.y) > 1.6) goTo(sim, c, p.x, p.y, p.z, def.run, true); else face(sim, c, p.x, p.z, c.cool > def.pause - 0.35 ? "strike" : "idle");
  },
  struck: roused,
};

/** How far an arrow may go beside its mark, for every step of the way and at most: close by it hits, from afar it mostly misses whoever keeps moving. */
const SCATTER = { each: 0.08, most: 1.3 };
/** Seconds it takes to draw its bow, the steps it shoots from, the speed of the arrow and its weight. */
const AIM = 1, SHOOTS = 12, ARROW = { speed: 24, weight: 14 };
/** Comes no nearer than it must, steps back from whoever comes close, and shoots when it sees them. */
export const skeleton: Behaviour = {
  think(sim, c, d) {
    const p = sim.player, def = CREATURES.skeleton;
    if (!hunts(sim, c, d, SIGHT)) { wander(sim, c, def.walk, 9); return; }
    const clear = sees(sim, c, p, 1);
    if (c.mood === "aim") {
      face(sim, c, p.x, p.z, "shoot");
      if (c.clock > 0) return;
      if (clear) shoot(sim, c, d);
      feel(c, "wait", 0.6 + (c.id % 3) * 0.2); c.cool = def.pause - AIM;
      return;
    }
    if (d < 5) { runFrom(sim, c, p.x, p.z, def.run); if (c.stuck < 0.8) return; }
    else if (d > SHOOTS || !clear) { goTo(sim, c, p.x, p.y, p.z, def.walk * 1.7); return; }
    if (c.cool <= 0 && clear) { feel(c, "aim", AIM); return; }
    // Between two shots it goes round whoever it shoots at.
    if (c.clock <= 0) { feel(c, "wait", sim.rng.range(0.8, 1.8)); c.trust = sim.rng.chance(0.5) ? 1 : -1; }
    const a = yawTo(c.x - p.x, c.z - p.z) + (c.trust || 1) * 0.5, r = d < 8 ? d + 2 : d;
    goTo(sim, c, p.x - sin(a) * r, c.y, p.z - cos(a) * r, def.walk);
  },
  struck: roused,
};
function shoot(sim: Sim, c: Creature, d: number): void {
  const p = sim.player, r = sim.rng, y = c.y + 1.45, t = Math.max(0.15, d / ARROW.speed), off = Math.min(SCATTER.most, d * SCATTER.each);
  // It aims at where somebody is, not at where they will be: whoever keeps running is mostly missed.
  const x = p.x + r.range(-off, off), z = p.z + r.range(-off, off), ty = p.y + 1.1;
  const s = sin(c.yaw), k = cos(c.yaw);
  sim.emit({ type: "shot", item: "arrow", x: c.x, y, z: c.z });
  sim.addShot({ item: "arrow", x: c.x - s * 0.4, y, z: c.z - k * 0.4, vx: (x - c.x) / t, vy: (ty - y) / t + ARROW.weight * t / 2, vz: (z - c.z) / t, damage: CREATURES.skeleton.harm, light: false, from: c.id, weight: ARROW.weight });
}

/** Brightness from which a spider minds its own business. */
const CALM = 9;
export const spider: Behaviour = {
  think(sim, c, d) {
    const p = sim.player, def = CREATURES.spider;
    if (c.angry <= 0 && brightness(sim, c.x, c.y + 0.5, c.z) >= CALM) { wander(sim, c, def.walk * 0.7, 8); return; }
    if (!hunts(sim, c, d, SIGHT)) { wander(sim, c, def.walk, 9); return; }
    if (blow(sim, c, p, d, 4)) { face(sim, c, p.x, p.z, "strike"); return; }
    if (c.ground && d > 2 && d < 4.5 && c.clock <= 0 && p.y - c.y < 1.5) {
      // A leap covers the last steps at once. One to the side in time and it goes past.
      const l = d || 1;
      feel(c, "leap", sim.rng.range(1.6, 3)); c.vx = (p.x - c.x) / l * 7; c.vz = (p.z - c.z) / l * 7; c.vy = 6; fall(sim, c); act(sim, c, "jump");
      return;
    }
    if (!c.ground && c.mood === "leap" && c.vy > -4 && !climbs(sim, c, p)) { fall(sim, c); act(sim, c, "jump"); return; }
    if (climbs(sim, c, p)) return;
    if (d > holds("spider")) goTo(sim, c, p.x, p.y, p.z, def.run); else face(sim, c, p.x, p.z, c.cool > def.pause - 0.35 ? "strike" : "idle");
  },
  struck: roused,
};
/** Straight up the wall between it and somebody who is higher up. True while it is on the wall. */
function climbs(sim: Sim, c: Creature, p: { x: number; y: number; z: number }): boolean {
  if (p.y - c.y < 0.6 && c.ground) return false;
  const yaw = yawTo(p.x - c.x, p.z - c.z), s = -sin(yaw), k = -cos(yaw);
  const wall = sim.world.raycast(c.x, c.y + 0.2, c.z, s, 0, k, 1);
  if (!wall && (c.ground || c.mood !== "climb")) return false;
  if (!wall) feel(c, "idle", 0);
  c.yaw = turn(c.yaw, yaw, 9 * SDT);
  c.vx = approach(c.vx, s * 2.4, 40 * SDT); c.vz = approach(c.vz, k * 2.4, 40 * SDT); c.vy = 3.4 + 24 * SDT;
  if (wall) c.mood = "climb";
  fall(sim, c); act(sim, c, "climb");
  return true;
}

/** Hovers at arm's length times ten. Backs off when approached, and lobs slow sparks that can be sidestepped. */
export const emberwisp: Behaviour = {
  think(sim, c, d) {
    const p = sim.player, seen = makerSeen(sim) && d < 20 && sees(sim, c, p, 1);
    const bob = sin(sim.tick * 0.03 + c.id) * 0.4, floor = groundBelow(sim, c.x, c.z, c.y);
    if (!seen) {
      if (c.clock <= 0) { feel(c, "drift", sim.rng.range(3, 6)); const a = sim.rng.range(0, 6.28); c.tx = c.x + sin(a) * 6; c.tz = c.z + cos(a) * 6; }
      flyTo(sim, c, c.tx, floor + 1.8 + bob, c.tz, 2.2, 6); act(sim, c, "walk");
      return;
    }
    // Hold a ring between eight and twelve metres, sliding around it.
    const ux = (c.x - p.x) / (d || 1), uz = (c.z - p.z) / (d || 1), want = d < 8 ? 1 : d > 12 ? -1 : 0, side = c.id % 2 ? 1 : -1;
    const gx = ux * want * 4.2 + uz * side * 1.4, gz = uz * want * 4.2 - ux * side * 1.4;
    const hit = fly(sim, c, gx, (Math.max(floor + 2.2, p.y + 1.6) + bob - c.y) * 1.5, gz, 9, false);
    if (hit.x || hit.z) c.vy = 3;
    c.yaw = turn(c.yaw, yawTo(p.x - c.x, p.z - c.z), 5 * SDT);
    if (c.mood === "glow") {                                             // brightens for a beat before it throws
      act(sim, c, "special");
      if (c.clock <= 0) { spark(sim, c); feel(c, "wait", CREATURES.emberwisp.pause * sim.rng.range(1, 1.5)); }
    } else { act(sim, c, "idle"); if (c.clock <= 0 && d < 15) feel(c, "glow", 0.8); }
  },
};
function spark(sim: Sim, c: Creature): void {
  const p = sim.player, dx = p.x - c.x, dy = p.y + 1 - (c.y + 0.3), dz = p.z - c.z, flat = len2(dx, dz), speed = 7, t = Math.max(0.4, flat / speed), weight = 3;
  sim.addShot({ item: EMBER_SPARK, x: c.x, y: c.y + 0.3, z: c.z, vx: dx / t, vy: dy / t + weight * t / 2, vz: dz / t, damage: CREATURES.emberwisp.harm, light: false, from: c.id, weight });
}

/**
 * Drifts through the night toward lamps. Four seconds beside one and it goes dark. A lamp that stands in the light of another
 * holds four times as long, which is why makers set out two. A drained lamp fills it for a while, and then, or with no lamp in
 * reach, it turns to you. It will not cross into steady light, only to its edge. Before it strikes it stands still, spreads its
 * arms and wails, long enough to step away or to strike first.
 */
const GATHERS = 0.9, RESTS = 1.9;
export const hushling: Behaviour = {
  think(sim, c, d) {
    const p = sim.player, hover = groundBelow(sim, c.x, c.z, c.y + 1) + 0.35 + sin(sim.tick * 0.02 + c.id) * 0.15;
    if (c.mood === "torn") { flyTo(sim, c, c.x * 2 - c.tx, hover + 1, c.z * 2 - c.tz, 3.6, 12); act(sim, c, "hurt"); if (c.clock <= 0) feel(c, "drift", 1); return; }
    if (nearWaylamp(sim, c.x, c.z)) { flyTo(sim, c, c.x * 2 - p.x, hover, c.z * 2 - p.z, 3, 6); act(sim, c, "run"); return; }
    c.stuck = Math.max(0, c.stuck - SDT);                                // a flier never gets stuck: this counts how long it stays full
    const lamp = c.stuck > 0 ? null : nearestLamp(sim, c.x, c.y, c.z, 24);
    if (lamp) {
      const lx = lamp[0] + 0.5, lz = lamp[2] + 0.5, left = far(c, lx, lz);
      if (left > 1.7) { flyTo(sim, c, lx, Math.max(hover, lamp[1] - 0.4), lz, 1.7, 5); act(sim, c, "walk"); if (c.mood === "drain") feel(c, "drift", 0); return; }
      if (c.mood !== "drain") feel(c, "drain", lampGuarded(sim, lamp[0], lamp[1], lamp[2]) ? DRAIN.guarded : DRAIN.alone);
      fly(sim, c, 0, 0, 0, 8); c.yaw = turn(c.yaw, yawTo(lx - c.x, lz - c.z), 4 * SDT); act(sim, c, "special");
      if (c.clock <= 0) {
        const s = sim.world.get(lamp[0], lamp[1], lamp[2]);
        if (isLamp(s) && !isDimmed(s)) sim.setBlock(lamp[0], lamp[1], lamp[2], setDimmed(s, true), c.id);
        feel(c, "drift", 1); c.stuck = 80;
      }
      return;
    }
    if (makerSeen(sim) && d < 22) {
      if (inLight(sim, c) >= SAFE_LIGHT + 1) {                           // waits at the edge of the circle
        flyTo(sim, c, c.x * 2 - p.x, hover, c.z * 2 - p.z, 1.6, 6, false); c.yaw = turn(c.yaw, yawTo(p.x - c.x, p.z - c.z), 3 * SDT); act(sim, c, "idle"); return;
      }
      const near = holds("hushling") - 0.1;
      if (d > near + 0.3) { if (c.mood === "gather") feel(c, "drift", 0); flyTo(sim, c, p.x, Math.max(hover, p.y + 0.2), p.z, 2.7, 5); act(sim, c, "walk"); return; }
      // Never nearer than an arm's length: from there it slides back before whoever comes on.
      const l = d || 1, back = d < near - 0.15 ? 2.4 : 0;
      fly(sim, c, (c.x - p.x) / l * back, 0, (c.z - p.z) / l * back, 12, false); c.yaw = turn(c.yaw, yawTo(p.x - c.x, p.z - c.z), 5 * SDT);
      if (c.mood !== "gather") { if (c.cool > 0) act(sim, c, "idle"); else { feel(c, "gather", GATHERS); act(sim, c, "special"); sim.cue({ type: "woken", id: c.id, kind: c.kind, x: c.x, y: c.y, z: c.z }); } return; }
      act(sim, c, "special");
      if (c.clock <= 0) { feel(c, "drift", 0); if (len3(p.x - c.x, p.y - c.y, p.z - c.z) < 2.4) blow(sim, c, p, d, 0); c.cool = RESTS; }
      return;
    }
    if (c.clock <= 0) { feel(c, "drift", sim.rng.range(4, 8)); const a = sim.rng.range(0, 6.28); c.tx = c.x + sin(a) * 9; c.tz = c.z + cos(a) * 9; }
    flyTo(sim, c, c.tx, hover, c.tz, 1.5, 3); act(sim, c, "idle");
  },
  struck(_sim, c, amount, fx, fz, light) { feel(c, "torn", light ? 3 : 1); c.tx = fx; c.tz = fz; return light ? amount * 2.2 : amount * 0.7; },
};
