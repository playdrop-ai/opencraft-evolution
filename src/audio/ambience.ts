/**
 * The air of each place, in two layers.
 *
 * Beds are loops of plain weather: wind, room, water. The deck plays each bed twice, at two speeds and on two sides (see
 * pool.ts), so one short mono clip becomes a wide sound whose two halves only meet again after several minutes.
 *
 * Life is everything one could point at: a creaking trunk, a drip, ice. It is never part of a loop. The director sets
 * single sounds around the listener at uneven times, by region and by hour, and falls silent when the Hush comes.
 */
import { air, blank, bubble, creak, crumbs, dice, finish, hold, level, midi, ring, seamless, seedOf, swell, voice, type Clip, type Making } from "./synth";

const RATE = 16000, LENGTH = 13, OVER = 2;
const TAU = Math.PI * 2;
type Out = Float32Array; type Rnd = () => number;

interface Wind {
  amp: number;
  /** The band wanders between these two pitches as the wind swells. */
  low: number; high: number; q?: number;
  /** 0 is a steady stream, 1 dies down completely between gusts. */
  gust?: number;
  /** Seconds from one swell to the next, roughly. */
  slow?: number;
}
/** Wind that swells. Yields once per second of sound. */
function* wind(o: Out, r: Rnd, w: Wind): Generator<void> {
  const q = w.q ?? 0.6, gust = w.gust ?? 0.6, slow = w.slow ?? 7, a = r() * TAU, b = r() * TAU, c = r() * TAU;
  let s1 = 0, s2 = 0, a1 = 0, a2 = 0, a3 = 0, amp = 0, step = 0;
  for (let i = 0; i < o.length; i++) {
    if ((i & 63) === 0) {
      const t = (i / RATE) * TAU, x = 0.5 + 0.28 * Math.sin(t / slow + a) + 0.16 * Math.sin((t * 1.73) / slow + b) + 0.06 * Math.sin((t * 4.1) / slow + c);
      const g = Math.tan((Math.PI * w.low * (w.high / w.low) ** x) / RATE), f = w.low * (w.high / w.low) ** x; a1 = 1 / (1 + g * (g + 1 / q)); a2 = g * a1; a3 = g * a2;
      const next = w.amp * (1 - gust + gust * x * x * 1.8) * Math.sqrt(q) * Math.min(12, Math.sqrt(2600 / f)); step = (next - amp) / 64;
    }
    amp += step;
    const v3 = r() * 2 - 1 - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3; s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
    o[i] += (v1 / q) * amp;
    if (i % RATE === RATE - 1) yield;
  }
}
/** Scatters short events over the loop, never on a grid. */
function* scatter(r: Rnd, perSecond: number, make: (at: number) => void): Generator<void> {
  let n = 0; for (let t = r() / perSecond; t < LENGTH + OVER; t += (0.35 + r() * 1.3) / perSecond) { make(t); if (++n % 6 === 0) yield; }
}

