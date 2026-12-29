/**
 * The true shape of blocks that share their cell with air, for the rays that look for a lamp: doors, hatches, slabs, stairs, fences, walls, gates, beds and chests. They are the boxes the
 * world itself draws (`world/shapes.ts`), so what stops the light of a torch is what one sees standing there.
 *
 * Nothing is kept for each cell. Which way a block looks is part of its line among the matters (`occupancy.ts`). What a fence, a wall or a stair owes to those beside it is asked of them when
 * a ray comes by: so it is right at once when one of them comes or goes, and the grid of cells takes no more memory than before.
 */
import { blockDef, type Shape } from "../../../content/blocks";
import type { BlockState } from "../../../contract";
import { ShapeCode } from "../../../world/blockinfo";
import { linksTo, modelOf, type Part } from "../../../world/shapes";
import { facingOf, isOpen, isUpper } from "../../../world/variants";

/** Blocks with a shape of their own, and in how many ways each can turn out by what stands beside it: stairs by their corner, a fence and a wall by the sides they reach toward. */
const WAYS: Partial<Record<Shape, number>> = { half: 1, hatch: 1, bed: 1, door: 1, chest: 1, gate: 1, stair: 5, rail: 16, wall: 16 };
/** Two that are simpler here than they look. A floor of chests is no sieve, so a chest reaches the sides of its cell, and nobody looks for a torch under a bed. */
const PLAIN: Partial<Record<Shape, readonly Part[]>> = { chest: [[0, 0, 0, 16, 14, 16]], bed: [[0, 0, 0, 16, 9, 16]] };

/** The boxes of a block state in sixteenths, or none where it has no shape of its own. `links`: as `linksAt` in the world tells them. */
export function partsOf(state: BlockState, links = 0): readonly Part[] {
  const { shape } = blockDef(state); return WAYS[shape] === undefined ? [] : PLAIN[shape] ?? modelOf(state, links).parts;
}
const named = (parts: readonly Part[]): string => parts.map((p) => p.join()).sort().join("|");
/** The same for two states that stand there alike. */
export const nameOf = (state: BlockState): string => named(partsOf(state));

/** The side of its cell on which the leaf of a door or of an open hatch stands, as `facing` counts them, or -1. Open or shut makes no difference: a door that is open has its leaf on another side. */
export function leafOf(state: BlockState): number {
  const { shape } = blockDef(state); if (shape !== "door" && !(shape === "hatch" && isOpen(state))) return -1;
  const [x0, , z0, x1, , z1] = modelOf(state).parts[0]; return x1 - x0 < z1 - z0 ? (x0 ? 0 : 1) : z0 ? 2 : 3;
}

/** Stairs by the way they look and by their half, from 1 on. */
const stairOf = (state: BlockState): number => (blockDef(state).shape === "stair" ? 1 + facingOf(state) + (isUpper(state) ? 4 : 0) : 0);
/** What a block is to those beside it, in a byte: whether a fence reaches toward it along x and along z, the same for a wall, and from the fifth bit on which stair it is. */
export function besideOf(state: BlockState): number {
  return (linksTo(ShapeCode.Rail, state, 0) ? 1 : 0) | (linksTo(ShapeCode.Rail, state, 2) ? 2 : 0) | (linksTo(ShapeCode.Wall, state, 0) ? 4 : 0) | (linksTo(ShapeCode.Wall, state, 2) ? 8 : 0) | (stairOf(state) << 4);
}
/** Whether a block turns out by what stands beside it: 0 no, 1 a fence, 2 a wall, and from 3 on stairs, two more than `stairOf`. */
export function turnsOf(state: BlockState): number { const { shape } = blockDef(state); return shape === "rail" ? 1 : shape === "wall" ? 2 : shape === "stair" ? 2 + stairOf(state) : 0; }

