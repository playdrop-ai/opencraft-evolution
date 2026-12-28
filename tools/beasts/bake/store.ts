/** How baked meshes lie in a file. src/actors/beasts/unpack.ts reads them back. */
import { writeFileSync } from 'node:fs';

export interface Baked { position: Float32Array; normal: Int16Array; paint: Uint8Array; bind: Uint8Array; finish: Uint8Array; index: Uint32Array; /** Real look only. */ weights?: Uint8Array; uv?: Float32Array }

/** Numbers of one column after the other, each as the step from the one before, low bytes first: that is what gzip packs best. */
const column = (values: ArrayLike<number>, size: number, at: number, wide: 1 | 2): Uint8Array => {
  const n = values.length / size, out = new Uint8Array(n * wide); let last = 0;
  for (let i = 0; i < n; i++) { const v = values[i * size + at], d = (v - last) & (wide === 1 ? 0xff : 0xffff); last = v; out[i] = d & 255; if (wide === 2) out[n + i] = d >> 8; }
  return out;
};
export function writeMeshes(file: string, meshes: Baked[]): void {
  const parts: Uint8Array[] = [], heads: unknown[] = [];
  for (const m of meshes) {
    const n = m.position.length / 3, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < n * 3; i++) { lo[i % 3] = Math.min(lo[i % 3], m.position[i]); hi[i % 3] = Math.max(hi[i % 3], m.position[i]); }
    const step = Math.max(1e-6, ...hi.map((h, k) => (h - lo[k]) / 65535));
    const place = m.position.map((v, i) => Math.round((v - lo[i % 3]) / step));
    for (let k = 0; k < 3; k++) parts.push(column(place, 3, k, 2));
    // Three numbers of a normal need eight bits each; the fourth, the way of the hair, all sixteen.
    for (let k = 0; k < 3; k++) parts.push(column(m.normal.map(v => Math.round(v / 258)), 4, k, 1));
    for (const a of [m.paint, m.bind, m.finish]) for (let k = 0; k < 4; k++) parts.push(column(a, 4, k, 1));
    let tile = 1;
    if (m.weights && m.uv) {
      parts.push(column(m.normal, 4, 3, 2));
      for (let k = 0; k < 4; k++) parts.push(column(m.weights, 4, k, 1));
      // The picture in 65535 steps, 65535 itself for none; the close detail in steps of a 512th.
      tile = 512;
      for (let k = 0; k < 2; k++) parts.push(column(Array.from({ length: n }, (_, i) => (m.uv![i * 4 + k] < 0 ? 65535 : Math.round(m.uv![i * 4 + k] * 65000))), 1, 0, 2));
      for (let k = 2; k < 4; k++) parts.push(column(Array.from({ length: n }, (_, i) => Math.round(m.uv![i * 4 + k] * tile) & 0xffff), 1, 0, 2));
    }
    parts.push(column(m.index, 1, 0, 2));
    heads.push({ n, i: m.index.length, lo, step, real: !!m.uv });
    if (n > 65535) throw new Error(`${file}: ${n} corners do not fit`);
  }
  const head = Buffer.from(JSON.stringify(heads)), size = Buffer.alloc(4); size.writeUInt32LE(head.length);
  writeFileSync(file, Buffer.concat([size, head, ...parts]));
}
