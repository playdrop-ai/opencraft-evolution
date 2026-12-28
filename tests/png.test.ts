import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
// @ts-expect-error a plain script without types
import { decode, repack } from "../tools/png.mjs";

/** A picture as a careless program writes it: no prediction, no packing. */
function plain(width: number, height: number, alpha: (i: number) => number): { png: Buffer; pixels: Buffer } {
  const pixels = Buffer.alloc(width * height * 4), raw = Buffer.alloc((width * 4 + 1) * height);
  for (let i = 0; i < width * height; i++) pixels.set([(i * 7) & 255, (i >> 3) & 255, (i * i) & 255, alpha(i)], i * 4);
  for (let y = 0; y < height; y++) pixels.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  const chunk = (type: string, data: Buffer) => { const b = Buffer.alloc(data.length + 12); b.writeUInt32BE(data.length, 0); b.write(type, 4, "latin1"); data.copy(b, 8); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 6;
  return { png: Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw, { level: 0 })), chunk("IEND", Buffer.alloc(0))]), pixels };
}

describe("packing a picture without loss", () => {
  it("keeps every pixel, and transparency where there is some", () => {
    const { png, pixels } = plain(37, 23, (i) => i & 255), small = repack(png), back = decode(small);
    expect(small.length).toBeLessThan(png.length);
    expect(back.channels).toBe(4); expect(back.pixels.equals(pixels)).toBe(true);
  });
  it("drops an alpha channel nobody needs, and leaves a tight picture alone", () => {
    const { png, pixels } = plain(64, 16, () => 255), small = repack(png), back = decode(small);
    expect(back.channels).toBe(3);
    for (let i = 0; i < 64 * 16; i++) expect(back.pixels.subarray(i * 3, i * 3 + 3).equals(pixels.subarray(i * 4, i * 4 + 3))).toBe(true);
    expect(repack(small)).toBe(small);
  });
  it("says so when a picture is of another kind", () => { expect(() => decode(Buffer.from("hello, not a picture"))).toThrow("Not a PNG"); });
});
