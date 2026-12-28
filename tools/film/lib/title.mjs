/**
 * The name of the game as a thing in the world: our own lettering from the title page, laid out of small blocks. The lines
 * of the letters come from src/ui/screens/wordmark.ts, so the title in a film is always the one of the game. This file
 * holds what can be reckoned without a picture: the blocks, and the three ways in which they come together.
 *
 *   "rise"    the letters grow out of the ground one after the other
 *   "gather"  pieces of the letters come flying in, from all around and from behind, and find their places
 *   "write"   the letters are written along their lines, from the first to the last
 *
 * The first block is seen in the frame named by `on`, none before it, and `over` frames later everything stands still.
 */
import { noise } from "./masks.mjs";

/** `rim` is the colour of the inside of the O, for a flight through it: bright letters, dark rim and bright sky in turn would flicker.
 *  `small` is the second word: true sets it as the title page does, small and to the right, "under" large and in the middle for an upright picture, false leaves it away. */
export const TITLE = { yaw: 0, width: 12, on: 0, by: "rise", over: 0, lamp: null, small: true, glow: 0, rim: null, lampBlock: "lantern" };
export const TITLE_WORDS = new Set(["at", ...Object.keys(TITLE)]);
export const ENTRANCES = { rise: 72, gather: 84, write: 96 };

/** Side of a block of the lettering in units of the letters, whose capitals are 60 high. */
export const CELL = 2.5;
const CORD = 6.25, EDGE = 10;
/** The colours of the title page, see .w-edge and .w-cord in src/ui/css/screens.css. */
export const PAINT = { edge: "#15171f", cord: "#f7f1e2" };

/**
 * Blocks along the lines of a word. `strokes` are lists of points [x, y] half a unit apart, y pointing down, in units of
 * the letters; `scale` is the size of the word. Returns { x, y, deep, part, order, letter, size } for each block, with y up
 * and `order` 0..1 along the thread.
 */
export function blocksOf(strokes, { scale = 1, dx = 0, dy = 0 } = {}) {
  const cells = new Map(), whole = strokes.reduce((a, s) => a + s.length, 0), letters = lettersOf(strokes);
  let before = 0;
  strokes.forEach((points, n) => {
    points.forEach(([px, py], i) => {
      const x0 = Math.floor((px - EDGE) / CELL), x1 = Math.floor((px + EDGE) / CELL), y0 = Math.floor((py - EDGE) / CELL), y1 = Math.floor((py + EDGE) / CELL);
      for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
        const d = Math.hypot((cx + 0.5) * CELL - px, (cy + 0.5) * CELL - py);
        if (d > EDGE) continue;
        const key = cy * 4096 + cx, had = cells.get(key);
        if (!had || d < had.d) cells.set(key, { cx, cy, d, order: (before + i) / whole, letter: letters[n] });
      }
    });
    before += points.length;
  });
  return [...cells.values()].map(({ cx, cy, d, order, letter }) => {
    const part = d <= CORD ? "cord" : "edge";
    // A cord is round: its middle stands out furthest. The steps are those of blocks.
    const deep = part === "edge" ? 4 : 5 + Math.round(3 * Math.sqrt(Math.max(0, 1 - (d / (CORD + 1)) ** 2))) * 1.5;
    return { x: (cx + 0.5) * CELL * scale + dx, y: -((cy + 0.5) * CELL * scale + dy), deep: deep * scale, part, order, letter, size: CELL * scale };
  });
}
/** Where the second word stands below the first one with `small: "under"`: 0.86 of its size, in the middle, clear of the tail of the p. `rows` are the lines of both. */
export function under(rows) {
  const [first, second] = rows.map((strokes) => { const xs = strokes.flatMap((s) => s.map((p) => p[0])); return (Math.min(...xs) + Math.max(...xs)) / 2; }), scale = 0.86;
  return { scale, dx: first - second * scale, dy: 106 };
}
/** Lines that lie above one another belong to one letter, such as the two of an i. */
function lettersOf(strokes) {
  const spans = strokes.map((s) => [Math.min(...s.map((p) => p[0])), Math.max(...s.map((p) => p[0]))]), out = [];
  let n = -1, right = -Infinity;
  spans.forEach(([a, b], i) => { if (a > right + 1) { n++; right = b; } else right = Math.max(right, b); out[i] = n; });
  return out;
}

/**
 * Height and depth of the lettering as shares of its width, with and without "Evolution". page/title.js measures the real
 * letters and refuses a shot when the game has got other ones.
 */
export const SHAPE = { tall: 0.2752, plain: 0.203, under: 0.3396, deep: 0.022 };
export const tallOf = (small) => (small === "under" ? SHAPE.under : small ? SHAPE.tall : SHAPE.plain);
/** The room that the whole name takes, in the same words as that of a body, see lib/bodies.mjs. */
export function roomOfTitle({ at: [x, y, z], yaw = TITLE.yaw, width = TITLE.width, small = TITLE.small }) {
  const turn = (yaw * Math.PI) / 180, deep = width * SHAPE.deep;
  return { side: width / 2, ahead: deep, back: deep, low: 0, high: width * tallOf(small), x, y, z, cos: Math.cos(turn), sin: Math.sin(turn), name: "title" };
}
/** Places all over both words, to ask for each whether something stands before it: "OpenCraft" from edge to edge, "Evolution" under its right half. */
export function spotsOfTitle(title, step = 1 / 36) {
  const { small = TITLE.small, width = TITLE.width } = title, { x, y, z, cos, sin } = roomOfTitle(title), out = [], shape = small === "under" ? SHAPE.under : SHAPE.tall, tall = width * shape, base = small ? 0 : width * (SHAPE.plain - SHAPE.tall);
  for (const [l, r, low, high] of small === "under" ? [[0, 1, 0.55, 1], [0.15, 0.85, 0.02, 0.38]] : [[0, 1, 0.42, 1], ...(small ? [[0.48, 1, 0.02, 0.31]] : [])]) {
    for (let u = l + step / 2; u < r; u += step) for (let v = low + (step / shape) / 2; v < high; v += step / shape) { const s = (u - 0.5) * width; out.push([x + cos * s, y + base + v * tall, z - sin * s]); }
  }
  return out;
}