/** The same body out of fewer boxes: each grows as far as the body goes, and one that lies in another is left out. The two arms of a fence become one rail right through its post. */
export function fewest(parts: readonly Part[]): Part[] {
  const has = (x: number, y: number, z: number): boolean => parts.some((p) => x >= p[0] && y >= p[1] && z >= p[2] && x < p[3] && y < p[4] && z < p[5]);
  const full = (b: readonly number[]): boolean => { for (let x = b[0]; x < b[3]; x++) for (let y = b[1]; y < b[4]; y++) for (let z = b[2]; z < b[5]; z++) if (!has(x, y, z)) return false; return true; };
  const grown = parts.map((p) => {
    const b = [...p];
    for (const k of [0, 1, 2]) {
      for (; b[k] > 0; b[k]--) { const next = [...b]; next[k] = b[k] - 1; next[k + 3] = b[k]; if (!full(next)) break; }
      for (; b[k + 3] < 16; b[k + 3]++) { const next = [...b]; next[k] = b[k + 3]; next[k + 3] = b[k + 3] + 1; if (!full(next)) break; }
    }
    return b as unknown as Part;
  });
  const within = (a: Part, b: Part): boolean => a[0] >= b[0] && a[1] >= b[1] && a[2] >= b[2] && a[3] <= b[3] && a[4] <= b[4] && a[5] <= b[5];
  return grown.filter((a, i) => !grown.some((b, k) => k !== i && within(a, b) && (k < i || !within(b, a))));
}

/** Boxes in metres from the low corner of a cell, six numbers each: x0, y0, z0, x1, y1, z1. */
export type Body = readonly number[];
export interface Shapes {
  /** By matter: its first body in the list, or -1. Where it turns with those beside it the others follow, in the order of its links. */
  readonly first: Int16Array;
  /** By matter: see `turnsOf` and `besideOf`. */
  readonly turns: Uint8Array; readonly beside: Uint8Array;
  readonly bodies: readonly Body[];
}
/** `states`: one for each matter. Those that look alike, as fences of different wood do, share their bodies. */
export function shapesOf(states: readonly BlockState[]): Shapes {
  const bodies: Body[] = [], known = new Map<string, number>(), first = new Int16Array(states.length).fill(-1);
  states.forEach((state, i) => {
    const ways = WAYS[blockDef(state).shape]; if (ways === undefined) return;
    const all = Array.from({ length: ways }, (_, links) => partsOf(state, links)), key = all.map(named).join("/"); let at = known.get(key);
    if (at === undefined) { at = bodies.length; known.set(key, at); for (const parts of all) bodies.push(fewest(parts).flatMap((p) => p.map((v) => v / 16))); }
    first[i] = at;
  });
  return { first, turns: Uint8Array.from(states, turnsOf), beside: Uint8Array.from(states, besideOf), bodies };
}
/** The bodies for the shader, four numbers a line: for each of them the line of its first box and how many there are, and behind all of those the boxes, two lines each. `at`: the line where this begins. */
export function shapeLines({ bodies }: Shapes, at: number): number[] {
  const heads: number[] = [], boxes: number[] = [];
  for (const b of bodies) {
    heads.push(at + bodies.length + boxes.length / 4, b.length / 6, 0, 0);
    for (let i = 0; i < b.length; i += 6) boxes.push(b[i], b[i + 1], b[i + 2], 0, b[i + 3], b[i + 4], b[i + 5], 0);
  }
  return heads.concat(boxes);
}

/** A box in the cell where a ray starts counts from this far off, in metres: one that starts on its skin or inside of it is not stopped by it. */
export const SKIN = 1e-4;
/** How much of its cell the leaf of a door or of an open hatch takes, in metres. */
export const LEAF_DEEP = 3 / 16;
/**
 * How far off a ray meets a body that stands in the cell x, y, z, or -1. The plain code for what `pierced` in tracer.ts does. `begins`: the ray starts in this cell. Into any other it comes from
 * outside, and there a leaf stops it that lies right on the border it starts from. `lamp`: the ray ends in a flame, and a box that the flame itself is in does not hide it.
 */
export function meets(body: Body, x: number, y: number, z: number, ox: number, oy: number, oz: number, vx: number, vy: number, vz: number, end: number, begins: boolean, lamp: boolean): number {
  let first = -1; const least = begins ? SKIN : -SKIN;
  for (let i = 0; i < body.length; i += 6) {
    const ax = (body[i] + x - ox) / vx, ay = (body[i + 1] + y - oy) / vy, az = (body[i + 2] + z - oz) / vz, bx = (body[i + 3] + x - ox) / vx, by = (body[i + 4] + y - oy) / vy, bz = (body[i + 5] + z - oz) / vz;
    const near = Math.max(Math.min(ax, bx), Math.min(ay, by), Math.min(az, bz)), far = Math.min(Math.max(ax, bx), Math.max(ay, by), Math.max(az, bz));
    if (near > least && near < far && near < end && (!lamp || far < end) && (first < 0 || near < first)) first = Math.max(near, SKIN);
  }
  return first;
}
