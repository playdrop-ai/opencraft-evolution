/**
 * What the hand on the pack page does, as commands. No DOM and no rules of its own that matter: the simulation decides, and
 * this only knows enough of it to show at once what will happen. What a player has picked up stays in its slot until it is
 * set down (see src/contract.ts), so a dropped line or a closed page can never lose anything.
 */
import { BAR, CARRIED, FURNACE, SLOT, type Command, type Stack } from "../../contract";
import { PIECES, itemDef } from "../../content/items";
import { fuelOf, smeltOf } from "../../content/recipes";
import type { OpenStation } from "../model";

/** Where the page stands: at the pack's own small grid, or at a station. */
export type Place = "hands" | OpenStation;
export type At = (slot: number) => Stack | null;
/** Where something comes from that was picked out of the Creative list: from nowhere. It comes to be when it is set down. */
export const LIST = -1;
/** What is at the pointer. It lies in `from` all the while. */
export interface Held { from: number; item: string; count: number }
/** What a press does to the world and to the hand. Null commands mean: that does not go there. */
export interface Deed { commands: Command[]; held: Held | null }

/** The cells of the grid that are used, row by row. */
export const HAND_CELLS = [41, 42, 44, 45] as const, TABLE_CELLS = [41, 42, 43, 44, 45, 46, 47, 48, 49] as const;
export const gridCells = (place: Place): readonly number[] => (place === "hands" ? HAND_CELLS : place === "crafting_table" ? TABLE_CELLS : []);
export const gridWidth = (place: Place): number => (place === "crafting_table" ? 3 : 2);

export const most = (item: string): number => itemDef(item)?.stack ?? 64;
/** How many come out of the Creative list with one press. */
export const handfulOf = most;
/** Whether a thing may lie in a slot at all. */
export function fits(slot: number, item: string, place: Place): boolean {
  if (slot === SLOT.result) return false;
  if (slot >= SLOT.armor && slot < SLOT.offhand) return itemDef(item)?.armor?.piece === PIECES[slot - SLOT.armor];
  if (place !== "furnace" || slot < SLOT.box) return true;
  return slot === FURNACE.input ? !!smeltOf(item) : slot === FURNACE.fuel ? fuelOf(item) > 0 : false;
}
/** How many more of a thing a slot takes. */
export function room(slot: number, item: string, place: Place, at: At): number {
  if (!fits(slot, item, place)) return 0;
  const there = at(slot);
  return there && there.item !== item ? 0 : most(item) - (there?.count ?? 0);
}

const move = (from: number, to: number, count: number): Command => ({ type: "moveStack", from, to, count });

/** Creative: more of a thing onto a heap of its kind, or in the place of whatever lies there. */
const fresh = (item: string, to: number, n: number, at: At): Command => { const there = at(to); return { type: "take", item, count: Math.min(most(item), n + (there?.item === item ? there.count : 0)), to }; };

