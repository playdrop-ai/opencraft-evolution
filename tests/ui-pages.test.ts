/** Every page in English and French, plus the smallest phone in every language: big enough to touch, whole words, and within reach of a controller. */
import { describe, expect, it } from "vitest";
import { settled, sheets } from "./sheet";
import { LANGUAGES } from "../src/ui/text/languages";

const { there, open } = await sheets();
/** The pages of a world, and those before one. */
const OUT = ["pause", "signals", "pack", "almanac", "map", "looks", "settings", "friends", "help"], HOME = ["title", "worlds", "friends", "looks", "settings", "help"];

/** Looks at the page that is open. Runs in the browser. */
function look(walk: boolean): string[] {
  const bad: string[] = [], W = innerWidth, { ui } = (window as any).sheet, name = (e: Element) => `${e.className} "${(e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 40)}"`;
  const shown = (e: Element) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && e.getClientRects().length > 0;
  for (const e of document.querySelectorAll<HTMLElement>(".oc-ui button, .oc-ui input, .oc-ui select, .oc-ui a")) {
    if (!shown(e)) continue; const b = ((e.matches("input") && e.closest("label")) || e).getBoundingClientRect();
    // Nine squares of the pack have to share the width of the glass, and the seven leaves of the recipe book its column. Those are narrower, side by side without a gap, and as high as a finger wants.
    const [w, h] = e.matches(".oc-pack .oc-slot") ? [Math.min(37.5, W / 9 - 6), 38.5] : e.matches(".oc-shelves button") ? [30.5, 39.5] : e.matches(".oc-pack :is(.oc-search, .oc-only)") ? [43.5, 39.5] : [43.5, 43.5];
    if (b.width < w || b.height < h) bad.push(`${name(e)} is ${b.width.toFixed(0)}x${b.height.toFixed(0)}`);
    // Rows of chips scroll sideways; everything else has to be on the glass.
    if (!e.closest(".oc-chips") && (b.left < -1 || b.right > W + 1)) bad.push(`${name(e)} is off the side`);
  }
  for (const e of document.querySelectorAll<HTMLElement>(".oc-ui *")) {
    // What a card has to say may end in dots. A press on it shows the rest, which has its own test.
    if (!shown(e) || e.matches(".tell") || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) continue;
    const s = getComputedStyle(e); if (s.display === "inline" || s.overflow === "visible" || e.clientWidth < 3 || e.clientHeight < 3) continue;
    if (e.scrollWidth > e.clientWidth + 1 || (!["auto", "scroll"].includes(s.overflowY) && e.scrollHeight > e.clientHeight + 3)) bad.push(`${name(e)} is cut`);
  }
  // On the map the stick moves the cloth; shoulder buttons, "extra", "accept" and "back" do the rest.
  if (ui.current === "map" || !walk) return bad;
  const page = document.querySelector(".oc-ui")!, reach = new Set<Element>(), wait: HTMLElement[] = [];
  (document.activeElement as HTMLElement | null)?.blur(); ui.onNav("down"); const first = document.activeElement as HTMLElement; reach.add(first); wait.push(first);
  while (wait.length) { const at = wait.pop()!; for (const d of ["up", "down", "left", "right"]) { if ((at as HTMLInputElement).type === "range" && (d === "left" || d === "right")) continue; at.focus(); ui.onNav(d); const to = document.activeElement as HTMLElement; if (to !== document.body && !reach.has(to)) { reach.add(to); wait.push(to); } } }
  for (const e of page.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), select:not(:disabled)")) if (e.tabIndex >= 0 && shown(e) && !e.hasAttribute("data-aside") && !reach.has(e)) bad.push(`no way to ${name(e)}`);
  return bad;
}

