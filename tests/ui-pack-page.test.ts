/**
 * The pack, the table, the furnace, the chest, the recipe book and the Creative list on the real page, played with a real mouse,
 * with fingers, with keys and with a controller. The rules under it are those of the simulation (src/ui/dev/rules.ts).
 */
import { describe, expect, it } from "vitest";
import { SLOT } from "../src/contract";
import { settled, sheets, type Page, type Sheet } from "./sheet";

const { there, open } = await sheets();
/* eslint-disable @typescript-eslint/no-explicit-any */
type Things = Record<number, string>;
/** What lies where, as "count item". Empty slots are left out. */
const lies = (page: Page): Promise<Things> => page.evaluate(() => { const { bag } = (window as any).sheet, out: Things = {}; for (let i = 0; i < 91; i++) { const s = bag.at(i); if (s) out[i] = `${s.count} ${s.item}`; } return out; });
const fell = (page: Page): Promise<string[]> => page.evaluate(() => (window as any).sheet.bag.fell.map((s: any) => `${s.count} ${s.item}`));
const held = (page: Page): Promise<string | null> => page.evaluate(() => { const { held } = (window as any).sheet.ui.pages.pack.hand; return held ? `${held.count} ${held.item}` : null; });
const spot = async (page: Page, slot: number): Promise<{ x: number; y: number }> => { const b = (await page.locator(`.oc-packwrap [data-slot="${slot}"]`).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const entry = (page: Page, item: string) => page.locator(`.oc-entry[data-item="${item}"]:not(.is-recent)`);
const nav = async (page: Page, ...moves: string[]): Promise<void> => { for (const m of moves) await page.evaluate((m) => (window as any).sheet.ui.onNav(m), m); await settled(page); };
const focused = (page: Page): Promise<number> => page.evaluate(() => Number((document.activeElement as HTMLElement).dataset.slot ?? -1));
/** A pack with these things and nothing else: "slot:item:count". */
async function pack(query: string, things: string, o: Sheet = {}): Promise<Page> {
  const page = await open(`${query}&fresh`, o);
  await page.evaluate((things) => { const { bag, state } = (window as any).sheet; for (let i = 0; i < 91; i++) if (i !== 50) bag.lay(i, null); if (bag.station) bag.meet(bag.station); for (const t of things.split(" ").filter(Boolean)) { const [slot, item, count] = t.split(":"); bag.put(Number(slot), item, Number(count ?? 1)); } bag.show(state); }, things);
  await settled(page); return page;
}
const mouse = (page: Page) => ({
  press: async (slot: number, button: "left" | "right" = "left") => { const p = await spot(page, slot); await page.mouse.move(p.x, p.y); await page.mouse.down({ button }); await page.mouse.up({ button }); await settled(page); },
  /** Two presses in one go. `stall`: the page stands still that long between them, as in a slow picture. */
  twice: async (slot: number, stall = 0) => {
    const p = await spot(page, slot);
    if (stall) await page.evaluate((ms) => addEventListener("pointerup", () => { for (const end = performance.now() + ms; performance.now() < end;); }, { once: true, capture: true }), stall);
    await page.mouse.dblclick(p.x, p.y); await settled(page);
  },
  drag: async (slots: number[], button: "left" | "right" = "left") => { for (const [i, s] of slots.entries()) { const p = await spot(page, s); await page.mouse.move(p.x, p.y, { steps: 3 }); if (!i) await page.mouse.down({ button }); } await page.mouse.up({ button }); await settled(page); },
});
const pause = (page: Page) => page.waitForTimeout(340); // longer than the time in which two presses are one double press

describe.skipIf(!there)("the pack in the hands", () => {
  it("a mouse carries, halves, sets down one, spreads, gathers, sends across and throws", async () => {
    const page = await pack("screen=pack", "9:cobblestone:20 10:cobblestone:7 20:torch:8"), m = mouse(page);
    await m.press(9); expect(await held(page)).toBe("20 cobblestone"); expect(await page.locator(".oc-inhand").isVisible()).toBe(true);
    await m.press(12); expect(await lies(page)).toEqual({ 10: "7 cobblestone", 12: "20 cobblestone", 20: "8 torch" });
    // Half with the other button, then one at a time, and the rest over three slots with a drag.
    await pause(page); await m.press(12, "right"); expect(await held(page)).toBe("10 cobblestone"); await m.press(13, "right");
    // What is in hand has not left its slot for the rules; for the eyes it has.
    expect(await lies(page)).toMatchObject({ 12: "19 cobblestone", 13: "1 cobblestone" }); expect(await page.locator('.oc-packwrap [data-slot="12"] .n').textContent()).toBe("10"); expect(await held(page)).toBe("9 cobblestone");
    await m.drag([14, 15, 16]); expect(await lies(page)).toMatchObject({ 12: "10 cobblestone", 14: "3 cobblestone", 15: "3 cobblestone", 16: "3 cobblestone" }); expect(await held(page)).toBeNull();
    // A double click takes all of the kind, on a page that stands still between the two presses as well.
    await pause(page); await m.twice(12, 500); expect(await held(page)).toBe("27 cobblestone"); await m.press(17); expect(await lies(page)).toEqual({ 17: "27 cobblestone", 20: "8 torch" });
    // Shift sends it to the bar; a press beside the frame throws what is in hand.
    await page.keyboard.down("Shift"); await m.press(20); await page.keyboard.up("Shift"); const now = await lies(page), at = Object.keys(now).find((k) => now[+k] === "8 torch"); expect(Number(at)).toBeLessThan(9);
    await m.press(Number(at)); await page.mouse.click(20, 700); expect(await fell(page)).toEqual(["8 torch"]); expect(await held(page)).toBeNull();
    await page.close();
  }, 300_000);

  it("number keys change places with the bar, and the key for throwing throws what lies under the pointer", async () => {
    const page = await pack("screen=pack", "0:stone_pickaxe 9:oak_planks:12"), p = await spot(page, 9);
    await page.mouse.move(p.x, p.y); await settled(page); await page.keyboard.press("Digit1"); await settled(page);
    expect(await lies(page)).toEqual({ 0: "12 oak_planks", 9: "1 stone_pickaxe" });
    const bar = await spot(page, 0); await page.mouse.move(bar.x, bar.y); await settled(page); await page.keyboard.press("KeyQ"); await settled(page); expect(await fell(page)).toEqual(["1 oak_planks"]);
    // F brings what lies under the pointer into the other hand, and back out of it.
    await page.keyboard.press("KeyF"); await settled(page); expect(await lies(page)).toEqual({ [SLOT.offhand]: "11 oak_planks", 9: "1 stone_pickaxe" }); await page.keyboard.press("KeyF"); await settled(page); expect((await lies(page))[0]).toBe("11 oak_planks");
    await page.keyboard.press("Control+KeyQ"); await settled(page); expect(await fell(page)).toEqual(["1 oak_planks", "11 oak_planks"]); await page.close();
  }, 300_000);

  it("a finger taps from place to place, drags, sends with two taps, rests for half, and never throws by slipping", async () => {
    for (const [w, h] of [[390, 844], [844, 390]]) {
      const page = await pack("screen=pack", "9:cobblestone:20 20:torch:9", { device: "touch", w, h }), cdp = await page.context().newCDPSession(page);
      const tap = async (slot: number) => { const p = await spot(page, slot); await page.touchscreen.tap(p.x, p.y); await settled(page); };
      const touch = (type: string, points: { x: number; y: number }[]) => cdp.send("Input.dispatchTouchEvent", { type: type as "touchStart", touchPoints: points });
      await tap(9); expect(await held(page)).toBe("20 cobblestone"); await tap(12); expect(await lies(page)).toEqual({ 12: "20 cobblestone", 20: "9 torch" }); expect(await held(page)).toBeNull();
      const from = await spot(page, 12), to = await spot(page, 14); await pause(page);
      await touch("touchStart", [from]); for (let i = 1; i <= 6; i++) await touch("touchMove", [{ x: from.x + ((to.x - from.x) * i) / 6, y: from.y + ((to.y - from.y) * i) / 6 }]); await touch("touchEnd", []); await settled(page);
      expect(await lies(page)).toEqual({ 14: "20 cobblestone", 20: "9 torch" });
      await touch("touchStart", [to]); await page.waitForTimeout(480); await touch("touchEnd", []); await settled(page); expect(await held(page)).toBe("10 cobblestone"); await tap(15); expect(await lies(page)).toMatchObject({ 14: "10 cobblestone", 15: "10 cobblestone" });
      await pause(page); const torch = await spot(page, 20); await page.touchscreen.tap(torch.x, torch.y); await page.touchscreen.tap(torch.x, torch.y); await settled(page);
      const now = await lies(page), at = Number(Object.keys(now).find((k) => now[+k] === "9 torch")); expect(at).toBeLessThan(9);
      // Lifted beside every slot: it goes back.
      const lift = await spot(page, 15); await touch("touchStart", [lift]); await touch("touchMove", [{ x: lift.x + 30, y: lift.y }]); await touch("touchMove", [{ x: 3, y: 3 }]); await touch("touchEnd", []); await settled(page);
      expect(await lies(page)).toEqual(now); expect(await fell(page)).toEqual([]); expect(await held(page)).toBeNull(); await page.close();
    }
  }, 300_000);

  it("a controller takes, halves, sets down one, sends, throws, and puts back before it closes", async () => {
    const page = await pack("screen=pack&inworld", "9:cobblestone:20 10:torch:8", { device: "pad" }), at = (slot: number) => page.locator(`.oc-packwrap [data-slot="${slot}"]`).focus();
    await at(9); await nav(page, "extra"); expect(await held(page)).toBe("10 cobblestone"); await nav(page, "down"); expect(await focused(page)).toBe(18); await nav(page, "extra", "extra"); await nav(page, "accept");
    expect(await lies(page)).toEqual({ 9: "10 cobblestone", 10: "8 torch", 18: "10 cobblestone" });
    await at(10); await nav(page, "send"); const now = await lies(page); expect(now[10]).toBeUndefined(); expect(Object.entries(now).some(([k, v]) => +k < 9 && v === "8 torch")).toBe(true);
    await at(18); await nav(page, "accept"); expect(await held(page)).toBe("10 cobblestone"); await nav(page, "back"); expect(await held(page)).toBeNull(); expect(await page.evaluate(() => (window as any).sheet.ui.current)).toBe("pack");
    await nav(page, "drop"); expect(await fell(page)).toEqual(["1 cobblestone"]); await nav(page, "accept", "drop"); expect(await fell(page)).toEqual(["1 cobblestone", "9 cobblestone"]);
    await nav(page, "back"); expect(await page.evaluate(() => (window as any).sheet.ui.current)).toBe(""); await page.close();
  }, 300_000);

  it("what is cut off in the middle of a drag stays where it was", async () => {
    const page = await pack("screen=pack&inworld", "2:cobblestone:42"), was = await lies(page), from = await spot(page, 2);
    const cuts: [string, () => Promise<unknown>][] = [["Escape", () => page.keyboard.press("Escape")], ["the page closes", () => page.evaluate(() => (window as any).sheet.ui.close())], ["a fall", () => page.evaluate(() => (window as any).sheet.ui.go("faint"))],
      ["the system takes the pointer", () => page.evaluate(() => document.querySelector(".oc-packwrap")!.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1, pointerType: "mouse", bubbles: true })))]];
    for (const [why, cut] of cuts) {
      await page.evaluate(() => (window as any).sheet.ui.go("pack")); await settled(page); await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + 60, from.y - 90, { steps: 4 }); await settled(page);
      await cut(); await page.mouse.move(20, 700); await page.mouse.up(); await settled(page);
      expect(await lies(page), why).toEqual(was); expect(await fell(page), why).toEqual([]); expect(await page.locator(".oc-inhand:visible").count(), why).toBe(0);
    }
    await page.close();
  }, 300_000);
});

