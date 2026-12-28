/**
 * Where a sound is and where you are. Distance takes level and brightness, a wall takes more of both, the side moves it
 * between the ears, and a roof overhead adds a room. All of it is worked out here and only carried out in pool.ts.
 */
import { blank, dice, type Clip, type Making } from "./synth";

export interface Spot { x: number; y: number; z: number }
export interface Ear extends Spot { yaw: number }
export interface Heard {
  gain: number;
  /** -1 left, 1 right. */
  pan: number;
  /** Hz above which the sound is gone. */
  cutoff: number;
  /** How much of it goes to the hall, against the direct sound. */
  wet: number;
}
const REACH = 44;
/** `walls` counts solid blocks on the way, `room` is 0 under the sky and 1 deep in a cave. */
export function hear(ear: Ear, at: Spot, walls: number, room: number): Heard {
  const dx = at.x - ear.x, dy = at.y - ear.y, dz = at.z - ear.z, d = Math.hypot(dx, dy, dz), s = Math.sin(ear.yaw), c = Math.cos(ear.yaw), one = Math.max(0.001, d);
  // Within arm's reach everything stays near the middle: your own pick must not jump from ear to ear.
  const near = Math.min(1, Math.max(0, d - 1) / 3), side = (dx * c - dz * s) / one, front = (-dx * s - dz * c) / one;
  const direct = (d <= 2 ? 1 : 2 / (2 + 0.9 * (d - 2))) * Math.max(0, Math.min(1, (REACH - d) / 14)) * 0.82 ** walls;
  const cutoff = 19000 * Math.exp(-d / 24) * (1 - 0.4 * near * Math.max(0, -front)) * 0.55 ** walls;
  // The room adds its own sound, so the direct part steps back a little and the sum stays as loud as outside.
  return { gain: direct * (1 - 0.14 * room), pan: side * (0.25 + 0.6 * near), cutoff: Math.max(420, cutoff), wet: (0.03 + 0.38 * room) * Math.min(3, 1 / Math.sqrt(Math.max(0.05, direct))) };
}

/** Material of a cell. Air, water, plants and leaves let sound through. */
export type FamilyAt = (x: number, y: number, z: number) => string;
const OPEN = new Set(["liquid", "plant", "leaf", ""]), HARD = new Set(["rock", "seam", "glass", "metal"]);
/** Solid blocks between two places, at most four: beyond that nothing more is lost. */
export function wallsBetween(familyAt: FamilyAt, a: Spot, b: Spot): number {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz), n = Math.min(40, Math.floor(d)); let walls = 0;
  // The last step is left out: a sound often comes from inside the block that makes it.
  for (let i = 1; i < n && walls < 4; i++) { const t = i / d; if (!OPEN.has(familyAt(Math.floor(a.x + dx * t), Math.floor(a.y + dy * t), Math.floor(a.z + dz * t)))) walls++; }
  return walls;
}

const FAR = 18, H = Math.SQRT1_2;
/** Directions to feel along, with how much each says about being indoors. Straight up counts most. */
const FEEL: readonly (readonly [x: number, y: number, z: number, weight: number])[] = [
  [0, 1, 0, 4], [H, H, 0, 1.5], [-H, H, 0, 1.5], [0, H, H, 1.5], [0, H, -H, 1.5],
  [1, 0.1, 0, 0.6], [-1, 0.1, 0, 0.6], [0, 0.1, 1, 0.6], [0, 0.1, -1, 0.6], [H, 0.1, H, 0.6], [-H, 0.1, H, 0.6], [H, 0.1, -H, 0.6], [-H, 0.1, -H, 0.6],
];
/** Feels for the walls around the listener, one direction per call, so it costs a few block reads per frame. */
export class Surroundings {
  /** 0 under the open sky, 1 with rock on every side. Follows slowly. */
  room = 0;
  /** 0 soft walls (earth, wood, cloth), 1 stone and glass. */
  hard = 0.5;
  private turn = 0; private readonly at = FEEL.map(() => FAR); private readonly stone = FEEL.map(() => 0);
  constructor(private readonly familyAt: FamilyAt) {}

