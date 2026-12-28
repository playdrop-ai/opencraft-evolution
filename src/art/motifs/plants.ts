/** Seven plants, each drawn once. Ink 0 is the plant's own material; the others come from the shared stock. */
import { clamp, fract, tri } from "../noise";
import { addTone, type Painter } from "../paint";
import { curve, Drawing, type Point } from "../draw";

const TAU = Math.PI * 2;
/** Point and direction at share t of a path. */
function along(path: readonly Point[], t: number): { x: number; y: number; a: number } {
  const k = clamp(t) * (path.length - 1), i = Math.min(path.length - 2, Math.floor(k)), f = k - i, p = path[i], q = path[i + 1];
  return { x: p[0] + (q[0] - p[0]) * f, y: p[1] + (q[1] - p[1]) * f, a: Math.atan2(q[1] - p[1], q[0] - p[0]) };
}

/** Flat ribbons that rise, then fold back over themselves like a tied bow. */
export const ribbonReed = (() => {
  const g = new Drawing();
  const ribbon = (path: Point[], w: number, tone: number) => g.stroke(curve(path), w, w * 0.72, {
    tone, toneEnd: tone + 0.22, shade: 0.12, round: 0.012, thick: 0.35,
    detail: (d, s, q, b) => { if (fract(s * 3.2 + 0.1) < 0.2 && s > 0.3) d.accent = 0.85; if (b.fine) addTone(d, (tri(q * 3) - 0.5) * 0.16 - (Math.abs(q) > 0.8 ? 0.12 : 0)); },
  });
  ribbon([[0.44, 0], [0.34, 0.3], [0.2, 0.52], [0.09, 0.48], [0.1, 0.34]], 0.06, 0.18);
  ribbon([[0.6, 0], [0.7, 0.34], [0.84, 0.6], [0.94, 0.55], [0.9, 0.38]], 0.06, 0.2);
  ribbon([[0.5, 0], [0.42, 0.4], [0.3, 0.76], [0.2, 0.86], [0.13, 0.76], [0.2, 0.66]], 0.075, 0.38);
  ribbon([[0.55, 0], [0.62, 0.42], [0.7, 0.78], [0.8, 0.88], [0.87, 0.77], [0.79, 0.68]], 0.075, 0.42);
  ribbon([[0.52, 0], [0.5, 0.5], [0.53, 0.86], [0.6, 0.96], [0.66, 0.9], [0.6, 0.8]], 0.085, 0.55);
  return g;
})();

/** Fluted bells hanging from bent stalks. Inks: 1 stem, 2 gill. */
export const bellcap = (() => {
  const g = new Drawing();
  const bell = (root: number, cx: number, cy: number, r: number, tone: number) => {
    g.stroke(curve([[root, 0], [root + (cx - root) * 0.2, cy * 0.5], [cx + r * 0.15, cy + r * 0.2]]), r * 0.34, r * 0.24, { ink: 2, tone: 0.45, toneEnd: 0.65, shade: 0.3 });
    // The inside of the bell shows below the hem.
    g.blob(cx, cy - r * 0.42, r * 0.92, r * 0.26, 0, { ink: 2, tone: 0.2, shade: 0.05, detail: (d, _s, q) => addTone(d, (tri(q * 5) - 0.5) * 0.5) });
    const hem: Point[] = [];
    for (let i = 0; i <= 12; i++) { const t = i / 12; hem.push([cx - r + t * 2 * r, cy - r * 0.42 - (i % 4 === 2 ? 0.22 : i % 2 ? 0.13 : 0) * r + Math.abs(t - 0.5) * r * 0.2]); }
    const dome = curve([[cx + r, cy - r * 0.32], [cx + r * 0.72, cy + r * 0.2], [cx + r * 0.46, cy + r * 0.86], [cx, cy + r * 1.12], [cx - r * 0.46, cy + r * 0.86], [cx - r * 0.72, cy + r * 0.2], [cx - r, cy - r * 0.32]]);
    g.poly([...hem, ...dome], {
      tone: tone - 0.12, toneEnd: tone + 0.2, shade: 0.24, round: r * 0.7, thick: 0.9,
      detail: (d, s, q, b) => { const k = q / (1.15 - s * 0.75), flute = tri(k * 2.5 + 0.5); addTone(d, (flute - 0.5) * 0.24); if (s > 0.12 && s < 0.24) d.accent = 0.75; if (b.fine) d.height += flute * 0.08; },
    });
  };
  bell(0.42, 0.2, 0.36, 0.15, 0.34);
  bell(0.58, 0.8, 0.46, 0.17, 0.44);
  bell(0.5, 0.48, 0.68, 0.225, 0.56);
  return g;
})();

