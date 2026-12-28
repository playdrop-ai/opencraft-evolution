/** Three-dimensional noise shared between the browser and the sky worker. */
export const EDGE = 64;
export const BILL_BYTES = EDGE ** 3 * 2;

/** Nearness to the closest of scattered points, 1 on one, for a cube of `size` points with `n` cells along each side. Tiles. */
function cells(n: number, size: number, salt: number): Float32Array {
  const seeds = new Float32Array(n * n * n * 3), out = new Float32Array(size ** 3), step = n / size;
  for (let i = 0; i < seeds.length; i++) { let h = Math.imul(i + 1, 0x27d4eb2d) ^ Math.imul(salt + 1, 0x165667b1); h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35); h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f); seeds[i] = ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  const wrap = (v: number): number => (v < 0 ? v + n : v >= n ? v - n : v), turn = [0, -1, 1];
  // Least square of the way from a place inside a cell to the cell before, itself and the cell after.
  const gap = (f: number, a: number): number => (a === 0 ? 0 : a < 0 ? f * f : (1 - f) * (1 - f));
  for (let z = 0, at = 0; z < size; z++) {
    const pz = (z + 0.5) * step, k = Math.floor(pz), fz = pz - k;
    for (let y = 0; y < size; y++) {
      const py = (y + 0.5) * step, j = Math.floor(py), fy = py - j;
      for (let x = 0; x < size; x++, at++) {
        const px = (x + 0.5) * step, i = Math.floor(px), fx = px - i; let best = 1;
        for (const c of turn) { const gz = gap(fz, c); if (gz >= best) continue; const w = wrap(k + c) * n;
          for (const b of turn) { const gy = gz + gap(fy, b); if (gy >= best) continue; const v = (w + wrap(j + b)) * n;
            for (const a of turn) { if (gy + gap(fx, a) >= best) continue;
              const s = (v + wrap(i + a)) * 3, dx = a + seeds[s] - fx, dy = b + seeds[s + 1] - fy, dz = c + seeds[s + 2] - fz, d = dx * dx + dy * dy + dz * dz; if (d < best) best = d; } } }
        out[at] = 1 - Math.sqrt(best);
      }
    }
  }
  return out;
}

/** Red stores large billows, green small ones. Sample the broader shapes
 * on a coarser grid and interpolate. All three axes tile. */
export function cloudData(): Uint8Array<ArrayBuffer> {
  const size = EDGE;
  const four = cells(4, 16, 1), nine = cells(9, 32, 2), eight = cells(8, 32, 3), small = cells(16, 64, 4), data = new Uint8Array(size ** 3 * 2), sums = [new Float32Array(size ** 3), new Float32Array(size ** 3)];
  const read = (from: Float32Array, n: number, x: number, y: number, z: number): number => {
    const k = n / size, p = (x + 0.5) * k - 0.5, q = (y + 0.5) * k - 0.5, r = (z + 0.5) * k - 0.5, i = Math.floor(p), j = Math.floor(q), l = Math.floor(r), a = p - i, b = q - j, c = r - l, m = n - 1;
    const v = (dx: number, dy: number, dz: number): number => from[(((l + dz) & m) * n + ((j + dy) & m)) * n + ((i + dx) & m)], row = (dy: number, dz: number): number => v(0, dy, dz) * (1 - a) + v(1, dy, dz) * a;
    return (row(0, 0) * (1 - b) + row(1, 0) * b) * (1 - c) + (row(0, 1) * (1 - b) + row(1, 1) * b) * c;
  };
  for (let z = 0, at = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++, at++) {
    const fine = small[at], other = small[((((z + 29) & 63) * size + ((y + 11) & 63)) * size) + ((x + 41) & 63)];
    sums[0][at] = read(four, 16, x, y, z) * 0.56 + read(nine, 32, x, y, z) * 0.3 + fine * 0.14; sums[1][at] = read(eight, 32, x, y, z) * 0.55 + other * 0.45;
  }
  sums.forEach((sum, channel) => { let low = 9, high = -9; for (const v of sum) { if (v < low) low = v; if (v > high) high = v; } for (let i = 0; i < sum.length; i++) data[i * 2 + channel] = Math.round(((sum[i] - low) / (high - low)) * 255); });
  return data;
}
