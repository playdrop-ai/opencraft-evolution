/** Several pictures in one: four styles in the quarters of the screen, or side by side. */
import { easing } from "./path.mjs";
import { LINEAR, toByte } from "./masks.mjs";

const DARK = [16, 24, 32];
export const LAYOUTS = ["quarters", "columns", "slants"];

/**
 * split: { panes: [key, ...], layout, fit, line, open, ease, slant }
 *   layout  "quarters" (four), "columns" or "slants" (any number, side by side)
 *   fit     "window": each pane shows its own part of the one picture, so the scene runs on across the lines
 *           "whole": each pane shows the whole picture at half size (quarters only)
 *           "each": columns and slants show the same part of the picture, the one around `hero`, so whoever is there stands in every pane
 *   hero    for that: where in the picture that is, from 0 (left) to 1 (right), default 0.5
 *   line    width of the dark line between panes in pixels of a film that is 1080 high, smaller in a draft, default 12
 *   open    frames in which the panes slide into place; before that the first pane fills the screen. With fit: "whole" the lens
 *           draws back instead: one picture, still in full size, shrinks into its quarter and the three others come in around it
 *   first   for that: the key of the pane it begins with. Without it the first of `panes`
 *   shut    { at, over }: columns and slants slide out again the way they came, from frame `at` of the split on, until the first pane fills the picture
 */
