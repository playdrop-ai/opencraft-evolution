import { afterEach, expect, it, vi } from "vitest";
import * as THREE from "three/webgpu";
import { Closeness, Pictures } from "../../src/actors/pictures";
import { packMap, rgba, smaller, type PackedMap } from "../../src/actors/picture-blocks";

it("keeps colour under the coverage mask and supplies opaque alpha to RGBX files", () => {
  const bgra = new Uint8Array([12, 30, 42, 0, 32, 87, 18, 128]);
  rgba(bgra, "BGRA"); expect([...bgra]).toEqual([42, 30, 12, 0, 18, 87, 32, 128]);
  rgba(bgra, "RGBX"); expect([...bgra]).toEqual([42, 30, 12, 255, 18, 87, 32, 255]);
  rgba(bgra, "BGRX"); expect([...bgra]).toEqual([12, 30, 42, 255, 32, 87, 18, 255]);
  expect(() => rgba(bgra, "I420A")).toThrow();
  expect(() => rgba(new Uint8Array([0, 0, 0, 0, 55, 42, 15, 98]), "BGRA")).toThrow(/straight alpha/);
});

it("averages pigment in linear light and the mask and surface channels as numbers", () => {
  const p = new Uint8Array([255, 0, 0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 255, 0, 255]);
  expect([...smaller(p, 2, true)]).toEqual([188, 188, 137, 128]);
  expect([...smaller(p, 2, false)]).toEqual([128, 128, 64, 128]);
  const square = new Uint8Array(64);
  for (let i = 0; i < 16; i++) square[4 * i] = i * 2;
  expect([...smaller(square, 4, false)].filter((_, i) => i % 4 === 0)).toEqual([5, 9, 21, 25]);
});

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function decoder(format: VideoPixelFormat, size = 256, padding = 0) {
  const release = vi.fn(), close = vi.fn();
  const copyTo = vi.fn(async (buffer: Uint8Array, _options: object) => {
    buffer.fill(255);
    return [{ stride: size * 4 + padding, offset: 0 }];
  });
  vi.stubGlobal("ImageDecoder", class {
    close = close;
    async decode() {
      return { image: { format, codedWidth: size, codedHeight: size, copyTo, close: release } };
    }
  });
  return { copyTo, release, close };
}

const file = { color: true, blob: new Blob([], { type: "image/webp" }) };

it.each(["astc", "bc7"] as const)("converts opaque planar pictures and packs every mip as %s", async (packing) => {
  const { copyTo, release, close } = decoder("I420");
  const maps = await packMap(file, packing);
  expect(copyTo.mock.calls[0][1]).toEqual({ format: "RGBA" });
  expect(maps.map((m) => m.width)).toEqual([256,128,64,32,16,8,4,2,1]);
  expect(maps.every((m) => m.width === m.height && m.data.length === Math.max(16, m.width ** 2))).toBe(true);
  expect(release).toHaveBeenCalledOnce(); expect(close).toHaveBeenCalledOnce();
});

it("keeps straight colour in native frames and releases both handles even on an unsupported layout", async () => {
  const rgba = decoder("RGBA");
  await packMap(file, "bc7");
  expect(rgba.copyTo.mock.calls[0][1]).toEqual({});
  for (const [format, size, padding] of [["I420A", 256, 0], ["RGBA", 300, 0], ["BGRA", 256, 8]] as const) {
    const { close, release } = decoder(format, size, padding);
    await expect(packMap(file, "astc")).rejects.toThrow();
    expect(release).toHaveBeenCalledOnce(); expect(close).toHaveBeenCalledOnce();
  }
});

async function fake(result: PackedMap[][] | null | "pending", side = 256) {
  const terminate = vi.fn(), start = vi.fn(), close = vi.fn();
  vi.stubGlobal("Worker", class {
    terminate = terminate;
    onmessage!: (e: { data: PackedMap[][] | null }) => void;
    postMessage() {
      start();
      const data = result;
      if (data !== "pending") queueMicrotask(() => this.onmessage({ data }));
    }
  });
  vi.stubGlobal("ImageDecoder", class {});
  vi.stubGlobal("createImageBitmap", async (_source: unknown, resize: ImageBitmapOptions) => ({
    width: resize.resizeWidth ?? side, height: resize.resizeHeight ?? side, close,
  }));
  const pictures = await Pictures.of([{ color: true, blob: new Blob([], { type: "image/webp" }) }]);
  return { pictures, start, terminate, close, respond: (value: PackedMap[][] | null) => { result = value; } };
}

