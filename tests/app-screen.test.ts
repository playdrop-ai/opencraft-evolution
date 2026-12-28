/** The row switch and the words for a finger on the real interface page, measured in a real browser. Skipped where Chrome is not installed. */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PATIENCE, openChrome } from "./chrome";

const browser = await openChrome();
let vite: ViteDevServer, cache = "", base = "";

describe.skipIf(!browser)("on the glass", () => {
  beforeAll(async () => {
    cache = await mkdtemp(join(tmpdir(), "oc-app-screen-"));
    vite = await createServer({ configFile: false, root: process.cwd(), base: "/", cacheDir: cache, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
    await vite.listen(); base = vite.resolvedUrls!.local[0];
  }, 300_000);
  afterAll(async () => { await browser?.close(); await vite?.close(); if (cache) await rm(cache, { recursive: true, force: true }); }, PATIENCE);
  async function sheet(w: number, h: number, query: string): Promise<Page> {
    const page = await browser!.newPage({ viewport: { width: w, height: h }, hasTouch: true });
    await page.goto(`${base}tools/ui-sheet.html?solo&still&screen=hud${query}&device=touch&corners=1`); await page.waitForFunction(() => "sheet" in window);
    await page.addStyleTag({ content: "*, *::before { animation: none !important; transition: none !important; }" });
    // The app hangs the switch into the page. Here the test does it with the same class.
    // As a string: the test runner would rewrite an import inside a function.
    await page.evaluate(`import("/src/app/lay.ts").then(({ LaySwitch }) => { const lay = new LaySwitch({ laying: false }, () => undefined); document.querySelector(".oc-touch").append(lay.el); lay.update("dirt"); })`);
    return page;
  }

  it("the row switch stands beside jump, 44 pixels or more, clear of every other thing, for both hands", async () => {
    const found: string[] = [], sizes: [number, number][] = [[320, 568], [360, 640], [375, 667], [390, 844], [430, 932], [667, 375], [844, 390], [932, 430], [768, 1024], [1024, 768]];
    for (const [i, [w, h]] of sizes.entries()) {
      const page = await sheet(w, h, `&look=${["pixel", "voxel", "toon"][i % 3]}`);
      for (const hand of ["right", "left"]) for (const mode of ["journey", "workshop"]) found.push(...(await page.evaluate(async ([hand, mode]) => {
        const ui = document.querySelector<HTMLElement>(".oc-ui")!, bad: string[] = []; Object.assign(ui.dataset, { hand, mode, online: "yes" }); dispatchEvent(new Event("resize")); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const lay = document.querySelector<HTMLElement>(".oc-thumb.lay")!, b = lay.getBoundingClientRect(), jump = document.querySelector(".oc-thumb.jump")!.getBoundingClientRect();
        if (!lay.checkVisibility()) return ["is not there"];
        if (b.width < 44 || b.height < 44) bad.push(`is ${b.width}x${b.height}`);
        if (b.left < 0 || b.right > innerWidth || b.top < 0 || b.bottom > innerHeight) bad.push("leaves the screen");
        const held = document.querySelector<HTMLElement>(".oc-held")!; held.textContent = "Demi-bloc en brique cuite"; held.style.transition = "none"; held.classList.add("is-on");   // the longest name that comes with this switch
        const hit = (a: DOMRect) => a.width > 0 && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
        for (const e of ui.querySelectorAll<HTMLElement>(".oc-bar, .oc-rail button, .oc-thumb:not(.lay), .oc-goal, .oc-dial, .oc-vitals, .oc-hands.is-on, .oc-said.is-on, .oc-held")) if (e.checkVisibility({ visibilityProperty: true }) && hit(e.getBoundingClientRect())) bad.push(`over ${e.className || e.title || e.textContent}`);
        const gap = Math.max(jump.left - b.right, b.left - jump.right, jump.top - b.bottom, b.top - jump.bottom); if (gap > 40) bad.push(`is ${gap.toFixed(0)} pixels away from jump`);
        if (document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest(".oc-thumb") !== lay) bad.push("lies under something");
        return bad;
      }, [hand, mode])).map((f) => `${w}x${h} ${hand} ${mode}: ${f}`));
      await page.close();
    }
    expect(found).toEqual([]);
  }, 300_000);

  it("a second finger lights it while the first one walks, in every look, and it is named for those who listen", async () => {
    for (const look of ["pixel", "voxel", "toon", "real"]) {
      const page = await sheet(844, 390, `&look=${look}&lang=fr`), cdp = await page.context().newCDPSession(page), box = (await page.locator(".oc-thumb.lay").boundingBox())!, colour = () => page.evaluate(() => getComputedStyle(document.querySelector(".oc-thumb.lay")!).backgroundColor), dark = await colour();
      const a = { x: 150, y: 260, id: 1 }, b = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 2 };
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [a] }); await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [a, b] }); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [a] });
      expect(await page.locator(".oc-thumb.lay").getAttribute("aria-pressed"), look).toBe("true"); expect(await colour(), look).not.toBe(dark); expect(await page.locator(".oc-thumb.lay").getAttribute("aria-label")).toBe("Poser en rangée");
      await page.close();
    }
  }, 300_000);

  it("the lesson for digging says what a finger has to do, whole and inside the screen, in both languages", async () => {
    const found: string[] = [];
    for (const [w, h] of [[390, 844], [844, 390], [360, 640], [667, 375]]) for (const lang of ["en", "fr"]) for (const look of ["voxel", "pixel", "toon", "real"]) {
      const page = await sheet(w, h, `&look=${look}&lang=${lang}&goal=wood&lessons=dig,place`);
      found.push(...(await page.evaluate(async () => {
        for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r));
        const tag = document.querySelector<HTMLElement>('.oc-handtag[data-lesson="dig"]'); if (!tag) return ["no lesson"];
        const bad: string[] = [], b = tag.parentElement!.getBoundingClientRect(), words = tag.textContent ?? "";
        if (!/block nearby|bloc proche/.test(words)) bad.push(`says ${words}`);
        if (b.left < 0 || b.right > innerWidth) bad.push(`runs from ${b.left.toFixed(0)} to ${b.right.toFixed(0)}`);
        for (const e of tag.querySelectorAll<HTMLElement>("b, small")) if (e.scrollWidth > e.clientWidth + 1) bad.push(`${e.textContent} is cut`);
        for (const q of [".oc-thumb.jump", ".oc-thumb.crouch", ".oc-thumb.lay", ".oc-cross", ".oc-goal", ".oc-bar"]) { const e = document.querySelector(q)!.getBoundingClientRect(); if (e.left < b.right - 4 && b.left < e.right - 1 && e.top < b.bottom - 1 && b.top < e.bottom - 1) bad.push(`covers ${q}`); }
        return bad;
      })).map((f) => `${w}x${h} ${lang} ${look}: ${f}`));
      await page.close();
    }
    expect(found).toEqual([]);
  }, 300_000);
});
