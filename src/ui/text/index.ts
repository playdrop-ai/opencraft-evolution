import { itemDef } from "../../content/items";
import { TAGS } from "../../content/recipes";
import { ALMANAC_TEXT, GOAL_TEXT, NOTICE_TEXT, TITLE_TEXT, type GoalText, type Line } from "../../content/story";
import { en, type TextKey } from "./en";
import { BLOCK, BLOCKS } from "../../content/blocks";
import { CREATURES } from "../../content/creatures";
import type { CreatureKind } from "../../contract";
import { fr, frCreatures, frItems, frNotes, frTiers, frTools } from "./fr";

import { isLanguage, type Language } from "./languages";

export type { TextKey };
export { LANGUAGES, pickLanguage, type Language } from "./languages";
type Words = Record<string, string>;
export interface LanguagePack {
  messages: Record<TextKey, string>;
  story: Words;
  items: Words;
  notes: Words;
  creatures: Words;
  more: Words;
}

// English and French ship with the interface. Load only the chosen extra language.
// Static asset URLs let a failed request retry even when the browser caches module failures.
const paths = import.meta.glob<string>("./locales/*.json", { eager: true, query: "?url", import: "default" });
const cache = new Map<Language, LanguagePack>();
const pending = new Map<Language, Promise<LanguagePack>>();
const listeners = new Set<() => void>();
let current: Language = "en", request = 0, pack: LanguagePack | undefined;

function fetchLanguage(lang: Language): Promise<LanguagePack> {
  const existing = pending.get(lang);
  if (existing) return existing;
  const loading = fetch(paths[`./locales/${lang}.json`], { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12_000) })
    .then(async (response) => {
      if (!response.ok) throw new Error("Language unavailable");
      const data: LanguagePack = await response.json();
      if (!data?.messages?.["title.tagline"] || !data.story || !data.items || !data.notes || !data.creatures || !data.more) {
        throw new Error("Language incomplete");
      }
      cache.set(lang, data);
      return data;
    }).finally(() => pending.delete(lang));
  pending.set(lang, loading);
  return loading;
}

export const language = (): Language => current;
/** A cached choice takes effect immediately, even if another download is still on its way. */
export async function setLanguage(next: Language): Promise<"ready" | "failed" | "superseded"> {
  const ticket = ++request;
  if (!isLanguage(next)) next = "en";
  if (current === next) return "ready";
  if (next !== "en" && next !== "fr" && !cache.has(next)) {
    try { await fetchLanguage(next); }
    catch { return ticket === request ? "failed" : "superseded"; }
    if (ticket !== request) return "superseded";
  }
  pack = cache.get(next);
  current = next;
  for (const fn of listeners) fn();
  return "ready";
}
export function onLanguage(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }

/**
 * What the game itself says, from src/content/story.ts: "goal.<id>" and "goal.<id>.hint", "maker.<id>" for what the land
 * calls somebody, "almanac.<id>" with its ".hint", and "goal.say.<id>", for the notices of the moment.
 */
function story(key: string): string | undefined {
  if (pack && Object.hasOwn(pack.story, key)) return pack.story[key];
  const base = current === "fr" ? "fr" : "en";
  const [kind, id, more] = key.split(".") as [string, string?, string?], of = (table: object, name = ""): unknown => (Object.hasOwn(table, name) ? (table as Record<string, unknown>)[name] : undefined);
  if (kind === "almanac" || (kind === "goal" && id !== "say")) { const g = of(kind === "goal" ? GOAL_TEXT : ALMANAC_TEXT, id) as GoalText | undefined; return knit((more === "hint" ? g?.hint : more ? undefined : g?.title)?.[base]); }
  const line = (kind === "goal" ? of(NOTICE_TEXT, more) : kind === "maker" ? of(TITLE_TEXT, id) : undefined) as Line | undefined;
  return knit(line?.[base]);
}
/** French sets a space before some signs, and a line must not begin with one of them. */
const knit = (text: string | undefined): string | undefined => (current === "fr" ? text?.replace(/ (?=[:;?!])/g, "\u00a0") : text);