it("packs whole textures once and reuses their smaller levels across switches", async () => {
  const maps = [2048, 1024, 512, 256].map((width) => ({ data: new Uint8Array(16), width, height: width }));
  const { pictures: p, terminate, start, close } = await fake([maps]);
  const changed = vi.fn();
  expect(start).not.toHaveBeenCalled();
  await p.turn(true, changed, "bc7");
  const first = p.textures[0], levels = first.mipmaps;
  expect(first).toBeInstanceOf(THREE.CompressedTexture); expect(first.colorSpace).toBe(THREE.SRGBColorSpace);
  expect(terminate).toHaveBeenCalledOnce(); expect(close).toHaveBeenCalledOnce();
  await p.turn(false, changed, "bc7");
  expect(first.version).toBe(0); expect(first.format).toBe(THREE.RGBAFormat); expect(first.mipmaps).toEqual([]);
  expect(p.textures[0]).toBeInstanceOf(THREE.CompressedTexture);
  expect(p.textures[0].mipmaps![0]).toBe(maps[2]);
  expect(close).toHaveBeenCalledOnce();
  await p.turn(true, changed, "bc7");
  expect(start).toHaveBeenCalledOnce();
  expect(p.textures[0]).not.toBe(first); expect(p.textures[0].mipmaps).toBe(levels);
  expect(changed).toHaveBeenCalledTimes(3); p.dispose();
});

it("can always show an ordinary bitmap when decoding fails or the backend lacks support", async () => {
  const { pictures: p, terminate, start } = await fake(null);
  await p.turn(true, vi.fn());
  expect(start).not.toHaveBeenCalled();
  await p.turn(false, vi.fn());
  await p.turn(true, vi.fn(), "astc");
  expect(p.textures[0].image).toMatchObject({ width: 256 }); expect(terminate).toHaveBeenCalledOnce();
  p.dispose();
});

it("stops a worker and ignores late results on disposal", async () => {
  const { pictures: p, terminate } = await fake("pending");
  const changed = vi.fn(), task = p.turn(true, changed, "bc7");
  p.dispose(); await task;
  expect(terminate).toHaveBeenCalledOnce(); expect(changed).not.toHaveBeenCalled();
});

it("fits uncompressed fallback maps into the same memory while keeping ordinary backends sharp", async () => {
  const { pictures: p } = await fake(null, 2048);
  expect(p.textures[0].image).toMatchObject({ width: 512 });
  await p.turn(true, vi.fn(), "bc7");
  expect(p.textures[0].image).toMatchObject({ width: 1024, height: 1024 });
  await p.turn(false, vi.fn());
  await p.turn(true, vi.fn());
  expect(p.textures[0].image).toMatchObject({ width: 2048, height: 2048 });
  p.dispose();
});

it("limits retries when the decoder cannot read the map", async () => {
  const { pictures: p, start } = await fake(null);
  for (let i = 0; i < 4; i++) {
    await p.turn(true, vi.fn(), "bc7");
    expect(p.textures[0]).not.toBeInstanceOf(THREE.CompressedTexture);
    await p.turn(false, vi.fn(), "bc7");
  }
  expect(start).toHaveBeenCalledTimes(2);
  p.dispose();
});

it.each(["late success", "second timeout", "decoder refusal"] as const)("recovers sharp first-person hands without walking away, %s", async (mode) => {
  vi.useFakeTimers();
  const { pictures: p, start, respond } = await fake(mode === "decoder refusal" ? null : "pending", 2048);
  const near = new Closeness(), changed = vi.fn();
  const frame = () => { near.near(p); near.tend([p], changed, "bc7"); };
  frame(); await vi.advanceTimersByTimeAsync(2501);
  const fallback = p.textures[0];
  expect(fallback.image).toMatchObject({ width: 1024 });
  if (mode === "late success") respond([[{ data: new Uint8Array(16), width: 2048, height: 2048 }]]);
  for (let i = 0; i < 239; i++) { frame(); await vi.advanceTimersByTimeAsync(1000 / 60); }
  expect(start).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(100);
  // Never spend time on an off-screen body, even during the five-second linger.
  near.tend([p], changed, "bc7");
  expect(start).toHaveBeenCalledOnce();
  frame(); await vi.advanceTimersByTimeAsync(5010);
  frame(); await vi.advanceTimersByTimeAsync(10_000); frame();
  expect(start).toHaveBeenCalledTimes(mode === "decoder refusal" ? 1 : 2);
  if (mode === "late success") {
    expect(p.textures[0]).toBeInstanceOf(THREE.CompressedTexture);
    expect(p.textures[0].mipmaps![0].width).toBe(2048);
    expect(changed).toHaveBeenCalledTimes(2);
  } else {
    expect(p.textures[0]).toBe(fallback);
    expect(changed).toHaveBeenCalledOnce();
  }
  p.dispose();
});

it("falls back on timeout, then retries once on the next close visit", async () => {
  vi.useFakeTimers();
  const { pictures: p, terminate, respond } = await fake("pending");
  const changed = vi.fn(), task = p.turn(true, changed, "bc7");
  await vi.advanceTimersByTimeAsync(2550); await task;
  expect(p.textures[0]).not.toBeInstanceOf(THREE.CompressedTexture);
  expect(terminate).toHaveBeenCalledOnce(); expect(changed).toHaveBeenCalledOnce();
  await p.turn(false, changed, "bc7");
  respond([[{ data: new Uint8Array(16), width: 4, height: 4 }]]);
  await p.turn(true, changed, "bc7");
  expect(terminate).toHaveBeenCalledTimes(2);
  expect(p.textures[0]).toBeInstanceOf(THREE.CompressedTexture); p.dispose();
});
