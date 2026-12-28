/**
 * The client's land. Your own digging and building shows at once, but only as a guess: the ledger remembers what the
 * room last said about every guessed cell and settles the difference when the room has played the same tick.
 */
import { CHUNK, type BlockState, type Vec3 } from "../contract";
import type { RayHit, WorldPort, Box, DeepHint } from "../sim/world-port";
import { EditStore, GENERATOR_VERSION, Generator, decodeEdits, encodeEdits, type World, type WorldClient } from "../world";
import type { ToWorld } from "../world/protocol";
import { keyOf, keyX, keyZ } from "../world/chunks";
import type { CellChange } from "./edits";

/** Both the browser's streamed world and the headless one of tests and bots. */
export type NetWorld = WorldClient | World;

interface Guess { x: number; y: number; z: number; truth: BlockState; gone: boolean; made: BlockState; seq: number }
/** Changes in unseen land above this number are handed over as one list, which makes the world thread build everything again. */
const MANY = 2000;
/** How many calls of apply() a cell that went back to its old self is watched for. Pictures settle ten times a second. */
const WATCH = 60;
const indexOf = (x: number, y: number, z: number) => (y << 8) | ((z & 15) << 4) | (x & 15);

export class Ledger implements WorldPort {
  private readonly guesses = new Map<string, Guess>();
  /** Input tick being played, so a guess knows which answer settles it. And the last one that changed the land. */
  seq = 0; changed = 0;
  /** Guesses the room did not agree with, for the interface to show. */
  onRefused: ((x: number, y: number, z: number) => void) | null = null;
  private generator: Generator | null = null;
  /** Cells that just went back to how the land was made. A chunk already on its way here may still show the old change. */
  private readonly watched = new Map<string, { x: number; y: number; z: number; state: BlockState; left: number }>();

  constructor(readonly world: NetWorld) {}
  /** The world keeps its list of edits to itself; net code is the one caller that must correct it. */
  private get edits(): EditStore { return (this.world as unknown as { edits: EditStore }).edits; }
  /** Tells the browser's world thread about a cell the main thread cannot write yet. A headless world has no such thread. */
  private pass(m: ToWorld): void { (this.world as unknown as { send?: (m: ToWorld) => void }).send?.(m); }

