/**
 * The player's changes to the generated world, and their save format. A world is its seed plus this list; an edit that
 * puts a cell back the way it was made disappears from it.
 *
 * Save format, all numbers as variable-length integers:
 *   "OE", version, generator version, seed, palette size, palette states,
 *   chunk count, then per chunk: step in cx and cz from the previous chunk, run count,
 *   then per run: cells skipped, length - 1, palette index. Cells run along x, then z, then y.
 */
import type { BlockState } from "../contract";
import { stateId } from "../contract";
import { BLOCK_COUNT } from "./blockinfo";
import { CELLS, keyOf, keyX, keyZ } from "./chunks";
import { Hash64 } from "./hash";

const VERSION = 1;
/** state + (generated state + 1) * 65536; the upper part is 0 while the generated state is not known yet. */
type Entry = number;

export interface EditCell { cx: number; cz: number; index: number; state: BlockState }

export class EditStore {
  private readonly chunks = new Map<number, Map<number, Entry>>();
  private total = 0;
  get size(): number { return this.total; }

  /** Records that a cell changed from `before` to `state`. */
  record(key: number, index: number, before: BlockState, state: BlockState): void {
    let cells = this.chunks.get(key);
    const old = cells?.get(index);
    const made = old === undefined ? before + 1 : Math.floor(old / 65536);
    if (made === state + 1) {
      if (cells && old !== undefined) { cells.delete(index); this.total--; if (cells.size === 0) this.chunks.delete(key); }
      return;
    }
    if (!cells) this.chunks.set(key, (cells = new Map()));
    if (old === undefined) this.total++;
    cells.set(index, state + made * 65536);
  }
  /** Adds an edit for a chunk that is not loaded. Its generated state is learned when the chunk arrives. */
  addUnseen(key: number, index: number, state: BlockState): void {
    let cells = this.chunks.get(key);
    if (!cells) this.chunks.set(key, (cells = new Map()));
    const old = cells.get(index);
    if (old === undefined) this.total++;
    cells.set(index, state + (old === undefined ? 0 : Math.floor(old / 65536)) * 65536);
  }
  /** Applies a chunk's edits to freshly generated blocks and learns what they replaced. */
  apply(key: number, blocks: Uint16Array): void {
    const cells = this.chunks.get(key);
    if (!cells) return;
    for (const [index, entry] of cells) {
      const state = entry % 65536;
      if (Math.floor(entry / 65536) === 0) {
        if (blocks[index] === state) { cells.delete(index); this.total--; continue; }
        cells.set(index, state + (blocks[index] + 1) * 65536);
      }
      blocks[index] = state;
    }
    if (cells.size === 0) this.chunks.delete(key);
  }
  /** Generated states under a chunk's edits as index, state pairs. The worker sends these with each chunk. */
  origins(key: number): Uint16Array {
    const cells = this.chunks.get(key), out = new Uint16Array((cells?.size ?? 0) * 2);
    let n = 0;
    if (cells) for (const [index, entry] of cells) { out[n++] = index; out[n++] = Math.floor(entry / 65536) - 1; }
    return out;
  }
  /** Fills in generated states learned by the other thread. */
  learn(key: number, pairs: Uint16Array): void {
    const cells = this.chunks.get(key);
    if (!cells) return;
    for (let i = 0; i < pairs.length; i += 2) {
      const entry = cells.get(pairs[i]);
      if (entry !== undefined && entry < 65536) cells.set(pairs[i], entry + (pairs[i + 1] + 1) * 65536);
    }
  }
  has(key: number, index: number): boolean { return this.chunks.get(key)?.has(index) ?? false; }
  /** Edits of one chunk as index, state pairs. */
  *in(key: number): IterableIterator<[number, BlockState]> {
    const cells = this.chunks.get(key);
    if (cells) for (const [index, entry] of cells) yield [index, entry % 65536];
  }
  /** Visit one kind of placed block without allocating a sorted copy of a whole build. */
  forPlaced(id: number, visit: (x: number, y: number, z: number, state: BlockState) => void): void {
    for (const [key, cells] of this.chunks) for (const [index, entry] of cells) {
      const state = entry % 65536;
      if (stateId(state) === id) visit(keyX(key) * 16 + (index & 15), index >> 8, keyZ(key) * 16 + ((index >> 4) & 15), state);
    }
  }
  /** Every edit in one fixed order, whatever order they were made in. */
  list(): EditCell[] {
    const out: EditCell[] = [];
    for (const key of [...this.chunks.keys()].sort((a, b) => a - b)) {
      const cells = this.chunks.get(key)!;
      for (const index of [...cells.keys()].sort((a, b) => a - b)) out.push({ cx: keyX(key), cz: keyZ(key), index, state: cells.get(index)! % 65536 });
    }
    return out;
  }
  hashInto(h: Hash64): void { for (const e of this.list()) h.add(e.cx).add(e.cz).add(e.index).add(e.state); }
}

