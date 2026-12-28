/**
 * Everything that happens once: the interface, lamps, tools in the air, water, creatures and the great moments.
 *
 * Everyday pitched sounds use the notes A B C# E F#, five notes that belong to every mood of the score (see score.ts). So a
 * pickup or a lamp never argues with the music, whatever is playing.
 */
import type { CreatureKind } from "../contract";
import type { UiCue } from "../ui/model";
import {
  FAMILIES, STUFF, SWINGS, SWING_TAKES, TAKES, TOUCHES, materialKey, renderMaterial, renderSwing, swingKey, type Family, type Stuff, type Swing, type Touch,
} from "./materials";
import { air, blank, bubble, creak, crumbs, dice, finish, hold, late, midi, pluck, ring, seedOf, strike, swell, voice, type Body, type Clip, type Making } from "./synth";

export { FAMILIES, TAKES, materialKey, type Family, type Touch };
const RATE = 24000;
type Out = Float32Array; type Rnd = () => number;

// ---- Creatures -----------------------------------------------------------------------------------------------------
export type Cry = "idle" | "hurt" | "end" | "special";
export const CRIES: readonly Cry[] = ["idle", "hurt", "end", "special"];
/** Idle calls come in two takes, `idle` and `idle2`. */
type Say = Cry | "idle2";
const SAYS: readonly Say[] = [...CRIES, "idle2"];
/** Everything a creature can say. */
export const saysOf = (kind: CreatureKind): string[] => SAYS.map((s) => cryKey(kind, s));
type Sing = (o: Out, r: Rnd, cry: Cry, second: boolean) => void | Generator<void>;
const HUM = [1, 0.7, 0.55, 0.4, 0.3, 0.22, 0.15, 0.1];
/** For the lowest voices: enough partials that a phone, which plays nothing below 350 Hz, still speaks. */
const DEEP = [1, 0.8, 0.75, 0.7, 0.66, 0.6, 0.55, 0.5, 0.44, 0.38, 0.32, 0.26, 0.2, 0.15];
/** Animals speak with a throat, the dead with less than one, and the three dangers of the dark through what they are made of. */
const SING: Record<CreatureKind, [seconds: number, rate: number, sing: Sing]> = {
  // Closed mouth first, then it opens, and the note sags at the end.
  cow: [1.3, 12000, (o, r, c, b) => {
    const f = c === "hurt" ? 190 : b ? 118 : 132, len = c === "hurt" ? 0.55 : c === "end" ? 1.25 : 1.1;
    voice(o, 12000, r, { length: len, amp: 0.7, partials: DEEP, mouth: [[330, 120, 1], [720, 170, 0.7], [1500, 260, 0.16]], breath: 0.12, wobble: 0.01, wobbleRate: 5, rough: 0.035, f: (t) => f * (0.86 + 0.2 * Math.min(1, t * 4) - (c === "end" ? 0.45 : 0.16) * t * t), shape: hold(0.22, 0.4) });
  }],
  // Short grunts through the nose; a squeal when it hurts.
  pig: [0.8, 12000, (o, r, c, b) => {
    if (c === "hurt" || c === "end") { voice(o, 12000, r, { length: c === "end" ? 0.75 : 0.45, amp: 0.6, partials: HUM, mouth: [[900, 260, 1], [2100, 420, 0.7]], breath: 0.25, wobble: 0.04, wobbleRate: 21, rough: 0.07, f: (t) => 520 * (1 + 0.5 * Math.sin(t * 3) - (c === "end" ? 0.7 * t : 0.2 * t)), shape: hold(0.08, 0.5) }); return; }
    const n = c === "special" ? 4 : b ? 3 : 2;
    for (let i = 0; i < n; i++) { const f = 104 + r() * 26; voice(o, 12000, r, { at: i * 0.19 + r() * 0.03, length: 0.15, amp: 0.7, partials: DEEP, mouth: [[420, 140, 1], [1150, 260, 0.5]], breath: 0.4, wobble: 0.05, wobbleRate: 34, rough: 0.12, f: (t) => f * (1.1 - 0.3 * t), shape: hold(0.15, 0.6) }); }
  }],
  // One vowel that shakes.
  sheep: [1.05, 16000, (o, r, c, b) => {
    const f = c === "hurt" ? 330 : b ? 236 : 262, len = c === "hurt" ? 0.45 : 0.9;
    voice(o, 16000, r, { length: len, amp: 0.65, partials: HUM, mouth: [[640, 170, 1], [1650, 280, 0.6]], breath: 0.12, wobble: 0.055, wobbleRate: 8.5, rough: 0.04, f: (t) => f * (1.04 - (c === "end" ? 0.4 : 0.1) * t), shape: (t) => hold(0.1, 0.5)(t) * (0.72 + 0.28 * Math.cos(t * len * 53)) });
  }],
  // Low clucks, and now and then a long one that climbs.
  chicken: [0.95, RATE, (o, r, c, b) => {
    const n = c === "hurt" ? 1 : c === "end" ? 2 : b ? 4 : 3;
    for (let i = 0; i < n; i++) { const f = 470 + r() * 70, at = i * (0.15 + r() * 0.05); voice(o, RATE, r, { at, length: 0.07, amp: 0.55, partials: [1, 0.6, 0.35, 0.2], mouth: [[950, 260, 1], [2200, 400, 0.4]], breath: 0.15, rough: 0.05, f: (t) => f * (1.25 - 0.5 * t), shape: hold(0.1, 0.7) }); }
    if (c !== "idle") voice(o, RATE, r, { at: c === "hurt" ? 0 : 0.34, length: c === "end" ? 0.55 : 0.32, amp: 0.6, partials: [1, 0.7, 0.4, 0.25], mouth: [[1150, 300, 1], [2600, 420, 0.5]], breath: 0.2, wobble: 0.03, wobbleRate: 24, rough: 0.06, f: (t) => 620 * (c === "end" ? 1.3 - 0.8 * t : 1 + 0.6 * t), shape: hold(0.15, 0.4) });
  }],
  // Air through loose lips; a neigh when there is reason for it.
  horse: [1.45, 12000, (o, r, c, b) => {
    if (c === "idle") { air(o, 12000, r, { amp: 0.8, length: b ? 0.5 : 0.75, from: 900, to: 420, q: 0.8, shape: (t) => hold(0.15, 0.6)(t) * (0.55 + 0.45 * Math.cos(t * (b ? 62 : 96))), flutter: 0.6 }); voice(o, 12000, r, { length: 0.5, amp: 0.25, partials: DEEP, mouth: [[380, 130, 1]], rough: 0.1, f: () => 92, shape: hold(0.2, 0.6) }); return; }
    const top = c === "hurt" ? 760 : 880, len = c === "hurt" ? 0.7 : 1.4;
    voice(o, 12000, r, { length: len, amp: 0.6, partials: HUM, mouth: [[1000, 300, 1], [2300, 420, 0.5]], breath: 0.22, wobble: 0.07, wobbleRate: 12, rough: 0.05, f: (t) => top * (t < 0.15 ? 0.7 + t * 2 : 1 - (t - 0.15) * (c === "end" ? 0.85 : 0.62)), shape: hold(0.08, 0.5) });
  }],
  // A short low bark; panting; and the long call when it has found somebody to stay with.
  wolf: [1.85, 12000, (o, r, c, b) => {
    if (c === "special") { voice(o, 12000, r, { length: 1.8, amp: 0.6, partials: [1, 0.35, 0.16, 0.08], mouth: [[520, 220, 1], [1100, 300, 0.3]], breath: 0.08, wobble: 0.007, wobbleRate: 5, f: (t) => 330 * (1 + 0.45 * Math.min(1, t * 3.2) - 0.35 * Math.max(0, t - 0.6)), shape: hold(0.2, 0.45) }); return; }
    if (c === "end" || c === "hurt") { voice(o, 12000, r, { length: c === "end" ? 0.8 : 0.35, amp: 0.55, partials: [1, 0.4, 0.2], mouth: [[800, 260, 1]], breath: 0.15, f: (t) => 690 * (1 + 0.25 * t - (c === "end" ? 0.8 : 0.45) * t), shape: hold(0.08, 0.6) }); return; }
    if (b) { for (let i = 0; i < 5; i++) air(o, 12000, r, { at: i * 0.21, amp: 0.5, length: 0.13, from: i % 2 ? 900 : 1300, to: i % 2 ? 1300 : 800, q: 0.9, shape: hold(0.4, 0.5) }); return; }
    for (const at of [0, 0.3]) { voice(o, 12000, r, { at, length: 0.16, amp: 0.8, partials: DEEP, mouth: [[520, 180, 1], [1300, 320, 0.6]], breath: 0.3, rough: 0.12, f: (t) => 210 * (1.25 - 0.55 * t), shape: hold(0.06, 0.7) }); }
  }],
  // Many hard feet, and a hiss.
  spider: [0.8, RATE, (o, r, c, b) => {
    const n = c === "special" ? 14 : c === "idle" ? (b ? 7 : 10) : 6; let at = 0;
    for (let i = 0; i < n; i++) { at += (b ? 0.05 : 0.03) + r() * 0.022; ring(o, RATE, r, { at, f: 900 + r() * 900, amp: 0.5 * (0.5 + r() * 0.5), body: [[1, 0.7, 0.006], [2.3, 0.4, 0.003]] }); }
    if (c !== "idle" || b) air(o, RATE, r, { at: 0.05, amp: c === "idle" ? 0.35 : 0.8, length: c === "end" ? 0.7 : 0.45, from: c === "end" ? 4200 : 3000, to: c === "end" ? 900 : 4600, q: 0.9, shape: hold(0.12, 0.7), flutter: 1.2 });
  }],
  fish: [0.5, RATE, (o, r, c) => { for (let i = 0; i < (c === "hurt" ? 6 : 3); i++) bubble(o, RATE, 0.02 + i * 0.07 + r() * 0.03, 420 + r() * 600, 0.4); if (c !== "idle") air(o, RATE, r, { amp: 0.5, length: 0.2, from: 900, to: 1900, q: 0.7, shape: hold(0.1, 0.8), flutter: 0.8 }); }],
  // A breath dragged over a dry throat. It never gets as far as a word.
  zombie: [1.55, 12000, (o, r, c, b) => {
    const f = c === "hurt" ? 118 : b ? 78 : 88, len = c === "hurt" ? 0.55 : c === "special" ? 1.2 : 1.55;
    voice(o, 12000, r, { length: len, amp: 0.75, partials: DEEP, mouth: [[470, 130, 1], [980, 200, 0.6], [2300, 380, 0.12]], breath: 0.32, wobble: 0.03, wobbleRate: 11, rough: 0.16, f: (t) => f * (1 + (b ? 0.16 : 0.24) * Math.sin(t * 3.4) - (c === "end" ? 0.5 : 0.12) * t), shape: hold(0.25, 0.45) });
    air(o, 12000, r, { amp: 0.3, length: len, from: 700, to: 380, q: 1.2, shape: hold(0.3, 0.5), flutter: 0.8 });
  }],
  // Dry sticks on a string.
  skeleton: [0.9, RATE, (o, r, c, b) => {
    const n = c === "end" ? 16 : c === "idle" ? (b ? 5 : 7) : 9; let at = 0;
    for (let i = 0; i < n; i++) { at += 0.035 + r() * (c === "end" ? 0.03 : 0.06); ring(o, RATE, r, { at, f: (c === "end" ? 760 - i * 22 : 620) + r() * 420, amp: 0.55 * (0.4 + r() * 0.6), body: [[1, 1, 0.016], [2.76, 0.45, 0.008], [5.2, 0.16, 0.004]] }); }
    if (c === "hurt" || c === "special") creak(o, RATE, r, { at: 0.05, length: 0.4, from: 40, to: 90, amp: 0.25, f: 820, body: [[1, 1, 0.008]] });
  }],
  // Thin wire that hums when it glows, with sparks.
  emberwisp: [1, RATE, (o, r, c, b) => {
    const f = c === "special" ? 740 : b ? 494 : 554; ring(o, RATE, r, { f, amp: 0.35, body: [[1, 1, 0.3], [1.414, 0.5, 0.22], [2.13, 0.3, 0.16], [2.77, 0.2, 0.1]], attack: 0.04, loose: 0.004 });
    voice(o, RATE, r, { length: 0.9, amp: 0.16, partials: [1, 0, 0.3, 0, 0.12], wobble: 0.02, wobbleRate: 27, f: (t) => f * (c === "end" ? 1 - 0.5 * t : c === "special" ? 1 + 0.3 * t : 1), shape: hold(0.3, 0.6) });
    for (let i = 0; i < (c === "special" ? 16 : 8); i++) ring(o, RATE, r, { at: r() * 0.8, f: 1800 + r() * 3000, amp: 0.3 * r(), body: [[1, 1, 0.0025]] });
  }],
  // A breath drawn in. Three close notes that never settle.
  hushling: [1.9, 16000, (o, r, c, b) => {
    const s = c === "hurt" ? hold(0.05, 0.8) : late, bendTo = c === "end" ? 1.7 : b ? 1.06 : 0.9;
    for (const f of [277, 294, 415]) voice(o, 16000, r, { length: 1.8, amp: 0.22, partials: [1, 0.12, 0.05], wobble: 0.008, wobbleRate: 2.7, f: (t) => f * bendTo ** t, shape: s });
    air(o, 16000, r, { amp: 0.7, length: 1.8, from: 420, to: c === "end" ? 1900 : 1150, q: 1.8, shape: s, flutter: 0.25 });
  }],
  // The storm: many veils at once around a low note that lost its fifth.
  dimming: [3, 16000, function* (o, r, c) {
    const up = c === "end" ? 0.8 : c === "special" ? 0.25 : 0, s = c === "hurt" ? hold(0.04, 0.8) : hold(0.35, 0.45);
    for (const [f, a] of [[69.3, 0.6], [98, 0.4], [138.6, 0.35], [196, 0.2], [277.2, 0.12]]) { yield; voice(o, 16000, r, { length: 2.9, amp: a, partials: HUM, mouth: [[260, 120, 1], [700, 200, 0.4]], wobble: 0.014, wobbleRate: 1.3 + a, rough: 0.03, f: (t) => f * (1 + up * t + (c === "hurt" ? 0.2 - 0.2 * t : 0)), shape: s }); }
    yield;
    air(o, 16000, r, { amp: 0.7, length: 2.8, from: 300, to: 950, q: 1, shape: s, flutter: 0.7 });
  }],
};
export const cryKey = (kind: CreatureKind, cry: Say) => `c.${kind}.${cry}`;

