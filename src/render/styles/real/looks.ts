/** Turns the shared art bible into numbers the physically based shader reads: one row per block side. */
import * as THREE from "three/webgpu";
import { BLOCKS, WOODS, type BlockDef } from "../../../content/blocks";
import { itemTones, STOCK, surfaceFor, type Slot } from "../../../art/bible";
import { DRAWN } from "./drawn";
import { RECIPES, RECIPE_NAMES, type RecipeName } from "./recipes";
import { WEAR } from "./rims";
import { naturalTones, subdued, tonesOf } from "./natural";
import { linear } from "./tsl";

export const SLOTS: readonly Slot[] = ["side", "top", "bottom"];
export const ROWS = BLOCKS.length * SLOTS.length;
export const RAMP_WIDTH = 32;
/** Texels per row in the number table. */
export const COLUMNS = 6;

/** How a tile is kept from repeating: slid by noise, kept on the block grid, mirrored per block, or slid sideways only. */
const FREE = 0, GRID = 1, FLIP = 2, LEVEL = -1;
const FIXED: Partial<Record<RecipeName, number>> = {
  brickLong: GRID, brickSmall: GRID, boards: GRID, tile: GRID, lip: GRID, weave: GRID, cloth: GRID, coil: GRID, rings: FLIP, beam: FLIP, planed: FLIP, beaten: FLIP, paper: GRID,
  reed: FLIP, bellcap: FLIP, thistle: FLIP, fern: FLIP, berryBush: FLIP, broom: FLIP, lampwort: FLIP, ladder: GRID,
};

/** side / top / bottom. Missing entries repeat the side. What is not here is known by its drawing, see drawn.ts. */
const PICK: Record<string, [RecipeName, RecipeName?, RecipeName?]> = {
  dirt: ["soil"], coarse_dirt: ["soil"], grass_block: ["soil", "moss", "soil"], forest_floor: ["soil", "peat", "soil"], snowy_grass: ["soil", "frost", "soil"], snow_block: ["frost"], snow_layer: ["frost"],
  sand: ["sandBeds", "ripple", "sandBeds"], red_sand: ["sandBeds", "ripple", "sandBeds"], gravel: ["soil"], clay: ["clay"], mud: ["peat"],
  stone: ["slab", "slabTop", "slabTop"], granite: ["slabTop"], diorite: ["slabTop"], andesite: ["slabTop"], limestone: ["chalk"], dark_stone: ["slab", "slabTop", "slabTop"], obsidian: ["crust"], bedrock: ["crust"],
  sandstone: ["bands", "slabTop", "slabTop"], red_sandstone: ["bands", "slabTop", "slabTop"],
  oak_log: ["barkPlates", "rings", "rings"], birch_log: ["barkRopes", "rings", "rings"], spruce_log: ["barkScales", "rings", "rings"],
  oak_leaves: ["leafBroad"], birch_leaves: ["leafBroad"], spruce_leaves: ["needles"],
  // Each mineral grows in a shape of its own.
  coal_ore: ["coalBeds"], iron_ore: ["grownBranches"], copper_ore: ["grownBranches"], gold_ore: ["crossedBlades"], diamond_ore: ["crossedBlades"], umbrite_ore: ["openFolds"],
  stone_bricks: ["brickLong"], mossy_stone_bricks: ["brickLong"], bricks: ["brickSmall"], glass: ["paper"], glass_pane: ["paper"], amber_glass: ["paper"], ice: ["paper"],
  white_wool: ["cloth"], red_wool: ["cloth"], yellow_wool: ["cloth"], green_wool: ["cloth"], blue_wool: ["cloth"], signal_flag: ["cloth"], thatch: ["thatch"], ladder: ["ladder"],
  waylamp_dark: ["beaten"], waylamp_lit: ["beaten"], water: ["paper"], lava: ["paper"], glowspring: ["paper"],
};
for (const wood of WOODS) { for (const part of ["planks", "slab", "stairs"]) PICK[`${wood}_${part}`] = ["boards"]; PICK[`${wood}_fence`] = ["planed"]; }
// Slabs and steps are made like the wall they are cut from.
for (const [part, whole] of [["stone_brick", "stone_bricks"], ["brick", "bricks"], ["sandstone", "sandstone"]]) PICK[`${part}_slab`] = PICK[`${part}_stairs`] = PICK[whole];
/** Light given off by the accent parts of a surface, and by the whole of it. */
const EMIT: Record<string, [accent: number, whole: number]> = { umbrite_ore: [0.8, 0], waylamp_lit: [0, 6], glowspring: [0, 0.8], lava: [0, 5] };
/** Lamps whose light sits behind glass in one part of the block: height where it starts, in block shares. */
const GLASS_FROM: Record<string, number> = { waylamp_lit: 0.62 };
/** Share of light that comes out on the far side of thin things. */
const THIN: Partial<Record<BlockDef["family"], number>> = { leaf: 0.55, plant: 0.6, cloth: 0.12 };
/** Moss takes to rough, damp mineral and wood; dust settles on made things. */
const MOSSY: Partial<Record<BlockDef["family"], number>> = { rock: 0.8, seam: 0.6, wood: 0.5, earth: 0.42 };
/** Pale and dry rock stays clean, so that a cliff keeps its colour. */
const CLEAN: Record<string, number> = { limestone: 0.12, sandstone: 0.12, red_sandstone: 0.12, diorite: 0.2, stone: 0.45, bricks: 0.3, clay: 0.15, snow_block: 0, snow_layer: 0, snowy_grass: 0.1 };

