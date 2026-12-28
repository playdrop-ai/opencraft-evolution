/** Block-state questions the rules ask. What each variant bit means is owned by src/world/variants.ts. */
import { stateId, stateVariant, makeState, type BlockState } from "../contract";
import { BLOCK, WOODS, blockDef } from "../content/blocks";
import { FACING_X, FACING_Z, V_DIMMED, V_HEAD, facingOf, facingToward, isOpen, type Facing } from "../world/variants";
import { cos, sin } from "./num";

export * from "../world/variants";

/** Facing closest to where a maker looks. */
export const lookFacing = (yaw: number): Facing => facingToward(-sin(yaw), -cos(yaw));
export const facingStep = (f: Facing): [number, number] => [FACING_X[f], FACING_Z[f]];

export const AIR = 0;
export const WATER = BLOCK.water, LAVA = BLOCK.lava, GLOWSPRING = BLOCK.glowspring;
export const WAYLAMP_DARK = BLOCK.waylamp_dark, WAYLAMP_LIT = BLOCK.waylamp_lit;
export const isLiquid = (s: BlockState) => blockDef(s).shape === "liquid";
const LAMPS: ReadonlySet<number> = new Set([BLOCK.torch, BLOCK.lantern, BLOCK.campfire, BLOCK.brazier]);
/** A light somebody can carry, set down and light again. Flags, furnaces and the great Waylamps are not in this set. */
export const isLamp = (s: BlockState) => LAMPS.has(stateId(s));
/** Keeps its place but gives no light until somebody rekindles it. */
export const isDimmed = (s: BlockState) => (stateVariant(s) & V_DIMMED) !== 0;
export const setDimmed = (s: BlockState, on: boolean): BlockState =>
  makeState(stateId(s), on ? stateVariant(s) | V_DIMMED : stateVariant(s) & ~V_DIMMED);
/** Cells a new block may take over. */
export const isReplaceable = (s: BlockState) => blockDef(s).yields === true;
const FLIMSY: ReadonlySet<string> = new Set(["door", "gate", "hatch", "lamp", "flat", "bed", "station", "chest"]);
/** Something a torch, a lamp or a door can stand on or hang from. */
export const isSturdy = (s: BlockState) => { const d = blockDef(s); return d.solid && !FLIMSY.has(d.shape) && d.family !== "leaf"; };
/** A side wide enough for a wall torch or a ladder: a fence, a pane or a slab has none. */
export const hasSide = (s: BlockState) => isSturdy(s) && (blockDef(s).shape === "cube" || blockDef(s).shape === "stair");
/** What stands taller than its cell, so that nobody walks over it: a fence, a wall, a gate that is shut. */
export const isFenced = (s: BlockState): boolean => { const { shape } = blockDef(s); return shape === "rail" || shape === "wall" || (shape === "gate" && !isOpen(s)); };
/** A gate or a trapdoor that stands open: solid by the table, but nothing to stand on. */
export const isAjar = (s: BlockState): boolean => { const { shape } = blockDef(s); return (shape === "gate" || shape === "hatch") && isOpen(s); };
/** What a body climbs: ladders and vines, and an open trapdoor that stands right above a ladder on the same wall, so that a shaft can be shut. */
export const isRung = (s: BlockState, below: BlockState): boolean =>
  blockDef(s).climb === true || (blockDef(s).shape === "hatch" && isOpen(s) && blockDef(below).climb === true && facingOf(below) === facingOf(s));
/** Sand and its like stay up only while something is below. */
const LOOSE: ReadonlySet<number> = new Set([BLOCK.sand, BLOCK.red_sand, BLOCK.gravel]);
export const isLoose = (s: BlockState) => LOOSE.has(stateId(s));
const LEAVES: ReadonlySet<number> = new Set(WOODS.map((w) => BLOCK[`${w}_leaves`])), LOGS: ReadonlySet<number> = new Set(WOODS.map((w) => BLOCK[`${w}_log`]));
export const isLeaves = (s: BlockState) => LEAVES.has(stateId(s));
export const isLog = (s: BlockState) => LOGS.has(stateId(s));
/** The other cell of a bed, and whether a cell of it is the head. */
export const isHead = (s: BlockState) => (stateVariant(s) & V_HEAD) !== 0;
export const bedStep = (s: BlockState): [number, number] => { const [x, z] = facingStep(facingOf(s)); return isHead(s) ? [-x, -z] : [x, z]; };