/** Picks up a stack, or the larger half of it. */
export function pick(from: number, at: At, half = false): Held | null {
  const s = at(from);
  return s && from !== SLOT.result ? { from, item: s.item, count: half ? Math.ceil(s.count / 2) : s.count } : null;
}
/** Sets down `count` of what is held. On another thing the two change places, if all of the stack is in the hand. `keep`: the other one comes to the hand. */
export function put(held: Held, to: number, count: number, place: Place, at: At, keep = false): Deed | null {
  const n = Math.min(count, held.count), rest = (k: number): Held | null => (held.count > k ? { ...held, count: held.count - k } : null);
  if (held.from === LIST) return to >= SLOT.grid || !fits(to, held.item, place) ? null : { commands: [fresh(held.item, to, n, at)], held: rest(n) };
  if (to === held.from) return { commands: [], held: rest(n) };
  const free = Math.min(n, room(to, held.item, place, at));
  if (free > 0) return { commands: [move(held.from, to, free)], held: rest(free) };
  const there = at(to), mine = at(held.from);
  if (!there || !mine || (there.item === held.item && (there.wear ?? 0) === (mine.wear ?? 0)) || held.count < mine.count || n < held.count || !fits(to, held.item, place) || !fits(held.from, there.item, place)) return null;
  return { commands: [move(held.from, to, mine.count)], held: keep ? { from: held.from, item: there.item, count: there.count } : null };
}
/** Slots that a drag goes over and that would take something of what is held. */
export const takes = (held: Held, to: number, place: Place, at: At): boolean => (to === held.from ? true : (held.from !== LIST || to < SLOT.grid) && room(to, held.item, place, at) > 0);
/** How a drag over several slots shares out what is held: evenly, or one to each. The rest stays in the hand. */
export function shares(held: Held, over: readonly number[], one: boolean, place: Place, at: At): Map<number, number> {
  const out = new Map<number, number>(), each = one ? 1 : Math.max(1, Math.floor(held.count / Math.max(1, over.length)));
  let left = held.count;
  for (const to of over) {
    // What goes back to where it lies takes nothing from anybody.
    const n = Math.min(each, left, to === held.from ? each : room(to, held.item, place, at));
    if (n > 0) { out.set(to, n); left -= n; }
  }
  return out;
}
export function spread(held: Held, over: readonly number[], one: boolean, place: Place, at: At): Deed {
  const parts = shares(held, over, one, place, at), used = [...parts.values()].reduce((a, b) => a + b, 0), count = held.count - used;
  return { commands: [...parts].filter(([to]) => to !== held.from).map(([to, n]) => (held.from === LIST ? fresh(held.item, to, n, at) : move(held.from, to, n))), held: count > 0 ? { ...held, count } : null };
}
/** A double click: everything of that kind comes to the stack in the hand, the small heaps first. */
export function gather(held: Held, slots: readonly number[], at: At): Deed {
  const mine = at(held.from);
  if (!mine) return { commands: [], held };
  let free = most(held.item) - mine.count, count = held.count;
  const commands: Command[] = [];
  const heaps = slots.filter((s) => s !== held.from && s !== SLOT.result && at(s)?.item === held.item).sort((a, b) => at(a)!.count - at(b)!.count);
  for (const from of heaps) {
    const n = Math.min(free, at(from)!.count);
    if (n <= 0) break;
    commands.push(move(from, held.from, n)); free -= n; count += n;
  }
  return { commands, held: { ...held, count } };
}
/** A number key over a slot, or the key for the other hand: what lies there and what lies in that place change places. */
export function toBar(over: number, bar: number, place: Place, at: At): Command[] {
  if (over === bar) return [];
  if (over === SLOT.result) return at(over) && bar < BAR ? [{ type: "craft", all: false, to: bar }] : [];
  const a = at(over), b = at(bar);
  if (a && !fits(bar, a.item, place)) return [];
  if (a && (!b || b.item === a.item || fits(over, b.item, place))) return [move(over, bar, a.count)];
  return !a && b && fits(over, b.item, place) ? [move(bar, over, b.count)] : [];
}
/** Where something new lands: on a heap of its kind with room for all of it, else in the first free slot, the pack before the bar. */
export function landing(made: Stack, at: At): number {
  const pack = Array.from({ length: SLOT.armor }, (_, i) => (i + BAR) % SLOT.armor);
  const heap = pack.find((s) => { const x = at(s); return x?.item === made.item && x.count + made.count <= most(made.item); });
  return heap ?? pack.find((s) => !at(s)) ?? -1;
}
/** What is held may have been used up, moved or taken by somebody else meanwhile. */
export function stillHeld(held: Held, at: At): Held | null {
  if (held.from === LIST) return held;
  const there = at(held.from);
  return !there || there.item !== held.item ? null : there.count < held.count ? { ...held, count: there.count } : held;
}
/** Everything that can be gathered from: what is carried, the grid, and the open box. */
export const allSlots = (place: Place): number[] => [
  ...Array.from({ length: CARRIED }, (_, i) => i), ...gridCells(place), ...(place === "chest" ? Array.from({ length: 27 }, (_, i) => SLOT.box + i) : place === "furnace" ? [FURNACE.input, FURNACE.fuel, FURNACE.output] : []),
];
