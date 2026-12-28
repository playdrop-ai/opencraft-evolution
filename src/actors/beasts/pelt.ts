/** Close detail of all coats in one small tile that repeats: how high each hair, curl or bristle stands. Worked out, not loaded. */
import * as THREE from "three/webgpu";

export const TILE = 256;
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
/** Red: short dense hair. Green: wool, curls in clumps. Blue: long loose hair. Alpha: how tone changes from lock to lock. */
export function peltTile(): THREE.DataTexture {
  const d = new Uint8Array(TILE * TILE * 4);
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    const u = x / TILE, v = y / TILE, i = (y * TILE + x) * 4;
    const clump = tips(u, v, 14, 0.95, 11), curl = 0.5 + 0.5 * Math.sin(rand(Math.floor(u * 14), Math.floor(v * 14), 5) * 6.3 + clump * 15);
    d[i] = 255 * Math.min(1, tips(u, v, 52, 0.82, 1) * 1.05); d[i + 1] = 255 * Math.min(1, clump * 0.72 + curl * 0.2 * clump + tips(u, v, 60, 0.8, 21) * 0.24);
    d[i + 2] = 255 * Math.min(1, Math.max(tips(u, v, 26, 0.6, 31), tips(u, v, 44, 0.72, 41) * 0.62)); d[i + 3] = 255 * (0.5 + 0.28 * (tips(u, v, 9, 1, 51) - 0.4) + 0.22 * (rand(x >> 1, y >> 1, 61) - 0.5));
  }
  const t = new THREE.DataTexture(d, TILE, TILE, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
