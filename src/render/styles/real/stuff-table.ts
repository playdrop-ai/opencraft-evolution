/** Written by tools/materials/pack.py. Do not change by hand. */

export interface TileFacts {
  /** Layer in both arrays. */
  layer: number;
  /** Metres one repeat of the map spans. */
  metres: number;
  /** Metres between height 0 and height 1. */
  depth: number;
  /** The height, 0..1, that lies on the face of a block: half of the surface is above it. */
  zero: number;
  /** Mean colour in linear light. */
  mean: readonly [number, number, number];
  rough: number;
  /** Boards or courses in a metre. A cut-out of the map has to begin at a multiple of 1 / rows metres down the picture, so that joints meet the edges of blocks. */
  rows?: number;
  /** The same along the courses: bricks repeat their bond every so many metres. */
  bond?: number;
  /** 1 for bare metal. */
  metal?: number;
  /** Has an up and a down and must not be turned: bark, courses, layers of rock. */
  upright?: boolean;
}

export interface CardCell {
  /** u0, v0, u1, v1 in the sheet, v from the top as in the picture. */
  uv: readonly [number, number, number, number];
  /** Width and height in metres. */
  size: readonly [number, number];
  /** Where the stem holds on: share of the width from the left and of the height from the bottom. */
  anchor: readonly [number, number];
}
export interface CardFacts { layer: number; cells: readonly CardCell[]; mean: readonly [number, number, number]; rough: number; /** Covered share of the sheet. */ cover: number }

