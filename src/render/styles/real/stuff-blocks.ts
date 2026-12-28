/**
 * Packs four plain numbers a texel into the blocks that graphics cards read directly: 16 bytes for 4 x 4 texels, a quarter of
 * the memory and of the traffic. BC7 for desktops, ASTC for phones. The photos travel as WebP, which is a third of the size of
 * any picture made of such blocks, and are packed here, in the worker, in well under a second a layer.
 *
 * Of each format two kinds of block are used. `whole`: one line through the four-dimensional cloud of the 16 texels with many
 * steps. `split`: one of the numbers has steps of its own, for what does not go together, such as colour and height, or the two
 * halves of a normal. The kind is chosen from the spread of the block, so that every block is packed only once.
 */

/** `none`: four plain bytes a texel. */
export type Blocks = "none" | "bc7" | "astc";

/** How much an error in each of the four numbers matters. */
const WEIGHTS = { colour: [1, 1.15, 0.8, 0.95], surface: [1, 1, 0.55, 0.5] } as const;
/** Numbers that may get steps of their own. */
const APART = { colour: [3], surface: [0, 1] } as const;

/** Bytes of a picture of `n` by `n` texels. */
export const sizeOf = (n: number, blocks: Blocks): number => (blocks === "none" ? n * n * 4 : Math.ceil(n / 4) ** 2 * 16);

/* What a block is worked out in. A worker does one at a time, so one set is enough. */
const px = new Float32Array(64), mean = new Float32Array(4), cov = new Float32Array(16), axis = new Float32Array(4);
const lo = new Float32Array(4), hi = new Float32Array(4), step = new Uint8Array(16), stepApart = new Uint8Array(16), share = new Float32Array(16);
/** Ends of the line as they are stored, and the values they stand for. */
const code = new Int32Array(8), stands = new Float32Array(8);

/** The longest axis of the cloud without number `skip` (4: with all). Returns how much of the spread lies along it. */
function longest(skip: number): number {
  let most = 0, big = -1;
  for (let i = 0; i < 4; i++) if (i !== skip && cov[i * 5] > most) { most = cov[i * 5]; big = i; }
  if (big < 0 || most < 1e-4) { axis.fill(0); return 0; }
  for (let i = 0; i < 4; i++) axis[i] = i === skip ? 0 : cov[big * 4 + i];
  let l = 0;
  for (let turn = 0; turn < 3; turn++) {
    const [a, b, c, d] = axis, v0 = cov[0] * a + cov[1] * b + cov[2] * c + cov[3] * d, v1 = cov[4] * a + cov[5] * b + cov[6] * c + cov[7] * d;
    const v2 = cov[8] * a + cov[9] * b + cov[10] * c + cov[11] * d, v3 = cov[12] * a + cov[13] * b + cov[14] * c + cov[15] * d;
    axis[0] = v0; axis[1] = v1; axis[2] = v2; axis[3] = v3; if (skip < 4) axis[skip] = 0;
    l = Math.hypot(axis[0], axis[1], axis[2], axis[3]);
    if (l < 1e-9) return 0;
    for (let i = 0; i < 4; i++) axis[i] /= l;
  }
  return l;
}

/** Places both ends along `axis` for the numbers other than `skip` so that `steps` steps between them miss the texels least. */
function ends(skip: number, steps: number): void {
  let a = 1e9, b = -1e9;
  for (let i = 0; i < 16; i++) {
    let t = 0;
    for (let c = 0; c < 4; c++) t += (px[i * 4 + c] - mean[c]) * axis[c];
    share[i] = t; if (t < a) a = t; if (t > b) b = t;
  }
  const wide = b - a;
  if (wide > 1e-3) {
    // Ends that fit the steps the texels will take, by least squares.
    let aa = 0, ab = 0, bb = 0;
    for (let i = 0; i < 16; i++) { const s = Math.round(((share[i] - a) / wide) * steps) / steps; aa += (1 - s) * (1 - s); ab += s * (1 - s); bb += s * s; share[i] = s; }
    const det = aa * bb - ab * ab;
    if (det > 1e-4) {
      for (let c = 0; c < 4; c++) if (c !== skip) {
        let u = 0, v = 0;
        for (let i = 0; i < 16; i++) { const p = px[i * 4 + c]; u += p * (1 - share[i]); v += p * share[i]; }
        lo[c] = (u * bb - v * ab) / det; hi[c] = (v * aa - u * ab) / det;
      }
      return;
    }
  }
  for (let c = 0; c < 4; c++) if (c !== skip) { lo[c] = mean[c] + axis[c] * a; hi[c] = mean[c] + axis[c] * b; }
}

