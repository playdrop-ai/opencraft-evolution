/** What the player reads and presses: one and many, the game's own voice in both languages, questions in a row, and pages that hold still. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALMANAC_TEXT, GOAL_TEXT, NOTICE_TEXT, TITLE_TEXT } from "../src/content/story";
import { setLanguage, t, type Question } from "../src/ui";
import { Later, Questions } from "../src/ui/questions";
import { en } from "../src/ui/text/en";
import { fr } from "../src/ui/text/fr";
import { tMaybe } from "../src/ui/text";
import { makerTitle } from "../src/ui/words";

afterEach(() => { setLanguage("en"); vi.useRealTimers(); });
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");

describe("one and many", () => {
  it("French counts nothing and one alike, English only one", () => {
    setLanguage("fr");
    expect([1, 2, 8].map((n) => plain(t("friends.count", { n, max: 8 })))).toEqual(["1 joueur sur 8", "2 joueurs sur 8", "8 joueurs sur 8"]);
    expect([0, 1, 2].map((n) => plain(t("map.found", { n })))).toEqual(["0 parcelle explorée", "1 parcelle explorée", "2 parcelles explorées"]);
    expect([1, 2].map((n) => plain(t("ago.day", { n })))).toEqual(["il y a 1 jour", "il y a 2 jours"]);
    setLanguage("en");
    expect([0, 1, 2].map((n) => t("map.found", { n }))).toEqual(["0 patches explored", "1 patch explored", "2 patches explored"]);
    expect(plain(t("ago.day", { n: 1 }))).toBe("1 day ago");
  });
  it("every sentence for a single thing has one for many, with the same blanks", () => {
    const blanks = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join();
    for (const table of [en, fr] as Record<string, string>[]) for (const key of Object.keys(table).filter((k) => k.endsWith(".one"))) {
      const many = table[key.slice(0, -4)];
      expect(many, key).toBeTruthy();
      if (table[key].includes("{n}")) expect(blanks(table[key]), key).toBe(blanks(many));
    }
  });
});

describe("a full room", () => {
  it("tells somebody who is one of the eight what to do about it", () => {
    expect(plain(en["gate.room_full"])).toMatch(/one of them.*other device.*wait a minute\.$/);
    expect(plain(fr["gate.room_full"])).toMatch(/l’un d’eux.*autre appareil.*attendez une minute\.$/);
    for (const s of [en["gate.room_full"], fr["gate.room_full"]]) expect(s).not.toMatch(/ [:;?!]/);
  });
});

describe("the game's own voice", () => {
  const says = { goal: GOAL_TEXT, notice: NOTICE_TEXT, maker: TITLE_TEXT };
  /** The words of the story, letter by letter, and in French no sign that a line break could tear from its word. */
  const same = (shown: string, written: string, id: string) => { expect(plain(shown), id).toBe(plain(written)); expect(shown, id).not.toMatch(/ [:;?!]/); };
  it("speaks the player's language: goals, hints, notices, titles, the almanac and the ending", () => {
    for (const l of ["en", "fr"] as const) {
      setLanguage(l);
      for (const [id, g] of Object.entries(says.goal)) { same(tMaybe(`goal.${id}`, "?"), g.title[l], id); same(tMaybe(`goal.${id}.hint`, "?"), g.hint[l], id); }
      for (const [id, line] of Object.entries(says.notice)) same(tMaybe(`goal.say.${id}`, "?"), line[l], id);
      for (const [id, a] of Object.entries(ALMANAC_TEXT)) { same(tMaybe(`almanac.${id}`, "?"), a.title[l], id); same(tMaybe(`almanac.${id}.hint`, "?"), a.hint[l], id); }
      for (const [id, line] of Object.entries(says.maker)) same(makerTitle(id), line[l], id);
    }
    expect(Object.keys(says.goal)).toContain("free");
    expect([makerTitle(null), tMaybe("goal.nonsense", "as sent"), tMaybe("goal.say.nonsense", "as sent"), tMaybe("goal.constructor", "as sent")]).toEqual(["", "as sent", "as sent", "as sent"]);
  });
  it("has no second copy of a goal that could grow old", () => {
    for (const table of [en, fr]) expect(Object.keys(table).filter((k) => k.startsWith("goal."))).toEqual([]);
  });
});

describe("questions", () => {
  const q = (title: string): Question => ({ title, text: "", yes: "Yes" });
  it("wait for their turn, and each gets its own answer", async () => {
    const shown: (string | null)[] = [], all = new Questions((x) => shown.push(x?.title ?? null));
    const a = all.ask(q("A")), b = all.ask(q("B"));
    expect(shown).toEqual(["A"]);
    all.answer(true); all.answer(false);
    expect([await a, await b, shown, all.open]).toEqual([true, false, ["A", "B", null], false]);
  });
  it("are asked once when they are the same, and can be taken away without an answer", async () => {
    const shown: (string | null)[] = [], all = new Questions((x) => shown.push(x?.title ?? null));
    const a = all.ask(q("A")), again = all.ask(q("A")), b = all.ask(q("B"));
    all.withdraw(); all.withdraw(); all.answer(true);
    expect([await a, await again, await b, shown]).toEqual([null, null, null, ["A", null]]);
  });
});

describe("a page that is drawn again", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  it("holds still under a press, until the click has had its time, and then draws the latest once", () => {
    const later = new Later(), drawn: number[] = [];
    later.run(() => drawn.push(1)); expect(drawn).toEqual([1]);
    later.press(); later.run(() => drawn.push(2)); later.run(() => drawn.push(3));
    expect(drawn).toEqual([1]);
    later.release(); expect(drawn).toEqual([1]);
    vi.advanceTimersByTime(100); expect(drawn).toEqual([1, 3]);
    later.press(); later.release(); later.press(); later.run(() => drawn.push(4)); vi.advanceTimersByTime(100); expect(drawn).toEqual([1, 3]);
    later.release(); vi.advanceTimersByTime(100); expect(drawn).toEqual([1, 3, 4]);
  });
  it("waits for somebody who types, and lets go of what a page that has gone was owed", () => {
    let typing = true;
    const later = new Later(() => typing), drawn: number[] = [];
    later.run(() => drawn.push(1)); expect(drawn).toEqual([]);
    typing = false; later.go(); later.go(); expect(drawn).toEqual([1]);
    later.press(); later.run(() => drawn.push(2)); later.drop(); later.release(); vi.advanceTimersByTime(100);
    expect(drawn).toEqual([1]);
  });
});
