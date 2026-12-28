/**
 * Sound made from arithmetic. Every function here is pure, so the same code runs in the worker, in the page and
 * in Node tests. Nothing is sampled, quoted or downloaded.
 */
export interface Clip { rate: number; data: Float32Array; right?: Float32Array; loop?: boolean }
/** A clip in the making. It yields every few milliseconds of work, so a page without workers can breathe in between. */
export type Making = Generator<void, Clip>;
const TAU = Math.PI * 2;

/** Small seeded generator, so a sound is identical on every device. */
export function dice(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
/** Seed from a name, so clips can be added or reordered without changing the others. */
export function seedOf(name: string): number { let h = 2166136261; for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619); return (h >>> 0) % 1000003; }
export const blank = (seconds: number, rate: number): Float32Array => new Float32Array(Math.max(1, Math.round(seconds * rate)));
export const midi = (note: number): number => 440 * 2 ** ((note - 69) / 12);
export const gain = (db: number): number => 10 ** (db / 20);

// ---- Struck things -------------------------------------------------------------------------------------------------
export interface Strike { at?: number; f: number; amp: number; decay: number; bend?: number; attack?: number; phase?: number }
/** A dying partial: the base of struck wood, stone, glass and metal. `bend` slides the pitch, in octaves. */
export function strike(out: Float32Array, rate: number, s: Strike): void {
  if (s.f > rate * 0.45) return;
  const from = Math.round((s.at ?? 0) * rate), attack = Math.max(1, (s.attack ?? 0.0015) * rate), k = Math.exp(-1 / (s.decay * rate));
  const n = Math.min(out.length - from, Math.ceil(s.decay * rate * 7.5));
  if (from < 0) return;
  if (!s.bend) {
    // Two-term recurrence: the cheapest exact ringing there is, so a clip can afford hundreds of them.
    const w = (TAU * s.f) / rate, ph = s.phase ?? 0, a = 2 * k * Math.cos(w), b = -k * k;
    let y1 = (Math.sin(ph - w) / k) * s.amp, y2 = (Math.sin(ph - 2 * w) / (k * k)) * s.amp;
    for (let i = 0; i < n; i++) { const y = a * y1 + b * y2; y2 = y1; y1 = y; out[from + i] += i < attack ? (y * i) / attack : y; }
    return;
  }
  let env = s.amp, ph = s.phase ?? 0, slide = s.bend; const fall = Math.exp(-1 / (s.decay * rate * 0.6));
  for (let i = 0; i < n; i++) {
    ph += (TAU * s.f * (slide > 0.002 || slide < -0.002 ? 2 ** slide : 1)) / rate; slide *= fall;
    out[from + i] += Math.sin(ph) * env * (i < attack ? i / attack : 1);
    env *= k;
  }
}
/** Partials of one body, as [ratio, share, decay in seconds]. */
export type Body = readonly (readonly [ratio: number, amp: number, decay: number])[];
export function ring(out: Float32Array, rate: number, rnd: () => number, o: { at?: number; f: number; amp: number; body: Body; loose?: number; attack?: number }): void {
  for (const [r, a, d] of o.body) strike(out, rate, { at: o.at, f: o.f * r * (1 + (rnd() - 0.5) * (o.loose ?? 0.03)), amp: o.amp * a, decay: d, attack: o.attack ?? 0.0008, phase: rnd() * 0.6 });
}

// ---- Loose things --------------------------------------------------------------------------------------------------
export interface Crumbs { at?: number; length: number; count: number; amp: number; low: number; high: number; ring?: number; fall?: number; swell?: number }
/**
 * Many small collisions: gravel, sand, leaves, splinters. Each is a tiny ring at a random pitch, so the ear hears grains
 * and not hiss. `ring` is how many turns one grain lives, `fall` how fast they get fewer and weaker, `swell` how long
 * they take to build up (a share of the length).
 */
