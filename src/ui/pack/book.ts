/** What the recipe book shows, worked out from what somebody carries. Pure, for the page and its tests. */
import { SLOT, type Stack } from "../../contract";
import { ITEM } from "../../content/items";
import { RECIPES, SMELTS, accepts, fitsGrid, layOut, type Chapter, type Recipe, type Smelt } from "../../content/recipes";
import { gridCells, gridWidth, type At, type Place } from "./slots";

export const CHAPTERS: readonly Chapter[] = ["building", "useful", "tools", "armor", "food", "parts"];
export type Shelf = "all" | Chapter;

/** One line of the book: a thing, and the ways to make it that are known. */
export interface Entry {
  item: string; count: number;
  ways: readonly Recipe[];
  /** The way that is shown: the first one there is material for, else the everyday one. */
  way: Recipe;
  /** There is material for it. */
  has: boolean;
  /** It fits the grid that is open here. */
  here: boolean;
}

/** Counts of everything that a recipe can be laid out from: bar, pack and what lies in the grid already, because that is cleared first. */
export function holdings(at: At, place: Place): (item: string) => number {
  const sum = new Map<string, number>();
  const add = (s: Stack | null) => { if (s) sum.set(s.item, (sum.get(s.item) ?? 0) + s.count); };
  for (let i = 0; i < SLOT.armor; i++) add(at(i));
  for (const i of gridCells(place)) add(at(i));
  return (item) => sum.get(item) ?? 0;
}

export function entries(known: ReadonlySet<string> | null, place: Place, holds: (item: string) => number): Entry[] {
  const width = gridWidth(place), out = new Map<string, Entry>();
  for (const r of RECIPES) {
    if (known && !known.has(r.id)) continue;
    const has = !!layOut(r, Math.max(r.width, r.height), holds), here = fitsGrid(r, width), old = out.get(r.gives.item);
    if (!old) out.set(r.gives.item, { item: r.gives.item, count: r.gives.count, ways: [r], way: r, has, here });
    else {
      const better = has && !old.has;
      out.set(r.gives.item, { ...old, ways: [...old.ways, r], ...(better ? { way: r, has, here, count: r.gives.count } : {}) });
    }
  }
  return [...out.values()];
}
/** What can be made comes first, in the order of the book, then what fits here, then what waits for a table. */
export const sorted = (list: readonly Entry[]): Entry[] => { const rank = (e: Entry) => (e.has && e.here ? 0 : e.here ? 1 : 2); return list.map((e, i) => [e, i] as const).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([e]) => e); };

/**
 * The same list in an order it had before. What has become known since then comes right behind the thing `behind`, which was just made and
 * most often is what taught it, or else at the end. So nothing moves away under a finger, and what is new lies beside it.
 */
export function keeps(list: readonly Entry[], order: ReadonlyMap<string, number>, behind: string | null = null): Entry[] {
  const s = sorted(list), old = s.filter((e) => order.has(e.item)).sort((a, b) => order.get(a.item)! - order.get(b.item)!), at = old.findIndex((e) => e.item === behind);
  old.splice(at < 0 ? old.length : at + 1, 0, ...s.filter((e) => !order.has(e.item)));
  return old;
}

/** Letters without their marks, so that "epee" finds "épée". */
export const plain = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/œ/g, "oe").toLowerCase().trim();
export function filtered(list: readonly Entry[], shelf: Shelf, only: boolean, search: string, name: (item: string) => string): Entry[] {
  const words = plain(search).split(/\s+/).filter(Boolean);
  return list.filter((e) => (shelf === "all" || words.length > 0 || e.way.chapter === shelf) && (!only || (e.has && e.here)) && (!words.length || words.every((w) => plain(name(e.item)).includes(w))));
}

/** A recipe as it lies in the grid of this page, for the ghost and for its list of needs. */
export interface GhostCell { slot: number; item: string; /** There is one of these for this cell. */ has: boolean }
export function ghost(r: Recipe, place: Place, holds: (item: string) => number, turn = 0): GhostCell[] {
  const width = gridWidth(place);
  if (!fitsGrid(r, width)) return [];
  const laid = layOut(r, width, holds), left = new Map<string, number>(), out: GhostCell[] = [];
  r.cells.forEach((need, i) => {
    if (!need) return;
    const cell = Math.floor(i / r.width) * width + (i % r.width), kinds = accepts(need);
    const mine = laid?.[cell] ?? kinds.find((k) => holds(k) - (left.get(k) ?? 0) > 0);
    if (mine) left.set(mine, (left.get(mine) ?? 0) + 1);
    // What is missing may be any of a kind: the picture goes through a few of them.
    out.push({ slot: SLOT.grid + Math.floor(cell / width) * 3 + (cell % width), item: mine ?? kinds[turn % Math.min(4, kinds.length)], has: !!mine });
  });
  return out;
}
/** How much of each need there is, for the lines under the grid. */
export const needsOf = (r: Recipe, holds: (item: string) => number): { item: string; need: number; have: number }[] =>
  r.needs.map((n) => ({ item: n.item, need: n.count, have: accepts(n.item).reduce((sum, k) => sum + holds(k), 0) }));

/** What a furnace can do with what somebody carries, and with what they have held before. */
export const smeltEntries = (holds: (item: string) => number, seen: (item: string) => boolean): { smelt: Smelt; have: number }[] =>
  SMELTS.filter((s) => ITEM[s.takes] && (holds(s.takes) > 0 || seen(s.takes))).map((smelt) => ({ smelt, have: holds(smelt.takes) })).sort((a, b) => Number(b.have > 0) - Number(a.have > 0));