/** The nearest step of every texel between the ends as they are really stored. `only`: that number alone; else all but `skip`. */
function steps(out: Uint8Array, count: number, skip: number, only: number, w: readonly number[]): void {
  let d0 = 0, d1 = 0, d2 = 0, d3 = 0;
  const use = (c: number) => (only >= 0 ? c === only : c !== skip);
  if (use(0)) d0 = stands[4] - stands[0]; if (use(1)) d1 = stands[5] - stands[1]; if (use(2)) d2 = stands[6] - stands[2]; if (use(3)) d3 = stands[7] - stands[3];
  const l = d0 * d0 * w[0] * w[0] + d1 * d1 * w[1] * w[1] + d2 * d2 * w[2] * w[2] + d3 * d3 * w[3] * w[3];
  if (l < 1e-6) { out.fill(0); return; }
  // The texels are held times their weight, the ends are not.
  const k = count / l; d0 *= w[0] * k; d1 *= w[1] * k; d2 *= w[2] * k; d3 *= w[3] * k;
  const from = stands[0] * w[0] * d0 + stands[1] * w[1] * d1 + stands[2] * w[2] * d2 + stands[3] * w[3] * d3 - 0.5;
  for (let i = 0, p = 0; i < 16; i++, p += 4) {
    const t = px[p] * d0 + px[p + 1] * d1 + px[p + 2] * d2 + px[p + 3] * d3 - from;
    out[i] = t <= 0 ? 0 : t >= count ? count : t;
  }
}

const byte = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : v);
let out = new Uint8Array(16), at = 0, held = 0, fill = 0;
/** Adds up to 8 bits, lowest first. */
function put(value: number, bits: number): void {
  held |= value << fill; fill += bits;
  while (fill >= 8) { out[at++] = held & 255; held >>>= 8; fill -= 8; }
}

/* ---------- BC7 ---------- */

/** Mode 6: ends of 7 bits and one shared low bit, 16 steps for all four numbers together. */
function bc7Whole(w: readonly number[]): void {
  for (let e = 0; e < 2; e++) {
    const v = e ? hi : lo;
    let best = 1e9, low = 0;
    for (let p = 0; p < 2; p++) {
      let off = 0;
      for (let c = 0; c < 4; c++) { const x = byte(v[c] / w[c]), q = Math.min(127, Math.max(0, Math.round((x - p) / 2))), d = (q * 2 + p - x) * w[c]; off += d * d; }
      if (off < best) { best = off; low = p; }
    }
    for (let c = 0; c < 4; c++) { const q = Math.min(127, Math.max(0, Math.round((byte(v[c] / w[c]) - low) / 2))); code[e * 4 + c] = q; stands[e * 4 + c] = q * 2 + low; }
    share[e] = low;
  }
  const p0 = share[0], p1 = share[1];
  steps(step, 15, 4, -1, w);
  // The first texel has to lie in the lower half.
  const turn = step[0] > 7, a = turn ? 4 : 0, b = 4 - a;
  put(64, 7);
  for (let c = 0; c < 4; c++) { put(code[a + c], 7); put(code[b + c], 7); }
  put(turn ? p1 : p0, 1); put(turn ? p0 : p1, 1);
  for (let i = 0; i < 16; i++) put(turn ? 15 - step[i] : step[i], i ? 4 : 3);
}

/** Mode 5: three numbers with ends of 7 bits and one with 8, four steps each. `k` is the one that stands alone. */
function bc7Split(k: number, w: readonly number[]): void {
  for (let e = 0; e < 2; e++) for (let c = 0; c < 4; c++) {
    const x = byte((e ? hi : lo)[c] / w[c]);
    if (c === k) stands[e * 4 + c] = code[e * 4 + c] = Math.round(x);
    else { const q = Math.round((x * 127) / 255); code[e * 4 + c] = q; stands[e * 4 + c] = (q << 1) | (q >> 6); }
  }
  steps(step, 3, k, -1, w); steps(stepApart, 3, 4, k, w);
  const t = step[0] > 1, u = stepApart[0] > 1, a = t ? 4 : 0, b = u ? 4 : 0;
  put(32, 6); put(k === 3 ? 0 : k + 1, 2);
  // The lone number changes places with the last one.
  for (let c = 0; c < 3; c++) { const from = c === k ? 3 : c; put(code[a + from], 7); put(code[4 - a + from], 7); }
  put(code[b + k], 8); put(code[4 - b + k], 8);
  for (let i = 0; i < 16; i++) put(t ? 3 - step[i] : step[i], i ? 2 : 1);
  for (let i = 0; i < 16; i++) put(u ? 3 - stepApart[i] : stepApart[i], i ? 2 : 1);
}

