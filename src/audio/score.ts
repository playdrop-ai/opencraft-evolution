/**
 * The score. Nothing here makes sound: it decides which note is played when, from numbers and a seed.
 *
 * HARMONIC PLAN
 *
 * One warp for everything. All moods use the same seven notes: A B C# D E F# G#. What changes from mood to mood is which
 * of them is home, how fast the harmony moves and who plays. Because the notes are shared, any mood can follow any
 * other without a clash, and the interface and lamp sounds (A B C# E F#) fit all of them.
 *
 *   mood          home and colour      movement
 *   title         D, bright and open   D9 | A | F#m7 | E4     one motif, held far apart
 *   day           by region:           each region has its own home on the same seven notes
 *     terraces    D with a raised 4th  D7 | E/D | F#m7 | D9        B: Bm7 | F#m7 | A9 | E4
 *     copper      A, in threes         A9 | F#m7 | D7 | E4         B: Bm7 | C#m7 | D9 | E
 *     slats       E over a drone       E5 | D/E | A/E | E5         B: F#m7 | D9 | A | E4
 *     reeds       B, minor but light   Bm7 | E/B | Bm9 | A         B: D7 | C#m7 | F#m7 | E4
 *     frost       F#, wide spaces      F#m9 | D7 | A/C# | E4       B: Bm7 | D9 | F#m7 | C#m7
 *   dusk          B, bass walks down   Bm7 | A | E/G# | F#m7       B: D7 | C#m7 | Bm9 | F#4
 *   night         F#, almost still     F#m9 | D/F# | Bm7 | C#m7    long rests, a pipe alone
 *                 D, a memory of day   D9 | F#m7 | A9 | Bm9      the tune of the terraces, slower and lower
 *   underground   C# with D above it   C#5 | D/C# | F#m/C# | C#4   notes come back as echoes
 *                 F# over C#           F#m/C# | C#5 | Bm9 | C#4  a longer hall: later echoes, a plucked bass
 *   storm         C# with G for G#     C#5 | Bm7 | A7 | G          the only foreign note in the game: the Dimming has pulled one
 *                                                                  thread out of the warp, and the bass falls through the gap
 *                 C#, swinging         C#5 | D7 | Bm7 | G          the same gap crossed in leaps
 *   waylamp       A                    A9 | E/G# | F#m7 | D9       B: Bm7 | D | E | E4 -> A.  G# is back, so it lights up
 *   deep          C# home to A         C#m7 | F#m7 | Bm7 | E | A   falling fifths lead the underground note home. Each step
 *                                                                  brings back the motif of an earlier mood
 *
 * Form. A piece lasts two to four minutes and is written before it starts: an opening that only shows the harmony, the
 * motif stated and varied, a contrasting part with the motif upside down, a breath of a few seconds where nothing
 * starts, a climb on fragments, the motif again, and an ending that slows down. Then comes silence for two to
 * five minutes, longest at night, so over a long evening there is about as much quiet as music.
 *
 * A storm is written differently, see `gale`: strict time, ten beats to a chord, a bass that walks, and in the middle a clearing where
 * the drums nearly stop and a calm tune comes back with the wrong note in it. It ends in a climb that starts on E and goes up one step
 * with every chord, so that a Waylamp catching fire on A is where it was going. The climb also comes when it is needed: the
 * programme goes over to it at the next chord once one flame is missing.
 *
 * Weight. The bed rarely holds all its voices. Each plan says how many sound in which section, so a piece thins out and
 * fills up instead of standing there as one wall, and some pieces have a plucked bass and hardly any bed at all.
 *
 * Voice leading. The three upper voices of every chord move to the nearest free chord note and hold what they share.
 * Timing. Beats stretch by a few percent in slow waves, phrases slow down at their end, no two hands hit together.
 */
import { regionOf, type Region } from "./ambience";
import type { Instrument } from "./instruments";
import { dice } from "./synth";

export type Mood = "title" | "day" | "dusk" | "night" | "underground" | "storm" | "waylamp" | "deep";
export const MOODS: readonly Mood[] = ["title", "day", "dusk", "night", "underground", "storm", "waylamp", "deep"];

// ---- Notes and chords ----------------------------------------------------------------------------------------------
const NAMES = ["A", "B", "C#", "D", "E", "F#", "G#"], STEPS = [0, 2, 4, 5, 7, 9, 11];
/** Chord colours as steps above the root. The first entry is the root, the rest in order of importance. */
const COLOURS: Record<string, readonly number[]> = { "": [0, 2, 4], m: [0, 2, 4], "5": [0, 4, 0], "7": [0, 2, 6, 4], m7: [0, 2, 6, 4], "9": [0, 1, 2, 4], m9: [0, 1, 2, 6], "4": [0, 3, 4] };
export interface Chord { name: string; root: number; bass: number; /** Steps of the scale, 0 to 6. */ tones: readonly number[] }
export function chord(name: string): Chord {
  const [body, slash] = name.split("/"), head = /^[A-G]#?/.exec(body)![0], colour = COLOURS[body.slice(head.length)];
  // G is the lowered G#: same step of the scale, one semitone down, see `pitch`.
  const step = (n: string) => NAMES.indexOf(n === "G" ? "G#" : n), root = step(head);
  if (root < 0 || !colour) throw new Error(`unknown chord ${name}`);
  return { name, root, bass: slash ? step(slash) : root, tones: [...new Set(colour.map((s) => (root + s) % 7))] };
}
/** Midi note of a scale step, where step 0 is A2. `bare` lowers G# to G, for the storm. */
export const pitch = (step: number, bare = false): number => { const s = ((step % 7) + 7) % 7; return 45 + 12 * Math.floor(step / 7) + STEPS[s] - (bare && s === 6 ? 1 : 0); };

// ---- Plans ---------------------------------------------------------------------------------------------------------
/** A few steps up and down with their lengths in beats. It comes back in every section, changed each time. */
interface Motif { steps: readonly number[]; beats: readonly number[] }
export const MOTIFS = {
  terraces: { steps: [0, 3, 2, 5, 1], beats: [1.5, 0.5, 1, 2, 2] },
  copper: { steps: [0, 1, 4, 3], beats: [1, 0.5, 1.5, 2] },
  slats: { steps: [0, -1, 3, 0], beats: [2, 0.5, 1.5, 3] },
  reeds: { steps: [0, 2, -1, 1, -2], beats: [0.75, 0.75, 1.5, 1, 2] },
  frost: { steps: [0, 4, 3, 6], beats: [2, 1, 1, 3] },
  dusk: { steps: [0, -1, -4, -2], beats: [1.5, 0.5, 2, 3] },
  night: { steps: [0, 3, 2, -1], beats: [2, 1, 2, 3] },
  under: { steps: [0, 1, -3], beats: [1, 2, 4] },
} satisfies Record<string, Motif>;