export const TILES = {
  grass_top: { layer: 0, metres: 2.0, depth: 0.02871, zero: 0.367, mean: [0.083, 0.099, 0.037], rough: 0.762 },
  dirt: { layer: 1, metres: 1.3, depth: 0.02447, zero: 0.478, mean: [0.118, 0.084, 0.056], rough: 0.899 },
  stone: { layer: 2, metres: 2.7, depth: 0.03673, zero: 0.514, mean: [0.208, 0.2, 0.188], rough: 0.866, upright: true },
  cobblestone: { layer: 3, metres: 1.5, depth: 0.03177, zero: 0.556, mean: [0.178, 0.168, 0.15], rough: 0.771 },
  sand: { layer: 4, metres: 1.8, depth: 0.01772, zero: 0.488, mean: [0.3899, 0.3179, 0.218], rough: 0.919 },
  gravel: { layer: 5, metres: 2.16, depth: 0.0578, zero: 0.39, mean: [0.212, 0.2, 0.182], rough: 0.864 },
  oak_bark: { layer: 6, metres: 1.6, depth: 0.01836, zero: 0.573, mean: [0.13, 0.11, 0.086], rough: 0.961, upright: true },
  oak_planks: { layer: 7, metres: 1.85714286, depth: 0.00807, zero: 0.746, mean: [0.235, 0.155, 0.088], rough: 0.777, rows: 7 },
  coarse_dirt: { layer: 8, metres: 1.99951172, depth: 0.07186, zero: 0.506, mean: [0.152, 0.116, 0.082], rough: 0.935 },
  forest_floor: { layer: 9, metres: 1.6, depth: 0.04095, zero: 0.53, mean: [0.088, 0.058, 0.034], rough: 0.815 },
  red_sand: { layer: 10, metres: 2.2, depth: 0.02812, zero: 0.506, mean: [0.2999, 0.138, 0.072], rough: 0.919 },
  clay: { layer: 11, metres: 1.6, depth: 0.06222, zero: 0.582, mean: [0.168, 0.166, 0.157], rough: 0.675 },
  mud: { layer: 12, metres: 1.8, depth: 0.01827, zero: 0.097, mean: [0.0456, 0.0331, 0.0222], rough: 0.319 },
  snow: { layer: 13, metres: 2.0, depth: 0.08136, zero: 0.479, mean: [0.6, 0.626, 0.672], rough: 0.858 },
  ice: { layer: 14, metres: 2.4, depth: 0.00457, zero: 0.374, mean: [0.054, 0.0725, 0.0835], rough: 0.097 },
  mossy_cobblestone: { layer: 15, metres: 1.5, depth: 0.03448, zero: 0.496, mean: [0.1201, 0.1222, 0.0913], rough: 0.833 },
  granite: { layer: 16, metres: 1.8, depth: 0.01665, zero: 0.473, mean: [0.285, 0.222, 0.182], rough: 0.72 },
  diorite: { layer: 17, metres: 1.8, depth: 0.02237, zero: 0.469, mean: [0.235, 0.23, 0.22], rough: 0.704 },
  andesite: { layer: 18, metres: 1.8, depth: 0.02272, zero: 0.486, mean: [0.112, 0.113, 0.112], rough: 0.808 },
  limestone: { layer: 19, metres: 1.8, depth: 0.03241, zero: 0.537, mean: [0.36, 0.33, 0.277], rough: 0.827, upright: true },
  dark_stone: { layer: 20, metres: 2.4, depth: 0.04091, zero: 0.463, mean: [0.066, 0.0655, 0.066], rough: 0.704, upright: true },
  sandstone: { layer: 21, metres: 2.0, depth: 0.04031, zero: 0.707, mean: [0.4, 0.3, 0.188], rough: 0.862, upright: true },
  red_sandstone: { layer: 22, metres: 2.0, depth: 0.04102, zero: 0.704, mean: [0.26, 0.128, 0.077], rough: 0.862, upright: true },
  obsidian: { layer: 23, metres: 1.6, depth: 0.07626, zero: 0.466, mean: [0.0119, 0.0119, 0.014], rough: 0.082 },
  birch_bark: { layer: 24, metres: 1.6, depth: 0.01298, zero: 0.547, mean: [0.355, 0.335, 0.3], rough: 0.695, upright: true },
  spruce_bark: { layer: 25, metres: 0.9, depth: 0.01647, zero: 0.577, mean: [0.128, 0.1, 0.08], rough: 0.931, upright: true },
  oak_end: { layer: 26, metres: 1.0, depth: 0.01257, zero: 0.897, mean: [0.2993, 0.2125, 0.1333], rough: 0.835 },
  birch_end: { layer: 27, metres: 1.0, depth: 0.01333, zero: 0.882, mean: [0.4381, 0.3348, 0.2419], rough: 0.834 },
  spruce_end: { layer: 28, metres: 1.0, depth: 0.01292, zero: 0.894, mean: [0.3647, 0.2514, 0.1518], rough: 0.833 },
  birch_planks: { layer: 29, metres: 1.85714286, depth: 0.00811, zero: 0.759, mean: [0.45, 0.35, 0.245], rough: 0.779, rows: 7 },
  spruce_planks: { layer: 30, metres: 1.8, depth: 0.01164, zero: 0.617, mean: [0.165, 0.108, 0.063], rough: 0.782, rows: 5 },
  stone_bricks: { layer: 31, metres: 2.0, depth: 0.02302, zero: 0.495, mean: [0.19, 0.185, 0.175], rough: 0.822, rows: 1, bond: 1, upright: true },
  mossy_stone_bricks: { layer: 32, metres: 2.0, depth: 0.02577, zero: 0.477, mean: [0.1433, 0.1447, 0.1263], rough: 0.838, rows: 1, bond: 1, upright: true },
  bricks: { layer: 33, metres: 2.0, depth: 0.01754, zero: 0.672, mean: [0.232, 0.124, 0.086], rough: 0.928, rows: 15, upright: true },
  wool: { layer: 34, metres: 0.5, depth: 0.01, zero: 0.906, mean: [0.5, 0.465, 0.395], rough: 0.97 },
  thatch: { layer: 35, metres: 1.08, depth: 0.03375, zero: 0.499, mean: [0.178, 0.144, 0.096], rough: 0.941, upright: true },
  hay: { layer: 36, metres: 0.8, depth: 0.03398, zero: 0.715, mean: [0.335, 0.243, 0.115], rough: 0.72 },
  iron: { layer: 37, metres: 1.6, depth: 0.00367, zero: 0.421, mean: [0.2172, 0.2098, 0.2047], rough: 0.481, metal: 1 },
  leather: { layer: 38, metres: 0.8, depth: 0.00716, zero: 0.503, mean: [0.15, 0.08, 0.044], rough: 0.582 },
  glass_smudge: { layer: 39, metres: 2.0, depth: 0.00026, zero: -0.0, mean: [0.3642, 0.3464, 0.3155], rough: 0.04 },
  ore_coal: { layer: 40, metres: 2.0, depth: 0.01142, zero: 0.35, mean: [0.0198, 0.0195, 0.0197], rough: 0.759 },
  ore_iron: { layer: 41, metres: 2.0, depth: 0.01212, zero: 0.33, mean: [0.1392, 0.077, 0.0581], rough: 0.788 },
  ore_copper: { layer: 42, metres: 2.0, depth: 0.01016, zero: 0.394, mean: [0.2151, 0.1342, 0.0874], rough: 0.762, metal: 1 },
  ore_gold: { layer: 43, metres: 2.0, depth: 0.01265, zero: 0.316, mean: [0.5531, 0.4328, 0.291], rough: 0.794, metal: 1 },
  ore_diamond: { layer: 44, metres: 2.0, depth: 0.02461, zero: 0.163, mean: [0.0773, 0.0865, 0.0868], rough: 0.808 },
  ore_umbrite: { layer: 45, metres: 2.0, depth: 0.04788, zero: 0.084, mean: [0.1915, 0.1321, 0.2944], rough: 0.77 },
} as const satisfies Record<string, TileFacts>;

