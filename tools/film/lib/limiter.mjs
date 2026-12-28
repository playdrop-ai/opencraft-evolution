/**
 * A gentle limiter for the finished film. Short peaks, such as a block that breaks or a struck bell, are far louder than
 * everything else in the game's sound, so with one gain alone a film stays several decibels too quiet. The limiter takes
 * only those peaks down, for a few thousandths of a second each, and leaves the rest as it is.
 *
 *   What it measures is the true peak: the wave between the samples, found by oversampling four times.
 *   It looks ahead. The gain has come down before a peak arrives, along a smooth curve, so nothing is cut off or clicks.
 *   It lets go within a tenth of a second after a short peak, and more slowly after a long loud passage. Letting go at one
 *   fast speed is what makes a limiter pump: the background is heard to swell after every blow.
 *   Both channels always get the same gain, so nothing moves to the side.
 */
export const LIMITER = { ahead: 0.005, release: 0.09, slow: 0.5, most: 6 };

const TAPS = 12, OVER = 4;
/** Low-pass filters that give the wave at a quarter, a half and three quarters of the way between two samples. */
const PHASES = Array.from({ length: OVER - 1 }, (_, p) => {
  const shift = (p + 1) / OVER, h = Float64Array.from({ length: TAPS * 2 }, (_, i) => { const x = i - TAPS + 1 - shift, w = 0.5 + 0.5 * Math.cos((Math.PI * x) / TAPS); return Math.abs(x) >= TAPS ? 0 : (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * w; }), sum = h.reduce((a, b) => a + b, 0);
  return h.map((v) => v / sum);
});
/** For each sample the highest point of the wave of both channels on and next to it. */
export function envelope(channels) {
  const n = channels[0].length, out = new Float32Array(n);
  for (const x of channels) for (let i = 0; i < n; i++) {
    const here = Math.abs(x[i]);
    if (here > out[i]) out[i] = here;
    // Where the samples around are silent there is no wave to look for.
    if (here < 1e-5 && Math.abs(x[Math.min(n - 1, i + 1)]) < 1e-5) continue;
    for (const h of PHASES) { let v = 0; for (let k = 0, j = i - TAPS + 1; k < TAPS * 2; k++, j++) if (j >= 0 && j < n) v += x[j] * h[k]; v = Math.abs(v); if (v > out[i]) out[i] = v; if (i + 1 < n && v > out[i + 1]) out[i + 1] = v; }
  }
  return out;
}

/** The gain of every sample that keeps `peaks * gain` under `ceiling`. All numbers are factors, not decibels. */
export function curve(peaks, gain, ceiling, rate, { ahead, release, slow } = LIMITER) {
  const n = peaks.length, look = Math.max(1, Math.round(ahead * rate)), need = new Float32Array(n);
  for (let i = 0; i < n; i++) { const v = peaks[i] * gain; need[i] = v > ceiling ? ceiling / v : 1; }
  // The lowest gain wanted within `look` samples on both sides. The mean over the same width then never lies above it.
  const low = lowest(need, look), held = new Float32Array(n), fast = Math.exp(-1 / (release * rate)), long = Math.exp(-1 / (slow * rate));
  // Two memories of the loss in decibels: one lets go fast, the other follows slowly and only remembers long passages.
  for (let i = 0, a = 0, b = 0; i < n; i++) {
    const loss = low[i] >= 1 ? 0 : -20 * Math.log10(low[i]);
    b = loss + (b - loss) * long;
    const floor = Math.min(loss > 0 ? loss : b, b);
    a = loss > a ? loss : Math.max(loss, floor + (a - floor) * fast);
    held[i] = a > 1e-4 ? 10 ** (-a / 20) : 1;
  }
  return hann(held, look);
}
/** Lowest value within `r` on both sides, in one walk. */
function lowest(x, r) {
  const n = x.length, out = new Float32Array(n), queue = new Int32Array(n);
  let head = 0, tail = 0;
  for (let i = 0; i < n + r; i++) {
    if (i < n) { while (tail > head && x[queue[tail - 1]] >= x[i]) tail--; queue[tail++] = i; }
    if (i >= r) { while (queue[head] < i - 2 * r) head++; out[i - r] = x[queue[head]]; }
  }
  return out;
}
/** Mean under a smooth hill that reaches `r` samples to both sides: two boxes of half the width, one after the other. */
function hann(x, r) {
  const half = r >> 1, box = (v) => { const n = v.length, out = new Float32Array(n), width = 2 * half + 1; let sum = 0; for (let i = -half; i <= half; i++) sum += v[Math.max(0, Math.min(n - 1, i))]; for (let i = 0; i < n; i++) { out[i] = sum / width; sum += v[Math.min(n - 1, i + half + 1)] - v[Math.max(0, i - half)]; } return out; };
  return box(box(x));
}

/** Loudness after ITU-R BS.1770 with both gates, of two channels. Agrees with ffmpeg to a hundredth or so. */
export function loudness(channels, rate) {
  const n = channels[0].length, hop = Math.round(rate / 10), energy = new Float64Array(Math.ceil(n / hop));
  for (const x of channels) {
    const y = filtered(x, rate);
    for (let i = 0; i < n; i++) energy[(i / hop) | 0] += y[i] * y[i];
  }
  const blocks = [];
  for (let b = 0; b + 4 <= Math.floor(n / hop); b++) blocks.push((energy[b] + energy[b + 1] + energy[b + 2] + energy[b + 3]) / (4 * hop));
  const mean = (list) => list.reduce((a, v) => a + v, 0) / list.length, db = (v) => -0.691 + 10 * Math.log10(v), heard = blocks.filter((v) => db(v) > -70);
  if (!heard.length) return -Infinity;
  const gate = db(mean(heard)) - 10;
  return db(mean(heard.filter((v) => db(v) > gate)));
}
/** The two filters of the standard, for any sampling rate. */
function filtered(x, rate) {
  const shelf = () => { const k = Math.tan((Math.PI * 1681.974450955533) / rate), q = 0.7071752369554196, vh = 10 ** (3.999843853973347 / 20), vb = vh ** 0.4996667741545416, a = 1 + k / q + k * k; return [(vh + (vb * k) / q + k * k) / a, (2 * (k * k - vh)) / a, (vh - (vb * k) / q + k * k) / a, (2 * (k * k - 1)) / a, (1 - k / q + k * k) / a]; }, pass = () => { const k = Math.tan((Math.PI * 38.13547087602444) / rate), q = 0.5003270373238773, a = 1 + k / q + k * k; return [1, -2, 1, (2 * (k * k - 1)) / a, (1 - k / q + k * k) / a]; };
  let y = x;
  for (const [b0, b1, b2, a1, a2] of [shelf(), pass()]) { const out = new Float64Array(y.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < y.length; i++) { const v = y[i], w = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = w; out[i] = w; } y = out; }
  return y;
}

/**
 * Brings two channels to `lufs` with no true peak above `peak` dBTP, in place. Never takes a peak down by more than `most`
 * decibels: a film that would need more stays quieter instead, and the answer says so.
 */
export function master(channels, { lufs, peak, rate, limiter = {} }) {
  const how = { ...LIMITER, ...limiter }, peaks = envelope(channels), top = peaks.reduce((a, v) => Math.max(a, v), 0), raw = loudness(channels, rate), ceiling = 10 ** (peak / 20), n = peaks.length;
  if (!Number.isFinite(raw) || !top) throw new Error("The film is silent");
  const db = (v) => 20 * Math.log10(v), room = peak + how.most - db(top);
  let gain = Math.min(lufs - raw, room), reached = raw, shape = null, out = channels;
  // Taking peaks down makes the whole a little quieter, so the gain is corrected a few times.
  for (let i = 0; i < 6; i++) {
    shape = curve(peaks, 10 ** (gain / 20), ceiling, rate, how);
    out = channels.map((x) => { const y = new Float32Array(n), g = 10 ** (gain / 20); for (let k = 0; k < n; k++) y[k] = x[k] * g * shape[k]; return y; });
    reached = loudness(out, rate);
    if (Math.abs(lufs - reached) < 0.02 || (gain >= room - 1e-6 && reached < lufs)) break;
    gain = Math.min(gain + (lufs - reached), room);
  }
  let lowest = 1, over1 = 0, touched = 0, fastest = 0;
  const tenth = Math.round(rate / 100);
  for (let i = 0; i < n; i++) { const s = shape[i]; if (s < lowest) lowest = s; if (s < 0.9886) touched++; if (s < 0.8913) over1++; if (i >= tenth && i % 48 === 0 && s > shape[i - tenth]) fastest = Math.max(fastest, db(s / shape[i - tenth]) * 10); }
  channels.forEach((x, c) => x.set(out[c]));
  const two = (v) => Math.round(v * 100) / 100;
  return {
    gain: two(gain), raw: two(raw), lufs: two(reached), peakBefore: two(db(top) + gain),
    /** How much the limiter did: its largest loss in dB, shares of the time with more than a tenth and more than one dB. */
    limiter: { most: two(-db(lowest)), touched: Math.round((touched / n) * 1e4) / 1e4, overOne: Math.round((over1 / n) * 1e4) / 1e4, fastestRelease: two(fastest) }, heldBy: reached < lufs - 0.1 ? "limit of the limiter" : null, shape,
  };
}
