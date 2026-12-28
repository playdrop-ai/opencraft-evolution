import { describe, expect, it, vi } from "vitest";
import { buildSync } from "esbuild";
import { BLOCK } from "../src/content/blocks";
import { World, WorldClient, prepareWorldWorker, fromBase64, toBase64, encodeEdits, decodeEdits, EditStore, GENERATOR_VERSION, OtherLandError, type WorldRegionMesh } from "../src/world";
import { CELLS, keyOf } from "../src/world/chunks";
import { Hash64, Rng } from "../src/world/hash";
import type { SiteHint, WorldPort } from "../src/sim/world-port";
// @ts-ignore Node's own types are not part of this project.
import { Worker as Thread } from "node:worker_threads";

/** Compiles only while both worlds fit the door the simulation expects. */
export const asPort = (w: WorldClient | World): { port: WorldPort; sites: readonly SiteHint[] } => ({ port: w, sites: w.waylamps });

const settled = () => new Promise((r) => setTimeout(r, 0));
async function until(done: () => boolean, what: string): Promise<void> {
  for (const end = performance.now() + 60_000; !done();) { if (performance.now() > end) throw new Error(`Timed out: ${what}`); await settled(); }
}

describe("loading the first terrain worker before choosing a world", () => {
  const fake = () => ({ onerror: null, terminate: vi.fn(), postMessage: vi.fn() }) as unknown as Worker;

  it("waits for a seed, serves one world and leaves the next world its own worker", () => {
    const first = fake(), next = fake(), make = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(next);
    const ready = prepareWorldWorker(make)!;
    expect(first.postMessage).not.toHaveBeenCalled();
    const a = new WorldClient(7, { worker: ready.take });
    const b = new WorldClient(9, { worker: ready.take });
    expect(make).toHaveBeenCalledTimes(2);
    expect(first.postMessage).toHaveBeenCalledWith({ t: "start", seed: 7, edits: null });
    expect(next.postMessage).toHaveBeenCalledWith({ t: "start", seed: 9, edits: null });
    ready.dispose();
    expect(first.terminate).not.toHaveBeenCalled();
    a.dispose(); b.dispose();
    expect(first.terminate).toHaveBeenCalledTimes(1);
    expect(next.terminate).toHaveBeenCalledTimes(1);
  });

  it("drops a worker that failed to load before use, keeping the normal same-thread fallback", () => {
    const failed = fake(), make = vi.fn().mockReturnValueOnce(failed).mockImplementation(() => { throw new Error("blocked"); });
    const ready = prepareWorldWorker(make)!;
    failed.onerror?.({} as ErrorEvent);
    expect(failed.terminate).toHaveBeenCalledTimes(1);
    const w = new WorldClient(7, { worker: ready.take });
    expect(w.fallback).toBe("blocked");
    w.dispose();
    expect(prepareWorldWorker(make)).toBeUndefined();
  });

  it("releases an unused worker once when the renderer cannot start", () => {
    const worker = fake(), ready = prepareWorldWorker(() => worker)!;
    ready.dispose(); ready.dispose();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(worker.postMessage).not.toHaveBeenCalled();
  });
});

/** The real worker file, bundled as Vite would, on a real thread behind the browser's Worker interface. */
function realWorker(): Worker {
  const code = buildSync({ entryPoints: ["src/world/world.worker.ts"], bundle: true, format: "cjs", write: false, platform: "browser" }).outputFiles[0].text;
  const shim = `const { parentPort } = require("node:worker_threads");
    globalThis.postMessage = (m, t) => parentPort.postMessage(m, t);
    parentPort.on("message", (data) => globalThis.onmessage({ data }));\n`;
  const thread = new Thread(shim + code, { eval: true });
  const w = { onmessage: null, onerror: null, postMessage: (m: unknown) => thread.postMessage(m), terminate: () => void thread.terminate() } as unknown as Worker;
  thread.on("message", (data: unknown) => w.onmessage?.({ data } as MessageEvent));
  thread.on("error", (e: Error) => w.onerror?.({ message: e.message } as ErrorEvent));
  return w;
}

