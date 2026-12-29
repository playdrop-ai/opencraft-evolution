/** What a mouse, a pen, a finger and a screen reader meet on the real interface page, in a real browser. Skipped where Chrome is not installed. */
import { describe, expect, it } from "vitest";
import { settled, sheets, type Page } from "./sheet";

const { there, open } = await sheets();
/* eslint-disable @typescript-eslint/no-explicit-any */
const middle = (page: Page, css: string): Promise<{ x: number; y: number }> => page.evaluate((css) => { const b = document.querySelector(css)!.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, css);

describe.skipIf(!there)("the hands on the page", () => {
  const sheet = (query: string): Promise<Page> => open(query, { device: "touch" });

  it("a key change takes a mouse button only on its own row, and a press elsewhere gives up", async () => {
    const page = await sheet("inworld&screen=settings&device=keyboard");
    await page.locator(".oc-settings .oc-chip").nth(3).click();
    const row = (name: string) => page.locator(".oc-keyrow", { hasText: name }).first(), codes = (action: string) => page.evaluate((a) => (window as any).sheet.hub.keys.codesFor(a) as string[], action);
    const waiting = () => page.locator(".oc-cap.is-waiting").count(), dig = await codes("dig"), jump = await codes("jump"), crouch = await codes("crouch");
    // Another row: that one waits now, and nothing was bound.
    await row("Jump").click(); expect(await waiting()).toBe(1); await page.waitForTimeout(30);
    await row("Sneak").click(); expect(await waiting()).toBe(1);
    expect([await codes("dig"), await codes("jump"), await codes("crouch")]).toEqual([dig, jump, crouch]);
    // The row that waits: the button is taken, and the click that belongs to the press does not ask for the next one.
    await page.waitForTimeout(30); await row("Sneak").click({ button: "left" });
    expect(await codes("crouch")).toContain("Mouse0"); expect(await waiting()).toBe(0);
    // The very next click is an ordinary one again.
    await row("Jump").click(); expect(await waiting()).toBe(1); await page.waitForTimeout(30);
    await row("Jump").click({ button: "middle" }); expect(await codes("jump")).toContain("Mouse1"); expect(await waiting()).toBe(0);
    // The close button closes, and that is all it does.
    const before = await page.evaluate(() => (window as any).sheet.hub.keys.save());
    await row("Pack").click(); await page.waitForTimeout(30); await page.locator(".oc-screen [aria-label='Close'], .oc-screen .oc-close").first().click();
    expect(await page.evaluate(() => (window as any).sheet.ui.current)).toBe(""); expect(await page.evaluate(() => (window as any).sheet.hub.keys.save())).toEqual(before);
    await page.close();
  }, 300_000);

  it("a pen plays like a finger, and a mouse takes over from the fingers", async () => {
    const page = await sheet("screen=hud&device=touch"), hub = () => page.evaluate(() => { const { hub } = (window as any).sheet; return { yaw: hub.yaw as number, device: hub.device as string }; });
    const cdp = await page.context().newCDPSession(page), pen = (type: string, x: number, y: number) => cdp.send("Input.dispatchMouseEvent", { type: type as "mouseMoved", x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, pointerType: "pen" });
    await pen("mousePressed", 800, 300); for (let x = 790; x >= 660; x -= 10) await pen("mouseMoved", x, 300); await page.waitForTimeout(60); await pen("mouseReleased", 660, 300); await page.waitForTimeout(60);
    const drawn = await hub(); expect(Math.abs(drawn.yaw)).toBeGreaterThan(0.1); expect(drawn.device).toBe("touch");
    // Without capture a mouse looks by dragging. The first press hands the glass over, the next one turns the view.
    await page.evaluate(() => { (window as any).sheet.hub.mouse.captureAllowed = false; });
    await page.mouse.click(800, 300); expect((await hub()).device).toBe("keyboard");
    await page.mouse.move(800, 300); await page.mouse.down(); await page.mouse.move(660, 300, { steps: 10 }); await page.waitForTimeout(60); await page.mouse.up();
    expect(Math.abs((await hub()).yaw - drawn.yaw)).toBeGreaterThan(0.1);
    // A finger on the glass brings its own layer back.
    await page.touchscreen.tap(800, 300); expect((await hub()).device).toBe("touch");
    await page.close();
  }, 300_000);

  it("drops a single item after a steady touch, never after a slide, cancellation or opening the pack", async () => {
    for (const [w, h] of [[390, 844], [844, 390]]) {
      const page = await open("screen=hud&inworld", { w, h, device: "touch" });
      const results = await page.evaluate(() => {
        const { ui, state, log, hub } = (window as any).sheet;
        ui.play();
        const slot = document.querySelector<HTMLElement>('.oc-bar [data-slot="3"]')!;
        const { x, y, width, height } = slot.getBoundingClientRect();
        const fire = (type: string, offset = 0) => slot.dispatchEvent(new PointerEvent(type, {
          pointerType: "touch", pointerId: 5, clientX: x + width / 2 + offset, clientY: y + height / 2, bubbles: true, cancelable: true,
        }));
        const count = () => log.filter((s: string) => s.includes("dropStack")).length;
        const frame = (ms: number) => { state.slot = hub.slot; ui.bar.update(state, performance.now() + ms); };
        const counts = [];
        fire("pointerdown"); frame(1000); counts.push(count()); frame(1800); frame(3800); fire("pointerup"); counts.push(count());
        fire("pointerdown"); fire("pointermove", width); fire("pointermove"); frame(2400); fire("pointerup"); counts.push(count());
        fire("pointerdown"); fire("pointercancel"); frame(2400); counts.push(count());
        fire("pointerdown"); hub.setMode("menu"); hub.setMode("play"); frame(2400); counts.push(count());
        fire("pointerdown"); window.dispatchEvent(new Event("blur")); frame(2400); counts.push(count());
        fire("pointerdown"); ui.go("pack"); frame(2400); counts.push(count());
        return { counts, drops: log.filter((s: string) => s.includes("dropStack")).map((s: string) => JSON.parse(s)) };
      });
      expect(results).toEqual({ counts: [0, 1, 1, 1, 1, 1, 1], drops: [{ type: "dropStack", slot: 3, count: 1 }] });
      await page.close();
    }
  }, 60_000);

  it("routes controller taps to the pack and recipe book and keeps D-pad navigation inside the pack", async () => {
    const page = await open("screen=hud&inworld", { device: "pad" });
    const result = await page.evaluate(() => {
      const { ui, hub, log } = (window as any).sheet;
      ui.play();
      const poll = (press = -1) => {
        hub.pad.source = () => ({ axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, n) => ({ pressed: press === n, value: Number(press === n) })) });
        hub.update(0.016);
      };
      const tap = (n: number) => { poll(n); poll(); };
      poll();
      const looks = document.querySelector(".oc-brush .oc-cap")?.textContent;
      tap(3);
      const pack = !!document.querySelector(".oc-packwrap");
      tap(13); tap(1);
      const closed = !document.querySelector(".oc-packwrap");
      tap(2);
      const book = document.querySelector(".oc-booktoggle")?.getAttribute("aria-pressed");
      return { looks, pack, closed, book, dropped: log.some((s: string) => s.includes("dropStack")) };
    });
    expect(result).toEqual({ looks: "D-pad ↑", pack: true, closed: true, book: "true", dropped: false });
    await page.close();
  }, 60_000);

  it("opens the shared world signals with T or D-pad right without sleeping or throwing an item", async () => {
    const page = await open("screen=online&inworld", { device: "keyboard" });
    await page.evaluate(() => (window as any).sheet.hub.keys.bind("rest", "Mouse3"));
    await page.keyboard.press("t");
    expect(await page.locator(".oc-ui").getAttribute("data-screen")).toBe("signals");
    await page.evaluate(() => {
      const { hub, ui } = (window as any).sheet;
      ui.close();
      for (const n of [-1, 15, -1]) {
        hub.pad.source = () => ({ axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: n === i, value: Number(n === i) })) });
        hub.update(.016);
      }
    });
    expect(await page.locator(".oc-ui").getAttribute("data-screen")).toBe("signals");
    expect(await page.evaluate(() => (window as any).sheet.log.some((s: string) => /"rest"|"dropStack"/.test(s)))).toBe(false);
    const resting = await page.evaluate(() => {
      const { ui, hub, log } = (window as any).sheet;
      ui.close();
      hub.mouse.setCode("Mouse3", true);
      hub.mouse.setCode("Mouse3", false);
      return log.some((s: string) => s.includes('"rest"'));
    });
    expect(resting).toBe(true);
    await page.close();
  }, 60_000);

  it("a mouse that lets go beside the bar can pick the next slot at once", async () => {
    const page = await sheet("screen=hud&device=keyboard"), slot = () => page.evaluate(() => (window as any).sheet.hub.slot as number), at = (n: number) => middle(page, `.oc-bar .oc-slot:nth-of-type(${n})`);
    const two = await at(2), six = await at(6);
    await page.mouse.move(two.x, two.y); await page.mouse.down(); expect(await slot()).toBe(1);
    await page.mouse.move(two.x, 300, { steps: 5 }); await page.mouse.up();
    await page.mouse.click(six.x, six.y); expect(await slot()).toBe(5);
    await page.close();
  }, 300_000);

  it("slots stay under the pointer when something is taken, with the book open and closed", async () => {
    for (const look of ["pixel", "voxel", "toon", "real"]) for (const query of ["screen=table&fresh", "screen=pack&fresh&book"]) {
      const page = await sheet(`${query}&look=${look}&device=keyboard`), css = '.oc-pack .oc-slot[data-slot="9"]'; await settled(page);
      // With nothing pointed at, the strip shows its longest words; with a stack in hand, short ones.
      const before = await middle(page, css); await page.evaluate(() => { document.querySelector(".oc-tray .words, .oc-tray")!.textContent = "Coal"; }); await settled(page);
      const after = await middle(page, css); expect(Math.abs(after.x - before.x), `${look} ${query}`).toBeLessThan(1); expect(Math.abs(after.y - before.y), `${look} ${query}`).toBeLessThan(1); await page.close();
    }
  }, 300_000);

  it("slots stay under the finger too, though the strip then holds buttons", async () => {
    for (const look of ["pixel", "voxel", "toon"]) for (const query of ["screen=chest", "screen=table", "screen=pack&book"]) for (const [w, h] of [[1280, 720], [844, 390], [390, 844], [360, 780]]) {
      const page = await open(`${query}&fresh`, { look, w, h, device: "touch" }), css = '.oc-pack .oc-slot[data-slot="9"]', name = `${look} ${query} ${w}`;
      await page.evaluate(() => { const { bag, state } = (window as any).sheet; bag.put(9, "bread", 64); bag.show(state); }); await settled(page);
      const before = await middle(page, css); await page.touchscreen.tap(before.x, before.y); await settled(page); expect(await page.locator(".oc-tray .oc-acts .oc-btn").count(), name).toBe(4);
      const after = await middle(page, css); expect(Math.abs(after.x - before.x), name).toBeLessThan(1); expect(Math.abs(after.y - before.y), name).toBeLessThan(1); await page.close();
    }
  }, 300_000);

  it("a walk toward the goal is not read out metre by metre", async () => {
    const page = await sheet("screen=hud&marker&device=keyboard");
    await page.waitForFunction(() => /\d m/.test(document.querySelector(".oc-goal small")!.textContent!));
    const heard = await page.evaluate(async () => {
      const goal = document.querySelector(".oc-goal")!, far = goal.querySelector("small")!, said: string[] = [], first = far.textContent;
      // The live region that a change belongs to, unless the change is hidden from those who listen.
      const live = (n: Node) => { const e = n instanceof Element ? n : n.parentElement!; return !e.closest("[aria-hidden='true']") && !!e.closest("[role='status']"); };
      const watch = new MutationObserver((all) => { for (const m of all) if (live(m.target)) said.push(m.target.textContent!); });
      watch.observe(goal, { characterData: true, childList: true, subtree: true });
      const { pos } = (window as any).sheet; for (let i = 0; i < 12; i++) { pos.z -= 2; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }
      watch.disconnect(); return { said, moved: far.textContent !== first, title: live(goal.querySelector("b")!) };
    });
    expect(heard).toEqual({ said: [], moved: true, title: true });
    await page.close();
  }, 300_000);

  it("returns to the same player after a roster update, never to a namesake", async () => {
    const page = await sheet("screen=crew&device=keyboard");
    try {
      const guests = page.locator(".is-crew li button");
      const back = page.locator(".oc-ask button", { hasText: "Let them stay" });
      await guests.first().focus();
      await page.evaluate(() => {
        const { ui } = (window as any).sheet;
        const { crew } = ui.ctx, [me, a, b] = crew.members;
        ui.setCrew({ ...crew, members: [me, b, a] });
      });
      await page.waitForFunction(() => document.querySelector(".is-crew li:nth-child(2) b")?.textContent === "Ishikawa");
      expect(await guests.nth(1).evaluate((el) => document.activeElement === el)).toBe(true);
      await guests.nth(1).click();
      await back.waitFor();
      await page.evaluate(() => {
        const { ui } = (window as any).sheet;
        const { crew } = ui.ctx, [me, b, a] = crew.members;
        ui.setCrew({ ...crew, members: [me, a, b] });
      });
      await page.waitForFunction(() => document.querySelector(".is-crew li:nth-child(2) b")?.textContent === "Teo Marchetti");
      await back.click();
      expect(await guests.first().evaluate((el) => document.activeElement === el)).toBe(true);
      await guests.first().click();
      await back.waitFor();
      await page.evaluate(() => {
        const { ui } = (window as any).sheet;
        const { crew } = ui.ctx, [me, a, b] = crew.members;
        (window as any).oldMenu = document.querySelector(".is-crew");
        ui.setCrew({ ...crew, members: [me, { ...a, id: 88 }, b] });
      });
      await page.waitForFunction(() => !(window as any).oldMenu.isConnected);
      await back.click();
      expect(await page.locator(".is-crew button:focus").count()).toBe(0);
      expect(await guests.count()).toBe(2);
    } finally { await page.close(); }
  }, 30_000);

  it("a pasted PlayDrop invite fills the room code, with a separate Join action", async () => {
    const page = await sheet("screen=friends&device=touch");
    try {
      const enter = page.locator(".is-join button[type=submit]"), field = page.locator(".oc-code");
      const paste = async (text: string) => field.evaluate((el, text) => {
        const data = new DataTransfer(); data.setData("text/plain", text);
        el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, cancelable: true }));
      }, text);
      await paste("https://www.playdrop.ai/party/AbCdEf");
      expect(await field.inputValue()).toBe("");
      expect(await page.locator(".is-join .wrong").textContent()).toContain("Open this party link in PlayDrop");
      await paste("https://www.playdrop.ai/");
      expect(await field.inputValue()).toBe("");
      expect(await page.locator(".is-join .wrong").textContent()).toContain("KMPR-4T7W");
      const room = btoa(JSON.stringify(["r", "KMPR4T7W"])).replace(/=+$/, "");
      await paste("https://www.playdrop.ai/@mnouz/opencraft-evolution?p=" + room);
      expect(await field.inputValue()).toBe("KMPR-4T7W");
      const events = () => page.evaluate(() => (window as any).sheet.log);
      expect(await events()).not.toContain("join KMPR4T7W");
      await enter.tap();
      expect(await events()).toContain("join KMPR4T7W");
      await page.locator(".is-party button").tap();
      expect(await events()).toContain("party");
    } finally { await page.close(); }
  }, 30_000);

  it("shows both camera choices beside the four looks, even before opening a world", async () => {
    const page = await sheet("screen=looks&device=touch");
    try {
      const first = page.locator("[data-camera=first]"), third = page.locator("[data-camera=third]");
      expect(await first.getAttribute("aria-pressed")).toBe("true");
      await third.tap();
      expect(await third.getAttribute("aria-pressed")).toBe("true");
      expect(await first.getAttribute("aria-pressed")).toBe("false");
      expect(await page.evaluate(() => (window as any).sheet.ui.settings.thirdPerson)).toBe(true);
      await first.tap();
      expect(await page.evaluate(() => (window as any).sheet.ui.settings.thirdPerson)).toBe(false);
    } finally { await page.close(); }
  }, 30_000);

  it("a finger can change the view, on the page for it, and the help says where", async () => {
    const page = await sheet("inworld&screen=settings&device=touch"), words = "See yourself from behind";
    await page.locator(".oc-settings .oc-chip").nth(1).tap();
    const row = page.locator("[role=switch]", { hasText: words }), on = () => row.getAttribute("aria-checked");
    expect(await on()).toBe("false"); await row.tap(); expect(await on()).toBe("true");
    expect(await page.evaluate(() => (window as any).sheet.ui.settings.thirdPerson)).toBe(true);
    // The page that is opened again shows how it stands, and the next press turns back.
    await page.evaluate(() => { const { ui } = (window as any).sheet; ui.go("help"); ui.go("settings"); }); expect(await on()).toBe("true"); await row.tap(); expect(await on()).toBe("false");
    await page.evaluate(() => (window as any).sheet.ui.go("help")); expect(await page.locator(".oc-help section").first().textContent()).toContain("under Sight");
    // The choice persists outside a world too.
    await page.evaluate(() => { const { ui } = (window as any).sheet; ui.go("title"); ui.go("settings"); }); await page.locator(".oc-settings .oc-chip").nth(1).tap(); expect(await row.count()).toBe(1); expect(await on()).toBe("false");
    await page.close();
  }, 300_000);

  it("a jump key that was held through a fall does not press the button on the faint page, a new press does", async () => {
    const page = await sheet("screen=hud&device=keyboard"), now = () => page.evaluate(() => (window as any).sheet.ui.current as string);
    for (const key of ["Space", "Enter"]) {
      // Down in the air, still down on the page: the browser sends repeats there, then its end.
      await page.keyboard.down(key); await page.evaluate(() => (window as any).sheet.ui.go("faint"));
      await page.waitForFunction(() => !!document.activeElement?.closest(".oc-faint"));
      await page.keyboard.down(key); await page.keyboard.down(key); await page.keyboard.up(key); expect(await now(), key).toBe("faint");
    }
    await page.keyboard.press("Space"); expect(await now()).toBe("");
    await page.close();
  }, 300_000);

  it("a finger that lay on the glass before the faint page came does not press its button when it is lifted, a new touch does", async () => {
    const page = await sheet("screen=hud&device=touch"), now = () => page.evaluate(() => (window as any).sheet.ui.current as string), touch = await page.context().newCDPSession(page);
    const go = (screen: string) => page.evaluate((s) => (window as any).sheet.ui.go(s), screen);
    await go("faint"); const at = await middle(page, ".oc-faint .oc-btn"); await page.evaluate(() => (window as any).sheet.ui.close());
    for (const held of [60, 400]) {
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] }); await page.waitForTimeout(held); await go("faint");
      await page.waitForTimeout(100); await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await page.waitForTimeout(400);
      expect(await now(), `${held}`).toBe("faint"); await page.touchscreen.tap(at.x, at.y); await page.waitForFunction(() => (window as any).sheet.ui.current === "");
    }
    // A controller presses with a click of its own.
    await go("faint"); await page.evaluate(() => document.querySelector<HTMLElement>(".oc-faint .oc-btn")!.click()); expect(await now()).toBe("");
    await page.close();
  }, 300_000);

  it("the page after a fall says what it was, what was lost, and offers to get up again before the way out", async () => {
    const page = await sheet("screen=hud&device=keyboard"), read = (mode: string, by: string | null) => page.evaluate(async ([mode, by]) => {
      const { state, ui } = (window as any).sheet; state.mode = mode; ui.event({ type: "fainted", by }); await new Promise((r) => requestAnimationFrame(r));
      const el = document.querySelector(".oc-faint")!, out = { why: el.querySelector(".why")?.textContent ?? "", note: el.querySelector("p:not(.why)")!.textContent, buttons: [...el.querySelectorAll("button")].map((b) => b.textContent) }; ui.close(); return out;
    }, [mode, by]);
    const fell = await read("journey", "fall"), safe = await read("workshop", null);
    expect(fell.why).not.toBe(""); expect(fell.buttons).toHaveLength(2); expect(fell.buttons[0]).toMatch(/again/i); expect(safe.why).toBe(""); expect(safe.note).not.toBe(fell.note);
    await page.close();
  }, 300_000);

  it("nothing on the screen covers the marker of a goal, and an arrow to a goal behind stays down", async () => {
    for (const [width, height, query] of [[1280, 720, "device=keyboard&begun&lessons=walk,look,dig"], [844, 390, "device=touch&lessons=walk,look"], [667, 375, "device=touch"], [390, 844, "device=touch&lessons=walk,look"]] as const) {
      const page = await sheet(`screen=hud&marker&${query}`); await page.setViewportSize({ width, height }); await page.waitForTimeout(150);
      const wrong = await page.evaluate(async () => {
        const { hub, state } = (window as any).sheet, out: string[] = [], frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const over = ".oc-hands.is-on .oc-handtag, .oc-goal, .oc-bar, .oc-vitals, .oc-rail button, .oc-thumb";
        for (const pitch of [-0.4, 0.1]) for (let turn = 0; turn < 24; turn++) {
          hub.yaw = (turn * Math.PI) / 12 - Math.PI; hub.pitch = pitch; await frame();
          const { left: x, top: middle } = document.querySelector(".oc-marker")!.getBoundingClientRect(), pin = new DOMRect(x - 17, middle - 17, 34, 34), far = document.querySelector(".oc-marker .far")!.getBoundingClientRect();
          for (const el of document.querySelectorAll(over)) {
            const b = el.getBoundingClientRect(), under = (a: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3;
            if (b.width && getComputedStyle(el).visibility !== "hidden" && (under(pin) || under(far))) out.push(`${turn} ${pitch} under ${el.className}`);
          }
          // The rim has its middle a little above that of the screen, because of the bar.
          if (state.goal.marker.behind && middle < innerHeight * 0.4) out.push(`${turn} ${pitch} up at ${Math.round(middle)}`);
        }
        return out;
      });
      expect(wrong, `${width}x${height}`).toEqual([]);
      await page.close();
    }
  }, 300_000);

  it("the distance to a goal behind the player stands above the bar, in every size", async () => {
    for (const scale of [1, 1.25]) {
      const page = await sheet(`screen=hud&marker&device=keyboard&scale=${scale}`);
      for (const side of [20, 40, 60]) {
        await page.evaluate((x) => { const { pos } = (window as any).sheet; pos.x = x; pos.z = -90; }, side);
        // The marker is drawn anew with the next pictures, however long those take.
        await page.waitForFunction(() => document.querySelector(".oc-marker.is-edge"), undefined, { timeout: 60_000 }); await settled(page);
        const at = await page.evaluate(() => { const r = (css: string) => document.querySelector(css)!.getBoundingClientRect(); return { edge: !!document.querySelector(".oc-marker.is-edge"), label: r(".oc-marker .far").bottom, bar: r(".oc-bar").top }; });
        expect(at.edge, `${scale} ${side}`).toBe(true); expect(at.label, `${scale} ${side}`).toBeLessThanOrEqual(at.bar);
      }
      await page.close();
    }
  }, 300_000);

  it("the button of the pack says so while the next step lies in the pack, and only then", async () => {
    const page = await sheet("screen=hud&goal=table");
    // The sheet shows its own pack in every picture, so ours is put in and read in one breath.
    const called = (goal: string, ...items: string[]) => page.evaluate(([goal, items]) => {
      const { state, ui } = (window as any).sheet; ui.update({ ...state, goal: { ...state.goal, id: goal }, slots: state.slots.map((_: unknown, i: number) => (items[i - 9] ? { item: items[i - 9], count: 4 } : null)) });
      const b = document.querySelector(".oc-thumb.pack .word")!; return getComputedStyle(b).display !== "none" && b.textContent;
    }, [goal, items] as const);
    expect(await called("table", "oak_log")).toBe("Pack"); expect(await called("table", "oak_log", "crafting_table")).toBe(false); expect(await called("table", "dirt")).toBe(false);
    expect(await called("torches", "coal", "stick")).toBe("Pack"); expect(await called("torches", "stick")).toBe(false); expect(await called("furnace", "cobblestone")).toBe(false);
    await page.close();
  }, 300_000);

  it("upright no more than two labels hang over the picture, and a find is named after what helps most", async () => {
    for (const [w, h, most] of [[390, 844, 2], [844, 390, 4]] as const) {
      const page = await open("screen=hud&nogoal", { device: "touch", w, h });
      const texts = await page.evaluate(() => { const { ui } = (window as any).sheet; for (const item of ["dirt", "sand", "gravel", "flint", "stick"]) ui.event({ type: "pickup", item, count: 1 }); const n = document.querySelectorAll(".oc-note").length;
        for (const recipe of ["bowl", "wood_pickaxe", "chest"]) ui.event({ type: "cardFound", recipe }); return { n, all: [...document.querySelectorAll(".oc-note")].map((e) => e.textContent) }; });
      expect(texts.n).toBe(most); expect(texts.all[0]).toBe("New recipe: Wooden Pickaxe +2"); await page.close();
    }
  }, 300_000);

  it("the sheet for the controller names what holding a button does", async () => {
    const page = await sheet("screen=help&device=pad"), rows = await page.evaluate(() => [...document.querySelectorAll(".oc-help section:first-child li")].map((li) => li.textContent));
    for (const row of ["Hold XEat", "YPack", "XRecipe book", "D-pad ↓Throw", "Hold YSwap with the off hand", "Hold ViewControls", "Hold R3Lie down or get up"]) expect(rows).toContain(row);
    await page.close();
  }, 300_000);
});