describe.skipIf(!there)("making things", () => {
  // The first minutes of a world, with nothing but each kind of hand: a log becomes planks, sticks and a table, and at the table a pickaxe.
  it.each([["mouse", 1280, 720], ["touch", 390, 844], ["touch", 844, 390], ["pad", 1280, 720]] as const)("goes from a log to a pickaxe through the recipe book: %s, %i x %i", async (hand, w, h) => {
    const page = await pack("screen=pack&inworld", "0:oak_log:4", { device: hand === "mouse" ? "keyboard" : hand, w, h });
    const press = async (item: string) => { const e = entry(page, item); await e.scrollIntoViewIfNeeded(); if (hand === "mouse") await e.click(); else if (hand === "touch") await e.tap(); else { await e.focus(); await nav(page, "accept"); } await settled(page); };
    const take = async () => { if (hand === "mouse") { await mouse(page).press(SLOT.result); const free = Object.keys(await lies(page)).map(Number), to = [...Array(27)].map((_, i) => 9 + i).find((n) => !free.includes(n))!; if (await held(page)) await mouse(page).press(to); } else if (hand === "touch") { const p = await spot(page, SLOT.result); await page.touchscreen.tap(p.x, p.y); } else { await page.locator(`.oc-packwrap [data-slot="${SLOT.result}"]`).focus(); await nav(page, "accept"); } await settled(page); };
    const has = async (item: string) => Object.entries(await lies(page)).filter(([k, v]) => +k < SLOT.grid && v.endsWith(` ${item}`)).reduce((n, [, v]) => n + parseInt(v), 0);
    if (await page.locator('.oc-pack[data-book="off"]').count()) await page.locator(".oc-booktoggle").click();
    // One press lays it out, a second one lays out one more.
    await press("oak_planks"); expect((await lies(page))[SLOT.result]).toBe("4 oak_planks"); await take(); expect(await has("oak_planks")).toBe(4);
    await press("oak_planks"); await press("oak_planks"); await take(); await take(); expect(await has("oak_planks")).toBe(12);
    await press("stick"); await take(); await press("crafting_table"); await take(); expect(await has("stick")).toBe(4); expect(await has("crafting_table")).toBe(1);
    // A pickaxe needs a table; standing at one the book lays it out in the larger grid.
    expect(await entry(page, "wood_pickaxe").getAttribute("class")).toContain("is-far");
    await page.evaluate(() => { const { bag, state, ui } = (window as any).sheet; ui.close(); bag.station = "crafting_table"; bag.show(state); }); await expect.poll(() => page.locator('.oc-pack[data-place="crafting_table"]').count()).toBe(1); await settled(page);
    await press("wood_pickaxe"); expect((await lies(page))[SLOT.result]).toBe("1 wood_pickaxe"); await take(); expect(await has("wood_pickaxe")).toBe(1); expect(await has("oak_planks")).toBe(3); expect(await has("stick")).toBe(2);
    await page.close();
  }, 300_000);

  it("a controller chooses with one press and makes with the next, and sees the button for it on the page", async () => {
    const page = await pack("screen=pack&inworld", "0:oak_log:3", { device: "pad" }), words = () => page.locator(".oc-tray").innerText(), order = () => page.locator(".oc-entry").evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.item));
    expect(await page.locator(".oc-shelfrow > .oc-cap").allTextContents()).toEqual(["LB", "RB"]);
    const was = await order(); await entry(page, "oak_planks").focus(); await settled(page); expect(await words()).toMatch(/A\s*Choose/);
    await nav(page, "accept"); await settled(page); expect((await lies(page))[SLOT.result]).toBe("4 oak_planks"); expect(await words()).toMatch(/A\s*Make/); expect(await words()).toMatch(/X\s*Make all/);
    await nav(page, "accept"); await settled(page); expect(await words()).toContain("Made 4 Oak Planks"); expect(await focused(page)).toBe(-1);
    // What the planks have taught stands beside them, and nothing else has moved.
    const [first, ...rest] = was, now = await order(); expect(now.slice(0, 3).sort()).toEqual(["crafting_table", first, "stick"]); expect(now[0]).toBe("oak_planks"); expect(now.slice(3)).toEqual(rest);
    await nav(page, "extra"); await settled(page); expect(await words()).toContain("Made 12 Oak Planks"); expect(await order()).toEqual(now);
    // Nothing is left for another one. That is no fault, so nothing is red.
    expect(await page.locator(".oc-tray .needs.is-over").count()).toBe(1); await page.close();
  }, 300_000);

  it("the grid makes what is laid by hand, one press after another, and Shift makes all of it", async () => {
    const page = await pack("screen=pack", "9:oak_planks:9"), m = mouse(page);
    // Two planks above each other are sticks.
    await m.press(9); await m.press(41, "right"); await m.press(44, "right"); await m.press(9); expect(await lies(page)).toEqual({ 9: "7 oak_planks", 41: "1 oak_planks", 44: "1 oak_planks", 50: "4 stick" });
    await m.press(SLOT.result); expect(await held(page)).toBe("4 stick"); await m.press(12); expect(await lies(page)).toEqual({ 9: "7 oak_planks", 12: "4 stick" });
    await pause(page); await m.press(9); await m.drag([41, 44]); await page.keyboard.down("Shift"); await m.press(SLOT.result); await page.keyboard.up("Shift");
    const now = await lies(page); expect(Object.values(now).filter((s) => s.endsWith("stick")).reduce((n, s) => n + parseInt(s), 0)).toBe(4 + 12); expect(now[SLOT.result]).toBeUndefined();
    // What still lies in the grid when the page closes comes back into the pack.
    await page.evaluate(() => (window as any).sheet.ui.close()); await settled(page); const after = await lies(page); for (const c of [41, 42, 44, 45]) expect(after[c]).toBeUndefined();
    expect(Object.values(after).filter((s) => s.endsWith("oak_planks"))).toEqual(["1 oak_planks"]); await page.close();
  }, 300_000);

  it("shows the ghost of what cannot be made yet, says what is missing, and takes nothing for it", async () => {
    const page = await pack("screen=table", "0:oak_planks:2 1:stick:9");
    await entry(page, "wood_pickaxe").click(); await settled(page);
    expect(await page.locator(".oc-grid .oc-slot.is-ghost").count()).toBe(5); expect(await page.locator(".oc-grid .oc-slot.is-missing").count()).toBeGreaterThan(0);
    expect(await page.locator(".oc-tray .needs .is-short").count()).toBe(1); expect(await page.locator(".oc-tray .needs").textContent()).toContain("2/3");
    expect(await lies(page)).toEqual({ 0: "2 oak_planks", 1: "9 stick" });
    // A third plank, and the same press lays it out.
    await page.evaluate(() => (window as any).sheet.bag.gain("oak_planks", 1)); await settled(page); await entry(page, "wood_pickaxe").click(); await settled(page); expect((await lies(page))[SLOT.result]).toBe("1 wood_pickaxe"); expect(await page.locator(".is-ghost").count()).toBe(0);
    await page.close();
  }, 300_000);

  it.each([["en", "torc", "torch"], ["fr", "echelle", "ladder"]])("finds a recipe by its name, by what can be made now, and by its shelf: %s", async (lang, word, item) => {
    const page = await pack("screen=table", "0:oak_planks:9 1:stick:9 2:coal:3 3:cobblestone:1", { lang }), all = await page.locator(".oc-entry").count();
    await page.locator(".oc-search").fill(word); await settled(page); expect(await page.locator(".oc-entry").evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.item))).toContain(item); expect(await page.locator(".oc-entry").count()).toBeLessThan(5);
    // While somebody types, letters are letters: no page opens and nothing is thrown.
    await page.locator(".oc-search").press("e"); expect(await page.evaluate(() => (window as any).sheet.ui.current)).toBe("pack"); expect(await fell(page)).toEqual([]);
    await page.locator(".oc-search").fill("qqq"); await settled(page); expect(await page.locator(".oc-entries .oc-muted").count()).toBe(1); await page.locator(".oc-search").fill(""); await settled(page);
    await page.locator(".oc-only").click(); await settled(page); const now = await page.locator(".oc-entry").count(); expect(now).toBeGreaterThan(2); expect(now).toBeLessThan(all); expect(await page.locator(".oc-entry:not(.is-ready)").count()).toBe(0); await page.locator(".oc-only").click();
    await page.locator('[data-shelf="tools"]').click(); await settled(page); expect(await entry(page, "wood_pickaxe").count()).toBe(1); expect(await entry(page, "oak_slab").count()).toBe(0);
    await page.close();
  }, 300_000);

  it("a press at the furnace puts in what is to be smelted and coal under it, and it burns", async () => {
    const page = await pack("screen=furnace", "0:raw_iron:7 1:coal:5 2:oak_planks:9");
    await page.locator('.oc-entry[data-item="iron_ingot"]').click(); await settled(page);
    expect(await lies(page)).toMatchObject({ [SLOT.box]: "7 raw_iron", [SLOT.box + 1]: expect.stringMatching(/ coal$/), 2: "9 oak_planks" });
    await page.evaluate(() => { const { bag, state } = (window as any).sheet; for (let i = 0; i < 12 * 60; i++) bag.tick(1 / 60); bag.show(state); }); await settled(page);
    expect((await lies(page))[SLOT.box + 2]).toBe("1 iron_ingot"); expect(await page.locator(".oc-flame").evaluate((e) => Number(getComputedStyle(e).getPropertyValue("--n")))).toBeGreaterThan(0);
    await mouse(page).press(SLOT.box + 2); expect(await held(page)).toBe("1 iron_ingot"); await mouse(page).press(9); expect((await lies(page))[9]).toBe("1 iron_ingot"); await page.close();
  }, 300_000);

  it("a chest takes and gives whole stacks with Shift, two taps or the button for it", async () => {
    for (const [hand, device] of [["shift", "keyboard"], ["twice", "touch"], ["pad", "pad"]] as const) {
      const page = await pack("screen=chest", "9:cobblestone:64 64:torch:12", { device }), send = async (slot: number) => {
        if (hand === "shift") { await page.keyboard.down("Shift"); await mouse(page).press(slot); await page.keyboard.up("Shift"); } else if (hand === "twice") { const p = await spot(page, slot); await pause(page); await page.touchscreen.tap(p.x, p.y); await page.touchscreen.tap(p.x, p.y); } else { await page.locator(`.oc-packwrap [data-slot="${slot}"]`).focus(); await nav(page, "send"); } await settled(page); };
      await send(9); let now = await lies(page); const box = Number(Object.keys(now).find((k) => now[+k] === "64 cobblestone")); expect(box, hand).toBeGreaterThanOrEqual(SLOT.box);
      await send(64); now = await lies(page); expect(Number(Object.keys(now).find((k) => now[+k] === "12 torch")), hand).toBeLessThan(SLOT.armor); await page.close();
    }
  }, 300_000);

  it("armor goes to where it is worn, and nothing else does", async () => {
    const page = await pack("screen=pack", "9:iron_helmet 10:iron_boots 11:cobblestone:5 12:shield"), m = mouse(page);
    await page.keyboard.down("Shift"); await m.press(9); await m.press(10); await page.keyboard.up("Shift"); expect(await lies(page)).toMatchObject({ [SLOT.armor]: "1 iron_helmet", [SLOT.armor + 3]: "1 iron_boots" });
    await m.press(11); await m.press(SLOT.armor + 1); expect((await lies(page))[SLOT.armor + 1]).toBeUndefined(); expect(await held(page)).toBe("5 cobblestone"); await m.press(11); await pause(page);
    await m.press(12); await m.press(SLOT.offhand); expect((await lies(page))[SLOT.offhand]).toBe("1 shield"); await page.close();
  }, 300_000);
});

