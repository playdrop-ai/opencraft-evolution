/**
 * What can be said about a sound without ears. Every figure here is a measurement, never a judgement: loudness after
 * ITU-R BS.1770 (checked against ffmpeg's ebur128 by `run.mjs check`), true peak from four times oversampling, offset,
 * clicks at the ends and at the loop point, where the energy lies, and what is left when a phone plays it in mono.
 */
export interface Sound { rate: number; channels: Float32Array[]; loop?: boolean }
export interface Bands { sub: number; low: number; mid: number; high: number; air: number }
export interface Report {
  seconds: number; channels: number;
  /** Gated loudness, LUFS. For a clip shorter than 0.4 s this equals `momentary`. */
  integrated: number;
  /** Loudest 3 s and loudest 0.4 s, silence added after short clips. */
  shortTerm: number; momentary: number;
  /** dBTP */
  truePeak: number;
  /** Offset against full scale, dB. */
  dc: number;
  /** First and last sample against the clip's peak, dB. Below -40 no click can be heard at the end of a clip. */
  startEdge: number; endEdge: number;
  /** Loops only: jump over the seam against the usual step between two samples, and level around the seam against the rest, dB. */
  seamJump: number | null; seamLevel: number | null;
  /** Share of energy in five bands, percent. */
  bands: Bands; centroid: number;
  /** Loudness lost when both channels are added, dB. 0 for mono, 3 for two unrelated channels, much more when they cancel. */
  monoLoss: number; correlation: number;
  crest: number;
  /** Loudness left on a loudspeaker that plays nothing below 350 Hz, as a phone does, dB. */
  phoneLoss: number;
}

export const db = (x: number): number => 20 * Math.log10(Math.max(1e-10, x));
const power = (x: number): number => 10 * Math.log10(Math.max(1e-20, x));

type Coef = [b0: number, b1: number, b2: number, a1: number, a2: number];
function biquad(x: Float32Array, [b0, b1, b2, a1, a2]: Coef): Float32Array {
  const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = x[i], o = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = o; y[i] = o; }
  return y;
}
/** The two filters of BS.1770, worked out for any sample rate. */
export function kWeights(rate: number): [Coef, Coef] {
  let k = Math.tan((Math.PI * 1681.974450955533) / rate), q = 0.7071752369554196; const vh = 10 ** (3.999843853973347 / 20), vb = vh ** 0.4996667741545416;
  let a0 = 1 + k / q + k * k;
  const shelf: Coef = [(vh + (vb * k) / q + k * k) / a0, (2 * (k * k - vh)) / a0, (vh - (vb * k) / q + k * k) / a0, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0];
  k = Math.tan((Math.PI * 38.13547087602444) / rate); q = 0.5003270373238773; a0 = 1 + k / q + k * k;
  return [shelf, [1, -2, 1, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0]];
}
const highpass = (rate: number, f: number): Coef => { const k = Math.tan((Math.PI * f) / rate), q = Math.SQRT1_2, a0 = 1 + k / q + k * k; return [1 / a0, -2 / a0, 1 / a0, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0]; };

/** Mean square after weighting, one value per 100 ms, channels added up. Mono counts once, as a mono file does. */
function steps(s: Sound, padTo: number): Float64Array {
  const hop = Math.round(s.rate * 0.1), n = Math.max(padTo, Math.ceil(s.channels[0].length / hop)), out = new Float64Array(n), [a, b] = kWeights(s.rate);
  for (const c of s.channels) {
    const y = biquad(biquad(c, a), b);
    for (let i = 0; i < y.length; i++) out[(i / hop) | 0] += (y[i] * y[i]) / hop;
  }
  return out;
}
const LOUD = (ms: number): number => -0.691 + 10 * Math.log10(Math.max(1e-12, ms));
/** Loudness over a sliding window of `width` tenths of a second. */
function sliding(st: Float64Array, width: number): number[] {
  const out: number[] = [];
  for (let i = 0; i + width <= st.length; i++) { let m = 0; for (let j = 0; j < width; j++) m += st[i + j]; out.push(LOUD(m / width)); }
  return out;
}
function gated(st: Float64Array): number {
  const blocks: number[] = [];
  for (let i = 0; i + 4 <= st.length; i++) { const m = (st[i] + st[i + 1] + st[i + 2] + st[i + 3]) / 4; if (LOUD(m) > -70) blocks.push(m); }
  if (!blocks.length) return -120;
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length, gate = LOUD(mean(blocks)) - 10, kept = blocks.filter((m) => LOUD(m) > gate);
  return LOUD(mean(kept));
}
/** Loudness curves for the picture and the scene check: one value each 100 ms. */
export const curve = (s: Sound, seconds: 0.4 | 3): number[] => sliding(steps(s, 30), seconds === 3 ? 30 : 4);
export const integrated = (s: Sound): number => gated(steps(s, 4));

