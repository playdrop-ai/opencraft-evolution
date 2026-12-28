import { afterEach, expect, it, vi } from "vitest";
import type { WebGPURenderer } from "three/webgpu";
import { NearPhotos } from "../../src/render/styles/real/near-photos";
import { TILE_NAMES } from "../../src/render/styles/real/photo-layers";
import { CARDS, TILES } from "../../src/render/styles/real/stuff-table";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function scene() {
  vi.useFakeTimers();
  const sent = vi.fn(), ended = vi.fn();
  const messages: (() => void)[] = [];
  vi.stubGlobal("document", { baseURI: "https://example.com/game/" });
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => setTimeout(fn, 1));
  vi.stubGlobal("OffscreenCanvas", class {});
  vi.stubGlobal("Worker", class {
    terminate = ended;
    onmessage: ((event: unknown) => void) | null = null;
    postMessage({ id }: { id: number }) {
      sent();
      const levels = Array.from({ length: 11 }, (_, i) => Uint8Array.of(i));
      messages.push(() => this.onmessage?.({ data: { id, colour: levels, surface: levels } }));
    }
  });
  const writeTexture = vi.fn();
  const backend = { isWebGPUBackend: true, get: () => ({ texture: {} }), device: { queue: { writeTexture } } };
  const pool = new NearPhotos({ initTexture: vi.fn(), backend } as unknown as WebGPURenderer, { blocks: "bc7" });
  pool.fit(true, 0); pool.fit(true, 1900);
  return { pool, messages, sent, ended, writeTexture, slots: pool.lookup.array as number[] };
}

it("publishes a tile and a plant only after both maps arrive, then frees the idle worker", async () => {
  const { pool, messages, sent, ended, writeTexture, slots } = scene();
  try {
    pool.tend(["stone", "fern"]); pool.tend(["fern"]);
    expect(sent).toHaveBeenCalledOnce();
    expect(slots[TILES.stone.layer]).toBe(-1);
    messages.shift()!();
    await vi.advanceTimersByTimeAsync(5);
    expect(writeTexture).toHaveBeenCalledTimes(22);
    expect(slots[TILES.stone.layer]).toBe(0);
    pool.tend(["stone", "fern"]);
    messages.shift()!();
    await vi.advanceTimersByTimeAsync(5);
    expect(slots[TILE_NAMES.length + CARDS.fern.layer]).toBe(0);
    expect(slots[TILES.stone.layer]).toBe(0);
    expect(writeTexture).toHaveBeenCalledTimes(44);
    pool.tend([], 3100);
    expect(ended).toHaveBeenCalled();
  } finally { pool.dispose(); }
});

it("does not churn through a full pool when pacing back and forth", async () => {
  const { pool, messages, sent, slots } = scene();
  try {
    const forest = ["oak_leaves", "birch_leaves", "spruce_leaves"] as const;
    const clearing = ["oak_leaves", "birch_leaves", "fern"] as const;
    for (let i = 0; i < 3; i++) {
      pool.tend(forest);
      messages.shift()!();
      await vi.advanceTimersByTimeAsync(5);
    }
    for (let n = 0; n < 4; n++) {
      pool.tend(forest); await vi.advanceTimersByTimeAsync(300);
      pool.tend(clearing); await vi.advanceTimersByTimeAsync(300);
    }
    expect(sent).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(950);
    pool.tend(clearing);
    expect(sent).toHaveBeenCalledTimes(4);
    messages.shift()!();
    await vi.advanceTimersByTimeAsync(5);
    expect(slots[TILE_NAMES.length + CARDS.spruce_leaves.layer]).toBe(-1);
    expect(slots[TILE_NAMES.length + CARDS.fern.layer]).toBe(2);
  } finally { pool.dispose(); }
});

it.each(["timeout", "partial upload"])("only retires the old pair if storage could have changed (%s)", async (failure) => {
  const { pool, messages, sent, writeTexture, slots } = scene();
  try {
    const trees = ["oak_leaves", "birch_leaves", "spruce_leaves"] as const;
    for (let i = 0; i < 3; i++) {
      pool.tend(trees); messages.shift()!(); await vi.advanceTimersByTimeAsync(5);
    }
    await vi.advanceTimersByTimeAsync(1000);
    pool.tend(["oak_leaves", "birch_leaves", "fern"]);
    expect(sent).toHaveBeenCalledTimes(4);
    if (failure === "partial upload") {
      writeTexture.mockImplementationOnce(() => {}).mockImplementationOnce(() => { throw new Error("device lost"); });
      messages.shift()!();
    }
    await vi.advanceTimersByTimeAsync(8010);
    expect(slots[TILE_NAMES.length + CARDS.fern.layer]).toBe(-1);
    expect(slots[TILE_NAMES.length + CARDS.spruce_leaves.layer]).toBe(failure === "timeout" ? 2 : -1);
    pool.tend(trees);
    expect(sent).toHaveBeenCalledTimes(failure === "timeout" ? 4 : 5);
  } finally { pool.dispose(); }
});

it("abandons a stalled decode, keeps the base and retries after a delay", async () => {
  const { pool, messages, sent, ended, slots } = scene();
  try {
    pool.tend(["stone"]);
    await vi.advanceTimersByTimeAsync(8010);
    expect(ended).toHaveBeenCalled();
    pool.tend(["stone"]);
    expect(sent).toHaveBeenCalledOnce();
    messages.shift()!();
    expect(slots[TILES.stone.layer]).toBe(-1);
    await vi.advanceTimersByTimeAsync(23000);
    pool.tend(["stone"]);
    expect(sent).toHaveBeenCalledTimes(2);
    messages.shift()!();
    await vi.advanceTimersByTimeAsync(5);
    expect(slots[TILES.stone.layer]).toBe(0);
  } finally { pool.dispose(); }
});

it("ignores a result from a prior visit and skips high detail requests while offline", async () => {
  const { pool, messages, sent, slots, writeTexture } = scene();
  try {
    pool.tend(["stone"]);
    pool.trim();
    messages.shift()!();
    await vi.advanceTimersByTimeAsync(10);
    expect(writeTexture).not.toHaveBeenCalled();
    expect(slots.every((slot) => slot === -1)).toBe(true);
    vi.stubGlobal("navigator", { onLine: false });
    pool.fit(true, 3000); pool.fit(true, 6000);
    expect(pool.full).toBe(false);
    vi.stubGlobal("navigator", { onLine: true });
    pool.fit(true, 6100); pool.fit(true, 9000);
    expect(pool.full).toBe(true);
    vi.stubGlobal("navigator", { onLine: false });
    pool.tend(["stone"]);
    expect(sent).toHaveBeenCalledOnce();
  } finally { pool.dispose(); }
});
