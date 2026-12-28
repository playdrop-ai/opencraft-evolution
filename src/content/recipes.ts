/**
 * Everything that can be made: patterns for the crafting grid, and what a furnace does. The matcher is pure, so the page
 * and the room server share it and always agree on what a grid makes.
 *
 * A pattern is written as rows of letters and matches anywhere in the grid, also mirrored left to right. Whatever fits into
 * two by two can be made in the pack, the rest wants a crafting table. "any_" in front of a name is a tag: see TAGS.
 */
import { WOODS, WOOLS } from "./blocks";
import { ARMORS, ARMOR_HEADS, HEADS, ITEM, ITEMS, PIECES, TIERS, TIERED_KINDS, type Piece, type TieredKind } from "./items";

/** Where something is made. "hands" is the grid of two by two in the pack. */
export type Station = "hands" | "crafting_table" | "furnace";
/** Chapters of the recipe book. */
export type Chapter = "building" | "useful" | "tools" | "armor" | "food" | "parts";
export interface Need { item: string; count: number }
export interface Recipe {
  id: string;
  /** The smallest place it can be made in. A crafting table makes whatever hands make. */
  station: "hands" | "crafting_table";
  chapter: Chapter;
  /** Size of the pattern. A shapeless one is as wide as it lies in the book. */
  width: number; height: number;
  /** Row by row: an item, a tag, or null for a cell that has to stay empty. */
  cells: readonly (string | null)[];
  /** Order and place of the things do not matter. */
  shapeless: boolean;
  /** The same as counts. The first one gives the recipe its name: the head of a tool, the wool of a bed. */
  needs: readonly Need[];
  gives: Need;
}
export interface Smelt { id: string; station: "furnace"; takes: string; gives: string; seconds: number }

const woods = (kind: string) => WOODS.map((w) => `${w}_${kind}`);
/** Members in the order in which they are spent. The first one is shown in the book. */
export const TAGS: Readonly<Record<string, { name: string; items: readonly string[] }>> = {
  any_log: { name: "any log", items: woods("log") },
  any_planks: { name: "any planks", items: woods("planks") },
  any_wool: { name: "any wool", items: WOOLS },
  any_coal: { name: "coal or charcoal", items: ["coal", "charcoal"] },
  any_rough_stone: { name: "cobblestone or dark stone", items: ["cobblestone", "dark_stone"] },
  any_fuel: { name: "any fuel", items: ["coal", "charcoal", ...ITEMS.filter((i) => i.fuel && i.key !== "coal" && i.key !== "charcoal" && i.group !== "tool" && !i.leaves).map((i) => i.key), "lava_bucket"] },
};
export const accepts = (need: string): readonly string[] => TAGS[need]?.items ?? [need];
const fits = (need: string, item: string): boolean => need === item || (TAGS[need]?.items.includes(item) ?? false);

const list: Recipe[] = [];
const parse = (s: string): Need => { const [item, n] = s.trim().split(" "); return { item, count: Number(n ?? 1) }; };
function put(chapter: Chapter, gives: string, width: number, cells: (string | null)[], shapeless: boolean, first: string, id?: string): void {
  const out = parse(gives), height = cells.length / width, needs: Need[] = [{ item: first, count: 0 }];
  for (const c of cells) if (c) { const n = needs.find((x) => x.item === c); if (n) n.count++; else needs.push({ item: c, count: 1 }); }
  list.push({ id: id ?? out.item, station: width <= 2 && height <= 2 ? "hands" : "crafting_table", chapter, width, height, cells, shapeless, needs, gives: out });
}
/** `key` says what the letters stand for, the one that gives the recipe its name first. A blank is an empty cell. */
function shaped(chapter: Chapter, gives: string, rows: string[], key: Record<string, string>, id?: string): void {
  put(chapter, gives, rows[0].length, [...rows.join("")].map((c) => (c === " " ? null : key[c])), false, Object.values(key)[0], id);
}
function mixed(chapter: Chapter, gives: string, items: string[], id?: string): void {
  const width = items.length === 1 ? 1 : items.length <= 4 ? 2 : 3, cells: (string | null)[] = [...items];
  while (cells.length % width) cells.push(null);
  put(chapter, gives, width, cells, true, items[0], id);
}

// ---- The first evening -------------------------------------------------------------------------------------------------
for (const w of WOODS) mixed("parts", `${w}_planks 4`, [`${w}_log`]);
shaped("parts", "stick 4", ["P", "P"], { P: "any_planks" });
shaped("useful", "crafting_table", ["PP", "PP"], { P: "any_planks" });
shaped("useful", "torch 4", ["c", "s"], { c: "any_coal", s: "stick" });
shaped("useful", "furnace", ["RRR", "R R", "RRR"], { R: "any_rough_stone" });
shaped("useful", "chest", ["PPP", "P P", "PPP"], { P: "any_planks" });
shaped("useful", "bed", ["WWW", "PPP"], { W: "any_wool", P: "any_planks" });