/** How snow and rime lie on a block: all over the ground, on the rough parts of bare rock, in the joints of what is laid by hand. */
const HOLD = (b: BlockDef): number => (b.family === "earth" || b.family === "sand" ? 1 : WEAR[b.id].blur ? 0.5 : 0);

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Tones that this style paints itself: the Waylamp is cream stone, dark or lit, and only its lens is glass. An ore has the colour of what is dug from it, for its stone is painted apart. */
const OWN_TONES: Record<string, readonly string[]> = {
  waylamp_dark: STOCK.cream.tones, waylamp_lit: STOCK.cream.tones, coal_ore: itemTones("coal"), iron_ore: itemTones("raw_iron"), copper_ore: itemTones("raw_copper"), gold_ore: itemTones("raw_gold"), diamond_ore: itemTones("diamond"), umbrite_ore: itemTones("umbrite"),
};
export interface LookTables { ramp: THREE.DataTexture; numbers: THREE.DataTexture; /** Mean colour and emission per block, for bounce light. */ mean: Float32Array }

export function buildLooks(): LookTables {
  const ramp = new Uint16Array(RAMP_WIDTH * ROWS * 4), numbers = new Float32Array(COLUMNS * ROWS * 4), mean = new Float32Array(BLOCKS.length * 3 * 8);
  for (const block of BLOCKS) for (let s = 0; s < 3; s++) {
    const row = block.id * 3 + s, spec = surfaceFor(block.id, SLOTS[s]), recipes = PICK[block.key] ?? ["soil"], name = recipes[s] ?? recipes[0], recipe = RECIPES[name];
    // Ground in section is made of two earths. The second, rust, lives in the row of the bottom side.
    const second = "layered" in recipe && recipes[0] === "beds" && s === 0, paint = s === 2 && recipes[0] === "beds" ? STOCK.rustbed.tones : OWN_TONES[block.key] ?? spec.tones;
    const metal = OWN_TONES[block.key] ? 0 : spec.metal, sum = [0, 0, 0];
    // Real matter where the table knows it. The second earth of a cut bank is the same soil, stonier.
    const tones = paint === STOCK.rustbed.tones ? tonesOf("coarse") : naturalTones(block.key, s) ?? paint.map((t) => (metal > 0.4 ? linear(t) : subdued(linear(t))));
    for (let i = 0; i < RAMP_WIDTH; i++) {
      const x = (i / (RAMP_WIDTH - 1)) * 3, k = Math.min(2, Math.floor(x)), f = x - k;
      for (let c = 0; c < 3; c++) {
        // Mix in a perceptual space so that the middle of a ramp does not turn muddy.
        const v = lerp(Math.sqrt(tones[k][c]), Math.sqrt(tones[k + 1][c]), f) ** 2;
        ramp[(row * RAMP_WIDTH + i) * 4 + c] = THREE.DataUtils.toHalfFloat(v); sum[c] += v / RAMP_WIDTH;
      }
      ramp[(row * RAMP_WIDTH + i) * 4 + 3] = THREE.DataUtils.toHalfFloat(1);
    }
    const [accentGlow, wholeGlow] = EMIT[block.key] ?? [0, 0], accent = subdued(linear(spec.accent)), glowTint = linear(spec.accent);
    numbers.set([
      RECIPE_NAMES.indexOf(name), 1 / recipe.span, DRAWN[block.id] ? 0 : recipe.depth * (0.5 + spec.relief), "layered" in recipe ? LEVEL : FIXED[name] ?? FREE,
      spec.rough, metal, block.key === "spruce_leaves" ? 0.31 : THIN[block.family] ?? 0, accentGlow,
      ...(accentGlow > 0 ? glowTint : accent), DRAWN[block.id] ? 0 : CLEAN[block.key] ?? MOSSY[block.family] ?? 0,
      wholeGlow, block.family === "earth" || block.family === "sand" ? 1 : block.family === "rock" ? 0.7 : block.family === "wood" ? 0.5 : 0.25, "cutout" in recipe && !DRAWN[block.id] ? 1 : 0, GLASS_FROM[block.key] ?? 0,
      second ? 1 : 0, ...linear(STOCK.pebble.tones[2]).map((v) => v * 0.7),
      // Whether near faces of this block may be drawn as shaped sheets instead, and whether it shows its drawing.
      WEAR[block.id].blur ? 1 : 0, WEAR[block.id].split, HOLD(block), DRAWN[block.id] ? 1 : 0,
    ], row * COLUMNS * 4);
    // Emission seen by the bounce light volume. It is far below the true surface value: lamps are small and sampled apart.
    const g = block.glow, top = Math.max(...g), k = top > 0 ? 0.35 * (top / 15) ** 1.5 : 0, lit = g.map((v) => (top ? (v / top) ** 1.6 * k : 0));
    mean.set([sum[0], sum[1], sum[2], THIN[block.family] ?? 0, lit[0], lit[1], lit[2], block.bucket === "opaque" ? 1 : 0], row * 8);
  }
  const rampTexture = new THREE.DataTexture(ramp, RAMP_WIDTH, ROWS, THREE.RGBAFormat, THREE.HalfFloatType);
  rampTexture.name = "real-ramp"; rampTexture.magFilter = rampTexture.minFilter = THREE.LinearFilter; rampTexture.needsUpdate = true;
  const numberTexture = new THREE.DataTexture(numbers, COLUMNS, ROWS, THREE.RGBAFormat, THREE.FloatType);
  numberTexture.name = "real-numbers"; numberTexture.magFilter = numberTexture.minFilter = THREE.NearestFilter; numberTexture.needsUpdate = true;
  return { ramp: rampTexture, numbers: numberTexture, mean };
}