// ---- Moments -------------------------------------------------------------------------------------------------------
const BEAD: Body = [[1, 1, 1], [2.76, 0.2, 0.34], [5.4, 0.06, 0.14]], WOODBELL: Body = [[1, 0.9, 0.5], [2, 0.4, 0.34], [2.98, 0.24, 0.2], [4.21, 0.1, 0.1]];
/** Glass bead on glass bead. `long` is the ring of its first partial in seconds. */
const bead = (o: Out, r: Rnd, at: number, note: number, amp = 0.4, long = 0.16) => ring(o, RATE, r, { at, f: midi(note), amp, body: BEAD.map(([f, a, d]) => [f, a, d * long] as const), loose: 0.004, attack: 0.002 });
const thread = (o: Out, r: Rnd, at: number, note: number, amp = 0.5, long = 0.6) => pluck(o, RATE, r, { at, f: midi(note), amp, ring: long, bright: 0.45, soft: 0.55 });
const pat = (o: Out, r: Rnd, at: number, amp: number, from = 700, to = 300, length = 0.08) => air(o, RATE, r, { at, amp, length, from, to, q: 0.6, shape: hold(0.1, 0.8) });
const cloth = (o: Out, r: Rnd, at: number, amp: number, length: number, from: number, to: number) => air(o, RATE, r, { at, amp, length, from, to, q: 0.9, shape: hold(0.3, 0.6), flutter: 0.9 });
/** A held warm note: a hum from a distance, used where light returns. */
const glow = (o: Out, r: Rnd, at: number, length: number, note: number, amp: number) => voice(o, RATE, r, { at, length, amp, partials: [1, 0.32, 0.2, 0.09, 0.05], mouth: [[430, 260, 1], [900, 300, 0.4]], wobble: 0.003, wobbleRate: 4.6, f: () => midi(note), shape: hold(0.35, 0.55) });

