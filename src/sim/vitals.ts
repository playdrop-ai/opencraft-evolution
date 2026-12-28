/** Hearts, food, breath, fire and armor: what keeps a maker alive, and what does not. */
import { MOST, SLOT, TICK_HZ, type CreatureKind, type HurtBy } from "../contract";
import { blockDef } from "../content/blocks";
import { armorPoints, itemDef, softened, type BoostKind } from "../content/items";
import type { Sim } from "./sim";
import { liquidAt } from "./body";
import { getUp } from "./movement";
import { eyeHeight, heldItem, offItem, wornBy, boosted, cancelStroke, type Maker } from "./maker";
import { addItem, stackOf, takeFrom } from "./inventory";
import { cos, len2, sin } from "./num";
import { grantPeace } from "./peace";
import { BODY, DROP, DT, EFFORT, LIFE, SHIELD, seconds } from "./tuning";
import { isDimmed } from "./variants";

/** Ticks in which a blow keeps off the next one. */
export const BLOW = seconds(LIFE.blow);
/**
 * Under a longer shield than a blow gives: fresh from a faint, or away from the controls in a shared world. Nothing can harm such a
 * maker, so water does not either: they keep their breath and float up instead of sinking.
 */
export const guarded = (p: Maker): boolean => p.shield > BLOW;
const mortal = (sim: Sim, p: Maker): boolean => sim.rules === "all" && sim.mode === "journey" && !guarded(p) && p.health > 0;

export function addBoost(p: Maker, kind: BoostKind, secs: number): void {
  const have = p.boosts.find((b) => b.kind === kind);
  if (have) have.left = Math.max(have.left, seconds(secs)); else p.boosts.push({ kind, left: seconds(secs) });
}
/** Work wears on what somebody has eaten: first on what lasts, then on the food itself. */
export function tire(sim: Sim, p: Maker, effort: number): void {
  if (sim.rules !== "all" || sim.mode !== "journey") return;
  p.effort += effort;
  while (p.effort >= LIFE.effort) {
    p.effort -= LIFE.effort;
    if (p.lasting > 0) { p.lasting = Math.max(0, p.lasting - 1); continue; }
    if (p.food <= 0) continue;
    p.food = Math.max(0, p.food - 1);
    if (p.food === LIFE.hungry) sim.say("hungry");
  }
}

/** Uses a tool, a shield or a piece of armor up a little. What is worn out breaks, and the maker hears of it. */
export function wear(sim: Sim, p: Maker, slot: number, uses = 1): void {
  const s = p.slots[slot], def = s && itemDef(s.item), last = def?.tool?.wear ?? def?.armor?.wear;
  if (!s || !last || sim.rules === "feet" || sim.mode !== "journey") return;
  const was = s.wear ?? 0, now = was + uses, soon = Math.floor(last * 0.9);
  if (now >= last) {
    p.slots[slot] = null;
    sim.emit({ type: "toolBroke", item: s.item, slot });
    return;
  }
  s.wear = now;
  if (was < soon && now >= soon && def?.tool) sim.say("nearly_worn");
}

/** Which slot holds a shield that is up, or -1. */
export const shieldSlot = (p: Maker): number =>
  p.guard < seconds(SHIELD.up) ? -1 : itemDef(heldItem(p) ?? "")?.tool?.kind === "shield" ? p.slot : itemDef(offItem(p) ?? "")?.tool?.kind === "shield" ? SLOT.offhand : -1;
/** Whether a shield is between somebody and the place a blow comes from. */
function caught(sim: Sim, p: Maker, amount: number, fromX: number, fromZ: number): boolean {
  const slot = shieldSlot(p), dx = fromX - p.x, dz = fromZ - p.z, d = len2(dx, dz);
  if (slot < 0 || d < 0.01 || (dx * -sin(p.yaw) + dz * -cos(p.yaw)) / d < SHIELD.wide) return false;
  wear(sim, p, slot, Math.max(1, Math.ceil(amount)));
  p.shield = Math.round(BLOW / 2);
  sim.gesture(p, "block", 0.3);
  sim.emit({ type: "step", family: "wood", x: p.x, y: p.y + 1, z: p.z });
  return true;
}

/** Takes health away. Armor has had its say already. */
function lose(sim: Sim, p: Maker, by: HurtBy, amount: number, who?: CreatureKind, from?: { x: number; z: number }): void {
  const asleep = p.rest > 0;
  p.health -= amount; p.hurt = 1; p.calm = 0; p.meal = null; p.rest = 0;
  if (p.health < 0.01) p.health = 0;
  sim.emit({ type: "hurt", target: p.id, by, amount, x: p.x, y: p.y + 1, z: p.z, ...(from && { from }) });
  if (p.health <= 0) faint(sim, p, by, who);
  else if (asleep) getUp(sim, p);
}
/**
 * A blow, an arrow, thorns or a blast. A shield in front stops blows and arrows, armor softens what is left, and for half a second
 * nothing else gets through. Makers in Creative shrug it off. True when it hurt. `who` is the creature that did it.
 */
