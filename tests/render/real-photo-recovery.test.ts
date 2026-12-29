import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { WebGPURenderer } from "three/webgpu";
import { CARD_NAMES, PhotoLayers, TILE_NAMES } from "../../src/render/styles/real/photo-layers";
import { Stuff } from "../../src/render/styles/real/stuff";
import { TILES } from "../../src/render/styles/real/stuff-table";
import type { LayerJob } from "../../src/render/styles/real/stuff-work";

/** What becomes of one request. `die`: the worker ends. `drop`: no network. `hang`: no answer ever. Anything else is the error of an answer. */
type Fate = "come" | "die" | "drop" | "hang" | (string & {});
const line = vi.hoisted(() => ({ page: 0, fetch: undefined as unknown as (job: { colour: string }) => Promise<unknown> }));
vi.mock("../../src/render/styles/real/stuff-work", () => ({ CARD_CUT: 0.4, makeLayer: (job: { colour: string }) => { line.page++; return line.fetch(job); } }));

const ALL = [...TILE_NAMES, ...CARD_NAMES], MINUTE = 60_000;
const nameOf = (job: { colour: string }): string => job.colour.split("/").pop()!.replace(".c.webp", "");

let fate: (name: string, nth: number) => Fate;
/** Milliseconds that a layer takes to come. */
let span: (name: string) => number;
let asked: string[], made: number, live: Set<object>, network: EventTarget & { onLine: boolean };
const times = (name: string): number => asked.filter((n) => n === name).length;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  fate = () => "come"; span = () => 20; asked = []; made = 0; live = new Set(); line.page = 0;
  network = Object.assign(new EventTarget(), { onLine: true });
  const levels = Array.from({ length: 11 }, (_, i) => Uint8Array.of(i));
  const answer = (job: { colour: string }): Fate => { const name = nameOf(job); asked.push(name); return fate(name, times(name)); };
  line.fetch = (job) => new Promise((done, fail) => {
    const what = answer(job);
    if (what === "come") setTimeout(() => done({ id: 0, colour: levels, surface: levels }), span(nameOf(job)));
    else if (what !== "hang") setTimeout(() => fail(new TypeError("Failed to fetch")), 2);
  });
  vi.stubGlobal("document", { baseURI: "https://example.com/play/" });
  vi.stubGlobal("navigator", network);
  vi.stubGlobal("addEventListener", network.addEventListener.bind(network));
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => setTimeout(fn, 1));
  vi.stubGlobal("OffscreenCanvas", class {});
  vi.stubGlobal("Worker", class {
    onmessage: ((e: unknown) => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    constructor() { made++; live.add(this); }
    terminate(): void { live.delete(this); }
    postMessage(job: LayerJob): void {
      const what = answer(job), later = (ms: number, act: () => void): void => { setTimeout(() => { if (live.has(this)) act(); }, ms); };
      if (what === "come") later(span(nameOf(job)), () => this.onmessage?.({ data: { id: job.id, colour: levels, surface: levels } }));
      else if (what === "die") later(5, () => this.onerror?.({ message: "" }));
      else if (what !== "hang") later(2, () => this.onmessage?.({ data: { id: job.id, error: what === "drop" ? "TypeError: Failed to fetch" : what } }));
    }
  });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const writeTexture = vi.fn();
const renderer = { initTexture: vi.fn(), backend: { isWebGPUBackend: true, get: () => ({ texture: {} }), device: { queue: { writeTexture } } } } as unknown as WebGPURenderer;
const open = (ready?: (layer: number) => void): PhotoLayers => new PhotoLayers(renderer, { size: 512, blocks: "bc7", streamDetail: true }, ready);
const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
/** The answer so far of a promise, for one that may still be open. */
const heard = <T>(p: Promise<T>): { now?: T } => { const box: { now?: T } = {}; void p.then((v) => { box.now = v; }); return box; };

it("starts the game without waiting for retries, and fills in every layer after a short drop", async () => {
  let up = false;
  fate = () => up ? "come" : "drop";
  const layers = open(), tables = heard(layers.when("stone", "dirt")), loaded = heard(layers.load()), start = heard(layers.when("stone", "dirt"));
  await pass(200);
  expect(start.now).toBe(false);
  expect(loaded.now).toHaveLength(ALL.length);
  expect(tables).toEqual({});
  expect(asked).toHaveLength(ALL.length); // As many as without any retries.
  await pass(1000);
  expect(asked).toHaveLength(ALL.length + 3); // Three misses in a row, and the round is over.
  up = true;
  await pass(4000);
  expect(tables.now).toBe(true);
  expect(ALL.every((name) => layers.has(name))).toBe(true);
  expect(asked).toHaveLength(ALL.length * 2 + 3);
  expect(line.page).toBe(0);
  expect(live.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  layers.dispose();
});

it("replaces a worker that dies and asks for the same layer again, never on the page", async () => {
  fate = (name, nth) => (name === "stone" || name === "fern") && nth === 1 ? "die" : "come";
  const layers = open(), loaded = heard(layers.load({ first: ["dirt", "stone"] })), start = heard(layers.when("stone"));
  await pass(1000);
  expect(start.now).toBe(true);
  expect(loaded.now).toEqual([]);
  expect(times("stone")).toBe(2);
  expect(made).toBe(5);
  expect(line.page).toBe(0);
  expect(live.size).toBe(0);
  layers.dispose();
});

it("gives a layer that failed early its retry as soon as another one has come", async () => {
  fate = (name, nth) => name === "stone" && nth === 1 ? "drop" : "come";
  const layers = open(), table = heard(layers.when("stone")), loaded = heard(layers.load({ first: ["stone"] }));
  await pass(80);
  expect(table.now).toBe(true);
  expect(loaded).toEqual({});
  await pass(1000);
  expect(loaded.now).toEqual([]);
  expect(asked).toHaveLength(ALL.length + 1);
  layers.dispose();
});

it("lets the others pass a broken layer, asks for it only a few times, and never again for a file that is not there", async () => {
  fate = (name) => name === "stone" ? "InvalidStateError: The source image could not be decoded." : name === "sand" ? "Error: https://example.com/sand.c.webp: 404" : "come";
  const layers = open(), broken = heard(layers.when("stone")), gone = heard(layers.when("sand")), loaded = heard(layers.load({ first: ["stone", "sand"] }));
  await pass(1000);
  expect(loaded.now).toEqual(["stone", "sand"]);
  expect(ALL.filter((name) => !layers.has(name)).sort()).toEqual(["sand", "stone"]);
  expect(gone.now).toBe(false);
  await pass(30 * MINUTE);
  expect(times("sand")).toBe(1);
  expect(times("stone")).toBe(6);
  expect(broken).toEqual({});
  expect(live.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  layers.dispose();
  await pass(0);
  expect(broken.now).toBe(false);
});

it("does not let a dead line hold up the start, then loads everything when it answers again", async () => {
  let up = false;
  fate = () => up ? "come" : "hang";
  const progress = vi.fn(), layers = open(), loaded = heard(layers.load({ progress })), start = heard(layers.when(...TILE_NAMES));
  await pass(29_000);
  expect(start).toEqual({});
  await pass(1100);
  expect(start.now).toBe(false);
  await pass(10_000); // Two lanes had begun another layer before the third gave up.
  expect(loaded.now).toHaveLength(ALL.length);
  expect(progress).toHaveBeenLastCalledWith(1);
  expect(asked).toHaveLength(5);
  up = true;
  await pass(3000);
  expect(ALL.every((name) => layers.has(name))).toBe(true);
  expect(live.size).toBe(0);
  layers.dispose();
});

it("needs less patience for a stuck layer once others have shown how fast the line is", async () => {
  fate = (name, nth) => name === "stone" && nth === 1 ? "hang" : "come";
  const layers = open(), loaded = heard(layers.load({ first: ["dirt", "sand", "gravel", "stone"] }));
  await pass(2000);
  expect(ALL.filter((name) => !layers.has(name))).toEqual(["stone"]);
  expect(live.size).toBe(1); // The workers that ran out of layers are gone already.
  await pass(8200);
  expect(loaded.now).toEqual(["stone"]);
  await pass(1100);
  expect(layers.has("stone")).toBe(true);
  layers.dispose();
});

it("gets every layer over a line that is too slow for three at a time, one after the other", async () => {
  span = () => 47_000;
  const layers = open(), loaded = heard(layers.load());
  await pass(41_000);
  expect(loaded.now).toHaveLength(ALL.length);
  span = () => 15_700; // Alone, a layer has the whole line.
  for (let i = 0; i < 100; i++) { await pass(10_000); expect(live.size).toBeLessThanOrEqual(1); }
  expect(ALL.filter((name) => !layers.has(name))).toEqual([]);
  layers.dispose();
});

it("is not misled by layers from the cache when the line itself is slow", async () => {
  const cached = ["dirt", "sand", "gravel"] as const;
  span = (name) => (cached as readonly string[]).includes(name) ? 20 : 14_000;
  const layers = open(), loaded = heard(layers.load({ first: cached }));
  await pass(6 * MINUTE);
  expect(loaded.now).toEqual([]);
  expect(asked).toHaveLength(ALL.length + 3);
  layers.dispose();
});

it("tries every layer that the start waits for before it retries any", async () => {
  const first = TILE_NAMES.slice(0, 20), early = first.slice(0, 6) as string[];
  fate = (name, nth) => early.includes(name) && nth === 1 ? "drop" : "come";
  const layers = open(), loaded = heard(layers.load({ first })), start = heard(layers.when(...first));
  await pass(1000);
  expect(start.now).toBe(false);
  expect(asked.slice(0, first.length)).toEqual(first);
  expect(asked.slice(first.length, first.length + early.length).sort()).toEqual([...early].sort());
  expect(loaded.now).toEqual([]);
  layers.dispose();
});

it("asks for nothing while the browser is offline, and recovers when it is back", async () => {
  network.onLine = false; fate = () => "drop";
  const layers = open(); void layers.load();
  await pass(200);
  const first = asked.length;
  expect(first).toBe(ALL.length);
  await pass(60 * MINUTE);
  expect(asked).toHaveLength(first);
  expect(live.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  network.onLine = true; fate = () => "come";
  network.dispatchEvent(new Event("online"));
  await pass(1010);
  expect(asked).toHaveLength(first + 1); // One layer tries the line for all.
  await pass(1000);
  expect(ALL.every((name) => layers.has(name))).toBe(true);
  layers.dispose();
});

it("stops trying a line that stays dead, until the network returns", async () => {
  fate = () => "drop";
  const layers = open(); void layers.load();
  await pass(30 * MINUTE);
  expect(asked).toHaveLength(ALL.length + 5 * 3);
  expect(vi.getTimerCount()).toBe(0);
  fate = () => "come";
  network.dispatchEvent(new Event("online"));
  await pass(3000);
  expect(ALL.every((name) => layers.has(name))).toBe(true);
  layers.dispose();
});

it.each(["between two rounds", "during a retry", "during the first pass"])("leaves no worker, timer or listener behind when it is disposed of %s", async (moment) => {
  fate = () => moment === "during the first pass" ? "hang" : "drop";
  const layers = open(), table = heard(layers.when("stone")), loaded = heard(layers.load()), start = heard(layers.when("stone"));
  await pass(200);
  if (moment === "during a retry") { fate = () => "hang"; await pass(1000); }
  expect(live.size).toBe(moment === "between two rounds" ? 0 : moment === "during a retry" ? 1 : 3);
  const before = asked.length;
  writeTexture.mockClear();
  layers.dispose();
  expect(live.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
  fate = () => "come";
  network.dispatchEvent(new Event("online"));
  await pass(10 * MINUTE);
  expect([table.now, start.now]).toEqual([false, false]);
  expect(loaded.now).toBeDefined();
  expect(asked).toHaveLength(before);
  expect(writeTexture).not.toHaveBeenCalled();
});

it.each([512, 1024] as const)("hands missing layers and those who wait for them from a set of %i to its standby, which rests until the player is back", async (size) => {
  fate = (name) => name === "stone" ? "drop" : "come";
  const photos = new Stuff(renderer, { size, blocks: "bc7", streamDetail: size === 512 }), table = heard(photos.when("stone"));
  const there = (): number => (photos as unknown as { numbers: { w: number }[] }).numbers[TILES.stone.layer * 2].w;
  void photos.load();
  await pass(1000);
  photos.trim();
  expect(photos.bytes).toBe(photos.detail?.bytes ?? 0); // Nothing of the base is left on the card.
  fate = () => "come";
  const before = asked.length;
  await pass(10 * MINUTE);
  expect(asked).toHaveLength(before);
  expect(table).toEqual({});
  photos.fit(false, 0);
  await pass(1100);
  expect(asked).toHaveLength(before + 1);
  expect(table.now).toBe(true);
  expect(there()).toBe(1);
  expect(photos.has("stone")).toBe(true);
  photos.trim(); // The late layer is kept like the others, so the set can rest again.
  expect(photos.bytes).toBe(photos.detail?.bytes ?? 0);
  expect(photos.has("stone")).toBe(true);
  photos.dispose();
  expect(live.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});

it("unpacks on the page where workers never start, without making one for every layer", async () => {
  vi.stubGlobal("Worker", class {
    onerror: ((e: unknown) => void) | null = null;
    constructor() { made++; live.add(this); setTimeout(() => { if (live.has(this)) this.onerror?.({ message: "blocked" }); }, 1); }
    terminate(): void { live.delete(this); }
    postMessage(): void {}
  });
  const layers = open(), loaded = heard(layers.load());
  await pass(2000);
  expect(loaded.now).toEqual([]);
  expect(line.page).toBe(ALL.length);
  expect(made).toBeLessThanOrEqual(6);
  expect(live.size).toBe(0);
  layers.dispose();
});

it("falls back to the page where the script of the workers never arrives", async () => {
  vi.stubGlobal("Worker", class {
    constructor() { made++; live.add(this); }
    terminate(): void { live.delete(this); }
    postMessage(): void {}
  });
  const layers = open(), start = heard(layers.when("stone")), loaded = heard(layers.load());
  await pass(41_000);
  expect(loaded.now).toBeDefined();
  await pass(60_000);
  expect(ALL.filter((name) => !layers.has(name))).toEqual([]);
  expect(start.now).toBe(true);
  expect(made).toBeLessThanOrEqual(5);
  expect(live.size).toBe(0);
  layers.dispose();
});

it("goes back to workers after a drop that only kept their script from loading", async () => {
  const Working = Worker as unknown as new () => { onerror: ((e: unknown) => void) | null; postMessage(job: LayerJob): void };
  vi.stubGlobal("Worker", class extends Working {
    private readonly blocked = made <= 4;
    postMessage(job: LayerJob): void { if (this.blocked) setTimeout(() => this.onerror?.({ message: "" }), 1); else super.postMessage(job); }
  });
  const layers = open(), loaded = heard(layers.load());
  await pass(2000);
  expect(loaded.now).toEqual([]);
  expect(asked).toHaveLength(ALL.length);
  expect(line.page).toBeLessThan(10);
  expect(live.size).toBe(0);
  layers.dispose();
});

it("does not wait for a worker that failed between two close-ups", async () => {
  const layers = new PhotoLayers(renderer, { size: 1024, blocks: "bc7" }, undefined, { tiles: 2, cards: 1 });
  const first = heard(layers.fill("stone", 0).then(() => "there"));
  await pass(50);
  expect(first.now).toBe("there");
  ([...live][0] as { onerror(e: unknown): void }).onerror({ message: "" });
  expect(live.size).toBe(0);
  const second = heard(layers.fill("dirt", 1).then(() => "there"));
  await pass(50);
  expect(second.now).toBe("there");
  layers.dispose();
  expect(live.size).toBe(0);
});

it("replaces a dead worker for a close-up once, within the same eight seconds, and never unpacks one on the page", async () => {
  const layers = new PhotoLayers(renderer, { size: 1024, blocks: "bc7" }, undefined, { tiles: 2, cards: 1 });
  fate = (_, nth) => nth === 1 ? "die" : "come";
  const first = layers.fill("stone", 0);
  await pass(50);
  await expect(first).resolves.toBeUndefined();
  expect([made, live.size]).toEqual([2, 1]);
  layers.idle();
  expect(live.size).toBe(0);
  fate = () => "die";
  const second = layers.fill("dirt", 1).catch((error: Error) => error.message);
  await pass(50);
  expect(await second).toBe("the photo worker ended");
  fate = (_, nth) => nth === 1 ? "die" : "hang";
  const third = heard(layers.fill("sand", 1).catch((error: Error) => error.message));
  await pass(7900);
  expect(third).toEqual({});
  await pass(200);
  expect(third.now).toBe("photo load timed out");
  expect(line.page).toBe(0);
  expect(live.size).toBe(0);
  layers.dispose();
});
