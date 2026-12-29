/** The last ridges in Real are samples of the same landscape as the blocks.
 * A survey belongs to one seed, and runs in a worker. Only the new strips
 * at the rim need new samples on a walk. The grid stays put in the world. */
import { SEA } from "../../../contract";
import { Layout } from "../../../world/gen/layout";
import { SNOW_LINE, newColumn, type Column } from "../../../world/gen/climate";
import { hillAt } from "../../../world/gen/terrain";
import { CANYON, DESERT, PEAKS } from "../../../world/gen/regions";
import { hash2, unit } from "../../../world/hash";

export const SPACING = 8, HALFWAY = 112, SIDE = HALFWAY * 2 + 1, SAMPLES = SIDE * SIDE;
export const LIMIT = SPACING * HALFWAY;
export interface Outlook { seed: number; x: number; z: number }
/** Mean albedo of what the land shows from afar (`far-tones.ts`). */
export type Palette = Readonly<Record<"wood" | "grass" | "stone" | "sand" | "red" | "snow" | "lake", readonly number[]>>;
/** What the worker is asked. */
export interface Order extends Outlook { palette: Palette }
export interface Survey extends Outlook { heights: Uint8Array; normals: Uint8Array; colors: Uint8Array; shade: Uint8Array }

/** As in Relief.at, on horizontal vertices of the generator's four metre
 * grid. Only the vertical interpolation remains at those points. */
export function upper(seed: number, x: number, z: number, column: Pick<Column, "wild" | "height">): number {
  const { height, wild } = column, stop = Math.max(1, Math.floor(height - wild));
  let y = Math.ceil(height + wild);
  for (; y >= stop; y--) {
    const low = y & ~3, a = Math.fround(hillAt(seed, x, low, z)), b = Math.fround(hillAt(seed, x, low + 4, z));
    if (height - y + wild * (a + (b - a) * ((y & 3) / 4)) > 0) break;
  }
  return y;
}

const clamp = (n: number): number => Math.min(1, Math.max(n, 0));

/** Albedo and canopy size stand for the whole patch around the sample. */
function visit(layout: Layout, { wood, grass, stone, sand, red, snow, lake }: Palette, col: Column, x: number, z: number, p: Float32Array, c: Uint8Array, i: number): void {
  layout.column(x, z, col);
  const top = upper(layout.seed, x, z, col), wet = top + 1 < SEA;
  const scatter = unit(hash2(layout.seed, x, z));
  const trees = wet ? 0 : clamp(col.woods * (1.16 + scatter * 0.65) - 0.12);
  const rocks = clamp((col.bare - 0.26) * 2.2 + (col.region === PEAKS ? 0.2 : 0));
  const cover = clamp((top + 1 + col.cold * 33.15 - SNOW_LINE + scatter * 4) * 0.28);
  const base = col.region === CANYON ? red : col.region === DESERT || (top < SEA + 1 && col.bay > 0) ? sand : grass;
  const height = Math.max(SEA, top + 1) + Math.round(trees * (4.5 + 3 * scatter));
  p[i * 3] = x; p[i * 3 + 1] = height; p[i * 3 + 2] = z;
  for (let k = 0; k < 3; k++) {
    const bare = base[k] + (stone[k] - base[k]) * rocks, canopy = bare + (wood[k] - bare) * trees;
    const visible = wet ? lake[k] : (canopy + (snow[k] - canopy) * cover * (1 - trees * 0.74)) * (0.85 + scatter * 0.3);
    c[i * 4 + k] = Math.round(255 * clamp(visible));
  }
  c[i * 4 + 3] = wet ? 255 : 0;
}

// The sun crosses the positive z half of the sky, from just south of east
// to just south of west. Store the sine of the highest ridge along each of
// these four directions. Angles between them give a soft shadow in a valley.
const directions = [[0.94, 0.34], [0.48, 0.88], [-0.48, 0.88], [-0.94, 0.34]];
const rays = directions.map(([dx, dz]) => Array.from({ length: 19 }, (_, k) => {
  const x = Math.round(dx * (k + 1)), z = Math.round(dz * (k + 1));
  return { x, z, step: x + z * SIDE, steep: 1 / (SPACING * Math.hypot(x, z)) };
}));

function skyline(positions: Float32Array): Uint8Array {
  const shade = new Uint8Array(SAMPLES * 4);
  for (let i = 0; i < SAMPLES; i++) {
    const h = positions[i * 3 + 1], u = i % SIDE;
    for (let k = 0; k < rays.length; k++) {
      let angle = 0;
      for (const { x, step, steep } of rays[k]) {
        if (x + u < 0 || x + u >= SIDE || i + step >= SAMPLES) break;
        angle = Math.max(angle, (positions[(i + step) * 3 + 1] - h) * steep);
      }
      shade[4 * i + k] = Math.round(255 * angle / Math.sqrt(1 + angle * angle));
    }
  }
  return shade;
}

export class Surveyor {
  private readonly layout: Layout;
  private previous?: { x: number; z: number; positions: Float32Array; colors: Uint8Array };
  constructor(readonly seed: number, private readonly palette: Palette) { this.layout = new Layout(seed); }

  chart(x: number, z: number): Survey {
    const positions = new Float32Array(SAMPLES * 3), normals = new Uint8Array(SAMPLES * 4), heights = new Uint8Array(SAMPLES * 4), colors = new Uint8Array(SAMPLES * 4);
    const col = newColumn(), prev = this.previous;
    const sx = prev ? (x - prev.x) / SPACING : 0, sz = prev ? (z - prev.z) / SPACING : 0;
    for (let row = 0; row < SIDE; row++) for (let colIndex = 0; colIndex < SIDE; colIndex++) {
      const i = row * SIDE + colIndex, u = colIndex + sx, v = row + sz;
      if (prev && u >= 0 && u < SIDE && v >= 0 && v < SIDE) {
        const j = v * SIDE + u;
        for (let k = 0; k < 3; k++) positions[i * 3 + k] = prev.positions[j * 3 + k];
        for (let k = 0; k < 4; k++) colors[i * 4 + k] = prev.colors[j * 4 + k];
      } else visit(this.layout, this.palette, col, x + (colIndex - HALFWAY) * SPACING, z + (row - HALFWAY) * SPACING, positions, colors, i);
    }
    for (let i = 0; i < SAMPLES; i++) {
      const h = (shift: number): number => positions[(i + shift) * 3 + 1];
      const dx = i % SIDE && i % SIDE < SIDE - 1 ? h(-1) - h(1) : 0;
      const dz = i >= SIDE && i < SAMPLES - SIDE ? h(-SIDE) - h(SIDE) : 0;
      if (i % SIDE < SIDE - 1 && i < SAMPLES - SIDE) {
        heights[4 * i] = h(0); heights[4 * i + 1] = h(1);
        heights[4 * i + 2] = h(SIDE); heights[4 * i + 3] = h(SIDE + 1);
      }
      const up = SPACING * 2, scale = 127 / Math.hypot(dx, up, dz);
      normals[4 * i] = 128 + Math.round(dx * scale); normals[4 * i + 1] = 128 + Math.round(up * scale); normals[4 * i + 2] = 128 + Math.round(dz * scale);
    }
    this.previous = { x, z, positions, colors: colors.slice() };
    return { seed: this.seed, x, z, heights, normals, colors, shade: skyline(positions) };
  }
}