export function harm(sim: Sim, p: Maker, amount: number, by: HurtBy = "hit", fromX = p.x, fromZ = p.z, push = 6, who?: CreatureKind): boolean {
  if (!mortal(sim, p) || p.shield > 0 || !(amount > 0)) return false;
  if ((by === "hit" || by === "shot") && caught(sim, p, amount, fromX, fromZ)) return false;
  const left = softened(amount, armorPoints(wornBy(p)));
  for (let i = 0; i < 4; i++) wear(sim, p, SLOT.armor + i, Math.max(1, Math.floor(amount / 4)));
  p.shield = BLOW; p.grapple = null; p.fishing = null; p.draw = 0;
  tire(sim, p, EFFORT.hurt);
  const dx = p.x - fromX, dz = p.z - fromZ, d = len2(dx, dz);
  if (d > 0.01 && push > 0) { p.vx += dx / d * push; p.vz += dz / d * push; if (p.ground) { p.vy = 3.6; p.ground = false; } }
  sim.gesture(p, "hurt", 0.3);
  lose(sim, p, by, left, who, d > 0.01 ? { x: fromX, z: fromZ } : undefined);
  return true;
}
/** What no armor, shield or short grace helps against: a fall, hunger, fire, lava, thorns underfoot, no air. */
export function ail(sim: Sim, p: Maker, amount: number, by: HurtBy): void {
  if (mortal(sim, p) && amount > 0) lose(sim, p, by, amount);
}

/** Everything somebody has on them falls where they faint, and they wake in bed or at camp. */
export function faint(sim: Sim, p: Maker, by: HurtBy, who?: CreatureKind): void {
  const x = p.x, y = Math.max(1, p.y), z = p.z;
  sim.stats.faints++;
  sim.leaveMount();
  let fell = false;
  for (let i = 0; i < p.slots.length; i++) {
    const s = p.slots[i];
    if (!s) continue;
    const d = sim.toss(s.item, s.count, x, y + 0.6, z, true, s.wear);
    d.fell = true; d.hold = 1; fell = true;
    p.slots[i] = null;
  }
  // Who falls again on the way back with nothing in the pack still has that way to go.
  if (fell) p.fallen = { x, y, z, minutes: DROP.fell / 60 };
  sim.emit({ type: "fainted", by, x, y, z, ...(who && { who }), ...(p.fallen && { lost: true }) });
  p.health = MOST.health; p.food = LIFE.start.food; p.lasting = LIFE.start.lasting; p.effort = 0; p.air = 1; p.mend = 0; p.fire = 0;
  cancelStroke(p);
  p.boosts = []; p.dig = null; p.kindle = null; p.meal = null; p.grapple = null; p.fishing = null; p.draw = 0; p.guard = 0; p.under = false; p.liquid = 0; p.gliding = false;
  p.vx = p.vy = p.vz = 0; p.shield = seconds(LIFE.grace); p.calm = 0;
  if (p.fallen) sim.say("pack_there");
  sim.sendHome(p);
  grantPeace(sim, p);
}

export function startMeal(sim: Sim, p: Maker, slot: number, held = false): boolean {
  const s = p.slots[slot], meal = s && itemDef(s.item)?.meal;
  if (!s || !meal || p.meal || p.rest > 0) return false;
  if (p.food >= MOST.food && !meal.boost && sim.mode === "journey") { sim.say("not_hungry"); return false; }
  p.meal = { slot, item: s.item, left: seconds(LIFE.meal), ...(held && { held }) };
  sim.gesture(p, "eat", LIFE.meal);
  return true;
}
function eatUp(sim: Sim, p: Maker): void {
  const { slot, item, held } = p.meal!, def = itemDef(item), meal = def?.meal;
  p.meal = null;
  if (!meal || p.slots[slot]?.item !== item) return;
  if (sim.mode === "journey") {
    takeFrom(p.slots, slot, 1);
    if (def.leaves) { if (!p.slots[slot]) p.slots[slot] = stackOf(def.leaves, 1); else if (addItem(p.slots, def.leaves, 1)) sim.toss(def.leaves, 1, p.x, p.y + 1, p.z); }
  }
  p.food = Math.min(MOST.food, p.food + meal.food);
  p.lasting = Math.min(p.food, p.lasting + meal.lasting);
  if (meal.boost) addBoost(p, meal.boost, meal.seconds);
  sim.stats.meals++; sim.stats.eaten[item] = (sim.stats.eaten[item] ?? 0) + 1;
  if (held && p.food < MOST.food && p.slots[slot]?.item === item) startMeal(sim, p, slot, true);
  sim.emit({ type: "eat", item });
}

