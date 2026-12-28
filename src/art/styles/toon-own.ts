/**
 * Toon paints some things by itself instead of copying the small drawing large: straw, wheat, stones, crystals and what
 * burns. A copy of sixteen texels stays sixteen texels, and beside painted leaves and logs it looks like another hand.
 *
 * Everything here is laid with a handful of flat shapes, in texels of the tile (0 to 16, first row up), so that place and
 * size agree with the drawing the other looks use. The bytes mean what those of `enlarged` mean: 0 is a hole, 128 a
 * plain texel, 255 a flame.
 */
import { ink } from "../tiles/tile";
import { rnd } from "../noise";
import { BUILT } from "./toon-built";
import { both, Canvas, cut, egg, stroke, type Shape } from "./toon-shapes";

const TAU = Math.PI * 2;
/** A number between `lo` and `hi` that is always the same for the same `n` and `seed`. */
const some = (n: number, seed: number, lo: number, hi: number): number => lo + (hi - lo) * rnd(n, seed, 977);

const STRAW = { deep: "#a67c2c", mid: "#c9a03c", light: "#e2c056", bright: "#f1da86" };
/** Long stalks lying along the bale, held by two cords. */
function haySide(size: number): Uint8Array {
  const c = new Canvas(size, true, STRAW.mid);
  for (let n = 0; n < 30; n++) {
    const y = (n * 16) / 30 + some(n, 1, -0.3, 0.3), x = some(n, 2, 0, 16), long = some(n, 3, 5, 10), lean = some(n, 4, -0.9, 0.9);
    c.lay(stroke(x, y, x + long, y + lean, some(n, 5, 0.26, 0.5), some(n, 6, -0.4, 0.4)), [STRAW.deep, STRAW.light, STRAW.light, STRAW.deep, STRAW.bright][n % 5]);
  }
  for (const y of [3.9, 12.9]) {
    c.lay(cut([[-1, y - 0.95], [17, y - 0.95], [17, y + 1.05], [-1, y + 1.05]]), "#74302a").lay(cut([[-1, y - 0.65], [17, y - 0.65], [17, y + 0.6], [-1, y + 0.6]]), "#a5463a");
    // The cord is twisted.
    for (let x = 0; x < 16; x += 2) c.lay(stroke(x + 0.3, y + 0.5, x + 1.5, y - 0.55, 0.2), "#c9695a");
  }
  return c.bytes();
}
/** The ends of the stalks, in tufts that lean every way. */
function hayTop(size: number): Uint8Array {
  const c = new Canvas(size, true, STRAW.mid);
  for (let n = 0; n < 34; n++) {
    const x = ((n % 6) + 0.5) * 2.67 + some(n, 11, -1, 1), y = (Math.floor(n / 6) + 0.5) * 2.67 + some(n, 12, -1, 1), turn = some(n, 13, 0, Math.PI), half = some(n, 14, 1.4, 2.7);
    const dx = Math.cos(turn) * half, dy = Math.sin(turn) * half;
    c.lay(stroke(x - dx, y - dy, x + dx, y + dy, some(n, 15, 0.3, 0.52), some(n, 16, -0.5, 0.5)), [STRAW.light, STRAW.deep, STRAW.light, STRAW.bright, STRAW.deep][n % 5]);
  }
  return c.bytes();
}

