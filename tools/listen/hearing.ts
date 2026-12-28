/**
 * What an ear would make of a sound, worked out: how loud (sone), how sharp (acum) and what covers what. A simplified form of
 * Zwicker's model: power in bands one Bark wide, spread to the bands beside it as the inner ear does, compressed, and added
 * up. It leaves out how a sound lingers after it ends. Its own checks are in tests/audio-hearing: a tone of 1 kHz at 40 dB is 1 sone,
 * ten decibels more are twice as loud, a noise of one Bark at 1 kHz and 60 dB is 1 acum. It ranks sounds, it does not judge them.
 */
import { fft, type Sound } from "./measure";

/** Where it is played. `phone`: one small loudspeaker, 24 dB per octave less below 250 Hz, so little is left under 200 Hz. */
export type Speaker = "phone" | "headphones";
/**
 * Sound pressure of a full-scale sine, dB. Play at -18 LUFS then arrives at about 65 dB, as loud as somebody talking to you across a
 * table, which is where most people set a phone.
 */
const FULL = 83;
/** Noise of a quiet living room, dB in each band: 35 dB in all, more of it at the bottom. Headphones keep half of it out. */
const ROOM = (f: number, on: Speaker): number => 31 - 5 * Math.log2(Math.max(100, f) / 100) - (on === "phone" ? 0 : 8);

const SIZE = 1024, HALF = 2, BANDS = 45;
export const bark = (f: number): number => 13 * Math.atan(0.00076 * f) + 3.5 * Math.atan((f / 7500) ** 2);
const hertz = (z: number): number => { let a = 0, b = 24000; while (b - a > 0.1) { const m = (a + b) / 2; if (bark(m) < z) a = m; else b = m; } return a; };
/** Middle of each band: half a Bark apart, each a whole Bark wide. */
const Z = Array.from({ length: BANDS }, (_, i) => 0.5 + i / HALF), F = Z.map(hertz);
/** Threshold in quiet, dB (Terhardt). */
const QUIET = F.map((f) => { const k = f / 1000; return 3.64 * k ** -0.8 - 6.5 * Math.exp(-0.6 * (k - 3.3) ** 2) + 1e-3 * k ** 4; });
const LOWER = 27, pow = (d: number) => 10 ** (d / 10), dB = (p: number) => 10 * Math.log10(Math.max(1e-12, p));

