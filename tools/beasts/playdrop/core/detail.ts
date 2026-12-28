/** Repeating surface detail for level 5: fur strokes, hide folds, scales, feathers. Drawn once in code and shared. */
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RGBAFormat, RepeatWrapping, SRGBColorSpace } from 'three';
import { clamp, random } from './math';
import type { AnimalSpec } from './types';

type Kind = AnimalSpec['surface'];
const SIZE = 256;
export interface Detail { map: DataTexture; bump: DataTexture; /** What the picture does to the brightness of a colour. */ tone: number }
const made = new Map<Kind, Detail>();

/** Height 0..1 of every texel. V runs along the limb, the way hair lies. */
function heights(kind: Kind): Float32Array {
  const N = SIZE, h = new Float32Array(N * N), roll = random(kind.length * 97 + kind.charCodeAt(0));
  const put = (x: number, y: number, v: number): void => { const i = ((y % N) + N) % N * N + ((x % N) + N) % N; if (v > h[i]) h[i] = v; };
  if (kind === 'fur' || kind === 'long-fur') {
    const long = kind === 'long-fur', count = long ? 2600 : 5200, reach = long ? 64 : 30, wide = long ? 3.1 : 1.9;
    for (let s = 0; s < count; s++) {
      const x = roll() * N, y = roll() * N, l = reach * (0.6 + 0.8 * roll()), top = 0.35 + 0.65 * roll(), bend = (roll() - 0.5) * (long ? 16 : 7), w = wide * (0.7 + 0.6 * roll());
      for (let t = 0; t < l; t++) {
        const u = t / l, cx = x + bend * u * u, r = w * (1 - u * u * 0.85), v = top * Math.min(1, u * 5) * (1 - u * 0.35);
        for (let k = Math.floor(cx - r); k <= cx + r; k++) { const d = (k - cx) / r; if (Math.abs(d) < 1) put(k, Math.floor(y + t), v * Math.sqrt(1 - d * d)); }
      }
    }
  } else if (kind === 'scales' || kind === 'hide' || kind === 'skin') {
    // Points on a wrapped grid: scales are full pads, hide is plates between deep folds, skin is fine grain.
    const n = kind === 'scales' ? 15 : kind === 'hide' ? 13 : 46, px: number[] = [], py: number[] = [], big: number[] = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const jig = kind === 'scales' ? 0.42 : 0.95;
      px.push((i + (j % 2) * 0.5 + 0.5 + (roll() - 0.5) * jig) / n); py.push((j + 0.5 + (roll() - 0.5) * jig) / n); big.push(0.75 + 0.25 * roll());
    }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N, gi = Math.floor(u * n), gj = Math.floor(v * n);
      let a = 9, b = 9, id = 0;
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
        const k = ((gj + j) % n + n) % n * n + ((gi + i) % n + n) % n;
        let dx = Math.abs(px[k] - u), dy = Math.abs(py[k] - v);
        dx = Math.min(dx % 1, 1 - dx % 1); dy = Math.min(dy, 1 - dy);
        const d = Math.hypot(dx, dy * (kind === 'hide' ? 0.62 : 1)) * n;
        if (d < a) { b = a; a = d; id = k; } else if (d < b) b = d;
      }
      const edge = b - a;
      h[y * N + x] = kind === 'scales' ? clamp(edge * 2.6) ** 0.55 * (0.72 + 0.28 * (1 - a)) * big[id]
        : kind === 'hide' ? 0.25 + 0.75 * clamp(edge * 3.2) ** 0.7 * big[id] + 0.06 * (roll() - 0.5) : 0.55 + 0.2 * clamp(edge * 2) * big[id] + 0.12 * (roll() - 0.5);
    }
  } else {
    // Feathers: overlapping rounded vanes with a quill.
    const rows = 8, cols = 6;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let best = 0;
      for (let j = -1; j <= 2; j++) {
        const row = Math.floor(y / N * rows) - j, off = ((row % 2) + 2) % 2 * 0.5, cu = x / N * cols - off, c = Math.floor(cu), du = cu - c - 0.5, dv = y / N * rows - row;
        if (dv < 0 || dv > 2 || Math.abs(du) > 0.56) continue;
        const end = 1.75 - du * du * 3.4;
        if (dv > end) continue;
        const barb = 0.05 * Math.sin((dv * 9 - Math.abs(du) * 7) * 6.28), v = 0.35 + 0.1 * j + 0.3 * (dv / 2) - Math.abs(du) * 0.22 + barb + (Math.abs(du) < 0.035 ? 0.12 : 0);
        best = Math.max(best, v);
      }
      h[y * N + x] = best;
    }
  }
  return h;
}

export function detail(kind: Kind): Detail {
  const old = made.get(kind);
  if (old) return old;
  const N = SIZE, h = heights(kind), tone = new Uint8Array(N * N * 4), bump = new Uint8Array(N * N * 4);
  let sum = 0;
  const deep = { fur: 2.2, 'long-fur': 3, hide: 3.6, scales: 3.4, skin: 1.5, feathers: 3 }[kind], low = { fur: 0.74, 'long-fur': 0.6, hide: 0.66, scales: 0.62, skin: 0.86, feathers: 0.66 }[kind];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, o = i * 4, right = h[y * N + (x + 1) % N] - h[y * N + (x + N - 1) % N], up = h[(y + 1) % N * N + x] - h[(y + N - 1) % N * N + x];
    const nx = -right * deep, ny = -up * deep, l = Math.hypot(nx, ny, 1);
    bump[o] = (nx / l * 0.5 + 0.5) * 255; bump[o + 1] = (ny / l * 0.5 + 0.5) * 255; bump[o + 2] = (1 / l * 0.5 + 0.5) * 255; bump[o + 3] = 255;
    const t = clamp(low + (1.04 - low) * h[i]) * 255;
    tone[o] = tone[o + 1] = tone[o + 2] = t; tone[o + 3] = 255; sum += (t / 255) ** 2.2;
  }
  const finish = (data: Uint8Array<ArrayBuffer>, color: boolean): DataTexture => {
    const t = new DataTexture(data, N, N, RGBAFormat);
    t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 4; t.colorSpace = color ? SRGBColorSpace : NoColorSpace; t.needsUpdate = true;
    return t;
  };
  const pair = { map: finish(tone, true), bump: finish(bump, false), tone: (sum / (N * N)) ** (1 / 2.2) };
  made.set(kind, pair);
  return pair;
}
