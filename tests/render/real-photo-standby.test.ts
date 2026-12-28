import { afterEach, expect, it, vi } from "vitest";
import type { WebGPURenderer } from "three/webgpu";
import { CARD_NAMES, TILE_NAMES } from "../../src/render/styles/real/photo-layers";
import { Stuff } from "../../src/render/styles/real/stuff";
import { makeLayer } from "../../src/render/styles/real/stuff-work";

vi.mock("../../src/render/styles/real/stuff-work", () => ({
  CARD_CUT: 0.4,
  makeLayer: vi.fn(async ({ id }: { id: number }) => {
    const chain = (base: number) => Array.from({ length: 11 }, (_, i) => Uint8Array.of(base + i));
    return { id, colour: chain(0), surface: chain(20) };
  }),
}));

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("can open every desktop photo at half size after two rests without making another request", async () => {
  vi.stubGlobal("document", { baseURI: "https://example.com/play/" });
  vi.stubGlobal("Worker", undefined);
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => queueMicrotask(fn));
  const initTexture = vi.fn(), writeTexture = vi.fn();
  const backend = { isWebGPUBackend: true, get: () => ({ texture: {} }), device: { queue: { writeTexture } } };
  const photos = new Stuff({ initTexture, backend } as unknown as WebGPURenderer, { size: 1024, blocks: "bc7" });
  const count = TILE_NAMES.length + CARD_NAMES.length;
  try {
    const loading = photos.load();
    photos.trim(); // The user switches away while the last plants are still loading.
    expect(await loading).toEqual([]);
    expect(writeTexture).toHaveBeenCalledTimes(count * 2 * 11);
    for (let i = 0; i < 2; i++) {
      photos.trim();
      expect(photos.bytes).toBe(0);
      expect(photos.size).toBe(512);
      expect(photos.texels.value).toBe(512 ** 2);
      expect(await photos.when(...CARD_NAMES, ...TILE_NAMES)).toBe(true);
      initTexture.mockClear(); writeTexture.mockClear();
      photos.fit(true, 5000 * i);
      photos.fit(true, 5000 * i + 1700);
      vi.stubGlobal("navigator", { onLine: false });
      photos.fit(true, 5000 * i + 2500);
      vi.stubGlobal("navigator", { onLine: true });
      expect(photos.bytes).toBeGreaterThan(0);
      expect(initTexture).toHaveBeenCalledTimes(4);
      expect(writeTexture).toHaveBeenCalledTimes(count * 2 * 10);
      expect(writeTexture.mock.calls[0][1][0]).toBe(1);        // the old colour mip 1 becomes mip 0
      expect(writeTexture.mock.calls[10][1][0]).toBe(21);      // and the same for the surface data
      expect(makeLayer).toHaveBeenCalledTimes(count);
    }
  } finally { photos.dispose(); }
});
