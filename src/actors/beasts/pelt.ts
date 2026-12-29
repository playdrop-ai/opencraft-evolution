/** Close detail of all coats in one small tile that repeats: how high each hair, curl or bristle stands. Worked out, not loaded. */
import * as THREE from "three/webgpu";

export const TILE = 256;
/** Hairs side by side over one tile, and the locks they lie in. The tile is ten centimetres of coat, and hair lies along its second way, v. */
export const HAIRS = 72, LOCKS = 10;
/** Mean height of the hair on the tile. From far off a coat shows this and nothing else, so what is seen close by must be brighter and darker about it in equal parts. */
export const MEAN = 0.42;
/** Rows of hairs one behind the other, and how long each is, in tiles. */
const ROWS = 10, LENGTH = 0.23;
const rand = (x: number, y: number, s: number): number => { let h = (Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1442695041)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Height of round tips strewn over the tile: `n` a side, each its own height, highest in its middle. Repeats at the edge. */
function tips(u: number, v: number, n: number, wide: number, seed: number): number {
  const x = u * n, y = v * n, cx = Math.floor(x), cy = Math.floor(y); let best = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const a = (cx + i + n) % n, b = (cy + j + n) % n, dx = cx + i + rand(a, b, seed) - x, dy = cy + j + rand(a, b, seed + 1) - y, d = Math.sqrt(dx * dx + dy * dy) / wide;
    if (d < 1) best = Math.max(best, (0.35 + 0.65 * rand(a, b, seed + 2)) * (1 - d * d));
  }
  return best;
}
/**
 * Hair as it lies on an animal: each one a ridge along v, thick in its middle, thin at both ends, a little bent. Neighbours lean together into a lock, which is
 * highest in its middle and leaves a furrow beside it. Read larger, the same picture gives tufts, so a coat has a direction from any distance at which it has a grain.
 * `tone`: a number of its own for every hair.
 */
export function strands(): { height: Float32Array; tone: Float32Array } {
  const height = new Float32Array(TILE * TILE).fill(0.06), tone = new Float32Array(TILE * TILE).fill(0.5), wrap = (i: number): number => ((i % TILE) + TILE) % TILE;
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < HAIRS; i++) {
    const r = (s: number): number => rand(i, j, s), at = (i + r(1)) / HAIRS, half = LENGTH * (0.32 + 0.36 * r(3)), mid = (j + r(2)) / ROWS, bow = (r(4) - 0.5) * 0.014, own = r(6);
    // Locks are shifted from row to row, or the furrows between them would run on as lines over the whole animal.
    const row = Math.floor(j / 2), shift = rand(row, 7, 12), k = Math.floor(at * LOCKS + shift), lock = (k + 0.5 + (rand((k + LOCKS) % LOCKS, row, 13) - 0.5) * 0.5 - shift) / LOCKS, off = (at - lock) * LOCKS;
    const tall = (0.42 + 0.58 * r(5)) * (1 - 0.5 * Math.min(1, off * off * 2.4)), first = Math.ceil((mid - half) * TILE), last = Math.floor((mid + half) * TILE);
    for (let y = first; y <= last; y++) {
      const t = (y / TILE - mid) / half, end = 1 - t * t, u = at - (off / LOCKS) * 0.42 * (t * 0.5 + 0.5) + bow * end, wide = (0.95 / HAIRS) * (0.45 + 0.55 * Math.sqrt(end)), full = tall * Math.min(1, end * 2.2);
      for (let x = Math.ceil((u - wide) * TILE); x <= (u + wide) * TILE; x++) {
        const d = (x / TILE - u) / wide, h = full * (1 - d * d), p = wrap(y) * TILE + wrap(x);
        if (h > height[p]) { height[p] = h; tone[p] = own; }
      }
    }
  }
  // The heights are bent until their mean is MEAN: the ridges stay and the furrows get deeper.
  const often = new Float64Array(256); for (const h of height) often[Math.round(h * 255)]++;
  let low = 0.25, high = 4; for (let k = 0; k < 16; k++) { const bend = (low + high) / 2; let sum = 0; for (let i = 0; i < 256; i++) sum += often[i] * (i / 255) ** bend; if (sum / height.length > MEAN) low = bend; else high = bend; }
  for (let i = 0; i < height.length; i++) height[i] **= low;
  return { height, tone };
}
/** Red: hair that lies along v, in locks. Green: wool, curls in clumps. Blue: single bristles and pores, without a direction. Alpha: how tone changes from patch to patch and from hair to hair. */
export function peltTile(): THREE.DataTexture {
  const d = new Uint8Array(TILE * TILE * 4), hair = strands();
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    const u = x / TILE, v = y / TILE, i = (y * TILE + x) * 4;
    const clump = tips(u, v, 14, 0.95, 11), curl = 0.5 + 0.5 * Math.sin(rand(Math.floor(u * 14), Math.floor(v * 14), 5) * 6.3 + clump * 15);
    d[i] = 255 * hair.height[i / 4]; d[i + 1] = 255 * Math.min(1, clump * 0.72 + curl * 0.2 * clump + tips(u, v, 60, 0.8, 21) * 0.24);
    d[i + 2] = 255 * Math.min(1, Math.max(tips(u, v, 26, 0.6, 31), tips(u, v, 44, 0.72, 41) * 0.62)); d[i + 3] = 255 * (0.5 + 0.28 * (tips(u, v, 9, 1, 51) - 0.4) + 0.22 * (hair.tone[i / 4] - 0.5));
  }
  const t = new THREE.DataTexture(d, TILE, TILE, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
