/**
 * Plants of the open land that carry a picture by their number, grown anew: tussocks of tall grass, dead shrubs, reeds. The book of
 * recipes (`recipes.ts`) keeps everything else, and what is written here takes the place of its rows in the same table. Of the
 * rows of these names over there only the number of parts still counts, as the most that a phone may spend.
 *
 * As there, the parts that carry the outline come first, because a plant far off keeps only those. A shape is built from the large
 * to the small: a few leading parts of different height, then what fills them, then what is only seen from close by.
 */
import { CUT, KINDS, PARTS, ROWS, TEXELS, tipOf, type Part, type RowName, type cookbook } from "./recipes";

type Colour = Part["color"];
type Book = ReturnType<typeof cookbook>;
const mixed = (a: Colour, b: Colour, k: number): Colour => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
/** Green of a blade in the shade of the others, in full leaf, and new; what has dried this year, and wood that has stood dead for years. */
const DEEP: Colour = [0.034, 0.062, 0.018], LEAF: Colour = [0.07, 0.122, 0.032], FRESH: Colour = [0.135, 0.19, 0.052], HAY: Colour = [0.19, 0.15, 0.078], WOOD: Colour = [0.105, 0.082, 0.062], WORN: Colour = [0.2, 0.168, 0.13];
const CANE: Colour = [0.1, 0.13, 0.042], PLUME: Colour = [0.13, 0.085, 0.055];