describe.skipIf(!there)("the pages at every size", () => {
  // In ten parts, so that none of them takes long on a busy machine.
  const parts = [["voxel", "fr"], ["voxel", "en"], ["pixel", "fr"], ["toon", "fr"], ["real", "fr"]].flatMap(([style, lang]) => [{ style, lang, where: "in a world" }, { style, lang, where: "before a world and at the stations" }]);
  it.each(parts)("can be touched, read and walked at the largest interface: $style, $lang, $where", async ({ style, lang, where }) => {
    const found: string[] = [];
    const stations = ["table", "pack&book", "furnace", "chest", "pack&mode=workshop"].map((s) => [`screen=${s}`, ["pack"]] as const);
    for (const [start, pages] of where === "in a world" ? [["screen=crew&inworld", OUT] as const] : [["screen=title&saved", HOME] as const, ...stations]) {
      const page = await open(`${start}&corners=1&scale=1.25`, { device: "touch", look: style, lang });
      for (const p of pages) {
        if (pages.length > 1) await page.evaluate((p) => { (window as any).sheet.ui.go(p); }, p);
        for (const [width, height] of [[1280, 720], [1044, 587], [844, 390], [390, 844], [360, 780], [320, 568]]) {
          await page.setViewportSize({ width, height }); await settled(page); expect(await page.evaluate(() => (window as any).sheet.ui.current)).toBe(p);
          // Once with the letters of this machine and once with the widest a device may have. The way of a controller is the same in every look.
          for (const letters of style === "pixel" ? [""] : ["", "wide"]) {
            await page.evaluate((l) => { (window as any).sheet.letters(l); for (const e of document.querySelectorAll(".oc-scroll")) e.scrollTop = 0; }, letters);
            found.push(...(await page.evaluate(look, lang === "en" && !letters)).map((f) => `${width}x${height} ${start.replace("screen=", "")} ${p}${letters && ", wide letters"}: ${f}`));
          }
        }
      }
      await page.close();
    }
    expect(found).toEqual([]);
  }, 300_000);

  it("separates retry from cancelling a party and keeps controller focus", async () => {
    const page = await open("screen=loading", { device: "pad" });
    try {
      const result = await page.evaluate(async () => {
        const { ui } = (window as any).sheet, log: string[] = [];
        const retry = () => log.push("retry"), cancel = () => log.push("back");
        const labels = async (stage: string, onRetry: typeof retry | null, onBack: typeof cancel | null) => {
          ui.loading(.2, stage, onRetry, onBack);
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const buttons = [...document.querySelectorAll(".oc-loading button")];
          return [buttons.map((b) => b.textContent), buttons.indexOf(document.activeElement!)];
        };
        const first = await labels("slow", retry, null);
        ui.onNav("accept");
        const both = await labels("download", retry, cancel);
        ui.onNav("right"); ui.onNav("accept"); ui.onNav("back");
        const waiting = await labels("gate", null, cancel);
        ui.onNav("accept");
        const gone = await labels("download", null, null);
        ui.onNav("back");
        return { first, both, waiting, gone, log, hint: document.querySelector(".oc-loading [role='alert']")!.textContent };
      });
      expect(result).toMatchObject({
        first: [["Try again"], 0], both: [["Try again", "Back"], 0], waiting: [["Back"], 0], gone: [[], -1],
        log: ["retry", "back", "back", "back"],
      });
      expect(result.hint).toContain("reopen");
    } finally { await page.close(); }
  });

  it.each([[844, 390], [667, 375], [568, 320]])("loading and failure stand in one column on a phone on its side: %i x %i", async (width, height) => {
    const page = await open("screen=loading", { w: width, h: height, device: "touch" });
    const bad = await page.evaluate(async () => {
      const { ui } = (window as any).sheet, bad: string[] = [];
      for (const look of ["pixel", "voxel", "toon", "real"]) for (const lang of ["en", "fr"]) for (const stage of ["world", "gate", "failed", "lost", "slow", "graphics", "download"]) {
        ui.setLook(look); ui.applySetting("language", lang, true); ui.loading(0.5, stage, ["world", "gate"].includes(stage) ? null : () => {}, ["gate", "download", "slow"].includes(stage) ? () => {} : null); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const all = [...document.querySelectorAll(".oc-loading > *")].map((e) => ([...e.querySelectorAll(":scope > svg:not(.oc-icon)")].find((p) => p.getClientRects().length) ?? e).getBoundingClientRect()), say = (what: string) => bad.push(`${look} ${lang} ${stage}: ${what}`);
        // A page that has failed asks for one more try; there is no bar left to watch.
        if (all.length !== (["gate", "slow"].includes(stage) ? 4 : 3)) say(`${all.length} parts`);
        all.forEach((b, i) => { if (Math.abs((b.left + b.right) / 2 - innerWidth / 2) > 2) say(`part ${i} is off the middle`); if (b.top < 0 || b.bottom > innerHeight) say(`part ${i} is off the page`); if (i && b.top < all[i - 1].bottom) say(`part ${i} is not below the one before`); });
        if (stage !== "world" && all.at(-1)!.height > 52) say("the button is stretched");
      }
      return bad;
    });
    expect(bad).toEqual([]); await page.close();
  }, 300_000);
});