  feel(p: Spot, dt: number): void {
    const i = this.turn++ % FEEL.length, [x, y, z] = FEEL[i]; let d = 1; this.at[i] = FAR; this.stone[i] = 0;
    for (; d < FAR; d++) { const f = this.familyAt(Math.floor(p.x + x * d), Math.floor(p.y + y * d), Math.floor(p.z + z * d)); if (!OPEN.has(f)) { this.at[i] = d; this.stone[i] = HARD.has(f) ? 1 : 0; break; } }
    let closed = 0, all = 0, hit = 0, stone = 0, sum = 0;
    FEEL.forEach(([, , , w], k) => { all += w; sum += this.at[k]; if (this.at[k] < FAR) { closed += w; hit++; stone += this.stone[k]; } });
    // Rock within one step on every side is not a cave: nobody answers the question (as in the interface sheet).
    const want = sum / FEEL.length < 1.05 || this.turn < FEEL.length ? 0 : Math.max(0, (closed / all - 0.45) / 0.55), k = Math.min(1, dt * 1.6);
    this.room += (want - this.room) * k; if (hit) this.hard += (stone / hit - this.hard) * k;
  }
}

/** Seconds of the one hall that everything shares. */
const TAIL = 1.7;
/**
 * A browser takes the answer of a hall apart on the page before it can play it: 24 ms at once on a slow phone. So it is handed over in halves, one after
 * the other, each with a convolver of its own, and the second begins where the first ends. The sum is the same, and the thread of the sound works a fifth more for it.
 */
export const HALVES = 2, HALF = TAIL / HALVES;
/** Whoever asks for one half asks for the other next. */
let whole: { rate: number; clip: Clip } | null = null;
export function* halfHall(rate: number, part: number): Making {
  const clip = whole?.rate === rate ? whole.clip : yield* makeHall(rate), n = Math.round(HALF * rate), cut = (x: Float32Array) => x.slice(part * n, part + 1 < HALVES ? (part + 1) * n : undefined);
  whole = part + 1 < HALVES ? { rate, clip } : null;
  return { rate, data: cut(clip.data), right: cut(clip.right!) };
}
/** Answer of a large room of cut stone: a few early walls, then a tail that darkens. Both ears get their own throw of the dice. */
export function* makeHall(rate: number): Making {
  const ear = function* (seed: number): Generator<void, Float32Array> {
    const r = dice(seed), out = blank(TAIL, rate), n = out.length;
    let a = 0, b = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate, k = 1 - Math.exp((-6.283 * (700 + 6200 * Math.exp(-t * 3.4))) / rate), build = Math.min(1, Math.max(0, t - 0.012) / 0.035);
      a += (r() * 2 - 1 - a) * k; b += (a - b) * k; out[i] = b * build * Math.exp(-t * 4.05) / Math.sqrt(k);
      if (i % 12000 === 11999) yield;
    }
    for (let i = 0; i < 9; i++) { const at = Math.round((0.009 + 0.0075 * i * (0.8 + r() * 0.5)) * rate), w = Math.round(rate * 0.0005); for (let j = -w; j <= w; j++) if (at + j >= 0) out[at + j] += (0.5 + 0.5 * Math.cos((Math.PI * j) / w)) * (r() < 0.5 ? -1 : 1) * 0.55 * 0.84 ** i; }
    // No rumble in the room, and as much energy out as in.
    let x1 = 0, y = 0, sum = 0; const hp = Math.exp((-6.283 * 160) / rate);
    for (let i = 0; i < n; i++) { const x = out[i]; y = hp * (y + x - x1); x1 = x; out[i] = y * Math.min(1, (n - i) / (rate * 0.2)); sum += out[i] * out[i]; }
    const g = 1 / Math.sqrt(sum); for (let i = 0; i < n; i++) out[i] *= g;
    return out;
  };
  const data = yield* ear(11); yield;
  return { rate, data, right: yield* ear(29) };
}