export function crumbs(out: Float32Array, rate: number, rnd: () => number, o: Crumbs): void {
  const span = Math.log(o.high / o.low), fall = o.fall ?? 3, turns = o.ring ?? 2.2, swell = o.swell ?? 0;
  for (let i = 0; i < o.count; i++) {
    // Early grains are both closer together and louder.
    const u = (i + rnd()) / o.count, t = fall > 0 ? -Math.log(1 - u * (1 - Math.exp(-fall * 0.6))) / (fall * 0.6) : u, f = o.low * Math.exp(rnd() * span);
    const up = swell ? Math.min(1, t / swell) : 1, a = o.amp * up * Math.exp(-fall * 0.5 * t) * (0.25 + 0.75 * rnd() ** 2) * Math.sqrt(o.low / f + 0.25);
    strike(out, rate, { at: (o.at ?? 0) + t * o.length, f, amp: a, decay: turns / f + 0.0004, attack: 0.25 / f, phase: rnd() * 6.28 });
  }
}

export interface Air { at?: number; amp: number; length: number; from: number; to?: number; q?: number; shape?: (t: number) => number; flutter?: number }
/** Noise through one moving band. `from` and `to` are centre pitches, `q` how narrow it is, `flutter` how unsteady. */
export function air(out: Float32Array, rate: number, rnd: () => number, o: Air): void {
  const from = Math.round((o.at ?? 0) * rate), n = Math.min(out.length - from, Math.round(o.length * rate)), q = o.q ?? 0.8, to = o.to ?? o.from, shape = o.shape ?? decay;
  let s1 = 0, s2 = 0, g = 0, a1 = 0, a2 = 0, a3 = 0, amp = 0, step = 0, wob = 1;
  for (let i = 0; i < n; i++) {
    if ((i & 31) === 0) {
      const t = i / n; if (o.flutter) wob += (1 + (rnd() * 2 - 1) * o.flutter * 3 - wob) * 0.18;
      const f = Math.min(rate * 0.42, o.from * (to / o.from) ** t); g = Math.tan((Math.PI * f) / rate); a1 = 1 / (1 + g * (g + 1 / q)); a2 = g * a1; a3 = g * a2;
      // Narrow and low bands let little noise through. This evens them out.
      const next = shape(t) * o.amp * wob * Math.sqrt(q) * Math.min(9, Math.sqrt((rate * 0.16) / f)); step = (next - amp) / 32;
    }
    amp += step;
    const v3 = rnd() * 2 - 1 - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3; s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
    out[from + i] += (v1 / q) * amp;
  }
}
/** Envelopes over 0..1. */
export const decay = (t: number): number => Math.min(1, t * 40) * Math.exp(-5 * t) * (1 - t);
export const swell = (t: number): number => Math.sin(Math.PI * t) ** 2;
export const late = (t: number): number => t ** 2.2 * Math.min(1, (1 - t) * 9);
export const hold = (attack: number, release: number) => (t: number): number => { const x = Math.min(1, t / attack, (1 - t) / release); return x * x * (3 - 2 * x); };

/** A bubble closing under water: a short ring that climbs as it dies. Small bubbles are high and brief. */
export function bubble(out: Float32Array, rate: number, at: number, f: number, amp: number, climb = 1): void {
  const radius = 3 / f, d = 0.13 / radius + 0.0072 * radius ** -1.5, n = Math.min(out.length - Math.round(at * rate), Math.round((5 / d) * rate)), from = Math.round(at * rate); let ph = 0;
  for (let i = 0; i < n; i++) { const t = i / rate; ph += (TAU * f * (1 + 0.32 * climb * d * t)) / rate; out[from + i] += Math.sin(ph) * amp * Math.exp(-d * t) * Math.min(1, i / (rate * 0.002)); }
}
/** Something that sticks and slips: a trunk that leans, a hinge. The slips come at a rate that wanders from `from` to `to`. */
export function creak(out: Float32Array, rate: number, rnd: () => number, o: { at?: number; length: number; from: number; to: number; amp: number; f: number; body: Body; shape?: (t: number) => number }): void {
  const shape = o.shape ?? hold(0.25, 0.35);
  for (let t = 0; t < o.length;) { const u = t / o.length; ring(out, rate, rnd, { at: (o.at ?? 0) + t, f: o.f * (1 + 0.12 * u), amp: o.amp * shape(u) * (0.5 + 0.5 * rnd()), body: o.body, loose: 0.02, attack: 0.002 }); t += (1 / (o.from * (o.to / o.from) ** u)) * (0.75 + rnd() * 0.5); }
}

