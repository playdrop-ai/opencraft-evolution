/** Item pictures away from the page: what is seen comes first, nothing is painted twice, and a page without a worker still gets them. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ICON_RANK, IconStudio, NO_ICON, type IconAnswer, type IconOrder } from "../../src/art/icons-studio";

vi.setConfig({ testTimeout: 90_000 });
class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage: ((e: { data: IconAnswer }) => void) | null = null; onerror: ((e: { preventDefault?: () => void }) => void) | null = null;
  orders: IconOrder[] = []; done: string[] = []; stopped = false;
  constructor() { FakeWorker.all.push(this); }
  postMessage(o: IconOrder): void { this.orders.push(o); }
  terminate(): void { this.stopped = true; }
  /** Answers the oldest order. */
  answer(): boolean { const o = this.orders.shift(); if (!o) return false; this.done.push(o.key); this.onmessage!({ data: { id: o.id, url: `${o.style}:${o.key}:${o.size}` } }); return true; }
  all(): string[] { while (this.answer()); return this.done; }
}
const worker = () => FakeWorker.all.at(-1)!;
let painted = 0;
beforeEach(() => {
  FakeWorker.all = []; painted = 0; vi.stubGlobal("Worker", FakeWorker); vi.stubGlobal("ImageData", class { constructor(readonly data: unknown) {} });
  vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => ({ putImageData: () => undefined }), toDataURL: () => `data:page${painted++}` }) });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("the icon studio", () => {
  it("paints what a player sees first, and what is wanted some day last", async () => {
    const s = new IconStudio(), got: string[] = [];
    expect(s.warm(["a", "b", "c", "d"], "toon")).toBe(4);
    const all = s.icons(["x", "y"], "toon", { each: (k) => got.push(k) }), one = s.icon("z", "toon", ICON_RANK.soon);
    // Two orders are out already when the others come; they are finished, then the visible ones jump the line.
    expect(worker().all()).toEqual(["a", "b", "x", "y", "z", "c", "d"]);
    await all; expect(await one).toBe("toon:z:64"); expect(got).toEqual(["x", "y"]); expect(s.pending).toBe(0);
  });
  it("moves a picture up that was only wanted some day, and asks for it once", async () => {
    const s = new IconStudio(); s.warm(["a", "b", "c", "d", "e"], "real"); const url = s.icon("e", "real");
    expect(worker().all()).toEqual(["a", "b", "e", "c", "d"]); expect(await url).toBe("real:e:64");
    expect(s.warm(["a", "b", "c", "d", "e"], "real")).toBe(0); expect(await s.icon("a", "real")).toBe("real:a:64"); expect(worker().done).toHaveLength(5);
  });
  it("never lets the worker run dry, and tells it when it may forget", () => {
    const s = new IconStudio(); s.warm(["a", "b", "c"], "pixel"); const w = worker();
    expect(w.orders.map((o) => [o.key, o.last])).toEqual([["a", false], ["b", false]]);
    w.answer(); expect(w.orders.map((o) => [o.key, o.last])).toEqual([["b", false], ["c", true]]);
  });
  it("puts only the last picture asked for into an image, and shows the old look until then", () => {
    const s = new IconStudio(), img = { src: "" };
    s.show(img, "a", "toon"); expect(img.src).toBe(NO_ICON);
    s.show(img, "b", "toon"); worker().all(); expect(img.src).toBe("toon:b:64");
    s.show(img, "b", "pixel"); expect(img.src).toBe("toon:b:64"); worker().all(); expect(img.src).toBe("pixel:b:64");
    s.show(img, "a", "toon"); expect(img.src).toBe("toon:a:64");
    s.show(img, null, "toon"); expect(img.src).toBe(NO_ICON);
  });
  it("does not let a picture that comes late push out the one asked for after it", () => {
    const s = new IconStudio(), img = { src: "" }; s.warm(["b"], "toon"); worker().all();
    s.show(img, "a", "toon"); s.show(img, "b", "toon"); expect(img.src).toBe("toon:b:64");
    expect(worker().all()).toEqual(["b", "a"]); expect(img.src).toBe("toon:b:64");
    s.show(img, "c", "toon"); s.show(img, null, "toon"); worker().all(); expect(img.src).toBe(NO_ICON);
  });
  it("paints the look on screen first when it changes again before the pictures of the last one are there", () => {
    const s = new IconStudio(), imgs = ["a", "b", "c", "d"].map((key) => ({ key, src: "" })), all = (style: "toon" | "real" | "pixel") => { for (const i of imgs) s.show(i, i.key, style); };
    s.warm(["d"], "toon", ICON_RANK.someday); all("toon"); all("real"); all("pixel");
    const order: string[] = [], w = worker(); while (w.orders.length) { order.push(`${w.orders[0].style}:${w.orders[0].key}`); w.answer(); }
    // Two orders were out already. Nobody asked for the look in between ahead of time, so it is not painted at all, and what was wanted some day comes last.
    expect(order.slice(2)).toEqual(["pixel:a", "pixel:b", "pixel:c", "pixel:d"]); expect(order.slice(0, 2)).toEqual(["toon:d", "toon:a"]);
    expect(imgs.map((i) => i.src)).toEqual(imgs.map((i) => `pixel:${i.key}:64`)); expect(s.pending).toBe(0);
  });
  it("moves a picture up when the same place asks for it again and sooner", () => {
    const s = new IconStudio(), imgs = ["a", "b", "c", "d"].map((key) => ({ key, src: "" })); for (const i of imgs) s.show(i, i.key, "toon", ICON_RANK.soon);
    s.show(imgs[3], "d", "toon", ICON_RANK.seen); expect(worker().all()).toEqual(["a", "b", "d", "c"]);
  });
  it("puts what was wanted ahead of time back in its place when nobody looks at it any more", () => {
    const s = new IconStudio(), img = { src: "" }; s.warm(["a", "b", "c", "d", "e"], "toon"); s.show(img, "e", "toon"); s.show(img, null, "toon");
    expect(worker().all()).toEqual(["a", "b", "c", "d", "e"]);
  });
  it("remembers a set number of pictures and drops the one not asked for longest", async () => {
    const s = new IconStudio({ keep: 2 }); s.warm(["a", "b"], "toon"); worker().all();
    expect(s.ready("a", "toon")).toBeDefined(); s.warm(["c"], "toon"); worker().all();
    expect(s.ready("b", "toon")).toBeUndefined(); expect(s.ready("a", "toon")).toBeDefined(); expect(s.ready("c", "toon")).toBeDefined();
  });
  it("stops painting for a screen that was closed", async () => {
    const s = new IconStudio(), stop = new AbortController(), got: string[] = [], all = s.icons(["a", "b", "c", "d"], "toon", { signal: stop.signal, each: (k) => got.push(k) });
    worker().answer(); stop.abort(); await all; expect(worker().all()).toEqual(["a", "b", "c"]); expect(got).toEqual(["a"]); expect(s.pending).toBe(0);
  });
  it("resolves pending and future requests even if the worker is closed before it answers", async () => {
    const s = new IconStudio(), url = s.icon("dirt", "pixel"), many = s.icons(["stone", "dirt"], "pixel");
    s.dispose();
    expect(await url).toBe(NO_ICON);
    await many;
    expect(await s.icon("coal", "real")).toBe(NO_ICON);
    expect(s.pending).toBe(0);
    expect(s.away).toBe(false);
  });
  it("paints on the spot for whoever cannot wait", () => {
    const s = new IconStudio(), url = s.now("dirt", "pixel"); expect(url).toMatch(/^data:page/); expect(s.now("dirt", "pixel")).toBe(url); expect(s.ready("dirt", "pixel")).toBe(url); expect(FakeWorker.all).toHaveLength(0);
  });
  it("goes on by itself, one picture at a time, when the worker falls over or there is none", async () => {
    const s = new IconStudio(), both = Promise.all([s.icon("dirt", "pixel"), s.icon("sandstone", "pixel")]); worker().onerror!({});
    for (const u of await both) expect(u).toMatch(/^data:page/); expect(worker().stopped).toBe(true); expect(FakeWorker.all).toHaveLength(1);
    const alone = new IconStudio({ worker: false }); expect(await alone.icon("dirt", "voxel")).toMatch(/^data:page/); expect(FakeWorker.all).toHaveLength(1);
  });
  it("asks again for the same image if the previous painting failed", () => {
    const s = new IconStudio(), img = { src: "" };
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    s.show(img, "a", "toon");
    const w = worker(), order = w.orders.shift()!;
    w.onmessage!({ data: { id: order.id, error: "interrupted" } });
    expect(img.src).toBe(NO_ICON);
    expect(s.pending).toBe(0);
    s.show(img, "a", "toon");
    expect(w.all()).toEqual(["a"]);
    expect(img.src).toBe("toon:a:64");
  });
  it("does not wait forever for a thing that cannot be painted", async () => {
    const says = vi.spyOn(console, "error").mockImplementation(() => undefined), s = new IconStudio(); const lost = s.icon("nonsense", "toon"), next = s.icon("b", "toon"), w = worker(), o = w.orders.shift()!;
    w.onmessage!({ data: { id: o.id, error: "no such thing" } }); w.all(); expect(await next).toBe("toon:b:64"); expect(await lost).toBe(NO_ICON); expect(s.ready("nonsense", "toon")).toBeUndefined(); expect(says).toHaveBeenCalled(); expect(s.pending).toBe(0);
  });
});
