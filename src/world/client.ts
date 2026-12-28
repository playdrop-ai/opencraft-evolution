/**
 * The world as the main thread sees it: instant reads for physics and aiming, edits that show at once, and region meshes
 * that arrive from the worker. Without a worker the same streamer runs here in small slices.
 */
import { CHUNK, HEIGHT, type BlockState, type Vec3, type WorldView } from "../contract";
import { Chunk, ChunkStore, keyOf } from "./chunks";
import { EditStore, cellsFor, encodeEdits, fromBase64, toBase64 } from "./edits";
import { GENERATOR_VERSION, Generator } from "./gen/generator";
import type { Landmark, WaylampSite } from "./gen/layout";
import type { DeepSite } from "./gen/well";
import type { RegionKey } from "./gen/regions";
import type { WorldRegionMesh } from "./mesher";
import type { FromWorld, ToWorld, WorldCost } from "./protocol";
import { raycast, type RayHit, type RayOptions } from "./raycast";
import { collisionBoxes, linksAt, type Box } from "./shapes";
import { Streamer } from "./streamer";
import { NO_BOXES, worldHash } from "./world";

const createWorldWorker = () => new Worker(new URL("./world.worker.ts", import.meta.url), { type: "module" });

/** The first worker can load alongside the renderer. It has no world or messages until a client takes it. */
export function prepareWorldWorker(make = createWorldWorker) {
  let first: Worker | undefined;
  const dispose = () => { first?.terminate(); first = undefined; };
  try {
    first = make();
    first.onerror = dispose;
  } catch { return undefined; } // The client already handles hosts without workers.
  return {
    dispose,
    take(): Worker {
      if (!first) return make();
      const worker = first;
      first = undefined;
      worker.onerror = null;
      return worker;
    },
  };
}

export interface WorldClientOptions {
  /** Saved edits from exportEdits() or exportEditsText(). */
  edits?: Uint8Array | string | null;
  /** false forces the same-thread path. A function supplies the worker, for tests and unusual hosts. */
  worker?: boolean | (() => Worker);
  /** Milliseconds per slice of same-thread work. */
  slice?: number;
}
type RegionListener = (mesh: WorldRegionMesh) => void;
type GoneListener = (rx: number, rz: number) => void;

export class WorldClient implements WorldView {
  readonly seed: number;
  /** Set when the worker could not be used, with the reason. */
  fallback: string | null = null;
  readonly progress = { done: 0, total: 0 };
  /** Work done by the world thread so far. */
  cost: WorldCost = { generate: 0, light: 0, mesh: 0, chunks: 0, regions: 0 };

  private readonly generator: Generator;
  private readonly store = new ChunkStore();
  private readonly edits = new EditStore();
  private worker: Worker | null = null;
  private local: Streamer | null = null;
  private readonly slice: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private focus: Extract<ToWorld, { t: "focus" }> | null = null;
  private readonly regionListeners = new Set<RegionListener>();
  private readonly goneListeners = new Set<GoneListener>();
  private waiting: { x: number; z: number; radius: number; done: () => void }[] = [];
  private closed = false;
  private bent = true;

  constructor(seed: number | string, options: WorldClientOptions = {}) {
    this.generator = new Generator(seed);
    this.seed = this.generator.seed;
    this.slice = options.slice ?? 4;
    if (options.edits) this.readEdits(typeof options.edits === "string" ? fromBase64(options.edits) : options.edits);
    if (options.worker === false) this.goLocal("same thread requested");
    else this.startWorker(typeof options.worker === "function" ? options.worker : null);
  }

  get spawn(): Vec3 { return this.generator.layout.spawn; }
  /** Unit direction of a good first view from spawn. */
  get look(): { x: number; z: number } { return this.generator.layout.look; }
  get waylamps(): readonly WaylampSite[] { return this.generator.layout.waylamps; }
  /** Landmarks close to spawn. */
  get landmarks(): readonly Landmark[] { return this.generator.layout.home; }
  get peak(): { readonly x: number; readonly z: number } { return this.generator.layout.peak; }
  /** The hall under the camp, and the lamp spots along the four trails. */
  get deep(): DeepSite { return this.generator.layout.deep; }
  get roads(): readonly (readonly Vec3[])[] { return this.generator.layout.roads; }
  /** Region of a column, or "caves" when `y` is given and lies deep underground. */
  regionAt(x: number, z: number, y = 127): RegionKey { return this.generator.regionAt(x, y, z); }