const rules = new Map<Language, Intl.PluralRules>();
function single(n: number): boolean {
  let rule = rules.get(current);
  if (!rule) { rule = new Intl.PluralRules(current); rules.set(current, rule); }
  return rule.select(n) === "one";
}
const dictionary = (): Words => pack?.messages ?? (current === "fr" ? fr : en);
const word = (table: Words, key: string) => Object.hasOwn(table, key) ? table[key] : undefined;
export type Vars = Record<string, string | number>;
export function t(key: TextKey, vars?: Vars): string {
  const table = dictionary(), one = typeof vars?.n === "number" && single(vars.n) ? table[`${key}.one`] : undefined;
  const text = one ?? word(table, key) ?? word(en, key) ?? story(key) ?? key;
  return vars ? text.replace(/\{(\w+)\}/g, (all, name) => (name in vars ? String(vars[name]) : all)) : text;
}
/** For keys built at run time. Falls back to the given text instead of showing a raw key. */
export function tMaybe(key: string, fallback: string): string {
  return word(dictionary(), key) ?? story(key) ?? word(en, key) ?? fallback;
}

const readable = (key: string) => key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** English things that are counted. What is not in here is a stuff, like stone or wool, or has its s already. French writes the number behind the name. */
const COUNTED = /(block|log|slab|fence|gate|door|sapling|crystal|fern|dandelion|poppy|cornflower|mushroom|pumpkin|pad|pane|bale|ladder|wall|table|furnace|chest|bed|torch|lantern|campfire|keg|flag|brazier|stick|ingot|diamond|ball|brick|feather|bone|book|bookshelf|egg|bowl|bucket|apple|stew|pie|arrow|wayspark|veil|axe|shovel|hoe|sword|bow|shield|line|glider|helmet|chestplate|bush|cactus|carpet|sign|boat)$/i;
export const several = (name: string): string => (/^Block of /.test(name) ? name.replace("Block", "Blocks") : !COUNTED.test(name) ? name : /(ch|sh)$/.test(name) ? `${name}es` : name.replace(/y$/, "ie").replace(/f$/, "ve").replace(/cactus$/i, (c) => `${c[0]}actu`) + "s").replace(/actus$/, "acti");
/** The name of a thing, or of `n` of them. */
export function itemName(key: string, n = 1): string { const one = nameOf(key); return n > 1 && current === "en" ? several(one) : one; }
function nameOf(key: string): string {
  if (TAGS[key]) return tMaybe(`tag.${key}`, TAGS[key].name);
  const def = itemDef(key);
  if (pack && Object.hasOwn(pack.items, key)) return pack.items[key];
  if (current === "fr") {
    if (frItems[key]) return frItems[key];
    const made = def?.tool?.made ?? def?.armor?.made, kind = def?.tool?.kind ?? def?.armor?.piece;
    if (made && kind) return `${frTools[kind] ?? kind} ${frTiers[made] ?? made}`;
  }
  // A lamp of the trail can be looked at, but nobody carries one.
  return def?.name ?? BLOCKS[BLOCK[key]]?.name ?? readable(key);
}
export function itemNote(key: string): string {
  const def = itemDef(key);
  if (!def) return "";
  if (pack) {
    if (def.armor) return pack.notes.armor.replace("{n}", String(def.armor.points * 4));
    const name = def.tool?.made ? `tool:${def.tool.kind}` : key;
    return word(pack.notes, name) ?? (def.group === "block" ? pack.notes.block : def.note);
  }
  if (current !== "fr") return def.note;
  if (def.armor) return frNotes.armor.replace("{n}", String(def.armor.points * 4));
  if (def.tool) return frNotes[`tool:${def.tool.kind}`] ?? def.note;
  // Three kinds of tree share one line.
  return frNotes[key] ?? frNotes[/_(sapling|log|fence_gate|trapdoor)$/.exec(key)?.[1] ?? ""] ?? (def.group === "block" ? frNotes.block : def.note);
}
export const creatureName = (kind: CreatureKind): string => (current === "fr" ? frCreatures[kind] : pack?.creatures[kind]) ?? CREATURES[kind].name;

/** Keep legal names and license terms verbatim. Only the description of each contribution changes. */
export function creditLine(index: number, field: "what" | "changed", line?: Line): string | undefined {
  return pack?.more[`credits.${index}.${field}`] ?? line?.[current === "fr" ? "fr" : "en"];
}
/** Region keys arrive as "birch_forest", "Birch Forest" or "birchForest"; all read the same here. */
export const regionKey = (region: string): string => region.toLowerCase().replace(/[^a-z]/g, "");
export const regionName = (region: string): string => tMaybe(`region.${regionKey(region)}`, readable(region));
