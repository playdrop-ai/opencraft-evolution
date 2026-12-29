/** What each thing made by hand is made of: one table, by the key of the block. */
import * as THREE from "three/webgpu";
import { BLOCKS, type BlockDef } from "../../../../content/blocks";
import { LEAVES, MATTER, MATTERS, WALL } from "../../../../world/matter";
import { TILES, type Stuff, type TileFacts, type TileName } from "../stuff";
import { int, ivec2, storage, textureLoad, type N } from "../tsl";
import { endOf, pictureOf } from "./maps";

type Colour = readonly [number, number, number];
/** How the pieces are put together: laid as one wall, boards with gaps and nails, the sawn end of a trunk, cut slabs, boards in a frame, a ladder, bars, one bolt of cloth, or joined already by the relief they are part of (`relief.ts`). */
export const JOIN = { wall: 0, boards: 1, end: 2, slabs: 3, frame: 4, ladder: 5, bars: 6, cloth: 7, worked: 8 } as const;
interface Side { tiles: readonly string[]; join?: number; /** Linear albedo it must have, for stand-ins and with `paint` always. */ mean?: Colour; paint?: boolean; span?: number; /** Boards a metre. */ per?: number; upright?: boolean; dull?: number; metal?: number; relief?: number; tint?: Colour }
type Sides = readonly [side: Side, top?: Side, bottom?: Side];

/** Boards as wide as in the photo, unless `per` says how many go to a metre. */
const boards = (wood: "oak" | "birch" | "spruce", more: Partial<Side> = {}): Side => ({ tiles: [`${wood}_planks`, "oak_planks"], join: JOIN.boards, per: TILES[`${wood}_planks`].rows, dull: 0.55, ...more });
const end = (wood: "oak" | "birch" | "spruce"): Side => ({ tiles: [`${wood}_end`, "oak_planks"], join: JOIN.end, span: 1, dull: 0.7 });
const wall = (tile: string, dull = 0.6, more: Partial<Side> = {}): Side => ({ tiles: [tile, "stone"], dull, ...more });
const wool = (mean?: Colour): Side => ({ tiles: ["wool", "sand"], join: JOIN.cloth, dull: 0.9, ...(mean ? { mean, paint: true } : {}) });
/** Skin of a plant: the fine pores and creases of leather in another colour. */
const skin = (mean: Colour, dull: number, relief = 0.6): Side => ({ tiles: ["leather"], paint: true, mean, dull, relief, span: 0.6 });
const BRICKS = wall("bricks", 0.75), STONE_BRICKS = wall("stone_bricks", 0.68), COBBLES = wall("cobblestone", 0.7), STONE = wall("stone", 0.72), OAK = boards("oak"), BIRCH = boards("birch"), SPRUCE = boards("spruce"), IRON: Side = { tiles: ["iron", "stone"], mean: [0.35, 0.335, 0.32], metal: 1, dull: 0.3 };
/** Metal cast into a block. */
const cast = (mean: Colour): Side => ({ tiles: ["iron", "stone"], paint: true, mean, metal: 1, dull: 0.34, span: 1 });
/** One broad board, for posts, rails, shafts and frames. */
const STAVE = (wood: "oak" | "birch" | "spruce", tint?: Colour): Side => boards(wood, { per: 3, upright: true, tint });

