import { expect, it } from "vitest";
import { pictureRows, rgbaStride } from "../../src/render/core/rows";

it("ignores padding on WebGPU rows, including an unpadded last row at a phone width", () => {
  for (const width of [1, 63, 64, 65, 393, 1080]) {
    const row = 4 * width, stride = Math.ceil(row / 256) * 256;
    const expected = Uint8Array.from({ length: row * 3 }, (_, i) => i % 251);
    for (const last of [row, stride]) {
      const raw = new Uint8Array(2 * stride + last).fill(255);
      for (let i = 0; i < 3; i++) raw.set(expected.subarray(i * row, (i + 1) * row), stride * i);
      expect(pictureRows(raw, width, 3, false)).toEqual(expected);
    }
  }
});

it("reverses WebGL rows and returns packed WebGPU rows as is", () => {
  const raw = Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8);
  expect(pictureRows(raw, 1, 2, true)).toEqual(Uint8Array.of(5, 6, 7, 8, 1, 2, 3, 4));
  expect(pictureRows(raw, 1, 2, false)).toBe(raw);
  expect(() => pictureRows(raw, 2, 2, false)).toThrow(RangeError);
});

it("measures light readings in half floats while aligning rows in bytes", () => {
  const row = 33 * 4, stride = 256;
  expect(rgbaStride(new Uint16Array(stride * 3 + row), 33, 4)).toBe(stride);
  expect(rgbaStride(new Uint16Array(row * 4), 33, 4)).toBe(row);
});
