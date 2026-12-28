/** World edits cut into draw regions, so two devices that built in different places both keep their work. */
import { CHUNK, REGION, stateId } from "../../contract";
import { BLOCK } from "../../content/blocks";
import { EditStore, decodeEdits, encodeEdits, fromBase64, toBase64, type DecodedEdits, type EditCell } from "../../world";
import { keyOf } from "../../world/chunks";

const regionOf = (c: EditCell) => `${Math.floor(c.cx / REGION)},${Math.floor(c.cz / REGION)}`;
function pack(cells: Iterable<EditCell>, seed: number, gen: number): string {
  const store = new EditStore();
  for (const c of cells) store.addUnseen(keyOf(c.cx, c.cz), c.index, c.state);
  return toBase64(encodeEdits(store, seed, gen));
}

export interface SplitEdits { seed: number; gen: number; regions: Record<string, string> }
/** Takes the output of `exportEdits()`. The same edits always give the same text, whatever order they were made in. */
export const splitEdits = (edits: Uint8Array | string): SplitEdits => new Splitter().split(edits);

const same = (a: readonly EditCell[], b: readonly EditCell[]): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) { const p = a[i], q = b[i]; if (p.index !== q.index || p.state !== q.state || p.cx !== q.cx || p.cz !== q.cz) return false; }
  return true;
};
/** Splits one world again and again while it is being built in. A region in which nothing has changed since the last time keeps its text. */
export class Splitter {
  private last = new Map<string, { cells: EditCell[]; text: string }>(); private world = "";
  /** Regions packed so far, for the tests. */
  packed = 0;
  split(edits: Uint8Array | string): SplitEdits {
    const all = decodeEdits(typeof edits === "string" ? fromBase64(edits) : edits), groups = new Map<string, EditCell[]>(), world = `${all.seed}.${all.generator}`;
    // Cells come chunk by chunk, so the region is looked up once for each.
    let group: EditCell[] = [], cx = NaN, cz = NaN;
    for (const c of all.cells) {
      if (c.cx !== cx || c.cz !== cz) { const key = regionOf(c); ({ cx, cz } = c); group = groups.get(key) ?? []; groups.set(key, group); }
      group.push(c);
    }
    const before = world === this.world ? this.last : new Map<string, never>(), regions: Record<string, string> = {};
    this.last = new Map(); this.world = world;
    for (const key of [...groups.keys()].sort()) {
      const cells = groups.get(key)!, old: { cells: EditCell[]; text: string } | undefined = before.get(key);
      const text = old && same(old.cells, cells) ? old.text : (this.packed++, pack(cells, all.seed, all.generator));
      regions[key] = text; this.last.set(key, { cells, text });
    }
    return { seed: all.seed, gen: all.generator, regions };
  }
}

/** Puts the regions together for `importEdits()`. A damaged region is left out and named, so the rest still loads. */
export function joinEdits(regions: Record<string, string>, seed: number, gen: number): { edits: Uint8Array | null; damaged: string[] } {
  const store = new EditStore(), damaged: string[] = [];
  for (const [key, text] of Object.entries(regions)) {
    const part = open(text);
    if (!part || part.seed !== seed) { damaged.push(key); continue; }
    for (const c of part.cells) store.addUnseen(keyOf(c.cx, c.cz), c.index, c.state);
  }
  return { edits: store.size ? encodeEdits(store, seed, gen) : null, damaged };
}
function open(text: string | undefined): DecodedEdits | null {
  if (!text) return null;
  try { return decodeEdits(fromBase64(text)); } catch { return null; }
}

/**
 * Which block each edited cell holds, by "x,y,z": every chest and furnace, and those of `places` whatever stands there now. A cell nobody
 * edited is not in it: only the land knows what is there.
 */
export function blocksAt(regions: Record<string, string>, places: ReadonlySet<string>): Map<string, number> {
  const out = new Map<string, number>();
  for (const text of Object.values(regions)) for (const c of open(text)?.cells ?? []) {
    const id = stateId(c.state), key = `${c.cx * CHUNK + (c.index & 15)},${c.index >> 8},${c.cz * CHUNK + ((c.index >> 4) & 15)}`;
    if (id === BLOCK.chest || id === BLOCK.furnace || places.has(key)) out.set(key, id);
  }
  return out;
}

type Cells = Map<number, EditCell>;
/** One number for a cell anywhere: chunk key times the cells of a chunk, plus the place inside it. */
const cellsOf = (d: DecodedEdits | null): Cells => new Map((d?.cells ?? []).map((c) => [keyOf(c.cx, c.cz) * 32768 + c.index, c]));

/**
 * Joins two versions of one region cell by cell. A cell only one side touched since `base` follows that side; a cell both
 * touched follows `mine`. Without a base nobody knows what was undone, so every edit of both sides stays. `lost` gets a
 * version that could not be read and therefore is not in the result.
 */
export function mergeRegion(base: string | undefined, mine: string | undefined, theirs: string | undefined, known: boolean, lost: (text: string) => void = () => undefined): string | undefined {
  if (mine === theirs) return mine;
  if (known && mine === base) return theirs;
  if (known && theirs === base) return mine;
  const m = open(mine), t = open(theirs), first = open(base);
  // Text that cannot be read never beats text that can.
  if (mine !== undefined && !m && t) { lost(mine); return theirs; }
  if (theirs !== undefined && !t) { lost(theirs); return mine; }
  if (mine !== undefined && !m) return mine;
  // Edits of two lands do not belong into one: a cell that is a wall in one is in the middle of a hill in the other.
  if (m && t && m.generator !== t.generator) { lost(theirs!); return mine; }
  const from = m ?? t!, b = known && (first || base === undefined) ? cellsOf(first) : null;
  const cm = cellsOf(m), ct = cellsOf(t), out: EditCell[] = [];
  for (const key of new Set([...cm.keys(), ...ct.keys()])) {
    const vm = cm.get(key), vt = ct.get(key);
    let pick = vm ?? (b ? undefined : vt);
    if (b && vm?.state === b.get(key)?.state) pick = vt;
    if (pick) out.push(pick);
  }
  return out.length ? pack(out, from.seed, from.generator) : undefined;
}