/** A ball of soft spines on a toothed stalk. Ink 1 is the stem. */
export const puffthistle = (() => {
  const g = new Drawing();
  const stem = curve([[0.5, 0], [0.47, 0.25], [0.5, 0.52]]);
  g.stroke(stem, 0.05, 0.04, { ink: 1, tone: 0.4, shade: 0.3 });
  for (const [t, dir, len] of [[0.12, 1, 0.34], [0.2, -1, 0.36], [0.55, 1, 0.24], [0.66, -1, 0.22]] as const) {
    const p = along(stem, t), tip: Point = [p.x + dir * len, p.y + len * 0.42], pts: Point[] = [[p.x, p.y - 0.02]];
    for (let i = 1; i <= 5; i++) { const k = i / 6, w = 0.075 * (1 - k * 0.8) * (i % 2 ? 1.25 : 0.5); pts.push([p.x + dir * len * k, p.y + len * 0.42 * k * k - w]); }
    pts.push(tip);
    for (let i = 5; i >= 1; i--) { const k = i / 6, w = 0.075 * (1 - k * 0.8) * (i % 2 ? 0.5 : 1.25); pts.push([p.x + dir * len * k, p.y + len * 0.42 * k * k + w]); }
    g.poly(pts, { ink: 1, tone: 0.35 + t * 0.3, toneEnd: 0.62, shade: 0.12, round: 0.02 });
  }
  const cx = 0.5, cy = 0.7;
  for (let i = 0; i < 22; i++) { const a = (i / 22) * TAU, r = i % 2 ? 0.285 : 0.235; g.stroke([[cx + Math.cos(a) * 0.12, cy + Math.sin(a) * 0.12], [cx + Math.cos(a) * r, cy + Math.sin(a) * r]], 0.05, 0.008, { tone: 0.35, toneEnd: 0.85, shade: 0.15, round: 0.02 }); }
  g.blob(cx, cy, 0.185, 0.185, 0, {
    tone: 0.52, shade: 0.34, round: 0.18, thick: 1,
    detail: (d, s, q, b) => { const a = Math.atan2(s * 2 - 1, q), r = Math.hypot(s * 2 - 1, q); const k = tri((a / TAU) * 14 + r * 2.4); addTone(d, (k - 0.5) * (b.fine ? 0.42 : 0.22) * (0.4 + r)); d.height += k * 0.08; },
  });
  g.poly([[0.43, 0.5], [0.5, 0.455], [0.57, 0.5], [0.545, 0.56], [0.455, 0.56]], { ink: 1, tone: 0.5, shade: 0.2 });
  return g;
})();

/**
 * The same fern set by hand on sixteen squares, for the looks that have no finer ones. A plant is three crossed cards that
 * show this picture both ways round, so the curl keeps to its own half: two of them stand beside each other and never close
 * to a ring. r root, s stem, b and l frond, g the light at the tips.
 */
const FERN_16 = [
  "..lllll.........", ".lbbbbbs........", ".bb...ss........", ".bb...ss........", ".lbb..ss........", "...g..ss........", ".......ss.......", ".......ss....g..",
  ".......ss..lbb..", ".g.....ssbbbb...", ".bbl...ssbb.....", "..bbbb.ss.......", "....bbbss...lg..", ".......ssbbbb...", ".......rrbb.....", ".......rr.......",
];
const FERN_TONE: Record<string, number> = { r: 0.04, s: 0.26, b: 0.5, l: 0.74, g: 1 };
const fernBySquares: Painter = (d, u, v) => {
  const k = FERN_16[15 - Math.min(15, Math.floor(v * 16))][Math.min(15, Math.floor(u * 16))];
  d.alpha = k === "." ? 0 : 1; if (k === ".") return;
  d.ink = 0; d.tone = FERN_TONE[k]; d.height = k === "s" || k === "r" ? 0.45 : 0.6;
  if (k === "g") { d.glow = 1; d.accent = 1; }
};

