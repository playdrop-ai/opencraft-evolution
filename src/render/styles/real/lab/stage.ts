/** A small stage to set a camera by: known cards and balls, cubes of the main matters, a pool and a dark room, on flat ground. */
import { HEIGHT } from "../../../../contract";
import { SyntheticWorld } from "../../../core/dev/synthetic";

/** Height of the ground everything stands on. */
export const FLOOR = 50;
/** Where one stands to see the cards, the dark room and the pool. Yaw and pitch in degrees. */
export const VIEWS = {
  cards: { at: [0, FLOOR + 2.7, 6.6], look: [0, -14] }, close: { at: [-0.6, FLOOR + 1.9, 2.5], look: [0, -20] }, cave: { at: [19.5, FLOOR + 2.6, -11.6], look: [0, -8] }, mouth: { at: [19.5, FLOOR + 2.6, -17.4], look: [180, -4] }, pool: { at: [-15.5, FLOOR + 2.6, 13], look: [16, -11] }, wide: { at: [4, FLOOR + 9, 26], look: [12, -14] },
} as const;
export type ViewName = keyof typeof VIEWS;

/** `shut`: the way into the dark room is walled up, for judging a flame alone. */
export function stage(shut = false): SyntheticWorld {
  return new SyntheticWorld(7, 6, null, (w) => {
    const h = w.span / 2, wave = (x: number, z: number): number => Math.sin(x * 0.071 + 1.3) * Math.cos(z * 0.053) + 0.5 * Math.sin(x * 0.15 + z * 0.11);
    const box = (a: readonly number[], b: readonly number[], key: string): void => { for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) for (let x = a[0]; x <= b[0]; x++) w.set(x, y, z, key); };
    for (let z = -h; z < h; z++) for (let x = -h; x < h; x++) {
      // Flat in the middle, hills around it.
      const far = Math.max(0, Math.hypot(x, z) - 60) / 30, top = Math.min(HEIGHT - 30, Math.floor(FLOOR + Math.max(0, far * 7 * (0.7 + wave(x, z)))));
      for (let y = 30; y <= top; y++) w.set(x, y, z, y === top ? "mossturf" : y > top - 4 ? "loam" : "greyshale");
      const r = (Math.imul(x, 374761393) ^ Math.imul(z, 668265263)) >>> 0;
      if (top > FLOOR && r % 97 === 0) for (let i = 1; i <= 9; i++) { if (i < 6) w.set(x, top + i, z, "tallspire_trunk"); if (i > 2) for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (Math.hypot(a, b) < (10 - i) * 0.36 && (a || b || i > 5)) w.set(x + a, top + i, z + b, "tallspire_leaves"); }
    }
    // The middle: stone under the cards, a path of sand.
    box([-6, FLOOR, -2], [6, FLOOR, 2], "greyshale"); box([-6, FLOOR, 3], [6, FLOOR, 3], "palesand");
    // A row of matters, one cube each, and the corner of two walls.
    ["loam", "mossturf", "greyshale", "chalkstone", "palesand", "emberbark_trunk", "emberbark_boards", "kiln_brick", "tallspire_leaves"].forEach((k, i) => w.set(-6 + i, FLOOR + 1, -2, k));
    box([5, FLOOR + 1, -2], [6, FLOOR + 4, -2], "chalkstone"); box([7, FLOOR + 1, -2], [7, FLOOR + 4, 1], "kiln_brick");
    // A tree of the usual size beside it, whose shade falls over the grass.
    for (let i = 1; i <= 5; i++) w.set(-10, FLOOR + i, -5, "emberbark_trunk");
    for (let y = 4; y <= 7; y++) for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (Math.hypot(a, b) < (y > 5 ? 1.6 : 2.7) && !(a === 0 && b === 0 && y < 6)) w.set(-10 + a, FLOOR + y, -5 + b, "emberbark_leaves");
    // A dark room of stone with one way in and one flame.
    box([14, FLOOR + 1, -20], [25, FLOOR + 7, -8], "greyshale"); box([15, FLOOR + 1, -19], [24, FLOOR + 5, -9], "air"); if (!shut) box([19, FLOOR + 1, -8], [20, FLOOR + 3, -8], "air");
    box([14, FLOOR, -20], [25, FLOOR, -8], "greyshale");
    w.set(23, FLOOR + 1, -18, "post_lamp"); box([16, FLOOR + 1, -18], [16, FLOOR + 1, -18], "chalkstone"); w.set(18, FLOOR + 1, -18, "loam");
    // A pool: a shelf one deep, then four.
    for (let z = -4; z <= 9; z++) for (let x = -24; x <= -13; x++) { const deep = z > 5 ? 1 : z > 2 ? 2 : 5; for (let i = 0; i < deep; i++) w.set(x, FLOOR - i, z, i ? "water" : "water"); w.set(x, FLOOR - deep, z, z > 2 ? "palesand" : "greyshale"); }
    box([-20, FLOOR - 4, -1], [-19, FLOOR + 1, 0], "greyshale"); box([-24, FLOOR + 1, -5], [-20, FLOOR + 3, -5], "chalkstone");
    for (let x = -28; x < 14; x += 1) for (let z = 4; z < 30; z += 1) if (((Math.imul(x, 7349) ^ Math.imul(z, 9151)) >>> 0) % 13 === 0 && w.get(x, FLOOR, z) !== 0 && w.get(x, FLOOR + 1, z) === 0 && !(x >= -24 && x <= -13 && z < 10)) w.set(x, FLOOR + 1, z, "ribbon_reed");
  });
}
