/**
 * Names that come from outside are looked up here first. The content tables are plain objects, so asking them for
 * "__proto__" or "constructor" would find something that is no item at all.
 */
import { BLOCKS } from "../src/content/blocks";
import { ITEMS } from "../src/content/items";
import { RECIPES } from "../src/content/recipes";

const items = new Set(ITEMS.map((i) => i.key)), recipes = new Set(RECIPES.map((r) => r.id)), blocks = new Set(BLOCKS.map((b) => b.key));
export const isItem = (v: unknown): v is string => typeof v === "string" && items.has(v);
export const isBlock = (v: unknown): v is string => typeof v === "string" && blocks.has(v);
export const isRecipe = (v: unknown): v is string => typeof v === "string" && recipes.has(v);