// ---- Tools and armor ---------------------------------------------------------------------------------------------------
const TOOL_SHAPES: Record<TieredKind, string[]> = {
  pickaxe: ["MMM", " s ", " s "], axe: ["MM", "Ms", " s"], shovel: ["M", "s", "s"], hoe: ["MM", " s", " s"], sword: ["M", "M", "s"],
};
for (const t of TIERS) for (const kind of TIERED_KINDS) shaped("tools", `${t}_${kind}`, TOOL_SHAPES[kind], { M: HEADS[t], s: "stick" });
shaped("tools", "shears", [" I", "I "], { I: "iron_ingot" });
mixed("tools", "flint_and_steel", ["flint", "iron_ingot"]);
shaped("tools", "bow", [" s-", "s -", " s-"], { "-": "string", s: "stick" });
shaped("tools", "arrow 4", ["f", "s", "v"], { f: "flint", s: "stick", v: "feather" });
shaped("tools", "shield", ["PIP", "PPP", " P "], { I: "iron_ingot", P: "any_planks" });
shaped("tools", "bucket", ["I I", " I "], { I: "iron_ingot" });
// Ours: a hook over a coil of line, and a sheet of leather over a bar.
shaped("tools", "grapple", ["I I", " I ", "---"], { I: "iron_ingot", "-": "string" });
shaped("tools", "glider", ["LLL", "LsL", "- -"], { L: "leather", s: "stick", "-": "string" });
shaped("tools", "glow_arrow 8", ["aaa", "aGa", "aaa"], { G: "glow_crystal", a: "arrow" });
const ARMOR_SHAPES: Record<Piece, string[]> = {
  helmet: ["MMM", "M M"], chestplate: ["M M", "MMM", "MMM"], leggings: ["MMM", "M M", "M M"], boots: ["M M", "M M"],
};
for (const a of ARMORS) for (const p of PIECES) shaped("armor", `${a}_${p}`, ARMOR_SHAPES[p], { M: ARMOR_HEADS[a] });

// ---- Building ----------------------------------------------------------------------------------------------------------
const slab = ["MMM"], stairs = ["M  ", "MM ", "MMM"], square = ["MM", "MM"];
for (const w of WOODS) {
  const M = `${w}_planks`;
  shaped("building", `${w}_slab 6`, slab, { M }); shaped("building", `${w}_stairs 4`, stairs, { M });
  shaped("building", `${w}_fence 3`, ["MsM", "MsM"], { M, s: "stick" }); shaped("building", `${w}_door 3`, ["MM", "MM", "MM"], { M });
  shaped("building", `${w}_fence_gate`, ["sMs", "sMs"], { M, s: "stick" }); shaped("building", `${w}_trapdoor 2`, ["MMM", "MMM"], { M });
}
for (const [key, M] of [["stone", "stone"], ["cobblestone", "cobblestone"], ["stone_brick", "stone_bricks"], ["brick", "bricks"], ["sandstone", "sandstone"]]) {
  shaped("building", `${key}_slab 6`, slab, { M }); shaped("building", `${key}_stairs 4`, stairs, { M });
}
shaped("building", "cobblestone_wall 6", ["MMM", "MMM"], { M: "cobblestone" });
shaped("building", "stone_bricks 4", square, { M: "stone" });
shaped("building", "bricks", square, { M: "brick" });
shaped("building", "sandstone", square, { M: "sand" });
shaped("building", "red_sandstone", square, { M: "red_sand" });
shaped("building", "clay", square, { M: "clay_ball" });
shaped("building", "snow_block", square, { M: "snow_layer" });
shaped("building", "snow_layer 6", slab, { M: "snow_block" });
shaped("building", "thatch 2", square, { M: "sugar_cane" });
shaped("building", "hay_bale", ["MMM", "MMM", "MMM"], { M: "wheat" });
// What lies in a chest by the stack goes into blocks, nine to one, and comes out of them again.
for (const [key, M] of [["coal", "coal"], ["copper", "copper_ingot"], ["iron", "iron_ingot"], ["gold", "gold_ingot"], ["diamond", "diamond"]]) {
  shaped("building", `${key}_block`, ["MMM", "MMM", "MMM"], { M }); mixed("parts", `${M} 9`, [`${key}_block`]);
}
shaped("building", "coarse_dirt 4", ["Dg", "gD"], { D: "dirt", g: "gravel" });
mixed("building", "mossy_cobblestone", ["cobblestone", "vines"]);
mixed("building", "mossy_stone_bricks", ["stone_bricks", "vines"]);
shaped("building", "glass_pane 16", ["MMM", "MMM"], { M: "glass" });
shaped("building", "iron_bars 16", ["MMM", "MMM"], { M: "iron_ingot" });
shaped("building", "amber_glass 8", ["GGG", "GdG", "GGG"], { G: "glass", d: "dandelion" });
shaped("building", "white_wool", square, { M: "string" });
mixed("building", "red_wool", ["white_wool", "poppy"]);
mixed("building", "yellow_wool", ["white_wool", "dandelion"]);
mixed("building", "blue_wool", ["white_wool", "cornflower"]);
mixed("building", "green_wool", ["white_wool", "dandelion", "cornflower"]);
mixed("building", "green_wool", ["white_wool", "cactus"], "green_wool_cactus");
shaped("building", "bookshelf", ["PPP", "BBB", "PPP"], { B: "book", P: "any_planks" });
shaped("building", "ladder 3", ["s s", "sss", "s s"], { s: "stick" });

