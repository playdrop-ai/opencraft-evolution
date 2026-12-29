/**
 * What the six variant bits of a block state mean, per shape. This is part of the save format: never change a bit.
 *
 *  facing  bits 0-1   0 +X, 1 -X, 2 +Z, 3 -Z (the way the block's front looks)
 *  half    bit 2      1 = upper half of the cell
 *  stair   bits 0-1   facing = the side with the full-height step; bit 2 = upside down
 *  door    bits 0-1   facing = the side of the cell the closed leaf stands on; bit 2 = open; bit 3 = upper cell;
 *                     bit 4 = hinge on the other side
 *  gate    bits 0-1   facing = the way its leaves swing when it opens, across the line of the fence; bit 2 = open
 *  hatch   bits 0-1   facing = away from the side its hinge is on; bit 2 = open; bit 3 = in the upper half of the cell
 *  ladder  bits 0-1   facing = away from the wall it hangs on (ladder, vines)
 *  torch   bit 2      1 = leans from a wall, and then bits 0-1 facing = away from that wall; 0 = stands on the floor
 *  lamp    bit 2      1 = hangs from the block above
 *  flag    bits 0-1   facing = the way the cloth points
 *  chest, station bits 0-1   facing = front
 *  bed     bits 0-1   facing = from the foot toward the head; bit 2 = the head cell. The foot cell is the one that was aimed at
 *  cube    bits 0-1   only for blocks with `turn`: "axis" 0 upright, 1 along X, 2 along Z; "front" = facing (furnace, pumpkin, jack-o'-lantern)
 *  plant, crop bits 0-2   only for blocks with `stages`: how far it has grown, 0 = just sown
 *  leaves  bit 0      1 = set by a player, never falls by itself
 *  farmland bit 0     1 = wet
 *  liquid  bits 0-2   0 = still and full, 1-7 = flowing, higher is shallower; bit 3 = falling
 *  pane, rail, wall   none; arms follow the neighbours
 *  flat, layer        none
 *  any     bit 5      1 = dimmed: the block keeps its place but gives no light. A cold furnace has it, a burning one does not
 */
import { makeState, stateId, stateVariant, type BlockState } from "../contract";

export type Facing = 0 | 1 | 2 | 3;
export const FACING_X: readonly number[] = [1, -1, 0, 0];
export const FACING_Z: readonly number[] = [0, 0, 1, -1];
export const opposite = (f: Facing): Facing => (f ^ 1) as Facing;
/** The facing whose direction is closest to (dx, dz). */
export function facingToward(dx: number, dz: number): Facing {
  return Math.abs(dx) >= Math.abs(dz) ? (dx >= 0 ? 0 : 1) : (dz >= 0 ? 2 : 3);
}

export const V_UPPER = 4;        // half, stair (upside down), lamp (hanging)
export const V_OPEN = 4;         // door, gate, hatch
export const V_HIGH = 8;         // hatch
export const V_DOOR_TOP = 8;
export const V_DOOR_FLIP = 16;
export const V_FALLING = 8;      // liquid
export const V_WALL = 4;         // torch
export const V_HEAD = 4;         // bed
export const V_KEPT = 1;         // leaves
export const V_WET = 1;          // farmland
export const AXIS_Y = 0, AXIS_X = 1, AXIS_Z = 2;   // logs and hay
export const V_DIMMED = 32;

export const facingOf = (s: BlockState): Facing => (stateVariant(s) & 3) as Facing;
export const withFacing = (id: number, f: Facing, extra = 0): BlockState => makeState(id, f | extra);
export const isUpper = (s: BlockState): boolean => (stateVariant(s) & V_UPPER) !== 0;
export const isOpen = (s: BlockState): boolean => (stateVariant(s) & V_OPEN) !== 0;
export const toggleOpen = (s: BlockState): BlockState => makeState(stateId(s), stateVariant(s) ^ V_OPEN);
/** Surface height in sixteenths for liquid levels 0-7. */
export const LIQUID_HEIGHT = [14, 12, 11, 9, 7, 5, 4, 2] as const;
export const liquidLevel = (s: BlockState): number => stateVariant(s) & 7;
export const isFalling = (s: BlockState): boolean => (stateVariant(s) & V_FALLING) !== 0;
export const liquidState = (id: number, level: number, falling = false): BlockState => makeState(id, (level & 7) | (falling ? V_FALLING : 0));