const TAPS = 16, PHASES = 4;
const SINC = Array.from({ length: PHASES }, (_, p) => Float64Array.from({ length: TAPS * 2 }, (_, i) => {
  const t = i - TAPS + 1 - p / PHASES, w = 0.5 + 0.5 * Math.cos((Math.PI * t) / TAPS);
  return (t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t)) * w;
}));
export function truePeak(s: Sound): number {
  let top = 0;
  for (const c of s.channels) {
    let peak = 0; for (let i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]));
    top = Math.max(top, peak);
    // Between samples the wave only rises above the highest sample near large ones.
    for (let i = 0; i < c.length; i++) {
      if (Math.abs(c[i]) < peak * 0.6) continue;
      for (const at of [i - 1, i]) for (let p = 1; p < PHASES; p++) { let v = 0; const h = SINC[p]; for (let k = 0; k < h.length; k++) v += h[k] * (c[at + k - TAPS + 1] ?? 0); top = Math.max(top, Math.abs(v)); }
    }
  }
  return db(top);
}

/** In-place FFT, size a power of two. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a), half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < half; j++) {
        const p = i + j, q = p + half, xr = re[q] * cr - im[q] * ci, xi = re[q] * ci + im[q] * cr;
        re[q] = re[p] - xr; im[q] = im[p] - xi; re[p] += xr; im[p] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
/** Average power spectrum of the sum of all channels. */
export function spectrum(s: Sound, size = 4096): Float64Array {
  const n = s.channels[0].length, out = new Float64Array(size / 2), re = new Float64Array(size), im = new Float64Array(size);
  for (const c of s.channels) for (let from = 0; from < n; from += size / 2) {
    re.fill(0); im.fill(0);
    for (let i = 0; i < size && from + i < n; i++) re[i] = c[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
    fft(re, im);
    for (let k = 0; k < size / 2; k++) out[k] += re[k] * re[k] + im[k] * im[k];
  }
  return out;
}

export function measure(s: Sound): Report {
  const n = s.channels[0].length, st = steps(s, 30), M = Math.max(...sliding(st, 4)), S = Math.max(...sliding(st, 30));
  let peak = 1e-9, sum = 0, square = 0;
  for (const c of s.channels) for (let i = 0; i < c.length; i++) { peak = Math.max(peak, Math.abs(c[i])); sum += c[i]; square += c[i] * c[i]; }
  const count = n * s.channels.length, rms = Math.sqrt(square / count);

  let seamJump: number | null = null, seamLevel: number | null = null;
  if (s.loop) {
    seamJump = -120; seamLevel = 0;
    for (const c of s.channels) {
      let step = 0; for (let i = 1; i < n; i++) step += (c[i] - c[i - 1]) ** 2;
      seamJump = Math.max(seamJump, db(Math.abs(c[0] - c[n - 1]) / Math.sqrt(step / n + 1e-20)));
      const w = Math.round(s.rate * 0.05), level = (at: number) => { let e = 0; for (let i = -w; i < w; i++) { const v = c[(at + i + n) % n]; e += v * v; } return e / (2 * w); };
      // Against its own neighbourhood: a gust that crosses the seam is no fault, a dip or a bump exactly there is.
      let near = 0; for (const k of [-5, -4, -3, 3, 4, 5]) near += level(k * w) / 6;
      const d = power(level(0) / (near + 1e-20)); if (Math.abs(d) > Math.abs(seamLevel)) seamLevel = d;
    }
  }

  const spec = spectrum(s), bin = s.rate / (spec.length * 2), b: Bands = { sub: 0, low: 0, mid: 0, high: 0, air: 0 }; let total = 1e-20, weighted = 0;
  for (let k = 1; k < spec.length; k++) { const f = k * bin, p = spec[k]; total += p; weighted += p * f; b[f < 120 ? "sub" : f < 500 ? "low" : f < 2000 ? "mid" : f < 6000 ? "high" : "air"] += p; }
  for (const k of Object.keys(b) as (keyof Bands)[]) b[k] = (b[k] / total) * 100;

  let monoLoss = 0, correlation = 1;
  if (s.channels.length === 2) {
    const [l, r] = s.channels, mid = new Float32Array(n); let lr = 0, ll = 1e-20, rr = 1e-20;
    for (let i = 0; i < n; i++) { mid[i] = (l[i] + r[i]) / 2; lr += l[i] * r[i]; ll += l[i] * l[i]; rr += r[i] * r[i]; }
    correlation = lr / Math.sqrt(ll * rr);
    monoLoss = Math.max(...sliding(st, 4)) - Math.max(...sliding(steps({ rate: s.rate, channels: [mid, mid] }, 30), 4));
  }
  const thin = highpass(s.rate, 350), small: Sound = { rate: s.rate, channels: s.channels.map((c) => biquad(biquad(c, thin), thin)) };
  return {
    seconds: n / s.rate, channels: s.channels.length, integrated: n / s.rate < 0.4 ? M : gated(st), shortTerm: S, momentary: M, truePeak: truePeak(s), dc: db(Math.abs(sum / count)),
    startEdge: Math.max(...s.channels.map((c) => db(Math.abs(c[0]) / peak))), endEdge: Math.max(...s.channels.map((c) => db(Math.abs(c[n - 1]) / peak))),
    seamJump, seamLevel, bands: b, centroid: weighted / total, monoLoss, correlation, crest: db(peak / rms), phoneLoss: M - Math.max(...sliding(steps(small, 30), 4)),
  };
}

/** Faults that any clip of ours must not have, in plain words. */
export function faults(r: Report, loop = false): string[] {
  const out: string[] = [];
  if (!Number.isFinite(r.momentary + r.truePeak)) out.push("not a number");
  if (r.truePeak > -1) out.push(`peak ${r.truePeak.toFixed(1)} dBTP`);
  if (r.momentary < -50) out.push("cannot be heard");
  if (r.dc > -50) out.push(`offset ${r.dc.toFixed(0)} dB`);
  if (!loop && r.startEdge > -40) out.push(`starts with a jump (${r.startEdge.toFixed(0)} dB)`);
  if (!loop && r.endEdge > -40) out.push(`ends with a jump (${r.endEdge.toFixed(0)} dB)`);
  if (loop && r.seamJump! > 12) out.push(`seam jumps ${r.seamJump!.toFixed(0)} dB over the usual step`);
  if (loop && Math.abs(r.seamLevel!) > 5) out.push(`level at the seam is off by ${r.seamLevel!.toFixed(1)} dB`);
  if (r.channels === 2 && r.monoLoss > 5) out.push(`loses ${r.monoLoss.toFixed(1)} dB in mono`);
  return out;
}

/** 24-bit WAV, or 32-bit float when asked for. */
export function wav(s: Sound, float = false): Uint8Array {
  const ch = s.channels.length, n = s.channels[0].length, bytes = float ? 4 : 3, data = n * ch * bytes, out = new Uint8Array(44 + data), v = new DataView(out.buffer);
  const word = (at: number, t: string) => { for (let i = 0; i < t.length; i++) out[at + i] = t.charCodeAt(i); };
  word(0, "RIFF"); v.setUint32(4, 36 + data, true); word(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, float ? 3 : 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, s.rate, true); v.setUint32(28, s.rate * ch * bytes, true); v.setUint16(32, ch * bytes, true); v.setUint16(34, bytes * 8, true); word(36, "data"); v.setUint32(40, data, true);
  for (let i = 0, p = 44; i < n; i++) for (const c of s.channels) {
    if (float) v.setFloat32(p, c[i], true);
    else { const x = Math.round(Math.max(-1, Math.min(1, c[i])) * 8388607); out[p] = x & 255; out[p + 1] = (x >> 8) & 255; out[p + 2] = (x >> 16) & 255; }
    p += bytes;
  }
  return out;
}
/** Reads what `wav` writes. */
export function unwav(b: Uint8Array): Sound {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), float = v.getUint16(20, true) === 3, ch = v.getUint16(22, true), rate = v.getUint32(24, true), bytes = float ? 4 : 3, n = v.getUint32(40, true) / ch / bytes;
  const channels = Array.from({ length: ch }, () => new Float32Array(n));
  for (let i = 0, p = 44; i < n; i++) for (const c of channels) { c[i] = float ? v.getFloat32(p, true) : (v.getUint8(p) | (v.getUint8(p + 1) << 8) | (v.getInt8(p + 2) << 16)) / 8388608; p += bytes; }
  return { rate, channels };
}
/** A place where a wave breaks off: seconds, how far it jumps, and how many times that is what goes on around it. */
export interface Click { t: number; jump: number; over: number }
/**
 * Clicks in a mix. A wave that is cut has one step in it, which shows in the second difference as one or two lonely spikes. The hiss and knock of a real
 * sound shows there as well, but never alone: it goes on after the first sample, or grew before it. So a spike counts only against the louder side of it.
 */
export function clicks(s: Sound, least = 0.004, over = 9): Click[] {
  const side = Math.round(s.rate * 0.0025), gap = 3, found: Click[] = [];
  for (const x of s.channels) {
    const n = x.length, d = new Float32Array(n), sum = new Float64Array(n + 1); for (let i = 1; i < n - 1; i++) d[i] = x[i + 1] - 2 * x[i] + x[i - 1]; for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + d[i] * d[i];
    for (let i = side + gap; i < n - side - gap - 1; i++) {
      const jump = Math.abs(d[i]); if (jump < least || jump < Math.abs(d[i - 1]) || jump < Math.abs(d[i + 1])) continue;
      const around = Math.sqrt(Math.max(sum[i - gap] - sum[i - gap - side], sum[i + gap + 1 + side] - sum[i + gap + 1]) / side); if (jump > around * over) found.push({ t: i / s.rate, jump, over: jump / Math.max(1e-9, around) });
    }
  }
  found.sort((a, b) => a.t - b.t); return found.filter((c, i) => !i || c.t - found[i - 1].t > 0.003);
}