export const CARDS = {
  oak_leaves: { layer: 0, mean: [0.0708, 0.0993, 0.0306], rough: 0.62, cover: 0.346, cells: [{ uv: [0.0, 0.0, 0.5, 0.5], size: [0.66, 0.66], anchor: [0.447, 0.0] }, { uv: [0.5, 0.0, 1.0, 0.5], size: [0.66, 0.66], anchor: [0.436, 0.0] }, { uv: [0.0, 0.5, 0.5, 1.0], size: [0.66, 0.66], anchor: [0.569, 0.0] }, { uv: [0.5, 0.5, 1.0, 1.0], size: [0.66, 0.66], anchor: [0.426, 0.0] }] },
  grass_blades: { layer: 1, mean: [0.0746, 0.1062, 0.0299], rough: 0.55, cover: 0.267, cells: [{ uv: [0.0, 0.0, 0.125, 1.0], size: [0.018, 0.34], anchor: [0.5, 0.0] }, { uv: [0.125, 0.0, 0.25, 1.0], size: [0.018, 0.34], anchor: [0.5, 0.0] }, { uv: [0.25, 0.0, 0.375, 1.0], size: [0.018, 0.34], anchor: [0.5, 0.0] }, { uv: [0.375, 0.0, 0.5, 1.0], size: [0.018, 0.34], anchor: [0.5, 0.0] }, { uv: [0.5, 0.0, 0.625, 1.0], size: [0.018, 0.34], anchor: [0.5, 0.0] }, { uv: [0.625, 0.0, 0.75, 1.0], size: [0.018, 0.34], anchor: [0.5, 0.0] }, { uv: [0.75, 0.0, 0.875, 1.0], size: [0.018, 0.34], anchor: [0.5, 0.0] }, { uv: [0.875, 0.0, 1.0, 1.0], size: [0.018, 0.34], anchor: [0.5, 0.0] }] },
  grass_dry: { layer: 2, mean: [0.2771, 0.2102, 0.1099], rough: 0.62, cover: 0.179, cells: [{ uv: [0.0, 0.0, 0.125, 1.0], size: [0.018, 0.36], anchor: [0.5, 0.0] }, { uv: [0.125, 0.0, 0.25, 1.0], size: [0.018, 0.36], anchor: [0.5, 0.0] }, { uv: [0.25, 0.0, 0.375, 1.0], size: [0.018, 0.36], anchor: [0.5, 0.0] }, { uv: [0.375, 0.0, 0.5, 1.0], size: [0.018, 0.36], anchor: [0.5, 0.0] }, { uv: [0.5, 0.0, 0.625, 1.0], size: [0.018, 0.36], anchor: [0.5, 0.0] }, { uv: [0.625, 0.0, 0.75, 1.0], size: [0.018, 0.36], anchor: [0.5, 0.0] }, { uv: [0.75, 0.0, 0.875, 1.0], size: [0.018, 0.36], anchor: [0.5, 0.0] }, { uv: [0.875, 0.0, 1.0, 1.0], size: [0.018, 0.36], anchor: [0.5, 0.0] }] },
  seed_heads: { layer: 3, mean: [0.3496, 0.2606, 0.1401], rough: 0.7, cover: 0.033, cells: [{ uv: [0.0, 0.0, 0.25, 1.0], size: [0.2, 0.8], anchor: [0.5, 0.0] }, { uv: [0.25, 0.0, 0.5, 1.0], size: [0.2, 0.8], anchor: [0.5, 0.0] }, { uv: [0.5, 0.0, 0.75, 1.0], size: [0.2, 0.8], anchor: [0.5, 0.0] }, { uv: [0.75, 0.0, 1.0, 1.0], size: [0.2, 0.8], anchor: [0.5, 0.0] }] },
  birch_leaves: { layer: 4, mean: [0.0845, 0.1122, 0.032], rough: 0.6, cover: 0.201, cells: [{ uv: [0.0, 0.0, 0.5, 0.5], size: [0.52, 0.52], anchor: [0.531, 0.0] }, { uv: [0.5, 0.0, 1.0, 0.5], size: [0.52, 0.52], anchor: [0.625, 0.0] }, { uv: [0.0, 0.5, 0.5, 1.0], size: [0.52, 0.52], anchor: [0.498, 0.0] }, { uv: [0.5, 0.5, 1.0, 1.0], size: [0.52, 0.52], anchor: [0.452, 0.0] }] },
  spruce_leaves: { layer: 5, mean: [0.0429, 0.0664, 0.0313], rough: 0.72, cover: 0.271, cells: [{ uv: [0.0, 0.0, 0.5, 0.5], size: [0.6, 0.6], anchor: [0.5, 0.0] }, { uv: [0.5, 0.0, 1.0, 0.5], size: [0.6, 0.6], anchor: [0.5, 0.0] }, { uv: [0.0, 0.5, 0.5, 1.0], size: [0.6, 0.6], anchor: [0.5, 0.0] }, { uv: [0.5, 0.5, 1.0, 1.0], size: [0.6, 0.6], anchor: [0.5, 0.0] }] },
  fern: { layer: 6, mean: [0.0835, 0.125, 0.0315], rough: 0.66, cover: 0.17, cells: [{ uv: [0.0, 0.0, 0.5, 1.0], size: [0.36, 0.72], anchor: [0.5, 0.0] }, { uv: [0.5, 0.0, 1.0, 1.0], size: [0.36, 0.72], anchor: [0.5, 0.0] }] },
  flowers: { layer: 7, mean: [0.1264, 0.1166, 0.0658], rough: 0.6, cover: 0.134, cells: [{ uv: [0.0, 0.0, 0.25, 0.5], size: [0.21, 0.42], anchor: [0.5, 0.0] }, { uv: [0.25, 0.0, 0.5, 0.5], size: [0.21, 0.42], anchor: [0.5, 0.0] }, { uv: [0.5, 0.0, 0.75, 0.5], size: [0.21, 0.42], anchor: [0.5, 0.0] }, { uv: [0.75, 0.0, 1.0, 0.5], size: [0.21, 0.42], anchor: [0.5, 0.0] }, { uv: [0.0, 0.5, 0.25, 1.0], size: [0.21, 0.42], anchor: [0.5, 0.0] }, { uv: [0.25, 0.5, 0.5, 1.0], size: [0.21, 0.42], anchor: [0.5, 0.0] }, { uv: [0.5, 0.5, 0.75, 1.0], size: [0.21, 0.42], anchor: [0.5, 0.0] }, { uv: [0.75, 0.5, 1.0, 1.0], size: [0.21, 0.42], anchor: [0.5, 0.0] }] },
  dead_bush: { layer: 8, mean: [0.1736, 0.145, 0.1183], rough: 0.88, cover: 0.087, cells: [{ uv: [0.0, 0.0, 0.5, 0.5], size: [0.8, 0.8], anchor: [0.5, 0.0] }, { uv: [0.5, 0.0, 1.0, 0.5], size: [0.8, 0.8], anchor: [0.5, 0.0] }, { uv: [0.0, 0.5, 0.5, 1.0], size: [0.8, 0.8], anchor: [0.5, 0.0] }, { uv: [0.5, 0.5, 1.0, 1.0], size: [0.8, 0.8], anchor: [0.5, 0.0] }] },
  dead_leaves: { layer: 9, mean: [0.1989, 0.1151, 0.0588], rough: 0.8, cover: 0.205, cells: [{ uv: [0.0, 0.0, 0.25, 0.25], size: [0.13, 0.13], anchor: [0.5, 0.0] }, { uv: [0.25, 0.0, 0.5, 0.25], size: [0.13, 0.13], anchor: [0.5, 0.0] }, { uv: [0.5, 0.0, 0.75, 0.25], size: [0.13, 0.13], anchor: [0.5, 0.0] }, { uv: [0.75, 0.0, 1.0, 0.25], size: [0.13, 0.13], anchor: [0.5, 0.0] }, { uv: [0.0, 0.25, 0.25, 0.5], size: [0.13, 0.13], anchor: [0.5, 0.0] }, { uv: [0.25, 0.25, 0.5, 0.5], size: [0.13, 0.13], anchor: [0.5, 0.0] }, { uv: [0.5, 0.25, 0.75, 0.5], size: [0.13, 0.13], anchor: [0.5, 0.0] }, { uv: [0.75, 0.25, 1.0, 0.5], size: [0.13, 0.13], anchor: [0.5, 0.0] }, { uv: [0.0, 0.5, 0.25, 0.75], size: [0.13, 0.13], anchor: [0.5, 0.0] }, { uv: [0.25, 0.5, 0.5, 0.75], size: [0.13, 0.13], anchor: [0.5, 0.0] }, { uv: [0.5, 0.5, 0.75, 0.75], size: [0.13, 0.13], anchor: [0.5, 0.0] }, { uv: [0.75, 0.5, 1.0, 0.75], size: [0.13, 0.13], anchor: [0.5, 0.0] }, { uv: [0.0, 0.75, 0.25, 1.0], size: [0.13, 0.13], anchor: [0.5, 0.0] }, { uv: [0.25, 0.75, 0.5, 1.0], size: [0.13, 0.13], anchor: [0.5, 0.0] }, { uv: [0.5, 0.75, 0.75, 1.0], size: [0.13, 0.13], anchor: [0.5, 0.0] }, { uv: [0.75, 0.75, 1.0, 1.0], size: [0.13, 0.13], anchor: [0.5, 0.0] }] },
  oak_boughs: { layer: 10, mean: [0.0727, 0.0987, 0.0331], rough: 0.66, cover: 0.23, cells: [{ uv: [0.0, 0.0, 0.5, 0.5], size: [1.5, 1.5], anchor: [0.462, 0.0] }, { uv: [0.5, 0.0, 1.0, 0.5], size: [1.5, 1.5], anchor: [0.543, 0.0] }, { uv: [0.0, 0.5, 0.5, 1.0], size: [1.5, 1.5], anchor: [0.436, 0.0] }, { uv: [0.5, 0.5, 1.0, 1.0], size: [1.5, 1.5], anchor: [0.524, 0.0] }] },
  birch_boughs: { layer: 11, mean: [0.0838, 0.1085, 0.0327], rough: 0.64, cover: 0.143, cells: [{ uv: [0.0, 0.0, 0.5, 0.5], size: [1.3, 1.3], anchor: [0.401, 0.0] }, { uv: [0.5, 0.0, 1.0, 0.5], size: [1.3, 1.3], anchor: [0.633, 0.0] }, { uv: [0.0, 0.5, 0.5, 1.0], size: [1.3, 1.3], anchor: [0.563, 0.0] }, { uv: [0.5, 0.5, 1.0, 1.0], size: [1.3, 1.3], anchor: [0.521, 0.0] }] },
  spruce_boughs: { layer: 12, mean: [0.0392, 0.0649, 0.0314], rough: 0.75, cover: 0.341, cells: [{ uv: [0.0, 0.0, 0.5, 0.5], size: [1.5, 1.5], anchor: [0.5, 0.0] }, { uv: [0.5, 0.0, 1.0, 0.5], size: [1.5, 1.5], anchor: [0.5, 0.0] }, { uv: [0.0, 0.5, 0.5, 1.0], size: [1.5, 1.5], anchor: [0.5, 0.0] }, { uv: [0.5, 0.5, 1.0, 1.0], size: [1.5, 1.5], anchor: [0.5, 0.0] }] },
} as const satisfies Record<string, CardFacts>;

export type TileName = keyof typeof TILES;
export type CardName = keyof typeof CARDS;