class Writer {
  private bytes = new Uint8Array(256);
  private n = 0;
  byte(v: number): void {
    if (this.n === this.bytes.length) { const next = new Uint8Array(this.n * 2); next.set(this.bytes); this.bytes = next; }
    this.bytes[this.n++] = v;
  }
  uint(v: number): void { v >>>= 0; while (v > 127) { this.byte((v & 127) | 128); v >>>= 7; } this.byte(v); }
  int(v: number): void { this.uint((v << 1) ^ (v >> 31)); }
  done(): Uint8Array { return this.bytes.slice(0, this.n); }
}
class Reader {
  private n = 0;
  constructor(private readonly bytes: Uint8Array) {}
  byte(): number { if (this.n >= this.bytes.length) throw new Error("World edits are cut short"); return this.bytes[this.n++]; }
  uint(): number {
    let v = 0;
    for (let shift = 0; shift < 35; shift += 7) { const b = this.byte(); v |= (b & 127) << shift; if (b < 128) return v >>> 0; }
    throw new Error("World edits hold a broken number");
  }
  int(): number { const v = this.uint(); return (v >>> 1) ^ -(v & 1); }
  get atEnd(): boolean { return this.n === this.bytes.length; }
}

export function encodeEdits(edits: EditStore, seed: number, generator: number): Uint8Array {
  const list = edits.list(), w = new Writer();
  w.byte(79); w.byte(69); w.byte(VERSION); w.uint(generator); w.int(seed);
  const uses = new Map<number, number>();
  for (const e of list) uses.set(e.state, (uses.get(e.state) ?? 0) + 1);
  // Common states get the short numbers.
  const palette = [...uses.keys()].sort((a, b) => uses.get(b)! - uses.get(a)! || a - b);
  const slot = new Map(palette.map((s, i) => [s, i]));
  w.uint(palette.length); for (const s of palette) w.uint(s);
  const groups: EditCell[][] = [];
  for (const e of list) {
    const g = groups[groups.length - 1];
    if (g && g[0].cx === e.cx && g[0].cz === e.cz) g.push(e); else groups.push([e]);
  }
  w.uint(groups.length);
  let px = 0, pz = 0;
  for (const g of groups) {
    w.int(g[0].cx - px); w.int(g[0].cz - pz); px = g[0].cx; pz = g[0].cz;
    const runs: [number, number, number][] = [];
    for (const e of g) {
      const r = runs[runs.length - 1];
      if (r && r[0] + r[1] === e.index && r[2] === e.state) r[1]++; else runs.push([e.index, 1, e.state]);
    }
    w.uint(runs.length);
    let at = 0;
    for (const [start, len, state] of runs) { w.uint(start - at); w.uint(len - 1); w.uint(slot.get(state)!); at = start + len; }
  }
  return w.done();
}

export interface DecodedEdits { seed: number; generator: number; cells: EditCell[] }
/**
 * Reads a save. Throws on damaged data; blocks this version does not know are skipped. One run of three bytes can stand
 * for a whole chunk, so whoever reads somebody else's save says how many cells it may hold at `most`, and a list that
 * claims more is refused before it is unfolded.
 */
