/** Raising animals: two of a kind that were both fed go to each other, and a young one follows them about until it is grown. */
import { CREATURES } from "../../content/creatures";
import { BROOD, SDT } from "../tuning";
import { blocked } from "../body";
import type { Sim } from "../sim";
import { boxOf, createCreature, face, far, feel, girth, goTo, mostHealth, type Creature } from "./brain";

/** Whether it is of a kind that somebody can raise: whatever comes for food, and of those that have to be won over only the tame. */
export const raised = (c: Creature): boolean => !!CREATURES[c.kind].likes && (!CREATURES[c.kind].trust || c.friend);
/** Those that belong to somebody, by name or by having been fed. They stay where they are when everybody goes away, and every world has room for so many. */
export const kept = (c: Creature): boolean => c.friend || c.kept;

/** Why feeding would come to nothing now, or null when it has a use: a grown one gets in the mood, a young one grows faster. */
export function sated(sim: Sim, c: Creature): "rests" | "full" | null {
  if (c.young > 0) return null;
  if (c.fond > 0 || c.rest > 0) return "rests";
  let near = 0, all = 0;
  for (const o of sim.creatures) if (kept(o)) { all++; if (o.kind === c.kind && far(o, c.x, c.z) < BROOD.around) near++; }
  return near >= BROOD.most || all >= sim.mostKept ? "full" : null;
}
/** From now on it is somebody's, as long as the world has room for another. */
export function keep(sim: Sim, c: Creature): void { if (!kept(c) && sim.creatures.reduce((n, o) => n + (kept(o) ? 1 : 0), 0) < sim.mostKept) c.kept = true; }
export function nourish(sim: Sim, c: Creature): void {
  keep(sim, c);
  if (c.young > 0) { c.young = Math.max(SDT, c.young * (1 - BROOD.hurry)); return; }
  c.fond = BROOD.fond; c.ask = 0; c.sit = false;
  // Whoever has never raised anything is told that it takes two.
  if (!sim.stats.raised && !sim.creatures.some((o) => o !== c && o.kind === c.kind && o.fond > 0 && far(o, c.x, c.z) < BROOD.near)) sim.say("feed_two");
}

/** The clocks of raising. Whoever was small stands up tall as soon as there is room for it. */
export function ripen(sim: Sim, c: Creature): void {
  if (c.fond > 0) c.fond = Math.max(0, c.fond - SDT);
  if (c.rest > 0) c.rest = Math.max(0, c.rest - SDT);
  if (c.young <= 0 || (c.young -= SDT) > 0) return;
  c.young = 0;
  const { half, height } = boxOf(c), way = [0, 0.25, -0.25];
  for (const a of way) for (const b of way) if (!blocked(sim.world, c.x + a, c.y + 0.02, c.z + b, half, height)) {
    c.x += a; c.z += b; c.health = mostHealth(c); c.parent = 0;
    return;
  }
  c.young = 1;
}

/** Goes to another that is in the mood as well. True when that was all there was to do in this step. */
export function courts(sim: Sim, c: Creature): boolean {
  if (c.fond <= 0 || c.young > 0) return false;
  let mate: Creature | undefined, least: number = BROOD.near;
  for (const o of sim.creatures) if (o !== c && o.kind === c.kind && o.fond > 0 && o.young <= 0 && Math.abs(o.y - c.y) < 3) { const d = far(o, c.x, c.z); if (d < least) { least = d; mate = o; } }
  if (!mate) return false;
  // Whoever stands there already lets the other be pushed a little: at the very edge of the distance the two would start anew for ever.
  if (least > girth(c) * 2 + (c.mood === "court" ? 1.3 : 0.7) || Math.abs(mate.y - c.y) > 1.2) { if (c.mood === "court") feel(c, "idle", 0); goTo(sim, c, mate.x, mate.y, mate.z, CREATURES[c.kind].walk * 1.6); return true; }
  face(sim, c, mate.x, mate.z);
  if (c.mood !== "court") feel(c, "court", BROOD.court);
  else if (c.clock <= 0 && c.id < mate.id) bear(sim, c, mate);
  return true;
}
function bear(sim: Sim, c: Creature, mate: Creature): void {
  const n = createCreature(sim, c.kind, c.x, c.y, c.z, c.herd || mate.herd), both = c.friend && mate.friend;
  n.young = BROOD.grows; n.parent = c.id; n.kept = true; n.yaw = n.pyaw = c.yaw; n.tint = (c.tint + mate.tint) / 2;
  if (both) { n.friend = true; n.owner = c.owner; n.trust = CREATURES[c.kind].trust; }
  n.health = mostHealth(n);
  for (const o of [c, mate]) { o.fond = 0; o.rest = BROOD.rest; feel(o, "idle", 2); }
  sim.creatures.push(n);
  sim.born(n);
}

/** Keeps to whoever bore it, or to another grown one of its kind. True while it is on its way there. */
export function trots(sim: Sim, c: Creature): boolean {
  if (c.young <= 0) return false;
  let to = c.parent ? sim.creatures.find((o) => o.id === c.parent && o.young <= 0) : undefined;
  if (!to) {
    c.parent = 0; let least = 14;
    for (const o of sim.creatures) if (o.kind === c.kind && o.young <= 0 && far(o, c.x, c.z) < least) { least = far(o, c.x, c.z); to = o; }
    if (!to) return false;
    c.parent = to.id;
  }
  const d = far(to, c.x, c.z);
  if (d < (c.mood === "trot" ? 2 : 4.5) || d > 24) { if (c.mood === "trot") feel(c, "idle", 1); return false; }
  if (c.mood !== "trot") feel(c, "trot", 1);
  goTo(sim, c, to.x, to.y, to.z, CREATURES[c.kind].walk * (d > 8 ? 2.6 : 1.7));
  return true;
}
