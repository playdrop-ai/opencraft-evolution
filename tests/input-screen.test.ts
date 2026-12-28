/**
 * What the eye and the thumb meet, measured in a real browser with the real interface page: a rule that loses against
 * another one looks right in the file and is wrong on the glass. Skipped where Chrome is not installed.
 */
import { describe, expect, it } from "vitest";
import { GOAL_TEXT, NOTICE_TEXT } from "../src/content/story";
import { en } from "../src/ui/text/en";
import { fr } from "../src/ui/text/fr";
import { sheets, type Page } from "./sheet";

const { there, open } = await sheets();
const STYLES = ["pixel", "voxel", "toon", "real"], PAGES = ["title", "worlds", "friends", "pause", "pack", "map", "almanac", "looks", "settings", "help", "signals", "faint"];
const SIZES: [string, number, number][] = [["tall", 390, 844], ["short", 844, 390], ["wide", 1024, 768]];

async function sheet(w: number, h: number, query = "", quiet = false): Promise<Page> {
  const page = await open(`${query.slice(1)}&corners=1`, { w, h, device: "touch", quiet });
  // The words of the page itself, for tests that make it say something.
  await page.addScriptTag({ type: "module", content: `import { t } from "/src/ui/text/index.ts"; window.words = t;` });
  await page.waitForFunction(() => "words" in window);
  return page;
}