export function decodeEdits(bytes: Uint8Array, most = Infinity): DecodedEdits {
  const r = new Reader(bytes);
  if (r.byte() !== 79 || r.byte() !== 69) throw new Error("These are not world edits");
  const version = r.byte();
  if (version !== VERSION) throw new Error(`World edits use format ${version}, this game reads ${VERSION}`);
  const generator = r.uint(), seed = r.int();
  const colours = r.uint();
  if (colours > 65536) throw new Error("World edits hold a broken palette");
  const palette: number[] = [];
  for (let i = 0; i < colours; i++) palette.push(r.uint());
  const cells: EditCell[] = [], seen = new Set<number>(), tooMany = "World edits hold too many cells";
  let cx = 0, cz = 0, total = 0, n = r.uint();
  if (n > most) throw new Error(tooMany);
  for (; n > 0; n--) {
    cx += r.int(); cz += r.int();
    if (Math.abs(cx) > 32000 || Math.abs(cz) > 32000) throw new Error("World edits lie outside the world");
    const key = keyOf(cx, cz);
    if (seen.has(key)) throw new Error("World edits list a chunk twice");
    seen.add(key);
    let at = 0, runs = r.uint();
    if (runs < 1 || runs > CELLS) throw new Error("World edits hold a broken chunk");
    for (; runs > 0; runs--) {
      at += r.uint();
      const len = r.uint() + 1, state = palette[r.uint()];
      if (state === undefined || at + len > CELLS) throw new Error("World edits hold a broken run");
      if ((total += len) > most) throw new Error(tooMany);
      if (state < 65536 && stateId(state) < BLOCK_COUNT) for (let k = 0; k < len; k++) cells.push({ cx, cz, index: at + k, state });
      at += len;
    }
  }
  if (!r.atEnd) throw new Error("World edits have extra data at the end");
  return { seed, generator, cells };
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** Base64 without the DOM, so saves work in the worker and on a server too. */
export function toBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const left = bytes.length - i, v = (bytes[i] << 16) | ((left > 1 ? bytes[i + 1] : 0) << 8) | (left > 2 ? bytes[i + 2] : 0);
    out += ALPHABET[v >> 18] + ALPHABET[(v >> 12) & 63] + (left > 1 ? ALPHABET[(v >> 6) & 63] : "=") + (left > 2 ? ALPHABET[v & 63] : "=");
  }
  return out;
}
export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/=+$/, ""), out = new Uint8Array((clean.length * 3) >> 2);
  let acc = 0, bits = 0, n = 0;
  for (const ch of clean) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) throw new Error("World edits hold a character that is not base64");
    acc = ((acc << 6) | v) & 0xffffff; bits += 6;
    if (bits >= 8) { bits -= 8; out[n++] = (acc >> bits) & 255; }
  }
  return out;
}

/** Edits that were made on another land. The same seed grows other hills there, so their houses would stand buried or in the air. */
export class OtherLandError extends Error {
  constructor(/** Land the edits were made on. */ readonly generator: number, /** Land of this game. */ readonly now: number) {
    super(`These edits were made on land version ${generator}, this game grows version ${now}`);
    this.name = "OtherLandError";
  }
}
/**
 * The cells of a save for the world of `seed` on land version `generator`. Throws before anything is taken in when they
 * belong elsewhere: a world writes the number of its own land into every save, so the old number would be lost with the
 * first one. Whoever opens saves asks for the number first and keeps such a world closed. Where nothing was built any land will do.
 */
export function cellsFor(data: Uint8Array | string, seed: number, generator: number): EditCell[] {
  const save = decodeEdits(typeof data === "string" ? fromBase64(data) : data);
  if (save.seed !== seed) throw new Error("These edits belong to a world with another seed");
  if (save.cells.length && save.generator !== generator) throw new OtherLandError(save.generator, generator);
  return save.cells;
}
