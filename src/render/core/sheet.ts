/**
 * The buffers behind one bucket of a region. A block that is dug changes a handful of the thousands of faces around it,
 * so a rebuilt mesh is compared with the one on the graphics card and only the faces that differ are sent again.
 *
 * A quad has a slot: four vertices of four words. The index says which slots are drawn, and its first part holds the
 * faces that still matter far away. Entries behind the drawn part name the free slots, and a free slot is all zero, which
 * is air to everybody who reads the arrays.
 */
import * as THREE from "three/webgpu";

/** Words of one quad, and indices of one quad. */
const WORDS = 16, SIX = 6;
/** Room a region gets the first time it does not fit any more. */
const ROOM_LEAST = 160, ROOM_SHARE = 1 / 12;
/** How many quads ahead the comparison looks for the place where old and new go on alike. */
const AHEAD = 20;
/** Changes closer together than this many quads travel in one piece, and there are never more pieces than that. */
const NEAR = 12, PIECES = 24;
/** After so many edits a region starts anew, or the shells of the earlier ones would pile up. */
const SHELLS = 24;

type Index = Uint16Array | Uint32Array;
/** Sixteen bits are enough for the corners of 16384 quads, more than nearly every region has, and save a seventh of it. */
const narrow = (index: Index, quads: number): Index => (quads <= 16384 && !(index instanceof Uint16Array) ? new Uint16Array(index) : index);

const same = (a: Uint32Array, i: number, b: Uint32Array, j: number): boolean => {
  for (let k = 0; k < WORDS; k++) if (a[i + k] !== b[j + k]) return false;
  return true;
};
/** Two opposite corners and the block: the same face, whatever became of its light. */
const alike = (a: Uint32Array, i: number, b: Uint32Array, j: number): boolean => a[i] === b[j] && a[i + 8] === b[j + 8] && ((a[i + 1] ^ b[j + 1]) & 0x7ffff) === 0;
/** Which corners the two triangles of a quad use, as one number. */
const cut = (index: Index, i: number): number =>
  (index[i] & 3) | ((index[i + 1] & 3) << 2) | ((index[i + 2] & 3) << 4) | ((index[i + 3] & 3) << 6) | ((index[i + 4] & 3) << 8) | ((index[i + 5] & 3) << 10);

/** Where the quads of a sheet are. Made by the first edit, since most regions never see one. */
interface Places {
  /** Slots in the order in which the mesher listed the quads, and a second list to write the next order into. */
  order: Uint32Array; next: Uint32Array;
  /** Slot to entry of the index. */
  entry: Uint32Array;
}

export class Sheet {
  /** What meshes draw. Every edit makes a new one over the same buffers, since styles notice an edit by it. */
  shell: THREE.BufferGeometry;
  private readonly shells: THREE.BufferGeometry[] = [];
  private readonly position: THREE.BufferAttribute;
  private readonly index: THREE.BufferAttribute;
  private places: Places | null = null;

  private constructor(readonly data: Uint32Array, readonly indices: Index, private quads: number, private near: number, sphere: THREE.Sphere) {
    this.position = new THREE.BufferAttribute(data, 4);
    // "normalized" says nothing about an index, but without it three r183 widens sixteen bits to 32 on WebGPU.
    this.index = new THREE.BufferAttribute(indices, 1, indices instanceof Uint16Array);
    this.shell = this.wrap(sphere);
  }

  /** `far`: indices of the first part, the one that is drawn far away. The arrays belong to the sheet from now on. */
  static of(data: Uint32Array, index: Uint32Array, far: number, sphere: THREE.Sphere): Sheet {
    return new Sheet(data, narrow(index, data.length / WORDS), index.length / SIX, far / SIX, sphere);
  }
  /** The same with room for more. */
  private static roomy(data: Uint32Array, index: Uint32Array, far: number, sphere: THREE.Sphere): Sheet {
    const quads = index.length / SIX, all = quads + Math.max(ROOM_LEAST, Math.ceil(quads * ROOM_SHARE)), d = new Uint32Array(all * WORDS), i = all <= 16384 ? new Uint16Array(all * SIX) : new Uint32Array(all * SIX);
    d.set(data); i.set(index);
    for (let q = quads; q < all; q++) i.fill(q * 4, q * SIX, (q + 1) * SIX);
    return new Sheet(d, i, quads, far / SIX, sphere);
  }

