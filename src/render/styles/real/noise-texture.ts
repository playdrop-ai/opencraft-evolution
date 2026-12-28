/** One small tiling noise image, made once on the CPU. Terrain, clouds, water and wind all read it. */
import * as THREE from "three/webgpu";

const hash = (x: number, y: number, s: number) => {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(s, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** A level of value noise wraps at one tile. The last row and column
 * repeat the first, so the hot loop can read four adjacent knots. */
function broad(size: number, period: number, octaves: number, seed: number): Float32Array {
  const sums = new Float64Array(size * size), base = new Uint32Array(size), fade = new Float64Array(size);
  let total = 0, amplitude = 0.5;
  for (let level = 0; level < octaves; level++, period *= 2, amplitude *= 0.5) {
    const stride = period + 1, grid = new Float64Array(stride * stride);
    for (let y = 0; y <= period; y++) for (let x = 0; x <= period; x++) {
      grid[y * stride + x] = hash(x % period, y % period, seed + level);
    }
    // Both axes sample the same coordinates, including at non-power-of-two sizes.
    for (let i = 0; i < size; i++) {
      const at = i / size * period, b = Math.floor(at), f = at - b;
      base[i] = b;
      fade[i] = f * f * f * (f * (f * 6 - 15) + 10);
    }
    for (let y = 0; y < size; y++) {
      const row = y * size, offset = base[y] * stride, v = fade[y];
      for (let x = 0; x < size; x++) {
        const a = offset + base[x], b = a + stride, u = fade[x];
        const top = grid[a] * (1 - u) + grid[a + 1] * u;
        const bottom = grid[b] * (1 - u) + grid[b + 1] * u;
        sums[row + x] += (top * (1 - v) + bottom * v) * amplitude;
      }
    }
    total += amplitude;
  }
  const result = new Float32Array(sums.length);
  for (let i = 0; i < sums.length; i++) result[i] = sums[i] / total;
  return result;
}

/** Nine neighbours compete for every sample. Give each cell its centre
 * just once, with a rim one cell wide to continue across the edges. */
function cells(period: number, seed: number) {
  const stride = period + 2, xs = new Float64Array(stride ** 2), ys = new Float64Array(stride ** 2);
  for (let y = -1; y <= period; y++) for (let x = -1; x <= period; x++) {
    const at = (y + 1) * stride + x + 1, i = (x + period) % period, j = (y + period) % period;
    xs[at] = x + hash(i, j, seed); ys[at] = y + hash(i, j, seed + 1);
  }
  return (u: number, v: number): number => {
    const px = u * period, py = v * period, start = Math.floor(py) * stride + Math.floor(px);
    let best = 9;
    for (let b = 0; b < 3; b++) for (let a = 0; a < 3; a++) {
      const at = start + b * stride + a;
      const dx = xs[at] - px, dy = ys[at] - py;
      best = Math.min(best, dx * dx + dy * dy);
    }
    return Math.min(1, Math.sqrt(best));
  };
}

/** R broad noise, G billows, B fine noise, A a second broad noise unrelated to R. Each channel is stretched to 0..1. */
export function buildNoiseTexture(size = 256): THREE.DataTexture {
  const large = cells(6, 31), small = cells(13, 47), tiny = cells(27, 59);
  const billows = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    billows[y * size + x] = 1 - (large(u, v) * 0.6 + small(u, v) * 0.28 + tiny(u, v) * 0.12);
  }
  const raw = [broad(size, 4, 6, 11), billows, broad(size, 24, 4, 83), broad(size, 5, 6, 131)];
  const data = new Uint8Array(size * size * 4);
  raw.forEach((channel, c) => {
    let lo = 9, hi = -9;
    for (let i = 0; i < channel.length; i++) { lo = Math.min(lo, channel[i]); hi = Math.max(hi, channel[i]); }
    for (let i = 0; i < channel.length; i++) data[i * 4 + c] = Math.round(((channel[i] - lo) / (hi - lo)) * 255);
  });
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.name = "real-noise"; texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter; texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
