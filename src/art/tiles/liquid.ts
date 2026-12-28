/** What moves: water and lava, in frames that go round without a jump. */
import { rnd } from "../noise";
import { deal, shifted, SIDE, type Tile } from "./tile";

export const WATER_FRAMES = 16, LAVA_FRAMES = 16;
const TAU = Math.PI * 2;
/** Noise in a tile that wraps in both directions and in time. `wide` texels of smear along x. */
function swell(seed: number, frame: number, frames: number, wide: number, tall: number): Float32Array {
  const out = new Float32Array(SIDE * SIDE), turn = (frame / frames) * TAU;
  // Every texel breathes at its own phase, and neighbours are averaged: patches come and go in place.
  const at = (x: number, y: number): number => { const u = (x + 64) % SIDE, v = (y + 64) % SIDE; return Math.sin(turn + rnd(u, v, seed) * TAU) * (0.6 + 0.4 * rnd(u, v, seed + 1)) + Math.sin(turn * 2 + rnd(u, v, seed + 2) * TAU) * 0.35; };
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    let sum = 0, all = 0;
    for (let j = -tall; j <= tall; j++) for (let i = -wide; i <= wide; i++) { const k = (1 - Math.abs(i) / (wide + 1)) * (1 - Math.abs(j) / (tall + 1)); sum += at(x + i, y + j) * k; all += k; }
    out[y * SIDE + x] = sum / all;
  }
  return out;
}
/** Still water: broad calm blue with a few short bright wrinkles. */
export const water = (frame: number): Tile => deal(swell(701, frame, WATER_FRAMES, 3, 1), ["#2c62a8", "#326cb2", "#3a77bd", "#4685c7", "#689fd4"], [22, 36, 28, 11, 3]);
/** Running water: the same blue in streaks, one texel lower in every frame. */
export const waterFlow = (frame: number): Tile => shifted(deal(swell(711, 0, WATER_FRAMES, 0, 4), ["#2c62a8", "#326cb2", "#3a77bd", "#4f8dce", "#83b4e0"], [22, 34, 28, 12, 4]), 0, frame);
const HOT = ["#8f2106*6", "#bb3a08*7", "#dd5f10*8", "#f28a20*9", "#ffb93e*9", "#ffe27a*9"];
export const lava = (frame: number): Tile => deal(swell(721, frame, LAVA_FRAMES, 2, 2), HOT, [10, 22, 28, 22, 13, 5]);
export const lavaFlow = (frame: number): Tile => shifted(deal(swell(731, 0, LAVA_FRAMES, 1, 3), HOT, [12, 24, 28, 20, 12, 4]), 0, frame);
/** The warm ring in the Well: clear teal with bright threads, and a light of its own. */
export const GLOW_FRAMES = 8;
export const glowspring = (frame: number): Tile => deal(swell(741, frame, GLOW_FRAMES, 2, 1), ["#0f6f74*4", "#178f92*5", "#2bb3b0*6", "#63d8cc*8", "#c4fff0*9"], [18, 32, 28, 16, 6]);
