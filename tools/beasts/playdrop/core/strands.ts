/** The picture on a card of hair at level 5: a bundle of fine strands, cut out. Drawn once in code and shared. */
import { ClampToEdgeWrapping, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace } from 'three';
import { random } from './math';

/** Bundles side by side in the picture: the first two are long hair with strong light and dark, the others a calm short
 * coat. `CUT` is the share of cover at which a texel counts as hair. */
export const BUNDLES = 4, LONG = 2, CUT = 0.42;
const WIDE = 1024, HIGH = 256, LOCKS = 11, STRANDS = 7;
let made: DataTexture | undefined;
const middle = { long: 1, coat: 1 };

/** What a colour is multiplied by, so that hair with this picture looks as light as the colour itself. */
export const strandGain = (kind: 'long' | 'coat'): number => { strands(); return (1 / middle[kind]) ** (1 / 2.2); };

/** V runs from the root (0) to the tips (1). */
export function strands(): DataTexture {
  if (made) return made;
  const roll = random(4711), cover = new Float32Array(WIDE * HIGH), tone = new Float32Array(WIDE * HIGH).fill(0.62), column = WIDE / BUNDLES;
  for (let b = 0; b < BUNDLES; b++) for (let lock = 0; lock < LOCKS; lock++) {
    // Strands gather in locks that close to a point. Each lock has its own light and length, so a card breaks up into
    // hair at a distance as well, where single strands are too fine to see. The later ones lie on top and are lighter.
    const order = lock / (LOCKS - 1), place = (lock * 5 % LOCKS + 0.5 + (roll() - 0.5) * 0.5) / LOCKS, axis = column * (b + 0.08 + 0.84 * place), out = Math.abs(place - 0.5) * 2;
    const light = b < LONG ? 0.56 + 0.24 * order + 0.2 * roll() : 0.8 + 0.08 * order + 0.12 * roll(), long = (0.58 + 0.42 * roll()) * (1 - 0.22 * out * out), first = 0.02 + 0.16 * roll() + 0.1 * out, drift = (0.5 - place) * column * 0.24 + (roll() - 0.5) * column * 0.2, wave = (roll() - 0.5) * column * 0.12, spread = column / LOCKS * 1.5;
    for (let s = 0; s < STRANDS; s++) {
      const u0 = (s + roll()) / STRANDS - 0.5, own = light * (0.86 + 0.18 * roll()), thick = 1.9 + 1.3 * roll();
      // Every hair begins at its own height and fine as a point: a card has no edge that could be seen.
      const start = HIGH * (first + 0.1 * roll()), end = HIGH * Math.min(0.995, long * (1 - 0.3 * Math.abs(u0) * roll()) + 0.03 * roll());
      for (let y = Math.floor(start); y < end; y++) {
        const t = y / HIGH, u = (y - start) / (end - start), x = axis + drift * t * t + wave * Math.sin(t * Math.PI) + u0 * spread * (1 - 0.8 * u * u), half = thick * Math.min(1, 0.25 + u * 5) * (1 - u * u * 0.78);
        for (let k = Math.floor(x - half - 1); k <= x + half + 1; k++) {
          if (k < b * column + 2 || k >= (b + 1) * column - 2) continue;
          const i = y * WIDE + k, c = Math.min(1, Math.max(0, half - Math.abs(k + 0.5 - x) + 0.5));
          if (c > 0.5 || c > cover[i]) { cover[i] = Math.max(c, cover[i]); tone[i] = own * (1 - 0.22 * Math.abs(k + 0.5 - x) / (half + 0.5)) * (0.86 + 0.14 * Math.min(1, u * 2)); }
        }
      }
    }
  }
  for (const kind of ['long', 'coat'] as const) {
    let sum = 0, many = 0;
    cover.forEach((v, i) => { if (v > CUT && i % WIDE < LONG * column === (kind === 'long')) { sum += tone[i] ** 2.2; many++; } });
    middle[kind] = sum / many;
  }
  let w = WIDE, h = HIGH, c = cover, l = tone;
  const share = c.reduce((s, v) => s + +(v > CUT), 0) / c.length, levels: { data: Uint8Array; width: number; height: number }[] = [];
  for (;;) {
    // Smaller pictures keep the same share of hair, so a mane does not thin out in the distance.
    let gain = 1;
    if (levels.length) { const sorted = [...c].sort((p, q) => q - p); gain = CUT / Math.max(0.02, sorted[Math.min(c.length - 1, Math.floor(share * c.length))]); }
    const data = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) { data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = Math.round(l[i] * 255); data[i * 4 + 3] = Math.round(Math.min(1, c[i] * gain) * 255); }
    levels.push({ data, width: w, height: h });
    if (w === 1 && h === 1) break;
    const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1), c2 = new Float32Array(W * H), l2 = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const k = Math.min(h - 1, y * 2 + j) * w + Math.min(w - 1, x * 2 + i); c2[y * W + x] += c[k] / 4; l2[y * W + x] += l[k] / 4; }
    [w, h, c, l] = [W, H, c2, l2];
  }
  made = new DataTexture(levels[0].data as Uint8Array<ArrayBuffer>, WIDE, HIGH, RGBAFormat);
  made.mipmaps = levels as unknown as DataTexture['mipmaps']; made.generateMipmaps = false;
  made.colorSpace = SRGBColorSpace; made.minFilter = LinearMipmapLinearFilter; made.magFilter = LinearFilter; made.wrapS = made.wrapT = ClampToEdgeWrapping; made.anisotropy = 4; made.needsUpdate = true;
  return made;
}