describe.skipIf(!there)("the credits in the settings", () => {
  it.each(["en", "fr"])("name every maker at every size, without a cut word, and read out the licenses that lie beside the game (%s)", async (lang) => {
    const page = await open("screen=settings", { device: "touch", look: "pixel", lang }), found: string[] = [];
    // The build writes the file; the page of the tools has none.
    await page.route("**/third-party-notices.txt", (r) => r.fulfill({ contentType: "text/plain", body: "OpenCraft Evolution contains these libraries. Elvaerwyn" }));
    await page.locator(".oc-settings .oc-chip").nth(4).tap();
    const list = page.locator(".oc-credits"); for (const maker of ["Elvaerwyn", "Mindfront", "HUTUBS", "Brinkmann", "NVIDIA", "Google", "MakeHuman", "Dan Ulrich", "PlayDrop", "three.js"]) expect(await list.textContent()).toContain(maker);
    for (const [width, height] of [[1280, 720], [844, 390], [390, 844], [320, 568]]) { await page.setViewportSize({ width, height }); await settled(page); found.push(...(await page.evaluate(look, false)).map((f) => `${width}x${height}: ${f}`)); }
    expect(found).toEqual([]);
    await page.locator(".oc-setbody > button").tap(); await page.locator(".oc-setbody pre").waitFor(); expect(await page.locator(".oc-setbody pre").textContent()).toContain("Elvaerwyn");
    await page.close();
  });
});

