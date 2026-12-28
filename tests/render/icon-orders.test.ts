/** What the app does five times a second for item pictures must not paint on the page: two pictures took up to 160 ms. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { STYLES } from "../../src/contract";
import type { IconAnswer, IconOrder } from "../../src/art/icons-studio";

class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((e: { data: IconAnswer }) => void) | null = null; onerror: ((e: object) => void) | null = null;
  orders: IconOrder[] = [];
  constructor() { FakeWorker.all.push(this); }
  postMessage(o: IconOrder): void { this.orders.push(o); }
  terminate(): void { /* nothing runs */ }
  answer(): IconOrder | undefined { const o = this.orders.shift(); if (o) this.onmessage!({ data: { id: o.id, url: `${o.style}:${o.key}` } }); return o; }
}
let painted = 0;
beforeEach(() => {
  vi.resetModules(); FakeWorker.all = []; painted = 0; vi.stubGlobal("Worker", FakeWorker); vi.stubGlobal("ImageData", class { constructor(readonly data: unknown) {} });
  vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => ({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: () => undefined }), toDataURL: () => `data:page${painted++}` }) });
});
afterEach(() => { vi.unstubAllGlobals(); });

/** The same steps as Looks.warmIcons in src/app/looks.ts. */
async function app() {
  const { ICON_KEYS, createIconSource } = await import("../../src/art/icons"), icons = Object.fromEntries(STYLES.map((id) => [id, createIconSource(id)])), now = "toon";
  return { ICON_KEYS, icons, warm(carried: readonly string[]) {
    let left = 2;
    for (const id of STYLES) for (const key of carried) if (left > 0 && icons[id].missing(key)) { icons[id].iconFor(key); left--; }
    if (left > 0) for (const key of ICON_KEYS) if (left > 0 && icons[now].missing(key)) { icons[now].iconFor(key); left--; }
  } };
}

it("leaves the painting to one worker, carried things first in every look", async () => {
  const { ICON_KEYS, icons, warm } = await app();
  for (let i = 0; i < 5; i++) warm(["stone_pickaxe", "dirt"]);
  expect(painted).toBe(0); expect(FakeWorker.all).toHaveLength(1);
  const got: string[] = []; for (let o = FakeWorker.all[0].answer(); o; o = FakeWorker.all[0].answer()) got.push(`${o.style}/${o.key}`);
  expect(got.slice(0, 8)).toEqual(STYLES.flatMap((s) => [`${s}/stone_pickaxe`, `${s}/dirt`]));
  expect(new Set(got).size).toBe(got.length); expect(got).toHaveLength(ICON_KEYS.length + 6);
  expect(icons.toon.iconFor("stone_pickaxe")).toBe("toon:stone_pickaxe"); expect(painted).toBe(0);
  for (let i = 0; i < 5; i++) warm(["stone_pickaxe"]);
  expect(FakeWorker.all[0].orders).toEqual([]);
});
it("paints at once what the page has to show right now", async () => {
  const { icons, warm } = await app(); warm([]);
  expect(icons.toon.iconFor("stone_pickaxe")).toMatch(/^data:page/); expect(painted).toBe(1);
});
it("keeps every picture of every look, or the dropped ones would be painted for ever", async () => {
  const { ICON_KEYS, icons } = await app();
  for (const id of STYLES) for (const key of ICON_KEYS) icons[id].missing(key);
  while (FakeWorker.all[0].answer());
  for (const id of STYLES) for (const key of ICON_KEYS) expect(icons[id].iconFor(key)).toBe(`${id}:${key}`);
  expect(painted).toBe(0);
});
it("still gets them painted two at a time where there is no worker", async () => {
  vi.stubGlobal("Worker", undefined);
  const { warm } = await app(); warm(["stone_pickaxe"]); expect(painted).toBe(2);
});