export interface Plan {
  name: string; mood: Mood;
  /** Region that calls this home, for day pieces. */
  home?: Region;
  /** Seconds per beat and beats per chord. */
  beat: number; bar: number;
  motif: Motif; A: readonly string[]; B: readonly string[]; end: string;
  /**
   * Sections in order. i opening, A theme, a theme varied, B other harmony, C climb, . breath, o ending. Storms: s first gusts, t drive,
   * u the call, m clearing, r and R the two halves of the climb. Cues: d a door into the dark, x the opening of a film.
   */
  form: string;
  /** Other orders of the same sections. The seed takes one of them or `form`. */
  forms?: readonly string[];
  /** Storms: the harmony of the clearing, and the eight chords of the climb. */
  M?: readonly string[]; R?: readonly string[];
  /** Placed by hand, never picked by the programme. */
  cue?: boolean;
  /** Who plays the motif in turn, and who plays the weave. */
  lead: readonly Instrument[]; weave: Instrument; bed: Instrument;
  /** Who plays the bass: held, or plucked twice in each chord. */
  low: Instrument;
  /** How many of the three upper voices the bed holds, by section. Most sections leave some of them open. */
  cover: Readonly<Record<string, number>>;
  /** Notes of the weave per chord in half beats, 0 for none. */
  thick: number;
  /** Centre of the lead and of the upper voices, midi. */
  high: number; mid: number;
  loud: number; soft: number;
  /** Lowers G# to G. */
  bare?: boolean;
  /** Notes answer themselves, quieter each time, after this many beats. */
  echo?: number;
}
const plan = (p: Partial<Plan> & Pick<Plan, "name" | "mood" | "motif" | "A" | "B" | "end">): Plan => ({ beat: 0.62, bar: 8, form: "iAa.BA.Cao", lead: ["thread", "pipe", "glass"], weave: "thread", bed: "pad", low: "pad", cover: { i: 2, A: 2, a: 3, B: 2, C: 3, o: 2 }, thick: 5, high: 73, mid: 61, loud: 1, soft: 0.45, ...p });
export const PLANS: readonly Plan[] = [
  plan({ name: "far shelf", mood: "title", motif: MOTIFS.terraces, A: ["D9", "A", "F#m7", "E4"], B: ["Bm7", "D7", "A9", "E4"], end: "D9", beat: 0.74, form: "iA.aBA.o", lead: ["glass", "pipe"], cover: { i: 3, A: 1, a: 2, B: 3, o: 3 }, thick: 3 }),
  plan({ name: "terraces", mood: "day", home: "meadow", motif: MOTIFS.terraces, A: ["D7", "E/D", "F#m7", "D9"], B: ["Bm7", "F#m7", "A9", "E4"], end: "D9" }),
  plan({ name: "copper", mood: "day", home: "forest", motif: MOTIFS.copper, A: ["A9", "F#m7", "D7", "E4"], B: ["Bm7", "C#m7", "D9", "E"], end: "A9", low: "thread", cover: { i: 1, A: 0, a: 1, B: 2, C: 2, o: 2 }, loud: 1.1, beat: 0.56, bar: 9, thick: 6, lead: ["pipe", "thread", "glass"], form: "iAaB.AC.ao" }),
  plan({ name: "slats", mood: "day", home: "desert", motif: MOTIFS.slats, A: ["E5", "D/E", "A/E", "E5"], B: ["F#m7", "D9", "A", "E4"], end: "E5", cover: { i: 1, A: 0, a: 1, B: 3, o: 1 }, loud: 1.1, beat: 0.7, thick: 4, lead: ["pipe", "thread"], form: "iA.aB.Aao", high: 71, mid: 59, soft: 0.5 }),
  plan({ name: "reeds", mood: "day", home: "wetland", motif: MOTIFS.reeds, A: ["Bm7", "E/B", "Bm9", "A"], B: ["D7", "C#m7", "F#m7", "E4"], end: "Bm9", bed: "hum", low: "thread", cover: { i: 2, A: 1, a: 2, B: 2, C: 3, o: 1 }, beat: 0.66, bar: 7, thick: 4, lead: ["pipe", "glass"], form: "iAa.BA.Cao", high: 71 }),
  plan({ name: "frost", mood: "day", home: "heights", motif: MOTIFS.frost, A: ["F#m9", "D7", "A/C#", "E4"], B: ["Bm7", "D9", "F#m7", "C#m7"], end: "F#m9", cover: { i: 1, A: 0, a: 1, B: 1, o: 1 }, loud: 1.1, beat: 0.72, thick: 4, lead: ["glass", "pipe"], weave: "glass", form: "iA.aB.Ao", high: 76, mid: 63 }),
  plan({ name: "lamplight", mood: "dusk", motif: MOTIFS.dusk, A: ["Bm7", "A", "E/G#", "F#m7"], B: ["D7", "C#m7", "Bm9", "F#4"], end: "Bm9", bed: "hum", low: "thread", cover: { i: 2, A: 1, a: 2, B: 2, o: 2 }, beat: 0.74, thick: 3, lead: ["pipe", "thread"], form: "iAa.BAo", high: 69, mid: 59, soft: 0.58 }),
  plan({ name: "long shadow", mood: "dusk", motif: MOTIFS.dusk, A: ["F#m7", "E/G#", "A", "Bm7"], B: ["D9", "A/C#", "Bm7", "F#4"], end: "F#m9", cover: { i: 2, A: 1, a: 2, B: 3, o: 2 }, beat: 0.7, bar: 7, thick: 4, lead: ["thread", "pipe"], form: "iA.Ba.Ao", high: 69, mid: 59, soft: 0.56, loud: 0.95 }),
  plan({ name: "stillness", mood: "night", motif: MOTIFS.night, A: ["F#m9", "D/F#", "Bm7", "C#m7"], B: ["D7", "A/C#", "Bm9", "F#4"], end: "F#m9", cover: { i: 1, A: 1, a: 0, B: 2, o: 1 }, beat: 1.02, thick: 0, lead: ["pipe", "glass"], form: "iA.a.B.o", high: 66, mid: 57, soft: 0.7, loud: 0.85 }),
  plan({ name: "lone lamp", mood: "night", motif: MOTIFS.night, A: ["Bm9", "F#m7", "D7", "F#4"], B: ["E/G#", "F#m7", "D9", "C#m7"], end: "F#m9", low: "thread", cover: { i: 1, A: 0, a: 1, B: 2, o: 1 }, beat: 0.95, thick: 3, lead: ["glass", "pipe"], weave: "glass", form: "i.A.B.a.o", high: 73, mid: 57, soft: 0.66, loud: 0.85 }),
  plan({ name: "far window", mood: "night", motif: MOTIFS.terraces, A: ["D9", "F#m7", "A9", "Bm9"], B: ["E4", "C#m7", "D7", "F#m9"], end: "D9", bed: "hum", cover: { i: 1, A: 1, a: 0, B: 1, o: 1 }, beat: 1.08, bar: 7, thick: 2, lead: ["thread", "pipe"], weave: "glass", form: "iA..B.ao", high: 69, mid: 58, soft: 0.66, loud: 0.95 }),
  plan({ name: "glass water", mood: "underground", motif: MOTIFS.under, A: ["C#5", "D/C#", "F#m/C#", "C#4"], B: ["Bm7", "D7", "C#5", "C#4"], end: "C#5", cover: { i: 1, A: 0, a: 1, B: 2, o: 1 }, beat: 0.9, thick: 3, lead: ["glass", "glass", "pipe"], weave: "glass", form: "iA.a.B.ao", high: 73, mid: 57, soft: 0.5, loud: 0.85, echo: 1.5 }),
  plan({ name: "stone breath", mood: "underground", motif: MOTIFS.under, A: ["C#4", "F#m/C#", "D/C#", "C#5"], B: ["F#m9", "D9", "Bm7", "C#4"], end: "C#5", cover: { i: 1, A: 1, a: 1, B: 2, o: 1 }, beat: 1.05, bar: 7, thick: 0, lead: ["pipe", "glass"], bed: "hum", form: "i.A.B.a.o", high: 68, mid: 56, soft: 0.6, loud: 0.85, echo: 2 }),
  plan({ name: "long gallery", mood: "underground", motif: MOTIFS.under, A: ["F#m/C#", "C#5", "Bm9", "C#4"], B: ["D9", "A/C#", "F#m9", "C#m7"], end: "F#m9", low: "thread", cover: { i: 1, A: 0, a: 0, B: 2, o: 1 }, beat: 0.82, bar: 9, thick: 4, lead: ["pipe", "glass"], form: "iA.B.a.o", high: 71, mid: 57, soft: 0.54, loud: 0.95, echo: 2.5 }),
  plan({ name: "pulled thread", mood: "storm", motif: MOTIFS.under, A: ["C#5", "Bm7", "A7", "G"], B: ["Em7", "G", "F#m7", "C#5"], M: ["D9", "A/C#", "Bm7", "Em7"], R: ["Em7", "F#m7", "G", "A7", "Bm7", "C#5", "D9", "E4"], end: "E4", cover: { t: 1, u: 2, m: 3, r: 2, R: 3 }, beat: 0.4, bar: 10, thick: 0, lead: ["pipe", "thread"], form: "stumturR", forms: ["stmuturR", "sutmturR", "stumuturR"], high: 66, mid: 57, soft: 0.56, bare: true }),
  plan({ name: "frayed edge", mood: "storm", motif: MOTIFS.under, A: ["C#5", "D7", "Bm7", "G"], B: ["F#m7", "Em7", "G", "C#5"], M: ["G", "D/F#", "Em7", "Bm9"], R: ["C#5", "D7", "Em7", "F#m7", "G", "A7", "Bm7", "E4"], end: "E4", cover: { t: 1, u: 2, m: 3, r: 1, R: 3 }, beat: 0.44, bar: 10, thick: 0, lead: ["thread", "pipe"], form: "stutmurR", forms: ["stmtuurR", "sutmturR", "stumturR"], high: 68, mid: 57, soft: 0.56, bare: true }),
  plan({ name: "rekindled", mood: "waylamp", motif: MOTIFS.terraces, A: ["A9", "E/G#", "F#m7", "D9"], B: ["Bm7", "D", "E", "E4"], end: "A9", cover: { A: 2, a: 3, B: 3, C: 3, o: 3 }, beat: 0.5, thick: 8, lead: ["glass", "thread", "pipe"], bed: "hum", form: "AaBCAo", high: 76, mid: 61, soft: 0.34, loud: 1.1 }),
  plan({ name: "homeward", mood: "deep", motif: MOTIFS.under, A: ["C#m7", "F#m7", "Bm7", "E"], B: ["D9", "E/D", "C#m7", "F#m7"], end: "A9", cover: { i: 1, 1: 1, 2: 1, 3: 2, 4: 2, C: 3, B: 3, 5: 3, o: 3 }, beat: 0.6, thick: 7, lead: ["pipe", "thread", "glass"], bed: "hum", form: "i12.34CB5o", high: 73, mid: 60, soft: 0.38, loud: 1.1 }),
  // Two cues. The first is played when somebody walks into a cave. The second opens a film: strokes on 0, 0.5, 1, 1.5 and 2 s, where
  // it opens wide, and a bright chord on 4 s that wants to go on to D, the first chord of "terraces", on 5 s.
  plan({ name: "threshold", mood: "underground", motif: MOTIFS.under, A: ["C#5", "D/C#"], B: ["F#m/C#", "C#4"], end: "C#5", cue: true, cover: { d: 1 }, beat: 0.8, bar: 5, thick: 0, lead: ["pipe", "glass"], form: "d", high: 69, mid: 57, soft: 0.5, loud: 1, echo: 1.5 }),
  plan({ name: "first light", mood: "title", motif: MOTIFS.terraces, A: ["C#5", "E4", "A9"], B: ["C#5", "E4", "A9"], end: "A9", cue: true, cover: { x: 3 }, beat: 0.5, bar: 4, thick: 0, lead: ["pipe"], bed: "hum", form: "x", high: 76, mid: 61, soft: 0.34, loud: 1.1 }),
];
export const DOOR = PLANS.find((p) => p.name === "threshold")!;
/** The deep piece remembers: which motif each numbered section brings back. */
const MEMORY: readonly Motif[] = [MOTIFS.under, MOTIFS.night, MOTIFS.dusk, MOTIFS.reeds, MOTIFS.terraces];

