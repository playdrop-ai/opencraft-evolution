/** An owner's throw gives one following wolf a short errand. The item always lives in the drop list. */
import { CREATURES } from "../../content/creatures";
import { itemDef } from "../../content/items";
import { liquidAt } from "../body";
import type { Drop } from "../drops";
import type { Sim } from "../sim";
import { face, far, goTo, openReach, type Creature } from "./brain";

const willing = (c: Creature) => c.kind === "wolf" && c.friend && !c.sit && !c.prey && c.health > 0 &&
  c.young <= 0 && c.fire <= 0 && c.fond <= 0;
const fetching = (d: Drop, id: number) => d.fetch?.wolf === id;
const playable = (d: Drop) => d.count === 1 && (d.item === "stick" || itemDef(d.item)?.tool?.kind === "pickaxe");

/** A normal pile, even a lost pickaxe after fainting, can never start a chase. */
export function inviteFetch(sim: Sim, drop: Drop): void {
  if (sim.rules !== "all" || !playable(drop)) return;
  const p = sim.player;
  let nearest = 7, wolf: Creature | undefined;
  for (const c of sim.creatures) {
    if (!willing(c) || c.owner !== sim.whose() || Math.abs(c.y - p.y) > 2) continue;
    const distance = far(c, p.x, p.z);
    if (distance < nearest && !sim.drops.some((d) => fetching(d, c.id))) { nearest = distance; wolf = c; }
  }
  if (!wolf) return;
  drop.fetch = { wolf: wolf.id, carrying: false };
  wolf.way = []; wolf.ask = 0;
}

function canDeliver(sim: Sim, c: Creature, distance: number): boolean {
  if (distance > 1.14) return false;
  const p = sim.player, target = p.ride ? sim.creatures.find((v) => v.id === p.ride) : p;
  return !!target && Math.abs(c.y - target.y) <= 0.66 && openReach(sim, c, target, 0.55);
}

/** A friend gets time to collect a handoff before the wolf takes its turn. */
const WAIT = 1.8, TIMEOUT = 12;
export function retrieve(sim: Sim, c: Creature, distance: number): boolean {
  const drop = sim.drops.find((d) => fetching(d, c.id));
  if (!drop?.fetch) return false;
  const p = sim.player, speed = CREATURES.wolf.run;
  if (!willing(c) || c.owner !== sim.whose() || (drop.by ?? 0) !== sim.dropper() || distance > 14 ||
      Math.abs(c.y - p.y) > 4 || !playable(drop) || drop.age >= TIMEOUT) {
    delete drop.fetch;
    return false;
  }
  if (drop.fetch.carrying) {
    // Even at walking pace a player can outstrip a trotting wolf.
    if (canDeliver(sim, c, distance)) face(sim, c, p.x, p.z);
    else goTo(sim, c, p.x, p.y, p.z, speed, true);
    return true;
  }
  if (drop.age < 0.3 || Math.abs(drop.y - c.y) > 2 || far(c, drop.x, drop.z) > 12) return false;
  if (far(c, drop.x, drop.z) > 0.74 || Math.abs(c.y - drop.y) > 0.48) {
    goTo(sim, c, drop.x, drop.y, drop.z, speed, true);
  } else {
    face(sim, c, drop.x, drop.z, "eat");
    // A floating stick or pick bobs just below the surface, never touching the bed.
    const afloat = !drop.ground && liquidAt(sim.world, drop.x, drop.y - 0.06, drop.z) === 1;
    if ((drop.ground || afloat) && drop.age >= WAIT && openReach(sim, c, drop, 0.2)) {
      c.way = []; c.ask = 0;
      drop.fetch.carrying = true;
      delete drop.cast;
    }
  }
  return true;
}

/** Travel with the animal until the usual pickup can take over. Interruption just releases the original drop. */
export function followWolf(sim: Sim, d: Drop): boolean {
  const trip = d.fetch;
  if (!trip) return false;
  const c = sim.creatures.find((v) => v.id === trip.wolf);
  if (!c || !willing(c) || d.age >= TIMEOUT || !playable(d)) { delete d.fetch; return false; }
  if (!trip.carrying) return false;
  // A missing owner, a teleport, or a jump between regions ends the trip at its last position.
  if (c.owner !== sim.whose() || (d.by ?? 0) !== sim.dropper() || far(c, d.x, d.z) > 1 || Math.abs(c.y - d.y) > 1.65 ||
      !sim.world.isLoaded(Math.floor(c.x), Math.floor(c.z))) { delete d.fetch; return false; }
  d.x = c.x; d.y = c.y + 0.45; d.z = c.z;
  d.vx = d.vy = d.vz = 0;
  d.ground = false;
  const p = sim.player;
  if (!canDeliver(sim, c, far(c, p.x, p.z))) return true;
  // The rider reaches down to the wolf. Start pickup just above the saddle.
  if (p.ride) d.y = p.y + 0.3;
  delete d.fetch;
  return false;
}