/** Round stones that lie close, each with its light from the upper left and its own shade on the lower right. */
const PEBBLES = [
  [2.2, 2.4, 2.3, 1.8, 0.3], [7.1, 1.6, 2.1, 1.6, -0.2], [11.9, 2.6, 2.2, 1.9, 0.5], [15.6, 5.2, 1.9, 1.5, 1.1], [4.6, 5.9, 2.1, 1.7, -0.4], [9.1, 5.7, 1.9, 2, 0.2], [12.8, 7.4, 1.8, 1.4, -0.3],
  [1.2, 8.7, 1.9, 1.6, 0.6], [5.9, 9.7, 2.3, 1.7, 0.1], [10.3, 10.4, 2, 1.7, -0.6], [14.2, 11.3, 2.1, 1.8, 0.3], [2.6, 12.9, 2, 1.7, -0.2], [7.3, 13.6, 1.8, 1.5, 0.5], [11.3, 14.5, 2, 1.4, 0],
  [4.6, 15.5, 1.3, 1, 0.2], [14.9, 14.9, 1.3, 1.1, 0], [9.2, 8, 0.9, 0.7, 0.4], [4.2, 11.4, 0.8, 0.7, 0], [11, 4.9, 0.8, 0.6, 0.8], [6.8, 3.7, 0.9, 0.6, 0], [4.7, 3.8, 0.6, 0.6, 0], [12.4, 9.5, 0.7, 0.6, 0.3], [8.1, 11.9, 0.7, 0.5, 0],
  [3.2, 7.7, 0.6, 0.5, 0.4], [0.2, 6.6, 0.7, 0.5, 0], [14.8, 9, 0.7, 0.6, 0], [0.3, 11.2, 0.7, 0.6, 0.5], [9.5, 2.9, 0.6, 0.5, 0], [12.6, 12.7, 0.6, 0.5, 0], [5.3, 7.8, 0.6, 0.4, 0.3],
] as const;
const GRAVEL = [["#8b8784", "#9a9693", "#726e6c"], ["#7d7976", "#8c8785", "#66625f"], ["#91877f", "#a2978e", "#776e67"], ["#83807d", "#928e8b", "#6a6664"], ["#95918e", "#a5a19d", "#7a7674"]] as const;
function gravel(size: number): Uint8Array {
  const c = new Canvas(size, true, "#5b5755");
  PEBBLES.forEach(([x, y, rx, ry, turn], n) => {
    const [mid, light, dark] = GRAVEL[n % GRAVEL.length], whole = egg(x, y, rx, ry, turn);
    c.lay(whole, dark).lay(both(whole, egg(x - rx * 0.16, y - ry * 0.2, rx * 0.94, ry * 0.92, turn)), mid);
    if (rx > 1) c.lay(both(whole, egg(x - rx * 0.34, y - ry * 0.4, rx * 0.46, ry * 0.34, turn - 0.3)), light);
  });
  return c.bytes();
}

/** Amber crystals grown into each other. Every one has a lit side, a dark side and a clear face. */
const SHARDS = [[2.6, 3.4, 3.5, -0.5], [8.6, 2.2, 3.3, 0.35], [13.9, 4.6, 3.6, -0.15], [5.4, 8.7, 3.8, 0.55], [11.2, 9.4, 3.8, -0.4], [0.6, 12, 3.3, 0.15], [6.8, 14.4, 3.4, -0.25], [13.2, 14.2, 3.5, 0.5]] as const;
function glowCrystal(size: number): Uint8Array {
  const c = new Canvas(size, true, "#a8611c*4");
  SHARDS.forEach(([x, y, r, turn]) => {
    const at = (a: number, k: number): readonly [number, number] => { const u = Math.sin(a * TAU) * r * k * 0.86, v = -Math.cos(a * TAU) * r * k * 1.12; return [x + u * Math.cos(turn) - v * Math.sin(turn), y + u * Math.sin(turn) + v * Math.cos(turn)]; };
    const rim = [0, 0.16, 0.36, 0.5, 0.66, 0.85].map((a) => at(a, 1)), face = [0.02, 0.18, 0.38, 0.5, 0.64, 0.86].map((a) => at(a, 0.5));
    c.lay(cut(rim), "#c27a22*5");
    const inner = [0, 0.16, 0.36, 0.5, 0.66, 0.85].map((a) => at(a, 0.92)), tones = ["#eeb04a*7", "#d18a2c*5", "#b9701f*5", "#d89433*6", "#f4c464*8", "#fbd985*8"];
    for (let k = 0; k < 6; k++) c.lay(cut([inner[k], inner[(k + 1) % 6], face[(k + 1) % 6], face[k]]), tones[k]);
    c.lay(cut(face), "#f7ca66*8").lay(cut([face[5], face[0], at(0.2, 0.08), face[4]]), "#fff0bd*9");
  });
  return c.bytes();
}

