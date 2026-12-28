import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { WebGPURenderer } from "three/webgpu";
import { texture } from "../../src/render/styles/real/tsl";
import { PhotoLayers } from "../../src/render/styles/real/photo-layers";
import { Stuff } from "../../src/render/styles/real/stuff";

beforeEach(() => {
  vi.stubGlobal("document", { baseURI: "https://example.com/play/" });
  vi.spyOn(PhotoLayers.prototype, "load").mockResolvedValue([]);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const make = (): Stuff => new Stuff({} as WebGPURenderer, { size: 512, blocks: "bc7" });

it("upgrades every live photo sampler only after the window settles and the replacements arrive", async () => {
  const photos = make();
  const held = [photos.colour, photos.surface, photos.cardColour, photos.cardSurface].map((source) => texture(source));
  const initial = held.map((node) => node.value);
  await photos.load();
  photos.fit(true, 0); photos.fit(true, 1200);
  expect(PhotoLayers.prototype.load).toHaveBeenCalledTimes(1);
  photos.fit(true, 1810);
  expect(photos.size).toBe(512);
  expect(held.every((node, i) => node.value === initial[i])).toBe(true);
  await vi.waitFor(() => expect(photos.size).toBe(1024));
  expect(held.every((node, i) => node.value !== initial[i] && node.value.image.width === 1024)).toBe(true);
  expect(photos.texels.value).toBe(1024 * 1024);
  photos.fit(false, 2020); photos.fit(false, 5000);
  await vi.waitFor(() => expect(photos.size).toBe(512));
  expect(held.every((node) => node.value.image.width === 512)).toBe(true);
  photos.dispose();
});

it("abandons a superseded request, and a missing layer keeps the last good maps without retrying every frame", async () => {
  const photos = make(), first = photos.colour.value, initialBytes = photos.bytes;
  await photos.load();
  let finish!: (missing: string[]) => void;
  vi.mocked(PhotoLayers.prototype.load).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  photos.fit(true, 1); photos.fit(true, 2000);
  expect(photos.bytes).toBeGreaterThan(initialBytes);
  photos.fit(false, 2001);
  finish([]);
  await Promise.resolve();
  expect(photos.bytes).toBe(initialBytes);
  vi.mocked(PhotoLayers.prototype.load).mockResolvedValueOnce(["oak_leaves"]);
  photos.fit(true, 3000); photos.fit(true, 5000);
  await vi.waitFor(() => expect(photos.bytes).toBe(initialBytes));
  photos.fit(true, 20_000);
  expect(photos.colour.value).toBe(first);
  expect(PhotoLayers.prototype.load).toHaveBeenCalledTimes(3);
  photos.dispose();
});
