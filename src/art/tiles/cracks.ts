/** The ten steps of cracks while digging: jagged lines that start in the middle, fork, and reach the rim last. */
import { blank, each, ink, put, shade, SIDE, type Tile } from "./tile";

export const CRACK_STEPS = 10;
/** Lines as steps from texel to texel, `at` tells when the first texel breaks, `pace` how many steps the next one takes. */
export const LINES: readonly { at: number; pace: number; way: string }[] = [
  { at: 0, pace: 0.95, way: "7,7 6,6 6,5 5,4 5,3 4,2 4,1 3,0" },
  { at: 0, pace: 0.9, way: "8,7 9,6 10,6 11,5 11,4 12,3 13,3 14,2 15,2" },
  { at: 0.6, pace: 0.9, way: "7,8 6,9 5,9 4,10 3,11 3,12 2,13 1,14 1,15" },
  { at: 1.2, pace: 0.9, way: "8,8 9,9 9,10 10,11 11,12 11,13 12,14 12,15" },
  { at: 2, pace: 0.95, way: "6,7 5,7 4,6 3,6 2,7 1,7 0,6" },
  { at: 3, pace: 0.95, way: "11,7 12,7 13,8 14,8 15,9" },
  { at: 4, pace: 1, way: "8,11 8,12 7,13 7,14 6,15" },
  { at: 4.4, pace: 1, way: "6,2 7,1 7,0" }, { at: 5, pace: 1, way: "10,3 10,2 9,1" },
  { at: 5.6, pace: 1, way: "2,10 1,10 0,11" }, { at: 6, pace: 0.9, way: "12,12 13,11 14,12 15,12" },
  { at: 6.5, pace: 0.8, way: "4,8 3,8 2,9" }, { at: 6.8, pace: 0.8, way: "9,4 8,3 9,3" }, { at: 7, pace: 0.8, way: "13,5 14,5 15,6" }, { at: 7.4, pace: 0.7, way: "6,11 5,12 5,13" }, { at: 7.8, pace: 0.6, way: "2,3 1,3 1,4 0,4" },
];
/** The step, counted from 0, at which a texel breaks; 99 for one that never does. */
export const BREAKS = new Float32Array(SIDE * SIDE).fill(99);
for (const { at, pace, way } of LINES) way.split(" ").forEach((p, n) => { const [x, y] = p.split(",").map(Number); BREAKS[y * SIDE + x] = Math.min(BREAKS[y * SIDE + x], at + n * pace); });

/** Step 0 to 9 as a dark drawing on nothing. Old cracks are darker than new ones, and below a line its lip catches a little light. */
export function cracks(step: number): Tile {
  const open = (x: number, y: number): number => (x < 0 || y < 0 || x >= SIDE || y >= SIDE ? -1 : step + 1 - BREAKS[y * SIDE + x]);
  return each(blank(), (x, y, i, out) => {
    const age = open(x, y);
    if (age > 0) put(out, i, ink(age > 2.5 ? "#0b0908d8" : age > 1 ? "#110e0db8" : "#1a161490"));
    else if (open(x, y - 1) > 2 || (step > 5 && open(x - 1, y) > 4)) put(out, i, ink(step > 6 ? "#0c0a094c" : "#ffffff30"));
    else if (step > 7 && (open(x + 1, y) > 5 || open(x, y + 1) > 6)) { put(out, i, ink("#0c0a0940")); shade(out, i, 1); }
  });
}