// ---- Useful things -----------------------------------------------------------------------------------------------------
shaped("useful", "lantern", ["C", "t"], { C: "copper_ingot", t: "torch" });
shaped("useful", "lantern", ["I", "t"], { I: "iron_ingot", t: "torch" }, "lantern_iron");
shaped("useful", "jack_o_lantern", ["P", "t"], { P: "pumpkin", t: "torch" });
shaped("useful", "campfire", [" s ", "scs", "LLL"], { L: "any_log", c: "any_coal", s: "stick" });
shaped("useful", "powder_keg", ["PgP", "ggg", "PgP"], { g: "gunpowder", P: "any_planks" });
shaped("useful", "signal_flag 2", ["sW", "s "], { W: "any_wool", s: "stick" });
// Ours: the light that wakes a tower of the ring.
shaped("useful", "wayspark", [" C ", "CGC", " C "], { C: "glow_crystal", G: "gold_ingot" });
shaped("parts", "bowl 4", ["P P", " P "], { P: "any_planks" });
shaped("parts", "paper 3", slab, { M: "sugar_cane" });
mixed("parts", "book", ["leather", "paper", "paper", "paper"]);
mixed("parts", "wheat 9", ["hay_bale"]);

// ---- Food --------------------------------------------------------------------------------------------------------------
shaped("food", "bread", slab, { M: "wheat" });
mixed("food", "sugar", ["sugar_cane"]);
mixed("food", "mushroom_stew", ["red_mushroom", "brown_mushroom", "bowl"]);
mixed("food", "pumpkin_pie", ["pumpkin", "sugar", "egg"]);
shaped("food", "golden_apple", ["GGG", "GaG", "GGG"], { G: "gold_ingot", a: "apple" });

shaped("tools", "fishing_rod", ["  S", " S~", "S ~"], { S: "stick", "~": "string" });

export const RECIPES: readonly Recipe[] = list;
export const RECIPE: Readonly<Record<string, Recipe>> = Object.fromEntries(list.map((r) => [r.id, r]));

// ---- The furnace -------------------------------------------------------------------------------------------------------
export const SMELT_SECONDS = 10;
/** One for each thing that goes in, in the order of the items. */
export const SMELTS: readonly Smelt[] = ITEMS.filter((i) => i.smelts).map((i) => ({ id: `smelt_${i.key}`, station: "furnace", takes: i.key, gives: i.smelts!, seconds: SMELT_SECONDS }));
const smelting = new Map(SMELTS.map((s) => [s.takes, s]));
export const smeltOf = (item: string): Smelt | null => smelting.get(item) ?? null;
/** Seconds a piece burns, 0 for what does not. A lava bucket leaves its `leaves` in the slot. */
export const fuelOf = (item: string): number => (Object.hasOwn(ITEM, item) ? ITEM[item].fuel ?? 0 : 0);

// ---- The matcher -------------------------------------------------------------------------------------------------------
/** What lies in a grid, row by row. `null` is an empty cell. */
export type Grid = readonly (string | null)[];