interface Bed { loud: number; make: (o: Out, r: Rnd) => Generator<void> }
const BEDS = {
  // Soft air over a slope, and long grass that answers each swell.
  meadow: { loud: -31, *make(o, r) { yield* wind(o, r, { amp: 0.5, low: 210, high: 680, slow: 8 }); yield* wind(o, r, { amp: 0.09, low: 2300, high: 4100, q: 0.9, gust: 0.95, slow: 6 }); } },
  // Deeper air between trunks, dry leaves that never quite rest.
  forest: { loud: -31, *make(o, r) { yield* wind(o, r, { amp: 0.5, low: 160, high: 480, slow: 9 }); yield* wind(o, r, { amp: 0.07, low: 2800, high: 5200, q: 0.7, gust: 1, slow: 5 }); yield* scatter(r, 5, (at) => crumbs(o, RATE, r, { at, length: 0.09, count: 4, amp: 0.05 + r() * 0.08, low: 1600, high: 5600, ring: 1.6 })); } },
  // Heat and grit. Where the wind crosses a gap in the rock it finds two notes, E and B.
  desert: { loud: -30, *make(o, r) { yield* wind(o, r, { amp: 0.5, low: 360, high: 1400, gust: 0.85, slow: 6 }); yield* wind(o, r, { amp: 0.07, low: 3200, high: 5200, gust: 1, slow: 4 }); yield* wind(o, r, { amp: 0.12, low: 163, high: 166.5, q: 16, gust: 0.95, slow: 5 }); yield* wind(o, r, { amp: 0.09, low: 245, high: 249, q: 18, gust: 1, slow: 7 }); } },
  // Hardly any wind. Water that moves without going anywhere.
  wetland: { loud: -33, *make(o, r) { yield* wind(o, r, { amp: 0.42, low: 140, high: 400, gust: 0.4, slow: 10 }); yield* wind(o, r, { amp: 0.1, low: 700, high: 1100, q: 1.5, gust: 0.9, slow: 3 }); yield* scatter(r, 1.1, (at) => bubble(o, RATE, at, 320 + r() * 700, 0.05 + r() * 0.06)); } },
  // Thin wind with a voice in it.
  heights: { loud: -31, *make(o, r) { yield* wind(o, r, { amp: 0.5, low: 420, high: 1500, gust: 0.8, slow: 7 }); yield* wind(o, r, { amp: 0.07, low: 735, high: 746, q: 20, gust: 1, slow: 5 }); yield* wind(o, r, { amp: 0.045, low: 1100, high: 1118, q: 24, gust: 1, slow: 8 }); } },
  // A hole in the ground: close and dull.
  hollow: { loud: -34, *make(o, r) { yield* wind(o, r, { amp: 0.4, low: 80, high: 170, gust: 0.35, slow: 10 }); yield* wind(o, r, { amp: 0.2, low: 240, high: 420, q: 2.5, gust: 0.6, slow: 8 }); } },
  water: { loud: -28, *make(o, r) { yield* wind(o, r, { amp: 0.5, low: 110, high: 300, gust: 0.4, slow: 5 }); yield* wind(o, r, { amp: 0.14, low: 420, high: 700, q: 2, gust: 0.8, slow: 3 }); yield* scatter(r, 4, (at) => bubble(o, RATE, at, 220 + r() * 620, 0.06 + r() * 0.12)); } },
  // The Hush: cloth drawn backward, and C# and D side by side, which will not agree. It speaks above 250 Hz too, or a phone would lose it.
  hush: { loud: -28, *make(o, r) {
    yield* scatter(r, 0.6, (at) => air(o, RATE, r, { at, amp: 0.34, length: 2.2, from: 260, to: 1300, q: 1.4, shape: (t) => t ** 2 * Math.min(1, (1 - t) * 8) }));
    for (const [f, a] of [[138.6, 0.3], [146.8, 0.26], [277.2, 0.16], [293.7, 0.14], [415.3, 0.06]]) yield* wind(o, r, { amp: a, low: f * 0.995, high: f * 1.005, q: 24, gust: 0.6, slow: 5 + r() * 5 });
  } },
  // The Dimming at work: veils that turn around you, and the G that does not belong.
  storm: { loud: -25.5, *make(o, r) {
    yield* wind(o, r, { amp: 0.6, low: 180, high: 1100, q: 1.3, gust: 0.9, slow: 2.6 }); yield* wind(o, r, { amp: 0.2, low: 1400, high: 2800, q: 1, gust: 1, slow: 1.7 });
    for (const [f, a] of [[138.6, 0.3], [196, 0.26], [277.2, 0.16], [392, 0.1]]) yield* wind(o, r, { amp: a, low: f * 0.99, high: f * 1.01, q: 18, gust: 0.7, slow: 3 + r() * 3 });
  } },
  // Air in the ears while gliding or falling. The director sets how strong.
  rush: { loud: -26, *make(o, r) { yield* wind(o, r, { amp: 0.6, low: 480, high: 1100, gust: 0.35, slow: 2.5 }); yield* wind(o, r, { amp: 0.14, low: 1900, high: 3000, gust: 0.6, slow: 1.8 }); } },
} satisfies Record<string, Bed>;
export type BedId = keyof typeof BEDS;
export const BED_IDS = Object.keys(BEDS) as BedId[];

/** What a region sounds like. Several share one air. */
export type Region = "meadow" | "forest" | "desert" | "wetland" | "heights" | "hollow";
export const AIRS: Readonly<Record<string, Region>> = {
  plains: "meadow", forest: "forest", birch_forest: "forest", taiga: "forest", snowy_peaks: "heights", desert: "desert", red_canyon: "desert", swamp: "wetland", river: "wetland", lake: "wetland", beach: "wetland", caves: "hollow",
};
/** Region names arrive in several spellings ("birch_forest", "Birch Forest"). */
export const regionOf = (name: string): Region => AIRS[name.toLowerCase().trim().replace(/[^a-z]+/g, "_")] ?? "meadow";