// ---- Things that sing ----------------------------------------------------------------------------------------------
export interface Voice {
  at?: number; length: number; amp: number;
  /** Pitch over 0..1. */
  f: (t: number) => number;
  shape?: (t: number) => number;
  /** Strength of the partials above the first. */
  partials?: readonly number[];
  /** Mouth: peaks as [Hz, width in Hz, gain]. Without it the partials keep their strength. */
  mouth?: readonly (readonly [f: number, width: number, gain: number])[];
  breath?: number; breathAt?: number; wobble?: number; wobbleRate?: number; rough?: number;
}
/** A sung or blown tone: partials shaped by a mouth, with breath, wobble and a little roughness. */
export function voice(out: Float32Array, rate: number, rnd: () => number, v: Voice): void {
  const from = Math.round((v.at ?? 0) * rate), n = Math.min(out.length - from, Math.round(v.length * rate)), partials = v.partials ?? [1, 0.3, 0.1], m = partials.length, now = new Float64Array(m), want = new Float64Array(m);
  const shape = v.shape ?? ((t: number) => Math.sin(Math.PI * Math.min(1, t)) ** 0.7);
  let ph = rnd() * TAU, f = v.f(0), shake = 0, amp = 0, step = 0;
  for (let i = 0; i < n; i++) {
    if ((i & 31) === 0) {
      const t = i / n, wob = v.wobble ? 1 + v.wobble * Math.sin((TAU * (v.wobbleRate ?? 6) * i) / rate) : 1; shake += (rnd() * 2 - 1 - shake) * 0.12;
      f = v.f(t) * wob * (1 + (v.rough ?? 0) * shake); step = (shape(t) * v.amp * (1 + (v.rough ?? 0) * 6 * shake) - amp) / 32;
      for (let k = 0; k < m; k++) {
        const at = f * (k + 1); let g = at < rate * 0.45 ? partials[k] : 0;
        if (v.mouth && g) { let open = 0.03; for (const [c, w, a] of v.mouth) open += a / (1 + ((at - c) / w) ** 2); g *= open; }
        want[k] = g; if (i === 0) now[k] = g;
      }
    }
    amp += step; ph += (TAU * f) / rate;
    // sin(k x) from the two before it, so ten partials cost little more than one.
    const twice = 2 * Math.cos(ph); let a = 0, b = Math.sin(ph), y = 0;
    for (let k = 0; k < m; k++) { now[k] += (want[k] - now[k]) * 0.03; y += b * now[k]; const c = twice * b - a; a = b; b = c; }
    out[from + i] += y * amp;
  }
  if (v.breath) air(out, rate, rnd, { at: v.at, length: v.length, amp: v.amp * v.breath, from: v.breathAt ?? Math.min(rate * 0.3, v.f(0) * 3), to: v.breathAt ?? Math.min(rate * 0.3, v.f(1) * 3), q: 1.2, shape, flutter: 0.2 });
}

/** A string caught between two threads: a delay line that loses its brightness as it rings, tuned to the cent. */
export function pluck(out: Float32Array, rate: number, rnd: () => number, o: { at?: number; f: number; amp: number; ring: number; bright?: number; spot?: number; soft?: number }): void {
  // The averaging below delays by `damp` samples and the all-pass by `frac`. Together with the line they make one period.
  const damp = 0.5 - 0.42 * (o.bright ?? 0.5), period = rate / o.f - damp, len = Math.max(2, Math.floor(period - 0.3)), frac = period - len, c = (1 - frac) / (1 + frac), from = Math.round((o.at ?? 0) * rate);
  const raw = new Float64Array(len), line = new Float64Array(len), k = 1 - (o.soft ?? 0.5), spot = Math.max(1, Math.round(len * (o.spot ?? 0.19)));
  let s = 0, mean = 0, x1 = 0, y1 = 0;
  for (let i = 0; i < len * 2; i++) { s += (rnd() * 2 - 1 - s) * k; if (i >= len) raw[i - len] = s; }
  for (let i = 0; i < len; i++) { line[i] = raw[i] - raw[(i + spot) % len]; mean += line[i] / len; }
  let top = 1e-9; for (let i = 0; i < len; i++) { line[i] -= mean; top += line[i] * line[i]; } top = Math.sqrt(top / len) * 2.2;
  const keep = 0.001 ** (1 / (o.f * o.ring)), attack = rate * 0.0016;
  for (let i = from, p = 0; i < out.length; i++) {
    const v = line[p]; out[i] += (v / top) * o.amp * Math.min(1, (i - from) / attack);
    const z = v * (1 - damp) + x1 * damp; x1 = v;             // brightness lost each turn
    const y = c * z + y1; y1 = z - c * y;                     // the part of a sample that the line cannot hold
    line[p] = y * keep; p = p + 1 === len ? 0 : p + 1;
  }
}

