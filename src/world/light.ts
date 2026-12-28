/**
 * Flood-fill light: one sky level and three colour levels per cell, 0-15. Light falls by one per step; open sky falls
 * straight down without loss. The result depends only on the blocks, never on the order chunks load or edits happen.
 */
import { HEIGHT, stateId, type BlockState } from "../contract";
import { FADE, glowOf } from "./blockinfo";
import type { Chunk, ChunkStore } from "./chunks";

const SKY = 12;
const TOP_LAYER = (HEIGHT - 1) << 8;
/** Which border flags a cell sets, by its low byte (z, x). */
const EDGE = Uint8Array.from({ length: 256 }, (_, i) => 1 | ((i & 15) === 0 ? 2 : 0) | ((i & 15) === 15 ? 4 : 0) | (i < 16 ? 8 : 0) | (i >= 240 ? 16 : 0));

export class LightEngine {
  /** Cells waiting to spread: chunk slot << 15 | cell index. */
  private queue = new Int32Array(1 << 16);
  private tail = 0;
  /** Cells being darkened and the level each had. */
  private dark = new Int32Array(1 << 14);
  private darkLevel = new Uint8Array(1 << 14);
  private darkTail = 0;
  private channel = 0;

  constructor(private readonly store: ChunkStore) {}

  /** Lights a chunk that was just added and joins it with its lit neighbours. */
  addChunk(c: Chunk): void {
    const { blocks, light } = c;
    const open = new Uint8Array(256);                // lowest cell of each column under open sky
    for (let i = 0; i < 256; i++) {
      let y = HEIGHT - 1;
      while (y >= 0 && FADE[blocks[(y << 8) | i] & 1023] === 0) { light[(y << 8) | i] = 15 << SKY; y--; }
      open[i] = y + 1;
    }
    this.channel = SKY;
    for (let i = 0; i < 256; i++) {
      const y0 = open[i];
      if (y0 === HEIGHT) { this.skyFromAbove(c, TOP_LAYER | i); continue; }
      if (y0 > 0 && FADE[blocks[((y0 - 1) << 8) | i] & 1023] < 15) this.push(c.slot, (y0 << 8) | i);
      // Only cells beside a covered cell can pass sky light on.
      const x = i & 15, z = i >> 4;
      const reach = Math.max(x < 15 ? open[i + 1] : 0, x > 0 ? open[i - 1] : 0, z < 15 ? open[i + 16] : 0, z > 0 ? open[i - 16] : 0);
      for (let y = y0; y < reach; y++) this.push(c.slot, (y << 8) | i);
    }
    c.lit = true;
    c.touched |= 1;
    this.joinBorders(c);
    this.spread();

    const lamps: number[] = [];
    for (let i = 0; i < blocks.length; i++) if (blocks[i] !== 0) { const glow = glowOf(blocks[i]); if (glow !== 0) { lamps.push(i); light[i] |= glow; } }
    for (this.channel = 8; this.channel >= 0; this.channel -= 4) {
      for (const i of lamps) if (((light[i] >> this.channel) & 15) > 1) this.push(c.slot, i);
      this.joinBorders(c);
      this.spread();
    }
  }

  /** Updates light after one cell changed. The new block must already be in place. */
  change(c: Chunk, index: number, before: BlockState, after: BlockState): void {
    if (FADE[stateId(before)] === FADE[stateId(after)] && glowOf(before) === glowOf(after)) return;
    for (this.channel = 12; this.channel >= 0; this.channel -= 4) {
      const ch = this.channel, had = (c.light[index] >> ch) & 15;
      const relight: number[] = [];
      if (had > 0) { this.setLevel(c, index, 0); this.pushDark(c.slot, index, had); this.darken(relight); }
      // Whatever still shines nearby flows back in, and so does the cell itself.
      this.push(c.slot, index);
      this.forNear(c, index, (n, i) => { if (((n.light[i] >> ch) & 15) > 1) this.push(n.slot, i); });
      if (ch === SKY) { if (index >= TOP_LAYER) this.skyFromAbove(c, index); }
      else {
        relight.push((c.slot << 15) | index);
        for (const cell of relight) {
          const own = this.store.slots[cell >>> 15]!, i = cell & 32767, glow = (glowOf(own.blocks[i]) >> ch) & 15;
          if (glow > ((own.light[i] >> ch) & 15)) { this.setLevel(own, i, glow); this.push(own.slot, i); }
        }
      }
      this.spread();
    }
  }

