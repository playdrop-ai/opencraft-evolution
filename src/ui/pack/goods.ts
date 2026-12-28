/** The Creative list: everything there is, in seven tabs. A new item always finds a tab by what it is, so none can be missing. */
import { blockDef } from "../../content/blocks";
import { ITEMS, placedBlock, type ItemDef } from "../../content/items";
import { itemName } from "../text";
import { plain } from "./book";

export const GOODS = ["building", "nature", "useful", "tools", "armor", "food", "parts"] as const;
export type Good = (typeof GOODS)[number];

/** Things of a house that are used and not only looked at. */
const USEFUL = new Set(["crafting_table", "furnace", "chest", "bed", "torch", "lantern", "campfire", "ladder", "bookshelf", "powder_keg", "signal_flag", "brazier", "jack_o_lantern", "bucket", "water_bucket", "lava_bucket", "flint_and_steel", "shears", "grapple", "glider"]);
/** Rock and earth as they lie in the land. The rest of the stones is made by hand. */
const FOUND = new Set(["stone", "granite", "diorite", "andesite", "limestone", "dark_stone", "sandstone", "red_sandstone", "obsidian", "ice", "gravel"]);

export function goodOf(item: ItemDef): Good {
  if (USEFUL.has(item.key)) return "useful";
  if (item.group === "tool" || item.group === "shot") return "tools";
  if (item.group !== "block") return item.group === "armor" || item.group === "food" ? item.group : "parts";
  if (/(_door|_fence_gate|_trapdoor)$/.test(item.key)) return "useful";
  const { family, shape } = blockDef(placedBlock(item.key));
  return ["earth", "sand", "leaf", "plant", "seam"].includes(family) || FOUND.has(item.key) || (item.key.endsWith("_log") && shape === "cube") ? "nature" : "building";
}
const SHELF = new Map<Good, ItemDef[]>(GOODS.map((g) => [g, ITEMS.filter((i) => goodOf(i) === g)]));

/** What one tab holds. A search looks through all of them, in the player's language and without accents. */
export function goods(good: Good, search = ""): readonly ItemDef[] {
  const words = plain(search).split(/\s+/).filter(Boolean);
  if (!words.length) return SHELF.get(good)!;
  const starts = (i: ItemDef) => plain(itemName(i.key)).split(/[\s’'-]+/).some((w) => w.startsWith(words[0]));
  return ITEMS.filter((i) => { const s = plain(itemName(i.key)); return words.every((w) => s.includes(w)); }).sort((a, b) => Number(starts(b)) - Number(starts(a)));
}
