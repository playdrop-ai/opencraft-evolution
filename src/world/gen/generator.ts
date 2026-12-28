/**
 * Turns a seed into blocks, one 16 x 16 x 128 column of world at a time. Every chunk is computed from the seed alone:
 * no chunk reads another one's finished blocks, so streaming order can never change the world.
 *
 * In order: the bare land (terrain.ts), the Well, what people built, trees, what lies
 * about between them (strewn.ts), and what grows on the ground (cover.ts).
 */
import { CHUNK, HEIGHT } from "../../contract";
import { BLOCK } from "../../content/blocks";
import { Canvas } from "./canvas";
import { growCover, snowOver } from "./cover";
import { Layout, newColumn } from "./layout";
import { mend } from "./mend";
import { buildPlace } from "./places";
import { CAVES, REGION_KEYS, type RegionKey } from "./regions";
import { strew } from "./strewn";
import { LAVA_LEVEL, makeTerrain, type Terrain } from "./terrain";
import { buildCamp, buildTower, flagTrail, treadTrail } from "./towers";
import { growTree, treesIn, type Ground } from "./trees";
import { WELL_REACH, buildWell } from "./well";

/** Raise this whenever the same seed would build a different world, so old saves can be recognised. */
export const GENERATOR_VERSION = 4;
export { LAVA_LEVEL };
/** Bare chunks kept for their neighbours: about two rounds of streaming, 64 KB each. A mended one is mostly the same object. */
const KEPT = 220;
/** This far under the ground, or under the sea, it is the caves and no longer the land above. */
const DEEP = 34, UNDER = 14;

function keep(store: Map<number, Terrain>, cx: number, cz: number, make: () => Terrain): Terrain {
  const key = (cx + 32768) * 65536 + cz + 32768, hit = store.get(key);
  if (hit) return hit;
  const made = make();
  // The one asked for first goes first: streaming moves outward and rarely comes back.
  if (store.size >= KEPT) store.delete(store.keys().next().value!);
  store.set(key, made);
  return made;
}

export class Generator {
  readonly seed: number;
  readonly layout: Layout;
  private readonly bare = new Map<number, Terrain>();
  private readonly kept = new Map<number, Terrain>();
  private readonly column = newColumn();
  /** Built anew for every question about the ground. Read it before asking again. */
  private readonly ground = { top: 0, block: 0, region: 0, woods: 0, cold: 0 };

  constructor(seed: number | string) {
    this.layout = new Layout(seed);
    this.seed = this.layout.seed;
  }

  /** Region of a column, or "caves" when `y` lies deep underground. */
  regionAt(x: number, y: number, z: number): RegionKey {
    const c = this.layout.column(Math.floor(x) + 0.5, Math.floor(z) + 0.5, this.column);
    return REGION_KEYS[y < DEEP && y < c.height - UNDER ? CAVES : c.region];
  }

  /** The bare land of a chunk. Neighbours ask for it too, to know where a tree that reaches over stands. */
  terrain(cx: number, cz: number): Terrain {
    return keep(this.kept, cx, cz, () => {
      const around: Terrain[] = [];
      for (let z = cz - 1; z <= cz + 1; z++) for (let x = cx - 1; x <= cx + 1; x++) around.push(keep(this.bare, x, z, () => makeTerrain(this.layout, x, z)));
      return mend(around);
    });
  }
  private readonly groundAt = (x: number, z: number): Ground => {
    const t = this.terrain(x >> 4, z >> 4), n = ((z & 15) << 4) | (x & 15), g = this.ground;
    g.top = t.tops[n]; g.block = t.blocks[(g.top << 8) | n]; g.region = t.region[n]; g.woods = t.woods[n]; g.cold = t.cold[n];
    return g;
  };
  private readonly topAt = (x: number, z: number): number => this.terrain(x >> 4, z >> 4).tops[((z & 15) << 4) | (x & 15)];
  private readonly isWater = (x: number, y: number, z: number): boolean => this.terrain(x >> 4, z >> 4).blocks[(y << 8) | ((z & 15) << 4) | (x & 15)] === BLOCK.water;

  /** Blocks of one chunk, indexed by cellIndex. */
  chunk(cx: number, cz: number): Uint16Array<ArrayBuffer> {
    const { layout } = this, land = this.terrain(cx, cz), blocks = land.blocks.slice() as Uint16Array<ArrayBuffer>, x0 = cx * CHUNK, z0 = cz * CHUNK, c = new Canvas(blocks, x0, z0);
    if (Math.abs(x0 + 8) < WELL_REACH + 8 && Math.abs(z0 + 8) < WELL_REACH + 8) buildWell(c, layout.deep);
    this.trails(c, land);
    if (Math.abs(x0 + 8) < 16 && Math.abs(z0 + 8) < 16) buildCamp(c, layout);
    for (const w of layout.waylamps) if (Math.abs(w.x - x0 - 8) < 20 && Math.abs(w.z - z0 - 8) < 20) buildTower(c, w);
    for (const l of layout.landmarksIn(x0 - 10, z0 - 10, CHUNK + 20)) buildPlace(c, l);
    for (const t of treesIn(layout, this.groundAt, x0, z0, CHUNK)) growTree(c, t);
    strew(c, layout, this.groundAt);
    growCover(c, layout, land, this.groundAt, this.isWater);
    snowOver(c, layout, land);
    return blocks;
  }
  private trails(c: Canvas, land: Terrain): void {
    const { layout } = this, near = layout.near(c.x0 >> 4, c.z0 >> 4);
    if (!near.points.length) return;
    for (let n = 0; n < 256; n++) {
      const x = c.x0 + (n & 15), z = c.z0 + (n >> 4), at = layout.trailAt(x, z);
      if (at) treadTrail(c, x, z, at, land.tops[n], this.seed);
    }
    for (const t of layout.trails) flagTrail(c, t, this.topAt);
  }

  /** Highest cell of a column that is not air, from the finished chunk. For tools and tests; the game asks the world. */
  topOf(blocks: Uint16Array, x: number, z: number): number {
    for (let y = HEIGHT - 1; y >= 0; y--) if (blocks[(y << 8) | ((z & 15) << 4) | (x & 15)] !== 0) return y;
    return -1;
  }
}