// ---- Writing a piece -----------------------------------------------------------------------------------------------
export interface Note {
  /** Seconds on the caller's clock. */
  at: number; inst: Instrument; note: number;
  /** 0..1 */
  loud: number; pan: number;
  /** 0 bright, 1 dark. */
  soft: number;
  /** Held notes only, seconds. */
  hold?: number; attack?: number; release?: number;
}
export interface Section { at: number; name: string }
export interface Piece { plan: Plan; notes: Note[]; sections: Section[]; chords: { at: number; name: string; upper: readonly number[] }[]; ends: number }

/** Upper voices of the next chord: every voice goes to the nearest chord note that no other voice has taken. */
export function lead(before: readonly number[], c: Chord, middle: number, bare = false): number[] {
  // The bass has the root, so with four or more notes to choose from the upper voices may leave it out.
  const tones = c.tones.length > 3 ? c.tones.filter((t) => t !== c.bass) : c.tones, spots: number[] = [];
  for (const t of tones) for (let o = 0; o < 5; o++) { const n = pitch(t + 7 * o, bare); if (Math.abs(n - middle) <= 9) spots.push(n); }
  spots.sort((a, b) => a - b);
  let best: number[] = [], least = Infinity;
  for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) for (let k = j + 1; k < spots.length; k++) {
    const v = [spots[i], spots[j], spots[k]], kinds = new Set(v.map((n) => n % 12)).size;
    let cost = (3 - Math.min(kinds, tones.length)) * 9 + (v[1] - v[0] < 3 ? 5 : 0) + (v[2] - v[1] < 3 ? 3 : 0) + (v[2] - v[0] > 16 ? 4 : 0) + Math.abs((v[0] + v[1] + v[2]) / 3 - middle) * 0.35;
    before.forEach((b, x) => { const d = Math.abs(v[x] - b); cost += d + (d > 4 ? (d - 4) * 3 : 0); });
    // All three sliding the same way sounds like one hand, not three voices.
    if (before.length && v.every((n, x) => n > before[x]) || before.length && v.every((n, x) => n < before[x])) cost += 2.5;
    if (cost < least) { least = cost; best = v; }
  }
  return best;
}
/** `hits` notes spread as evenly as they can be over `slots`, starting at `turn`. */
const spread = (hits: number, slots: number, turn: number): boolean[] => Array.from({ length: slots }, (_, i) => (((i + turn) * hits) % slots) < hits);

