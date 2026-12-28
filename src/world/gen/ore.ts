/**
 * What lies in the rock. Kinds of stone come in lumps as big as a house, ore in small veins: the land is cut into cells of
 * six blocks, every cell throws one die, and the die and the depth say what is in it. So a vein never knows of a chunk
 * border, and how much of everything there is can be read off one table.
 */
import { CHUNK } from "../../contract";
import { BLOCK } from "../../content/blocks";
import { hash3, noise2, noise3, unit } from "../hash";

const B = BLOCK, CELL = 6, FAR = 3;

interface Vein {
  readonly block: number;
  /** Share of the cells that hold one, at the heights given. Between two heights the share is drawn out. */
  readonly share: readonly (readonly [height: number, share: number])[];
  /** Radius, smallest and largest. */
  readonly size: readonly [number, number];
}
/**
 * Coal and iron begin at the grass: somebody who digs into the first hill finds both before the first evening. Gold needs
 * the depth of the lava, or the walls of a red canyon (terrain.ts turns their copper into it), diamond lies just over and
 * under its level, and umbrite only at the very bottom.
 */
export const VEINS: readonly Vein[] = [
  { block: B.coal_ore, share: [[0, 0.05], [16, 0.12], [30, 0.2], [44, 0.3], [70, 0.36], [128, 0.36]], size: [1.5, 2.1] },
  { block: B.iron_ore, share: [[0, 0.1], [12, 0.22], [34, 0.26], [56, 0.18], [70, 0.08], [128, 0.05]], size: [1.1, 1.6] },
  { block: B.copper_ore, share: [[0, 0], [16, 0.03], [32, 0.13], [58, 0.13], [80, 0.03], [128, 0]], size: [1.3, 1.8] },
  { block: B.gold_ore, share: [[0, 0.05], [8, 0.09], [22, 0.07], [32, 0.01], [36, 0]], size: [1.1, 1.5] },
  { block: B.diamond_ore, share: [[0, 0.07], [12, 0.065], [17, 0.02], [20, 0]], size: [1, 1.35] },
  { block: B.umbrite_ore, share: [[0, 0.05], [6, 0.035], [10, 0]], size: [0.9, 1.1] },
  { block: B.dirt, share: [[0, 0], [24, 0.02], [40, 0.05], [128, 0.05]], size: [2, 2.9] },
  { block: B.gravel, share: [[0, 0.03], [128, 0.03]], size: [2, 2.9] },
];
/** Shares by height, added up, so that one number finds its vein. */
const LADDER: readonly Float64Array[] = Array.from({ length: 24 }, (_, k) => {
  const y = k * CELL + CELL / 2;
  let sum = 0;
  return Float64Array.from(VEINS, ({ share }) => {
    const i = Math.max(1, share.findIndex(([h]) => h >= y)), [h0, s0] = share[i - 1], [h1, s1] = share[i], t = Math.min(1, Math.max(0, (y - h0) / (h1 - h0)));
    return (sum += y > share[share.length - 1][0] ? share[share.length - 1][1] : s0 + (s1 - s0) * t);
  });
});

/**
 * Blocks under the open sky that are all of one stone. Where a hill breaks off or a cave opens one sees this rock from
 * outside, and a lump cut in half there was a scatter of odd blocks. What differs up here lies in level bands.
 */
const SKIN = 9, BAND = 11;

