/**
 * A small hand-made world for building and testing styles without the world module: a meadow with a lake, a wood, a hill
 * with a cave, a desert, snow, a house, and a shelf with one of every block. With `only` the whole land is one block, to
 * see how a material carries over a hillside. Not used by the game.
 */
import { CHUNK, HEIGHT, REGION, SEA, makeState, packLight, type BlockState, type RegionMesh, type WorldView } from "../../../contract";
import { BLOCK, BLOCKS, blockDef } from "../../../content/blocks";
import { CELLS, Chunk, ChunkStore, topsOf } from "../../../world/chunks";
import { Mesher } from "../../../world/mesher";

const SIZE = REGION * CHUNK;

export class SyntheticWorld implements WorldView {
  readonly seed: number;
  readonly span: number;
  private cells: Uint16Array; private lights: Uint16Array;
  private readonly mesher = new Mesher();

  /** `regions` regions along each side, an even number, centred on the origin. `only`: all of one block. `plan` lays another land than the usual chart. */
  constructor(seed = 7, readonly regions = 6, private readonly only: string | null = null, plan?: (world: SyntheticWorld) => void) {
    this.seed = seed;
    this.span = regions * SIZE;
    this.cells = new Uint16Array(this.span * this.span * HEIGHT);
    this.lights = new Uint16Array(this.cells.length);
    if (plan) plan(this); else this.build();
    this.flood();
  }

  private at(x: number, y: number, z: number): number { const h = this.span / 2; return (y * this.span + (z + h)) * this.span + (x + h); }
  private inside(x: number, y: number, z: number): boolean { const h = this.span / 2; return x >= -h && x < h && z >= -h && z < h && y >= 0 && y < HEIGHT; }
  get(x: number, y: number, z: number): BlockState { return this.inside(x, y, z) ? this.cells[this.at(x, y, z)] : 0; }
  light(x: number, y: number, z: number): number { return this.inside(x, y, z) ? this.lights[this.at(x, y, z)] : 0xf000; }
  isLoaded(x: number, z: number): boolean { return this.inside(x, 0, z); }
  top(x: number, z: number): number { for (let y = HEIGHT - 1; y > 0; y--) if (this.get(x, y, z)) return y; return 0; }
  set(x: number, y: number, z: number, key: string | number, variant = 0): void {
    if (!this.inside(x, y, z)) return;
    const id = typeof key === "string" ? BLOCK[key] : key;
    if (!Number.isInteger(id) || !BLOCKS[id]) throw new Error(`Unknown block in rendering test world: ${key}`);
    this.cells[this.at(x, y, z)] = makeState(id, variant);
  }