/** Ten beats of a storm in threes and twos. */
const CELLS: readonly (readonly number[])[] = [[3, 2, 3, 2], [2, 3, 2, 3], [3, 3, 2, 2], [2, 2, 3, 3], [3, 2, 2, 3], [2, 3, 3, 2]];
/** The falling calls of a storm: steps from the first note, and the beats they start on. */
const CALLS: readonly Motif[] = [{ steps: [0, -1, -3], beats: [1, 3.5, 6] }, { steps: [0, -3, -2], beats: [0.5, 3, 5] }, { steps: [0, 1, -3], beats: [1.5, 3, 6] }, { steps: [0, -1, -4], beats: [2, 4.5, 6.5] }, { steps: [0, -2, -5], beats: [1, 2.5, 5.5] }];

/** Writes a whole piece. The same plan and seed always give the same notes. */
export function compose(p: Plan, start: number, seed: number): Piece {
  const r = dice(seed * 31 + p.name.length * 7 + 11), notes: Note[] = [], sections: Section[] = [], chords: Piece["chords"] = [], wave = r() * 6.28;
  const form = p.forms ? [p.form, ...p.forms][Math.floor(r() * (p.forms.length + 1))] : p.form;
  let now = start, beats = 0, upper: number[] = [], turn = Math.floor(r() * 8), statement = 0;
  const jitter = (ms: number) => ((r() + r() + r()) / 1.5 - 1) * ms / 1000;
  const held = new Map<number, Note>();
  const put = (n: Note) => { n.at = Math.max(start, n.at); notes.push(n); return n; };

  /** The chords of a section. */
  const words = (kind: string): readonly string[] => {
    const other = kind === "B" || kind === "C" || kind === "3" || kind === "4" || kind === "u";
    return kind === "o" ? [other ? p.B[2] : p.A[2], p.A[1], p.end] : kind === "i" ? p.A.slice(0, 3) : other ? p.B : kind === "5" ? [...p.A, p.end]
      : kind === "s" ? [p.A[0], p.A[3]] : kind === "m" ? p.M! : kind === "r" ? p.R!.slice(0, 4) : kind === "R" ? p.R!.slice(4) : kind === "d" ? (r() < 0.6 ? p.A : p.B) : p.A;
  };
  const section = (kind: string, last: boolean, after: string | undefined) => {
    sections.push({ at: now, name: kind });
    if (kind === ".") { now += 5 + r() * 5; held.clear(); return; }
    const storm = "stumrR".includes(kind), names = words(kind);
    const force = p.loud * ({ i: 0.62, A: 0.82, a: 0.92, B: 1, C: 0.95, o: 0.66, s: 0.8, t: 0.95, u: 1, m: 0.8, r: 0.92, R: 1.02, d: 0.8, x: 0.9 }[kind] ?? 0.9);
    const player = kind === "i" || kind === "o" ? p.lead[0] : p.lead[statement++ % p.lead.length], motif = MEMORY[Number(kind) - 1] ?? p.motif;

    names.forEach((name, k) => {
      const c = chord(name), final = kind === "o" && k === names.length - 1, long = p.bar * (final ? 1.5 : 1), ending = k === names.length - 1 && !storm, times: number[] = [now];
      // The beat breathes: slow waves of a few percent, and it leans back at the end of each section.
      for (let b = 0; b < Math.ceil(long); b++, beats++) times.push(times[b] + p.beat * (storm ? 1 : 1 + 0.045 * Math.sin(beats / 5.3 + wave) + 0.02 * Math.sin(beats / 1.9) + (ending ? 0.16 * (b / long) ** 2 : 0) + (final ? 0.1 : 0)));
      const when = (b: number) => { const i = Math.min(times.length - 2, Math.floor(b)); return times[i] + (times[i + 1] - times[i]) * (b - i); }, length = when(long) - now;

      // Bed: three voices that move as little as they can, and a bass. A note that stays is held, not played again.
      upper = lead(upper, c, p.mid + (kind === "B" || kind === "C" ? 2 : kind === "r" ? k * 1.5 : kind === "R" ? 5 + k * 1.5 : kind === "x" ? k * 3 : 0), p.bare); chords.push({ at: now, name, upper });
      if (kind === "x") return opening(k, c, upper, force);
      const cover = p.cover[kind] ?? 0, holds = upper.map((_, x) => cover > 2 || (cover === 2 ? x !== 1 : cover === 1 && x === 1)), fresh = !held.size;
      upper.forEach((n, x) => {
        if (!holds[x]) return;
        const old = held.get(n);
        if (old && old.hold! < length * 1.6) { old.hold = when(long) - old.at; return; }
        // After a silence the voices come in one by one, slowly.
        held.set(n, put({ at: now + x * (0.05 + r() * 0.09) + (fresh && !storm ? x * p.beat * 0.7 : 0), inst: p.bed, note: n, loud: force * 0.3 * (1 - x * 0.08), pan: (x - 1) * 0.42, soft: Math.min(1, p.soft + 0.18), hold: length, attack: storm ? 0.5 : fresh ? 2.8 : 1.5, release: final ? 4.5 : 2.4 }));
      });
      for (const [n, note] of held) if (!upper.some((u, x) => u === n && holds[x]) || note.at + note.hold! < when(long) - 0.5) held.delete(n);
      let low = pitch(c.bass, p.bare); if (low > 50) low -= 12;
      if (storm) return gale(kind, k, c, low, names[k + 1] ?? (after ? words(after)[0] : p.A[0]), force, player);
      // A plucked bass gives the root and, later in the chord, the fifth or the root again.
      if (p.low === "thread") for (const [b, up] of [[0, 0], [long * 0.62, r() < 0.5 ? 7 : 0]]) put({ at: when(b) + jitter(24), inst: "thread", note: up && c.tones.includes((c.bass + 4) % 7) && pitch(c.bass + 4) - pitch(c.bass) === 7 ? low + 7 : low, loud: force * (b ? 0.34 : 0.56), pan: -0.06, soft: Math.min(1, p.soft + 0.1) });
      else put({ at: now + jitter(20) + 0.02, inst: "pad", note: low, loud: force * (kind === "i" ? 0.26 : 0.34), pan: 0, soft: p.soft + 0.2, hold: length * 0.96, attack: 0.9, release: final ? 4 : 2 });
      if (kind === "d") { threshold(k, c, when, force); now = when(long); return; }

      // Motif: stated on the first chord, answered on the third. The opening only shows its head, the climb its pieces.
      const says = kind === "i" ? k === 2 : kind === "o" ? k === 0 : kind === "C" ? true : k % 2 === 0;
      if (says && !final) {
        const answer = k >= 2, upside = kind === "B" || (kind === "a" && answer), piece = kind === "i" || kind === "o" ? 2 : kind === "C" ? 3 : motif.steps.length, wide = kind === "o" ? 1.6 : kind === "C" ? 0.75 : 1;
        // Begin on the chord note nearest to where this statement should lie; the ending comes to rest on one too.
        const aim = p.high + (kind === "C" ? k * 2.4 - 3 : answer ? 2 : 0) + (r() - 0.5) * 3 - (player === "pipe" ? 3 : 0), near = (want: number) => { let best = 0; for (let s = 7; s < 36; s++) if (c.tones.includes(s % 7) && Math.abs(pitch(s) - want) < Math.abs(pitch(best) - want)) best = s; return best; };
        const base = near(aim); let b = r() < 0.4 ? 0.5 : 0;
        for (let i = 0; i < piece; i++) {
          const raw = base + motif.steps[i] * (upside ? -1 : 1), step = i === piece - 1 ? near(pitch(raw)) : raw, len = motif.beats[i] * wide;
          if (b >= long - 0.5) break;
          sing(player, pitch(step, p.bare), when(b) + jitter(34) + 0.014, when(Math.min(long, b + len)) - when(b), force * (0.62 + 0.14 * Math.sin((Math.PI * (i + 0.5)) / piece)), player === "thread" ? -0.24 : player === "glass" ? 0.3 : 0.08);
          b += len;
        }
      }
      // Weave: broken chord notes that never start in the same place twice and leave room for the motif.
      const thick = p.thick ? Math.round(p.thick * ({ i: cover < 2 ? 0.5 : 0, A: 0.6, a: 1, B: 0.8, C: 1.2, o: 0.4 }[kind] ?? 1)) : 0;
      if (thick) {
        const slots = Math.floor(long) * 2, on = spread(Math.min(slots, thick), slots, turn); turn += 1 + Math.floor(r() * 3);
        // Glass has no low notes: it weaves an octave above the thread.
        const up = p.weave === "glass" ? 12 : 0, ladder = [...upper.map((n) => n + up), ...upper.map((n) => n + up + 12)].filter((n) => n < p.high + 4 + up).sort((a, b) => a - b); let at = Math.floor(r() * ladder.length), way = r() < 0.5 ? 1 : -1;
        for (let s = 0; s < slots; s++) {
          if (!on[s] || r() < 0.14 || (final && s > slots * 0.4)) continue;
          put({ at: when(s / 2 + (s % 2 ? 0.06 : 0)) + jitter(40), inst: p.weave, note: ladder[at], loud: force * (s === 0 ? 0.36 : 0.22 + 0.1 * r()), pan: 0.5 - ((ladder[at] - 50) / 30) * 0.9, soft: Math.min(1, p.soft + 0.1 + 0.15 * r()) });
          at += way * (r() < 0.25 ? 2 : 1); if (at < 0 || at >= ladder.length) { way = -way; at = Math.max(0, Math.min(ladder.length - 1, at + way * 2)); }
        }
      }
      now = when(long) + (ending && !last ? 0.25 + r() * 0.7 : 0);
    });
  };
  const sing = (inst: Instrument, note: number, at: number, length: number, loud: number, pan: number) => {
    const n = put({ at, inst, note, loud: loud * (inst === "pipe" ? 0.62 : 1), pan, soft: p.soft });
    if (inst === "pipe") Object.assign(n, { hold: Math.max(0.3, length * 0.94), attack: 0.09, release: 0.45 });
    if (p.echo) for (let i = 1; i < 4; i++) put({ ...n, at: n.at + i * p.echo * p.beat, loud: n.loud * 0.42 ** i, pan: -pan * (i % 2 ? 1.4 : -1.2), soft: Math.min(1, p.soft + 0.16 * i) });
  };
  // --- The storm ---
  /** Set once for each section of a storm: what the thread repeats, where the light drums fall, how the call goes. */
  let figure: { b: number; rung: number; loud: number }[] = [], taps: number[] = [], call = CALLS[0], under = 0;
  const stepOf = (note: number) => { let s = -7; while (pitch(s, p.bare) < note) s++; return s; };
  /** Ten beats cut into threes and twos. The thread starts each of them on another rung of the chord, so the same ten beats lean another way in every section. */
  const begin = (kind: string) => {
    const cells = CELLS[Math.floor(r() * CELLS.length)]; let b = 0, rung = Math.floor(r() * 4), way = r() < 0.5 ? 1 : -1; figure = []; taps = [];
    for (const n of cells) {
      figure.push({ b, rung, loud: 0.5 }); if (b % 5) taps.push(b);
      if (kind !== "s") { if (r() < 0.6) figure.push({ b: b + 1, rung: rung + way, loud: 0.3 }); if (n === 3 && r() < 0.7) figure.push({ b: b + 2, rung: rung + way * 2, loud: 0.34 }); if (r() < 0.3) figure.push({ b: b + n - 0.5, rung: rung - way, loud: 0.24 }); }
      b += n; rung = Math.max(0, Math.min(5, rung + way * (r() < 0.3 ? 2 : 1))); if (r() < 0.4 || rung === 5 || rung === 0) way = rung === 5 ? -1 : rung === 0 ? 1 : -way;
    }
    call = CALLS[Math.floor(r() * CALLS.length)];
  };
  /**
   * One chord of a storm. Time is strict: a low stroke on the first and the sixth of ten beats, whatever else happens, so a player can
   * feel where he is and a film can cut on it. What moves is the bass, which walks to the next chord, and the figure above it.
   */
  const gale = (kind: string, k: number, c: Chord, home: number, next: string, force: number, player: Instrument) => {
    const at = (b: number) => now + b * p.beat, climb = kind === "r" ? k : kind === "R" ? 4 + k : -1, m = kind === "m";
    if (!k) begin(kind);
    // The climb takes every root in the first octave above the last one, so the bass never falls back.
    let low = !climb && home > 45 ? home - 12 : home; if (climb > 0) { while (low - 12 > under) low -= 12; while (low <= under) low += 12; } under = low;
    let goal = pitch(chord(next).bass, p.bare); while (goal - low > 6) goal -= 12; while (low - goal > 6) goal += 12;
    const walk = pitch(stepOf(goal) + (goal > low ? -1 : 1), p.bare), turn = kind === "s" ? p.bar : m ? 7 : 8;
    const swell = climb < 0 ? 1 : 0.86 + climb * 0.04;
    put({ at: now + 0.01, inst: "pad", note: low, loud: force * (m ? 0.4 : 0.44) * swell, pan: 0, soft: p.soft + 0.12, hold: turn * p.beat, attack: 0.25, release: m ? 1.2 : 0.7 });
    if (turn < p.bar) put({ at: at(turn) + 0.01, inst: "pad", note: Math.max(38, walk === low ? goal : walk), loud: force * 0.36 * swell, pan: 0, soft: p.soft + 0.12, hold: (p.bar - turn) * p.beat, attack: 0.14, release: 0.5 });
    // Low strokes.
    for (const b of [0, 5]) put({ at: at(b) + jitter(b ? 12 : 6), inst: "drum", note: 0, loud: force * (m ? (b ? 0.2 : 0.36) : b ? 0.56 : 0.84) * swell, pan: 0, soft: m ? 0.5 : 0.28 });

    if (m) return clearing(k, c, at, force, player);
    // The plucked bass says the same as the held one, an edge to the walk. Phones hear only this one.
    if (kind !== "s") for (const [b, n, l] of [[0, low, 0.5], [5, r() < 0.5 && c.tones.includes((c.bass + 4) % 7) ? pitch(stepOf(low) + 4, p.bare) : low + 12, 0.32], [turn, walk === low ? goal : walk, 0.38]] as const) put({ at: at(b) + jitter(14), inst: "thread", note: n, loud: force * l * swell, pan: -0.08, soft: 0.5 });
    // Light strokes, more of them with every step of the climb.
    if (kind !== "s") for (const b of taps) if (r() < 0.85) put({ at: at(b) + jitter(12), inst: "drum", note: r() < 0.7 ? 1 : 2, loud: force * 0.36 * swell, pan: r() * 0.8 - 0.4, soft: 0.4 });
    if (climb >= 0) for (let b = 1; b < p.bar; b++) if (b !== 5 && !taps.includes(b) && r() < climb * 0.11) put({ at: at(b) + jitter(12), inst: "drum", note: 1, loud: force * (0.16 + 0.02 * climb), pan: r() * 0.8 - 0.4, soft: 0.45 });
    // The figure, on the notes of this chord. Every second chord leans it a rung higher and leaves out one stroke; the climb lifts it.
    const ladder = [...upper, ...upper.map((n) => n + 12)].sort((a, b) => a - b), lift = climb >= 0 ? climb * 0.4 : k % 2, skip = k % 2 ? 1 + Math.floor(r() * (figure.length - 1)) : -1;
    figure.forEach((f, i) => { if (i === skip) return; put({ at: at(f.b) + jitter(14), inst: "thread", note: ladder[Math.max(0, Math.min(5, Math.round(f.rung + lift)))], loud: force * f.loud * swell * (0.9 + 0.2 * r()), pan: i % 2 ? 0.34 : -0.34, soft: Math.max(0.3, 0.6 - Math.max(0, climb) * 0.03) }); });
    // The call falls over the first and third chord, and from far away something answers.
    if (kind === "u") {
      const other = p.lead[(p.lead.indexOf(player) + 1) % p.lead.length], top = nearest(c, p.high + (k > 1 ? 3 : 0)), first = call.beats[0] + (k > 1 ? 0.5 : 0);
      if (k % 2 === 0) call.steps.forEach((d, i) => sing(player, pitch(top + d, p.bare), at(first + call.beats[i] - call.beats[0]), p.beat * (i === 2 ? 3 : 2.3), force * (i ? 0.56 : 0.64), 0.2));
      else if (r() < 0.75) sing(other, pitch(nearest(c, p.high - 5), p.bare), at(4 + Math.floor(r() * 3) * 0.5), p.beat * 3, force * 0.34, -0.45);
    }
    // One long line through the whole climb, two notes to a chord, each a step above the last.
    if (climb >= 0) { if (!climb || line < 0) line = nearest(c, p.high - 11); for (const b of [0, 5]) { sing("pipe", pitch(line, p.bare), at(b), p.beat * 5.2, force * (0.5 + climb * 0.035), 0.12); if (climb > 3) put({ at: at(b) + jitter(12), inst: "glass", note: pitch(line, p.bare) + 12, loud: force * 0.16, pan: 0.4, soft: 0.5 }); line++; } }
    now = at(p.bar);
  };
  let line = -1;
  const nearest = (c: Chord, want: number): number => { let best = 0; for (let s = 7; s < 36; s++) if (c.tones.includes(s % 7) && Math.abs(pitch(s, p.bare) - want) < Math.abs(pitch(best, p.bare) - want)) best = s; return best; };
  /** The middle of a storm: no figure, hardly a drum. A tune of the calm land comes through, slower, with the wrong seventh note. */
  let tune: Motif = MOTIFS.terraces;
  const clearing = (k: number, c: Chord, at: (b: number) => number, force: number, player: Instrument) => {
    if (!k) tune = [MOTIFS.terraces, MOTIFS.dusk, MOTIFS.reeds, MOTIFS.night][Math.floor(r() * 4)];
    const total = tune.beats.reduce((a, b) => a + b), wide = 9 / total;
    if (k === 0 || k === 2) { const base = nearest(c, p.high + (k ? 5 : 1)); let b = 0.5; tune.steps.forEach((d, i) => { const len = tune.beats[i] * wide; sing(k ? "pipe" : player, pitch(base + (k ? -d : d), p.bare), at(b), len * p.beat, force * 0.72, k ? 0.16 : -0.1); b += len; }); }
    else for (let i = 0; i < 3; i++) put({ at: at(1.5 + i * 2.5 + (r() < 0.4 ? 0.5 : 0)) + jitter(30), inst: "glass", note: upper[(i + k) % 3] + 24, loud: force * 0.3 * (1 - i * 0.2), pan: 0.5 - i * 0.4, soft: 0.45 });
    // The strokes gather again at the end of it.
    if (k === 3) for (let b = 6; b < p.bar; b++) put({ at: at(b) + jitter(8), inst: "drum", note: b % 2 ? 1 : 2, loud: force * (0.14 + (b - 6) * 0.07), pan: (b - 7.5) * 0.2, soft: 0.45 });
    now = at(p.bar);
  };

  // --- Cues ---
  /** Four long notes at the mouth of a cave: three steps down into the dark, each of them answered by the walls, and one drop of glass. */
  const threshold = (k: number, c: Chord, when: (b: number) => number, force: number) => {
    if (k) { put({ at: when(1.5) + jitter(30), inst: "glass", note: pitch(nearest(c, 80)), loud: force * 0.4, pan: 0.45, soft: 0.4 }); sing("pipe", pitch(nearest(c, p.high - 8)), when(0.2), p.beat * 4, force * 0.62, -0.1); return; }
    const top = nearest(c, p.high + Math.floor(r() * 3) * 2), fall = [[0, 1, -1], [0, -1, -2], [0, -2, -1]][Math.floor(r() * 3)];
    fall.forEach((d, i) => sing("pipe", pitch(top + d), when(0.4 + i * 1.5) + jitter(30), p.beat * 1.6, force * (0.7 - i * 0.06), 0.1));
  };
  /** Five seconds for the opening of a film. Drums and chords lie exactly on the half second. */
  const opening = (k: number, c: Chord, voices: readonly number[], force: number) => {
    const from = now, t = (s: number) => from + s; let bass = pitch(c.bass); if (bass > 50) bass -= 12;
    const hold = [2, 2, 2.6][k], release = [0.5, 1.2, 2.6][k];
    put({ at: from, inst: "pad", note: bass, loud: force * [0.34, 0.5, 0.46][k], pan: 0, soft: 0.5, hold, attack: k ? 0.06 : 1.2, release });
    voices.forEach((n, x) => put({ at: from + (k ? x * 0.012 : 0), inst: "hum", note: n, loud: force * [0.26, 0.34, 0.36][k], pan: (x - 1) * 0.6, soft: 0.46 - k * 0.12, hold: hold - 0.1, attack: [1.6, 0.1, 0.05][k], release }));
    if (k === 0) {
      // The strokes grow, and between them a thread runs up the scale, faster than it can get there.
      [0.56, 0.62, 0.7, 0.8].forEach((l, i) => { put({ at: t(i * 0.5), inst: "drum", note: 0, loud: force * l, pan: 0, soft: 0.3 }); if (i) put({ at: t(i * 0.5), inst: "drum", note: 1, loud: force * 0.12 * (i + 1), pan: i % 2 ? 0.3 : -0.3, soft: 0.4 }); });
      const up = stepOf(49); for (let i = 0; i < 10; i++) put({ at: t(i < 6 ? i * 0.25 : 1.5 + (i - 6) * 0.125), inst: "thread", note: pitch(up + i), loud: force * (0.26 + i * 0.03), pan: i % 2 ? 0.35 : -0.35, soft: 0.5 - i * 0.02 });
      sing("pipe", pitch(nearest(c, 64)), t(1), 0.98, force * 0.4, 0);
    } else {
      // Wide: one stroke down through all strings, then only light on the half seconds.
      const root = stepOf(bass), wide = [root, ...voices.map(stepOf), stepOf(voices[2] + 12), ...(k > 1 ? [root + 4, stepOf(voices[0] + 12)] : [])].sort((a, b) => a - b);
      wide.forEach((s, i) => put({ at: t(i * (k > 1 ? 0.014 : 0.022)), inst: "thread", note: pitch(s), loud: force * (0.5 - i * 0.02), pan: -0.5 + i * (1 / wide.length), soft: 0.3 }));
      if (k === 1) { for (const n of [0, 1]) put({ at: from, inst: "drum", note: n, loud: force * (n ? 0.6 : 1), pan: 0, soft: 0.22 }); const top = nearest(c, 76); [0, 1, 2].forEach((d) => sing("pipe", pitch(top + d), t(0.5 + d * 0.5), 0.5, force * (0.5 + d * 0.05), 0.05)); [0.5, 1, 1.5].forEach((b, i) => put({ at: t(b), inst: "glass", note: voices[i] + 24, loud: force * 0.26, pan: 0.5 - i * 0.5, soft: 0.35 })); }
      else { sing("pipe", 81, from, 1.6, force * 0.66, 0.05); [81, 85, 88, 93].forEach((n, i) => put({ at: t(i * 0.03), inst: "glass", note: n, loud: force * (0.5 - i * 0.07), pan: 0.5 - i * 0.32, soft: 0.2 })); }
    }
    now = from + (k === 2 ? 1 : 2);
  };

  [...form].forEach((kind, i) => section(kind, i === form.length - 1, form[i + 1]));
  notes.sort((a, b) => a.at - b.at);
  return { plan: p, notes, sections, chords, ends: now };
}