  get bytes(): number { return this.data.byteLength + this.indices.byteLength; }
  private get room(): number { return this.indices.length / SIX; }

  /** For blended faces, whose order shows. They are few. Returns itself when nothing changed, or a new sheet. */
  replace(data: Uint32Array, index: Uint32Array, far: number, sphere: THREE.Sphere): Sheet {
    const equal = far / SIX === this.near && data.length === this.data.length && index.length === this.indices.length && index.every((w, i) => w === this.indices[i]) && data.every((w, i) => w === this.data[i]);
    return equal ? this : Sheet.of(data, index, far, sphere);
  }

  /** Takes over a rebuilt mesh. Returns itself with only the changes marked for upload, or a new sheet when it is full. */
  take(data: Uint32Array, index: Uint32Array, far: number, sphere: THREE.Sphere): Sheet {
    const quads = index.length / SIX;
    // A mesh that does not list every quad once cannot be compared slot by slot.
    if (data.length !== quads * WORDS || this.data.length !== this.room * WORDS) return Sheet.of(data, index, far, sphere);
    if (quads > this.room || this.shells.length >= SHELLS) return Sheet.roomy(data, index, far, sphere);
    const { slots, entries } = this.change(data, index, quads, far / SIX);
    if (!slots.length && !entries.length) return this;
    send(this.position, slots, WORDS); send(this.index, entries, SIX);
    this.shell = this.wrap(sphere);
    return this;
  }

  /** Three r183 removes the dispose listener but keeps an initialized geometry in its cache.
   * Give the next draw a fresh shell so the next disposal can free the buffers again. */
  rest(): void {
    const sphere = this.shell.boundingSphere!;
    this.dispose();
    this.shells.length = 0;
    this.shell = this.wrap(sphere);
  }

  dispose(): void { for (const g of this.shells) g.dispose(); }

