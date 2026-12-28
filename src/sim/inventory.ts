/**
 * Slots of a pack, a chest or a furnace. A slot is a stack or null; every function keeps stacks within their limit. Things
 * that wear out lie alone in their slot, so their wear always goes along with them.
 */
import { PACK, type Stack } from "../contract";
import { itemDef } from "../content/items";

export type { Stack };
export type Slots = (Stack | null)[];

export const emptySlots = (n: number): Slots => new Array<Stack | null>(n).fill(null);
export const limitOf = (item: string) => itemDef(item)?.stack ?? 1;
export const stackOf = (item: string, count: number, wear?: number): Stack => (wear ? { item, count, wear } : { item, count });
const same = (s: Stack, item: string, wear?: number) => s.item === item && !s.wear && !wear;

/**
 * Adds what fits, topping up matching stacks before opening a new slot. Returns what is left over. Things go into the bar and the
 * pack of a maker, never on their body, into their other hand or into the grid; of any other box, into all of it.
 */
export function addItem(slots: Slots, item: string, count: number, wear?: number, from = 0, to = Math.min(slots.length, PACK)): number {
  const max = limitOf(item);
  for (let i = from; i < to && count > 0; i++) {
    const s = slots[i];
    if (!s || !same(s, item, wear) || s.count >= max) continue;
    const n = Math.min(count, max - s.count); s.count += n; count -= n;
  }
  for (let i = from; i < to && count > 0; i++) if (!slots[i]) { const n = Math.min(count, max); slots[i] = stackOf(item, n, wear); count -= n; }
  return count;
}
/** How many of an item lie in the bar and the pack, or anywhere in another box. */
export function countOf(slots: Slots, item: string, to = Math.min(slots.length, PACK)): number {
  let n = 0;
  for (let i = 0; i < to; i++) if (slots[i]?.item === item) n += slots[i]!.count;
  return n;
}
/** Removes items if enough are held, the last stacks first. All or nothing. */
export function takeItem(slots: Slots, item: string, count: number, to = Math.min(slots.length, PACK)): boolean {
  if (countOf(slots, item, to) < count) return false;
  for (let i = to - 1; i >= 0 && count > 0; i--) if (slots[i]?.item === item) count -= takeFrom(slots, i, count)!.count;
  return true;
}
export function takeFrom(slots: Slots, i: number, count: number): Stack | null {
  const s = slots[i];
  if (!s || !(count > 0)) return null;
  const n = Math.min(Math.floor(count), s.count);
  if (n < 1) return null;
  s.count -= n;
  if (s.count <= 0) slots[i] = null;
  return stackOf(s.item, n, s.wear);
}
/** Moves, joins or swaps between two slots, which may belong to different boxes. Two different things swap only as whole stacks. */
export function moveStack(a: Slots, from: number, b: Slots, to: number, count: number): boolean {
  const src = a[from];
  if (!src || to < 0 || to >= b.length || (a === b && from === to) || !(count >= 1)) return false;
  const n = Math.min(Math.floor(count), src.count), dst = b[to];
  if (!dst) { b[to] = stackOf(src.item, n, src.wear); src.count -= n; }
  else if (same(dst, src.item, src.wear)) { const m = Math.min(n, limitOf(src.item) - dst.count); if (m <= 0) return false; dst.count += m; src.count -= m; }
  else { if (n < src.count) return false; b[to] = src; a[from] = dst; return true; }
  if (src.count <= 0) a[from] = null;
  return true;
}
/** Whether a set of items would fit, without changing anything. */
export function hasRoom(slots: Slots, item: string, count: number, from = 0, to = Math.min(slots.length, PACK)): boolean {
  const max = limitOf(item);
  let room = 0;
  for (let i = from; i < to; i++) { const s = slots[i]; room += !s ? max : s.item === item ? max - s.count : 0; }
  return room >= count;
}
export const copySlots = (slots: Slots): Slots => slots.map((s) => (s ? stackOf(s.item, s.count, s.wear) : null));
/** Puts the contents of one set of slots into another without replacing it, for rules that try something out first. */
export function setSlots(into: Slots, from: Slots): void { for (let i = 0; i < into.length; i++) into[i] = from[i] ?? null; }