describe.skipIf(!there)("language choices on a phone", () => {
  it.each(LANGUAGES)("fits all four pictures and both camera choices in Pixel ($id)", async ({ id }) => {
    const page = await open("screen=title&saved&corners=1&scale=1.25", { device: "touch", lang: id, look: "pixel", w: 320, h: 568 });
    try {
      await page.locator(`.oc-ui[lang="${id}"]`).waitFor();
      await settled(page);
      expect(await page.evaluate(look, false)).toEqual([]);
      expect(await page.evaluate(() => {
        const [logo, play, styles, buttons] = [".oc-wordmark", ".oc-ways", ".oc-minilooks", ".oc-footbtns"]
          .map((s) => document.querySelector(s)!.getBoundingClientRect());
        return logo.bottom <= play.top && play.bottom <= styles.top && styles.bottom <= buttons.top && buttons.bottom <= innerHeight;
      })).toBe(true);
      await page.evaluate(() => (window as any).sheet.ui.go("looks"));
      await settled(page);
      expect(await page.evaluate(look, false)).toEqual([]);
      expect(await page.locator(".oc-looks").evaluate((view) => view.scrollWidth - view.clientWidth)).toBeLessThanOrEqual(1);
    } finally { await page.close(); }
  }, 20_000);

  it("recovers from a lost connection without covering the menu or losing the last choice", async () => {
    const page = await open("screen=settings", { device: "touch", lang: "fr", w: 375, h: 812 });
    try {
      let tries = 0;
      await page.route("**/locales/es.json", (route) => tries++ === 0 ? route.abort() : route.continue());
      const change = async () => {
        await page.locator(".oc-language").tap();
        await page.locator('.oc-language-list button[lang="es"]').tap();
      };
      await change();
      const warning = page.locator(".oc-language-error");
      await warning.waitFor();
      expect(await page.locator(".oc-language").textContent()).toContain("Français");
      const bottom = await warning.evaluate((el) => el.getBoundingClientRect().bottom);
      expect(bottom).toBeLessThan(await page.locator(".oc-tabs").evaluate((el) => el.getBoundingClientRect().top));
      await change();
      await page.locator('.oc-ui[lang="es"] .oc-language').waitFor();
      await settled(page);
      expect(await warning.count()).toBe(0);
      expect(await page.locator(".oc-language").textContent()).toContain("Español");
      expect(tries).toBe(2);
    } finally { await page.close(); }
  });

  it("never replaces Auto on failure and retries the saved language when the network returns", async () => {
    const page = await open("screen=settings", { device: "touch", lang: "en", w: 375, h: 812 });
    try {
      await page.route("**/locales/de.json", (route) => route.abort());
      await page.evaluate(async () => {
        const { ui } = (window as any).sheet;
        ui.applySetting("language", "auto", true);
        await ui.languageReady;
        ui.applySetting("language", "de");
        await ui.languageReady;
      });
      expect(await page.evaluate(() => (window as any).sheet.ui.settings.language)).toBe("auto");
      expect(await page.evaluate(() => (window as any).sheet.log.filter((s: string) => s.startsWith("set language")))).toEqual([]);
      await page.evaluate(async () => {
        const { ui } = (window as any).sheet;
        ui.applySetting("language", "de", true);
        await ui.languageReady;
        ui.applySetting("language", "de");
        await ui.languageReady;
      });
      expect(await page.evaluate(() => (window as any).sheet.ui.settings.language)).toBe("de");
      await page.unroute("**/locales/de.json");
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await page.locator('.oc-ui[lang="de"]').waitFor();
      await settled(page);
      expect(await page.locator(".oc-language").textContent()).toContain("Deutsch");
      expect(await page.locator(".oc-language-error").count()).toBe(0);
    } finally { await page.close(); }
  });

  it.each(["newworld", "newshared"])("keeps a typed name, seed and mode through late changes in %s", async (screen) => {
    const page = await open("screen=" + screen, { device: "touch", lang: "en", w: 375, h: 812 });
    try {
      const inputs = page.locator(".oc-newworld input");
      await inputs.nth(0).fill("Río Verde");
      await inputs.nth(1).fill("758126");
      await page.locator(".oc-kind.is-workshop").tap();
      for (const lang of ["es", "fr"]) {
        await page.evaluate((lang) => (window as any).sheet.ui.applySetting("language", lang, true), lang);
        await page.locator('.oc-ui[lang="' + lang + '"]').waitFor();
        await settled(page);
        expect(await inputs.nth(0).inputValue()).toEqual("Río Verde");
        expect(await inputs.nth(1).inputValue()).toEqual("758126");
        expect(await page.locator(".oc-kind.is-workshop").getAttribute("aria-checked")).toBe("true");
      }
    } finally { await page.close(); }
  });

  it("finishes a manual language selection even when the host and cloud save arrive late", async () => {
    const page = await open("screen=settings", { device: "touch", lang: "fr", w: 375, h: 812 });
    try {
      await Promise.all([
        page.waitForRequest("**/locales/de.json"),
        page.evaluate(() => {
          const { ui } = (window as any).sheet;
          ui.applySetting("language", "de");
          ui.setLocale("en-GB");
          ui.loadSettings({ ...ui.settings, language: "auto", thirdPerson: true });
        }),
      ]);
      await page.evaluate(() => (window as any).sheet.ui.languageReady);
      expect(await page.locator(".oc-ui").getAttribute("lang")).toBe("de");
      expect(await page.evaluate(() => (window as any).sheet.log.filter((s: string) => s.startsWith("set language")))).toEqual(['set language="de"']);
      expect(await page.evaluate(() => (window as any).sheet.ui.settings.thirdPerson)).toBe(true);
    } finally { await page.close(); }
  });

  it.each([false, true])("retries an explicit offline selection only for the same player (changed player %s)", async (switched) => {
    const page = await open("screen=settings", { device: "touch", lang: "fr", w: 375, h: 812 });
    try {
      await page.route("**/locales/es.json", (route) => route.abort());
      await page.evaluate(async () => {
        const { ui } = (window as any).sheet;
        ui.applySetting("language", "es");
        await ui.languageReady;
      });
      await page.locator(".oc-language-error").waitFor();
      await page.unroute("**/locales/es.json");
      await page.evaluate(async (change) => {
        const { ui } = (window as any).sheet;
        if (change) ui.discardLanguageChoice();
        window.dispatchEvent(new Event("online"));
        await ui.languageReady;
      }, switched);
      expect(await page.locator(".oc-ui").getAttribute("lang")).toBe(switched ? "fr" : "es");
      expect(await page.evaluate(() => (window as any).sheet.log.filter((s: string) => s.startsWith("set language"))))
        .toEqual(switched ? [] : ['set language="es"']);
      expect(await page.locator(".oc-language-error").count()).toBe(0);
    } finally { await page.close(); }
  });

  it("keeps Arabic menus away from host controls and the crafting grid in physical order", async () => {
    const page = await open("screen=settings&corners=1", { device: "touch", lang: "ar", w: 844, h: 390 });
    try {
      await page.locator('.oc-ui[lang="ar"]').waitFor();
      await settled(page);
      const close = await page.locator(".oc-close").boundingBox();
      expect(close!.x).toBeGreaterThanOrEqual(64);
      expect(close!.x + close!.width).toBeLessThanOrEqual(844 - 108);
      await page.evaluate(() => (window as any).sheet.ui.go("pack"));
      await settled(page);
      for (const selector of [".oc-nine.is-bar", ".oc-grid"]) {
        const x = await page.locator(selector).first().evaluate((row) => [...row.children].map((e) => e.getBoundingClientRect().x));
        expect(x[0], selector).toBeLessThan(x[1]);
      }
    } finally { await page.close(); }
  });
});
