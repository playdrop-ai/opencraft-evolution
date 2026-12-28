/** The only door between the simulation and the world. src/world implements it; tests use a tiny fake. */
import type { BlockState, Face, Vec3, WorldView } from "../contract";

/** Collision box inside one cell, 0..1 on each axis (a fence may be taller than 1). */
export interface Box { readonly x0: number; readonly y0: number; readonly z0: number; readonly x1: number; readonly y1: number; readonly z1: number }
export interface RayHit { x: number; y: number; z: number; face: Face; distance: number }

export interface WorldPort extends WorldView {
  /** Writes one cell, relights and marks meshes. Returns false when the cell cannot be written. */
  setBlock(x: number, y: number, z: number, state: BlockState): boolean | void;
  /** Collision boxes of the block at a cell, relative to that cell. Empty for air, plants and liquids. */
  boxesAt(x: number, y: number, z: number): readonly Box[];
  /** First block along a unit direction, using its visible shape. Air and liquids are passed through. */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): RayHit | null;
  /** Region name at a column, if the generator knows it. */
  regionAt?(x: number, z: number, y?: number): string;
  /** The hall under the camp, if this world has one. */
  readonly deep?: DeepHint;
  /** Per Waylamp, ground cells beside its trail from the lamp back to the camp. */
  readonly roads?: readonly (readonly Vec3[])[];
  /** Landmarks close to the start, so the guide can name one. */
  readonly landmarks?: readonly { readonly kind: string; readonly x: number; readonly y: number; readonly z: number }[];
}

/** The hall under the camp: its lamp, the tops of its pillars, and the camp cell the way down starts from. */
export interface DeepHint extends SiteHint {
  readonly braziers: readonly Vec3[]; readonly plate: Vec3; readonly hammock: Vec3; readonly basket: Vec3;
  readonly lid: { readonly low: number; readonly high: number };
}
/** A generated Waylamp: its lamp cell and the empty cells on its four plinths. `layout.waylamps` in src/world fits. */
export interface SiteHint { x: number; y: number; z: number; braziers?: readonly Vec3[] }
