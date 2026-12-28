import { afterEach, describe, expect, it, vi } from "vitest";
import { CameraRoll } from "../src/app/photo";
import { browserPage } from "../src/platform/page";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

function fixture() {
  const roll = new CameraRoll(), abort = new AbortController(), drawImage = vi.fn();
  const source = { width: 3840, height: 2160 } as HTMLCanvasElement;
  const buffer = { width: 0, height: 0, getContext: () => ({ drawImage }) };
  vi.stubGlobal("document", { createElement: () => buffer });
  let resolve!: (bitmap: ImageBitmap) => void;
  const ready = new Promise<ImageBitmap>((yes) => { resolve = yes; });
  vi.stubGlobal("createImageBitmap", () => ready);
  const bitmap = { close: vi.fn() } as unknown as ImageBitmap;
  const frame = (count: number) => { while (count-- > 0) roll.expose(source, "toon", false); };
  return { roll, abort, source, drawImage, frame, bitmap, reveal: () => resolve(bitmap) };
}

describe("postcards", () => {
  it("needs five matching settled frames and reads the display exactly once", async () => {
    const { roll, abort, source, drawImage, frame, bitmap, reveal } = fixture();
    const photo = roll.take("toon", abort.signal);
    frame(4); roll.expose(source, "pixel", false);
    frame(4); roll.expose(source, "toon", true);
    frame(4); expect(drawImage).not.toHaveBeenCalled();
    frame(24);
    expect(drawImage).toHaveBeenCalledExactlyOnceWith(source, 0, 0, 1600, 900);
    reveal(); expect(await photo).toBe(bitmap);
    abort.abort(); expect(bitmap.close).not.toHaveBeenCalled();
  });

  it("closes a late picture even after a new look has been requested", async () => {
    const { roll, abort, frame, bitmap, reveal } = fixture();
    const photo = roll.take("toon", abort.signal);
    frame(5);
    const next = roll.take("real", abort.signal);
    reveal();
    expect(await photo).toBeNull(); expect(bitmap.close).toHaveBeenCalledTimes(1);
    abort.abort();
    expect(await next).toBeNull();
    expect(await roll.take("real", abort.signal)).toBeNull();
  });

  it("allows a slow warmup but releases stalled copies, empty canvases and blocked drawing", async () => {
    vi.useFakeTimers();
    const { roll, abort, frame, source, drawImage } = fixture();
    const lost = roll.take("toon", abort.signal);
    await vi.advanceTimersByTimeAsync(45001);
    frame(5); expect(drawImage).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15001);
    expect(await lost).toBeNull();
    for (const width of [0, 960]) {
      source.width = width;
      drawImage.mockImplementation(() => { throw new Error("denied"); });
      const shot = roll.take("toon", abort.signal);
      frame(5); expect(await shot).toBeNull();
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("shares the link on its own if a browser refuses file queries, with no clipboard write on cancellation", async () => {
    const share = vi.fn(), writeText = vi.fn();
    const page = browserPage({ navigator: { share, clipboard: { writeText }, canShare: () => { throw new Error("blocked"); } } } as unknown as Window & typeof globalThis);
    const data = { text: "Explore", url: "https://game.test", image: new Blob(["jpeg"], { type: "image/jpeg" }) };
    expect(await page.share(data)).toBe("shared");
    expect(share).toHaveBeenCalledExactlyOnceWith({ text: data.text, url: data.url });
    share.mockRejectedValueOnce(new DOMException("", "AbortError"));
    expect(await page.share(data)).toBe("cancelled");
    expect(writeText).not.toHaveBeenCalled();
  });
});