/** Cuts empty rows and columns off the edges. Null when nothing lies there. */
function trimmed(grid: Grid, width: number): { width: number; height: number; cells: (string | null)[] } | null {
  let x0 = width, x1 = -1, y0 = Infinity, y1 = -1;
  grid.forEach((c, i) => { if (!c) return; const x = i % width, y = Math.floor(i / width); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
  if (x1 < 0) return null;
  const cells: (string | null)[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells.push(grid[y * width + x] ?? null);
  return { width: x1 - x0 + 1, height: y1 - y0 + 1, cells };
}
function matchesShape(r: Recipe, cells: Grid, mirror: boolean): boolean {
  for (let i = 0; i < cells.length; i++) {
    const x = i % r.width, need = r.cells[mirror ? i - x + r.width - 1 - x : i], have = cells[i];
    if (need === null ? have !== null : have === null || !fits(need, have)) return false;
  }
  return true;
}
/** Gives every need a thing of its own. Small numbers, so trying is enough. */
function matchesMix(needs: readonly string[], have: string[]): boolean {
  if (!needs.length) return !have.length;
  return have.some((h, i) => fits(needs[0], h) && matchesMix(needs.slice(1), have.filter((_, k) => k !== i)));
}
const filled = (cells: Grid) => cells.reduce((n, c) => n + (c ? 1 : 0), 0);
/** Recipes by how many things lie in them, so a full grid is not held against every small one. */
const bySize = new Map<number, Recipe[]>();
for (const r of list) { const n = filled(r.cells), have = bySize.get(n); if (have) have.push(r); else bySize.set(n, [r]); }

/**
 * What a grid makes, or null. `width` is 2 for the pack and 3 for a crafting table. One craft takes one thing from every
 * cell that is not empty, and nothing else.
 */
export function matchGrid(grid: Grid, width: number): Recipe | null {
  const t = trimmed(grid, width);
  if (!t) return null;
  const things = t.cells.filter((c): c is string => c !== null);
  for (const r of bySize.get(things.length) ?? []) {
    if (r.shapeless ? matchesMix(r.cells.filter((c): c is string => c !== null), things)
      : r.width === t.width && r.height === t.height && (matchesShape(r, t.cells, false) || matchesShape(r, t.cells, true))) return r;
  }
  return null;
}
/** Whether a recipe fits a grid of this width at all. */
export const fitsGrid = (r: Recipe, width: number): boolean => r.width <= width && r.height <= width;

/**
 * Lays a recipe out: which item goes into which cell, for `times` crafts in a row out of what somebody holds. A tag takes one
 * kind for all its cells where one kind is enough, so a door is oak all over, and mixes only where it has to. Null when
 * something is missing or the grid is too small. Nothing is spent here.
 */
export function layOut(r: Recipe, width: number, holds: (item: string) => number, times = 1): (string | null)[] | null {
  if (!fitsGrid(r, width)) return null;
  const left = new Map<string, number>(), has = (k: string) => { if (!left.has(k)) left.set(k, holds(k)); return left.get(k)!; };
  const picks = new Map<string, string[]>();
  // What has to be exactly this comes first, so a tag never takes it away.
  for (const n of [...r.needs].sort((a, b) => Number(!!TAGS[a.item]) - Number(!!TAGS[b.item]))) {
    const options = accepts(n.item), whole = options.find((k) => has(k) >= n.count * times), got: string[] = [];
    for (const k of whole ? [whole] : options) while (got.length < n.count && has(k) >= times) { got.push(k); left.set(k, has(k) - times); }
    if (got.length < n.count) return null;
    picks.set(n.item, got);
  }
  const out = new Array<string | null>(width * width).fill(null);
  r.cells.forEach((c, i) => { if (c) out[Math.floor(i / r.width) * width + (i % r.width)] = picks.get(c)!.shift()!; });
  return out;
}
/** The most times in a row that a recipe can be laid out, up to `most`. */
export function timesPossible(r: Recipe, width: number, holds: (item: string) => number, most = 64): number {
  let n = 0;
  while (n < most && layOut(r, width, holds, n + 1)) n++;
  return n;
}

// ---- The recipe book ---------------------------------------------------------------------------------------------------
/** Recipes that use an item, directly or through a tag. */
const uses = new Map<string, Recipe[]>();
for (const r of list) for (const n of r.needs) for (const item of accepts(n.item)) {
  const have = uses.get(item) ?? [];
  if (!have.includes(r)) have.push(r);
  uses.set(item, have);
}
export const recipesUsing = (item: string): readonly Recipe[] => uses.get(item) ?? [];
/** What calls a recipe up. One of these is enough. */
export const keysOf = (r: Recipe): readonly string[] => accepts(r.needs[0].item);
/**
 * Whether the book of somebody who has held all this shows a recipe: once the thing that gives it its name was in the pack,
 * and for the big grid once there has been a crafting table. Laying things out by hand always works, whatever the book says.
 */
export const turnsUp = (r: Recipe, seen: { has(item: string): boolean }): boolean =>
  (r.station === "hands" || seen.has(r.station)) && keysOf(r).some((k) => seen.has(k));

/** Every way to make an item in a grid, the everyday one first. Two ways share one entry of the book. */
const ways = new Map<string, Recipe[]>();
for (const r of list) { const have = ways.get(r.gives.item); if (have) have.push(r); else ways.set(r.gives.item, [r]); }
export const waysTo = (item: string): readonly Recipe[] => ways.get(item) ?? [];
