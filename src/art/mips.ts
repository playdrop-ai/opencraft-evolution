/**
 * Mip chains made on the CPU, because each map shrinks by its own rule: colors average in linear light, and cutouts keep
 * their coverage so leaves do not thin out.
 * All functions take one square RGBA8 layer and return the next smaller one.
 */
import { DECODE_SRGB, encodeSrgb } from "./color";

export type Shrink = (src: Uint8Array, size: number) => Uint8Array;

/** Plain average, for data maps. */
export const shrinkData: Shrink = (src, size) => {
  const n = size >> 1, out = new Uint8Array(n * n * 4), row = size * 4;
  for (let y = 0, o = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * 2 * row + x * 8;
    for (let c = 0; c < 4; c++, o++) out[o] = (src[i + c] + src[i + 4 + c] + src[i + row + c] + src[i + row + 4 + c] + 2) >> 2;
  }
  return out;
};

/** Linear-light average weighted by alpha, so hidden texels never bleed into the edge. */
export const shrinkColor: Shrink = (src, size) => {
  const n = size >> 1, out = new Uint8Array(n * n * 4), row = size * 4;
  for (let y = 0, o = 0; y < n; y++) for (let x = 0; x < n; x++, o += 4) {
    const i = y * 2 * row + x * 8;
    let r = 0, g = 0, b = 0, w = 0, a = 0;
    for (const k of [i, i + 4, i + row, i + row + 4]) {
      const t = src[k + 3] + 0.5;
      r += DECODE_SRGB[src[k]] * t; g += DECODE_SRGB[src[k + 1]] * t; b += DECODE_SRGB[src[k + 2]] * t; w += t; a += src[k + 3];
    }
    out[o] = encodeSrgb(r / w); out[o + 1] = encodeSrgb(g / w); out[o + 2] = encodeSrgb(b / w); out[o + 3] = (a + 2) >> 2;
  }
  return out;
};

/** Raises alpha of small levels until as many texels pass a 0.5 test as in the full picture. */
export function keepCoverage(levels: Uint8Array[]): void {
  const share = (l: Uint8Array, gain: number) => { let n = 0; for (let i = 3; i < l.length; i += 4) if (l[i] * gain >= 128) n++; return n / (l.length / 4); };
  const want = share(levels[0], 1);
  if (want <= 0 || want >= 1) return;
  for (let k = 1; k < levels.length; k++) {
    let lo = 0.5, hi = 8;
    for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (share(levels[k], m) < want) lo = m; else hi = m; }
    for (let i = 3; i < levels[k].length; i += 4) levels[k][i] = Math.min(255, Math.round(levels[k][i] * hi));
  }
}

/** All levels from `size` down to `last` texels (1 for a single layer, the span for a picture that is cut later). */
export function chain(level0: Uint8Array, size: number, shrink: Shrink, coverage = false, last = 1): Uint8Array[] {
  const out = [level0];
  for (let s = size; s > last; s >>= 1) out.push(shrink(out[out.length - 1], s));
  if (coverage) keepCoverage(out);
  return out;
}