  // ---- what the simulation reads ----
  get seed(): number { return this.world.seed; }
  get(x: number, y: number, z: number): BlockState { return this.world.get(x, y, z); }
  light(x: number, y: number, z: number): number { return this.world.light(x, y, z); }
  isLoaded(x: number, z: number): boolean { return this.world.isLoaded(x, z); }
  top(x: number, z: number): number { return this.world.top(x, z); }
  boxesAt(x: number, y: number, z: number): readonly Box[] { return this.world.boxesAt(x, y, z); }
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): RayHit | null { return this.world.raycast(ox, oy, oz, dx, dy, dz, max); }
  regionAt(x: number, z: number, y?: number): string { return this.world.regionAt(x, z, y); }
  /** The hall under the camp, the trails and the landmarks. The guide marks the way with them, and warm air rises where the hall is. */
  get deep(): DeepHint { return this.world.deep; }
  get roads(): readonly (readonly Vec3[])[] { return this.world.roads; }
  get landmarks(): NonNullable<WorldPort["landmarks"]> { return this.world.landmarks; }

  /** A change made here and now by the maker's own hands. */
  setBlock(x: number, y: number, z: number, state: BlockState): boolean {
    const before = this.world.get(x, y, z), cells = this.edits.size;
    if (!this.world.setBlock(x, y, z, state)) return false;
    if (before === state) return true;
    this.changed = this.seq;
    const key = `${x},${y},${z}`, have = this.guesses.get(key);
    if (have) { have.seq = this.seq; have.made = state; }
    // Whether the old block was the generated one no longer matters once it is written back into a loaded chunk.
    else this.guesses.set(key, { x, y, z, truth: before, gone: this.edits.size > cells, made: state, seq: this.seq });
    return true;
  }

  // ---- what the room says ----
  get guessing(): number { return this.guesses.size; }

  apply(cells: readonly CellChange[]): void {
    const far: CellChange[] = [];
    for (const c of cells) {
      const key = `${c.x},${c.y},${c.z}`, g = this.guesses.get(key);
      this.watched.delete(key);
      if (g) { g.truth = c.state; g.gone = c.gone; continue; }
      if (!this.world.setBlock(c.x, c.y, c.z, c.state)) far.push(c); else if (c.gone) this.forget(c);
      if (c.gone) this.watched.set(key, { x: c.x, y: c.y, z: c.z, state: c.state, left: WATCH });
    }
    this.writeFar(far);
  }
  /** Puts right what a chunk that was under way when a change was taken back brought with it. */
  private watch(): void {
    for (const [key, c] of this.watched) {
      if (this.world.isLoaded(c.x, c.z) && !this.guesses.has(key)) {
        const now = this.world.get(c.x, c.y, c.z);
        // The list of edits is right already; only the block is not. So the note that writing it leaves goes again.
        if (now !== c.state && !this.listed(c) && this.world.setBlock(c.x, c.y, c.z, c.state)) this.edits.record(keyOf(c.x >> 4, c.z >> 4), indexOf(c.x, c.y, c.z), 0, now);
      }
      if (--c.left <= 0) this.watched.delete(key);
    }
  }
  private listed(c: { x: number; y: number; z: number }): boolean {
    const at = indexOf(c.x, c.y, c.z);
    for (const [index] of this.edits.in(keyOf(c.x >> 4, c.z >> 4))) if (index === at) return true;
    return false;
  }
  /** The room has played every input up to `seq`: guesses that old are either true by now or wrong. */
  settle(seq: number): void {
    if (this.watched.size) this.watch();
    if (!this.guesses.size) return;
    const wrong: CellChange[] = [];
    for (const [key, g] of this.guesses) {
      if (g.seq > seq) continue;
      this.guesses.delete(key);
      if (this.world.get(g.x, g.y, g.z) === g.truth && this.world.isLoaded(g.x, g.z)) { if (g.gone) this.forget({ x: g.x, y: g.y, z: g.z, state: g.truth }); continue; }
      if (g.truth !== g.made) this.onRefused?.(g.x, g.y, g.z);
      wrong.push({ x: g.x, y: g.y, z: g.z, state: g.truth, gone: g.gone });
    }
    this.apply(wrong);
  }
  /** Drops every guess, for a connection that starts over. */
  undo(): void { this.settle(Infinity); }

  /**
   * Changes in chunks that are not loaded wait in the list of edits. A cell that went back to how the land was made has
   * to leave that list again, or two clients with the same land would count different edits.
   */
  private writeFar(cells: readonly CellChange[]): void {
    if (cells.length > MANY) {
      const list = new EditStore();
      for (const c of cells) list.addUnseen(keyOf(c.x >> 4, c.z >> 4), indexOf(c.x, c.y, c.z), c.state);
      this.world.importEdits(encodeEdits(list, this.world.seed, GENERATOR_VERSION));
    } else for (const c of cells) {
      this.edits.addUnseen(keyOf(c.x >> 4, c.z >> 4), indexOf(c.x, c.y, c.z), c.state);
      this.pass({ t: "edit", x: c.x, y: c.y, z: c.z, state: c.state });
    }
    for (const c of cells) if (c.gone) this.forget(c);
  }
  /**
   * Takes a cell that is again as the land was made off the list of edits. The list may not know how it was made: a change that came while
   * the chunk was on its way here is newer than the chunk, and the chunk does not say what the change replaced.
   */
  private forget(c: { x: number; y: number; z: number; state: BlockState }): void {
    const key = keyOf(c.x >> 4, c.z >> 4), index = indexOf(c.x, c.y, c.z);
    this.edits.learn(key, new Uint16Array([index, c.state]));
    this.edits.record(key, index, c.state, c.state);
  }

  /**
   * Makes this land equal to the room's complete list of edits, whatever it held before. After a break the two lists are almost the same, so only what
   * differs is touched. How the land was made matters only for cells that are changed here and not there; finding that out may mean making a chunk.
   */
  replace(bytes: Uint8Array): void {
    this.guesses.clear();
    const want = new Map<number, Map<number, BlockState>>(), change: CellChange[] = [];
    for (const e of decodeEdits(bytes).cells) {
      const key = keyOf(e.cx, e.cz), cells = want.get(key);
      if (cells) cells.set(e.index, e.state); else want.set(key, new Map([[e.index, e.state]]));
    }
    for (const key of new Set(this.edits.list().map((e) => keyOf(e.cx, e.cz)))) {
      const cells = want.get(key), x0 = keyX(key) * CHUNK, z0 = keyZ(key) * CHUNK, here = this.world.isLoaded(x0, z0), extra: number[] = [];
      for (const [index, state] of this.edits.in(key)) {
        const there = cells?.get(index);
        if (there === undefined) extra.push(index);
        // A loaded chunk is looked at as well: this also mends land that has gone wrong.
        else if (there === state && (!here || this.world.get(x0 + (index & 15), index >> 8, z0 + ((index >> 4) & 15)) === state)) cells!.delete(index);
      }
      if (extra.length) for (const [index, state] of this.made(key, extra)) change.push({ x: x0 + (index & 15), y: index >> 8, z: z0 + ((index >> 4) & 15), state, gone: true });
    }
    for (const [key, cells] of want) for (const [index, state] of cells) change.push({ x: keyX(key) * CHUNK + (index & 15), y: index >> 8, z: keyZ(key) * CHUNK + ((index >> 4) & 15), state, gone: false });
    this.apply(change);
  }
  /** How these edited cells of one chunk were made. A chunk never seen is generated once to find out. */
  private made(key: number, cells: readonly number[]): Map<number, BlockState> {
    const pairs = this.edits.origins(key), known = new Map<number, BlockState>(), out = new Map<number, BlockState>();
    for (let i = 0; i < pairs.length; i += 2) known.set(pairs[i], pairs[i + 1]);
    let blocks: Uint16Array | null = null;
    for (const index of cells) {
      const state = known.get(index)!;
      out.set(index, state !== 0xffff ? state : (blocks ??= (this.generator ??= new Generator(this.world.seed)).chunk(keyX(key), keyZ(key)))[index]);
    }
    return out;
  }
}
