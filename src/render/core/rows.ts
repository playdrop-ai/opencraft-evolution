/**
 * A WebGPU read uses a 256-byte row stride, but the last row can end right
 * after its last pixel. Dividing the buffer size by height gives the wrong
 * offset for every row after the first at most dynamic resolutions.
 */
export function rgbaStride(data: Uint8Array | Uint16Array, width: number, height: number): number {
  const row = width * 4;
  if (data.length === row * height) return row;
  const unit = 256 / data.BYTES_PER_ELEMENT;
  const stride = Math.ceil(row / unit) * unit;
  if (data.length < (height - 1) * stride + row || data.length > height * stride) throw new RangeError("Unexpected RGBA read size");
  return stride;
}

/** Tightly packed RGBA pixels, top row first. WebGL 2 reads from the bottom up. */
export function pictureRows(data: Uint8Array, width: number, height: number, bottomUp: boolean): Uint8Array {
  const stride = rgbaStride(data, width, height), row = width * 4;
  if (!bottomUp && stride === row) return data;
  const out = new Uint8Array(height * row);
  for (let y = 0; y < height; y++) out.set(data.subarray(y * stride, y * stride + row), (bottomUp ? height - 1 - y : y) * row);
  return out;
}