/** Power in each band over time, as pressure at the ear, one row for each `hop` seconds. */
export interface Heard { hop: number; rows: Float64Array[]; on: Speaker }
/** Splits a sound into bands. Channels are added up as power, as two ears do. */
export function ear(s: Sound, on: Speaker): Heard {
  const step = SIZE / 2, n = s.channels[0].length, rows: Float64Array[] = [], bin = s.rate / SIZE, re = new Float64Array(SIZE), im = new Float64Array(SIZE);
  const win = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  // Which bins belong to which bands, and what the loudspeaker does to them. A bin that lies across a border counts in part on both sides.
  const low = Z.map((z) => hertz(Math.max(0, z - 0.5)) / bin), high = Z.map((z) => hertz(z + 0.5) / bin), top = SIZE / 2 - 1;
  const play = Float64Array.from({ length: SIZE / 2 }, (_, k) => (on === "phone" ? 1 / (1 + (250 / Math.max(1, k * bin)) ** 8) : 1)), full = pow(FULL) * 2 * 2 / (SIZE * SIZE * 0.375);
  const channels = on === "phone" && s.channels.length > 1 ? [s.channels[0].map((v, i) => (v + s.channels[1][i]) / 2)] : s.channels;
  for (let from = 0; from < n; from += step) {
    const row = new Float64Array(BANDS), power = new Float64Array(SIZE / 2);
    for (const c of channels) { for (let i = 0; i < SIZE; i++) { re[i] = from + i < n ? c[from + i] * win[i] : 0; im[i] = 0; } fft(re, im); for (let k = 1; k <= top; k++) power[k] += (re[k] * re[k] + im[k] * im[k]) * play[k]; }
    for (let b = 0; b < BANDS; b++) { let p = 0; for (let k = Math.max(1, Math.floor(low[b] - 0.5)); k <= Math.min(top, Math.ceil(high[b] + 0.5)); k++) p += power[k] * Math.max(0, Math.min(1, Math.min(high[b], k + 0.5) - Math.max(low[b], k - 0.5))); row[b] = p * full; }
    rows.push(row);
  }
  return { hop: step / s.rate, rows, on };
}
/** What a band sets in motion beside itself: steeply downward, less steeply upward, and less so the louder it is. */
function spread(row: Float64Array): Float64Array {
  const out = Float64Array.from(row);
  for (let b = 0; b < BANDS; b++) {
    if (row[b] < 1e-3) continue;
    const up = pow(-Math.max(5, 24 + 230 / F[b] - 0.2 * dB(row[b]))), down = pow(-LOWER); let v = row[b];
    for (let i = b + HALF; i < BANDS && (v *= up) > 1e-4; i += HALF) out[i] += v; v = row[b];
    for (let i = b - HALF; i >= 0 && (v *= down) > 1e-4; i -= HALF) out[i] += v;
  }
  return out;
}
/** Loudness of each band in sone per Bark. The constant makes the tone of 1 kHz at 40 dB come out as 1 sone. */
const SONE = 0.1003;
const specific = (e: number, b: number): number => { const q = pow(QUIET[b]); return SONE * q ** 0.23 * ((0.5 + (0.5 * e) / q) ** 0.23 - 0.5 ** 0.23) - SONE * q ** 0.23 * (1 - 0.5 ** 0.23); };
const WEIGHT = Z.map((z) => (z > 15.8 ? 0.15 * Math.exp(0.42 * (z - 15.8)) + 0.85 : 1) * z), ACUM = 0.1125;

export interface Moment { /** sone */ loud: number; /** acum */ sharp: number }
export function moment(row: Float64Array): Moment {
  const e = spread(row); let loud = 0, sharp = 0;
  for (let b = 0; b < BANDS; b++) { const v = Math.max(0, specific(e[b], b)) / HALF; loud += v; sharp += v * WEIGHT[b]; }
  return { loud, sharp: loud > 0.02 ? (ACUM * sharp) / loud : 0 };
}
export const phon = (sone: number): number => (sone >= 1 ? 40 + 10 * Math.log2(sone) : 40 * Math.max(0, sone + 0.0005) ** 0.35);

/** Level of the noise in the room, band by band. */
const rooms: Record<Speaker, Float64Array> = { phone: Float64Array.from(F, (f) => pow(ROOM(f, "phone"))), headphones: Float64Array.from(F, (f) => pow(ROOM(f, "headphones"))) };
/** A sound is lost when it stays this far under what else there is, in every band. */
const UNDER = 4;
/**
 * How far a sound stands out of others that sound at the same time, dB, in the band where it does so best. Under 0 nobody hears it. The
 * room and the threshold of the ear count as others. `own` and `others` are rows of the same moment.
 */
export function margin(own: Float64Array, others: readonly Float64Array[], on: Speaker): number {
  const a = spread(own), sum = Float64Array.from(rooms[on]); for (const o of others) for (let b = 0; b < BANDS; b++) sum[b] += o[b];
  const cover = spread(sum); let best = -99;
  for (let b = 0; b < BANDS; b++) best = Math.max(best, Math.min(dB(a[b]) - QUIET[b], dB(a[b] / cover[b]) + UNDER));
  return best;
}
export const sum = (rows: readonly Float64Array[]): Float64Array => { const out = new Float64Array(BANDS); for (const r of rows) for (let b = 0; b < BANDS; b++) out[b] += r[b]; return out; };
export const at = <T,>(sorted: readonly T[], share: number): T => sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];