/** The fern that all looks draw: one stem that curls over at the top, from the root on. */
export const FERN_STEM = curve([[0.47, 0], [0.5, 0.2], [0.56, 0.42], [0.62, 0.62], [0.58, 0.8], [0.43, 0.88], [0.31, 0.8], [0.32, 0.69], [0.42, 0.66], [0.46, 0.73]]);
/** And its fronds from the lowest up: foot on the stem, tip, half width, tone. Each bows up by FERN_BOW between foot and tip. */
export const FERN_FRONDS = ([[0.07, 0.05, 0.27, 0.084, 0.2], [0.08, 0.93, 0.25, 0.086, 0.24], [0.24, 0.1, 0.56, 0.08, 0.36], [0.26, 0.95, 0.52, 0.082, 0.4], [0.42, 0.93, 0.8, 0.066, 0.52]] as const)
  .map(([from, x, y, wide, tone]) => { const p = along(FERN_STEM, from); return { foot: [p.x, p.y] as Point, tip: [x, y] as Point, wide, tone }; });
export const FERN_BOW = 0.075;

/** Solid notched fronds that grow out of the stem in pairs. Dark at the root; only the tips glow. */
export const moonfern = (() => {
  const g = new Drawing();
  for (const { foot, tip, wide, tone } of FERN_FRONDS) {
    const bend: Point = [(foot[0] + tip[0]) / 2, (foot[1] + tip[1]) / 2 + FERN_BOW], spine = curve([foot, bend, tip], 8), n = spine.length - 1, up: Point[] = [], down: Point[] = [];
    // A leaf with four blunt teeth on either side, joined to the stem by a broad foot.
    spine.forEach(([x, y], i) => {
      const [ax, ay] = spine[Math.max(0, i - 1)], [bx, by] = spine[Math.min(n, i + 1)], l = Math.hypot(bx - ax, by - ay) || 1, t = i / n, w = wide * (0.35 + 1.5 * t * (1 - t) * 1.6) * (1 - t ** 5) * (i % 4 === 3 ? 0.72 : 1);
      up.push([x - ((by - ay) / l) * w, y + ((bx - ax) / l) * w]); down.push([x + ((by - ay) / l) * w, y - ((bx - ax) / l) * w]);
    });
    g.poly([...up, ...down.reverse()], { tone, round: 0.03, shade: 0.24, detail: (d, _s, _q, _b, x, y) => { const k = clamp(1 - Math.hypot(x - tip[0], y - tip[1]) / 0.13); d.tone = clamp(d.tone + k * 0.4); d.glow = clamp(k * 1.5 - 0.3); d.accent = clamp(k * 1.8 - 0.7); } });
    g.stroke(spine, 0.018, 0.008, { tone: tone + 0.3, toneEnd: 0.9 });
  }
  g.stroke(FERN_STEM, 0.078, 0.034, { tone: 0.08, toneEnd: 0.72, shade: 0.26, round: 0.03, detail: (d, s) => { d.glow = clamp((s - 0.86) * 5); d.accent = clamp((s - 0.9) * 7); } });
  const drawn = g.painter();
  return { painter: (): Painter => (d, u, v, b) => (b.min > 0.055 ? fernBySquares : drawn)(d, u, v, b) };
})();