  private push(slot: number, index: number): void {
    if (this.tail === this.queue.length) { const q = new Int32Array(this.tail * 2); q.set(this.queue); this.queue = q; }
    this.queue[this.tail++] = (slot << 15) | index;
  }
  private pushDark(slot: number, index: number, level: number): void {
    if (this.darkTail === this.dark.length) {
      const q = new Int32Array(this.darkTail * 2); q.set(this.dark); this.dark = q;
      const l = new Uint8Array(this.darkTail * 2); l.set(this.darkLevel); this.darkLevel = l;
    }
    this.dark[this.darkTail] = (slot << 15) | index; this.darkLevel[this.darkTail++] = level;
  }
  private setLevel(c: Chunk, i: number, level: number): void {
    const ch = this.channel;
    c.light[i] = (c.light[i] & ~(15 << ch)) | (level << ch);
    c.touched |= EDGE[i & 255];
  }
  /** The sky above the world lights the top layer. */
  private skyFromAbove(c: Chunk, i: number): void {
    const fade = FADE[c.blocks[i] & 1023];
    if (fade < 15) { this.setLevel(c, i, 15 - fade); this.push(c.slot, i); }
  }
  private forNear(c: Chunk, i: number, visit: (n: Chunk, index: number, down: boolean) => void): void {
    const x = i & 15, z = (i >> 4) & 15;
    if (i >= 256) visit(c, i - 256, true);
    if (i < TOP_LAYER) visit(c, i + 256, false);
    if (x < 15) visit(c, i + 1, false); else if (c.near[0]?.lit) visit(c.near[0], i - 15, false);
    if (x > 0) visit(c, i - 1, false); else if (c.near[1]?.lit) visit(c.near[1], i + 15, false);
    if (z < 15) visit(c, i + 16, false); else if (c.near[2]?.lit) visit(c.near[2], i - 240, false);
    if (z > 0) visit(c, i - 16, false); else if (c.near[3]?.lit) visit(c.near[3], i + 240, false);
  }

  /** Queues border cells that are brighter than the cell across the chunk border. */
  private joinBorders(c: Chunk): void {
    const ch = this.channel;
    for (let side = 0; side < 4; side++) {
      const n = c.near[side];
      if (!n || !n.lit) continue;
      const mine = side === 0 ? 15 : side === 2 ? 240 : 0, theirs = side === 1 ? 15 : side === 3 ? 240 : 0, step = side < 2 ? 16 : 1;
      for (let k = 0; k < 16; k++) for (let y = 0; y < HEIGHT; y++) {
        const a = (y << 8) | (mine + k * step), b = (y << 8) | (theirs + k * step);
        if (c.light[a] === n.light[b]) continue;
        const la = (c.light[a] >> ch) & 15, lb = (n.light[b] >> ch) & 15;
        if (la > lb + 1) this.push(c.slot, a); else if (lb > la + 1) this.push(n.slot, b);
      }
    }
  }

  private spread(): void {
    const slots = this.store.slots, ch = this.channel;
    for (let head = 0; head < this.tail; head++) {
      const cell = this.queue[head], c = slots[cell >>> 15]!, i = cell & 32767;
      const level = (c.light[i] >> ch) & 15;
      if (level < 2) continue;
      const x = i & 15, z = (i >> 4) & 15;
      if (i >= 256) this.raise(c, i - 256, level, ch === SKY && level === 15);
      if (i < TOP_LAYER) this.raise(c, i + 256, level, false);
      if (x < 15) this.raise(c, i + 1, level, false); else if (c.near[0]?.lit) this.raise(c.near[0], i - 15, level, false);
      if (x > 0) this.raise(c, i - 1, level, false); else if (c.near[1]?.lit) this.raise(c.near[1], i + 15, level, false);
      if (z < 15) this.raise(c, i + 16, level, false); else if (c.near[2]?.lit) this.raise(c.near[2], i - 240, level, false);
      if (z > 0) this.raise(c, i - 16, level, false); else if (c.near[3]?.lit) this.raise(c.near[3], i + 240, level, false);
    }
    this.tail = 0;
  }
  private raise(c: Chunk, i: number, from: number, beam: boolean): void {
    const fade = FADE[c.blocks[i] & 1023];
    if (fade === 15) return;
    const next = beam && fade === 0 ? 15 : from - (fade > 1 ? fade : 1), ch = this.channel, word = c.light[i];
    if (next <= ((word >> ch) & 15)) return;
    c.light[i] = (word & ~(15 << ch)) | (next << ch);
    c.touched |= EDGE[i & 255];
    if (next > 1) this.push(c.slot, i);
  }

  /** Clears light that came from darkened cells; lights from elsewhere are queued to flow back. */
  private darken(relight: number[]): void {
    const slots = this.store.slots, ch = this.channel;
    for (let head = 0; head < this.darkTail; head++) {
      const cell = this.dark[head], level = this.darkLevel[head], c = slots[cell >>> 15]!;
      this.forNear(c, cell & 32767, (n, i, down) => {
        const has = (n.light[i] >> ch) & 15;
        if (has === 0) return;
        if (has < level || (down && ch === SKY && level === 15 && has === 15)) {
          this.setLevel(n, i, 0);
          this.pushDark(n.slot, i, has);
          if (ch !== SKY && ((glowOf(n.blocks[i]) >> ch) & 15) > 0) relight.push((n.slot << 15) | i);
        } else this.push(n.slot, i);
      });
    }
    this.darkTail = 0;
  }
}
