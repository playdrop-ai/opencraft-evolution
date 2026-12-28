/**
 * The band of the score: thread (plucked), glass (struck), pipe (blown), pad (bowed), hum (sung) and drum. Each has a
 * few notes made in advance; the notes between are the nearest one played a little faster or slower.
 */
import { air, blank, crowd, dice, finish, level, midi, pluck, ring, seamless, seedOf, strike, type Clip, type Making } from "./synth";

export type Instrument = "thread" | "glass" | "pipe" | "pad" | "hum" | "drum";
interface Zones { low: number; step: number; count: number; /** Held notes are loops; the player shapes their start and end. */ held: boolean }
export const ZONES: Record<Instrument, Zones> = {
  thread: { low: 40, step: 4, count: 12, held: false },
  glass: { low: 61, step: 6, count: 6, held: false },
  pipe: { low: 57, step: 6, count: 5, held: true },
  pad: { low: 40, step: 6, count: 7, held: true },
  hum: { low: 45, step: 7, count: 5, held: true },
  drum: { low: 0, step: 1, count: 3, held: false },
};
export const INSTRUMENTS = Object.keys(ZONES) as Instrument[];
export const noteKey = (inst: Instrument, zone: number) => `i.${inst}.${zone}`;
export const bandIds = (inst?: Instrument): string[] => (inst ? [inst] : INSTRUMENTS).flatMap((k) => Array.from({ length: ZONES[k].count }, (_, i) => noteKey(k, i)));
/** Which clip plays a note, and how fast. Drums are numbered 0 to 2. */
export function noteFor(inst: Instrument, note: number): { id: string; speed: number } {
  const z = ZONES[inst], i = Math.max(0, Math.min(z.count - 1, Math.round((note - z.low) / z.step)));
  return { id: noteKey(inst, i), speed: inst === "drum" ? 1 : 2 ** ((note - z.low - i * z.step) / 12) };
}

const SLOW = 16000, FAST = 22050;
/** All instruments sit at the same loudness, so the numbers in the score mean the same thing for each. */
const LOUD = -23;
export function* makeNote(inst: Instrument, zone: number): Making {
  const z = ZONES[inst], note = z.low + zone * z.step, f = midi(note), r = dice(seedOf(`${inst}.${zone}`)), high = zone / Math.max(1, z.count - 1);
  if (inst === "thread") {
    const out = blank(3.1 - 1.5 * high, FAST);
    // Two threads a hair apart: that is the shimmer. Low ones are darker, high ones ring as long as they can.
    pluck(out, FAST, r, { f, amp: 1, ring: 3.4 - 0.6 * high, bright: 0.42 + 0.5 * high, soft: 0.62 - 0.3 * high, spot: 0.21 }); yield;
    pluck(out, FAST, r, { at: 0.003, f: f * 1.0016, amp: 0.55, ring: 2.8, bright: 0.3 + 0.5 * high, soft: 0.7 - 0.3 * high, spot: 0.33 }); yield;
    air(out, FAST, r, { amp: 0.05, length: 0.03, from: 1500, q: 0.8 });
    return { rate: FAST, data: finish(out, FAST, LOUD, { tail: 0.5 }) };
  }
  if (inst === "glass") {
    const out = blank(2.6 - 0.9 * high, FAST);
    ring(out, FAST, r, { f, amp: 1, body: [[1, 1, 0.62 - 0.2 * high], [2.003, 0.2, 0.4], [2.76, 0.13, 0.2], [4.1, 0.05, 0.12], [5.4, 0.03, 0.06]], loose: 0.0012, attack: 0.004 });
    ring(out, FAST, r, { f: f * 1.0022, amp: 0.4, body: [[1, 1, 0.5]], loose: 0, attack: 0.02 });
    return { rate: FAST, data: finish(out, FAST, LOUD, { tail: 0.4 }) };
  }
  if (inst === "drum") {
    const out = blank(0.9, SLOW);
    if (zone === 0) { strike(out, SLOW, { f: 66, amp: 1, decay: 0.16, bend: 0.55, attack: 0.004 }); strike(out, SLOW, { f: 151, amp: 0.4, decay: 0.07, bend: 0.3 }); air(out, SLOW, r, { amp: 0.5, length: 0.09, from: 420, to: 200, q: 0.6 }); }
    else if (zone === 1) { strike(out, SLOW, { f: 128, amp: 0.8, decay: 0.09, bend: 0.4, attack: 0.003 }); ring(out, SLOW, r, { f: 306, amp: 0.3, body: [[1, 1, 0.04], [1.6, 0.5, 0.03]] }); air(out, SLOW, r, { amp: 0.4, length: 0.06, from: 700, to: 400, q: 0.7 }); }
    else { ring(out, SLOW, r, { f: 610, amp: 0.4, body: [[1, 1, 0.02], [2.42, 0.5, 0.01]] }); air(out, SLOW, r, { amp: 0.4, length: 0.04, from: 1800, q: 0.8 }); }
    return { rate: SLOW, data: finish(out, SLOW, LOUD, { tail: 0.2 }) };
  }
  const out = blank(3, SLOW);
  if (inst === "pipe") {
    yield* crowd(out, SLOW, r, f, [1, 0.12 + 0.24 * (1 - high), 0.17, 0.04, 0.03], { width: 5, crowd: 5 });
    const breath = blank(3.4, SLOW); air(breath, SLOW, r, { amp: 0.42, length: 3.4, from: f * 2, q: 2.2, shape: () => 1, flutter: 0.3 });
    seamless(breath, out.length).forEach((v, i) => { out[i] += v; });
  } else if (inst === "pad") {
    // Low notes lean on their upper partials, or a phone would play nothing at all.
    const low = 1 - high; yield* crowd(out, SLOW, r, f, [1, 0.46 + 0.3 * low, 0.26 + 0.3 * low, 0.13 + 0.2 * low, 0.07 + 0.1 * low, 0.04 + 0.06 * low, 0.02], { width: 13, crowd: 5 });
  } else yield* crowd(out, SLOW, r, f, [1, 0.8, 0.66, 0.5, 0.4, 0.32, 0.26, 0.2, 0.16, 0.12, 0.1, 0.08], { width: 16, crowd: 4, mouth: [[330, 110, 1], [760, 150, 0.45], [2350, 300, 0.07]] });
  yield;
  return { rate: SLOW, data: level(out, SLOW, LOUD), loop: true };
}