  private hash(x: number, z: number, salt = 0): number {
    let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(this.seed + salt, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  private noise(x: number, z: number, cell: number, salt = 0): number {
    const gx = Math.floor(x / cell), gz = Math.floor(z / cell), fx = x / cell - gx, fz = z / cell - gz;
    const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz), h = (i: number, j: number) => this.hash(gx + i, gz + j, salt);
    return (h(0, 0) * (1 - sx) + h(1, 0) * sx) * (1 - sz) + (h(0, 1) * (1 - sx) + h(1, 1) * sx) * sz;
  }

  /** Where the land lies high: rolling meadow, a mountain in the north-east, dunes in the south-east. */
  private height(x: number, z: number): number {
    const soft = this.noise(x, z, 38) * 9 + this.noise(x, z, 15, 5) * 3, near = (cx: number, cz: number, r: number) => { const k = Math.max(0, 1 - Math.hypot(x - cx, z - cz) / r); return k * k * (3 - 2 * k); };
    const lake = near(-16, 34, 24) * 14, hill = near(56, -50, 44) * 34 * (0.75 + this.noise(x, z, 12, 9) * 0.5), camp = near(8, 0, 22);
    return Math.floor((SEA + 1 + soft - lake + hill) * (1 - camp) + (SEA + 5) * camp);
  }
  private build(): void {
    const h = this.span / 2;
    for (let z = -h; z < h; z++) for (let x = -h; x < h; x++) {
      const top = this.only ? Math.floor(SEA + 2 + this.noise(x, z, 46) * 30 + this.noise(x, z, 17, 5) * 8) : this.height(x, z);
      if (this.only) { const d = blockDef(BLOCK[this.only]); for (let y = 0; y <= top; y++) this.set(x, y, z, d.shape === "cube" ? this.only : "dirt"); if (d.shape !== "cube" && this.hash(x, z, 3) < 0.5) this.set(x, top + 1, z, this.only); continue; }
      const edge = this.noise(x, z, 11, 8) * 8, desert = x > 34 + edge && z > 14 + edge, snow = x < -44 - edge && z > 20 + edge, wood = x < -18 - edge && z < -14 - edge, mountain = Math.hypot(x - 56, z + 50) < 40;
      for (let y = 0; y <= top; y++) {
        const deep = top - y;
        let key = deep > 3 ? "stone" : "dirt";
        if (y < 14) key = "dark_stone";
        if (key === "stone" && this.noise(x + y, z - y, 13, 31) > 0.78) key = ["granite", "diorite", "andesite", "limestone"][Math.floor(this.noise(x, z, 40, 4) * 4)];
        if (desert) key = deep > 6 ? "stone" : deep > 2 ? "sandstone" : "sand";
        else if (top <= SEA + 1) key = deep > 3 ? "stone" : top < SEA - 4 ? (this.noise(x, z, 7, 3) > 0.6 ? "clay" : "gravel") : "sand";
        else if (mountain && top > SEA + 20) key = top > SEA + 34 && deep === 0 ? "snow_block" : "stone";
        else if (deep === 0) key = snow ? "snowy_grass" : wood && this.noise(x, z, 6, 12) > 0.62 ? "forest_floor" : "grass_block";
        if (key === "stone" || key === "dark_stone") { const vein = this.noise(x + y * 3, z - y * 2, 4, 11); if (vein > 0.9) key = ["coal_ore", "iron_ore", "copper_ore", "gold_ore", "diamond_ore"][Math.floor(this.hash(x >> 3, z >> 3, y >> 3) * 5)]; }
        this.set(x, y, z, y === 0 ? "bedrock" : key);
      }
      for (let y = top + 1; y < SEA; y++) this.set(x, y, z, "water");
      if (top < SEA && this.hash(x, z, 90) < 0.02 && top > SEA - 4) this.set(x, SEA, z, "lily_pad");
      const ground = blockDef(this.get(x, top, z)).key, r = this.hash(x, z, 21);
      if (snow && ground === "snowy_grass" && r < 0.4) this.set(x, top + 1, z, "snow_layer");
      if (desert) { if (r < 0.006) for (let i = 1; i <= 1 + Math.floor(r * 400); i++) this.set(x, top + i, z, "cactus"); else if (r < 0.02) this.set(x, top + 1, z, "dead_bush"); }
      else if (ground === "grass_block" || ground === "forest_floor") {
        const bed = this.noise(x, z, 9, 14), plant = r < 0.1 + bed * 0.22 ? "short_grass" : r < 0.34 ? (bed > 0.7 ? ["dandelion", "poppy", "cornflower"][Math.floor(this.hash(x, z, 4) * 3)] : null) : wood && r < 0.42 ? "fern" : wood && r > 0.995 ? "red_mushroom" : null;
        if (plant) this.set(x, top + 1, z, plant);
        if (top === SEA + 1 && r > 0.9) for (let i = 1; i < 3; i++) this.set(x, top + i, z, "sugar_cane");
      }
      if ((ground === "grass_block" || ground === "forest_floor" || ground === "snowy_grass") && Math.hypot(x - 8, z) > 18 && this.hash(x, z, 77) < (wood ? 0.035 : 0.004)) this.tree(x, top, z, snow ? "spruce" : this.hash(x, z, 5) < 0.66 ? "oak" : "birch");
    }
    if (this.only) return;
    this.cave(); this.house(); this.gallery();
  }

  private tree(x: number, y: number, z: number, wood: string): void {
    const spruce = wood === "spruce", tall = (spruce ? 7 : wood === "birch" ? 6 : 5) + Math.floor(this.hash(x, z, 6) * 3);
    for (let i = 1; i <= tall; i++) this.set(x, y + i, z, `${wood}_log`);
    const leaf = (dx: number, i: number, dz: number) => { if (this.get(x + dx, y + i, z + dz) === 0) this.set(x + dx, y + i, z + dz, `${wood}_leaves`); };
    for (let i = spruce ? 3 : tall - 2; i <= tall + 1; i++) {
      const wide = spruce ? (i > tall ? 0 : ((tall - i) % 2) + 1 + (i < tall - 3 ? 1 : 0)) : i < tall ? 2 : 1;
      for (let dz = -wide; dz <= wide; dz++) for (let dx = -wide; dx <= wide; dx++) if (Math.abs(dx) < wide || Math.abs(dz) < wide || !wide || (!spruce && i < tall && this.hash(x + dx, z + dz, i) < 0.5)) leaf(dx, i, dz);
    }
  }

  /** A mouth in the west side of the mountain, a passage, and a room with ore, lava and a few torches. */
  private cave(): void {
    const from = this.height(17, -42) + 2;
    for (let t = 0; t <= 1; t += 0.008) {
      const x = 17 + t * 43, z = -42 - Math.sin(t * 5) * 6, y = from + (SEA - 8 - from) * t, r = 2.6 + (t > 0.75 ? (t - 0.75) * 18 : 0);
      for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) if (Math.hypot(dx, dy * 1.2, dz) < r + (this.hash(Math.round(x + dx), Math.round(z + dz), Math.round(y + dy)) - 0.5) * 0.9) this.set(Math.round(x + dx), Math.round(y + dy), Math.round(z + dz), "air");
    }
    const x0 = 60, z0 = -40, y0 = SEA - 14;
    for (let z = -7; z <= 7; z++) for (let x = -7; x <= 7; x++) for (let y = 0; y < 3; y++) if (Math.hypot(x, z) < 7.4 && this.get(x0 + x, y0 + y, z0 + z) === 0) this.set(x0 + x, y0 + y, z0 + z, x > 2 && z > 0 ? (y ? 0 : "lava") : "stone");
    for (const [x, y, z, ore] of [[-6, 4, -3, "iron_ore"], [-6, 4, -4, "iron_ore"], [-6, 5, -3, "iron_ore"], [-2, 5, -7, "coal_ore"], [-1, 5, -7, "coal_ore"], [-1, 4, -7, "coal_ore"], [2, 4, -7, "gold_ore"], [3, 4, -7, "gold_ore"], [5, 5, -5, "diamond_ore"], [5, 4, -6, "diamond_ore"], [-5, 4, 4, "copper_ore"], [-5, 5, 4, "copper_ore"], [-4, 4, 5, "umbrite_ore"]] as const) this.set(x0 + x, y0 + y, z0 + z, ore);
    this.set(x0 - 3, y0 + 3, z0 - 2, "torch"); this.set(x0 + 1, y0 + 3, z0 - 4, "torch");
  }