const BARK = { deep: "#3f2a1d", mid: "#6a4a31", light: "#8d6a47" };
/** Bark in long strokes, as on a log that lies. */
const logs = (size: number, seed: number): Canvas => {
  const c = new Canvas(size, true, BARK.mid);
  for (let n = 0; n < 13; n++) { const y = (n * 16) / 13 + some(n, seed, -0.4, 0.4), x = some(n, seed + 1, 0, 16); c.lay(stroke(x, y, x + some(n, seed + 2, 5, 11), y + some(n, seed + 3, -0.5, 0.5), some(n, seed + 4, 0.18, 0.4), some(n, seed + 5, -0.4, 0.4)), n % 3 === 1 ? BARK.light : BARK.deep); }
  return c;
};
/** Embers: broken coals, dark at the rim, with a glowing face and a bright corner. */
const ember = (c: Canvas, x: number, y: number, r: number, n: number): void => {
  const lump = (k: number, dx = 0, dy = 0): Shape => cut([0, 1, 2, 3, 4].map((i) => { const a = ((i + some(n * 5 + i, 81, -0.28, 0.28)) / 5) * TAU, l = r * k * some(n * 5 + i, 82, 0.8, 1.2); return [x + dx * r + Math.cos(a) * l * 1.15, y + dy * r + Math.sin(a) * l] as const; }));
  c.lay(lump(1.12), "#6b1f0c*5").lay(lump(0.82, 0.02, -0.06), "#e2601a*9").lay(lump(0.4, -0.12, -0.2), "#ffc44e*9");
};
function campfireSide(size: number): Uint8Array {
  const c = logs(size, 31);
  for (let n = 0; n < 9; n++) ember(c, n * 1.78 + some(n, 41, 0.3, 1.1), 12.9 + some(n, 42, -0.5, 0.5), some(n, 43, 0.75, 1.25), n);
  return c.bytes();
}
function campfireTop(size: number): Uint8Array {
  const c = logs(size, 51);
  c.lay(cut([[-1, 4.6], [17, 4.6], [17, 11.4], [-1, 11.4]]), "#2c1a12*2");
  for (let n = 0; n < 15; n++) ember(c, (n % 5) * 3.2 + some(n, 61, 0.7, 2.3), 6 + Math.floor(n / 5) * 2 + some(n, 62, -0.4, 0.4), some(n, 63, 0.95, 1.5), n + 20);
  return c.bytes();
}

/** The post stands from 7 to 9 and from 6 down: a stick with a lit side, a binding, and a head that burns. */
function torch(size: number): Uint8Array {
  const c = new Canvas(size, false);
  c.lay(cut([[6.5, 3], [9.5, 3], [9.5, 16.5], [6.5, 16.5]]), "#7a5232").lay(cut([[6.5, 3], [7.75, 3], [7.6, 16.5], [6.5, 16.5]]), "#a87a48").lay(cut([[8.72, 3], [9.5, 3], [9.5, 16.5], [8.6, 16.5]]), "#573822");
  c.lay(cut([[6.5, 8.1], [9.5, 8.5], [9.5, 9.7], [6.5, 9.3]]), "#4a3022").lay(cut([[6.5, 8.35], [9.5, 8.75], [9.5, 9.15], [6.5, 8.75]]), "#8c6a48");
  c.lay(cut([[6.5, 3], [9.5, 3], [9.5, 8.3], [8.7, 7.7], [8, 8.4], [7.3, 7.7], [6.5, 8.3]]), "#ef7f1c*9").lay(cut([[6.5, 3], [9.5, 3], [9.5, 7.3], [8.6, 6.9], [8, 7.6], [7.4, 6.9], [6.5, 7.3]]), "#ffc63f*9");
  c.lay(egg(8, 6.1, 0.62, 0.95), "#fff3b4*9");
  return c.bytes();
}
const torchTop = (size: number): Uint8Array => new Canvas(size, false).lay(cut([[6.5, 6.5], [9.5, 6.5], [9.5, 9.5], [6.5, 9.5]]), "#ffc63f*9").lay(egg(8, 8, 0.72, 0.72), "#fff3b4*9").bytes();

