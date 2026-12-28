/** Around the game on the real page: looks that load or do not, old worlds, news over the view, the almanac of a guest, questions in a pause. */
import { describe, expect, it } from "vitest";
import { ALMANAC_TEXT } from "../src/content/story";
import { settled, sheets, type Page } from "./sheet";

const { there, open } = await sheets();
/* eslint-disable @typescript-eslint/no-explicit-any */
const go = async (page: Page, to: string): Promise<void> => { await page.evaluate((to) => (window as any).sheet.ui.go(to), to); await settled(page); };
const nav = (page: Page, move: string) => page.evaluate((m) => (window as any).sheet.ui.onNav(m), move);

describe.skipIf(!there)("around the game", () => {
  it.each(["keyboard", "pad"] as const)("keeps the ring on the look that a key asks for: %s", async (device) => {
    const page = await open("screen=looks&inworld", { device }), at = () => page.evaluate(() => { const e = document.activeElement as HTMLElement; return [e.matches(":focus-visible") && e.dataset.look, document.querySelector<HTMLElement>(".oc-pane.is-now")!.dataset.look, document.querySelector<HTMLElement>(".oc-pane.is-queued")?.dataset.look]; });
    await page.evaluate(() => { const s = (window as any).sheet; s.warm.real = 1; s.ui.setLookStatus("real", { state: "ready", progress: 1 }); });
    for (const move of ["", "Tab", "pad"]) for (const [key, look, tab, stick] of [["F1", "pixel", "Tab", "left"], ["F4", "real", "Tab", "down"], ["F2", "voxel", "Shift+Tab", "left"]]) {
      if (move === "Tab") await page.keyboard.press(tab); else if (move) await nav(page, stick);
      await page.keyboard.press(key); await expect.poll(at, { message: `${move} ${key}` }).toEqual([look, look, undefined]);
    }
    // One that is still warming up: the ring waits on it, as after a press on its picture.
    await page.keyboard.press("F3"); await expect.poll(at).toEqual(["toon", "voxel", "toon"]); await page.close();
  }, 300_000);

  it("makes one picture on demand, compares selected looks, then frees them when going back", async () => {
    const page = await open("screen=looks&inworld&still", { look: "pixel" });
    await page.evaluate(() => {
      const s = (window as any).sheet;
      s.warm.real = 1; s.ui.setLookStatus("real", { state: "ready", progress: 1 });
      s.taken = []; s.sent = []; s.closed = [];
      s.ui.ctx.host.postcard = {
        capture: async (id: string) => {
          s.taken.push(id);
          const c = document.createElement("canvas"); c.width = 192; c.height = 96;
          const ctx = c.getContext("2d")!;
          ctx.fillStyle = id === "real" ? "#00ff00" : "#ff0000"; ctx.fillRect(0, 0, c.width, c.height);
          const pic = await createImageBitmap(c);
          const close = pic.close.bind(pic);
          pic.close = () => { s.closed.push(id); close(); };
          return pic;
        },
        share: (pic: Blob) => s.sent.push(pic.type),
      };
      s.ui.again();
    });
    const state = () => page.evaluate(() => {
      const { taken, sent, closed } = (window as any).sheet;
      return [taken, sent, closed];
    });
    const share = page.locator(".oc-photo-actions .is-main:enabled");
    await page.locator(".oc-take").click(); await share.waitFor();
    expect(await state()).toEqual([["pixel"], [], []]);
    await page.locator("[data-photo=real]").click(); await share.waitFor();
    expect(await page.locator(".oc-postcard canvas").evaluate((el) => {
      const c = el as HTMLCanvasElement;
      return [40, 150].map((x) => [...c.getContext("2d")!.getImageData(x, 60, 1, 1).data]);
    })).toEqual([[255, 0, 0, 255], [0, 255, 0, 255]]);
    await share.click();
    await page.locator("[data-photo=pixel]").click(); await share.waitFor();
    expect(await state()).toEqual([["pixel", "real"], ["image/jpeg"], ["pixel"]]);
    await nav(page, "back"); await page.locator(".oc-take").waitFor();
    expect(await state()).toEqual([["pixel", "real"], ["image/jpeg"], ["pixel", "real"]]);
    expect(await page.locator(".oc-pane.is-now").getAttribute("data-look")).toBe("pixel");
    await page.close();
  });

  it("shows one live meter for a cold look, removes it on cancel and ignores late progress", async () => {
    const page = await open("screen=hud&inworld&still", { look: "pixel" });
    const meter = page.locator(".oc-note[role=progressbar]");
    await page.keyboard.press("F3");
    await expect.poll(() => meter.count()).toBe(1);
    expect(await meter.getAttribute("aria-label")).toBe("Toon");
    expect(await meter.getAttribute("aria-valuenow")).toBe("62");
    await page.keyboard.press("F4");
    await expect.poll(() => meter.getAttribute("aria-label")).toBe("Real");
    await page.evaluate(() => {
      const { ui } = (window as any).sheet;
      ui.setLookStatus("real", { state: "warming", progress: 0.47 });
      ui.setLookStatus("toon", { state: "ready", progress: 1 });
    });
    await expect.poll(() => meter.getAttribute("aria-valuenow")).toBe("47");
    await page.keyboard.press("F1");
    await expect.poll(() => meter.count()).toBe(0);
    await page.evaluate(() => (window as any).sheet.ui.setLookStatus("real", { state: "warming", progress: 0.65 }));
    await settled(page);
    expect(await meter.count()).toBe(0);
    await page.close();
  });

  it("cancels a cold look when the saved selection arrives", async () => {
    const page = await open("screen=looks&inworld", { look: "pixel" });
    await page.keyboard.press("F3");
    await expect.poll(() => page.locator(".oc-pane.is-queued").count()).toBe(1);
    const attempts = await page.evaluate(() => {
      const s = (window as any).sheet;
      s.ui.loadSettings({ ...s.ui.ctx.settings, look: "pixel" });
      s.warm.toon = 1;
      s.ui.setLookStatus("toon", { state: "ready", progress: 1 });
      return s.log.filter((line: string) => line === "look toon");
    });
    expect(attempts).toHaveLength(1);
    expect(await page.locator(".oc-ui").getAttribute("data-style")).toBe("pixel");
    await page.close();
  }, 30_000);

  it("offers the brush after a first build, once, without switching the look or opening a page", async () => {
    const page = await open("screen=hud&inworld&mode=workshop", { look: "pixel" });
    const offer = () => page.evaluate(() => (window as any).sheet.ui.firstBuild());
    expect(await offer()).toBe(true);
    expect(await offer()).toBe(false);
    expect(await page.locator(".calls-looks .oc-brush .word").isVisible()).toBe(true);
    expect(await page.locator(".oc-ui").getAttribute("data-style")).toBe("pixel");
    expect(await page.locator(".oc-ui").getAttribute("data-screen")).toBe("");
    await page.keyboard.press("v");
    await page.locator(".oc-panes").waitFor();
    expect(await page.locator(".calls-looks").count()).toBe(0);
    await page.close();
  });

  it.each(["keyboard", "pad"] as const)("retains focus on a title look after choosing it with %s", async (device) => {
    const page = await open("screen=title&still", { device, look: "pixel" });
    const button = page.locator(".oc-minilooks button").nth(1);
    await button.focus();
    if (device === "pad") await nav(page, "accept"); else await page.keyboard.press("Enter");
    await expect.poll(() => button.getAttribute("aria-pressed")).toBe("true");
    await settled(page);
    expect(await button.evaluate(b => document.activeElement === b)).toBe(true);
    await page.close();
  });

  it("uses touch duration even when the main thread handles a tap late", async () => {
    const page = await open("screen=title", { look: "pixel", w: 375, h: 812, device: "touch" });
    const client = await page.context().newCDPSession(page);
    try {
      await settled(page);
      const b = (await page.locator(".oc-minilooks button").nth(1).boundingBox())!;
      const touchPoints = [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }];
      const timestamp = Date.now() / 1000;
      await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints, timestamp });
      // The finger was down for 70 ms. The frame presenting the preview took longer than a hold.
      await page.waitForTimeout(390);
      await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [], timestamp: timestamp + 0.07 });
      await expect.poll(() => page.evaluate(() => (window as any).sheet.log.filter((s: string) => s.startsWith("look ")))).toEqual(["look voxel"]);
    } finally {
      await client.detach();
      await page.close();
    }
  });

  it.each(["slide", "hold", "cancel"] as const)("previews a look on touch %s, then selects only the next tap", async (gesture) => {
    const page = await open("screen=title", { look: "pixel", w: 375, h: 812, device: "touch" });
    const buttons = page.locator(".oc-minilooks button");
    const client = await page.context().newCDPSession(page);
    const spot = async (n: number) => {
      const b = (await buttons.nth(n).boundingBox())!;
      return [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }];
    };
    const shown = () => page.locator(".oc-preview:visible b").allTextContents();
    const picks = () => page.evaluate(() => (window as any).sheet.log.filter((v: string) => v.startsWith("look ")));
    try {
      await settled(page);
      // Use a single input stream. A hold lasts 450 ms and the next tap lasts 70 ms,
      // independent of how long Chrome spends drawing or the test runner spends polling.
      const start = Date.now() / 1000;
      await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: await spot(1), timestamp: start });
      await expect.poll(shown).toEqual(["Voxel preview"]);
      if (gesture === "slide") {
        await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: await spot(3), timestamp: start + 0.08 });
        await expect.poll(shown).toEqual(["Real preview"]);
      }
      const type = gesture === "cancel" ? "touchCancel" : "touchEnd";
      const end = start + (gesture === "hold" ? 0.45 : 0.14);
      await client.send("Input.dispatchTouchEvent", { type, touchPoints: [], timestamp: end });
      await expect.poll(shown).toEqual([]);
      expect(await picks()).toEqual([]);
      const tap = Math.max(Date.now() / 1000, end + 0.18);
      await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: await spot(1), timestamp: tap });
      await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [], timestamp: tap + 0.07 });
      await expect.poll(picks).toEqual(["look voxel"]);
    } finally {
      await client.detach();
      await page.close();
    }
  });

  it("asks again for a look that did not load, from its page, the title and the keys, and says when it fails once more", async () => {
    const page = await open("screen=looks&inworld&failed=toon"), asked = () => page.evaluate(() => (window as any).sheet.log.filter((l: string) => l === "look toon").length), pane = page.locator('.oc-pane[data-look="toon"]');
    expect(await pane.textContent()).toContain("Did not load. Try again"); await pane.click(); expect(await asked()).toBe(1); await expect.poll(() => pane.getAttribute("class")).toContain("is-queued");
    await page.evaluate(() => (window as any).sheet.ui.setLookStatus("toon", { state: "failed", progress: 0 })); expect(await page.locator(".oc-answer").textContent()).toBe("Toon: Did not load. Try again");
    await go(page, "title"); await page.waitForTimeout(500); await page.locator(".oc-minilooks button").nth(2).click(); expect(await asked()).toBe(2);
    await page.evaluate(() => { const s = (window as any).sheet; s.ui.setLookStatus("toon", { state: "failed", progress: 0 }); s.ui.onHub({ type: "style", style: "toon" }); }); expect(await asked()).toBe(3);
    // This time it loads, and comes up by itself.
    await page.evaluate(() => { const s = (window as any).sheet; s.warm.toon = 1; s.ui.setLookStatus("toon", { state: "warming", progress: 0.5 }); s.ui.setLookStatus("toon", { state: "ready", progress: 1 }); }); await expect.poll(() => page.locator(".oc-ui").getAttribute("data-style")).toBe("toon"); await page.close();
  }, 300_000);

  it.each([["en", "earlier test version", 1280, 720], ["fr", "version d’essai", 1280, 720], ["fr", "version d’essai", 390, 844], ["fr", "version d’essai", 844, 390]] as const)("shows worlds of an earlier version as such, shares none, and deletes one only after a question: %s, %s, %i x %i", async (lang, words, w, h) => {
    const page = await open("screen=worlds&older", { lang, w, h, device: w === 1280 ? "keyboard" : "touch" }), worlds = page.locator(".oc-world:not(.is-new)"), old = page.locator(".oc-older .oc-world");
    const n = await old.count(), all = await worlds.count(); expect(n).toBeGreaterThan(0); expect((await page.locator(".oc-older").textContent())!.replaceAll("\u00a0", " ")).toContain(words);
    // Its face hands it to the app, and that asks what to do with it. Its tools know only the name and deleting: no friends, no seed.
    await old.first().locator(".more").click(); await settled(page); expect(await old.first().locator(".tools button").count()).toBe(2); await old.first().locator(".tools .is-danger").click();
    await settled(page); expect(await page.locator(".oc-ask").count()).toBe(1); await page.locator(".oc-ask .is-danger").click(); await settled(page); expect(await old.count()).toBe(n - 1); expect(await worlds.count()).toBe(all - 1); await page.close();
  }, 300_000);

  it("gives the keys back after a question that came during a pause", async () => {
    const page = await open("screen=hud"), modes = await page.evaluate(async () => {
      const { ui, hub } = (window as any).sheet; let held = true; ui.host.paused = () => held; const q = { title: "The room is closed", yes: "Good" }, tick = () => new Promise((r) => setTimeout(r, 30)), out: string[] = []; ui.play();
      hub.setMode("menu"); void ui.ask(q); await tick(); held = false; document.querySelector<HTMLElement>(".oc-ask [data-first]")!.click(); await tick(); out.push(hub.getMode());
      held = true; hub.setMode("menu"); void ui.ask(q); await tick(); ui.withdraw(); await tick(); out.push(hub.getMode()); return out;
    });
    expect(modes).toEqual(["play", "menu"]); await page.close();
  }, 300_000);

  it.each([["en", 1000, 600, "keyboard", "voxel"], ["fr", 1000, 600, "keyboard", "voxel"], ["fr", 800, 600, "keyboard", "pixel"], ["fr", 1190, 700, "keyboard", "toon"], ["fr", 1366, 768, "keyboard", "voxel"], ["fr", 1024, 768, "touch", "pixel"], ["fr", 390, 844, "touch", "voxel"], ["fr", 844, 390, "touch", "voxel"]] as const)("hangs the news about a shared world beside the goal and the buttons, never over them: %s %i x %i, %s %s", async (lang, w, h, device, look) => {
    const page = await open("screen=online", { lang, w, h, device, look }), over = await page.evaluate(async (fr) => {
      const { ui } = (window as any).sheet; ui.setBanner({ icon: "warn", text: fr ? "Ce monde n’est pas gardé. Il dure tant que quelqu’un s’y trouve." : "This world is not being kept. It lasts as long as somebody is in it.", short: "x" }); await new Promise((r) => setTimeout(r, 300));
      const of = (e: Element) => e.getBoundingClientRect(), b = of(document.querySelector(".oc-banner")!);
      return { on: b.width > 100, inside: b.left >= 0 && b.right <= innerWidth && b.bottom < innerHeight * 0.5, hits: [".oc-goal", ".oc-rail button", ".oc-cross .over"].filter((s) => [...document.querySelectorAll(s)].some((e) => { const a = of(e); return a.width > 0 && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1; })) };
    }, lang === "fr"); expect(over).toEqual({ on: true, inside: true, hits: [] }); await page.close();
  }, 300_000);

  it.each(["en", "fr"] as const)("shows the whole almanac for a guest whose room answers late: %s", async (lang) => {
    const page = await open("screen=hud", { lang });
    // A shared world: the page is open before the room has told what it remembers.
    await page.evaluate(() => { const s = (window as any).sheet; s.state.online = true; const real = s.ui.host.almanac; s.late = true; s.ui.host.almanac = () => (s.late ? [] : real().map((e: any) => (e.id === "door_windows" ? { ...e, have: 2, need: 3, done: false } : e.id === "farmer" ? { ...e, have: 30, need: 30, done: true } : e))); });
    await go(page, "almanac"); expect(await page.locator(".oc-almanac li").count()).toBe(0); await page.evaluate(() => { (window as any).sheet.late = false; });
    await expect.poll(() => page.locator(".oc-almanac li").count(), { timeout: 5000 }).toBe(Object.keys(ALMANAC_TEXT).length);
    const row = (id: keyof typeof ALMANAC_TEXT) => page.locator(".oc-almanac li", { hasText: ALMANAC_TEXT[id].title[lang].replace(/ (?=[:;?!])/g, "\u00a0") });
    expect(await row("farmer").getAttribute("class")).toContain("is-done"); expect(await row("door_windows").locator(".count").textContent()).toMatch(/2.*3/); await page.close();
  }, 300_000);

  it("counts the days in the morning and speaks of the evening once, in Survival only", async () => {
    const page = await open("screen=hud"), says = (mode: string, day: number, e: object) => page.evaluate(async ([mode, day, e]) => {
      const { ui, state } = (window as any).sheet; Object.assign(state, { mode, day }); ui.notes.clear(); ui.event(e); for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
      const call = document.querySelector(".oc-call")!; return call.classList.contains("is-on") ? call.textContent : "";
    }, [mode, day, e] as const);
    expect(await says("workshop", 1, { type: "dusk", step: 1 })).toBe(""); expect(await says("journey", 4, { type: "dawn" })).toContain("4"); expect(await says("journey", 1, { type: "dusk", step: 1 })).not.toBe("");
    await page.close();
  }, 300_000);
});