/**
 * A steady tone that loops without a seam, because every partial makes a whole number of turns in the loop. Each partial is
 * a small crowd of neighbours, wider higher up, which moves like several players and never beats like two.
 */
export function* crowd(out: Float32Array, rate: number, rnd: () => number, f: number, partials: readonly number[], o: { width: number; crowd: number; mouth?: Voice["mouth"] }): Generator<void> {
  const n = out.length, one = rate / n;
  for (let k = 0; k < partials.length; k++) {
    const at = f * (k + 1); if (at > rate * 0.45 || !partials[k]) continue;
    let g = partials[k]; if (o.mouth) { let open = 0.03; for (const [c, w, a] of o.mouth) open += a / (1 + ((at - c) / w) ** 2); g *= open; }
    const spread = Math.max(one * 0.8, at * (2 ** (o.width / 1200) - 1));
    for (let j = 0; j < o.crowd; j++) {
      const u = o.crowd === 1 ? 0 : (j / (o.crowd - 1)) * 2 - 1, turns = Math.max(1, Math.round((at + u * spread) / one)), w = (TAU * turns) / n, ph = rnd() * TAU, amp = g * Math.exp(-1.6 * u * u) * (0.6 + 0.8 * rnd());
      const a = 2 * Math.cos(w); let y1 = Math.sin(ph - w) * amp, y2 = Math.sin(ph - 2 * w) * amp;
      for (let i = 0; i < n; i++) { const y = a * y1 - y2; y2 = y1; y1 = y; out[i] += y; }
      if (j % 2) yield;
    }
  }
}

// ---- Finishing -----------------------------------------------------------------------------------------------------
type Coef = readonly [b0: number, b1: number, b2: number, a1: number, a2: number];
/** Weighting of ITU-R BS.1770 for any sample rate: how loud a sound is, not how tall its wave is. */
function weights(rate: number): readonly [Coef, Coef] {
  let k = Math.tan((Math.PI * 1681.974450955533) / rate), q = 0.7071752369554196; const vh = 10 ** (3.999843853973347 / 20), vb = vh ** 0.4996667741545416;
  let a0 = 1 + k / q + k * k;
  const shelf: Coef = [(vh + (vb * k) / q + k * k) / a0, (2 * (k * k - vh)) / a0, (vh - (vb * k) / q + k * k) / a0, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0];
  k = Math.tan((Math.PI * 38.13547087602444) / rate); q = 0.5003270373238773; a0 = 1 + k / q + k * k;
  return [shelf, [1, -2, 1, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0]];
}
/** Loudness in LUFS: the loudest 0.4 s, or the average of the whole clip. */
export function loudness(x: Float32Array, rate: number, whole = false): number {
  const [[b0, b1, b2, a1, a2], [, , , c1, c2]] = weights(rate), hop = Math.round(rate * 0.1), st = new Float64Array(Math.max(4, Math.ceil(x.length / hop)));
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0, all = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i], y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2, z = y - 2 * y1 + y2 - c1 * z1 - c2 * z2;
    x2 = x1; x1 = v; y2 = y1; y1 = y; z2 = z1; z1 = z; st[(i / hop) | 0] += (z * z) / hop; all += z * z;
  }
  let best = all / x.length;
  if (!whole) { best = 0; for (let i = 0; i + 4 <= st.length; i++) best = Math.max(best, (st[i] + st[i + 1] + st[i + 2] + st[i + 3]) / 4); }
  return -0.691 + 10 * Math.log10(best + 1e-12);
}
/** Removes offset and rumble that no speaker plays but that eats headroom. */
function lift(out: Float32Array, rate: number, f: number): void {
  const k = Math.exp((-TAU * f) / rate); let x1 = 0, y = 0;
  for (let i = 0; i < out.length; i++) { const x = out[i]; y = k * (y + x - x1); x1 = x; out[i] = y; }
}
/** Highest sample any clip may reach. Whatever stands out above two thirds of it is bent over, not cut. */
const CEILING = 0.82;
/** How far the tallest wave of a one-shot may stand above its loudness, dB. */
const PEAK = 18;
function bend(out: Float32Array): void {
  const knee = CEILING * 0.66, room = CEILING - knee;
  for (let i = 0; i < out.length; i++) { const a = Math.abs(out[i]); if (a > knee) out[i] = Math.sign(out[i]) * (knee + room * Math.tanh((a - knee) / room)); }
}
/**
 * Holds the tallest waves down to `top` by turning the level down a little before they come and up again after, which
 * keeps their shape. A blow that is 23 dB taller than it is loud costs headroom, and it is what makes digging tiring.
 */