// ---- What to play when ---------------------------------------------------------------------------------------------
export interface Scene { dayPhase: number; region: string; hush: number; title?: boolean; storm?: boolean; below?: boolean }
export function pickMood(v: Scene, sinceWaylamp: number, deep = false): Mood {
  if (v.title) return "title";
  if (sinceWaylamp < (deep ? 175 : 95)) return deep ? "deep" : "waylamp";
  if (v.storm) return "storm";
  if (v.below || regionOf(v.region) === "hollow") return "underground";
  const p = v.dayPhase;
  return p < 0.42 || p > 0.97 ? "day" : p < 0.56 ? "dusk" : "night";
}
/** Seconds of silence after a piece: least and most. The storm and the lamps leave none to speak of. */
export const RESTS: Record<Mood, readonly [number, number]> = { title: [14, 26], day: [130, 270], dusk: [50, 100], night: [170, 330], underground: [130, 270], storm: [0.5, 1], waylamp: [40, 60], deep: [60, 90] };
/** Seconds between writing a piece and its first note. */
const AHEAD = 4;
const URGENT: readonly Mood[] = ["storm", "waylamp", "deep"];
/** The same cave does not greet twice within ten minutes. Places within `reach` of where somebody went on that visit are the same cave. */
export const GREETING = { again: 600, reach: 30, stride: 16, spots: 80 };
/** Seconds between two climbs of one storm: long enough to be missed in between. */
const CLIMB_AGAIN = 24;
interface Cave { at: number; spots: { x: number; z: number }[] }
/** What the programme may know besides the mood. Without it there are no greetings and no early climbs. */
export interface Cues { /** Where the listener stands. */ place?: { x: number; z: number }; /** One flame is missing: the storm is about to end. */ climb?: boolean }