/** From the first blades to the ripe ear, as tall as the drawing at the same stage. */
const TALL = [3, 5, 7, 9, 11, 12, 13, 14.4] as const, STALKS = [[2.4, 1], [6.1, 1], [9.9, 1], [13.6, 1], [0.9, 0], [4.2, 0], [8, 0], [11.8, 0], [15.1, 0]] as const;
const blend = (a: string, b: string, k: number): string => { const p = ink(a), q = ink(b), m = (u: number, v: number) => Math.round(u + (v - u) * k).toString(16).padStart(2, "0"); return `#${m(p.r, q.r)}${m(p.g, q.g)}${m(p.b, q.b)}`; };
function wheat(stage: number, size: number): Uint8Array {
  const c = new Canvas(size, false), ripe = [0, 0, 0, 0.08, 0.25, 0.55, 0.85, 1][stage];
  const deep = blend("#2f6a24", "#96682a", ripe), mid = blend("#56973a", "#cc983a", ripe), light = blend("#86c155", "#f0cd68", ripe);
  STALKS.forEach(([x, front], n) => {
    if (stage === 7 && !front) return;
    const tall = TALL[stage] * (front ? some(n, 71, 0.88, 1) : some(n, 72, 0.66, 0.8)), lean = some(n, 73, -1, 1) * tall * 0.07, top = 16 - tall, side = n % 2 ? 1 : -1;
    c.lay(stroke(x, 16.6, x + lean, top + (stage === 7 ? 2 : 0), 0.34 + stage * 0.02, lean * 0.4, 1, 0.3), front ? mid : deep);
    // Leaves bow out of the stalk; a ripe one has few left.
    const leaves = !front ? 0 : stage < 2 ? 1 : 2;
    for (let k = 0; k < leaves; k++) { const s = k ? -side : side, h = 16 - tall * (0.1 + k * 0.24), out = Math.min(2.3, 0.8 + tall * 0.13); c.lay(stroke(x + lean * 0.2, h, x + s * out, h - tall * 0.46, 0.44, s * 0.55, 0.7, 0.05), k ? light : mid); }
    if (stage < 7) { if (stage < 3) c.lay(stroke(x + 0.2, 16.4, x - side * 0.9, top + tall * 0.2, 0.32, -side * 0.3, 0.9, 0.05), front ? light : mid); return; }
    // The ear: fat grains to both sides, one at the tip, beards above.
    const pairs = stage - 2, ex = x + lean, gold = front ? light : mid, line = front ? deep : blend(deep, "#000000", 0.18);
    for (let k = pairs - 1; k >= 0; k--) for (const s of [-1, 1]) c.inked(egg(ex + s * 0.32, top + 1.32 + k * 0.88, 0.54, 0.38, s * -0.85), k % 2 === 0 ? gold : blend(gold, mid, 0.35), line, 0.08);
    c.lay(stroke(ex - 0.3, top + 0.6, ex - 1, top - 1.2, 0.13), gold).lay(stroke(ex + 0.3, top + 0.6, ex + 1, top - 1.2, 0.13), gold).inked(egg(ex, top + 0.75, 0.36, 0.73), gold, line, 0.09);
  });
  return c.bytes();
}

const OWN: Readonly<Record<string, (size: number) => Uint8Array>> = {
  hay_side: haySide, hay_top: hayTop, gravel, glow_crystal: glowCrystal, campfire_side: campfireSide, campfire_top: campfireTop, torch, torch_top: torchTop,
  ...BUILT, ...Object.fromEntries(TALL.map((_, s) => [`wheat_${s}`, (size: number) => wheat(s, size)])),
};
export const OWN_NAMES: readonly string[] = Object.keys(OWN);
/** `size` x `size` RGBA bytes, first row up, or null where the small drawing is copied (toon.ts). */
export const paintedByToon = (name: string, size: number): Uint8Array | null => OWN[name]?.(size) ?? null;
