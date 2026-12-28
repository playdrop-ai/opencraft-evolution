/** A drawing of 16 x 16 as something with a belly: the outline a brush would give it, round at the rim, coloured like the drawing. */
import { enlarged } from "../../art/styles/toon";
import type { Tile } from "../../art/tiles/tile";
import type { Prim } from "./prims";

const N = 64, REACH = 11;
export interface Puff { prim: Prim; color(x: number, y: number): string }

/** `wide` metres across the whole drawing, `thick` metres at the belly, standing on y = 0 where the drawing ends. */
export function puff(tile: Tile, wide: number, thick: number): Puff {
  const p = enlarged(tile, N, false), solid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < N && y < N && p[(y * N + x) * 4 + 3] > 50;
  // Signed distance to the rim, in cells.
  const far = new Float32Array(N * N); let low = N;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const own = solid(x, y); let best = REACH;
    if (own) low = Math.min(low, N - 1 - y);
    for (let j = -REACH; j <= REACH; j++) for (let i = -REACH; i <= REACH; i++) { const d = Math.hypot(i, j); if (d < best && solid(x + i, y + j) !== own) best = d; }
    far[y * N + x] = own ? -best + 0.5 : best - 0.5;
  }
  const cell = wide / N, half = thick / 2, round = Math.min(half, cell * REACH * 0.8);
  const spot = (x: number, y: number): [number, number] => [Math.max(0, Math.min(N - 1.001, x / cell + N / 2 - 0.5)), Math.max(0, Math.min(N - 1.001, N - low - y / cell - 0.5))];
  const rim = (x: number, y: number): number => {
    const [a, b] = spot(x, y), i = Math.floor(a), j = Math.floor(b), u = a - i, w = b - j, at = (n: number, m: number): number => far[Math.min(N - 1, m) * N + Math.min(N - 1, n)];
    return ((at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - w) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * w) * cell;
  };
  const d = (x: number, y: number, z: number): number => {
    const a = rim(x, y) + round, b = Math.abs(z) - (half - round);
    return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(0, Math.max(a, b)) - round;
  };
  const hex = (n: number): string => n.toString(16).padStart(2, "0"), rows = N - low;
  return {
    prim: { bone: 0, d, min: [-wide / 2, 0, -half], max: [wide / 2, rows * cell, half], half, boxes: [{ c: [0, (rows * cell) / 2, 0], h: [wide * 0.3, rows * cell * 0.4, half], m: [1, 0, 0, 0, 1, 0, 0, 0, 1], bone: 0 }], exact: () => { throw new Error("a drawing has no plain mesh"); } },
    color(x, y) { const [a, b] = spot(x, y), i = (Math.round(b) * N + Math.round(a)) * 4; let n = i; for (let r = 1; p[n + 3] < 50 && r < 6; r++) for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) { const m = ((Math.round(b) + dy) * N + Math.round(a) + dx) * 4; if (p[m + 3] >= 50) { n = m; break; } } return `#${hex(p[n])}${hex(p[n + 1])}${hex(p[n + 2])}`; },
  };
}
