/** Spectrogram pictures without a canvas: wave on top, pitch over time below, loudness as a line. Plain PNG from Node. */
import { deflateSync } from "node:zlib";
import { curve, fft, type Sound } from "./measure";

/** 3 by 5 dots per letter, one row per octal digit. */
const FONT: Record<string, string> = {
  a: "75755", b: "65656", c: "74447", d: "65556", e: "74647", f: "74644", g: "74557", h: "55755", i: "72227", j: "11157", k: "55655", l: "44447", m: "57755", n: "65555", o: "75557", p: "75744", q: "75571", r: "75655", s: "74717", t: "72222", u: "55557", v: "55552", w: "55775", x: "55255", y: "55722", z: "71247",
  0: "75557", 1: "26227", 2: "71747", 3: "71717", 4: "55711", 5: "74717", 6: "74757", 7: "71122", 8: "75757", 9: "75717", ".": "00002", "-": "00700", ":": "02020", "/": "11244", "%": "51245", "+": "02720", " ": "00000", ",": "00024", "(": "24442", ")": "21112",
};
export class Picture {
  readonly px: Uint8Array;
  constructor(readonly w: number, readonly h: number, back: [number, number, number] = [14, 16, 22]) { this.px = new Uint8Array(w * h * 3); for (let i = 0; i < w * h; i++) this.px.set(back, i * 3); }
  dot(x: number, y: number, c: readonly [number, number, number]): void { if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px.set(c, ((y | 0) * this.w + (x | 0)) * 3); }
  text(x: number, y: number, t: string, c: readonly [number, number, number] = [200, 206, 216], size = 2): void {
    for (const ch of t.toLowerCase()) { const g = FONT[ch] ?? "77777"; for (let r = 0; r < 5; r++) for (let k = 0; k < 3; k++) if ((Number(g[r]) >> (2 - k)) & 1) for (let a = 0; a < size; a++) for (let b = 0; b < size; b++) this.dot(x + k * size + a, y + r * size + b, c); x += 4 * size; }
  }
  paste(p: Picture, x: number, y: number): void { for (let r = 0; r < p.h && y + r < this.h; r++) this.px.set(p.px.subarray(r * p.w * 3, (r * p.w + Math.min(p.w, this.w - x)) * 3), ((y + r) * this.w + x) * 3); }
  png(): Uint8Array {
    const raw = new Uint8Array((this.w * 3 + 1) * this.h);
    for (let y = 0; y < this.h; y++) raw.set(this.px.subarray(y * this.w * 3, (y + 1) * this.w * 3), y * (this.w * 3 + 1) + 1);
    const chunk = (type: string, data: Uint8Array) => { const out = new Uint8Array(12 + data.length), v = new DataView(out.buffer); v.setUint32(0, data.length); for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i); out.set(data, 8); v.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length))); return out; };
    const head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, this.w); v.setUint32(4, this.h); head[8] = 8; head[9] = 2;
    return Buffer.concat([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk("IHDR", head), chunk("IDAT", deflateSync(raw, { level: 6 })), chunk("IEND", new Uint8Array(0))]);
  }
}
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc(b: Uint8Array): number { let c = 0xffffffff; for (const v of b) c = TABLE[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

const HEAT: readonly (readonly [number, number, number])[] = [[14, 16, 22], [38, 24, 74], [104, 32, 110], [176, 52, 92], [232, 104, 60], [250, 176, 62], [252, 250, 200]];
const heat = (t: number): [number, number, number] => { const x = Math.max(0, Math.min(0.999, t)) * (HEAT.length - 1), i = x | 0, f = x - i; return [0, 1, 2].map((k) => HEAT[i][k] * (1 - f) + HEAT[i + 1][k] * f) as [number, number, number]; };

const LOW = 40;
/** The loudest bin sits at the top of the scale, 75 dB below it is black. Lines at 100, 1k and 10k. */
export function spectrogram(s: Sound, title: string, w = 520, h = 260, notes: readonly { at: number; text: string }[] = []): Picture {
  const p = new Picture(w, h), wave = Math.round(h * 0.18), top = 16 + wave, tall = h - top - 12, n = s.channels[0].length, seconds = n / s.rate, high = Math.min(16000, s.rate / 2);
  const size = seconds < 0.6 ? 512 : seconds < 8 ? 1024 : seconds < 60 ? 2048 : 4096, re = new Float64Array(size), im = new Float64Array(size), cols: Float64Array[] = []; let max = 1e-20;
  // Long clips are averaged over the whole column, so nothing short is missed between two columns.
  const per = Math.max(1, Math.min(12, Math.round(n / w / (size / 2))));
  for (let x = 0; x < w; x++) {
    const col = new Float64Array(size / 2);
    for (let q = 0; q < per; q++) {
      const from = Math.round(((x + (q + 0.5) / per) / w) * n - size / 2); re.fill(0); im.fill(0);
      for (let i = 0; i < size; i++) { const j = from + i; if (j < 0 || j >= n) continue; let v = 0; for (const c of s.channels) v += c[j]; re[i] = v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)); }
      fft(re, im);
      for (let k = 0; k < size / 2; k++) { const e = re[k] * re[k] + im[k] * im[k]; col[k] = Math.max(col[k], e); }
    }
    for (let k = 1; k < size / 2; k++) max = Math.max(max, col[k]);
    cols.push(col);
  }
  const row = (f: number) => top + tall - Math.round((Math.log(f / LOW) / Math.log(high / LOW)) * tall);
  for (let x = 0; x < w; x++) for (let y = 0; y < tall; y++) {
    const f = LOW * (high / LOW) ** (1 - y / tall), f2 = LOW * (high / LOW) ** (1 - (y + 1) / tall), a = Math.max(1, Math.floor((f2 * size) / s.rate)), b = Math.max(a, Math.min(size / 2 - 1, Math.round((f * size) / s.rate)));
    let e = 0; for (let k = a; k <= b; k++) e = Math.max(e, cols[x][k]);
    p.dot(x, top + y, heat(1 + (10 * Math.log10(e / max + 1e-20)) / 75));
  }
  for (const f of [100, 1000, 10000]) if (f < high) { for (let x = 0; x < w; x += 4) p.dot(x, row(f), [90, 100, 120]); p.text(2, row(f) + 2, f >= 1000 ? `${f / 1000}k` : `${f}`, [130, 140, 160], 1); }
  let peak = 1e-9; for (const c of s.channels) for (const v of c) peak = Math.max(peak, Math.abs(v));
  for (let x = 0; x < w; x++) { let lo = 0, hi = 0; for (const c of s.channels) for (let i = Math.floor((x / w) * n); i < Math.floor(((x + 1) / w) * n); i++) { lo = Math.min(lo, c[i]); hi = Math.max(hi, c[i]); } for (let y = Math.round(14 + (wave / 2) * (1 - hi / peak)); y <= Math.round(14 + (wave / 2) * (1 - lo / peak)); y++) p.dot(x, y, [112, 168, 160]); }
  if (seconds > 4) { const c = curve(s, 0.4); let last = -1; c.forEach((v, i) => { const x = Math.round(((i + 2) / 10 / seconds) * w), y = Math.round(top + ((-10 - Math.max(-60, v)) / 50) * (tall - 1)); if (last >= 0) for (let q = Math.min(last, y); q <= Math.max(last, y); q++) p.dot(x, q, [150, 230, 255]); last = y; }); }
  const tick = seconds > 120 ? 30 : seconds > 20 ? 5 : seconds > 4 ? 1 : seconds > 1 ? 0.5 : 0.1;
  for (let t = 0; t < seconds; t += tick) { const x = Math.round((t / seconds) * w); for (let y = h - 11; y < h - 7; y++) p.dot(x, y, [130, 140, 160]); if (Math.round(t / tick) % 2 === 0) p.text(x + 2, h - 6, `${+t.toFixed(1)}`, [130, 140, 160], 1); }
  for (const m of notes) { const x = Math.round((m.at / seconds) * w); for (let y = top; y < h - 12; y += 2) p.dot(x, y, [220, 220, 220]); p.text(x + 2, top + 2, m.text, [235, 235, 235], 1); }
  p.text(2, 1, title, [220, 224, 232], 2);
  return p;
}
/** Many small pictures on one sheet. */
export function sheet(pictures: readonly Picture[], columns: number): Picture {
  const w = Math.max(...pictures.map((p) => p.w)) + 6, h = Math.max(...pictures.map((p) => p.h)) + 6, rows = Math.ceil(pictures.length / columns), out = new Picture(w * Math.min(columns, pictures.length), h * rows, [44, 48, 58]);
  pictures.forEach((p, i) => out.paste(p, (i % columns) * w + 3, Math.floor(i / columns) * h + 3));
  return out;
}
