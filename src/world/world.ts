/**
 * The whole world on one thread: blocks, edits, light and meshes. Used directly by Node tests and a game server, and
 * inside the worker by the streamer. Everything is synchronous.
 */
import { CHUNK, HEIGHT, REGION, type BlockState, type Vec3, type WorldView } from "../contract";
import { CELLS, Chunk, ChunkStore, keyOf, topsOf } from "./chunks";
import { EditStore, cellsFor, encodeEdits, toBase64 } from "./edits";
import { GENERATOR_VERSION, Generator } from "./gen/generator";
import type { Landmark, WaylampSite } from "./gen/layout";
import type { DeepSite } from "./gen/well";
import type { RegionKey } from "./gen/regions";
import { Hash64 } from "./hash";
import { LightEngine } from "./light";
import { Mesher, type WorldRegionMesh } from "./mesher";
import { raycast, type RayHit, type RayOptions } from "./raycast";
import { collisionBoxes, linksAt, type Box } from "./shapes";

/** Hash of a world's identity: seed, generator and every edit that still differs from the generated land. */
export function worldHash(seed: number, edits: EditStore): string {
  const h = new Hash64().add(seed).add(GENERATOR_VERSION);
  edits.hashInto(h);
  return h.toString();
}

export class World implements WorldView {
  readonly generator: Generator;
  readonly seed: number;
  readonly store = new ChunkStore();
  readonly edits = new EditStore();
  private readonly lights = new LightEngine(this.store);
  private readonly mesher = new Mesher();
  /** Whether region meshes tell where the corners of the land go when it is seen as one body (body.ts). */
  bent = true;
  private version = 0;
  /** Milliseconds spent and jobs done, for budgets and tests. */
  readonly cost = { generate: 0, light: 0, mesh: 0, chunks: 0, regions: 0 };

  constructor(seed: number | string) {
    this.generator = new Generator(seed);
    this.seed = this.generator.seed;
  }
  get spawn(): Vec3 { return this.generator.layout.spawn; }
  get waylamps(): readonly WaylampSite[] { return this.generator.layout.waylamps; }
  get landmarks(): readonly Landmark[] { return this.generator.layout.home; }
  /** The mountain of the first view. The sky keeps a window open over it. */
  get peak(): { readonly x: number; readonly z: number } { return this.generator.layout.peak; }
  /** The hall under the camp, and the lamp spots along the four trails. */
  get deep(): DeepSite { return this.generator.layout.deep; }
  get roads(): readonly (readonly Vec3[])[] { return this.generator.layout.roads; }
  /** Region of a column, or "caves" when `y` is given and lies deep underground. */
  regionAt(x: number, z: number, y = 127): RegionKey { return this.generator.regionAt(x, y, z); }

  // ---- WorldView. Coordinates may be fractional; the cell that holds the point is used. ----
  get = (x: number, y: number, z: number): BlockState => this.store.get(Math.floor(x), Math.floor(y), Math.floor(z));
  light(x: number, y: number, z: number): number { return this.store.light(Math.floor(x), Math.floor(y), Math.floor(z)); }
  isLoaded(x: number, z: number): boolean { return this.store.has(Math.floor(x), Math.floor(z)); }
  top(x: number, z: number): number { return this.store.top(Math.floor(x), Math.floor(z)); }

  /** Generates and lights one chunk if it is missing. */
  loadChunk(cx: number, cz: number): Chunk {
    const old = this.store.at(cx, cz);
    if (old) return old;
    const t0 = now();
    const blocks = this.generator.chunk(cx, cz);
    this.edits.apply(keyOf(cx, cz), blocks);
    const c = new Chunk(cx, cz, blocks, new Uint16Array(CELLS), topsOf(blocks));
    const t1 = now();
    this.store.add(c);
    this.lights.addChunk(c);
    this.cost.generate += t1 - t0; this.cost.light += now() - t1; this.cost.chunks++;
    return c;
  }
  /** Loads every chunk within `radius` chunks of a block position. */
  load(x: number, z: number, radius: number): void {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
    for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) this.loadChunk(cx + dx, cz + dz);
  }
  unloadChunk(cx: number, cz: number): boolean { return this.store.remove(cx, cz); }

  /** Changes one cell. Returns false when the cell cannot be written: outside the world or not loaded. */
  setBlock(x: number, y: number, z: number, state: BlockState): boolean {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    const c = y >= 0 && y < HEIGHT ? this.store.at(x >> 4, z >> 4) : null;
    if (!c) return false;
    const index = (y << 8) | ((z & 15) << 4) | (x & 15), before = c.blocks[index];
    state &= 0xffff;
    if (before === state) return true;
    this.store.write(c, index, state);
    this.edits.record(keyOf(c.cx, c.cz), index, before, state);
    this.lights.change(c, index, before, state);
    return true;
  }

  /** Builds the mesh of one 32 x 32 region, loading the chunks it needs. */
  meshRegion(rx: number, rz: number): WorldRegionMesh {
    for (let cz = -1; cz <= REGION; cz++) for (let cx = -1; cx <= REGION; cx++) this.loadChunk(rx * REGION + cx, rz * REGION + cz);
    const t = now(), mesh = this.mesher.build(this.store, rx, rz, ++this.version, this.edits, this.bent);
    this.cost.mesh += now() - t; this.cost.regions++;
    return mesh;
  }

  /** Collision boxes of a cell in metres relative to its low corner. The list is shared: do not change it. */
  boxesAt(x: number, y: number, z: number): readonly Box[] {
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    const s = this.store.get(x, y, z);
    return s === 0 ? NO_BOXES : collisionBoxes(s, linksAt(this.get, x, y, z, s));
  }
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDistance: number, options?: RayOptions): RayHit | null {
    return raycast(this.get, ox, oy, oz, dx, dy, dz, maxDistance, options);
  }

  hash(): string { return worldHash(this.seed, this.edits); }
  /** Hash of the actual blocks and light in a square of chunks around a position, for determinism tests. */
  contentHash(x: number, z: number, radius: number): string {
    this.load(x, z, radius + 1);                     // light needs the ring outside to be final
    const h = new Hash64(), cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
    for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) {
      const c = this.loadChunk(cx + dx, cz + dz);
      h.addAll(c.blocks).addAll(c.light);
    }
    return h.toString();
  }

  exportEdits(): Uint8Array { return encodeEdits(this.edits, this.seed, GENERATOR_VERSION); }
  exportEditsText(): string { return toBase64(this.exportEdits()); }
  /** Adds saved edits to this world. Throws if the data is damaged or belongs to another seed or another land. Returns the cell count. */
  importEdits(data: Uint8Array | string): number {
    const cells = cellsFor(data, this.seed, GENERATOR_VERSION);
    for (const e of cells) {
      const c = this.store.at(e.cx, e.cz);
      if (c) this.setBlock(e.cx * CHUNK + (e.index & 15), e.index >> 8, e.cz * CHUNK + ((e.index >> 4) & 15), e.state);
      else this.edits.addUnseen(keyOf(e.cx, e.cz), e.index, e.state);
    }
    return cells.length;
  }
}
export const NO_BOXES: readonly Box[] = Object.freeze([]);
const now = (): number => performance.now();
