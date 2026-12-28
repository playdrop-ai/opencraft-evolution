/**
 * The texts of the story, read the way a child reads them: short, no riddles, and every amount in a hint is the amount in
 * the recipe. Whether a line is warm is for people to say; this only holds what can be counted.
 */
import { describe, expect, it } from "vitest";
import { RECIPE, accepts } from "../src/content/recipes";
import { itemDef } from "../src/content/items";
import { ALMANAC_TEXT, GOAL_TEXT, NOTICE_TEXT } from "../src/content/story";

const EN: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, seven: 7, eight: 8 };
const FR: Record<string, number> = { une: 1, un: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, sept: 7, huit: 8 };
/** The first number word that stands right before a noun: "turn a log into planks" counts nothing, "four planks" does. */
const before = (text: string, noun: string, words: Record<string, number>): number | undefined => {
  for (const m of text.matchAll(new RegExp(`([\\p{L}-]+) ${noun}`, "giu"))) { const n = words[m[1].toLowerCase()]; if (n) return n; }
  return undefined;
};
const needs = (id: string, item: string) => RECIPE[id].needs.find((n) => n.item === item)!.count;
const sentences = (t: string) => t.split(/[.!?](?:\s|$)/).filter((x) => x.trim()).length;

describe("amounts in the hints", () => {
  const cases: [keyof typeof GOAL_TEXT, string, string, string, string][] = [
    ["table", "crafting_table", "any_planks", "planks", "planches"], ["pickaxe", "wood_pickaxe", "any_planks", "planks over", "planches au-dessus"], ["pickaxe", "wood_pickaxe", "stick", "sticks", "bâtons"],
    ["stone", "stone_pickaxe", "any_rough_stone", "blocks", "blocs"], ["stone", "stone_pickaxe", "stick", "sticks", "bâtons"], ["torches", "torch", "any_coal", "coal", "charbon"], ["torches", "torch", "stick", "stick", "bâton"],
    ["bed", "bed", "any_wool", "wool", "laines"], ["bed", "bed", "any_planks", "planks", "planches"], ["furnace", "furnace", "any_rough_stone", "cobblestones", "blocs"],
    ["iron_pickaxe", "iron_pickaxe", "iron_ingot", "iron ingots", "lingots"], ["iron_pickaxe", "iron_pickaxe", "stick", "sticks", "bâtons"], ["bow", "bow", "stick", "sticks", "bâtons"], ["bow", "bow", "string", "string", "ficelles"],
    ["diamond_pickaxe", "diamond_pickaxe", "diamond", "diamonds", "diamants"], ["next_spark", "wayspark", "glow_crystal", "glow crystals", "cristaux"], ["spark", "wayspark", "gold_ingot", "gold ingot", "lingot"], ["next_spark", "wayspark", "gold_ingot", "gold ingot", "lingot"],
    ["glow_arrows", "glow_arrow", "arrow", "arrows", "flèches"], ["glow_arrows", "glow_arrow", "glow_crystal", "glow crystal", "cristal"],
  ];
  for (const [id, recipe, item, inEnglish, enFrancais] of cases) it(`${id}: ${item} as in the recipe`, () => {
    const n = needs(recipe, item); expect(before(GOAL_TEXT[id].hint.en, inEnglish, EN)).toBe(n); expect(before(GOAL_TEXT[id].hint.fr, enFrancais, FR)).toBe(n);
  });
  it("say how many come out", () => {
    expect(RECIPE.torch.gives.count).toBe(4); expect(GOAL_TEXT.torches.hint.en).toContain("four torches"); expect(RECIPE.arrow.gives.count).toBe(4); expect(GOAL_TEXT.bow.hint.en).toContain("four arrows"); expect(RECIPE.glow_arrow.gives.count * 2).toBe(16);
    expect(accepts("any_rough_stone")).toContain(itemDef("cobblestone")!.key);
  });
});

describe("a text a ten-year-old can use", () => {
  it("opens with one sentence at a time", () => { for (const id of ["wood", "table", "pickaxe"] as const) for (const l of ["en", "fr"] as const) expect(sentences(GOAL_TEXT[id].hint[l]), `${id} ${l}`).toBe(1); });
  it("stays short everywhere", () => {
    for (const [id, g] of Object.entries(GOAL_TEXT)) for (const l of ["en", "fr"] as const) { expect(g.title[l].length, id).toBeLessThanOrEqual(40); expect(g.hint[l].length, `${id} ${l}`).toBeLessThanOrEqual(230); expect(sentences(g.hint[l]), `${id} ${l}`).toBeLessThanOrEqual(5); }
    for (const [id, n] of Object.entries(NOTICE_TEXT)) for (const l of ["en", "fr"] as const) { expect(n[l].length, `${id} ${l}`).toBeLessThanOrEqual(107); expect(sentences(n[l]), `${id} ${l}`).toBeLessThanOrEqual(3); }
    for (const [id, g] of Object.entries(ALMANAC_TEXT)) for (const l of ["en", "fr"] as const) { expect(g.title[l].length, id).toBeLessThanOrEqual(40); expect(g.hint[l].length, `${id} ${l}`).toBeLessThanOrEqual(130); }
  });
  it("never scolds and never speaks of losing", () => {
    for (const [id, n] of [...Object.entries(NOTICE_TEXT), ...Object.entries(GOAL_TEXT).map(([k, g]) => [k, g.hint] as const)]) { expect(n.en, id).not.toMatch(/\b(you lost(?! hardly)|failed?|wrong|too slow)\b/i); expect(n.fr, id).not.toMatch(/\b(échoué|échec|raté|trop lent)\b/i); }
  });
  it("speaks of nothing that is gone", () => {
    const gone = /greyshale|shale|verdel|skysteel|sunglass|lampwort|hammock|hamac|loom|basket|panier|slingbow|vigor|tuftback|puddlehop|lanternfinch|driftray|skitterling|burrowmaw|mossel/i;
    for (const table of [GOAL_TEXT, ALMANAC_TEXT]) for (const [id, g] of Object.entries(table)) expect(Object.values(g.title).concat(Object.values(g.hint)).join(" "), id).not.toMatch(gone);
    for (const [id, n] of Object.entries(NOTICE_TEXT)) expect(`${n.en} ${n.fr}`, id).not.toMatch(gone);
  });
});