/** The middle of every block of the lettering in the world, once the name stands. `blocks` are those of the real letters. */
export function blockSpots(title, blocks) {
  const [left, right, low] = bounds(blocks), { x, y, z, cos, sin } = roomOfTitle(title), k = (title.width ?? TITLE.width) / (right - left);
  return blocks.map((b) => { const s = (b.x - (left + right) / 2) * k; return [x + cos * s, y + (b.y - low) * k, z - sin * s]; });
}

const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v), out3 = (t) => 1 - (1 - t) ** 3;
/** A little past the goal and back. */
const settle = (t) => 1 + 2.1 * (t - 1) ** 3 + 1.1 * (t - 1) ** 2;
/**
 * Where every block is, `step` frames after the title begins to show. `put(i, dx, dy, dz, size)` gets for each block how
 * far it is from its place, in units of the letters, and its size, 0 for a block that is not there yet.
 */
export function pose(blocks, by, step, over, put) {
  if (step < 0) { for (let i = 0; i < blocks.length; i++) put(i, 0, 0, 0, 0); return; }
  if (step >= over) { for (let i = 0; i < blocks.length; i++) put(i, 0, 0, 0, 1); return; }
  const now = (step + 1) / over;
  if (by === "rise") {
    const low = Math.min(...bounds(blocks).slice(2, 3)), high = bounds(blocks)[3], tall = high - low, letters = 1 + blocks.reduce((a, b) => Math.max(a, b.letter + (b.row ?? 0) * 9), 0), each = 0.5, gap = (1 - each) / Math.max(1, letters - 1);
    // The first letter breaks through at once: the way under the ground, where nobody sees it, is left out.
    const lifts = Array.from({ length: letters }, (_, n) => { const t = clamp((now - n * gap) / each); return t <= 0 ? null : -(tall + 3) * (1 - settle(0.06 + 0.94 * t)); });
    blocks.forEach((b, i) => { const lift = lifts[b.letter + (b.row ?? 0) * 9]; if (lift === null) { put(i, 0, 0, 0, 0); return; } const own = b.row ? lift * 0.55 : lift; put(i, 0, own, 0, b.y + own < low - b.size * 0.5 ? 0 : 1); });
    return;
  }
  // Both of these begin with a good piece at once, so that the eye has something on the very frame that was asked for.
  if (by === "gather") {
    // Three by three blocks fly as one piece. Two thousand single ones are a swarm of specks, and whoever runs below it is lost.
    const [left, right, low, high] = bounds(blocks), wide = right - left, tall = high - low, pieces = new Map();
    blocks.forEach((b, i) => {
      const key = `${b.row ?? 0},${b.letter},${Math.floor(b.x / b.size / 3)},${Math.floor(b.y / b.size / 3)}`;
      if (!pieces.has(key)) pieces.set(key, { n: pieces.size, order: b.order });
      const { n, order } = pieces.get(key), t = clamp((0.1 + 0.9 * now - (noise(n, 1, 9) * 0.42 + order * 0.12)) / 0.46);
      if (t <= 0) { put(i, 0, 0, 0, 0); return; }
      const far = (1 - out3(t)), turn = noise(n, 2, 9) * Math.PI * 2 + (1 - t) * 1.6, reach = 0.35 + noise(n, 3, 9) * 0.5;
      put(i, Math.cos(turn) * wide * 0.34 * reach * far, Math.abs(Math.sin(turn)) * tall * 1.5 * reach * far, (noise(n, 4, 9) - 0.75) * wide * 0.3 * far, 0.55 + 0.45 * clamp(t * 1.4));
    });
    return;
  }
  if (by === "write") {
    blocks.forEach((b, i) => {
      const t = clamp((0.05 + 0.95 * now - b.order * 0.92) / 0.04);
      put(i, 0, 0, 0, t <= 0 ? 0 : 0.35 + 0.65 * settle(t));
    });
    return;
  }
  throw new Error(`Unknown entrance "${by}". Known: ${Object.keys(ENTRANCES).join(", ")}`);
}
const kept = new WeakMap();
/** Does this block of the edge lie inside the ring of the O? `blocks` are those of the whole lettering. */
export function insideO(blocks) {
  const ring = blocks.filter((b) => !b.row && b.letter === 0), [left, right, low, high] = bounds(ring);
  return (b) => !b.row && b.letter === 0 && b.part === "edge" && Math.hypot((2 * b.x - left - right) / (right - left), (2 * b.y - low - high) / (high - low)) < 0.72;
}

/** Left, right, lowest and highest edge of all blocks. */
export function bounds(blocks) {
  if (!kept.has(blocks)) kept.set(blocks, blocks.reduce(([a, b, c, d], { x, y, size }) => [Math.min(a, x - size / 2), Math.max(b, x + size / 2), Math.min(c, y - size / 2), Math.max(d, y + size / 2)], [Infinity, -Infinity, Infinity, -Infinity]));
  return kept.get(blocks);
}
