/** Paints item pictures away from the page: one key and look in, one image address out. */
import { forgetPatches, renderIcon } from "./icons-paint";
import type { IconAnswer, IconOrder } from "./icons-studio";

/** Base64 of any length; a call takes only so many arguments at a time. */
export function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x2000) text += String.fromCharCode(...bytes.subarray(i, i + 0x2000));
  return btoa(text);
}
async function paint({ id, key, style, size, last }: IconOrder): Promise<void> {
  try {
    const pixels = renderIcon(key, style, size) as Uint8ClampedArray<ArrayBuffer>;
    let answer: IconAnswer = { id, pixels };
    // An address made here costs the page nothing. Where a worker cannot draw, the page turns the pixels into one.
    if (typeof OffscreenCanvas !== "undefined" && typeof OffscreenCanvas.prototype.convertToBlob === "function") {
      try {
        const c = new OffscreenCanvas(size, size), ctx = c.getContext("2d");
        if (ctx) {
          ctx.putImageData(new ImageData(pixels, size, size), 0, 0);
          answer = { id, url: `data:image/png;base64,${toBase64(new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer()))}` };
        }
      } catch { /* the pixels will do */ }
    }
    self.postMessage(answer, answer.pixels ? { transfer: [answer.pixels.buffer] } : undefined);
  } catch (e) { self.postMessage({ id, error: String(e) } satisfies IconAnswer); }
  // Painted block sides are kept from one picture to the next, but not while nobody waits for one.
  if (last) forgetPatches();
}
self.onmessage = (e: MessageEvent<IconOrder>) => void paint(e.data);