/** Low bush of coin leaves with berries hanging in pairs. Inks: 1 stem, 2 berry. */
export const cragberry = (() => {
  const g = new Drawing();
  const twigs: Point[][] = [[[0.5, 0], [0.3, 0.2], [0.12, 0.34]], [[0.5, 0], [0.7, 0.2], [0.88, 0.36]], [[0.5, 0], [0.42, 0.32], [0.3, 0.56]], [[0.5, 0], [0.6, 0.34], [0.68, 0.6]], [[0.5, 0], [0.5, 0.36], [0.5, 0.68]]];
  for (const t of twigs) g.stroke(curve(t), 0.04, 0.02, { ink: 1, tone: 0.2 });
  const leaf = (x: number, y: number, r: number, rot: number, tone: number) => g.blob(x, y, r, r * 0.84, rot, {
    tone, shade: 0.2, round: 0.03, thick: 0.4, detail: (d, s, q, b) => { const r2 = Math.hypot(s * 2 - 1, q); if (Math.abs(q) < 0.1 && b.fine) addTone(d, 0.2); if (r2 > 0.78) addTone(d, 0.12); if (b.fine) addTone(d, (tri((s * 2 - 1 + Math.abs(q)) * 2.5) - 0.5) * 0.1); },
  });
  const spots = [[0.12, 0.34, 0], [0.24, 0.2, 1], [0.88, 0.36, 2], [0.76, 0.2, 3], [0.36, 0.34, 4], [0.64, 0.34, 5], [0.5, 0.22, 6], [0.24, 0.5, 7], [0.76, 0.52, 8], [0.38, 0.62, 9], [0.62, 0.66, 10], [0.5, 0.5, 11], [0.5, 0.76, 12]] as const;
  for (const [x, y, i] of spots) leaf(x, y, 0.098 + (i % 3) * 0.012, i * 1.7, 0.25 + y * 0.55 + (i % 2) * 0.1);
  for (const [x, y] of [[0.22, 0.31], [0.8, 0.33], [0.47, 0.36], [0.66, 0.5], [0.33, 0.46]] as const) for (const s of [-1, 1]) {
    g.stroke([[x, y + 0.09], [x + s * 0.045, y]], 0.014, 0.014, { ink: 1, tone: 0.6 });
    g.blob(x + s * 0.045, y - 0.02, 0.05, 0.056, 0, { ink: 2, tone: 0.42, shade: 0.42, round: 0.05, thick: 1, rough: -0.1, detail: (d, k, q) => { if (Math.hypot(q + 0.35, k * 2 - 1.45) < 0.26) d.accent = 0.9; } });
  }
  return g;
})();

/** A stalk of hanging seed lamps under pointed hoods. Inks: 1 stem, 2 bulb. */
export const lampwort = (() => {
  const g = new Drawing();
  for (const s of [-1, 1]) g.poly(curve([[0.5, 0.02], [0.5 + s * 0.16, 0.2], [0.5 + s * 0.38, 0.27], [0.5 + s * 0.2, 0.1], [0.5, 0]], 5), { tone: s < 0 ? 0.4 : 0.55, shade: 0.12, round: 0.03, detail: (d, k, q, b) => { if (b.fine) addTone(d, (tri(q * 4 + k * 3) - 0.5) * 0.14); } });
  const stem = curve([[0.5, 0], [0.48, 0.35], [0.52, 0.66], [0.5, 0.93]]);
  g.stroke(stem, 0.045, 0.026, { ink: 1, tone: 0.35, toneEnd: 0.6, shade: 0.3 });
  const lamp = (x: number, y: number, r: number, from: number) => {
    const p = along(stem, from);
    g.stroke(curve([[p.x, p.y], [(p.x + x) / 2, y + r * 2.5], [x, y + r * 1.4]]), 0.024, 0.02, { ink: 1, tone: 0.45 });
    g.poly(curve([[x, y - r * 1.5], [x + r * 0.82, y - r * 0.35], [x + r * 0.75, y + r * 0.7], [x, y + r * 1.1], [x - r * 0.75, y + r * 0.7], [x - r * 0.82, y - r * 0.35], [x, y - r * 1.5]], 5), {
      ink: 2, tone: 0.55, shade: 0.12, round: r * 0.8, thick: 1, glow: 1,
      detail: (d, s, q) => { d.tone = clamp(0.95 - Math.hypot(q, s * 2 - 0.9) * 0.55); d.glow = clamp(1.1 - Math.hypot(q, s * 2 - 0.9) * 0.5); if (Math.abs(Math.abs(q) - 0.42) < 0.07) addTone(d, -0.18); },
    });
    g.poly([[x - r * 1.05, y + r * 0.35], [x - r * 0.4, y + r * 0.62], [x, y + r * 0.3], [x + r * 0.4, y + r * 0.62], [x + r * 1.05, y + r * 0.35], [x + r * 0.6, y + r * 1.25], [x, y + r * 1.65], [x - r * 0.6, y + r * 1.25]], { tone: 0.6, toneEnd: 0.8, shade: 0.24, round: r * 0.5 });
  };
  lamp(0.24, 0.52, 0.105, 0.62); lamp(0.77, 0.6, 0.11, 0.72); lamp(0.4, 0.8, 0.075, 0.97);
  return g;
})();