  private wrap(sphere: THREE.Sphere): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", this.position); g.setIndex(this.index);
    g.boundingSphere = sphere;
    this.shells.push(g);
    return g;
  }

  private locate(): Places {
    const { room, indices } = this, order = new Uint32Array(room), entry = new Uint32Array(room);
    for (let p = 0; p < room; p++) entry[(order[p] = indices[p * SIX] >>> 2)] = p;
    return { order, next: new Uint32Array(room), entry };
  }

  /** Makes the arrays hold the new mesh with as few changes as possible. Returns the slots and index entries that changed. */
  private change(data: Uint32Array, index: Uint32Array, quads: number, near: number): { slots: number[]; entries: number[] } {
    const own = this.data, at = this.indices, was = this.quads, wasNear = this.near, places = (this.places ??= this.locate()), { order, next, entry } = places;
    const slots: number[] = [], entries: number[] = [];
    const point = (p: number, slot: number, shape: number): void => { for (let k = 0; k < SIX; k++) at[p * SIX + k] = slot * 4 + ((shape >>> (k * 2)) & 3); entry[slot] = p; entries.push(p); };
    /** Puts quad `q` of the new mesh into a slot that is drawn at `p`. */
    const write = (p: number, slot: number, q: number, anew: boolean): void => {
      const from = (index[q * SIX] >>> 2) * WORDS, shape = cut(index, q * SIX), to = slot * WORDS;
      for (let k = 0; k < WORDS; k++) own[to + k] = data[from + k];
      slots.push(slot); next[q] = slot;
      if (anew || cut(at, p * SIX) !== shape) point(p, slot, shape);
    };

    // Old and new quads come in the same order, with gaps. `less` are slots to be freed, `more` quads that need one,
    // each sorted into the part that is drawn far away and the rest.
    const less: [number[], number[]] = [[], []], more: [number[], number[]] = [[], []];
    let i = 0, j = 0;
    while (i < was && j < quads) {
      const slot = order[i], from = (index[j * SIX] >>> 2) * WORDS;
      if (i < wasNear === j < near) {
        // Both triangles start at the same corner, so the first index tells which way the quad is cut.
        if ((at[entry[slot] * SIX] & 3) === (index[j * SIX] & 3) && same(own, slot * WORDS, data, from)) { next[j++] = slot; i++; continue; }
        if (alike(own, slot * WORDS, data, from)) { write(entry[slot], slot, j++, false); i++; continue; }
      }
      let a = 1, b = 1;
      search: for (let d = 1; d <= AHEAD; d++) for (let x = 0; x <= d; x++) {
        const o = i + x, n = j + d - x;
        if (o < was && n < quads && o < wasNear === n < near && alike(own, order[o] * WORDS, data, (index[n * SIX] >>> 2) * WORDS)) { a = x; b = d - x; break search; }
      }
      for (; a > 0 && i < was; a--, i++) less[i < wasNear ? 0 : 1].push(order[i]);
      for (; b > 0 && j < quads; b--, j++) more[j < near ? 0 : 1].push(j);
    }
    for (; i < was; i++) less[i < wasNear ? 0 : 1].push(order[i]);
    for (; j < quads; j++) more[j < near ? 0 : 1].push(j);

    let n = was, f = wasNear;
    /** What entry `from` draws is drawn at entry `to` from now on. */
    const move = (from: number, to: number): void => { if (from !== to) point(to, at[from * SIX] >>> 2, cut(at, from * SIX)); };
    const free = (p: number, slot: number): void => { own.fill(0, slot * WORDS, (slot + 1) * WORDS); at.fill(slot * 4, p * SIX, (p + 1) * SIX); entry[slot] = p; };
    // A new quad takes the place of an old one of the same part.
    for (const part of [0, 1] as const) while (more[part].length && less[part].length) { const slot = less[part].pop()!; write(entry[slot], slot, more[part].pop()!, false); }
    // The last quad fills the gap that a freed one leaves. A gap in the first part is passed on to the second.
    for (const slot of less[1]) { move(n - 1, entry[slot]); free(--n, slot); }
    for (const slot of less[0]) { move(f - 1, entry[slot]); move(n - 1, f - 1); f--; free(--n, slot); }
    // One more in the first part: the quad that stands behind it makes way.
    for (const q of more[0]) { const slot = at[n * SIX] >>> 2; move(f, n); write(f, slot, q, true); f++; n++; }
    for (const q of more[1]) { write(n, at[n * SIX] >>> 2, q, true); n++; }
    this.quads = quads; this.near = near;
    // Behind the drawn quads stand the free slots. Nothing asks for their order.
    places.order = next; places.next = order;
    return { slots, entries: entries.filter((p) => p < n) };
  }
}

/** Marks what has to travel to the graphics card, in a few pieces. */
function send(attribute: THREE.BufferAttribute, changed: number[], width: number): void {
  if (!changed.length) return;
  changed.sort((a, b) => a - b);
  let pieces: [number, number][];
  for (let near = NEAR; ; near *= 2) {
    pieces = [];
    for (const c of changed) { const last = pieces[pieces.length - 1]; if (last && c - last[1] <= near) last[1] = c; else pieces.push([c, c]); }
    if (pieces.length <= PIECES) break;
  }
  // Pieces of earlier edits still wait when nobody has seen the region since.
  if (attribute.updateRanges.length > PIECES * 4) { attribute.clearUpdateRanges(); pieces = [[0, attribute.array.length / width - 1]]; }
  for (const [from, to] of pieces) attribute.addUpdateRange(from * width, (to - from + 1) * width);
  attribute.needsUpdate = true;
}