const CRAFT: Record<string, Sides> = {
  oak_planks: [OAK], birch_planks: [BIRCH], spruce_planks: [SPRUCE], oak_slab: [OAK], birch_slab: [BIRCH], spruce_slab: [SPRUCE], oak_stairs: [OAK], birch_stairs: [BIRCH], spruce_stairs: [SPRUCE],
  oak_fence: [boards("oak", { per: 3 })], birch_fence: [boards("birch", { per: 3 })], spruce_fence: [boards("spruce", { per: 3 })], oak_door: [STAVE("oak")], birch_door: [STAVE("birch")], spruce_door: [STAVE("spruce")],
  oak_fence_gate: [boards("oak", { per: 3 })], birch_fence_gate: [boards("birch", { per: 3 })], spruce_fence_gate: [boards("spruce", { per: 3 })], oak_trapdoor: [boards("oak", { per: 5 })], birch_trapdoor: [boards("birch", { per: 5 })], spruce_trapdoor: [boards("spruce", { per: 5 })],
  cobblestone: [COBBLES], mossy_cobblestone: [wall("mossy_cobblestone", 0.75)], cobblestone_slab: [COBBLES], cobblestone_stairs: [COBBLES], cobblestone_wall: [COBBLES], stone_bricks: [STONE_BRICKS], mossy_stone_bricks: [wall("mossy_stone_bricks", 0.72)], stone_brick_slab: [STONE_BRICKS], stone_brick_stairs: [STONE_BRICKS], stone_slab: [STONE], stone_stairs: [STONE],
  coal_block: [wall("dark_stone", 0.42, { paint: true, mean: [0.021, 0.022, 0.026], relief: 1.4 })], copper_block: [cast([0.47, 0.19, 0.09])], iron_block: [cast([0.55, 0.54, 0.52])], gold_block: [cast([0.72, 0.44, 0.07])], diamond_block: [{ tiles: ["glass_smudge", "ice"], paint: true, mean: [0.17, 0.55, 0.53], dull: 0.12 }],
  bricks: [BRICKS], brick_slab: [BRICKS], brick_stairs: [BRICKS], sandstone_slab: [wall("sandstone", 0.8)], sandstone_stairs: [wall("sandstone", 0.8)], thatch: [wall("thatch", 0.86)], hay_bale: [wall("hay", 0.7)], iron_bars: [{ ...IRON, join: JOIN.bars }], ladder: [{ ...STAVE("oak"), join: JOIN.ladder }],
  bookshelf: [OAK], crafting_table: [boards("oak", { join: JOIN.frame, upright: true }), boards("oak", { join: JOIN.frame, tint: [1.12, 1.05, 0.96] }), OAK], chest: [boards("oak", { tint: [0.92, 0.78, 0.62] })], powder_keg: [boards("spruce", { upright: true, tint: [1.25, 1.05, 0.9] }), boards("spruce")], furnace: [COBBLES, STONE, STONE],
  white_wool: [wool([0.6, 0.57, 0.51])], red_wool: [wool([0.27, 0.021, 0.02])], yellow_wool: [wool([0.55, 0.34, 0.036])], green_wool: [wool([0.07, 0.15, 0.04])], blue_wool: [wool([0.03, 0.058, 0.21])], bed: [wool([0.6, 0.57, 0.51])], signal_flag: [wool([0.27, 0.021, 0.02])],
  torch: [STAVE("oak")], lantern: [{ ...IRON, tint: [0.42, 0.41, 0.4] }], waylamp_dark: [IRON], waylamp_lit: [IRON], brazier: [{ ...IRON, tint: [0.36, 0.34, 0.33] }], campfire: [wall("oak_bark", 0.85)], farmland: [wall("dirt", 0.9), wall("dirt", 0.9)], snow_layer: [wall("snow", 0.7)],
  cactus: [skin([0.072, 0.118, 0.043], 0.5)], pumpkin: [skin([0.44, 0.155, 0.018], 0.38, 0.8)], jack_o_lantern: [skin([0.44, 0.155, 0.018], 0.38, 0.8)], lily_pad: [skin([0.042, 0.088, 0.02], 0.3, 0.4)], vines: [skin([0.05, 0.08, 0.025], 0.6)],
};
/** Matter that a part of a block can have instead of its own. The numbers are columns of the table behind those of the blocks. */
const PIECES = {
  steel: [{ ...IRON, tint: [1.1, 1.1, 1.12] }], handle: [STAVE("spruce", [1.5, 1.3, 1.1])], stone: [STONE], iron: [{ ...IRON, tint: [0.55, 0.53, 0.51] }], shelf: [boards("oak", { tint: [0.8, 0.72, 0.62] })], leather: [wall("leather", 0.45)], straw: [wall("hay", 0.7)], strawUp: [wall("hay", 0.7, { upright: true })],
  linen: [wool([0.6, 0.57, 0.51])], redCloth: [wool([0.27, 0.021, 0.02])], bark: [wall("oak_bark", 0.85, { upright: true })], barkFlat: [wall("oak_bark", 0.85)], ringed: [end("oak")], coal: [wall("dark_stone", 0.85, { tint: [0.4, 0.38, 0.38] })],
  // Stock of the furniture that is cut in relief: warm boards, dark timber, a pale working top, dressed and rough stone, forged metal. The number of boards a metre is that of the pieces themselves.
  plank: [boards("oak", { join: JOIN.worked, per: 6.4, tint: [1.2, 0.88, 0.6] })], walnut: [boards("oak", { join: JOIN.worked, per: 8, tint: [0.64, 0.47, 0.36] })], maple: [boards("oak", { join: JOIN.worked, per: 4.2, tint: [1.42, 1.24, 1.02] })],
  ashlar: [wall("stone", 0.66, { join: JOIN.worked, span: 1.7, tint: [0.98, 0.94, 0.89] })], rubble: [wall("cobblestone", 0.7)], wrought: [{ ...IRON, join: JOIN.worked, tint: [0.5, 0.49, 0.48] }],
} as const satisfies Record<string, Sides>;
const FIRST = 512;
export const PIECE = Object.fromEntries(Object.keys(PIECES).map((k, i) => [k, FIRST + i])) as Record<keyof typeof PIECES, number>;
/** Blocks that are more than one plain matter: `motifs.ts` works on them. */
const DRESSED = new Set(["crafting_table", "furnace", "chest", "bookshelf", "powder_keg", "pumpkin", "jack_o_lantern", "copper_block", "iron_block", "gold_block", "hay_bale", "farmland", "bed", "cactus", "lily_pad", "torch", "lantern", "campfire", "brazier", "signal_flag", "waylamp_lit", "waylamp_dark", "oak_door", "birch_door", "spruce_door", "vines"]);
/** What nobody has listed yet still gets honest matter, by its family. */
const FAMILY: Record<BlockDef["family"], Side> = { earth: wall("dirt", 0.88), sand: wall("sand", 0.9), rock: wall("stone", 0.72), wood: boards("oak"), leaf: wall("grass_top", 0.9), plant: wall("grass_top", 0.9), seam: wall("stone", 0.72), glass: wall("glass_smudge", 0.12), cloth: wool(), metal: IRON, liquid: wall("stone", 0.5) };