/** A client plus the newest mesh of every region it holds. */
function watch(client: WorldClient) {
  const regions = new Map<string, WorldRegionMesh>();
  let arrivals = 0;
  client.onRegion((m) => { regions.set(`${m.rx},${m.rz}`, m); arrivals++; });
  client.onRegionGone((rx, rz) => regions.delete(`${rx},${rz}`));
  const loaded = () => until(() => client.progress.total > 0 && client.progress.done >= client.progress.total, "streaming");
  /** One line per region, plus the blocks and light the main thread can read. */
  const picture = () => {
    const lines = [...regions.keys()].sort().map((k) => {
      const m = regions.get(k)!, h = new Hash64();
      for (const b of [m.opaque, m.cutout, m.glass, m.liquid]) h.add(b.surfaceIndex).addAll(b.data).addAll(b.index);
      for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) for (let y = 0; y < 128; y += 1) { h.add(client.get(m.rx * 32 + x, y, m.rz * 32 + z)); h.add(client.light(m.rx * 32 + x, y, m.rz * 32 + z)); }
      return `${k} ${h}`;
    });
    return lines;
  };
  return { client, regions, loaded, picture, get arrivals() { return arrivals; } };
}
const edits = (client: WorldClient): void => {
  const rng = new Rng(77);
  for (let i = 0; i < 120; i++) {
    const x = rng.int(-30, 30), z = rng.int(-30, 30), y = client.top(x, z) + rng.int(0, 1);
    client.setBlock(x, y, z, [0, BLOCK.lantern, BLOCK.glass, BLOCK.oak_stairs, BLOCK.sandstone][rng.int(0, 4)]);
  }
};
/** Waits until the world thread has answered every edit: no mesh for a while. */
async function quiet(w: { arrivals: number }): Promise<void> {
  for (let last = -1, calm = 0; calm < 12;) { await new Promise((r) => setTimeout(r, 12)); calm = w.arrivals === last ? calm + 1 : 0; last = w.arrivals; }
}

describe("streaming client", () => {
  it("shows the same world through the worker and on one thread, before and after edits", async () => {
    const a = watch(new WorldClient(7, { worker: realWorker })), b = watch(new WorldClient(7, { worker: false, slice: 20 }));
    for (const w of [a, b]) w.client.stream(0.5, 0.5, 70);
    await Promise.all([a.loaded(), b.loaded()]);
    expect(a.client.fallback).toBeNull();
    expect(b.client.fallback).not.toBeNull();
    expect(a.regions.size).toBeGreaterThan(15);
    expect(a.picture()).toEqual(b.picture());

    for (const w of [a, b]) edits(w.client);
    expect(a.client.hash()).toBe(b.client.hash());
    await Promise.all([quiet(a), quiet(b)]);
    expect(a.picture()).toEqual(b.picture());

    // And both equal a world built in one go with those edits.
    const w = new World(7);
    w.importEdits(a.client.exportEdits());
    const fresh = w.meshRegion(0, 0), live = a.regions.get("0,0")!;
    expect(new Hash64().addAll(live.opaque.data).addAll(live.opaque.index).toString()).toBe(new Hash64().addAll(fresh.opaque.data).addAll(fresh.opaque.index).toString());
    expect(w.hash()).toBe(a.client.hash());
    a.client.dispose(); b.client.dispose();
  }, 300_000);

  it("loads nearest regions first, drops far ones and keeps edits made there", async () => {
    const w = watch(new WorldClient(5, { worker: false, slice: 20 })), order: string[] = [];
    w.client.onRegion((m) => order.push(`${m.rx},${m.rz}`));
    w.client.stream(16, 16, 60);
    await w.client.ready(16, 16, 4);
    expect(order[0]).toBe("0,0");
    await w.loaded();
    const y = w.client.top(16, 16);
    expect(w.client.setBlock(16, y + 1, 16, BLOCK.sandstone)).toBe(true);
    expect(w.client.get(16, y + 1, 16)).toBe(BLOCK.sandstone);           // visible at once
    expect(w.client.top(16, 16)).toBe(y + 1);
    w.client.stream(900, 16, 60); await w.loaded();
    expect(w.client.isLoaded(16, 16)).toBe(false);
    expect(w.client.setBlock(16, y + 1, 16, 0)).toBe(false);
    expect(w.regions.has("0,0")).toBe(false);
    w.client.stream(16, 16, 60); await w.client.ready(16, 16, 8);
    expect(w.client.get(16, y + 1, 16)).toBe(BLOCK.sandstone);
    w.client.dispose();
  }, 300_000);

  it("carries on by itself when the worker fails", async () => {
    let broken: Worker | null = null;
    const w = watch(new WorldClient(5, { slice: 20, worker: () => (broken = { postMessage() {}, terminate() {} } as unknown as Worker) }));
    w.client.stream(0, 0, 20);
    broken!.onerror!({ message: "script blocked" } as ErrorEvent);
    await w.client.ready(0, 0, 10);
    expect(w.client.fallback).toBe("script blocked");
    expect(w.regions.size).toBeGreaterThan(0);
    w.client.dispose();
  }, 300_000);
});