describe.skipIf(!there)("the list of all things in Creative", () => {
  it("gives by mouse, finger and controller, finds by name, and takes back what is pressed into it", async () => {
    const page = await pack("screen=pack&mode=workshop", ""), m = mouse(page);
    await page.locator('[data-shelf="tools"]').click(); await settled(page); await entry(page, "diamond_pickaxe").click(); expect(await held(page)).toBe("1 diamond_pickaxe"); await m.press(0); expect((await lies(page))[0]).toBe("1 diamond_pickaxe");
    await page.locator(".oc-search").fill("glass"); await settled(page); await entry(page, "glass").click(); await m.press(1); expect((await lies(page))[1]).toBe("64 glass");
    await entry(page, "glass").click({ modifiers: ["Shift"] }); await settled(page); expect(Object.values(await lies(page)).filter((s) => s.endsWith(" glass")).length).toBeGreaterThanOrEqual(1);
    // What is in hand and pressed onto the list is gone.
    await m.press(0); await page.locator(".oc-entries").click({ position: { x: 4, y: (await page.locator(".oc-entries").boundingBox())!.height - 4 } }); await settled(page); expect(await held(page)).toBeNull(); expect((await lies(page))[0]).toBeUndefined(); expect(await fell(page)).toEqual([]); await page.close();
    for (const device of ["touch", "pad"] as const) {
      const other = await pack("screen=pack&mode=workshop", "", { device }), stone = other.locator(".oc-entry:not(.is-recent)").first(), item = await stone.getAttribute("data-item");
      if (device === "touch") await stone.tap(); else { await stone.focus(); await nav(other, "accept"); } await settled(other);
      const now = Object.entries(await lies(other)); expect(now, device).toHaveLength(1); expect(Number(now[0][0]), device).toBeLessThan(9); expect(now[0][1], device).toBe(`64 ${item}`); await other.close();
    }
  }, 300_000);
});
