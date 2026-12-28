/** The picture of a block: its boxes from a corner above, the top lightest, the right side darkest. */
import type { StyleId } from "../../contract";
import type { BlockDef } from "../../content/blocks";
import { placeOnTile, shownOn, unturned, type Shown } from "../shown";
import { tileOf } from "../tiles";
import { FINE, type Picture } from "./canvas";
import type { Box } from "./forms";
import { pourSkin } from "./pour";
import { skinOf, type Skin, type Spot } from "./skins";

/** Shade of +X (right), the top and +Z (left). Voxel and Real lie in a softer light, Toon in three flat steps. */
const SHADE: Record<StyleId, readonly [number, number, number]> = { pixel: [0.6, 1, 0.8], voxel: [0.62, 1.05, 0.84], toon: [0.62, 1.06, 0.86], real: [0.52, 1.04, 0.78] };
const FACES = [0, 2, 4] as const;
/** The two directions of the picture and the one into it, for an eye above the corner between +X and +Z. */
const S = Math.SQRT1_2, TILT = Math.asin(0.5), RIGHT = [S, 0, -S], UP = [-S * Math.sin(TILT), Math.cos(TILT), -S * Math.sin(TILT)], IN = [-S * Math.cos(TILT), -Math.sin(TILT), -S * Math.cos(TILT)];
const dot = (a: readonly number[], x: number, y: number, z: number): number => a[0] * x + a[1] * y + a[2] * z;

interface Side { shown: Shown; skin: Skin }
interface Solid { lo: number[]; hi: number[]; along: number; sides: Side[] }
interface Hit { t: number; solid: Solid; face: number }

export function paintBlock(p: Picture, b: BlockDef, boxes: readonly Box[], style: StyleId): void {
  const solids: Solid[] = boxes.map(({ at, variant, along }) => ({
    lo: [at[0] / 16, at[1] / 16, at[2] / 16 + along], hi: [at[3] / 16, at[4] / 16, at[5] / 16 + along], along,
    sides: FACES.map((face) => { const shown = shownOn(b, variant, face), pour = style === "toon" ? pourSkin(shown.tile, face === 2) : null; return { shown, skin: pour ?? skinOf(style, shown.tile, () => tileOf(shown.tile)) }; }),
  }));
  let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
  for (const s of solids) for (const x of [s.lo[0], s.hi[0]]) for (const y of [s.lo[1], s.hi[1]]) for (const z of [s.lo[2], s.hi[2]]) {
    const u = dot(RIGHT, x, y, z), v = dot(UP, x, y, z); x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v);
  }
  // A full cube fills the picture. Small things come closer, but not so far that a lantern looks as big as a house.
  const whole = Math.SQRT2 * 1.03 + (style === "toon" ? 0.08 : 0), span = Math.max(x1 - x0, (y1 - y0) * 0.98, whole / 1.55) * (style === "toon" ? 1.09 : 1.03), n = p.size * FINE, step = span / n, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  const spot: Spot = [0, 0, 0, 0, 0], shade = SHADE[style], hits: Hit[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = mx + (i + 0.5 - n / 2) * step, v = my - (j + 0.5 - n / 2) * step, from = [0, 1, 2].map((k) => RIGHT[k] * u + UP[k] * v - IN[k] * 4);
    hits.length = 0;
    for (const solid of solids) {
      let near = -1e9, far = 1e9, axis = 0;
      for (let k = 0; k < 3; k++) { const a = (solid.hi[k] - from[k]) / IN[k], z = (solid.lo[k] - from[k]) / IN[k]; if (a > near) { near = a; axis = k; } far = Math.min(far, z); }
      if (near < far) hits.push({ t: near, solid, face: axis });
    }
    if (!hits.length) continue;
    hits.sort((a, c) => a.t - c.t);
    let left = 1, r = 0, g = 0, bl = 0;
    for (const { t, solid, face } of hits) {
      const x = from[0] + IN[0] * t, y = from[1] + IN[1] * t, z = from[2] + IN[2] * t - solid.along, in01 = (c: number): number => Math.max(0, Math.min(0.99999, c));
      const [tx, ty] = placeOnTile(FACES[face], in01(face === 0 ? z : x), in01(face === 1 ? z : y)), { shown, skin } = solid.sides[face];
      skin(...unturned(shown, tx, ty), spot);
      if (spot[3] < 0.06) continue;
      let k = shade[face] * (1 - spot[4]) + spot[4];
      if (style === "toon") { const edge = Math.min(solid.hi[0] - x, solid.hi[1] - y, solid.hi[2] - z - solid.along + 0) + Math.max(0, 0); if (edge > 0.004 && edge < 0.035) k *= 1.16; }
      if (style === "real") k *= 0.86 + 0.14 * Math.min(1, y * 1.6 + 0.2);
      const a = left * (spot[3] > 0.9 ? 1 : spot[3]);
      r += spot[0] * k * a; g += spot[1] * k * a; bl += spot[2] * k * a; left -= a;
      if (left < 0.02) break;
    }
    const a = 1 - left;
    if (a > 0) p.add(Math.floor(i / FINE), Math.floor(j / FINE), Math.min(255, r / a), Math.min(255, g / a), Math.min(255, bl / a), a);
  }
}
