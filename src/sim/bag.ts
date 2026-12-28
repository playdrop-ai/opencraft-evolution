/**
 * Everything somebody can do with their things, in one numbering of slots (SLOT in the contract). Both the page and the room run
 * this very code, and it looks at every number itself: what the rules forbid changes nothing at all.
 */
import { BAR, FURNACE, MOST, PACK, SLOT, type Command } from "../contract";
import { PIECES, itemDef } from "../content/items";
import { fuelOf, smeltOf } from "../content/recipes";
import type { Sim } from "./sim";
import type { Maker } from "./maker";
import { clearGrid, craft, discover, gridOpen, layRecipe } from "./crafting";
import { furnaceTakes } from "./furnace";
import { addItem, limitOf, moveStack, stackOf, takeFrom, type Slots } from "./inventory";

interface Place { slots: Slots; at: number }
/** Where a slot number leads for somebody right now, or null. */
export function placeOf(sim: Sim, p: Maker, slot: number): Place | null {
  if (!Number.isInteger(slot) || slot < 0) return null;
  if (slot <= SLOT.offhand) return { slots: p.slots, at: slot };
  if (slot < SLOT.result) return gridOpen(sim, slot) ? { slots: p.slots, at: slot } : null;
  if (slot < SLOT.box) return null;
  const box = sim.openBox();
  return box && slot - SLOT.box < box.length ? { slots: box, at: slot - SLOT.box } : null;
}
/** Whether a thing may lie in a slot: armor where it is worn, in a furnace only what it can use. */
export function mayLie(sim: Sim, slot: number, item: string): boolean {
  const def = itemDef(item);
  if (!def) return false;
  if (slot >= SLOT.armor && slot < SLOT.offhand) return def.armor?.piece === PIECES[slot - SLOT.armor];
  if (slot >= SLOT.box && sim.open?.station === "furnace") return furnaceTakes(slot - SLOT.box, item);
  return true;
}
/** Tells the book and the counters about something that has come out of a box. */
function came(sim: Sim, from: number, to: number, item: string, count: number): void {
  if (from < SLOT.box || to >= SLOT.box) return;
  discover(sim, item);
  if (sim.open?.station === "furnace" && from === FURNACE.output) {
    sim.stats.smelted[item] = (sim.stats.smelted[item] ?? 0) + count;
    sim.emit({ type: "smelted", item, count });
  } else sim.stats.found[item] = Math.max(sim.stats.found[item] ?? 0, count);
}
function move(sim: Sim, p: Maker, from: number, to: number, count: number): boolean {
  if (from === SLOT.result) return craft(sim, p, false, to);
  const a = placeOf(sim, p, from), b = placeOf(sim, p, to), src = a?.slots[a.at];
  if (!a || !b || !src || !mayLie(sim, to, src.item)) return false;
  const { item } = src, had = src.count, there = b.slots[b.at];
  // A swap has to be fine for both.
  if (there && there.item !== item && !mayLie(sim, from, there.item)) return false;
  if (!moveStack(a.slots, a.at, b.slots, b.at, count)) return false;
  came(sim, from, to, item, a.slots[a.at]?.item === item ? had - a.slots[a.at]!.count : had);
  worn(sim, p);
  return true;
}
/** Sends as much of a stack as fits into a range of slots. True when anything moved. */
function pour(place: Place, slots: Slots, from: number, to: number): number {
  const s = place.slots[place.at];
  if (!s) return 0;
  // Taken out first, or it would be laid onto itself.
  place.slots[place.at] = null;
  const left = addItem(slots, s.item, s.count, s.wear, from, to);
  if (left) place.slots[place.at] = stackOf(s.item, left, s.wear);
  return s.count - left;
}
function send(sim: Sim, p: Maker, from: number): boolean {
  if (from === SLOT.result) return craft(sim, p, true);
  const a = placeOf(sim, p, from), s = a?.slots[a.at];
  if (!a || !s) return false;
  const { item } = s, own = p.slots, def = itemDef(item), station = sim.open?.station, box = station === "chest" || station === "furnace" ? sim.openBox() : undefined;
  // What was open here has gone this very moment.
  if (box === null) return false;
  let moved = 0;
  if (from >= SLOT.box) { moved = pour(a, own, 0, PACK); if (moved) came(sim, from, 0, item, moved); return moved > 0; }
  if (from >= SLOT.armor) moved = pour(a, own, BAR, PACK) + pour(a, own, 0, BAR);
  else if (box && station === "chest") moved = pour(a, box, 0, box.length);
  else if (box) {
    const top = box[0], cooks = !!smeltOf(item) && (!top || (top.item === item && top.count < limitOf(item)));
    if (cooks) moved = pour(a, box, 0, 1); else if (fuelOf(item) > 0) moved = pour(a, box, 1, 2);
  } else {
    const piece = def?.armor ? SLOT.armor + PIECES.indexOf(def.armor.piece) : -1;
    if (piece >= 0 && !own[piece]) moved = pour(a, own, piece, piece + 1);
    else if (def?.tool?.kind === "shield" && !own[SLOT.offhand]) moved = pour(a, own, SLOT.offhand, SLOT.offhand + 1);
    else moved = from < BAR ? pour(a, own, BAR, PACK) : pour(a, own, 0, BAR);
  }
  worn(sim, p);
  return moved > 0;
}
/** Notes what is worn for the goals: any piece, and a full set of iron or diamond. */
function worn(sim: Sim, p: Maker): void {
  const made = [0, 1, 2, 3].map((i) => itemDef(p.slots[SLOT.armor + i]?.item ?? "")?.armor?.made);
  if (made.some(Boolean)) sim.stats.worn = 1;
  if (made.every((m) => m === "iron")) sim.stats.iron = 1;
  if (made.every((m) => m === "diamond")) sim.stats.shine = 1;
}
/** Creative: anything at all, out of nothing. A count of 0 empties the slot named by `to`, which is how the page of the pack clears one away. */
function take(sim: Sim, p: Maker, item: string, count: number, to?: number): boolean {
  if (sim.mode !== "workshop" || !itemDef(item) || !(count >= 1 || (count === 0 && to !== undefined))) return false;
  let at = to;
  if (at === undefined) { at = !p.slots[p.slot] ? p.slot : p.slots.findIndex((s, i) => i < BAR && !s); if (at < 0) at = p.slot; }
  if (!Number.isInteger(at) || at < 0 || at > SLOT.offhand || !mayLie(sim, at, item)) return false;
  p.slots[at] = count ? stackOf(item, Math.min(Math.floor(count), limitOf(item))) : null;
  if (count) discover(sim, item);
  worn(sim, p);
  return true;
}
function drop(sim: Sim, p: Maker, slot: number, count: number): boolean {
  const a = placeOf(sim, p, slot), s = a && takeFrom(a.slots, a.at, count);
  if (!s) return false;
  sim.throwOut(s);
  return true;
}
/** Closes a box, a table or the pack. */
export function closeUp(sim: Sim, p: Maker): void { clearGrid(sim, p); sim.open = null; }

/** Carries out one command about things. True when it changed something. */
export function bagCommand(sim: Sim, p: Maker, c: Command): boolean {
  if (p.health <= 0) return false;
  switch (c.type) {
    case "moveStack": return move(sim, p, c.from, c.to, c.count);
    case "sendStack": return send(sim, p, c.from);
    case "dropStack": return drop(sim, p, c.slot, c.count);
    case "layRecipe": return layRecipe(sim, p, c.recipe, c.all === true);
    case "clearGrid": clearGrid(sim, p); return true;
    case "craft": return craft(sim, p, c.all === true, c.to);
    case "take": return take(sim, p, c.item, c.count, c.to);
    case "closeContainer": closeUp(sim, p); return true;
    default: return false;
  }
}
/** Whether somebody could eat now, for a button that says so. */
export const isHungry = (p: Maker): boolean => p.food < MOST.food;
