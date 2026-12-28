/** A small picture that is painted with more samples than it has pixels, and what a look does to the finished thing. */
import type { StyleId } from "../../contract";

/** Samples along one side of a pixel. Their number is odd, so one of them hits the middle. */
export const FINE = 3;

export class Picture {
  /** Colour times coverage, and coverage. */
  readonly rgba: Float32Array;
  constructor(readonly size: number) { this.rgba = new Float32Array(size * size * 4); }
  add(x: number, y: number, r: number, g: number, b: number, a: number): void {
    if (x < 0 || y < 0 || x >= this.size || y >= this.size) return;
    const i = (y * this.size + x) * 4, w = a / (FINE * FINE);
    this.rgba[i] += r * w; this.rgba[i + 1] += g * w; this.rgba[i + 2] += b * w; this.rgba[i + 3] += w;
  }
  /** An ink line of `wide` pixels round the thing, laid under it. */
  outline(wide: number, ink: readonly [number, number, number]): void {
    const { size, rgba } = this, from = Float32Array.from({ length: size * size }, (_, i) => rgba[i * 4 + 3]), reach = Math.ceil(wide);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = y * size + x; if (from[i] > 0.995) continue;
      let near = 0;
      for (let b = -reach; b <= reach; b++) for (let a = -reach; a <= reach; a++) {
        const u = x + a, v = y + b; if (u < 0 || v < 0 || u >= size || v >= size) continue;
        near = Math.max(near, from[v * size + u] * Math.max(0, Math.min(1, wide + 0.5 - Math.hypot(a, b))));
      }
      const w = near * (1 - from[i]);
      for (let c = 0; c < 3; c++) rgba[i * 4 + c] += ink[c] * w;
      rgba[i * 4 + 3] += w;
    }
  }
  bytes(): Uint8ClampedArray<ArrayBuffer> {
    const out = new Uint8ClampedArray(this.rgba.length);
    for (let i = 0; i < out.length; i += 4) { const a = this.rgba[i + 3]; if (a > 0.004) { for (let c = 0; c < 3; c++) out[i + c] = this.rgba[i + c] / a; out[i + 3] = Math.min(1, a) * 255; } }
    return out;
  }
}
/** The last touch of a look. */
export function finish(p: Picture, style: StyleId): void { if (style === "toon") p.outline(p.size / 40, [43, 31, 36]); }