/* ---------- ASTC 4 x 4 ---------- */

/** Five numbers of 0..2 share eight bits. Which eight bits: the smallest that are read back as these five. */
const TRITS = (() => {
  const t = new Uint8Array(243).fill(255);
  for (let v = 255; v >= 0; v--) {
    const bit = (i: number) => (v >> i) & 1;
    let c: number, t0: number, t1: number, t2: number, t3: number, t4: number;
    if (((v >> 2) & 7) === 7) { c = ((v >> 5) << 2) | (v & 3); t3 = t4 = 2; } else { c = v & 31; if (((v >> 5) & 3) === 3) { t4 = 2; t3 = bit(7); } else { t4 = bit(7); t3 = (v >> 5) & 3; } }
    const cb = (i: number) => (c >> i) & 1;
    if ((c & 3) === 3) { t2 = 2; t1 = cb(4); t0 = (cb(3) << 1) | (cb(2) & ~cb(3)); } else if (((c >> 2) & 3) === 3) { t2 = t1 = 2; t0 = c & 3; } else { t2 = cb(4); t1 = (c >> 2) & 3; t0 = (cb(1) << 1) | (cb(0) & ~cb(1)); }
    t[t0 + 3 * t1 + 9 * t2 + 27 * t3 + 81 * t4] = v;
  }
  return t;
})();

/** Ends stored as `3 << bits` levels: for every byte the nearest level, and what each level stands for. */
function levels(bits: 4 | 6): { nearest: Uint8Array; stands: Uint8Array } {
  const many = 3 << bits, value = new Uint8Array(many), nearest = new Uint8Array(256);
  for (let v = 0; v < many; v++) {
    const m = v & ((1 << bits) - 1), d = v >> bits, a = m & 1 ? 511 : 0, high = m >> 1;
    // From the tables of the format: bits dcb000dcb for 4, fedcb000f for 6.
    const b = bits === 4 ? (high << 6) | high : (high << 4) | (high >> 4);
    const t = (d * (bits === 4 ? 22 : 5) + b) ^ a;
    value[v] = (a & 128) | (t >> 2);
  }
  for (let i = 0; i < 256; i++) { let best = 999; for (let v = 0; v < many; v++) { const off = Math.abs(value[v] - i); if (off < best) { best = off; nearest[i] = v; } } }
  return { nearest, stands: value };
}
const FINE = levels(6), COARSE = levels(4);

/** The eight numbers of both ends, first and second in turns: five and three of them share their threes. */
function putEnds(bits: 4 | 6): void {
  const low = (1 << bits) - 1, c = (i: number) => code[(i & 1) * 4 + (i >> 1)];
  const five = TRITS[(c(0) >> bits) + 3 * (c(1) >> bits) + 9 * (c(2) >> bits) + 27 * (c(3) >> bits) + 81 * (c(4) >> bits)];
  const three = TRITS[(c(5) >> bits) + 3 * (c(6) >> bits) + 9 * (c(7) >> bits)];
  put(c(0) & low, bits); put(five & 3, 2); put(c(1) & low, bits); put((five >> 2) & 3, 2); put(c(2) & low, bits); put((five >> 4) & 1, 1);
  put(c(3) & low, bits); put((five >> 5) & 3, 2); put(c(4) & low, bits); put(five >> 7, 1);
  put(c(5) & low, bits); put(three & 3, 2); put(c(6) & low, bits); put((three >> 2) & 3, 2); put(c(7) & low, bits); put((three >> 4) & 1, 1);
}

/** Both kinds. `k` below 4: that number has steps of its own, four of them; else eight steps for all. */
function astc(k: number, w: readonly number[]): void {
  const split = k < 4, table = split ? COARSE : FINE, bits = split ? 4 : 6, begin = at;
  for (let e = 0; e < 2; e++) for (let c = 0; c < 4; c++) { const q = table.nearest[Math.round(byte((e ? hi : lo)[c] / w[c]))]; code[e * 4 + c] = q; stands[e * 4 + c] = table.stands[q]; }
  // The brighter end has to be the second one, or the format reads the ends in another way.
  if (stands[4] + stands[5] + stands[6] < stands[0] + stands[1] + stands[2]) for (let c = 0; c < 4; c++) { const q = code[c], s = stands[c]; code[c] = code[4 + c]; code[4 + c] = q; stands[c] = stands[4 + c]; stands[4 + c] = s; }
  if (split) { steps(step, 3, k, -1, w); steps(stepApart, 3, 4, k, w); } else steps(step, 7, 4, -1, w);
  const mode = split ? 0x442 : 0x53;
  put(mode & 255, 8); put((mode >> 8) | (0 << 3), 5); put(12, 4);
  putEnds(bits); put(split ? k : 0, 2);
  // The steps are written from the far end of the block, last bit first.
  let top = begin + 15, room = 7;
  out.fill(0, at, begin + 16);
  const back = (v: number, n: number): void => { for (let b = 0; b < n; b++) { if ((v >> b) & 1) out[top] |= 1 << room; if (--room < 0) { room = 7; top--; } } };
  for (let i = 0; i < 16; i++) { back(step[i], split ? 2 : 3); if (split) back(stepApart[i], 2); }
  at = begin + 16;
}