/** Points of harm of whatever a body touches: thorns and embers beside it and under its feet. Not lava, which is a place of its own. */
function touching(sim: Sim, p: Maker): { amount: number; by: HurtBy } {
  const w = sim.world, m = 0.03, height = p.crouching ? BODY.crouchHeight : BODY.height;
  let amount = 0, by: HurtBy = "thorns";
  for (let x = Math.floor(p.x - BODY.half - m); x <= Math.floor(p.x + BODY.half + m); x++) for (let z = Math.floor(p.z - BODY.half - m); z <= Math.floor(p.z + BODY.half + m); z++) for (let y = Math.floor(p.y - m); y <= Math.floor(p.y + height); y++) {
    const s = w.get(x, y, z), d = blockDef(s);
    if (!d.hurts || d.shape === "liquid" || (d.key === "campfire" && (isDimmed(s) || y < Math.floor(p.y - 0.5)))) continue;
    if (d.hurts > amount) { amount = d.hurts; by = d.key === "campfire" ? "fire" : "thorns"; }
  }
  return { amount, by };
}
/** Whether the head is inside a whole block, such as sand that fell on it. */
const walled = (sim: Sim, p: Maker): boolean => {
  const y = p.y + eyeHeight(p), s = sim.world.get(Math.floor(p.x), Math.floor(y), Math.floor(p.z)), d = blockDef(s);
  return d.solid && d.shape === "cube" && sim.world.isLoaded(Math.floor(p.x), Math.floor(p.z));
};

export function updateVitals(sim: Sim, p: Maker): void {
  p.hurt = Math.max(0, p.hurt - DT * 3);
  p.shield = Math.max(0, p.shield - 1);
  p.calm = Math.min(99999, p.calm + 1);
  p.ease *= 0.8; if (Math.abs(p.ease) < 0.002) p.ease = 0;
  for (const b of p.boosts) b.left--;
  if (p.boosts.some((b) => b.left <= 0)) p.boosts = p.boosts.filter((b) => b.left > 0);
  if (p.meal && --p.meal.left <= 0) eatUp(sim, p);
  if (sim.mode !== "journey" || p.health <= 0) { p.air = 1; p.fire = 0; return; }

  // Breath
  if (p.under && p.liquid !== 3 && !guarded(p)) p.air = Math.max(0, p.air - DT / LIFE.air);
  else p.air = Math.min(1, p.air + DT / LIFE.airBack);
  if (p.liquid === 1 || p.liquid === 2) p.fire = 0;

  if (sim.rules !== "all") return;

  // What bites, bites twice a second.
  const faints = sim.stats.faints;
  if (++p.bite >= seconds(LIFE.bite)) {
    p.bite = 0;
    const t = touching(sim, p), lava = liquidAt(sim.world, p.x, p.y + 0.1, p.z) === 3 || p.liquid === 3;
    if (lava) { p.fire = Math.max(p.fire, seconds(LIFE.molten)); ail(sim, p, 4, "lava"); }
    else if (t.by === "fire") { p.fire = Math.max(p.fire, seconds(LIFE.alight)); ail(sim, p, t.amount, "fire"); }
    else if (t.amount) harm(sim, p, t.amount, t.by, p.x, p.z, 0);
    if (sim.stats.faints === faints && p.air <= 0) ail(sim, p, LIFE.drown * LIFE.bite, "drown");
    if (sim.stats.faints === faints && walled(sim, p)) ail(sim, p, 1, "drown");
  }
  if (sim.stats.faints !== faints) return;
  if (p.fire > 0 && --p.fire % TICK_HZ === 0) { ail(sim, p, 1, "fire"); if (sim.stats.faints !== faints) return; }

  // Food becomes health, and hunger takes it back.
  p.mend++;
  if (boosted(p, "mend") && sim.tick % TICK_HZ === 0) p.health = Math.min(MOST.health, p.health + 1);
  if (p.food >= LIFE.well && p.health < MOST.health) {
    const quick = p.food >= MOST.food && p.lasting > 0;
    if (p.mend >= seconds(quick ? LIFE.quick : LIFE.mend)) { p.mend = 0; p.health = Math.min(MOST.health, p.health + 1); tire(sim, p, LIFE.mendCost); }
  } else if (p.food <= 0) {
    if (p.mend >= seconds(LIFE.starve)) { p.mend = 0; if (p.health > LIFE.last) ail(sim, p, Math.min(1, p.health - LIFE.last), "hunger"); }
  } else p.mend = Math.min(p.mend, seconds(LIFE.mend));
}
