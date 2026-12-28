import { readFileSync, readdirSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ALMANAC_TEXT, GOAL_TEXT, NOTICE_TEXT, TITLE_TEXT } from "../src/content/story";
import { ITEMS } from "../src/content/items";
import { CREATURES } from "../src/content/creatures";
import { BLOCKS } from "../src/content/blocks";
import { readSettings } from "../src/ui/model";
import { en } from "../src/ui/text/en";
import { LANGUAGES, itemName, itemNote, language, onLanguage, pickLanguage, setLanguage, t, tMaybe, type LanguagePack } from "../src/ui/text";

const path = new URL("../src/ui/text/locales/", import.meta.url);
const locales = readdirSync(path).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
const load = (id: string): LanguagePack => JSON.parse(readFileSync(new URL(id + ".json", path), "utf8"));
const packOf = (id: string) => Response.json(load(id));
const blanks = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(",");
afterEach(() => { vi.unstubAllGlobals(); void setLanguage("en"); });

describe("choosing a language", () => {
  it("matches the store, restores choices and understands host tags", () => {
    const app = JSON.parse(readFileSync(new URL("../catalogue.json", import.meta.url), "utf8")).apps[0];
    const ids = LANGUAGES.map(({ id }) => id);
    expect(ids.sort()).toEqual([app.sourceLocale, ...Object.keys(app.listingLocalizations)].sort());
    expect(["en", "fr", ...locales].sort()).toEqual(ids);
    for (const id of ids) {
      expect(readSettings({ language: id }).language).toBe(id);
      expect(pickLanguage(id)).toBe(id);
    }
    for (const id of [null, 3, "toString", "xx", "constructor"]) expect(readSettings({ language: id }).language).toBe("auto");
    expect(["ZH_tw", "zh-HK", "zh-Hans-TW", "pt", "no-NO", "fr-CA", "in", "zz"].map(pickLanguage))
      .toEqual(["zh-Hant", "zh-Hant", "zh-Hans", "pt-BR", "nb", "fr", "id", "en"]);
  });

  it("stays readable after an interrupted download and retries a deliberate choice", async () => {
    await setLanguage("fr");
    const fetch = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(packOf("es"));
    vi.stubGlobal("fetch", fetch);
    expect(await setLanguage("es")).toBe("failed");
    expect(language()).toBe("fr");
    expect(await setLanguage("es")).toBe("ready");
    expect(t("title.journey")).toBe("Supervivencia");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("loads once and respects a later choice, including a return to the current language", async () => {
    let resolve!: (response: Response) => void;
    const fetch = vi.fn(() => new Promise<Response>((r) => { resolve = r; }));
    vi.stubGlobal("fetch", fetch);
    const seen: string[] = [], off = onLanguage(() => seen.push(language()));
    try {
      const first = setLanguage("de"), second = setLanguage("de");
      await setLanguage("en");
      resolve(packOf("de"));
      expect(await Promise.all([first, second])).toEqual(["superseded", "superseded"]);
      expect(seen).toEqual([]);
      await setLanguage("de");
      expect(seen).toEqual(["de"]);
      expect(fetch).toHaveBeenCalledTimes(1);
    } finally { off(); }
  });
});

describe("in-game translations", () => {
  const story: Record<string, string> = {};
  for (const [scope, goals] of Object.entries({ goal: GOAL_TEXT, almanac: ALMANAC_TEXT })) {
    for (const [id, goal] of Object.entries(goals)) {
      story[scope + "." + id] = goal.title.en;
      story[scope + "." + id + ".hint"] = goal.hint.en;
    }
  }
  for (const [scope, lines] of Object.entries({ "goal.say": NOTICE_TEXT, maker: TITLE_TEXT })) {
    for (const [id, line] of Object.entries(lines)) story[scope + "." + id] = line.en;
  }
  const credits = JSON.parse(readFileSync(new URL("../src/content/credits.json", import.meta.url), "utf8")) as { changed?: unknown }[];
  it.each(locales)("has all prompts, goals, items, names and credit lines in %s", async (id) => {
    const data = load(id);
    vi.stubGlobal("fetch", async (url: string) => {
      expect(url).toContain(id + ".json");
      return Response.json(data);
    });
    expect(await setLanguage(pickLanguage(id))).toBe("ready");
    expect(language()).toEqual(id);
    for (const [src, strings] of [[en, data.messages], [story, data.story]] as const) {
      expect(Object.keys(strings).sort()).toEqual(Object.keys(src).sort());
      for (const [key, text] of Object.entries(src)) {
        const value = tMaybe(key, "");
        expect(value.trim(), key).toBeTruthy();
        expect(blanks(value), key).toEqual(blanks(text));
      }
    }
    expect(new Set(t("worlds.names").split("|")).size).toBe(16);
    expect(Object.keys(data.creatures).sort()).toEqual(Object.keys(CREATURES).sort());
    for (const { key } of [...ITEMS, ...BLOCKS]) expect(data.items[key]?.trim(), key).toBeTruthy();
    const names = ITEMS.map(({ key }) => itemName(key));
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
    for (const { key, tool, armor, group, note } of ITEMS) {
      if (!note) continue;
      const text = itemNote(key);
      const entry = armor ? "armor" : tool?.made ? "tool:" + tool.kind : key;
      expect(text, key).toBeTruthy();
      expect(data.notes[entry] || (group === "block" && data.notes.block), key).toBeTruthy();
      expect(text, key).not.toContain("{n}");
      if (armor) expect(text, key).toContain(String(armor.points * 4));
    }
    credits.forEach((c, i) => {
      expect(data.more["credits." + i + ".what"]).toBeTruthy();
      if (c.changed) expect(data.more["credits." + i + ".changed"]).toBeTruthy();
    });
  });
});
