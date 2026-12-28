/** Contact sheets for a scout: one moment in several styles on one picture. */
import { LINEAR, toByte } from "./masks.mjs";

const DARK = [16, 24, 32];
/**
 * The size of a sheet of `n` pictures and their places as [x, y, width, height]. Every picture is half as wide as the film
 * whatever their number, so that two sheets can be compared: two side by side, three in a row, four in quarters.
 */
export function places(n, [w, h], line = 6) {
  if (n === 1) return { size: [w, h], at: [[0, 0, w, h]] };
  const columns = n <= 3 ? n : 2, rows = Math.ceil(n / columns), wide = Math.floor((w - line) / 2), high = Math.floor((h - line) / 2);
  return { size: [columns * (wide + line) - line, rows * (high + line) - line], at: Array.from({ length: n }, (_, i) => [(i % columns) * (wide + line), Math.floor(i / columns) * (high + line), wide, high]) };
}
/** Whole pictures of `film` size, each made smaller and set into its place: { size, data }. Every new pixel is the mean light of what it covers. */
export function sheet(pictures, film) {
  const { size, at } = places(pictures.length, film), out = Buffer.alloc(size[0] * size[1] * 4), [w, h] = film;
  if (pictures.length === 1) { pictures[0].copy(out); return { size, data: out }; }
  for (let j = 0; j < out.length; j += 4) { out[j] = DARK[0]; out[j + 1] = DARK[1]; out[j + 2] = DARK[2]; out[j + 3] = 255; }
  at.forEach(([x0, y0, wide, high], n) => {
    const from = pictures[n], across = covers(w, wide), down = covers(h, high);
    for (let y = 0; y < high; y++) for (let x = 0; x < wide; x++) {
      const sum = [0, 0, 0];
      for (const [row, a] of down[y]) for (const [col, b] of across[x]) { const i = (row * w + col) * 4, k = a * b; sum[0] += LINEAR[from[i]] * k; sum[1] += LINEAR[from[i + 1]] * k; sum[2] += LINEAR[from[i + 2]] * k; }
      const j = ((y0 + y) * size[0] + x0 + x) * 4;
      for (let k = 0; k < 3; k++) out[j + k] = toByte(sum[k]);
    }
  });
  return { size, data: out };
}
/** Which old pixels, and how much of each, lie under every one of `to` new ones. */
function covers(from, to) {
  const step = from / to;
  return Array.from({ length: to }, (_, i) => { const a = i * step, b = a + step, list = []; for (let k = Math.floor(a); k < Math.min(from, Math.ceil(b - 1e-9)); k++) list.push([k, (Math.min(b, k + 1) - Math.max(a, k)) / step]); return list; });
}