function tame(out: Float32Array, rate: number, top: number): void {
  const n = out.length, w = Math.max(4, Math.round(rate * 0.004)), low = new Float32Array(n + w).fill(1), queue = new Int32Array(n + w); let a = 0, b = 0, sum = w, any = false;
  const need = (i: number) => { const v = i < n ? Math.abs(out[i]) : 0; return v > top ? top / v : 1; };
  for (let i = 0; i < n; i++) if (Math.abs(out[i]) > top) { any = true; break; }
  if (!any) return;
  // Lowest gain needed within the next w samples, then the average of the last w of those: never late, never a step.
  for (let i = 0; i < n + w; i++) { const g = need(i); while (b > a && need(queue[b - 1]) >= g) b--; queue[b++] = i; while (queue[a] <= i - w) a++; low[i] = need(queue[a]); }
  for (let i = 0; i < n; i++) { sum += low[i + w - 1] - (i ? low[i - 1] : 1); out[i] *= sum / w; }
}
/** Ends a one-shot: no offset, soft ends, and the given loudness (loudest 0.4 s, LUFS). Returns the same array. */
export function finish(out: Float32Array, rate: number, lufs: number, o: { head?: number; tail?: number; floor?: number } = {}): Float32Array {
  lift(out, rate, o.floor ?? 35);
  const n = out.length, a = Math.min(n >> 1, Math.max(2, Math.round(rate * (o.head ?? 0.0012)))), z = Math.min(n >> 1, Math.round(rate * (o.tail ?? 0.03)));
  for (let i = 0; i < a; i++) out[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / a);
  for (let i = 0; i < z; i++) out[n - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / z);
  for (let pass = 0; pass < 3; pass++) { const g = gain(lufs - loudness(out, rate)); for (let i = 0; i < n; i++) out[i] *= g; if (pass < 2) tame(out, rate, gain(lufs + PEAK)); }
  bend(out);
  return out;
}
/** Folds the overhang of a long take back over its start, which makes a loop without a seam. */
export function seamless(take: Float32Array, length: number): Float32Array {
  const out = take.slice(0, length), over = take.length - length;
  for (let i = 0; i < over; i++) { const t = i / over; out[i] = take[i] * Math.sin((t * Math.PI) / 2) + take[length + i] * Math.cos((t * Math.PI) / 2); }
  return out;
}
/** Ends a loop: no offset and the given average loudness. */
export function level(out: Float32Array, rate: number, lufs: number): Float32Array {
  let mean = 0; for (const v of out) mean += v / out.length;
  for (let i = 0; i < out.length; i++) out[i] -= mean;
  const g = gain(lufs - loudness(out, rate, true));
  for (let i = 0; i < out.length; i++) out[i] *= g;
  bend(out);
  return out;
}