  // ---- WorldView. Coordinates may be fractional. ----
  get = (x: number, y: number, z: number): BlockState => this.store.get(Math.floor(x), Math.floor(y), Math.floor(z));
  light(x: number, y: number, z: number): number { return this.store.light(Math.floor(x), Math.floor(y), Math.floor(z)); }
  /** False until the column's blocks have arrived; hold a body still there instead of letting it fall. */
  isLoaded(x: number, z: number): boolean { return this.store.has(Math.floor(x), Math.floor(z)); }
  top(x: number, z: number): number { return this.store.top(Math.floor(x), Math.floor(z)); }

  /** Collision boxes of a cell in metres relative to its low corner. The list is shared: do not change it. */
  boxesAt(x: number, y: number, z: number): readonly Box[] {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    const s = this.store.get(x, y, z);
    return s === 0 ? NO_BOXES : collisionBoxes(s, linksAt(this.get, x, y, z, s));
  }
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDistance: number, options?: RayOptions): RayHit | null {
    return raycast(this.get, ox, oy, oz, dx, dy, dz, maxDistance, options);
  }

  /**
   * Changes one cell. Reads see it at once; light and meshes follow from the world thread within a few milliseconds.
   * Returns false when the cell cannot be written: outside the world or not loaded.
   */
  setBlock(x: number, y: number, z: number, state: BlockState): boolean {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    const c = y >= 0 && y < HEIGHT ? this.store.at(x >> 4, z >> 4) : null;
    if (!c) return false;
    const index = (y << 8) | ((z & 15) << 4) | (x & 15), before = c.blocks[index];
    state &= 0xffff;
    if (before === state) return true;
    this.store.write(c, index, state);
    this.edits.record(keyOf(c.cx, c.cz), index, before, state);
    this.send({ t: "edit", x, y, z, state });
    return true;
  }

  /**
   * Streams regions within `radius` blocks of a point. Call it every frame if you like: it only acts after the point has
   * moved 4 blocks or the radius changed. `ahead` is the unit direction of travel or view and loads that side first.
   */
  stream(x: number, z: number, radius: number, ahead?: { x: number; z: number }): void {
    const f = this.focus;
    if (f && f.radius === radius && Math.abs(f.x - x) < 4 && Math.abs(f.z - z) < 4) return;
    this.focus = { t: "focus", x, z, radius, keep: radius + 24, dx: ahead?.x ?? 0, dz: ahead?.z ?? 0 };
    this.send(this.focus);
  }
  /**
   * Whether the land is also worked out as one body, which only the Real look draws and which makes a new region a good
   * quarter dearer. It is unless told otherwise. Regions built without it are made anew as soon as it is asked for. Call it every frame if you like.
   */
  bend(on: boolean): void { if (on === this.bent) return; this.bent = on; this.send({ t: "form", bent: on }); }
  /** Resolves once every column within `radius` blocks of the point has arrived. The point must be inside the stream. */
  ready(x: number, z: number, radius: number): Promise<void> {
    if (this.covers(x, z, radius)) return Promise.resolve();
    return new Promise((done) => this.waiting.push({ x, z, radius, done }));
  }
  private covers(x: number, z: number, radius: number): boolean {
    for (let cz = Math.floor((z - radius) / CHUNK); cz * CHUNK <= z + radius; cz++) for (let cx = Math.floor((x - radius) / CHUNK); cx * CHUNK <= x + radius; cx++) {
      if (!this.store.at(cx, cz)) return false;
    }
    return true;
  }

  /** New or rebuilt meshes. The arrays belong to the listener. Returns a function that stops listening. */
  onRegion(listener: RegionListener): () => void { this.regionListeners.add(listener); return () => this.regionListeners.delete(listener); }
  onRegionGone(listener: GoneListener): () => void { this.goneListeners.add(listener); return () => this.goneListeners.delete(listener); }

  /** Same on every client with the same seed and the same edits, whatever is loaded and whichever style is drawn. */
  hash(): string { return worldHash(this.seed, this.edits); }
  get editCount(): number { return this.edits.size; }
  exportEdits(): Uint8Array { return encodeEdits(this.edits, this.seed, GENERATOR_VERSION); }
  /** The same data as base64 text for JSON saves. */
  exportEditsText(): string { return toBase64(this.exportEdits()); }
  forPlaced(id: number, visit: (x: number, y: number, z: number, state: BlockState) => void): void { this.edits.forPlaced(id, visit); }
  /** Adds edits to a running world, for example when joining a friend. Throws on damaged data, another seed or another land. */
  importEdits(data: Uint8Array | string): number {
    const bytes = typeof data === "string" ? fromBase64(data) : data;
    const n = this.readEdits(bytes);
    this.send({ t: "import", edits: bytes.slice() });
    return n;
  }
  private readEdits(bytes: Uint8Array): number {
    const cells = cellsFor(bytes, this.seed, GENERATOR_VERSION);
    for (const e of cells) {
      const c = this.store.at(e.cx, e.cz), key = keyOf(e.cx, e.cz);
      if (!c) { this.edits.addUnseen(key, e.index, e.state); continue; }
      const before = c.blocks[e.index];
      if (before !== e.state) { this.store.write(c, e.index, e.state); this.edits.record(key, e.index, before, e.state); }
    }
    return cells.length;
  }

  dispose(): void {
    this.closed = true;
    this.worker?.terminate();
    this.worker = null; this.local = null;
    if (this.timer !== null) clearTimeout(this.timer);
  }

  // ---- world thread ---------------------------------------------------------------------------------------------

  private startWorker(make: (() => Worker) | null): void {
    try {
      if (!make && typeof Worker === "undefined") throw new Error("this browser has no workers");
      const w = (make ?? createWorldWorker)();
      this.worker = w;
      w.onmessage = (e: MessageEvent<FromWorld>) => this.receive(e.data);
      // A worker that fails to load or crashes is replaced on the spot; the edits here are complete.
      w.onerror = (e) => { if (this.worker === w) { w.terminate(); this.worker = null; this.goLocal(e.message || "the worker stopped"); } };
      w.postMessage(this.startMessage());
    } catch (error) {
      this.worker = null;
      this.goLocal(error instanceof Error ? error.message : String(error));
    }
  }
  private startMessage(): ToWorld {
    return { t: "start", seed: this.seed, edits: this.edits.size > 0 ? this.exportEdits() : null };
  }
  private goLocal(reason: string): void {
    if (this.closed) return;
    this.fallback = reason;
    this.local = new Streamer((m) => this.receive(m));
    this.local.handle({ t: "form", bent: this.bent });
    this.local.handle(this.startMessage());
    if (this.focus) this.local.handle(this.focus);
    this.schedule();
  }
  private send(m: ToWorld): void {
    if (this.closed) return;
    if (this.worker) this.worker.postMessage(m);
    else if (this.local) { this.local.handle(m); this.schedule(); }
  }
  private schedule(): void {
    if (this.timer !== null || !this.local) return;
    this.timer = setTimeout(() => { this.timer = null; if (this.work(this.slice)) this.schedule(); }, 0);
  }
  /** Same-thread work for up to `ms`. Runs by itself; call it only to finish loading faster. Returns true if more is left. */
  work(ms: number): boolean {
    if (!this.local) return false;
    const end = performance.now() + ms;
    do { if (!this.local.step()) return false; } while (performance.now() < end);
    return true;
  }

  private receive(m: FromWorld): void {
    if (this.closed) return;
    switch (m.t) {
      case "chunk": {
        const key = keyOf(m.cx, m.cz);
        this.edits.learn(key, m.origins);
        const c = new Chunk(m.cx, m.cz, m.blocks, m.light, m.tops);
        this.store.add(c);
        // An edit it was built with that is no longer on the list was taken back meanwhile. Whoever digs or builds there next would take it for the land itself.
        for (let i = 0; i < m.origins.length; i += 2) if (!this.edits.has(key, m.origins[i])) this.store.write(c, m.origins[i], m.origins[i + 1]);
        // Edits made while this copy was on its way are newer than it.
        for (const [index, state] of this.edits.in(key)) if (c.blocks[index] !== state) this.store.write(c, index, state);
        if (this.waiting.length) this.waiting = this.waiting.filter((w) => !this.covers(w.x, w.z, w.radius) || (w.done(), false));
        break;
      }
      case "light": { const c = this.store.at(m.cx, m.cz); if (c) c.light = m.light; break; }
      case "drop": this.store.remove(m.cx, m.cz); break;
      case "region": for (const l of this.regionListeners) l(m.mesh); break;
      case "gone": for (const l of this.goneListeners) l(m.rx, m.rz); break;
      case "progress": this.progress.done = m.done; this.progress.total = m.total; this.cost = m.cost; break;
    }
  }
}