/** The two ends of a number that stands alone, for four steps. */
function endsApart(k: number): void {
  let a = 1e9, b = -1e9;
  for (let p = k; p < 64; p += 4) { const v = px[p]; if (v < a) a = v; if (v > b) b = v; }
  lo[k] = a; hi[k] = b;
  if (b - a < 1e-3) return;
  let aa = 0, ab = 0, bb = 0, u = 0, v = 0;
  for (let p = k; p < 64; p += 4) { const x = px[p], s = Math.round(((x - a) / (b - a)) * 3) / 3; aa += (1 - s) * (1 - s); ab += s * (1 - s); bb += s * s; u += x * (1 - s); v += x * s; }
  const det = aa * bb - ab * ab;
  if (det > 1e-4) { lo[k] = (u * bb - v * ab) / det; hi[k] = (v * aa - u * ab) / det; }
}

/** One picture of `n` by `n` texels, four bytes each, in the form `blocks`. */
export function compress(p: Uint8Array<ArrayBuffer>, n: number, blocks: Blocks, use: "colour" | "surface"): Uint8Array<ArrayBuffer> {
  if (blocks === "none") return p;
  const w = WEIGHTS[use], apart = APART[use], many = Math.ceil(n / 4), done = new Uint8Array(many * many * 16), bc = blocks === "bc7";
  out = done; at = 0; held = 0; fill = 0;
  for (let by = 0; by < many; by++) for (let bx = 0; bx < many; bx++) {
    let m0 = 0, m1 = 0, m2 = 0, m3 = 0;
    for (let y = 0, i = 0; y < 4; y++) for (let x = 0; x < 4; x++, i += 4) {
      const from = (Math.min(by * 4 + y, n - 1) * n + Math.min(bx * 4 + x, n - 1)) * 4;
      m0 += px[i] = p[from] * w[0]; m1 += px[i + 1] = p[from + 1] * w[1]; m2 += px[i + 2] = p[from + 2] * w[2]; m3 += px[i + 3] = p[from + 3] * w[3];
    }
    mean[0] = m0 /= 16; mean[1] = m1 /= 16; mean[2] = m2 /= 16; mean[3] = m3 /= 16;
    let c00 = 0, c01 = 0, c02 = 0, c03 = 0, c11 = 0, c12 = 0, c13 = 0, c22 = 0, c23 = 0, c33 = 0;
    for (let i = 0; i < 64; i += 4) {
      const a = px[i] - m0, b = px[i + 1] - m1, c = px[i + 2] - m2, d = px[i + 3] - m3;
      c00 += a * a; c01 += a * b; c02 += a * c; c03 += a * d; c11 += b * b; c12 += b * c; c13 += b * d; c22 += c * c; c23 += c * d; c33 += d * d;
    }
    cov[0] = c00; cov[1] = cov[4] = c01; cov[2] = cov[8] = c02; cov[3] = cov[12] = c03; cov[5] = c11; cov[6] = cov[9] = c12; cov[7] = cov[13] = c13; cov[10] = c22; cov[11] = cov[14] = c23; cov[15] = c33;
    // What each kind of block would miss: all that lies beside its lines, and half a step along them.
    const all = c00 + c11 + c22 + c33, line = longest(4);
    let kind = 4, least = all - line + line * (bc ? 0.0044 : 0.0204);
    for (const k of apart) {
      const own = cov[k * 5], l = longest(k), miss = all - own - l + (l + own) * 0.111;
      if (miss < least) { least = miss; kind = k; }
    }
    longest(kind); ends(kind, kind < 4 ? 3 : bc ? 15 : 7);
    if (kind < 4) endsApart(kind);
    if (!bc) astc(kind, w); else if (kind < 4) bc7Split(kind, w); else bc7Whole(w);
  }
  return done;
}