/** Long moments are generators: they yield between voices, so a page without workers can breathe. */
type Make = (o: Out, r: Rnd) => void | Generator<void>;
interface Moment { seconds: number; loud: number; make: Make; /** Two channels, made from two throws of the same dice. */ wide?: boolean; rate?: number }
const moment = (seconds: number, loud: number, make: Make, wide = false, rate = RATE): Moment => ({ seconds, loud, make, wide, rate });
/** A fingertip on felt: a block that does not fit. No pitch, no edge and hardly any level, because whoever builds hears it a hundred times. */
const felt = (from: number) => moment(0.11, -38, (o, r) => { air(o, RATE, r, { amp: 0.7, length: 0.075, from, to: from * 0.55, q: 0.6, shape: hold(0.16, 0.8) }); strike(o, RATE, { f: from * 0.42, amp: 0.4, decay: 0.014, attack: 0.005, bend: 0.2 }); });
/** The storm in a few strokes, see `storm.first`. */
const COARSE = 6400;
/** One-off moments. Interface sounds are needle, thread, bead and cloth; nothing beeps. `loud` is LUFS, loudest 0.4 s. */
const MOMENTS: Record<string, Moment> = {
  "ui.move": moment(0.08, -39, (o, r) => { pat(o, r, 0, 0.6, 1900, 1300, 0.04); ring(o, RATE, r, { f: 660, amp: 0.2, body: [[1, 1, 0.008]] }); }),
  "ui.slot": moment(0.1, -37, (o, r) => { pat(o, r, 0, 0.5, 900, 500, 0.04); ring(o, RATE, r, { f: 370, amp: 0.5, body: [[1, 1, 0.018], [2.4, 0.3, 0.01]] }); }),
  "ui.open": moment(0.42, -31, (o, r) => { cloth(o, r, 0, 0.8, 0.26, 500, 1500); bead(o, r, 0.12, 76, 0.16, 0.12); }),
  "ui.close": moment(0.34, -32, (o, r) => { cloth(o, r, 0, 0.8, 0.2, 1300, 420); ring(o, RATE, r, { at: 0.15, f: 196, amp: 0.4, body: [[1, 1, 0.03], [2.4, 0.3, 0.015]] }); }),
  "ui.pick": moment(0.22, -33, (o, r) => { thread(o, r, 0, 73, 0.5, 0.25); pat(o, r, 0, 0.2, 1300, 700); }),
  "ui.drop": moment(0.2, -33, (o, r) => { pat(o, r, 0, 0.7, 520, 220, 0.09); strike(o, RATE, { f: 132, amp: 0.5, decay: 0.025, bend: 0.4 }); ring(o, RATE, r, { f: 330, amp: 0.2, body: [[1, 1, 0.02]] }); }),
  // Needle, needle, needle, then the thread is drawn tight and a bead closes it.
  "ui.make": moment(0.95, -26, (o, r) => { for (let i = 0; i < 3; i++) { pat(o, r, i * 0.085, 0.3, 1500, 900, 0.04); ring(o, RATE, r, { at: i * 0.085, f: 880 + i * 120, amp: 0.2, body: [[1, 1, 0.01]] }); } thread(o, r, 0.26, 57, 0.5); thread(o, r, 0.33, 64, 0.5); thread(o, r, 0.4, 69, 0.4); bead(o, r, 0.5, 85, 0.24, 0.16); }),
  // Two dull threads, the second a little lower: no, and nothing worse than no.
  "ui.deny": moment(0.36, -31, (o, r) => { pluck(o, RATE, r, { f: midi(49), amp: 0.7, ring: 0.18, bright: 0.2, soft: 0.8 }); pluck(o, RATE, r, { at: 0.1, f: midi(47), amp: 0.6, ring: 0.2, bright: 0.15, soft: 0.8 }); }),
  "ui.cant.0": felt(430), "ui.cant.1": felt(390),
  // The world changes its coat: a curtain of cloth and beads from low to high.
  "ui.look": moment(1.1, -27, (o, r) => { cloth(o, r, 0, 0.4, 0.8, 700, 3600); [64, 69, 73, 78, 81].forEach((n, i) => bead(o, r, 0.05 + i * 0.075, n, 0.26 - i * 0.02, 0.24)); }, true),
  "ui.start": moment(2.3, -24, function* (o, r) { [45, 52, 57, 59, 64].forEach((n, i) => thread(o, r, i * 0.1 + r() * 0.01, n, 0.5, 1.6)); yield; bead(o, r, 0.62, 81, 0.16, 0.5); glow(o, r, 0.2, 2, 57, 0.08); }, true),
  pickup: moment(0.3, -31.5, (o, r) => { pat(o, r, 0, 0.25, 900, 500, 0.05); thread(o, r, 0.012, 69, 0.5, 0.3); }),
  card: moment(1, -28, (o, r) => { air(o, RATE, r, { amp: 0.35, length: 0.12, from: 1600, to: 3600, q: 1, shape: hold(0.5, 0.4) }); bead(o, r, 0.1, 76, 0.3, 0.2); bead(o, r, 0.24, 83, 0.24, 0.26); }),
  hit: moment(0.26, -25, (o, r) => { strike(o, RATE, { f: 165, amp: 0.7, decay: 0.035, bend: 0.8 }); pat(o, r, 0, 0.7, 900, 320, 0.1); ring(o, RATE, r, { f: 410, amp: 0.3, body: [[1, 1, 0.018]] }); }),
  hurt: moment(0.5, -23, (o, r) => { strike(o, RATE, { f: 104, amp: 0.9, decay: 0.07, bend: 0.6 }); pat(o, r, 0, 0.8, 640, 200, 0.16); voice(o, RATE, r, { at: 0.02, length: 0.34, amp: 0.3, partials: HUM, mouth: [[420, 130, 1], [980, 200, 0.4]], breath: 0.3, f: (t) => 208 - t * 60, shape: hold(0.1, 0.7) }); }),
  faint: moment(3, -23, function* (o, r) { [64, 61, 57, 54, 49, 45].forEach((n, i) => thread(o, r, i * 0.27 + i * i * 0.012, n, 0.5 - i * 0.03, 1.2)); yield; cloth(o, r, 0.9, 0.35, 1.9, 900, 200); }, true),
  splash: moment(1, -25, (o, r) => { air(o, RATE, r, { amp: 0.9, length: 0.6, from: 900, to: 2300, q: 0.5, shape: (t) => Math.min(1, t * 25) * (1 - t) ** 2.6, flutter: 0.5 }); strike(o, RATE, { f: 120, amp: 0.5, decay: 0.05, bend: 0.9 }); for (let i = 0; i < 16; i++) bubble(o, RATE, 0.06 + r() ** 1.5 * 0.75, 380 + r() * 1100, 0.34 * (0.3 + r() * 0.7)); }),
  swim: moment(0.8, -30, (o, r) => { air(o, RATE, r, { amp: 0.7, length: 0.6, from: 480, to: 1100, q: 0.8, shape: hold(0.4, 0.5), flutter: 0.6 }); for (let i = 0; i < 6; i++) bubble(o, RATE, 0.2 + r() * 0.45, 420 + r() * 700, 0.3 * r()); }),
  eat: moment(0.9, -30, (o, r) => { for (let i = 0; i < 3; i++) { crumbs(o, RATE, r, { at: 0.02 + i * 0.27, length: 0.12, count: 26, amp: 0.6, low: 700, high: 3400, ring: 2, swell: 0.2 }); pat(o, r, 0.03 + i * 0.27, 0.3, 480, 300, 0.09); } }),
  "door.open": moment(0.6, -28, (o, r) => { ring(o, RATE, r, { f: 640, amp: 0.3, body: [[1, 1, 0.012], [2.2, 0.5, 0.006]] }); creak(o, RATE, r, { at: 0.05, length: 0.36, from: 34, to: 80, amp: 0.4, f: 410, body: [[1, 0.8, 0.012], [2.7, 0.4, 0.006]] }); ring(o, RATE, r, { at: 0.4, f: 190, amp: 0.4, body: [[1, 1, 0.04], [2.42, 0.4, 0.02]] }); }),
  "door.close": moment(0.6, -27, (o, r) => { creak(o, RATE, r, { length: 0.28, from: 76, to: 36, amp: 0.35, f: 380, body: [[1, 0.8, 0.012], [2.7, 0.4, 0.006]] }); ring(o, RATE, r, { at: 0.29, f: 158, amp: 0.8, body: [[1, 1, 0.05], [2.42, 0.5, 0.03], [4.1, 0.2, 0.015]] }); ring(o, RATE, r, { at: 0.34, f: 720, amp: 0.25, body: [[1, 1, 0.01]] }); }),
  // Light catches: a small push of warm air, then a note that stays a moment.
  "lamp.on": moment(1.2, -28, (o, r) => { air(o, RATE, r, { amp: 0.6, length: 0.22, from: 260, to: 820, q: 0.7, shape: hold(0.35, 0.6) }); crumbs(o, RATE, r, { at: 0.08, length: 0.5, count: 9, amp: 0.16, low: 1500, high: 4200, ring: 2 }); bead(o, r, 0.12, 76, 0.26, 0.3); glow(o, r, 0.1, 1, 64, 0.14); }),
  // Light is taken: the same air drawn back in, the note sinks.
  "lamp.off": moment(1, -28, (o, r) => { air(o, RATE, r, { amp: 0.7, length: 0.6, from: 900, to: 230, q: 1.1, shape: late, flutter: 0.3 }); voice(o, RATE, r, { at: 0.04, length: 0.85, amp: 0.3, partials: [1, 0.2, 0.08], f: (t) => midi(64) * 2 ** (-0.42 * t), shape: hold(0.3, 0.5) }); }),
  // While a fresh flame cannot be put out: two glasses tremble against each other for exactly as long as it holds (STORM.hold in
  // src/sim/tuning.ts, 3 s), then a needle drops. After that the storm may take it.
  "flame.hold": moment(3.5, -29.5, function* (o, r) { for (let i = 0; i < 22; i++) bead(o, r, 0.05 + i * 0.132 + r() * 0.012, i % 2 ? 83 : 76, 0.1 + 0.16 * Math.sin((Math.PI * (i + 2)) / 25), 0.1); yield; glow(o, r, 0, 3, 64, 0.1); pat(o, r, 3, 0.5, 1700, 900, 0.05); ring(o, RATE, r, { at: 3, f: 659, amp: 0.32, body: [[1, 1, 0.03], [2.4, 0.3, 0.012]] }); }),
  // A deep flame turned to gold and is safe for good.
  gold: moment(1.8, -24, function* (o, r) { [69, 73, 76, 81].forEach((n, i) => bead(o, r, i * 0.09, n, 0.3, 0.5)); yield; glow(o, r, 0.05, 1.6, 57, 0.18); yield; glow(o, r, 0.2, 1.5, 64, 0.14); }, true),
  // Somebody touched a dark Waylamp: everything is pulled toward it.
  storm: moment(3.4, -22, function* (o, r) { cloth(o, r, 0, 0.7, 2.6, 260, 1500); for (const [n, a] of [[37, 0.7], [43, 0.4], [49, 0.4], [55, 0.24]]) { yield; voice(o, RATE, r, { length: 3.2, amp: a, partials: HUM, mouth: [[240, 120, 1], [640, 200, 0.4]], wobble: 0.01, wobbleRate: 2 + a, rough: 0.03, f: (t) => midi(n) * (1 - 0.03 * t), shape: (t) => (t < 0.7 ? (t / 0.7) ** 2 : ((1 - t) / 0.3) ** 1.5) }); } yield; strike(o, RATE, { at: 2.2, f: 58, amp: 1, decay: 0.25, bend: 0.5 }); ring(o, RATE, r, { at: 2.2, f: 277, amp: 0.2, body: WOODBELL }); }, true),
  // The same storm in a tenth of the work: the swell and the blow at the same moments, no more than a small loudspeaker plays. It is made before everything
  // else and speaks where the true one would come too late, on a slow phone whose world opens under a storm.
  "storm.first": moment(3, -24.5, (o, r) => { air(o, COARSE, r, { amp: 0.6, length: 2.6, from: 260, to: 1500, q: 0.9, shape: hold(0.3, 0.6), flutter: 0.9 }); for (const [n, a] of [[43, 0.7], [49, 0.5]]) voice(o, COARSE, r, { length: 3, amp: a, partials: HUM.slice(0, 5), mouth: [[240, 120, 1], [640, 200, 0.4]], rough: 0.03, f: (t) => midi(n) * (1 - 0.03 * t), shape: (t) => (t < 0.75 ? (t / 0.75) ** 2 : ((1 - t) / 0.25) ** 1.5) }); strike(o, COARSE, { at: 2.2, f: 58, amp: 1, decay: 0.25, bend: 0.5 }); ring(o, COARSE, r, { at: 2.2, f: 277, amp: 0.2, body: WOODBELL }); }, false, COARSE),
  // The breath before a gust: everything is drawn in, and stops short. The director fits it to how long this storm breathes.
  "gust.draw": moment(1.4, -24, function* (o, r) { air(o, RATE, r, { amp: 0.8, length: 1.32, from: 280, to: 1900, q: 1.1, shape: late, flutter: 0.35 }); yield; for (const n of [55, 61, 62]) voice(o, RATE, r, { length: 1.32, amp: 0.2, partials: HUM, mouth: [[420, 160, 1], [980, 240, 0.5]], rough: 0.02, f: (t) => midi(n) * (1 + 0.16 * t * t), shape: late }); }),
  "gust.blow": moment(1.2, -21.5, function* (o, r) { strike(o, RATE, { f: 74, amp: 0.8, decay: 0.12, bend: 0.7 }); air(o, RATE, r, { amp: 1, length: 0.9, from: 1700, to: 300, q: 0.6, shape: hold(0.06, 0.85), flutter: 0.5 }); yield; cloth(o, r, 0.05, 0.6, 0.8, 1200, 420); voice(o, RATE, r, { length: 0.7, amp: 0.24, partials: HUM, mouth: [[520, 180, 1]], rough: 0.05, f: (t) => 196 * (1 - 0.3 * t), shape: hold(0.05, 0.8) }); }),
  // It has put out a flame and that cost it something: a long sigh that sags. The director plays every one lower.
  "storm.tire": moment(1.8, -25, function* (o, r) { air(o, RATE, r, { amp: 0.6, length: 1.5, from: 1100, to: 240, q: 1, shape: hold(0.12, 0.8), flutter: 0.6 }); yield; for (const [n, a] of [[55, 0.4], [61, 0.24]]) voice(o, RATE, r, { length: 1.65, amp: a, partials: HUM, mouth: [[460, 150, 1], [900, 220, 0.4]], breath: 0.2, wobble: 0.02, wobbleRate: 5, f: (t) => midi(n) * 2 ** (-0.55 * t * t), shape: hold(0.1, 0.75) }); }),
  // Struck loose: it whirls off, torn. For a few seconds it can do nothing.
  "storm.reel": moment(1.7, -24, function* (o, r) { crumbs(o, RATE, r, { length: 0.5, count: 40, amp: 0.4, low: 900, high: 4200, ring: 2, fall: 1.4, swell: 0.1 }); air(o, RATE, r, { amp: 0.8, length: 1.5, from: 1900, to: 420, q: 1.4, shape: hold(0.08, 0.8), flutter: 1.3 }); yield; voice(o, RATE, r, { length: 1.4, amp: 0.4, partials: HUM, mouth: [[560, 170, 1]], wobble: 0.09, wobbleRate: 9, f: (t) => 294 * (1 - 0.45 * t), shape: hold(0.06, 0.8) }); }),
  // One storm becomes two: cloth tears from end to end, and one held note parts into the two that do not fit.
  "storm.split": moment(2.8, -21.5, function* (o, r) { crumbs(o, RATE, r, { length: 1, count: 130, amp: 0.5, low: 500, high: 5200, ring: 1.6, fall: 0.6, swell: 0.5 }); cloth(o, r, 0, 0.8, 1.1, 400, 2600); for (const [to, a] of [[43, 0.5], [49, 0.4], [55, 0.36], [61, 0.3]]) { yield; const from = to < 50 ? 46 : 58; voice(o, RATE, r, { at: 0.1, length: 2.6, amp: a, partials: HUM, mouth: [[380, 140, 1], [820, 220, 0.5]], wobble: 0.01, wobbleRate: 3 + a, rough: 0.03, f: (t) => midi(from + (to - from) * Math.min(1, t * 2.2)), shape: hold(0.2, 0.5) }); } yield; strike(o, RATE, { at: 0.95, f: 62, amp: 0.9, decay: 0.2, bend: 0.5 }); }, true),
  // All four Waylamps burn: their four notes once more, and under them, from the middle of the land, something wakes and leaves its door ajar.
  "ring.whole": moment(4.4, -24, function* (o, r) { for (const [i, n] of [74, 76, 78, 81].entries()) { bead(o, r, i * 0.3, n, 0.3, 0.7); thread(o, r, i * 0.3, n - 24, 0.34, 1.2); yield; } for (const [i, n] of [45, 52, 57, 61].entries()) { glow(o, r, 1.3 + i * 0.22, 2.9 - i * 0.2, n, 0.22 - i * 0.03); yield; } air(o, RATE, r, { at: 1.1, amp: 0.22, length: 2.8, from: 220, to: 900, q: 1, shape: hold(0.5, 0.4) }); }, true),
  // The old lid gives way under a pick: rubble, then a cold draught out of a very large room, and far down a lamp that has heard it.
  "well.door": moment(3.2, -23.5, function* (o, r) { crumbs(o, RATE, r, { length: 1.1, count: 60, amp: 0.7, low: 420, high: 3000, ring: 4, fall: 1.4, swell: 0.15 }); strike(o, RATE, { at: 0.12, f: 66, amp: 0.7, decay: 0.14, bend: 0.6 }); yield; air(o, RATE, r, { at: 0.3, amp: 0.7, length: 2.6, from: 760, to: 260, q: 1.6, shape: hold(0.3, 0.6), flutter: 0.4 }); yield; ring(o, RATE, r, { at: 1.2, f: midi(61), amp: 0.3, body: WOODBELL.map(([f, a, d]) => [f, a, d * 2] as const), attack: 0.02, loose: 0.003 }); glow(o, r, 1.2, 1.9, 49, 0.14); }, true),
  // The deep lamp burns and the lid falls away: stone lets go all round, and warm air climbs the shaft to the sky.
  well: moment(4.8, -25, function* (o, r) { creak(o, RATE, r, { length: 0.8, from: 22, to: 60, amp: 0.4, f: 300, body: [[1, 1, 0.02], [2.7, 0.5, 0.01]] }); crumbs(o, RATE, r, { at: 0.3, length: 1.6, count: 90, amp: 0.6, low: 380, high: 2800, ring: 4, fall: 1.2, swell: 0.2 }); strike(o, RATE, { at: 0.7, f: 58, amp: 0.8, decay: 0.2, bend: 0.5 }); yield; air(o, RATE, r, { at: 0.9, amp: 0.7, length: 3.8, from: 260, to: 1500, q: 0.9, shape: hold(0.45, 0.45), flutter: 0.2 }); for (const [i, n] of [57, 64, 69].entries()) { yield; glow(o, r, 1.2 + i * 0.35, 3.4 - i * 0.35, n, 0.14); } }, true),
  // An old camp beside the trail burns again: three threads of the lamps at home, and somebody's kettle on its hook.
  waycamp: moment(2.2, -26.5, function* (o, r) { [57, 64, 71].forEach((n, i) => thread(o, r, 0.25 + i * 0.2, n, 0.42, 1.1)); bead(o, r, 0.95, 85, 0.16, 0.4); yield; glow(o, r, 0.3, 1.8, 57, 0.14); ring(o, RATE, r, { at: 1.15, f: 1109, amp: 0.1, body: [[1, 1, 0.08], [2.4, 0.4, 0.04]], attack: 0.004 }); }),
  // Warm air fills the coat of somebody who falls: a soft blow from below, and cloth that opens.
  updraft: moment(1.4, -26, function* (o, r) { air(o, RATE, r, { amp: 0.8, length: 1.25, from: 260, to: 980, q: 0.8, shape: hold(0.16, 0.7), flutter: 0.25 }); cloth(o, r, 0.04, 0.5, 0.4, 420, 1300); yield; glow(o, r, 0.1, 1.2, 57, 0.12); }),
  friend: moment(1.3, -26, (o, r) => { [69, 73, 78, 76].forEach((n, i) => thread(o, r, i * 0.13, n, 0.45, 0.6)); bead(o, r, 0.52, 88, 0.12, 0.3); }),
  // One stroke of the dusk count. The director plays as many strokes as there are warnings so far, each one lower.
  dusk: moment(1.9, -27, (o, r) => { ring(o, RATE, r, { f: midi(59), amp: 0.6, body: WOODBELL, attack: 0.004, loose: 0.004 }); voice(o, RATE, r, { length: 1.8, amp: 0.2, partials: [1, 0.3, 0.12], f: () => midi(47), shape: hold(0.15, 0.7) }); air(o, RATE, r, { amp: 0.14, length: 1.7, from: 700, to: 260, q: 1, shape: hold(0.3, 0.6) }); }),
  dawn: moment(3.8, -23, function* (o, r) { for (const [i, n] of [52, 57, 59, 64, 66, 73].entries()) { thread(o, r, i * 0.2 - i * i * 0.008, n, 0.42, 1.7); bead(o, r, i * 0.2 + 0.03, n + 12, 0.1, 0.5); yield; } glow(o, r, 0.6, 3, 57, 0.14); yield; glow(o, r, 0.9, 2.8, 64, 0.1); yield; air(o, RATE, r, { amp: 0.1, length: 2.6, from: 600, to: 2600, q: 0.8, shape: swell }); }, true),
  // A Waylamp: light climbs through an open chord without a third, so it can stand on any note. The director tunes it.
  waylamp: moment(6, -20.5, function* (o, r) {
    air(o, RATE, r, { amp: 0.34, length: 2, from: 240, to: 2400, q: 0.8, shape: (t) => (t < 0.62 ? (t / 0.62) ** 2 : ((1 - t) / 0.38) ** 2) });
    for (const [i, n] of [45, 52, 57, 59, 64, 69, 71, 76].entries()) { glow(o, r, 0.15 + i * 0.15, 5.4 - i * 0.2, n, 0.2 - i * 0.012); bead(o, r, 1.2 + i * 0.13, n + 12, 0.13, 0.9); yield; }
    thread(o, r, 1.2, 45, 0.4, 2.6); thread(o, r, 1.26, 57, 0.3, 2.2); strike(o, RATE, { at: 1.2, f: 82, amp: 0.4, decay: 0.3, bend: 0.4 });
  }, true),
  // The fifth: it starts far below, answers with the four calls of the others, and opens into the full chord.
  "waylamp.deep": moment(9.5, -19.5, function* (o, r) {
    strike(o, RATE, { f: 55, amp: 0.6, decay: 0.7, bend: 0.3, attack: 0.03 }); ring(o, RATE, r, { f: midi(49), amp: 0.3, body: WOODBELL.map(([f, a, d]) => [f, a, d * 2.4] as const), attack: 0.02, loose: 0.003 });
    air(o, RATE, r, { amp: 0.4, length: 4.4, from: 160, to: 1900, q: 0.8, shape: (t) => (t < 0.75 ? (t / 0.75) ** 2 : ((1 - t) / 0.25) ** 1.6) });
    // The roots of the four lamps, one after another: D, E, F#, A.
    for (const [i, [a, b]] of [[50, 57], [52, 59], [54, 61], [57, 64]].entries()) { yield; const at = 0.7 + i * 0.62; glow(o, r, at, 3.4, a, 0.22); glow(o, r, at + 0.12, 3.2, b, 0.16); bead(o, r, at + 0.1, b + 24, 0.12, 0.8); }
    for (const [i, n] of [45, 52, 57, 61, 64, 69, 73, 76].entries()) { yield; glow(o, r, 3.2 + i * 0.07, 6 - i * 0.1, n, 0.24 - i * 0.014); yield; thread(o, r, 3.3 + i * 0.09, n, 0.28, 2.6); }
    yield;
    for (let i = 0; i < 9; i++) bead(o, r, 3.6 + i * 0.19 + r() * 0.05, [81, 85, 88, 90, 93][Math.floor(r() * 5)], 0.09, 0.8);
  }, true),
  // The hand through the air, by what it holds.
  "swing.hand": moment(0.26, -36, (o, r) => air(o, RATE, r, { amp: 0.8, length: 0.2, from: 520, to: 900, q: 1.1, shape: hold(0.55, 0.4) })),
  "swing.sword": moment(0.42, -29, (o, r) => { air(o, RATE, r, { amp: 0.8, length: 0.34, from: 420, to: 1700, q: 1.8, shape: hold(0.6, 0.35) }); ring(o, RATE, r, { at: 0.2, f: 1320, amp: 0.08, body: [[1, 1, 0.09], [2.4, 0.4, 0.05]] }); }),
  "swing.bow": moment(0.45, -28, (o, r) => { pluck(o, RATE, r, { f: 138.6, amp: 0.7, ring: 0.22, bright: 0.5, soft: 0.4 }); air(o, RATE, r, { at: 0.01, amp: 0.4, length: 0.24, from: 1500, to: 700, q: 1.4, shape: hold(0.1, 0.8) }); }),
  "swing.line": moment(0.9, -28, (o, r) => { air(o, RATE, r, { amp: 0.6, length: 0.5, from: 900, to: 2600, q: 2, shape: hold(0.2, 0.6), flutter: 0.8 }); ring(o, RATE, r, { at: 0.42, f: 1480, amp: 0.3, body: [[1, 0.6, 0.05], [2.32, 0.3, 0.03]] }); creak(o, RATE, r, { at: 0.46, length: 0.36, from: 60, to: 95, amp: 0.2, f: 700, body: [[1, 1, 0.006]] }); }),
  // Metal that gives: a crack, and two pieces on the ground.
  "tool.broke": moment(0.7, -25, (o, r) => { ring(o, RATE, r, { f: 1240, amp: 0.6, body: [[1, 1, 0.03], [1.51, 0.6, 0.02], [2.43, 0.4, 0.012]] }); pat(o, r, 0, 0.8, 2600, 700, 0.06); for (const at of [0.17, 0.3]) ring(o, RATE, r, { at, f: 700 + r() * 300, amp: 0.3, body: [[1, 1, 0.03], [2.4, 0.4, 0.015]] }); }),
  // Two cuts of the shears, and something soft that falls.
  shear: moment(0.6, -28, (o, r) => { for (const at of [0, 0.19]) { air(o, RATE, r, { at, amp: 0.6, length: 0.07, from: 3000, to: 5200, q: 1.5, shape: hold(0.4, 0.5) }); ring(o, RATE, r, { at: at + 0.06, f: 3000, amp: 0.24, body: [[1, 0.6, 0.03], [1.62, 0.4, 0.02]] }); } cloth(o, r, 0.32, 0.5, 0.2, 900, 420); }),
  // A fuse eats its way along. The director lets it hiss for as long as it burns.
  fuse: moment(3, -28, function* (o, r) { air(o, RATE, r, { amp: 0.7, length: 2.9, from: 3200, to: 5200, q: 0.8, shape: hold(0.03, 0.04), flutter: 1.2 }); yield; crumbs(o, RATE, r, { length: 2.8, count: 130, amp: 0.4, low: 2200, high: 7000, ring: 1.6, swell: 0.1 }); }),
  // A blow one feels, then what it threw comes down.
  blast: moment(2.2, -17, function* (o, r) { strike(o, 12000, { f: 62, amp: 1, decay: 0.32, bend: 1.4 }); strike(o, 12000, { f: 118, amp: 0.7, decay: 0.12, bend: 1 }); air(o, 12000, r, { amp: 1, length: 1.5, from: 2600, to: 160, q: 0.4, shape: (t) => Math.min(1, t * 60) * (1 - t) ** 2.4, flutter: 0.4 }); yield; crumbs(o, 12000, r, { at: 0.25, length: 2, count: 120, amp: 0.5, low: 380, high: 3200, ring: 3, fall: 1.4, swell: 0.2 }); }, true, 12000),
  flap: moment(0.55, -29, (o, r) => { cloth(o, r, 0, 1, 0.22, 380, 900); pat(o, r, 0.16, 0.9, 420, 180, 0.12); cloth(o, r, 0.24, 0.4, 0.28, 900, 500); }),
  thump: moment(0.4, -25, (o, r) => { strike(o, RATE, { f: 74, amp: 1, decay: 0.07, bend: 0.8 }); pat(o, r, 0, 0.8, 380, 150, 0.16); cloth(o, r, 0.03, 0.3, 0.22, 1200, 500); }),
};
export const cueSound = (cue: UiCue): string => `ui.${cue}`;
export const MOMENT_IDS: readonly string[] = Object.keys(MOMENTS);

