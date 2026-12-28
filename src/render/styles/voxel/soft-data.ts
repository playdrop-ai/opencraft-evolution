/** One tileable picture with two fields of soft hills, made on the CPU: red shapes the clouds, green the tone of the ground. */

export function buildField(size = 256): Uint8Array<ArrayBuffer> {
  const rnd = (x: number, y: number, s: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const even = (x: number, y: number, s: number) => { let h = (Math.imul(x + 1, 0x9e3779b1) + Math.imul(y + 1, 0x85ebca77) + Math.imul(s, 0xc2b2ae3d)) | 0; h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const layer = (dice: typeof rnd, x: number, y: number, cells: number) => {
    const fx = (x / size) * cells, fy = (y / size) * cells, ix = Math.floor(fx), iy = Math.floor(fy), tx = smooth(fx - ix), ty = smooth(fy - iy);
    const at = (a: number, b: number) => dice((ix + a) % cells, (iy + b) % cells, cells);
    return (at(0, 0) * (1 - tx) + at(1, 0) * tx) * (1 - ty) + (at(0, 1) * (1 - tx) + at(1, 1) * tx) * ty;
  };
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const hills = (dice: typeof rnd) => (layer(dice, x, y, 5) * 0.52 + layer(dice, x, y, 11) * 0.28 + layer(dice, x, y, 23) * 0.14 + layer(dice, x, y, 47) * 0.06) * 255;
    data.set([hills(rnd), hills(even), 0, 255], (y * size + x) * 4);
  }
  return data;
}