describe.skipIf(!there)("on the glass", () => {
  it("shows friends who come and go on every page, on the title too, and lets taps through", async () => {
    await Promise.all(SIZES.map(async ([layout, w, h]) => {
      const page = await sheet(w, h, "&screen=hud");
      for (const at of PAGES) {
        const seen = await page.evaluate(async (at) => {
          const ui = (window as any).sheet.ui; ui.go(at); ui.notes.clear(); ui.say("Maple joined the island"); ui.notes.pickup("dirt", 2, performance.now()); await new Promise((r) => setTimeout(r, 320));
          // The word fades in. On a busy machine that takes longer than the third of a second it is drawn for.
          for (const end = performance.now() + 5000; performance.now() < end && getComputedStyle(document.querySelector(".oc-note.is-word")!).opacity !== "1";) await new Promise((r) => requestAnimationFrame(r));
          const e = document.querySelector<HTMLElement>(".oc-note.is-word")!, other = document.querySelector<HTMLElement>(".oc-note:not(.is-word)")!, b = e.getBoundingClientRect(), c = getComputedStyle(e);
          const x = b.x + b.width / 2, y = b.y + b.height / 2, through = !e.contains(document.elementFromPoint(x, y)), fix = document.createElement("style");
          fix.textContent = ".oc-notes, .oc-notes * { pointer-events: auto !important; }"; document.head.append(fix); const top = e.contains(document.elementFromPoint(x, y));
          fix.remove();
          return { at: document.querySelector<HTMLElement>(".oc-ui")!.dataset.screen, shown: e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && c.opacity === "1", top, through, inside: b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight, pickup: other.checkVisibility() };
        }, at);
        expect(seen, `${layout} ${at}`).toEqual({ at, shown: true, top: true, through: true, inside: true, pickup: false });
      }
      await page.close();
    }));
  }, 300_000);

  // Every look has letters of its own width, and so has every device: each is measured with the letters of this machine and with the widest ones.
  // French is the longer language, so the other looks are held to that. Upright the browser's own bars take a fifth of the height.
  const PHONES: [number, number][] = [[390, 844], [375, 667], [360, 780], [360, 640], [320, 568], [844, 390], [780, 360], [667, 375]];
  it.each([["voxel", [...PHONES, [932, 430]], ["en", "fr"]], ["pixel", PHONES, ["fr"]], ["toon", PHONES, ["fr"]], ["real", PHONES, ["fr"]]] as [string, [number, number][], string[]][])("keeps every line of the story inside its frame, clear of the aim, the marker, the goal and the lessons: %s", async (look, sizes, langs) => {
    const found: string[] = [];
    for (const [w, h] of sizes) for (const lang of langs) {
      const page = await sheet(w, h, `&screen=hud&lang=${lang}&goal=wood&marker&lessons=walk,look&look=${look}`, true);
      found.push(...(await page.evaluate(async ({ goals, notices, long }) => {
        const { state, ui, letters } = (window as any).sheet, bad: string[] = [], tiny = innerWidth <= 350 || innerHeight <= 640 && innerWidth < innerHeight;
        const at = (q: string) => { const e = document.querySelector<HTMLElement>(q); if (!e || !e.checkVisibility({ visibilityProperty: true }) || (q === ".oc-said" && !e.classList.contains("is-on"))) return null; return e.getBoundingClientRect(); };
        const hit = (a: DOMRect | null, b: DOMRect | null) => !!a && !!b && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        const frames = async (n: number) => { for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r)); };
        // Lays the words out at once instead of waiting for the next two pictures: there are a thousand lines to look at.
        const settle = () => { ui.update(state); ui.update(state); };
        const measure = (what: string) => {
          const boxes = { goal: at(".oc-goal"), hint: at(".oc-goal .hint.is-on"), said: at(".oc-said"), hands: at(".oc-hands.is-on"), marker: at(".oc-marker"), aim: at(".oc-cross .over"), bar: at(".oc-bar"), rail: at(".oc-rail"), vitals: at(".oc-vitals"), label: at(".oc-note") } as Record<string, DOMRect | null>;
          const names = Object.keys(boxes);
          names.forEach((a, i) => { for (const b of names.slice(i + 1)) if (hit(boxes[a], boxes[b]) && !(a === "goal" && b === "hint")) bad.push(`${what}: ${a} over ${b}`); });
          for (const a of ["goal", "hint", "said", "hands"]) { const b = boxes[a]; if (b && (b.left < 0 || b.top < 0 || b.right > innerWidth || b.bottom > innerHeight)) bad.push(`${what}: ${a} leaves the screen`); }
          for (const q of [".oc-goal b", ".oc-said", ".oc-goal .hint"]) { const e = document.querySelector<HTMLElement>(q)!; if (at(q) && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)) bad.push(`${what}: ${q} is cut`); }
          if (boxes.hint && boxes.hint.left < 6) bad.push(`${what}: the advice touches the edge of the screen`);
          const name = at(".oc-goal b"), frame = boxes.goal; if (name && frame && (name.left < frame.left || name.right > frame.right || name.bottom > frame.bottom + 0.5)) bad.push(`${what}: the name of the goal leaves its frame`);
          return boxes;
        };
        // The name of the thing in hand shows for a moment at the start, where a low phone has the advice.
        await frames(12); ui.bar.heldUntil = 0;
        for (const wide of ui.el.dataset.style === "pixel" ? [""] : ["", "wide"]) {
        letters(wide); state.said = null; const as = wide && "wide letters, ";
        for (const lessons of [["walk", "look"], []]) for (const id of goals) {
          state.goal = { ...state.goal, id, begun: false }; state.lessons = lessons; if (!lessons.length) ui.hands.clear(); ui.notes.clear(); ui.event({ type: "cardFound", recipe: "chest" }); settle();
          // The smallest phones show the advice only to those who ask for it.
          const b = measure(`${as}${id}${lessons.length ? " with lessons" : ""}`); if (!lessons.length && !b.hint && !tiny) bad.push(`${as}${id}: no advice`); if (lessons.length && !b.hands) bad.push(`${as}${id}: no lessons`);
        }
        // The longest advice stands open while the game speaks.
        state.lessons = [];
        for (const id of notices) { state.goal = { ...state.goal, id: long }; state.said = { id: `say.${id}`, text: "" }; settle(); const b = measure(`${as}say.${id}`); if (!b.said) bad.push(`${as}${id}: not said`); if ((!b.goal && !tiny) || !b.marker) bad.push(`${as}${id}: hides the goal`); }
        }
        return bad;
      }, { goals: Object.keys(GOAL_TEXT), notices: Object.keys(NOTICE_TEXT), long: Object.entries(GOAL_TEXT).sort((a, b) => b[1].hint.fr.length - a[1].hint.fr.length)[0][0] })).map((f) => `${w}x${h} ${lang} ${f}`));
      await page.close();
    }
    expect(found).toEqual([]);
  }, 300_000);

  // A window can be as narrow as a phone, or half of one when the page is enlarged for weak eyes, and it still has keys.
  it.each([[320, 480], [360, 640], [390, 844], [430, 800]] as const)("shows every button of the row at the top in a window of %ix%i, alone and with friends", async (w, h) => {
    const found: string[] = [];
    for (const look of ["pixel", "toon"]) for (const screen of ["hud&goal=wood", "online&goal=wood"]) for (const device of ["keyboard", "pad"]) {
      const page = await sheet(w, h, `&screen=${screen}&device=${device}&lang=fr&look=${look}`, true);
      found.push(...(await page.evaluate(async () => {
        const { ui, letters } = (window as any).sheet, bad: string[] = [];
        for (const wide of ui.el.dataset.style === "pixel" ? [""] : ["", "wide"]) {
          letters(wide); for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
          const all = [...document.querySelectorAll<HTMLElement>(".oc-rail button")].map((e) => ({ name: e.getAttribute("aria-label"), b: e.getBoundingClientRect() })), goal = document.querySelector(".oc-goal")!.getBoundingClientRect();
          if (all.length < 4) bad.push(`only ${all.length} buttons`);
          for (const { name, b } of all) { if (b.left < 0 || b.right > innerWidth) bad.push(`${wide} ${name} from ${Math.round(b.left)} to ${Math.round(b.right)}`); if (goal.height && b.bottom > goal.top + 1 && b.left < goal.right) bad.push(`${wide} ${name} over the goal`); }
        }
        return bad;
      })).map((f) => `${look} ${screen} ${device}: ${f}`));
      await page.close();
    }
    expect(found).toEqual([]);
  }, 120_000);

  // The key and the word of every shortcut beside a mouse: on a low window they go round three times.
  it.each([["keyboard", 844, 390, 1], ["keyboard", 1044, 587, 1], ["keyboard", 1044, 587, 1.25], ["pad", 1044, 587, 1.25], ["keyboard", 1280, 720, 1.25], ["pad", 844, 390, 1], ["touch", 1044, 587, 1.25], ["keyboard", 390, 844, 1.25]] as const)("keeps labels, bar, signs, shortcuts and words apart with %s at %ix%i, interface %d", async (device, w, h, scale) => {
    const found: string[] = [];
    for (const lang of ["en", "fr"]) {
      const page = await sheet(w, h, `&screen=hud&lang=${lang}&device=${device}&goal=wood&marker&lessons=dig,place`, true);
      found.push(...(await page.evaluate(async (scale) => {
        const { state, ui, emit, letters } = (window as any).sheet, t = (window as any).words, bad: string[] = [], frames = async (n: number) => { for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r)); };
        for (const wide of ["", "wide"]) {
        letters(wide); ui.agree(); ui.applySetting("hudScale", scale); ui.notes.clear(); for (const item of ["dirt", "cobblestone", "wheat"]) emit({ type: "pickup", item, count: 1 });
        for (const said of [false, true]) {
          if (said) ui.refuse(() => t("no.air")); await frames(5);
          const boxes = [".oc-goal", ".oc-vitals", ".oc-bar", ".oc-rail button", ".oc-note", ".oc-hands.is-on .oc-handtag", ".oc-said.is-on"].flatMap((q) => [...document.querySelectorAll<HTMLElement>(q)].filter((e) => e.checkVisibility({ visibilityProperty: true })).map((e) => ({ q, name: `${q} ${e.textContent!.trim().slice(0, 14)}`, b: e.getBoundingClientRect() })));
          if (new Set(boxes.map((b) => b.q)).size < 6) bad.push(`only ${[...new Set(boxes.map((b) => b.q))]}`); const as = wide && "wide letters, ";
          boxes.forEach((x, i) => {
            if (x.b.left < 0 || x.b.top < 0 || x.b.right > innerWidth || x.b.bottom > innerHeight) bad.push(`${as}${x.name} leaves the screen`);
            for (const y of boxes.slice(i + 1)) if (x.q !== y.q) { const over = [Math.min(x.b.right, y.b.right) - Math.max(x.b.left, y.b.left), Math.min(x.b.bottom, y.b.bottom) - Math.max(x.b.top, y.b.top)]; if (over[0] > 1 && over[1] > 1) bad.push(`${as}${x.name} over ${y.name} by ${over.map(Math.round).join("x")}`); }
          });
          if (state.lessons.length !== 2) bad.push("the lessons are gone");
        }
        }
        return bad;
      }, scale)).map((f) => `${lang}: ${f}`));
      await page.close();
    }
    expect(found).toEqual([]);
  }, 300_000);

  it("goes from the shelf up through the tabs to the search and only then to the close button", async () => {
    const page = await sheet(1044, 587, "&screen=pack&mode=workshop&inworld&device=pad");
    const press = (nav: string) => page.evaluate((nav) => { (window as any).sheet.ui.onNav(nav); const e = document.activeElement as HTMLElement; return e.dataset.shelf ? "tab" : e.matches(".oc-search") ? "search" : e.matches(".oc-close") ? "close" : e.matches(".is-goods .oc-entry") ? "goods" : e.className; }, nav);
    await page.locator(".is-goods .is-recent").first().focus();
    expect([await press("up"), await press("up"), await press("up")]).toEqual(["tab", "search", "close"]);
    await page.locator(".oc-search").focus(); expect(await press("accept"), "A on the search goes to what it found").toBe("goods");
    await page.close();
  }, 300_000);

  it("asks for a block in reach before it says how one digs, and a finger needs none, for it digs what it rests on", async () => {
    for (const [w, h] of [[390, 844], [844, 390]]) for (const [lang, device, far, near] of [["en", "touch", "hold a finger|on a block nearby", "hold a finger|on a block nearby"], ["fr", "touch", "gardez le doigt|sur un bloc proche", "gardez le doigt|sur un bloc proche"], ["en", "keyboard", "aim at a block first", ""], ["fr", "pad", "visez d’abord un bloc", ""]]) {
      const page = await sheet(w, h, `&screen=hud&lang=${lang}&device=${device}&lessons=dig&goal=wood&marker`);
      const small = () => page.evaluate(() => { const b = document.querySelector(".oc-handtag")!.getBoundingClientRect(); return b.left < 0 || b.right > innerWidth ? "leaves the screen" : [...document.querySelectorAll<HTMLElement>(".oc-handtag[data-lesson=dig] small")].map((e) => e.innerText.trim().replace(/\s*\n\s*/g, "|")).join("|"); });
      const aim = (at: string) => page.evaluate((at) => { (window as any).sheet.state.aim = at; }, at);
      await aim("none"); await expect.poll(small, { message: `${w} ${lang} ${device}` }).toBe(far);
      await aim("block"); await expect.poll(small, { message: `${w} ${lang} ${device}, a block` }).toBe(near);
      // The marks slip off for a moment on the way from one block to the next: the words stay.
      await aim("none"); await page.waitForTimeout(150); expect(await small()).toBe(near); await expect.poll(small).toBe(far);
      if (process.env.HINT_SHOTS && device === "touch") await page.screenshot({ path: `${process.env.HINT_SHOTS}/${w}-${lang}.png` });
      await page.close();
    }
  }, 300_000);

  it("tells a hand on a controller how a row is laid, with the name of its own button", async () => {
    for (const [lang, words] of [["en", /^Keep (LT|L2|ZL) held to lay a row toward where you look\.$/], ["fr", /^Maintenez (LT|L2|ZL) pour poser une rangée vers où vous regardez\.$/]] as const) {
      const page = await sheet(1044, 587, `&screen=help&inworld&device=pad&lang=${lang}`);
      const said = await page.evaluate(() => { const p = document.querySelector<HTMLElement>(".oc-help section")!.querySelector("p"); return p ? { text: p.innerText.trim(), cut: p.scrollWidth > p.clientWidth + 1 } : null; });
      expect(said?.text).toMatch(words); expect(said?.cut).toBe(false);
      await page.close();
    }
  }, 300_000);

  it("puts what is already said into the other language as well", async () => {
    const page = await sheet(1280, 720, "&screen=hud&device=keyboard");
    const heard = await page.evaluate(async () => {
      const { ui, emit } = (window as any).sheet, t = (window as any).words, frames = async () => { for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r)); };
      const tell = () => ({ note: document.querySelector(".oc-note.is-word")!.textContent, pickup: document.querySelector(".oc-note:not(.is-word)")!.textContent, line: document.querySelector(".oc-said")!.textContent, call: document.querySelector(".oc-call")!.textContent });
      ui.notes.clear(); emit({ type: "pickup", item: "dirt", count: 2 }); ui.say(() => t("friends.copied")); ui.announce(() => t("hud.deepLamp")); ui.refuse(() => t("no.air")); await frames();
      const before = tell(); ui.applySetting("language", "fr"); await frames(); const after = tell();
      ui.go("worlds"); ui.answer(() => t("gate.old_land")); const answer = [document.querySelector(".oc-answer")!.textContent]; ui.applySetting("language", "en"); await frames(); answer.push(document.querySelector(".oc-answer")!.textContent);
      return { before, after, answer };
    });
    expect(heard.before).toEqual({ note: en["friends.copied"], pickup: "+2 Dirt", line: en["no.air"], call: en["hud.deepLamp"] });
    expect(heard.after).toEqual({ note: fr["friends.copied"], pickup: "+2 Terre", line: fr["no.air"], call: fr["hud.deepLamp"] });
    expect(heard.answer).toEqual([fr["gate.old_land"], en["gate.old_land"]]); await page.close();
  }, 300_000);

  it("draws one ring round a search box and round a world, and none inside it, in all four looks", async () => {
    const boxes: [string, string, string, string][] = [["&screen=pack&mode=workshop&inworld", ".oc-search", ".oc-searchbox", "boxShadow"], ["&screen=worlds", ".oc-world > .face", ".oc-world", "boxShadow"]];
    for (const look of ["pixel", "voxel", "toon", "real"]) for (const [query, inner, outer, by] of boxes) {
      const page = await sheet(1280, 720, `${query}&look=${look}&device=keyboard`);
      await page.keyboard.press("Tab"); await page.locator(inner).first().focus();
      const ask = () => page.evaluate(([i, o, k]) => { const e = document.querySelector<HTMLElement>(i)!, s = getComputedStyle(e), box = e.closest(o) ?? e.querySelector(o)!; return { look: e.closest<HTMLElement>(".oc-ui")!.dataset.style, focus: e.matches(":focus-visible"), outline: s.outlineStyle, shadow: s.boxShadow, ring: String(getComputedStyle(box)[k as "filter"]) }; }, [inner, outer, by]);
      await expect.poll(async () => (await ask()).ring, { message: `${look} ${outer}` }).not.toBe("none");
      expect(await ask(), `${look} ${inner}`).toMatchObject({ look, focus: true, outline: "none", shadow: "none" }); await page.close();
    }
  }, 300_000);

  it("shows the whole word of the search box of the table, also with the widest letters and in French", async () => {
    const cut: string[] = [];
    // The narrowest book there is: a wide window that is not tall. Upright and on phones the book has far more room.
    for (const look of ["pixel", "voxel", "toon", "real"]) {
      const page = await sheet(1280, 720, `&screen=table&look=${look}&letters=wide&device=keyboard`);
      for (const lang of ["en", "fr"]) {
        const r = await page.evaluate(async (lang) => {
          (window as any).sheet.ui.applySetting("language", lang); for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
          const f = document.querySelector<HTMLInputElement>(".oc-search")!, s = getComputedStyle(f), p = getComputedStyle(f, "::placeholder"), row = document.querySelector<HTMLElement>(".oc-booktop")!, c = document.createElement("canvas").getContext("2d")!;
          c.font = `${p.fontWeight} ${p.fontSize} ${s.fontFamily}`; return { word: f.placeholder, need: c.measureText(f.placeholder).width, has: f.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight), over: row.scrollWidth - row.clientWidth };
        }, lang);
        expect(r.word).toBe({ en, fr }[lang as "en" | "fr"]["book.search"]); if (r.need > r.has || r.over > 0) cut.push(`${lang} ${look}: ${Math.round(r.need)} in ${Math.round(r.has)}, over by ${r.over}`);
      }
      await page.close();
    }
    expect(cut).toEqual([]);
  }, 300_000);

  it("shows the tabs of the world that is open, also when the page was there first", async () => {
    const page = await sheet(1280, 720, "&screen=map&mode=journey&inworld"), tabs = () => page.locator(".oc-tab").count(), before = await tabs();
    await page.evaluate(() => { (window as any).sheet.state.mode = "workshop"; }); await expect.poll(tabs).toBe(before - 1);
    await page.close();
  }, 300_000);

  it("keeps marked text readable in every style", async () => {
    const page = await sheet(390, 844, "&screen=friends");
    const worst = await page.evaluate((styles) => {
      const ui = document.querySelector<HTMLElement>(".oc-ui")!, out: [string, number][] = [], pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      const light = (c: string) => { pen.clearRect(0, 0, 1, 1); pen.fillStyle = c; pen.fillRect(0, 0, 1, 1); const [r, g, b] = [...pen.getImageData(0, 0, 1, 1).data].map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const fields = ["oc-field", "oc-field oc-code", "oc-search", "oc-bigcode"].map((k) => { const e = Object.assign(document.createElement("input"), { className: k, value: "Copper Brook" }); ui.append(e); return e; });
      for (const s of styles) { ui.dataset.style = s; for (const f of fields) { const c = getComputedStyle(f, "::selection"), a = light(c.color), b = light(c.backgroundColor); out.push([`${s} ${f.className}`, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)]); } }
      return out;
    }, STYLES);
    for (const [where, contrast] of worst) expect(contrast, where).toBeGreaterThan(4.5);
    await page.close();
  }, 300_000);

  it("gives every thumb 44 pixels, apart from each other, the held item and PlayDrop's corners", async () => {
    const found: string[] = [], sizes: [number, number][] = [[320, 568], [360, 640], [375, 667], [390, 844], [430, 932], [667, 375], [844, 390], [932, 430], [768, 1024], [1024, 768]];
    for (const [w, h] of sizes) {
      const page = await sheet(w, h, "&screen=hud", true);
      for (const hand of ["right", "left"]) for (const mode of ["journey", "workshop"]) {
        const faults = await page.evaluate(async ([hand, mode]) => {
          const ui = document.querySelector<HTMLElement>(".oc-ui")!; ui.dataset.hand = hand; ui.dataset.mode = mode; ui.dataset.online = "yes"; dispatchEvent(new Event("resize")); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const all = [...ui.querySelectorAll<HTMLElement>(".oc-bar .oc-slot, .oc-rail button, .oc-thumb")].filter((e) => e.checkVisibility()).map((e) => ({ name: e.className || e.title || e.textContent!, box: e.getBoundingClientRect() }));
          const bad: string[] = []; if (all.length < 14) bad.push(`only ${all.length} controls`);
          const hit = (a: DOMRect, b: DOMRect, slack = 0.5) => a.left < b.right - slack && b.left < a.right - slack && a.top < b.bottom - slack && b.top < a.bottom - slack;
          const labels = [".oc-goal", ".oc-vitals"].map((q) => ({ name: q, box: ui.querySelector(q)!.getBoundingClientRect() }));
          labels.forEach((l, i) => { for (const o of labels.slice(i + 1)) if (hit(l.box, o.box, 3)) bad.push(`${l.name} over ${o.name}`); });
          const corners = [new DOMRect(0, 0, 64, 52), new DOMRect(innerWidth - 108, 0, 108, 52)];
          all.forEach((a, i) => {
            // Nine squares share the width of a phone, or what its thumbs leave of it. They touch each other, so nothing between them is lost.
            const least = a.name.includes("oc-slot") ? Math.min(43.5, (innerWidth > innerHeight ? innerWidth - 300 : innerWidth) / 9 - 1) : 43.5;
            if (a.box.width < least || a.box.height < least) bad.push(`${a.name} is ${a.box.width.toFixed(0)}x${a.box.height.toFixed(0)}`);
            if (a.box.left < 0 || a.box.right > innerWidth || a.box.top < 0 || a.box.bottom > innerHeight) bad.push(`${a.name} leaves the screen`);
            if (corners.some((c) => hit(a.box, c))) bad.push(`${a.name} is under PlayDrop's corner`);
            if (!labels.every((l) => !hit(a.box, l.box))) bad.push(`${a.name} under ${labels.find((l) => hit(a.box, l.box))!.name}`);
            for (const b of all.slice(i + 1)) if (hit(a.box, b.box)) bad.push(`${a.name} over ${b.name}`);
          });
          return bad;
        }, [hand, mode]);
        found.push(...faults.map((f) => `${w}x${h} ${hand} ${mode}: ${f}`));
      }
      await page.close();
    }
    expect(found).toEqual([]);
  }, 300_000);
});
