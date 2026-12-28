/** Color maths for the material bible. Everything is linear light 0..1 unless a name says sRGB or OKLab. */
export type RGB = [number, number, number];

export const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const linearToSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const toByte = (x: number) => (x <= 0 ? 0 : x >= 1 ? 255 : (x * 255 + 0.5) | 0);

export function hexToBytes(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const hexToLinear = (hex: string): RGB => hexToBytes(hex).map((c) => srgbToLinear(c / 255)) as RGB;
export const linearToHex = (c: RGB): string =>
  "#" + c.map((v) => toByte(linearToSrgb(clamp01(v))).toString(16).padStart(2, "0")).join("");

/** OKLab keeps equal steps looking equal, so ramps and palette matches are done there. */
export function linearToOklab([r, g, b]: RGB): RGB {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
export function oklabToLinear([L, a, b]: RGB): RGB {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    clamp01(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    clamp01(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    clamp01(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

export const RAMP_STEPS = 256;
/** Smooth ramp through four tones as linear RGB triples, sampled with t in 0..1. */
export function buildRamp(tones: readonly string[]): Float32Array {
  const labs = tones.map((h) => linearToOklab(hexToLinear(h)));
  const out = new Float32Array(RAMP_STEPS * 3);
  for (let i = 0; i < RAMP_STEPS; i++) {
    const x = (i / (RAMP_STEPS - 1)) * (labs.length - 1);
    const k = Math.min(labs.length - 2, Math.floor(x));
    const f = x - k;
    const mix = [0, 1, 2].map((c) => labs[k][c] * (1 - f) + labs[k + 1][c] * f) as RGB;
    out.set(oklabToLinear(mix), i * 3);
  }
  return out;
}

/** 8-bit sRGB from linear, by table: this runs once per texel. */
const SRGB_LUT = Uint8Array.from({ length: 4096 }, (_, i) => toByte(linearToSrgb(i / 4095)));
export const encodeSrgb = (c: number) => SRGB_LUT[c <= 0 ? 0 : c >= 1 ? 4095 : (c * 4095 + 0.5) | 0];
export const DECODE_SRGB = Float32Array.from({ length: 256 }, (_, i) => srgbToLinear(i / 255));