export function effectIds(): string[] {
  const ids = [...MOMENT_IDS];
  for (const s of STUFF) for (const touch of TOUCHES) for (let i = 0; i < TAKES[touch]; i++) ids.push(materialKey(s, touch, i));
  for (const t of SWINGS) for (let i = 0; i < SWING_TAKES; i++) ids.push(swingKey(t, i));
  for (const k of Object.keys(SING) as CreatureKind[]) for (const c of SAYS) ids.push(cryKey(k, c));
  return ids;
}
/** Calls are quieter than answers, and the storm is the largest thing in the world. */
const CRY_LOUD: Record<Say, number> = { idle: -29, idle2: -29, hurt: -26, end: -25, special: -25 };
/** Low and soft voices drown in the wind where high ones do not, dB. Measured with tools/listen/run.mjs hear: at twelve blocks each has to stand out of the air. */
const CARRIES: Partial<Record<CreatureKind, number>> = { cow: 3, pig: 2, horse: 1.5, zombie: 2.5, hushling: 2.5 };

export function renderEffect(id: string): Clip | Making | null {
  const [head, a, b, c] = id.split(".");
  if (head === "m" && (STUFF as readonly string[]).includes(a)) return renderMaterial(a as Stuff, b as Touch, Number(c));
  if (head === "t" && (SWINGS as readonly string[]).includes(a)) return renderSwing(a as Swing, Number(b));
  if (head === "c" && a in SING) return renderCry(id, a as CreatureKind, b as Say);
  return id in MOMENTS ? renderMoment(id) : null;
}
function* renderMoment(id: string): Making {
  const { seconds, loud, make, wide, rate = RATE } = MOMENTS[id], sides: Float32Array[] = [];
  for (let n = 0; n < (wide ? 2 : 1); n++) {
    const out = blank(seconds, rate); yield* make(out, dice(seedOf(id) + n * 104729)) ?? []; yield;
    sides.push(finish(out, rate, loud - (wide ? 3 : 0), { tail: Math.min(0.4, seconds * 0.2) })); yield;
  }
  return { rate, data: sides[0], right: sides[1] };
}
/** A creature's shorter calls do not fill the time its longest one needs. Silence at the end is not kept in memory. */
function trimmed(data: Float32Array, rate: number): Float32Array {
  let end = data.length; while (end > 0 && Math.abs(data[end - 1]) < 0.0006) end--;
  return data.slice(0, Math.min(data.length, end + Math.round(rate * 0.02)));
}
function* renderCry(id: string, kind: CreatureKind, say: Say): Making {
  const [seconds, rate, sing] = SING[kind], out = blank(seconds, rate);
  yield* sing(out, dice(seedOf(id)), say === "idle2" ? "idle" : say, say === "idle2") ?? []; yield;
  return { rate, data: trimmed(finish(out, rate, CRY_LOUD[say] + (say === "idle" || say === "idle2" ? CARRIES[kind] ?? 0 : 0) + (kind === "dimming" ? 4 : 0), { tail: 0.09, head: 0.004 }), rate) };
}
