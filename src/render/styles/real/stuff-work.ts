/**
 * Turns the two packed pictures of one photo layer into what the graphics card takes: every size down to one texel.
 * Runs in a worker (`stuff-worker.ts`), or on the page where a worker has no canvas. Knows neither three.js nor the page.
 */
import { compress, type Blocks } from "../../texture-blocks";

/** `card`: a sheet of cut-outs; its fourth number is coverage and not height. */
export interface LayerJob { id: number; colour: string; surface: string; size: number; card: boolean; blocks: Blocks }
/** Sizes from the largest down. `colour`: sRGB and height or coverage. `surface`: normal x, normal y, roughness (cards: light let through), occlusion. */
export interface LayerData { id: number; colour: Uint8Array<ArrayBuffer>[]; surface: Uint8Array<ArrayBuffer>[] }

/** Coverage at which a cut-out ends. The small sizes are made so that as much is covered there as in the largest one. */
export const CARD_CUT = 0.4;

const LIGHT = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const SCREEN = Uint8Array.from({ length: 4097 }, (_, i) => { const c = i / 4096; return Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255); });

async function pixels(url: string): Promise<{ data: Uint8ClampedArray; width: number }> {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
  const picture = await createImageBitmap(await answer.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const { width, height } = picture;
  const canvas: OffscreenCanvas | HTMLCanvasElement = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(width, height) : Object.assign(document.createElement("canvas"), { width, height });
  const pen = canvas.getContext("2d", { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
  if (!pen) throw new Error("no canvas to read a picture with");
  pen.drawImage(picture, 0, 0); picture.close();
  const { data } = pen.getImageData(0, 0, width, height);
  canvas.width = canvas.height = 1;
  return { data, width };
}

/** Pixels around each field of a packed picture. The picture format smears a little across borders; there it does no harm. */
export const RIM = 8;

/** Cuts the rims off, see tools/materials/pack.py: `colour` holds one field of n x n, the grey picture four, two of them at half size. */
export function trim(data: Uint8ClampedArray, n: number, colour: boolean): Uint8ClampedArray {
  const w = n + 2 * RIM, k = n >> 1, from = new Uint32Array(data.buffer, data.byteOffset, data.length >> 2);
  const wide = colour ? w : 2 * w, to = colour ? n : 2 * n, out = new Uint32Array(to * to);
  const move = (x: number, y: number, size: number, tx: number, ty: number) => { for (let j = 0; j < size; j++) { const a = (y + j) * wide + x; out.set(from.subarray(a, a + size), (ty + j) * to + tx); } };
  move(RIM, RIM, n, 0, 0);
  if (!colour) {
    const s = w + RIM / 2;
    move(w + RIM, RIM, n, n, 0); move(RIM, w + RIM, n, 0, n);
    move(s, s, k, n, n); move(s + k + RIM, s, k, n + k, n);
  }
  return new Uint8ClampedArray(out.buffer);
}

/** The grey picture without its rims: the four fields. */
export function unpack(grey: Uint8ClampedArray, n: number): { x: Uint8Array; y: Uint8Array; h: Uint8Array; r: Uint8Array; o: Uint8Array } {
  const wide = 2 * n, make = () => new Uint8Array(n * n), x = make(), y = make(), h = make(), r = make(), o = make(), k = n >> 1;
  for (let j = 0; j < n; j++) for (let i = 0, to = j * n, top = j * wide * 4, low = (j + n) * wide * 4; i < n; i++, to++) {
    x[to] = grey[top + i * 4]; y[to] = grey[top + (i + n) * 4]; h[to] = grey[low + i * 4];
  }
  // Roughness and occlusion lie there at half size. Between their texels the values go over evenly.
  const at = (i: number, j: number, off: number) => grey[((((j + k) % k) + n) * wide + n + off + ((i + k) % k)) * 4];
  for (let j = 0; j < n; j++) {
    const v = (j - 0.5) / 2, j0 = Math.floor(v), fv = v - j0;
    for (let i = 0; i < n; i++) {
      const u = (i - 0.5) / 2, i0 = Math.floor(u), fu = u - i0, a = (1 - fu) * (1 - fv), b = fu * (1 - fv), c = (1 - fu) * fv, d = fu * fv, to = j * n + i;
      r[to] = at(i0, j0, 0) * a + at(i0 + 1, j0, 0) * b + at(i0, j0 + 1, 0) * c + at(i0 + 1, j0 + 1, 0) * d + 0.5;
      o[to] = at(i0, j0, k) * a + at(i0 + 1, j0, k) * b + at(i0, j0 + 1, k) * c + at(i0 + 1, j0 + 1, k) * d + 0.5;
    }
  }
  return { x, y, h, r, o };
}

type Field = Float32Array;
const half = (p: Field, n: number): Field => {
  const m = n >> 1, out = new Float32Array(m * m);
  for (let y = 0, to = 0; y < m; y++) for (let x = 0, a = 2 * y * n; x < m; x++, a += 2, to++) out[to] = (p[a] + p[a + 1] + p[a + n] + p[a + n + 1]) * 0.25;
  return out;
};

/**
 * All sizes of both pictures. Colours are averaged as light and normals as slopes. What a smaller normal map loses of the
 * relief goes into its roughness, so that far gravel is dull and not a mirror. The smaller colours of a tile keep somewhat more of
 * their differences than the plain average, up to KEEP: bare averages turn turf to felt and rock to plaster a few steps away.
 */
const KEEP = 0.4;
export function shrinkAll(rgba: Uint8ClampedArray, grey: Uint8ClampedArray, n: number, card: boolean): { colour: Uint8Array<ArrayBuffer>[]; surface: Uint8Array<ArrayBuffer>[] } {
  const f = unpack(grey, n), many = n * n, colour: Uint8Array<ArrayBuffer>[] = [], surface: Uint8Array<ArrayBuffer>[] = [];
  const c0 = new Uint8Array(many * 4), s0 = new Uint8Array(many * 4);
  let r: Field = new Float32Array(many), g: Field = new Float32Array(many), b: Field = new Float32Array(many), h: Field = new Float32Array(many);
  let sx: Field = new Float32Array(many), sy: Field = new Float32Array(many), sq: Field = new Float32Array(many), q: Field = new Float32Array(many), o: Field = new Float32Array(many);
  let covered = 0;
  for (let i = 0, p = 0; i < many; i++, p += 4) {
    c0[p] = rgba[p]; c0[p + 1] = rgba[p + 1]; c0[p + 2] = rgba[p + 2]; c0[p + 3] = f.h[i];
    s0[p] = f.x[i]; s0[p + 1] = f.y[i]; s0[p + 2] = f.r[i]; s0[p + 3] = f.o[i];
    r[i] = LIGHT[rgba[p]]; g[i] = LIGHT[rgba[p + 1]]; b[i] = LIGHT[rgba[p + 2]]; h[i] = f.h[i] / 255;
    const x = f.x[i] / 127.5 - 1, y = f.y[i] / 127.5 - 1, z = 1 / Math.sqrt(Math.max(0.04, 1 - x * x - y * y)), u = x * z, v = y * z;
    sx[i] = u; sy[i] = v; sq[i] = u * u + v * v; q[i] = f.r[i] / 255; o[i] = f.o[i] / 255;
    if (h[i] > CARD_CUT) covered++;
  }
  colour.push(c0); surface.push(s0);
  const middle = [r, g, b].map((p) => p.reduce((t, v) => t + v, 0) / many);
  let step = 0;
  for (let m = n >> 1, from = n; m >= 1; from = m, m >>= 1) {
    [r, g, b, h, sx, sy, sq, q, o] = [r, g, b, h, sx, sy, sq, q, o].map((p) => half(p, from));
    const count = m * m, c = new Uint8Array(count * 4), s = new Uint8Array(count * 4);
    let gain = 1;
    const wide = card ? 1 : 1 + KEEP * Math.min(1, ++step / 4), light = (v: number, i: number) => SCREEN[(Math.min(1, Math.max(0, middle[i] + (v - middle[i]) * wide)) * 4096 + 0.5) | 0];
    if (card && covered) {
      // The value above which as large a share of this size lies as of the largest one, moved onto the cut.
      const order = Float32Array.from(h).sort(), at = order[Math.min(count - 1, Math.max(0, Math.floor(count * (1 - covered / many))))];
      gain = Math.min(4, Math.max(1, CARD_CUT / Math.max(at, 0.02)));
    }
    for (let i = 0, p = 0; i < count; i++, p += 4) {
      c[p] = light(r[i], 0); c[p + 1] = light(g[i], 1); c[p + 2] = light(b[i], 2);
      c[p + 3] = Math.min(255, h[i] * gain * 255 + 0.5);
      const l = 1 / Math.sqrt(1 + sx[i] * sx[i] + sy[i] * sy[i]);
      const lost = card ? 0 : Math.max(0, sq[i] - sx[i] * sx[i] - sy[i] * sy[i]);
      s[p] = (sx[i] * l * 0.5 + 0.5) * 255 + 0.5; s[p + 1] = (sy[i] * l * 0.5 + 0.5) * 255 + 0.5;
      s[p + 2] = lost ? Math.min(1, (q[i] ** 4 + Math.min(0.18, lost * 0.5)) ** 0.25) * 255 + 0.5 : q[i] * 255 + 0.5;
      s[p + 3] = o[i] * 255 + 0.5;
    }
    colour.push(c); surface.push(s);
  }
  return { colour, surface };
}

export async function makeLayer(job: LayerJob): Promise<LayerData> {
  const [c, s] = await Promise.all([pixels(job.colour), pixels(job.surface)]);
  const wide = job.size + 2 * RIM;
  if (c.width !== wide || s.width !== 2 * wide) throw new Error(`${job.colour}: ${c.width} pixels wide, ${wide} expected`);
  const all = shrinkAll(trim(c.data, job.size, true), trim(s.data, job.size, false), job.size, job.card);
  return {
    id: job.id,
    colour: all.colour.map((p, i) => compress(p, job.size >> i, job.blocks, "colour")),
    surface: all.surface.map((p, i) => compress(p, job.size >> i, job.blocks, "surface")),
  };
}