export function fillVeins(seed: number, x0: number, z0: number, blocks: Uint16Array, tops: ArrayLike<number>, peak: number): void {
  const cell = (v: number): number => Math.floor(v / CELL);
  for (let j = 0; j <= cell(peak); j++) for (let k = cell(z0 - FAR); k <= cell(z0 + CHUNK - 1 + FAR); k++) for (let i = cell(x0 - FAR); i <= cell(x0 + CHUNK - 1 + FAR); i++) {
    const h = hash3(seed ^ 0x81, i, j, k), die = unit(h), steps = LADDER[j];
    if (die >= steps[steps.length - 1]) continue;
    let v = 0;
    while (die >= steps[v]) v++;
    // A second throw places the vein: the first one is used up by choosing it.
    const g = hash3(seed ^ 0x82, i, j, k), { block, size } = VEINS[v], r = size[0] + (size[1] - size[0]) * ((g >>> 24) / 255);
    const x = i * CELL + (g & 7) * 0.75, y = j * CELL + ((g >>> 3) & 7) * 0.75, z = k * CELL + ((g >>> 6) & 7) * 0.75;
    const sx = 0.75 + ((g >>> 9) & 7) * 0.07, sy = 0.9 + ((g >>> 12) & 7) * 0.06, sz = 0.75 + ((g >>> 15) & 7) * 0.07, ore = v < 6;
    for (let b = Math.max(1, Math.floor(y - r)); b <= Math.min(peak, Math.ceil(y + r)); b++) for (let c = Math.max(z0, Math.floor(z - r / sz)); c <= Math.min(z0 + CHUNK - 1, Math.ceil(z + r / sz)); c++) for (let a = Math.max(x0, Math.floor(x - r / sx)); a <= Math.min(x0 + CHUNK - 1, Math.ceil(x + r / sx)); a++) {
      const dx = (a - x) * sx, dy = (b - y) * sy, dz = (c - z) * sz;
      if (dx * dx + dy * dy + dz * dz >= r * r || (ore && hash3(g, a, b, c) % 6 === 0)) continue;
      const at = (b << 8) | ((c - z0) << 4) | (a - x0);
      if (STONES[blocks[at]] && (ore || b <= tops[at & 255] - SKIN)) blocks[at] = block;
    }
  }
}

const STONES = new Uint8Array(1024);
for (const key of ["stone", "granite", "diorite", "andesite", "limestone"]) STONES[B[key]] = 1;

type Between = (a: Float32Array, i: number, fx: number, fy: number, fz: number) => number;
/** Lumps of granite, diorite, andesite and limestone in the common stone, and bands of andesite near the light of day. `a` and `b` are room for the two noises. */
export function stoneKinds(seed: number, x0: number, z0: number, blocks: Uint16Array, tops: ArrayLike<number>, peak: number, a: Float32Array, b: Float32Array, between: Between): void {
  const levels = Math.min(32, (peak >> 2) + 1);
  for (let l = 0; l <= levels; l++) for (let j = 0, n = l * 25; j < 5; j++) for (let i = 0; i < 5; i++, n++) {
    const x = x0 + i * 4, y = l * 4, z = z0 + j * 4;
    a[n] = noise3(seed ^ 0x83, x / 21, y / 15, z / 21); b[n] = noise3(seed ^ 0x84, x / 21, y / 15, z / 21);
  }
  // Box by box of 4 x 4 x 4 cells: most are plain stone, which their eight corners already tell.
  for (let l = 0; l < levels; l++) for (let k = 0; k < 16; k++) {
    const n = l * 25 + (k >> 2) * 5 + (k & 3);
    let far = 0;
    for (let c = 0; c < 8; c++) { const i = n + (c & 1) + (c & 2 ? 5 : 0) + (c & 4 ? 25 : 0); far = Math.max(far, Math.abs(a[i]), Math.abs(b[i])); }
    if (far <= 0.5) continue;
    for (let y = Math.max(1, l * 4); y < l * 4 + 4 && y <= peak; y++) for (let c = 0; c < 16; c++) {
      const at = (y << 8) | (((k >> 2) * 4 + (c >> 2)) << 4) | ((k & 3) * 4 + (c & 3));
      if (blocks[at] !== B.stone || y > tops[at & 255] - SKIN) continue;
      const fx = (c & 3) / 4, fy = (y & 3) / 4, fz = (c >> 2) / 4, p = between(a, n, fx, fy, fz);
      if (p > 0.5) blocks[at] = B.granite;
      else if (p < -0.5) blocks[at] = B.andesite;
      else { const q = between(b, n, fx, fy, fz); if (q > 0.52) blocks[at] = B.diorite; else if (q < -0.52) blocks[at] = B.limestone; }
    }
  }
  for (let c = 0; c < 256; c++) {
    const lift = Math.round(noise2(seed ^ 0x85, (x0 + (c & 15)) / 46, (z0 + (c >> 4)) / 46) * 4);
    for (let y = Math.max(1, tops[c] - SKIN + 1); y <= tops[c]; y++) if ((y + lift + BAND * 2) % BAND === 0 && blocks[(y << 8) | c] === B.stone) blocks[(y << 8) | c] = B.andesite;
  }
}