  /** A small house of cobble, planks and logs with a lit window, a field, a fence and a path. */
  private house(): void {
    const y = SEA + 5;
    for (let z = -7; z <= 7; z++) for (let x = 0; x <= 16; x++) for (let i = 1; i < 12; i++) if (blockDef(this.get(x, y + i, z)).family !== "liquid") this.set(x, y + i, z, "air");
    for (let z = -4; z <= 3; z++) for (let x = 3; x <= 11; x++) {
      const wall = x === 3 || x === 11 || z === -4 || z === 3, corner = (x === 3 || x === 11) && (z === -4 || z === 3);
      this.set(x, y, z, wall ? "cobblestone" : "oak_planks");
      if (wall) for (let i = 1; i <= 4; i++) this.set(x, y + i, z, corner ? "oak_log" : i === 1 ? "cobblestone" : "oak_planks");
    }
    for (let x = 2; x <= 12; x++) for (let k = 0; k <= 4; k++) {
      this.set(x, y + 4 + k, -5 + k, "spruce_stairs", 2); this.set(x, y + 4 + k, 4 - k, "spruce_stairs", 3);
      if ((x === 3 || x === 11) && k > 0) for (let z = -5 + k + 1; z < 4 - k; z++) this.set(x, y + 4 + k, z, "oak_planks");
    }
    for (const x of [5, 9]) for (const i of [2, 3]) this.set(x, y + i, 3, "glass_pane");
    for (const z of [-1, 0]) { this.set(11, y + 2, z, "glass"); this.set(3, y + 2, z, "glass"); }
    this.set(7, y + 1, 3, "oak_door", 2); this.set(7, y + 2, 3, "oak_door", 2 + 8);
    this.set(6, y + 3, 4, "torch", 4 + 2); this.set(8, y + 3, 4, "torch", 4 + 2); this.set(12, y + 3, 0, "torch", 4);
    this.set(4, y + 1, -3, "crafting_table"); this.set(5, y + 1, -3, "furnace", 2); this.set(6, y + 1, -3, "chest", 2); this.set(9, y + 1, -2, "bed", 0); this.set(10, y + 1, -2, "bed", 4); this.set(8, y + 1, -3, "bookshelf"); this.set(7, y + 4, 0, "lantern", 4); this.set(7, y + 5, 0, "oak_planks");
    for (let z = 5; z <= 9; z++) { this.set(7, y, z, "gravel"); this.set(6, y, z, this.hash(6, z) < 0.5 ? "gravel" : "coarse_dirt"); }
    for (let z = -3; z <= 2; z++) for (let x = 14; x <= 18; x++) { this.set(x, y + 1, z, "air"); this.set(x, y, z, x === 16 ? "water" : "farmland", x === 16 ? 0 : 1); if (x !== 16) this.set(x, y + 1, z, "wheat", Math.min(7, 2 + z + 3 + (x & 1))); }
    for (let z = -4; z <= 3; z++) for (let x = 13; x <= 19; x++) if (x === 13 || x === 19 || z === -4 || z === 3) { this.set(x, y, z, "grass_block"); this.set(x, y + 1, z, "oak_fence"); this.set(x, y + 2, z, "air"); }
    for (let x = -2; x <= 1; x++) this.set(x, y + 1, 5, "cobblestone_wall");
    this.set(-2, y + 2, 5, "lantern"); this.set(0, y + 1, 3, "hay_bale"); this.set(-1, y + 1, 3, "hay_bale", 1); this.set(0, y + 2, 3, "hay_bale", 2); this.set(1, y + 1, 7, "pumpkin");
  }

