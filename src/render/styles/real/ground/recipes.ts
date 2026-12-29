/**
 * How each plant and each small thing on the ground is put together: from curved ribbons, the way it grows. A part starts at
 * a root, leaves it under one angle and ends under another; its cut says what it is. Four of each kind, so that no two
 * neighbours are the same. The parts that carry the outline come first, because a plant far off keeps only those.
 */
import { PLANT_KINDS } from "../../../../world/matter";

/** Cuts: blade, round stem, petal, photo of a fern frond, photo of a leafy twig, cap of a mushroom or a pebble, ball, ear, toothed leaf, photo of a fallen leaf, photos of a birch and a spruce twig, compound leaf (`lace.ts`). */
export const CUT = { blade: 0, stem: 1, petal: 2, frond: 3, twig: 4, dome: 5, ball: 6, ear: 7, tooth: 8, fallen: 9, birch: 10, spruce: 11, lace: 12 } as const;
type Colour = readonly [number, number, number];
export interface Part {
  at: readonly [number, number, number]; length: number;
  /** Heading, angle from upright at its root and at its tip, width in metres. */
  yaw: number; from: number; to: number; wide: number;
  cut: number; color: Colour; tip: Colour; thin: number;
}
export const PARTS = 60, KINDS = 4, TEXELS = 4;
/** Carrots to a square, and the gores that round off the root of a ripe one from close by. They are the last parts of its row. */
export const CROWNS = 4, GORES = 6;
/** Rows after the plants: a reed and a cactus that go on above, then what lies on the ground. */
export const EXTRA = ["reed_on", "cactus_on", "pebble", "stick", "fallen_leaf"] as const;
export const ROWS = [...PLANT_KINDS, ...EXTRA] as const;
export type RowName = (typeof ROWS)[number];

const GREEN: Colour = [0.075, 0.115, 0.03], DEEP: Colour = [0.045, 0.08, 0.02], PALE: Colour = [0.13, 0.17, 0.055], STRAW: Colour = [0.3, 0.215, 0.1], TWIG: Colour = [0.16, 0.118, 0.08];
const mixed = (a: Colour, b: Colour, k: number): Colour => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const lit = (a: Colour, k: number): Colour => [a[0] * k, a[1] * k, a[2] * k];

