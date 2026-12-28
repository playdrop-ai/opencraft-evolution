/** The crafting grid and the recipe book. What a grid makes is decided by `matchGrid` alone, on the page and in the room alike. */
import { GRID, SLOT } from "../contract";
import { itemDef } from "../content/items";
import { RECIPE, RECIPES, fitsGrid, layOut, matchGrid, turnsUp, type Recipe } from "../content/recipes";
import type { Sim } from "./sim";
import type { Maker } from "./maker";
import { addItem, copySlots, countOf, hasRoom, limitOf, setSlots, stackOf, takeFrom, takeItem } from "./inventory";

/** The grid is three wide at a crafting table and two wide in the pack. In memory a row always has three cells. */
export const gridWidth = (sim: Sim): 2 | 3 => (sim.open?.station === "crafting_table" ? 3 : 2);
/** Whether a slot of the grid can be used right now. While a chest or a furnace is open there is no grid at all. */
export const gridOpen = (sim: Sim, slot: number): boolean => {
  const i = slot - SLOT.grid;
  if (i < 0 || i >= GRID || (sim.open && sim.open.station !== "crafting_table")) return false;
  return gridWidth(sim) === 3 || (i % 3 < 2 && i < 6);
};
const slotAt = (width: number, i: number) => SLOT.grid + Math.floor(i / width) * 3 + (i % width);
function lying(p: Maker, width: number): (string | null)[] {
  return Array.from({ length: width * width }, (_, i) => p.slots[slotAt(width, i)]?.item ?? null);
}
/** What the grid makes as it lies there. */
export function gridMakes(sim: Sim, p: Maker): Recipe | null {
  if (sim.open && sim.open.station !== "crafting_table") return null;
  const width = gridWidth(sim);
  return matchGrid(lying(p, width), width);
}

/** Notes that somebody knows a thing now, and which recipes turn up with it. */
export function discover(sim: Sim, item: string): void {
  if (sim.seen.has(item)) return;
  sim.seen.add(item);
  for (const r of RECIPES) if (!sim.cards.has(r.id) && turnsUp(r, sim.seen)) { sim.cards.add(r.id); sim.emit({ type: "cardFound", recipe: r.id }); }
}

/** Brings what lies in the grid back into the pack. What does not fit falls at the feet of its owner, so nothing is ever lost. */
export function clearGrid(sim: Sim, p: Maker): void {
  for (let i = SLOT.grid; i < SLOT.grid + GRID; i++) {
    const s = p.slots[i];
    if (!s) continue;
    p.slots[i] = null;
    const left = addItem(p.slots, s.item, s.count, s.wear);
    if (left) sim.toss(s.item, left, p.x, p.y + 1, p.z, false, s.wear);
  }
}

/** Makes what lies in the grid, once or until something runs out. Things that do not fit anywhere are never made. */
export function craft(sim: Sim, p: Maker, all: boolean, to?: number): boolean {
  const first = gridMakes(sim, p), width = gridWidth(sim);
  if (!first) return false;
  const { item, count } = first.gives, own = to !== undefined && to >= 0 && to < SLOT.armor;
  let made = 0;
  for (let n = 0; n < (all ? limitOf(item) : 1); n++) {
    if (n && gridMakes(sim, p) !== first) break;
    const at = own ? p.slots[to] : null, onto = own && (!at || (at.item === item && !at.wear && at.count + count <= limitOf(item)));
    if (own && !onto && !all) break;
    if (!onto && !hasRoom(p.slots, item, count)) break;
    for (let i = 0; i < width * width; i++) {
      const slot = slotAt(width, i), used = takeFrom(p.slots, slot, 1), left = used && itemDef(used.item)?.leaves;
      // The bucket of a cake stays behind, unless the thing itself is what is eaten out of it.
      if (left && left !== item && !itemDef(used!.item)!.meal && !p.slots[slot]) p.slots[slot] = stackOf(left, 1);
    }
    if (onto) { const s = p.slots[to!]; if (s) s.count += count; else p.slots[to!] = stackOf(item, count); } else addItem(p.slots, item, count);
    made += count;
  }
  if (!made) return false;
  sim.stats.made[item] = (sim.stats.made[item] ?? 0) + made;
  sim.emit({ type: "crafted", recipe: first.id, item, count: made });
  discover(sim, item);
  return true;
}

/**
 * Lays a recipe of the book out from the pack, for one craft or for as many as there is material. Pressing again on the same recipe
 * adds one more. If the grid cannot be cleared into the pack, nothing changes.
 */
export function layRecipe(sim: Sim, p: Maker, id: string, all: boolean): boolean {
  const r = Object.hasOwn(RECIPE, id) ? RECIPE[id] : null, width = gridWidth(sim);
  if (!r || !fitsGrid(r, width) || (sim.open && sim.open.station !== "crafting_table")) return false;
  const same = gridMakes(sim, p) === r;
  let have = 0;
  if (same) { have = Infinity; for (let i = 0; i < width * width; i++) { const s = p.slots[slotAt(width, i)]; if (s) have = Math.min(have, s.count); } }
  const before = copySlots(p.slots);
  for (let i = SLOT.grid; i < SLOT.grid + GRID; i++) {
    const s = p.slots[i];
    if (s && addItem(p.slots, s.item, s.count, s.wear)) { setSlots(p.slots, before); return false; }
    p.slots[i] = null;
  }
  const holds = (k: string) => countOf(p.slots, k), n = howOften(r, width, holds, all ? 64 : Math.min(64, have + 1)), cells = n ? layOut(r, width, holds, n) : null;
  if (!cells) { setSlots(p.slots, before); return false; }
  cells.forEach((c, i) => { if (!c) return; const k = Math.min(n, limitOf(c)); takeItem(p.slots, c, k); p.slots[slotAt(width, i)] = stackOf(c, k); });
  return true;
}

/** How many times in a row a recipe can be laid out, up to `most`. More material never makes less, so halving finds it. */
function howOften(r: Recipe, width: number, holds: (item: string) => number, most: number): number {
  let lo = 0, hi = most;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (layOut(r, width, holds, mid)) lo = mid; else hi = mid - 1; }
  return lo;
}

/** A page of the recipe book. */
export interface CardView {
  recipe: Recipe;
  /** Known by now. The others are not shown to anybody who still wants to find out. */
  known: boolean;
  /** Fits the grid that is open now. */
  fits: boolean;
  /** How many times in a row there is material for, up to 64, with what lies in the grid counted in. */
  times: number;
}
/** The whole book, in the order of the table, as somebody sees it now. */
export function recipeBook(sim: Sim, p: Maker): CardView[] {
  const width = gridWidth(sim), have = new Map<string, number>();
  for (const [i, s] of p.slots.entries()) if (s && (i < SLOT.armor || i >= SLOT.grid)) have.set(s.item, (have.get(s.item) ?? 0) + s.count);
  const holds = (k: string) => have.get(k) ?? 0;
  return RECIPES.map((recipe) => {
    const known = sim.mode === "workshop" || sim.cards.has(recipe.id);
    return { recipe, known, fits: fitsGrid(recipe, width), times: known ? howOften(recipe, 3, holds, 64) : 0 };
  });
}