  /** Every block on a long shelf, for judging materials side by side. */
  private gallery(): void {
    const y = 74, z0 = 34;
    BLOCKS.slice(1).forEach((b, i) => {
      const x = (i % 16) * 2 - 16, z = z0 + Math.floor(i / 16) * 4;
      for (let dx = 0; dx < 2; dx++) for (let dz = 0; dz < 4; dz++) this.set(x + dx, y, z + dz, "stone_bricks");
      this.set(x, y + 1, z, b.id, b.stages ? b.stages - 1 : b.shape === "bed" ? 3 : b.turn === "front" || b.shape === "chest" ? 2 : 0);
      if (b.shape === "door") this.set(x, y + 2, z, b.id, 8);
      if (b.shape === "bed") this.set(x, y + 1, z - 1, b.id, 7);
    });
  }

  /** Breadth-first light, four channels at once by running each on its own. */
  private flood(): void {
    const clear = (s: number) => { const d = blockDef(s); return s === 0 || d.shape !== "cube" || d.bucket !== "opaque"; };
    const layers = [0, 1, 2, 3].map(() => new Uint8Array(this.cells.length));
    const h = this.span / 2, step = [1, -1, this.span, -this.span, this.span * this.span, -this.span * this.span];
    for (let c = 0; c < 4; c++) {
      const L = layers[c]; let queue: number[] = [];
      if (c === 0) {
        for (let z = -h; z < h; z++) for (let x = -h; x < h; x++) for (let y = HEIGHT - 1; y >= 0; y--) {
          const i = this.at(x, y, z);
          if (this.cells[i] !== 0 && blockDef(this.cells[i]).family === "leaf") { L[i] = 11; queue.push(i); break; }
          if (!clear(this.cells[i])) break;
          L[i] = 15;
          if (x > -h && x < h - 1 && z > -h && z < h - 1 && [0, 1, 2, 3].some((d) => clear(this.cells[i + step[d]]))) queue.push(i);
        }
      } else for (let i = 0; i < this.cells.length; i++) { const g = this.cells[i] ? blockDef(this.cells[i]).glow[c - 1] : 0; if (g) { L[i] = g; queue.push(i); } }
      while (queue.length) {
        const next: number[] = [];
        for (const i of queue) {
          const v = L[i] - 1, x = i % this.span, z = Math.floor(i / this.span) % this.span;
          if (v <= 0) continue;
          for (let d = 0; d < 6; d++) {
            if ((d === 0 && x === this.span - 1) || (d === 1 && x === 0) || (d === 2 && z === this.span - 1) || (d === 3 && z === 0)) continue;
            const j = i + step[d];
            if (j < 0 || j >= L.length || L[j] >= v || !clear(this.cells[j])) continue;
            L[j] = v; next.push(j);
          }
        }
        queue = next;
      }
    }
    for (let i = 0; i < this.lights.length; i++) this.lights[i] = packLight(layers[0][i], layers[1][i], layers[2][i], layers[3][i]);
  }

  /** Region coordinates that exist. */
  *all(): Generator<[number, number]> {
    const half = this.regions / 2;
    for (let rz = -half; rz < this.regions - half; rz++) for (let rx = -half; rx < this.regions - half; rx++) yield [rx, rz];
  }

  /** The game's own mesher at work on a copy of the region and the chunks around it. */
  mesh(rx: number, rz: number, version = 1): RegionMesh {
    const store = new ChunkStore();
    for (let cz = rz * REGION - 1; cz <= (rz + 1) * REGION; cz++) for (let cx = rx * REGION - 1; cx <= (rx + 1) * REGION; cx++) {
      const blocks = new Uint16Array(CELLS), light = new Uint16Array(CELLS);
      for (let i = 0; i < CELLS; i++) { const x = cx * CHUNK + (i & 15), y = i >> 8, z = cz * CHUNK + ((i >> 4) & 15); blocks[i] = this.get(x, y, z); light[i] = this.light(x, y, z); }
      store.add(new Chunk(cx, cz, blocks, light, topsOf(blocks)));
    }
    return this.mesher.build(store, rx, rz, version);
  }
}