export function* makeBed(id: string): Making {
  const bed = (BEDS as Record<string, Bed>)[id], take = blank(LENGTH + OVER, RATE);
  yield* bed.make(take, dice(seedOf(`bed.${id}`)));
  yield;
  return { rate: RATE, data: level(seamless(take, LENGTH * RATE), RATE, bed.loud), loop: true };
}

// ---- Life ----------------------------------------------------------------------------------------------------------
const R2 = 22050;
type Make = (o: Out, r: Rnd) => void;
const LIFE: Record<string, [seconds: number, loud: number, make: Make]> = {
  // Somebody blowing over two reeds, far away. A fourth or a fifth, never a tune.
  reedpipe: [1.8, -34, (o, r) => { const n = [69, 71, 73, 76][Math.floor(r() * 4)], up = r() < 0.5 ? 5 : 7; for (const [at, k, len] of [[0, n, 0.55], [0.6 + r() * 0.15, n + up, 0.95]]) voice(o, R2, r, { at, length: len, amp: 0.4, partials: [1, 0.12, 0.09, 0.03], breath: 0.22, breathAt: midi(k) * 2, wobble: 0.004, wobbleRate: 5.2, f: (t) => midi(k) * (1 - 0.02 * Math.exp(-t * 14)), shape: hold(0.2, 0.55) }); }],
  // Night in the grass: a thimble shaken three times.
  thimble: [1.1, -37, (o, r) => { const f = 2480 + r() * 260; for (let k = 0; k < 3; k++) for (let i = 0; i < 6; i++) ring(o, R2, r, { at: 0.05 + k * 0.3 + i * 0.019, f, amp: 0.3 * Math.sin((Math.PI * (i + 1)) / 7), body: [[1, 1, 0.012], [1.5, 0.2, 0.008]], attack: 0.004, loose: 0.01 }); }],
  trunk: [1.5, -33, (o, r) => { const f = 260 + r() * 90; creak(o, R2, r, { at: 0.05, length: 1.2, from: 22, to: 46 + r() * 20, amp: 0.4, f, body: [[1, 1, 0.02], [2.42, 0.5, 0.012], [4.1, 0.2, 0.006]] }); }],
  tapper: [1, -35, (o, r) => { const f = 520 + r() * 180, n = 3 + Math.floor(r() * 4); for (let i = 0; i < n; i++) ring(o, R2, r, { at: 0.03 + i * (0.13 - i * 0.008), f, amp: 0.6 * (1 - i * 0.1), body: [[1, 1, 0.02], [2.5, 0.4, 0.01]], loose: 0.01 }); }],
  leaffall: [1.3, -36, (o, r) => { air(o, R2, r, { amp: 0.4, length: 1.2, from: 3600, to: 2100, q: 0.9, shape: swell, flutter: 1.4 }); crumbs(o, R2, r, { at: 0.1, length: 1, count: 26, amp: 0.4, low: 1500, high: 5200, ring: 1.6, fall: 0.3, swell: 0.3 }); }],
  gap: [2.6, -34, (o, r) => { const n = r() < 0.5 ? 52 : 59; voice(o, R2, r, { length: 2.5, amp: 0.4, partials: [1, 0.05, 0.16], breath: 0.6, breathAt: midi(n) * 3, wobble: 0.004, wobbleRate: 3, f: (t) => midi(n) * (1 + 0.02 * Math.sin(t * 5)), shape: hold(0.45, 0.45) }); }],
  slide: [1.7, -35, (o, r) => { air(o, R2, r, { amp: 0.5, length: 1.6, from: 4200, to: 2100, q: 0.7, shape: hold(0.3, 0.6), flutter: 0.6 }); crumbs(o, R2, r, { at: 0.2, length: 1.3, count: 60, amp: 0.3, low: 1900, high: 6000, ring: 1.4, fall: 1, swell: 0.3 }); }],
  drip: [0.8, -34, (o, r) => { const f = 620 + r() * 500; bubble(o, R2, 0.02, f, 0.6, 1.2); bubble(o, R2, 0.05 + r() * 0.03, f * 1.9, 0.25); bubble(o, R2, 0.2 + r() * 0.2, f * 0.8, 0.2); }],
  lap: [1.3, -35, (o, r) => { air(o, R2, r, { amp: 0.5, length: 1.1, from: 420, to: 900, q: 1, shape: hold(0.4, 0.5), flutter: 0.7 }); for (let i = 0; i < 6; i++) bubble(o, R2, 0.3 + r() * 0.7, 420 + r() * 800, 0.25 * r()); }],
  reeds: [0.9, -36, (o, r) => { for (let i = 0; i < 5; i++) ring(o, R2, r, { at: 0.03 + i * 0.12 + r() * 0.06, f: 540 + r() * 420, amp: 0.4 * (0.4 + r() * 0.6), body: [[1, 1, 0.022], [2.76, 0.3, 0.01]] }); air(o, R2, r, { amp: 0.12, length: 0.8, from: 2300, to: 3000, q: 0.9, shape: swell, flutter: 0.8 }); }],
  // Ice under tension: a high tick, and the crack running away beneath it.
  ice: [1.4, -35, (o, r) => { const f = 1500 + r() * 900; ring(o, R2, r, { at: 0.02, f, amp: 0.4, body: [[1, 1, 0.09], [1.52, 0.5, 0.06], [2.31, 0.25, 0.04]], attack: 0.002 }); voice(o, R2, r, { at: 0.03, length: 0.5, amp: 0.2, partials: [1, 0.2], f: (t) => f * 0.5 * 2 ** (-1.6 * t), shape: (t) => (1 - t) ** 3 * Math.min(1, t * 30) }); }],
  slump: [1, -35, (o, r) => { air(o, R2, r, { amp: 0.8, length: 0.3, from: 520, to: 200, q: 0.7, shape: hold(0.2, 0.7) }); crumbs(o, R2, r, { at: 0.08, length: 0.8, count: 50, amp: 0.3, low: 900, high: 3800, ring: 2.2, fall: 1.6 }); }],
  drops: [1.9, -34, (o, r) => { const f = 880 + r() * 420; for (let i = 0; i < 4; i++) bubble(o, R2, 0.02 + i * (0.36 + r() * 0.02), f, 0.6 * 0.5 ** i, 1.1); }],
  crystal: [2.8, -34, (o, r) => { const n = [73, 76, 80, 85][Math.floor(r() * 4)]; ring(o, R2, r, { f: midi(n), amp: 0.4, body: [[1, 1, 0.9], [2.003, 0.3, 0.6], [2.74, 0.2, 0.3], [4.1, 0.08, 0.2]], attack: 0.12, loose: 0.002 }); }],
  groan: [2.2, -35, (o, r) => { creak(o, R2, r, { length: 1.9, from: 11, to: 19, amp: 0.5, f: 210 + r() * 60, body: [[1, 1, 0.04], [2.1, 1, 0.025], [3.7, 0.6, 0.012]] }); crumbs(o, R2, r, { at: 0.8, length: 1.1, count: 14, amp: 0.2, low: 900, high: 3400, ring: 3 }); }],
};
export const LIFE_TAKES = 2;
export const lifeKey = (name: string, take: number) => `l.${name}.${take}`;
/** Who can be heard where: by day, by night, and seconds between two sounds. */
const HOMES: Record<Region, { day: readonly string[]; night: readonly string[]; every: number }> = {
  meadow: { day: ["reedpipe", "leaffall", "tapper"], night: ["thimble", "thimble", "reeds"], every: 7 },
  forest: { day: ["trunk", "leaffall", "tapper", "reedpipe"], night: ["trunk", "thimble", "leaffall"], every: 7 },
  desert: { day: ["gap", "slide", "slide"], night: ["gap", "slide", "thimble"], every: 9 },
  wetland: { day: ["drip", "lap", "reeds", "reedpipe"], night: ["drip", "lap", "thimble", "reeds"], every: 5.5 },
  heights: { day: ["ice", "slump", "trunk"], night: ["ice", "slump", "gap"], every: 8 },
  hollow: { day: ["drops", "groan", "drops", "crystal"], night: ["drops", "groan", "drops", "crystal"], every: 7 },
};
export const lifeAt = (where: Region, night: boolean): readonly string[] => HOMES[where][night ? "night" : "day"];
export const lifeEvery = (where: Region): number => HOMES[where].every;
export const lifeIds = (): string[] => Object.keys(LIFE).flatMap((n) => Array.from({ length: LIFE_TAKES }, (_, i) => lifeKey(n, i)));
export function renderLife(name: string, take: number): Clip | null {
  const entry = LIFE[name];
  if (!entry) return null;
  const out = blank(entry[0], R2);
  entry[2](out, dice(seedOf(`life.${name}`) + take * 7919));
  return { rate: R2, data: finish(out, R2, entry[1], { tail: 0.12, head: 0.004 }) };
}