/** Runs the evening: picks pieces, leaves silence between them and turns from one mood to the next without a cut. */
export class Programme {
  mood: Mood | null = null; piece: Piece | null = null;
  /** When the next piece begins, if none is playing. */
  begins = 0;
  private cursor = 0; private index = 0; private wish: Mood | null = null; private wishSince = 0; private changed = -1e9; private last = "";
  private caves: Cave[] = []; private cave: Cave | null = null; private climbed = false; private climbEnds = -1e9;
  private readonly rnd: () => number;
  constructor(seed: number) { this.rnd = dice(seed + 5); }

  get section(): string { return this.piece ? `${this.piece.plan.name} ${this.piece.sections[this.at(this.cursor)]?.name ?? ""}` : "rest"; }
  /**
   * Call every frame. Returns the notes that start before `until`. `fade` is not 0 on the one call where the notes that
   * still sound should fade, and says over how many seconds.
   */
  next(now: number, until: number, want: Mood, region: string, { place, climb = false }: Cues = {}): { notes: Note[]; fade: number } {
    let fade = 0;
    // A cave nobody has greeted lately answers sooner: its phrase belongs to the first steps inside.
    const fresh = want === "underground" && this.mood !== want && !!place && !this.greeted(now, place);
    if (want !== this.wish) { this.wish = want; this.wishSince = now; }
    const urgent = URGENT.includes(want) || this.mood === "title" || want === "title";
    // A mood has to last a while before the music follows, so a cave mouth does not flip it back and forth.
    if (want !== this.mood && (this.mood === null || urgent || (now - this.wishSince > (fresh ? 2.5 : 5) && now - this.changed > 24))) {
      const left = this.mood, first = left === null, busy = !!this.piece && now > this.piece.notes[0]?.at, storm = this.mood === "storm";
      const door = fresh && place && !urgent && !first && left !== "waylamp" && left !== "deep";
      if (busy) fade = want === "storm" ? 1.8 : urgent ? 1.2 : storm || door ? 3 : 6;
      this.mood = want; this.changed = now;
      this.begins = now + (first ? 1.5 : want === "storm" ? 1.2 : want === "waylamp" ? 5 : want === "deep" ? 8.5 : want === "title" ? 2 : left === "title" ? 8 + this.rnd() * 7 : busy ? 25 + this.rnd() * 40 : Math.max(5, Math.min(100, this.begins - now)));
      this.piece = null; this.cave = null;
      if (door) { this.greet(now, place); this.begins = now + 1.5; this.piece = compose(DOOR, this.begins, Math.floor(this.rnd() * 1e6)); this.index = 0; }
    }
    if (place && this.mood === "underground" && want === "underground") this.walk(place);
    const mood = this.mood!;
    // Written ahead, so there is time to make the notes it needs.
    if (!this.piece && now + AHEAD >= this.begins) { this.piece = this.pick(mood, region, Math.max(now + 0.05, this.begins)); this.cursor = this.begins - 1; this.index = 0; }
    if (mood === "storm") this.climb(until, climb);
    const p = this.piece, notes: Note[] = [];
    if (!p) return { notes, fade };
    // After a stall (a hidden tab, a long frame) the missed notes are skipped, not played in one heap.
    for (; this.index < p.notes.length && p.notes[this.index].at < until; this.index++) if (p.notes[this.index].at >= now - 0.4) notes.push(p.notes[this.index]);
    this.cursor = until;
    if (until >= p.ends) { const [a, b] = p.plan === DOOR ? [25, 65] : RESTS[mood]; this.begins = p.ends + a + (b - a) * this.rnd(); this.piece = null; }
    return { notes, fade };
  }
  /**
   * Goes over to the climb at the next chord. What sounds or is on its way stays; only what was not handed out yet is written anew.
   * If the last flame takes longer than the climb, an ordinary piece follows, so the top is not worn out by waiting on it.
   */
  private climb(until: number, on: boolean): void {
    if (!on) { this.climbed = false; return; }
    const p = this.piece; if (this.climbed || !p || until < this.climbEnds + CLIMB_AGAIN) return;
    const here = p.sections[this.at(until)]?.name, turn = p.chords.find((c) => c.at > until + 1.2);
    if (here === "r" || here === "R" || !turn || p.chords[0].at > until) { this.climbed = here === "r" || here === "R"; return; }
    const top = compose({ ...p.plan, form: "rR", forms: undefined }, turn.at, Math.floor(this.rnd() * 1e6)), before = p.notes.filter((n) => n.at < turn.at - 0.06);
    for (const n of before) if (n.hold && n.at + n.hold > turn.at) n.hold = Math.max(0.1, turn.at - n.at);
    this.piece = { plan: p.plan, notes: [...before, ...top.notes], sections: [...p.sections.filter((s) => s.at < turn.at), ...top.sections], chords: [...p.chords.filter((c) => c.at < turn.at), ...top.chords], ends: top.ends };
    this.climbed = true; this.climbEnds = top.ends;
  }
  private caveAt(place: { x: number; z: number }): Cave | undefined { return this.caves.find((c) => c.spots.some((s) => Math.hypot(s.x - place.x, s.z - place.z) < GREETING.reach)); }
  private greeted(now: number, place: { x: number; z: number }): boolean { this.caves = this.caves.filter((c) => now - c.at < GREETING.again); return !!this.caveAt(place); }
  private greet(now: number, place: { x: number; z: number }): void { this.cave = { at: now, spots: [{ ...place }] }; this.caves.push(this.cave); }
  /** Remembers where a visit went, so the back door of a cave does not count as another cave. */
  private walk(place: { x: number; z: number }): void {
    const c = (this.cave ??= this.caveAt(place) ?? null);
    if (c && c.spots.length < GREETING.spots && c.spots.every((s) => Math.hypot(s.x - place.x, s.z - place.z) > GREETING.stride)) c.spots.push({ ...place });
  }
  private at(t: number): number { const s = this.piece!.sections; let i = 0; while (i + 1 < s.length && s[i + 1].at <= t) i++; return i; }
  /** The piece of this region comes about every other time. The same piece never comes twice in a row if there is another. */
  private pick(mood: Mood, region: string, at: number): Piece {
    const all = PLANS.filter((p) => p.mood === mood && !p.cue), home = all.find((p) => p.home === regionOf(region)), rest = all.filter((p) => p.name !== this.last);
    const p = home && home.name !== this.last && this.rnd() < 0.8 ? home : rest.length ? rest[Math.floor(this.rnd() * rest.length)] : all[0];
    this.last = p.name;
    return compose(p, at, Math.floor(this.rnd() * 1e6));
  }
}