/** What this table asks for, block by block, so that a test finds a name that nobody knows. */
export const crafted = (): { key: string; tiles: readonly string[] }[] => [...Object.entries(CRAFT), ...Object.entries(PIECES)].map(([key, sides]) => ({ key, tiles: (sides as Sides).flatMap((s) => s!.tiles) }));
export const craftedKeys = (): string[] => Object.keys(CRAFT);
export const dressedKeys = (): string[] => [...DRESSED];

/** Leaves of oak, birch and spruce. */
const LEAF: readonly (Colour | undefined)[] = [undefined, [0.064, 0.093, 0.027], [0.1, 0.125, 0.035], [0.032, 0.052, 0.024]];
const WIDE = 1024, LINES = 4;
/**
 * Table for shaders: a column a block, and one for each piece, four lines for each of side, top and bottom.
 *  0: layer, repeats a metre, how it is joined, boards a metre (negative: they stand upright)
 *  1: factor for the colour, least roughness      2: metal, relief in metres, rows in the picture, 1 when it is there
 *  3: height that lies on the face, 1 when a motif works on it, courses a metre that move one by one, metres they move by (0: any)
 */
export class CraftTable {
  readonly texture: THREE.DataTexture;
  private readonly data = new Float32Array(WIDE * LINES * 3 * 4);
  /** Mean albedo of every block, side, top and bottom. */
  private readonly mean = new Float32Array(BLOCKS.length * 3 * 3);

  private readonly words?: N;