/** A dry broom: a sheaf of stiff rods, each hung with small gold husks. The rods reach the top edge, so a second one on top carries on. */
export const goldbroom = (() => {
  const g = new Drawing();
  const rods = [[0.42, 0.06, 0.62, 0.16], [0.58, 0.94, 0.66, 0.2], [0.45, 0.2, 0.86, 0.3], [0.56, 0.81, 0.84, 0.34], [0.47, 0.34, 0.97, 0.42], [0.53, 0.68, 0.98, 0.46], [0.5, 0.51, 0.93, 0.58]] as const;
  for (const [root, x, y, tone] of rods) {
    const path = curve([[root, 0], [root + (x - root) * 0.35, y * 0.42], [x, y]]);
    g.stroke(path, 0.042, 0.02, { tone: tone - 0.1, toneEnd: tone + 0.1, shade: 0.22, round: 0.012 });
    // Husks sit left and right by turns and grow smaller toward the tip.
    for (let i = 0; i < 6; i++) {
      const p = along(path, 0.36 + i * 0.125), side = i % 2 ? 1 : -1, r = 0.05 - i * 0.004;
      g.blob(p.x + side * r * 0.95, p.y + r * 0.5, r, r * 0.62, side * 0.7, { tone: tone + 0.24, toneEnd: tone + 0.42, shade: 0.24, round: 0.025, thick: 0.7, detail: (d, s, q) => { d.accent = Math.hypot(q, s * 2 - 1) < 0.62 ? 0.85 : 0.25; } });
    }
  }
  return g;
})();

/**
 * Hand-set 8x8 sprites for the pixel style, top row first. Letters: a deep, b mid, c light, d accent, e second accent,
 * s and t stem dark and light, dot empty. At this size a drawing made by hand beats any resampled one.
 */
export const PLANT_SPRITES: Record<string, { rows: string[]; colors: Record<string, string> }> = {
  ribbon_reed: { colors: { a: "#1e6560", b: "#36907e", c: "#72c2a0", d: "#dae2a8" }, rows: [
    ".cd..cc.",
    "c..cd..c",
    "c..bc..b",
    "...bc.b.",
    "ba.cb.a.",
    ".ab.bba.",
    "..aabb..",
    "...ab...",
  ] },
  bellcap: { colors: { a: "#66467e", b: "#a770d8", c: "#f07fc0", d: "#f6f1e0", s: "#a8946f", t: "#e6dabc", e: "#6f4a45" }, rows: [
    "...cc...",
    "..cccb..",
    "..cbcb..",
    ".ddddddc",
    "c..ts.cb",
    "cb.t..dd",
    "dd.t..s.",
    ".s.t.s..",
  ] },
  puffthistle: { colors: { a: "#66467e", b: "#a770d8", c: "#e6fff2", d: "#b6bdbd", s: "#1e6560", t: "#36907e" }, rows: [
    ".c.bb.c.",
    "..bccb..",
    ".bccdba.",
    ".bcdbba.",
    "..abba..",
    "c..tt..c",
    ".tt.stt.",
    "...ss...",
  ] },
  moonfern: { colors: { a: "#235080", b: "#12808a", e: "#4d85ae", d: "#e6fff2" }, rows: [
    ".eee....",
    "e..b....",
    "d..b....",
    "...b....",
    "...bb.d.",
    "d..bbbb.",
    ".bbb....",
    "...a....",
  ] },
  cragberry: { colors: { a: "#4b6342", b: "#7a9459", c: "#abbd76", d: "#4d85ae", e: "#12294a", s: "#4b2f38" }, rows: [
    "........",
    "...cb...",
    ".cb.bcb.",
    ".bbdab.c",
    "cbdebbdb",
    "badbbbea",
    ".absabb.",
    "...ss...",
  ] },
  lampwort: { colors: { a: "#4b6342", b: "#7a9459", c: "#abbd76", d: "#ffb45e", e: "#ffe3a6", s: "#1e6560" }, rows: [
    "...ab...",
    "..bs.bb.",
    ".b.s.ded",
    "bb.s.ded",
    "ded.s.d.",
    "ded.s...",
    ".d.asbb.",
    ".bbas...",
  ] },
  goldbroom: { colors: { a: "#6e5a26", b: "#a88c36", c: "#e0b93c", d: "#ffe58a" }, rows: [
    ".d..c.d.",
    "cb.db.bc",
    ".bcb.cb.",
    "d.bbcb.d",
    "cb.bb.bc",
    ".ab.bab.",
    "..abba..",
    "...ab...",
  ] },
};