function dice(seed: number): () => number { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** End of a part, where the next one grows. */
export function tipOf(p: Part, k = 1): [number, number, number] {
  let s = 0, u = 0; for (let i = 0; i < 12; i++) { const a = p.from + (p.to - p.from) * ((i + 0.5) / 12) * k; s += Math.sin(a) / 12; u += Math.cos(a) / 12; }
  return [p.at[0] + Math.sin(p.yaw) * s * p.length * k, p.at[1] + u * p.length * k, p.at[2] + Math.cos(p.yaw) * s * p.length * k];
}

function make(name: RowName, seed: number): Part[] {
  const r = dice(seed * 7919 + ROWS.indexOf(name) * 104729 + 13), out: Part[] = [], span = (a: number, b: number): number => a + (b - a) * r(), turn = (): number => r() * Math.PI * 2;
  const put = (at: readonly number[], length: number, yaw: number, from: number, to: number, wide: number, cut: number, color: Colour, tip: Colour = color, thin = 0.5): Part => { const p: Part = { at: [at[0], at[1], at[2]], length, yaw, from, to, wide, cut, color, tip, thin }; out.push(p); return p; };
  const foot = (spread: number, y = -0.05): [number, number, number] => { const a = turn(), d = Math.sqrt(r()) * spread; return [Math.sin(a) * d, y, Math.cos(a) * d]; };
  /** A flower: stem, head, and the leaves at its foot. */
  const flower = (stems: number, tall: readonly [number, number], head: (top: [number, number, number], bend: number, yaw: number) => void, leaves: () => void): void => {
    const tops: Part[] = []; for (let i = 0; i < stems; i++) tops.push(put(foot(0.26), span(...tall), turn(), span(0, 0.16), span(0.1, 0.5), 0.0045, CUT.stem, DEEP, GREEN, 0.2));
    for (const s of tops) head(tipOf(s), s.to, s.yaw); leaves();
  };
  const ring = (top: readonly number[], n: number, length: number, wide: number, from: number, to: number, color: Colour, tip: Colour, cut: number = CUT.petal): void => { const off = turn(); for (let i = 0; i < n; i++) put(top, length * span(0.88, 1.1), off + (i / n) * Math.PI * 2 + span(-0.12, 0.12), from + span(-0.09, 0.09), to + span(-0.14, 0.14), wide * span(0.9, 1.1), cut, color, tip, 0.65); };
  switch (name) {
    case "reed": case "reed_on": {
      // Four canes at the same places in every storey, so that a tall one is one plant.
      const own = dice(seed * 31 + 5), top = name === "reed";
      const canes = [0, 1, 2, 3, 4].map((i) => { const a = i * 1.256 + own() * 0.8, d = i ? 0.17 + own() * 0.14 : 0.03; return [Math.sin(a) * d, -0.02, Math.cos(a) * d, own()] as const; });
      // Canes first: far off, where only the first parts are drawn, leaves without their canes hang in the air like dashes.
      for (let k = 0; k < (top ? 6 : 4); k++) for (const [i, c] of canes.entries()) {
        // A cane ends in a loose brown head, bent over by its weight.
        if (k === 0) { const cane = put(c, top ? 0.5 + c[3] * 0.3 : 1.04, 0, 0, 0, 0.008 + c[3] * 0.006, CUT.stem, [0.14, 0.155, 0.055], [0.19, 0.18, 0.075], 0.1); if (top) put(tipOf(cane), span(0.2, 0.32), turn(), 0.05, span(0.35, 0.8), span(0.035, 0.055), CUT.ear, [0.2, 0.125, 0.07], [0.3, 0.2, 0.12], 0.5); }
        else put([c[0], top ? span(0.12, 0.78) : span(0.05, 0.95), c[2]], span(0.46, 0.8), turn() + i, span(0.12, 0.45), span(1.3, 2.5), span(0.02, 0.036), CUT.blade, GREEN, r() < 0.25 ? STRAW : PALE, 0.7);
      }
      break;
    }
    case "cactus": case "cactus_on": {
      // A column of ribs around a dark core. The topmost storey closes over in a dome; spines stand in tufts along the ribs.
      const ribs = 13, round = 0.315, rib = 0.17, top = name === "cactus", skin: Colour = [0.098, 0.122, 0.066], pale: Colour = [0.135, 0.152, 0.088], spine: Colour = [0.42, 0.35, 0.22], high = top ? 0.6 : 1.03;
      put([0, -0.5, 0], top ? 1.12 : 1.53, 0, 0, 0, 0.58, CUT.stem, lit(skin, 0.45), lit(skin, 0.45), 0);
      for (let i = 0; i < ribs; i++) {
        const a = (i / ribs) * Math.PI * 2, at = [Math.sin(a) * round, -0.5, Math.cos(a) * round];
        put(at, high + 0.5, a, 0, 0, rib, CUT.stem, skin, top ? pale : skin, 0.02);
        if (top) put([at[0], high - 0.01, at[2]], round * 1.57, a + Math.PI, 0, 1.57, rib, CUT.stem, pale, lit(pale, 1.1), 0.02);
      }
      for (let k = 0; k < (top ? 2 : 3); k++) for (let i = 0; i < ribs; i++) { const a = (i / ribs) * Math.PI * 2 + span(-0.05, 0.05), d = round + rib * 0.47; put([Math.sin(a) * d, (k + 0.25 + (i % 2) * 0.5) * (high / (top ? 2 : 3)), Math.cos(a) * d], span(0.045, 0.075), a + span(-0.9, 0.9), span(0.5, 1.3), span(1.2, 2), 0.005, CUT.blade, spine, lit(spine, 1.35), 0.2); }
      break;
    }
    case "fern": {
      const n = 11; for (let i = 0; i < n; i++) put(foot(0.05), span(0.5, 0.74), (i / n) * 6.283 + span(-0.25, 0.25), span(0.2, 0.55), span(1.55, 2.15), span(0.29, 0.36), CUT.frond, [1, 1, 1], [1, 1, 1], 0.75);
      for (let i = 0; i < 5; i++) put(foot(0.05), span(0.26, 0.42), turn(), span(0.05, 0.3), span(0.9, 1.7), span(0.15, 0.2), CUT.frond, [1.15, 1.15, 1], [1.2, 1.2, 1], 0.8);
      break;
    }
    case "flower_white": {
      const heads: [number, number, number][] = [];
      flower(4, [0.32, 0.52], (t) => { heads.push(t); put([t[0], t[1] - 0.002, t[2]], 0.011, 0, 1.57, 2.9, 0.026, CUT.ball, [0.62, 0.36, 0.02], [0.68, 0.42, 0.03], 0.1); }, () => undefined);
      for (const t of heads) ring(t, 8, 0.036, 0.0155, 1.32, 1.62, [0.66, 0.65, 0.6], [0.7, 0.69, 0.66]);
      for (let i = 0; i < 4; i++) put(foot(0.26), span(0.1, 0.17), turn(), 0.4, 1.4, 0.022, CUT.tooth, DEEP, GREEN); break;
    }
    case "flower_yellow": {
      const heads: [number, number, number][] = [];
      flower(4, [0.24, 0.38], (t) => heads.push(t), () => undefined);
      for (const t of heads) { ring(t, 7, 0.024, 0.0075, 1.15, 1.5, [0.68, 0.4, 0.008], [0.74, 0.46, 0.012]); ring([t[0], t[1] + 0.003, t[2]], 5, 0.015, 0.0065, 0.35, 0.8, [0.7, 0.4, 0.006], [0.74, 0.44, 0.01]); }
      for (let i = 0; i < 5; i++) put(foot(0.18), span(0.13, 0.22), turn(), span(0.7, 1.1), span(1.4, 1.75), span(0.034, 0.05), CUT.tooth, DEEP, GREEN); break;
    }
    case "flower_red": {
      const heads: [number, number, number][] = [];
      flower(4, [0.3, 0.52], (t) => { heads.push(t); put(t, 0.01, 0, 1.57, 2.9, 0.017, CUT.ball, [0.02, 0.022, 0.012], [0.03, 0.03, 0.015], 0); }, () => undefined);
      for (const t of heads) { ring(t, 3, 0.05, 0.058, 0.85, 1.35, [0.3, 0.012, 0.006], [0.46, 0.028, 0.012]); ring([t[0], t[1] - 0.002, t[2]], 3, 0.053, 0.06, 1.05, 1.5, [0.28, 0.01, 0.005], [0.44, 0.024, 0.01]); }
      for (let i = 0; i < 6; i++) put(foot(0.24), span(0.12, 0.22), turn(), span(0.2, 0.7), span(0.9, 1.6), 0.034, CUT.tooth, DEEP, GREEN); break;
    }
    case "flower_blue": {
      const heads: [number, number, number][] = [];
      flower(4, [0.34, 0.56], (t) => { heads.push(t); put([t[0], t[1] - 0.012, t[2]], 0.012, 0, 0, 0, 0.013, CUT.ball, DEEP, GREEN, 0.1); }, () => undefined);
      for (const t of heads) { ring(t, 6, 0.027, 0.017, 0.95, 1.35, [0.06, 0.085, 0.42], [0.085, 0.13, 0.55], CUT.tooth); ring(t, 3, 0.014, 0.007, 0.2, 0.5, [0.12, 0.03, 0.22], [0.16, 0.05, 0.3]); }
      break;
    }
    case "dead_bush": {
      // Boughs first, then what forks off them, then the finest twigs: far off, where only the first parts are drawn, the crown gets thin and not lopsided.
      const boughs: Part[] = [], forks: Part[] = [], dead: Colour = [0.24, 0.19, 0.14], pale: Colour = [0.34, 0.285, 0.22];
      for (let i = 0; i < 7; i++) boughs.push(put(foot(0.04), span(0.26, 0.46), i * 0.9 + span(-0.35, 0.35), span(0.1, 0.55), span(0.4, 1.15), span(0.006, 0.0095), CUT.stem, dead, mixed(dead, pale, 0.5), 0));
      for (let i = 0; i < 24; i++) { const a = boughs[i % 7]; forks.push(put(tipOf(a, span(0.35, 0.98)), span(0.12, 0.26), a.yaw + span(-1.5, 1.5), span(0, 0.8), span(0.4, 1.4), span(0.0028, 0.0042), CUT.stem, dead, pale, 0)); }
      for (let i = 0; i < 29; i++) { const b = forks[i % 24]; put(tipOf(b, span(0.3, 0.98)), span(0.05, 0.14), b.yaw + span(-1.4, 1.4), span(0, 1), span(0.4, 1.6), 0.0018, CUT.stem, mixed(dead, pale, 0.5), pale, 0); }
      break;
    }
    case "mushroom": case "red_mushroom": {
      const red = name === "red_mushroom", cap: Colour = red ? [0.36, 0.028, 0.012] : [0.21, 0.12, 0.062], edge: Colour = red ? [0.44, 0.06, 0.02] : [0.3, 0.19, 0.105], flesh: Colour = [0.5, 0.43, 0.33];
      for (let i = 0; i < 4; i++) { const big = i === 0 ? 1 : span(0.35, 0.75), s = put(foot(i ? 0.24 : 0.04), 0.17 * big, turn(), 0, span(0, 0.3), 0.036 * big, CUT.stem, flesh, flesh, 0.05), t = tipOf(s), w = (red ? 0.1 : 0.085) * big, gores = i === 0 ? 7 : 6;
        for (let g = 0; g < gores; g++) put([t[0], t[1] + w * 0.32, t[2]], w * 1.32, (g / gores) * 6.283, 1.35, 2.75, ((w * 7.7) / gores), CUT.dome, cap, edge, red ? 1 : 0); }
      break;
    }
    case "berry_small": {
      for (let i = 0; i < 16; i++) { const lift = (i + 0.5) / 16, a = i * 2.4 + span(-0.25, 0.25), d = Math.sqrt(1 - lift * lift) * 0.12; put([Math.sin(a) * d, 0.01 + lift * 0.2, Math.cos(a) * d], span(0.15, 0.22), a, span(0.15, 0.7) * (1.25 - lift), span(1, 1.8) * (1.2 - lift * 0.5), span(0.15, 0.2), CUT.twig, [1.1, 1.15, 1], [1.1, 1.15, 1], 0.7); }
      break;
    }
    case "berry": case "berry_unripe": {
      // Small sprigs on a low round body. Every berry hangs at a sprig, none in the air.
      for (let i = 0; i < 38; i++) {
        const lift = (i + 0.5) / 38, a = i * 2.4 + span(-0.25, 0.25), d = Math.sqrt(1 - lift * lift) * span(0.16, 0.27);
        const twig = put([Math.sin(a) * d, 0.02 + lift * 0.42, Math.cos(a) * d], span(0.2, 0.3), a + span(-0.5, 0.5), span(0.15, 0.7) * (1.25 - lift), span(1, 1.9) * (1.2 - lift * 0.5), span(0.19, 0.27), CUT.twig, [1, 1, 1], [1, 1, 1], 0.6);
        if (i % 2 === 0) { const t = tipOf(twig, span(0.45, 0.75)); put([t[0], t[1] + 0.008, t[2]], 0.012, 0, 0, 0, span(0.017, 0.023), CUT.ball, name === "berry" ? [0.2, 0.012, 0.02] : [0.13, 0.15, 0.04], name === "berry" ? [0.3, 0.02, 0.03] : [0.2, 0.16, 0.05], 0.15); }
      }
      break;
    }
    case "carrot_shoot": case "carrot_leaves": case "carrot_green": case "carrot": {
      // Four crowns at the same places as in the other looks, grown in rounds: of every four parts in a row each crown has one. So
      // a bed far off has fewer leaves on each plant, but never a plant less and never a root without its green.
      const age = ["carrot_shoot", "carrot_leaves", "carrot_green", "carrot"].indexOf(name), ripe = age === 3, leaves = [3, 5, 6, 6][age], height = [0.19, 0.33, 0.44, 0.49][age], broad = [0.34, 0.38, 0.4, 0.4][age];
      // Young leaves catch the sun in the heart. The spreading canopy is a cooler,
      // deeper green, with the oldest fronds yellowing at the edges.
      const stalk: Colour = [0.043, 0.095, 0.02], fresh = mixed([0.137, 0.247, 0.041], [0.083, 0.182, 0.035], age / 3);
      const outer: Colour = [0.037, 0.115, 0.026], old: Colour = [0.25, 0.258, 0.055], orange: Colour = [0.56, 0.123, 0.009], russet: Colour = [0.23, 0.037, 0.005];
      const crowns = [0, 3, 1, 2].map((i) => ({ x: ((i & 1) - 0.5) * 0.48 + span(-0.034, 0.034), y: ripe ? span(-0.007, 0.012) : -0.065, z: ((i >> 1) - 0.5) * 0.48 + span(-0.034, 0.034), size: span(0.066, 0.081), turn: turn(), vigour: span(0.81, 1.15), hue: span(0.75, 1.25) }));
      const round = (grow: (c: (typeof crowns)[number]) => void): void => crowns.forEach(grow);
      // The heart of the plant stands up, the others arch away from it, and the oldest leaf of a grown one hangs and turns yellow.
      const leaf = (j: number): void => round((c) => {
        const last = age > 1 && j === leaves - 1, long = height * c.vigour * (j ? span(0.76, 1.09) : span(0.88, 1.15)), yaw = c.turn + j * 2.4 + span(-0.35, 0.35), hue = c.hue * span(0.85, 1.12);
        const tip = !j ? fresh : last ? mixed(outer, old, span(0.2, 0.85)) : mixed(fresh, outer, 0.35 + 0.6 * j / leaves);
        put([c.x + Math.sin(yaw) * 0.009, c.y - 0.012, c.z + Math.cos(yaw) * 0.009], long, yaw, j ? span(0.09, 0.4) : span(0.02, 0.2), last ? span(1.3, 1.69) : j ? span(0.57, 1.34) : span(0.23, 0.7), long * broad * span(0.76, 1.07), CUT.lace, lit(stalk, hue), lit(tip, hue), 0.52);
      });
      leaf(0); leaf(1);
      // From afar the shoulder of the root is one ball. It lies within the gores that take over close by.
      if (ripe) round((c) => put([c.x, c.y - c.size * 0.82, c.z], c.size, 0, 0, 0, c.size * 1.6, CUT.ball, russet, mixed(orange, russet, 0.2), 0));
      for (let j = 2; j < leaves; j++) leaf(j);
      // The two narrow leaves of the seed are still there.
      if (!age) for (const k of [0, Math.PI]) round((c) => put([c.x, c.y, c.z], span(0.065, 0.09), c.turn + 1.2 + k, 0.25, span(0.9, 1.3), 0.009, CUT.blade, lit(stalk, c.hue), lit(fresh, c.hue), 0.7));
      if (ripe) for (let g = 0; g < GORES; g++) round((c) => put([c.x, c.y, c.z], c.size * 1.62, c.turn + (g / GORES) * Math.PI * 2, 1.35, 3.45, c.size * 1.27, CUT.dome, lit(orange, span(0.94, 1.04)), russet, 0));
      break;
    }
    case "wheat_short":
      for (let i = 0; i < 42; i++) put(foot(0.47), span(0.18, 0.37), turn(), span(0, 0.3), span(0.41, 1.2), span(0.019, 0.035), CUT.blade, GREEN, [0.32, 0.51, 0.047], 0.8);
      break;
    case "wheat": case "wheat_green": {
      // Twenty complete stems per square, with a flag leaf and an ear each. Interleave their parts so
      // dropping the end of the list in the distance always leaves a patch of finished plants.
      const ripe = name === "wheat";
      const husk: Colour = ripe ? [0.36, 0.167, 0.034] : [0.16, 0.28, 0.024];
      const sun: Colour = ripe ? [0.68, 0.443, 0.143] : [0.48, 0.58, 0.067];
      for (let i = 0; i < 20; i++) {
        const glow = span(0.74, 1.12), bottom = mixed(GREEN, husk, ripe ? span(0.2, 0.6) : r() * 0.25);
        const a = seed * 1.7 + span(-0.25, 0.25) + i * 2.4, radius = 0.535 * Math.sqrt(((i * 13) % 20 + r()) / 20);
        const s = put([Math.sin(a) * radius, -0.07, Math.cos(a) * radius], ripe ? span(0.66, 0.86) : span(0.47, 0.67),
          turn(), span(0.005, 0.095), span(0.16, 0.43), span(0.009, 0.014), CUT.stem, bottom, lit(sun, glow), 0.37);
        put(tipOf(s), ripe ? span(0.156, 0.205) : span(0.088, 0.135), s.yaw, s.to, s.to + span(0.16, 0.52),
          ripe ? span(0.05, 0.066) : span(0.034, 0.05), CUT.ear, lit(husk, glow), lit(sun, glow), 0.54);
        put(tipOf(s, span(0.22, 0.57)), span(0.23, 0.43), s.yaw + span(1.1, 4.8), span(0.19, 0.51), span(1.38, 2.04),
          span(0.037, 0.067), CUT.blade, bottom, mixed(husk, sun, r()), 0.73);
      }
      break;
    }
    case "sapling": case "sapling_birch": case "sapling_spruce": {
      const twig = name === "sapling" ? CUT.twig : name === "sapling_birch" ? CUT.birch : CUT.spruce;
      const s = put([0, -0.03, 0], 0.62, turn(), 0.02, 0.1, 0.016, CUT.stem, TWIG, TWIG, 0);
      for (let i = 0; i < 13; i++) put(tipOf(s, 0.35 + (i / 13) * 0.65), span(0.3, 0.44), i * 2.4, span(0.3, 0.7) * (name === "sapling_spruce" ? 1.8 : 1), span(1, 1.6), span(0.3, 0.42), twig, [1, 1, 1], [1, 1, 1], 0.6);
      break;
    }
    case "short_grass": for (let i = 0; i < 30; i++) put(foot(0.42), span(0.2, 0.42), turn(), span(0, 0.3), span(0.5, 1.7), span(0.004, 0.008), CUT.blade, mixed(DEEP, GREEN, r()), mixed(GREEN, STRAW, r() * 0.6), 0.75); break;
    case "pebble": {
      const k = 0.5 + r() * 0.75, grey: Colour = mixed([0.2, 0.19, 0.175], [0.13, 0.105, 0.08], r()), flat = span(0.45, 0.85), off = turn();
      for (let g = 0; g < 10; g++) { const a = off + (g / 10) * 6.283, long = 1 + 0.22 * Math.cos(a * 2 - off * 3); put([0, 0.02 * k * flat, 0], 0.05 * k * long, a, 1.35, 3, 0.031 * k * long, CUT.dome, lit(grey, 1.04), grey, 0); } break;
    }
    case "stick": { const a = put([0, 0.012, 0], span(0.12, 0.3), turn(), 1.5, span(1.5, 1.62), span(0.006, 0.011), CUT.stem, TWIG, lit(TWIG, 0.8), 0); put(tipOf(a, 0.55), a.length * 0.4, a.yaw + (r() < 0.5 ? 0.7 : -0.7), 1.45, 1.55, 0.005, CUT.stem, TWIG, lit(TWIG, 0.8), 0); break; }
    case "fallen_leaf": for (let i = 0; i < 1 + Math.floor(r() * 3); i++) { const l = span(0.09, 0.14); put([span(-0.3, 0.3), 0.006, span(-0.3, 0.3)], l, turn(), span(1.25, 1.5), span(1.6, 1.95), l, CUT.fallen, [1, 1, 1], [1, 1, 1], 0.3); } break;
    default: break;
  }
  return out.slice(0, PARTS);
}

/** All recipes in one table: a row for each of the four of a kind, four texels a part. `count` says how many parts a row has. */
export function cookbook(): { data: Float32Array; width: number; height: number; count: Uint8Array } {
  const width = PARTS * TEXELS, height = ROWS.length * KINDS, data = new Float32Array(width * height * 4), count = new Uint8Array(height);
  ROWS.forEach((name, k) => { for (let v = 0; v < KINDS; v++) {
    const parts = make(name, v), row = k * KINDS + v; count[row] = parts.length;
    parts.forEach((p, i) => data.set([...p.at, p.length, p.yaw, p.from, p.to, p.wide, ...p.color, p.cut, ...p.tip, p.thin], (row * width + i * TEXELS) * 4));
  } });
  return { data, width, height, count };
}