  /** With both the streaming and base photos the cutout shader has no
   * spare sampled textures. WebGPU can read this same table as a flat
   * buffer. The art and the flags set by the loader stay in one array. */
  read(block: N, slot: N, line: number): N {
    const row = int(slot).mul(LINES).add(line);
    return this.words ? this.words.element(row.mul(WIDE).add(int(block))) : textureLoad(this.texture, ivec2(block, row));
  }
  constructor(stuff: Stuff, buffered = false) {
    const entries = buffered ? new THREE.StorageBufferAttribute(this.data, 4) : null;
    if (entries) this.words = storage(entries, "vec4", this.data.length / 4).toReadOnly();
    const waits = new Map<string, number[]>(), set = (x: number, y: number, v: readonly number[]): void => this.data.set(v, (y * WIDE + x) * 4);
    this.texture = new THREE.DataTexture(this.data, WIDE, LINES * 3, THREE.RGBAFormat, THREE.FloatType); this.texture.name = "real-craft"; this.texture.minFilter = this.texture.magFilter = THREE.NearestFilter;
    const columns: { id: number; key: string; family: BlockDef["family"]; piece?: Sides }[] = [...BLOCKS, ...Object.entries(PIECES).map(([key, piece]) => ({ id: PIECE[key as keyof typeof PIECE], key, family: "wood" as const, piece }))];
    for (const b of columns) for (let slot = 0; slot < 3; slot++) {
      const m = b.piece ? 0 : MATTER[b.id]; let s: Side;
      if (m) { const own = MATTERS[slot === 0 ? WALL[m] : m], sawn = slot > 0 ? endOf(own) : null, p = sawn ?? pictureOf(own); s = { tiles: [p.name], tint: p.tint, span: p.span, dull: p.dull, join: sawn ? JOIN.end : JOIN.wall }; }
      else { const all: Sides | undefined = b.piece ?? CRAFT[b.key]; s = all ? all[slot] ?? all[0] : FAMILY[b.family]; }
      const name = (s.tiles.find((t) => t in TILES) ?? "stone") as TileName, f: TileFacts = TILES[name], own = name === s.tiles[0] && !s.paint, per = s.per ?? 0, rows = f.rows ? Math.round(f.rows * f.metres) : 1, laid = (s.join ?? JOIN.wall) === JOIN.wall;
      const tint: Colour = s.tint ?? (own || !s.mean ? [1, 1, 1] : [s.mean[0] / f.mean[0], s.mean[1] / f.mean[1], s.mean[2] / f.mean[2]]), y = slot * LINES;
      // Boards keep the width that the photo has, or nearly: so many rows of the picture for so many boards a metre.
      set(b.id, y, [f.layer, per ? per / rows : 1 / (s.span ?? f.metres), s.join ?? JOIN.wall, s.upright ? -(per || 1) : per]); set(b.id, y + 1, [...tint, s.dull ?? 0.6]); set(b.id, y + 2, [(s.metal ?? 0) * 1, f.depth * (s.relief ?? 1), rows, 0]);
      // Walls of courses: each course, or each whole bond, comes from another place of the picture.
      set(b.id, y + 3, [f.zero, DRESSED.has(b.key) ? 1 : 0, laid && f.rows ? (f.bond ? 1 / f.metres : f.rows) : 0, f.bond ?? 0]);
      if (!b.piece) this.mean.set([f.mean[0] * tint[0], f.mean[1] * tint[1], f.mean[2] * tint[2]], (b.id * 3 + slot) * 3);
      waits.set(name, [...(waits.get(name) ?? []), ((y + 2) * WIDE + b.id) * 4 + 3]);
    }
    this.texture.needsUpdate = true;
    for (const [name, at] of waits) void stuff.when(name as TileName).then((there) => { if (!there) return; for (const i of at) this.data[i] = 1; if (entries) entries.needsUpdate = true; else this.texture.needsUpdate = true; });
  }
  tile(id: number, face: number): number { return this.data[(face * LINES * WIDE + id) * 4]; }

  /** Tells light that bounces what the blocks are made of now. `table` has eight numbers for each side of a block, colour first. */
  paint(table: Float32Array): void {
    for (const b of BLOCKS) if (b.family !== "liquid" && b.family !== "glass" && b.family !== "plant") for (let k = 0; k < 3; k++) { const i = b.id * 3 + k, leaf = LEAF[LEAVES[b.id]]; table.set(leaf ?? this.mean.subarray(i * 3, i * 3 + 3), i * 8); }
  }
  dispose(): void { this.texture.dispose(); }
}
