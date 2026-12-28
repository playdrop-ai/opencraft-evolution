/** What the Shelf remembers of a maker: a title, and optional goals. All of it is read from the counters, never saved. */
import { ALMANAC_TEXT, TITLE_TEXT, type AlmanacId, type Tongue, type TitleId } from "../content/story";
import { countOf } from "./inventory";
import { WOOLS } from "../content/blocks";
import { ITEM } from "../content/items";
import type { Sim } from "./sim";
import { proudWins, deepLamp, ringLit } from "./ring";

export interface AlmanacEntry { id: AlmanacId; title: string; hint: string; have: number; need: number; done: boolean }

/** Bread, a stew, a pie, and every kind of cooked meat. */
const DISHES: readonly (readonly string[])[] = [["bread"], ["mushroom_stew"], Object.keys(ITEM).filter((k) => k.endsWith("_pie")), ...Object.keys(ITEM).filter((k) => k.startsWith("cooked_")).map((k) => [k])];
/** From the softest to the hardest that somebody makes by themselves; gold is there for show. */
export const PICKS: readonly string[] = ["wood_pickaxe", "stone_pickaxe", "iron_pickaxe", "gold_pickaxe", "diamond_pickaxe"];
const made = (s: Sim, ...ids: string[]) => ids.reduce((n, id) => n + (s.stats.made[id] ?? 0), 0);
const kinds = (s: Sim, ids: readonly string[]) => ids.filter((id) => s.stats.made[id]).length;
const placed = (s: Sim, ...ids: string[]) => ids.reduce((n, id) => n + (s.stats.placedOf[id] ?? 0), 0);

const had = (s: Sim, item: string): number => Math.max(s.stats.found[item] ?? 0, s.stats.made[item] ?? 0, countOf(s.player.slots, item));

const ENTRIES: readonly { id: AlmanacId; need: number; have(s: Sim): number }[] = [
  { id: "five_picks", need: 5, have: (s) => kinds(s, PICKS) },
  { id: "full_iron", need: 1, have: (s) => s.stats.iron },
  { id: "full_diamond", need: 1, have: (s) => s.stats.shine },
  { id: "long_arm", need: 1, have: (s) => (made(s, "grapple") ? s.stats.hooked : 0) },
  { id: "first_flight", need: 10, have: (s) => Math.floor(s.stats.glided) },
  { id: "every_dish", need: DISHES.length, have: (s) => DISHES.filter((d) => d.some((k) => s.stats.eaten[k])).length },
  { id: "farmer", need: 30, have: (s) => s.stats.reaped },
  { id: "shepherd", need: 5, have: (s) => WOOLS.filter((c) => had(s, c) > 0).length },
  { id: "rider", need: 1000, have: (s) => (s.stats.horses ? Math.floor(s.stats.ridden) : 0) },
  { id: "good_dog", need: 1, have: (s) => s.stats.wolves },
  { id: "bright_house", need: 30, have: (s) => placed(s, "torch", "lantern") },
  { id: "glazier", need: 12, have: (s) => placed(s, "glass", "glass_pane", "amber_glass") },
  { id: "mason", need: 1000, have: (s) => s.stats.placed },
  { id: "door_windows", need: 3, have: (s) => s.stats.framed },
  { id: "library", need: 6, have: (s) => placed(s, "bookshelf") },
  { id: "night_watch", need: 30, have: (s) => ["zombie", "skeleton", "spider"].reduce((n, k) => n + Math.min(10, s.stats.beaten[k] ?? 0), 0) },
  { id: "deep_pockets", need: 16, have: (s) => s.stats.found.diamond ?? 0 },
  { id: "naturalist", need: 100, have: (s) => s.seen.size },
  { id: "ten_dawns", need: 10, have: (s) => s.stats.dawns },
  { id: "proud_ring", need: 4, have: proudWins },
  { id: "unbroken", need: 1, have: (s) => (deepLamp(s)?.state === "lit" && s.stats.faints === 0 ? 1 : 0) },
];
export const almanac = (sim: Sim): AlmanacEntry[] => ENTRIES.map(({ id, need, have }) => {
  const n = Math.min(need, have(sim)), text = ALMANAC_TEXT[id];
  return { id, title: text.title.en, hint: text.hint.en, have: n, need, done: n >= need };
});

/** One line of the almanac page, in the language asked for. */
export interface AlmanacLine { id: AlmanacId; title: string; text: string; have: number; need: number; done: boolean }
export interface AlmanacPage { lines: AlmanacLine[]; done: number; of: number }
/**
 * Everything the almanac page shows. It is read from counters the room sends to every guest, so it is right for them too.
 * What is under way comes first, the furthest along at the top, then what nobody has begun, then what is done.
 */
export function almanacPage(sim: Sim, tongue: Tongue): AlmanacPage {
  const lines = almanac(sim).map(({ id, have, need, done }) => ({ id, title: ALMANAC_TEXT[id].title[tongue], text: ALMANAC_TEXT[id].hint[tongue], have, need, done }));
  const rank = (l: AlmanacLine) => (l.done ? -1 : l.have / l.need);
  return { lines: lines.sort((a, b) => rank(b) - rank(a)), done: lines.filter((l) => l.done).length, of: lines.length };
}

export function titleOf(sim: Sim): { id: TitleId; text: string } | null {
  const n = ringLit(sim), id: TitleId | null = deepLamp(sim)?.state === "lit" ? "ringkeeper" : n >= 4 ? "trailkeeper" : n > 0 ? "lamplighter" : null;
  return id ? { id, text: TITLE_TEXT[id].en } : null;
}
