/**
 * Toon: a drawing of 16 x 16 texels painted large. Every colour of the drawing becomes a shape with a soft round outline,
 * the way a painter would copy it with a brush: near the border of two texels the colour that weighs more wins, and where
 * two very different colours meet, the brush leaves a thin dark line.
 */
import { bled } from "../tiles/pack";
import { light, SIDE, type Tile } from "../tiles/tile";

/** How far a texel reaches into its neighbours, in texels. More makes rounder shapes and loses single specks. */
const REACH = 0.62;
/** Colours closer than this are one pour. */
const SAME = 10;
/** Coverage and light of its own share the fourth byte: 0 is a hole, 128 a plain texel, 255 a flame. */
export const HOLE_BELOW = 0.25;

/** `size` x `size` RGBA bytes, first row up. `goesOn`: the drawing meets itself at its edges, so the shapes must close there. */
export function enlarged(t: Tile, size: number, goesOn: boolean): Uint8Array {
  const rgb = bled(t), n = SIDE * SIDE, label = new Int16Array(n), colors: number[][] = [], shine: number[] = [], count: number[] = [];
  for (let i = 0; i < n; i++) {
    if (t.alpha[i] < 60) { label[i] = -1; continue; }
    const c = [rgb[i * 4], rgb[i * 4 + 1], rgb[i * 4 + 2]], g = t.glow[i];
    let k = colors.findIndex((o, j) => Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) + Math.abs(o[2] - c[2]) < SAME && Math.abs(shine[j] - g) < 40);
    if (k < 0) { k = colors.length; colors.push(c); shine.push(g); count.push(0); }
    label[i] = k; count[k]++;
  }
  const out = new Uint8Array(size * size * 4), step = SIDE / size, weight = new Float32Array(colors.length + 1), touched: number[] = [], fall = 1 / (2 * REACH * REACH), hole = colors.length;
  // Five weights per place along one side: what a texel two steps away or nearer has to say there. The same for rows and columns.
  const near = Float64Array.from({ length: size * 5 }, (_, i) => { const p = (Math.floor(i / 5) + 0.5) * step - 0.5; return Math.exp(-((Math.round(p) + (i % 5) - 2 - p) ** 2) * fall); });
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const px = (x + 0.5) * step - 0.5, py = (y + 0.5) * step - 0.5, x0 = Math.round(px), y0 = Math.round(py);
    touched.length = 0;
    for (let b = y0 - 2; b <= y0 + 2; b++) for (let a = x0 - 2; a <= x0 + 2; a++) {
      const off = a < 0 || b < 0 || a >= SIDE || b >= SIDE;
      const at = goesOn ? ((b + SIDE) % SIDE) * SIDE + ((a + SIDE) % SIDE) : Math.max(0, Math.min(SIDE - 1, b)) * SIDE + Math.max(0, Math.min(SIDE - 1, a));
      const k = off && !goesOn && label[at] < 0 ? hole : label[at] < 0 ? hole : label[at], w = near[x * 5 + a - x0 + 2] * near[y * 5 + b - y0 + 2];
      if (!weight[k]) touched.push(k);
      weight[k] += w;
    }
    // The strongest colour wins; the next one only shows in a border as thin as two texels of the picture.
    let first = -1, second = -1;
    for (const k of touched) if (first < 0 || weight[k] > weight[first]) { second = first; first = k; } else if (second < 0 || weight[k] > weight[second]) second = k;
    const lead = second < 0 ? 1 : (weight[first] - weight[second]) / (weight[first] + weight[second]), share = Math.min(1, 0.5 + lead * (size / SIDE) * 0.9);
    const i = (y * size + x) * 4, A = first === hole ? second : first, one = colors[A] ?? [0, 0, 0], two = second < 0 || second === hole || first === hole ? one : colors[second];
    const gap = Math.abs(light({ r: one[0], g: one[1], b: one[2] }) - light({ r: two[0], g: two[1], b: two[2] })), line = gap > 42 ? 1 - Math.max(0, 1 - lead * (size / SIDE) * 0.55) * 0.3 : 1;
    for (let c = 0; c < 3; c++) out[i + c] = Math.round((one[c] * share + two[c] * (1 - share)) * line);
    const solid = first === hole ? 1 - share : second === hole ? share : 1, glow = A < 0 || A === hole ? 0 : shine[A] ?? 0;
    out[i + 3] = Math.round(solid * (128 + (glow / 255) * 127));
    for (const k of touched) weight[k] = 0;
  }
  return out;
}