describe("saved edits", () => {
  it("round-trips through bytes and base64, and stays small", () => {
    const w = new World(13), y = 100;
    w.load(0, 0, 4);
    // A 30 x 30 x 6 house and a scattering of lamps.
    for (let z = -15; z < 15; z++) for (let x = -15; x < 15; x++) for (let h = 0; h < 6; h++) if (h === 0 || h === 5 || Math.abs(x + 0.5) > 14 || Math.abs(z + 0.5) > 14) w.setBlock(x, y + h, z, BLOCK.bricks);
    for (let i = 0; i < 40; i++) w.setBlock(-60 + i * 3, y, 40, BLOCK.lantern | ((i & 3) << 10));
    const bytes = w.exportEdits(), text = w.exportEditsText();
    expect(w.edits.size).toBe(2 * 900 + 4 * 116 + 40);
    expect(bytes.length).toBeLessThan(w.edits.size);  // under a byte per block, origins included
    expect(fromBase64(text)).toEqual(bytes);
    const copy = new World(13);
    expect(copy.importEdits(JSON.parse(JSON.stringify({ text })).text)).toBe(w.edits.size);
    expect(copy.hash()).toBe(w.hash());
    expect(copy.exportEdits()).toEqual(bytes);
    expect(copy.contentHash(0, 0, 1)).toBe(w.contentHash(0, 0, 1));
  });

  it("forgets an edit that is undone, also after a reload", () => {
    const w = new World(13), clean = w.hash();
    w.load(0, 0, 1);
    const y = w.top(2, 2), was = w.get(2, y, 2);
    w.setBlock(2, y, 2, BLOCK.thatch);
    expect(w.hash()).not.toBe(clean);
    const back = new World(13);
    back.importEdits(w.exportEdits());
    back.load(0, 0, 1);
    back.setBlock(2, y, 2, was);
    expect(back.hash()).toBe(clean);
    expect(back.edits.size).toBe(0);
    w.setBlock(2, y, 2, was);
    expect(w.hash()).toBe(clean);
  });

  it("does not depend on the order edits were made in", () => {
    const a = new World(1), b = new World(1), cells = [[1, 100, 1], [-20, 90, 4], [3, 101, 1], [17, 100, 30]];
    for (const w of [a, b]) w.load(0, 0, 3);
    cells.forEach(([x, y, z]) => a.setBlock(x, y, z, BLOCK.crafting_table));
    cells.reverse().forEach(([x, y, z]) => b.setBlock(x, y, z, BLOCK.crafting_table));
    expect(b.hash()).toBe(a.hash());
    expect(b.exportEdits()).toEqual(a.exportEdits());
  });

  it("refuses a list that holds more cells than it may, before unfolding it", () => {
    // A few bytes can stand for a whole chunk, so a small file may claim thousands of millions of cells.
    const claim = (chunks: number, runs: number[][], step = 1) => {
      const n = (v: number): number[] => (v > 127 ? [(v & 127) | 128, ...n(v >>> 7)] : [v]);
      return new Uint8Array([79, 69, 1, 1, 26, 1, BLOCK.stone_bricks, ...n(chunks), ...Array.from({ length: chunks }, () => [step * 2, 0, ...n(runs.length), ...runs.flatMap((r) => r.flatMap(n))]).flat()]);
    };
    const full = [[0, CELLS - 1, 0]], bomb = claim(4000, full);
    expect(bomb.length).toBeLessThan(40_000);
    const from = performance.now();
    expect(() => decodeEdits(bomb, 150_000)).toThrow("too many");
    expect(performance.now() - from).toBeLessThan(500);
    expect(decodeEdits(claim(2, full), 2 * CELLS).cells.length).toBe(2 * CELLS);
    expect(() => decodeEdits(claim(2, full), 2 * CELLS - 1)).toThrow("too many");
    // Blocks this version does not know are skipped, but they count: reading them takes time as well.
    expect(() => decodeEdits(claim(1, [[0, 9, 0]]).map((b, i) => (i === 6 ? 127 : b)), 9)).toThrow("too many");
    expect(() => decodeEdits(claim(200, [], 0), 100)).toThrow("too many");
    expect(() => decodeEdits(claim(2, [[0, 0, 0]], 0))).toThrow("twice");
    expect(() => decodeEdits(claim(1, []))).toThrow("broken");
  });

  it("keeps a world from older or newer land closed, and never writes this land's number over the old one", () => {
    // A house of version 2: on another land it would stand in the ground or in the air.
    const house = new EditStore(), seed = 77;
    for (let i = 0; i < 40; i++) house.addUnseen(keyOf(i >> 4, 0), (70 << 8) | (i & 15), BLOCK.stone_bricks);
    for (const gen of [GENERATOR_VERSION - 1, GENERATOR_VERSION + 1]) {
      const old = encodeEdits(house, seed, gen), text = toBase64(old);
      for (const make of [() => { const w = new World(seed); return { w, take: () => w.importEdits(text) }; }, () => { const w = new WorldClient(seed, { worker: false }); return { w, take: () => w.importEdits(old) }; }]) {
        const { w, take } = make(), clean = w.hash();
        let error: unknown; try { take(); } catch (e) { error = e; }
        expect(error).toBeInstanceOf(OtherLandError); expect(error).toMatchObject({ generator: gen, now: GENERATOR_VERSION });
        // Nothing of it came in, so the next save cannot carry the old house under the new number either.
        expect(w.hash()).toBe(clean); expect(decodeEdits(w.exportEdits()).cells).toEqual([]);
        if (w instanceof WorldClient) w.dispose();
      }
      expect(() => new WorldClient(seed, { worker: false, edits: text })).toThrow(OtherLandError);
      expect(decodeEdits(old).generator).toBe(gen);
    }
    // Where nothing was ever built any land will do, and edits of this land come in as always.
    const w = new World(seed);
    expect(w.importEdits(encodeEdits(new EditStore(), seed, 1))).toBe(0); expect(w.importEdits(encodeEdits(house, seed, GENERATOR_VERSION))).toBe(40);
    expect(decodeEdits(w.exportEdits())).toMatchObject({ generator: GENERATOR_VERSION });
  });

  it("refuses damaged data, unknown formats and other seeds without changing the world", () => {
    const w = new World(2);
    w.load(0, 0, 1);
    for (let i = 0; i < 9; i++) w.setBlock(i, 100, 0, BLOCK.dirt);
    const good = w.exportEdits(), other = new World(3), clean = other.hash();
    expect(() => other.importEdits(good)).toThrow(/another seed/);
    for (let cut = 0; cut < good.length; cut++) expect(() => decodeEdits(good.slice(0, cut)), `cut at ${cut}`).toThrow();
    expect(() => decodeEdits(new Uint8Array([...good, 1]))).toThrow(/extra/);
    expect(() => fromBase64("not base64!")).toThrow(/base64/);
    expect(() => decodeEdits(Uint8Array.from(good, (v, i) => (i === 2 ? 9 : v)))).toThrow(/format 9/);
    expect(other.hash()).toBe(clean);
    expect(decodeEdits(encodeEdits(new EditStore(), -5, 1))).toEqual({ seed: -5, generator: 1, cells: [] });
    for (let n = 0; n < 20; n++) { const b = Uint8Array.from({ length: n }, (_, i) => (i * 73) & 255); expect(fromBase64(toBase64(b))).toEqual(b); }
  });
});
