/** Reads the baked meshes of tools/beasts/bake/store.ts: numbers in columns, each as the step from the one before. */
import type { MeshData } from "../mesh/sink";

interface Head { n: number; i: number; lo: [number, number, number]; step: number; real: boolean }
/** Finds the part of one animal in the file of a look. */
export function partOf(file: Uint8Array, kind: string): Uint8Array {
  const size = new DataView(file.buffer, file.byteOffset).getUint32(0, true), table = JSON.parse(new TextDecoder().decode(file.subarray(4, 4 + size))) as Record<string, [number, number]>, at = table[kind];
  if (!at) throw new Error(`no baked animal named ${kind}`);
  return file.subarray(4 + size + at[0], 4 + size + at[0] + at[1]);
}
/** `tile` is the animal's place in the shared picture, in shares of it. */
export function unpack(part: Uint8Array, tile: readonly [number, number, number, number] = [0, 0, 1, 1]): MeshData[] {
  const size = new DataView(part.buffer, part.byteOffset).getUint32(0, true), heads = JSON.parse(new TextDecoder().decode(part.subarray(4, 4 + size))) as Head[];
  let at = 4 + size;
  /** Adds a column up again and hands on every number. */
  const read = (n: number, wide: 1 | 2, put: (i: number, v: number) => void): void => { const mask = wide === 1 ? 0xff : 0xffff; let last = 0; for (let i = 0; i < n; i++) { last = (last + part[at + i] + (wide === 2 ? part[at + n + i] << 8 : 0)) & mask; put(i, last); } at += n * wide; };
  const signed = (v: number, half: number): number => (v >= half ? v - half * 2 : v);
  return heads.map(({ n, i, lo, step, real }) => {
    const position = new Float32Array(n * 3), normal = new Int16Array(n * 4), paint = new Uint8Array(n * 4), bind = new Uint8Array(n * 4), finish = new Uint8Array(n * 4), index = new Uint32Array(i);
    for (let k = 0; k < 3; k++) read(n, 2, (j, v) => { position[j * 3 + k] = lo[k] + v * step; });
    for (let k = 0; k < 3; k++) read(n, 1, (j, v) => { normal[j * 4 + k] = Math.max(-127, signed(v, 128)) * 258; });
    for (const a of [paint, bind, finish]) for (let k = 0; k < 4; k++) read(n, 1, (j, v) => { a[j * 4 + k] = v; });
    if (!real) { read(i, 2, (j, v) => { index[j] = v; }); return { position, normal, paint, bind, finish, index }; }
    const share = new Uint8Array(n * 4), uv = new Float32Array(n * 4);
    read(n, 2, (j, v) => { normal[j * 4 + 3] = signed(v, 32768); });
    for (let k = 0; k < 4; k++) read(n, 1, (j, v) => { share[j * 4 + k] = v; });
    for (let k = 0; k < 2; k++) read(n, 2, (j, v) => { uv[j * 4 + k] = v === 65535 ? -1 : tile[k] + (v / 65000) * tile[k + 2]; });
    for (let k = 2; k < 4; k++) read(n, 2, (j, v) => { uv[j * 4 + k] = signed(v, 32768) / 512; });
    read(i, 2, (j, v) => { index[j] = v; });
    return { position, normal, paint, bind, finish, index, share, uv };
  });
}
