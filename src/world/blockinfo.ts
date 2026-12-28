/** Flat per-block tables, so the light and mesh loops never touch objects. Index is the block id. */
import { BLOCK, BLOCKS, type BlockDef } from "../content/blocks";

const N = 1024;
/** The shapes of the block table, and `Low`: farmland, a cube whose top lies a sixteenth lower. */
export const enum ShapeCode { Cube, Half, Stair, Pane, Rail, Wall, Door, Plant, Crop, Torch, Ladder, Lamp, Flat, Layer, Bed, Chest, Liquid, Station, Low, Air, Gate, Hatch }
export const enum BucketCode { Opaque, Cutout, Glass, Liquid }

const SHAPES: Record<BlockDef["shape"], ShapeCode> = {
  cube: ShapeCode.Cube, half: ShapeCode.Half, stair: ShapeCode.Stair, pane: ShapeCode.Pane, rail: ShapeCode.Rail, wall: ShapeCode.Wall,
  door: ShapeCode.Door, plant: ShapeCode.Plant, crop: ShapeCode.Crop, torch: ShapeCode.Torch, ladder: ShapeCode.Ladder, lamp: ShapeCode.Lamp,
  flat: ShapeCode.Flat, layer: ShapeCode.Layer, bed: ShapeCode.Bed, chest: ShapeCode.Chest, liquid: ShapeCode.Liquid, station: ShapeCode.Station, gate: ShapeCode.Gate, hatch: ShapeCode.Hatch,
};
const BUCKETS: Record<BlockDef["bucket"], BucketCode> = {
  opaque: BucketCode.Opaque, cutout: BucketCode.Cutout, glass: BucketCode.Glass, liquid: BucketCode.Liquid,
};

export const SHAPE = new Uint8Array(N).fill(ShapeCode.Air);
export const BUCKET = new Uint8Array(N);
/** 1 for a full cube that hides whatever is behind it. */
export const OPAQUE = new Uint8Array(N);
/** Light lost per cell: 0 clear air (an open sky beam stays at 15), 1 leaves and liquids, 15 where no light can be. */
export const FADE = new Uint8Array(N);
/** Emitted light as r << 8 | g << 4 | b, the low bits of the contract's light word. */
export const GLOW = new Uint16Array(N);
export const SOLID = new Uint8Array(N);
/** Moves in the wind: leaves, plants and hanging cloth. */
export const SWAYS = new Uint8Array(N);

for (const b of BLOCKS) {
  const air = b.id === 0;
  SHAPE[b.id] = air ? ShapeCode.Air : b.id === BLOCK.farmland ? ShapeCode.Low : SHAPES[b.shape];
  BUCKET[b.id] = BUCKETS[b.bucket];
  OPAQUE[b.id] = SHAPE[b.id] === ShapeCode.Cube && b.bucket === "opaque" ? 1 : 0;
  FADE[b.id] = OPAQUE[b.id] || SHAPE[b.id] === ShapeCode.Low ? 15 : b.family === "leaf" || (b.shape === "liquid" && !air) ? 1 : 0;
  GLOW[b.id] = (b.glow[0] << 8) | (b.glow[1] << 4) | b.glow[2];
  SOLID[b.id] = b.solid ? 1 : 0;
  SWAYS[b.id] = b.family === "leaf" || b.shape === "plant" || b.shape === "crop" ? 1 : 0;
}
/** Light given off by a block state. The top variant bit marks a dimmed lamp. */
export const glowOf = (state: number): number => ((state & 0x8000) !== 0 ? 0 : GLOW[state & 1023]);
export const BLOCK_COUNT = BLOCKS.length;