export class Splitter {
  constructor(split, [w, h]) {
    const { panes, layout = "quarters", fit = "window", line: full = 12, open = 0, ease = "punch", slant = 12, shut = null, first = panes[0], hero = 0.5 } = split;
    const line = Math.max(2, Math.round((full * h) / 1080));
    if (!LAYOUTS.includes(layout)) throw new Error(`Unknown layout "${layout}". Known: ${LAYOUTS.join(", ")}`);
    if (layout === "quarters" && panes.length !== 4) throw new Error("Quarters need four panes");
    if (fit === "whole" && (layout !== "quarters" || w % 4 || h % 4)) throw new Error('fit: "whole" is for quarters, in a picture whose width and height divide by 4');
    if (!["window", "whole", "each"].includes(fit) || (fit === "each" && layout === "quarters")) throw new Error(`A split of ${layout} has no fit "${fit}"`);
    if (!panes.includes(first)) throw new Error(`The split has no pane "${first}" to begin with`);
    if (shut && (layout === "quarters" || !(shut.at >= open + 3 * (panes.length - 2) && shut.over > 0))) throw new Error("`shut: { at, over }` closes columns or slants that stand open, so it begins when all of them do");
    Object.assign(this, { panes, layout, fit, line, open, shut, w, h, hero, first: panes.indexOf(first) }); this.ease = easing(ease); this.lean = Math.tan((slant * Math.PI) / 180);
  }
  /** `pictures` in the order of the panes, `step` frames since the split began. */
  draw(pictures, step, out) {
    if (this.fit === "whole") return step + 1 < this.open ? this.back(pictures, this.ease((step + 1) / this.open), out) : this.small(pictures, out);
    const { w, h, line, panes, layout } = this, n = panes.length, k = this.open ? this.ease(Math.min(1, (step + 1) / this.open)) : 1, half = line / 2;
    // Lines wait outside the picture and slide in.
    if (layout === "quarters") {
      const mx = w + half - (w / 2 + half) * k, my = h + half - (h / 2 + half) * k;
      for (let y = 0, j = 0; y < h; y++) for (let x = 0; x < w; x++, j += 4) {
        const dx = x + 0.5 - mx, dy = y + 0.5 - my;
        this.put(out, j, Math.abs(dx) < half || Math.abs(dy) < half ? null : pictures[(dx > 0 ? 1 : 0) + (dy > 0 ? 2 : 0)]);
      }
      return out;
    }
    const lean = layout === "slants" ? this.lean : 0, spare = h * lean, edges = Array.from({ length: n - 1 }, (_, i) => {
      const rest = (w * (i + 1)) / n, out = w + spare + half, come = this.open ? this.ease(Math.min(1, Math.max(0, (step + 1 - i * 3) / this.open))) : 1;
      // The last line leaves first, each before it a little later, and the first one is out when the time is over.
      const late = this.shut ? Math.min(3, this.shut.over / (3 * n)) : 0, gone = this.shut ? this.ease(Math.min(1, Math.max(0, (step - this.shut.at + 1 - (n - 2 - i) * late) / (this.shut.over - (n - 2) * late)))) : 0;
      return out - (out - rest) * come * (1 - gone);
    });
    // How far each pane moves its picture, so that what stands at `hero` comes into its own middle.
    const hold = (v) => Math.min(w, Math.max(0, v)), moved = pictures.map((_, i) => (this.fit === "each" ? Math.round((hold(edges[i - 1] ?? 0) + hold(edges[i] ?? w)) / 2 - this.hero * w) : 0));
    for (let y = 0, j = 0; y < h; y++) {
      const shift = (h / 2 - y - 0.5) * lean;
      for (let x = 0; x < w; x++, j += 4) {
        let pane = 0, near = Infinity;
        for (const e of edges) { const d = x + 0.5 - (e + shift); if (d > 0) pane++; near = Math.min(near, Math.abs(d)); }
        this.put(out, j, near < half ? null : pictures[pane], moved[pane] && (Math.min(w - 1, Math.max(0, x - moved[pane])) - x) * 4);
      }
    }
    return out;
  }
  put(out, j, from, aside = 0) {
    if (from) { const i = j + aside; out[j] = from[i]; out[j + 1] = from[i + 1]; out[j + 2] = from[i + 2]; } else { out[j] = DARK[0]; out[j + 1] = DARK[1]; out[j + 2] = DARK[2]; }
    out[j + 3] = 255;
  }
  /**
   * The lens draws back from one pane to all four: `k` of the way. The four hang side by side as one large picture of twice the
   * size, and what one sees of it grows from a single pane to the whole. Each new pixel is the mean light of four spots.
   */
  back(pictures, k, out) {
    const { w, h, line } = this, see = 1 + k, u0 = (this.first % 2 ? 1.5 : 0.5) * (1 - k) + k, v0 = (this.first > 1 ? 1.5 : 0.5) * (1 - k) + k, half = (line / 2) * k * see, left = u0 * w - (w * see) / 2, top = v0 * h - (h * see) / 2, d = see / 4;
    const spots = (n, from, size) => Array.from({ length: n }, (_, i) => { const at = from + (i + 0.5) * see, gap = Math.abs(at - size) < half, far = at >= size ? 1 : 0, local = (p) => Math.min(size - 1, Math.max(0, Math.floor(p - far * size))); return { gap, far, a: local(at - d), b: local(at + d) }; });
    const cols = spots(w, left, w), rows = spots(h, top, h);
    for (let y = 0, j = 0; y < h; y++) for (let x = 0; x < w; x++, j += 4) {
      const c = cols[x], r = rows[y];
      if (c.gap || r.gap) { this.put(out, j, null); continue; }
      const from = pictures[c.far + r.far * 2], ra = r.a * w * 4, rb = r.b * w * 4, ca = c.a * 4, cb = c.b * 4;
      for (let i = 0; i < 3; i++) out[j + i] = toByte((LINEAR[from[ra + ca + i]] + LINEAR[from[ra + cb + i]] + LINEAR[from[rb + ca + i]] + LINEAR[from[rb + cb + i]]) / 4);
      out[j + 3] = 255;
    }
    return out;
  }
  /** Four whole pictures at half size: every new pixel is the mean light of the four it stands for. */
  small(pictures, out) {
    const { w, h, line } = this, half = line / 2, w2 = w / 2, h2 = h / 2, row = w * 4;
    for (let y = 0, j = 0; y < h; y++) for (let x = 0; x < w; x++, j += 4) {
      if (Math.abs(x + 0.5 - w2) < half || Math.abs(y + 0.5 - h2) < half) { this.put(out, j, null); continue; }
      const from = pictures[(x >= w2 ? 1 : 0) + (y >= h2 ? 2 : 0)], i = (y % h2) * 2 * row + (x % w2) * 8;
      for (let k = 0; k < 3; k++) out[j + k] = toByte((LINEAR[from[i + k]] + LINEAR[from[i + 4 + k]] + LINEAR[from[i + row + k]] + LINEAR[from[i + row + 4 + k]]) / 4);
      out[j + 3] = 255;
    }
    return out;
  }
}