function dice(seed: number): () => number { let s = (seed * 0x9e3779b1) >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const TURN = Math.PI * 2, GOLD = 2.39996;

/** The parts of one of the four of a kind. */
type Grower = (r: () => number, own: () => number) => Part[];
const GROW: Partial<Record<RowName, Grower>> = {
  // Three tufts that lean apart, tall blades first. Each arches over by its own length: the longer, the lower its tip hangs.
  short_grass: (r) => {
    const out: Part[] = [], span = (a: number, b: number): number => a + (b - a) * r(), tufts = [0, 1, 2].map((i) => { const a = i * 2.1 + r() * 0.9, d = i ? span(0.16, 0.27) : 0.04; return { x: Math.sin(a) * d, z: Math.cos(a) * d, tall: i ? span(0.66, 0.9) : 1, hue: r() }; });
    for (let i = 0; i < 46; i++) {
      const t = tufts[i % 5 < 2 ? 0 : i % 5 < 4 ? 1 : 2], rim = Math.sqrt(r()), a = i * GOLD + span(-0.4, 0.4), old = r() < 0.09, long = (i < 22 ? span(0.33, 0.5) : span(0.16, 0.32)) * t.tall;
      out.push({ at: [t.x + Math.sin(a) * rim * 0.07, -0.05, t.z + Math.cos(a) * rim * 0.07], length: long, yaw: a, from: rim * 0.34 + span(0, 0.08), to: 0.35 + rim * 0.75 + long * span(0.7, 1.9), wide: span(0.0085, 0.0145), cut: CUT.blade, color: mixed(DEEP, LEAF, r() * 0.5), tip: old ? HAY : mixed(LEAF, FRESH, t.hue * 0.6 + r() * 0.4), thin: old ? 0.4 : 0.78 });
    }
    return out;
  },
  // A dead shrub forks from the ground: crooked boughs that spread like a bowl, each with its own crown of forks and those with twigs. Dark wood, only its ends are bleached.
  dead_bush: (r) => {
    const out: Part[] = [], span = (a: number, b: number): number => a + (b - a) * r(), put = (at: readonly number[], length: number, yaw: number, from: number, to: number, wide: number, color: Colour, tip: Colour): Part => { const p: Part = { at: [at[0], at[1], at[2]], length, yaw, from, to, wide, cut: CUT.stem, color, tip, thin: 0 }; out.push(p); return p; };
    const boughs = Array.from({ length: 6 }, (_, i) => put([Math.sin(i * GOLD) * 0.03, -0.05, Math.cos(i * GOLD) * 0.03], span(0.24, 0.4), i * GOLD + span(-0.3, 0.3), span(0.25, 0.7), span(0.05, 0.75), span(0.0125, 0.019), WOOD, mixed(WOOD, WORN, 0.25)));
    const forks = Array.from({ length: 21 }, (_, i) => { const b = boughs[i % 6]; return put(tipOf(b, 0.45 + 0.55 * ((Math.floor(i / 6) + 1) / 4)), span(0.14, 0.25), b.yaw + (i % 2 ? 1 : -1) * span(0.35, 1.25), span(0.3, 0.95), span(0, 0.8), span(0.0055, 0.008), mixed(WOOD, WORN, 0.2), mixed(WOOD, WORN, 0.6)); });
    for (let i = 0; i < 33; i++) { const f = forks[i % 21]; put(tipOf(f, i < 21 ? span(0.85, 1) : span(0.35, 0.75)), span(0.06, 0.14), f.yaw + (i % 2 ? 1 : -1) * span(0.3, 1.2), span(0.2, 1.05), span(0.1, 1.2), 0.0028, mixed(WOOD, WORN, 0.45), WORN); }
    return out;
  },
  reed: (r, own) => reeds(true, r, own),
  reed_on: (r, own) => reeds(false, r, own),
};

/**
 * Eight canes at the same places in every storey, so that a tall one is one plant, and leaves in two rows on each. Canes come
 * first: far off, where only the first sixteen parts are drawn, leaves without their canes hang in the air like dashes. Half of
 * the heads and a few leaves follow, for canes with nothing but heads look like bent wire.
 */
function reeds(top: boolean, r: () => number, own: () => number): Part[] {
  const out: Part[] = [], span = (a: number, b: number): number => a + (b - a) * r();
  const canes = Array.from({ length: 8 }, (_, i) => { const a = i * GOLD + own() * 0.5, d = i ? 0.09 + Math.sqrt(i / 7) * 0.27 : 0.02; return { x: Math.sin(a) * d, z: Math.cos(a) * d, yaw: own() * TURN, tall: own(), wide: 0.0085 + own() * 0.005 }; });
  const ends = canes.map((c) => { const p: Part = { at: [c.x, -0.02, c.z], length: top ? 0.4 + c.tall * 0.42 : 1.04, yaw: 0, from: 0, to: 0, wide: c.wide, cut: CUT.stem, color: CANE, tip: mixed(CANE, HAY, 0.35), thin: 0.1 }; out.push(p); return p; });
  const heads = (list: Part[]): void => list.forEach((c) => { out.push({ at: tipOf(c), length: span(0.17, 0.27), yaw: r() * TURN, from: 0.05, to: span(0.4, 0.95), wide: span(0.026, 0.042), cut: CUT.ear, color: PLUME, tip: mixed(PLUME, HAY, 0.6), thin: 0.5 }); });
  if (top) heads(ends.slice(0, 4));
  for (let k = 0; out.length < 56; k++) {
    if (top && k === 4) heads(ends.slice(4));
    // Steps by the golden section: however many leaves there are, those of a cane and those of the whole reed are spread over all heights.
    const c = canes[k % 8], round = Math.floor(k / 8), side = round % 2 ? Math.PI : 0, high = (((k % 8) * 0.618 + round * 0.382) % 1) * 0.86 + 0.06 + span(-0.03, 0.03);
    out.push({ at: [c.x, high * (top ? 0.36 + c.tall * 0.38 : 0.98), c.z], length: span(0.36, 0.64), yaw: c.yaw + side + span(-0.35, 0.35), from: span(0.16, 0.42), to: span(1.15, 2.35), wide: span(0.019, 0.031), cut: CUT.blade, color: mixed(DEEP, LEAF, 0.7), tip: r() < 0.14 ? HAY : mixed(LEAF, FRESH, r()), thin: 0.72 });
  }
  return out;
}

/**
 * Puts them into the book. The table keeps its size and its order, so nobody who reads it has to know.
 * `spare`: for phones, which have no triangles left. A plant then has no more parts than the one whose place it takes, and goes without its finest.
 */
export function flora(book: Book, spare = false): Book {
  for (const [name, grow] of Object.entries(GROW) as [RowName, Grower][]) for (let v = 0; v < KINDS; v++) {
    const row = ROWS.indexOf(name) * KINDS + v, parts = grow(dice(v * 131 + ROWS.indexOf(name) * 7 + 3), dice(v * 977 + 11)).slice(0, spare ? Math.min(PARTS, book.count[row]) : PARTS), from = row * book.width * 4;
    book.data.fill(0, from, from + book.width * 4); book.count[row] = parts.length;
    parts.forEach((p, i) => book.data.set([...p.at, p.length, p.yaw, p.from, p.to, p.wide, ...p.color, p.cut, ...p.tip, p.thin], from + i * TEXELS * 4));
  }
  return book;
}
export const GROWN = Object.keys(GROW) as RowName[];
