/**
 * What a block shows on a side, for shaders: the table of src/art/shown.ts as a texture, and the way from the mesh to the
 * drawing. Voxel and Toon read it; the layers are those of `PLACES` in src/art/layers.ts.
 */
import * as THREE from "three/webgpu";
import { PLACES } from "../../art/layers";
import { CARRIED, shownTable, TABLE_WIDE } from "../../art/tiles/pack";
import { BLOCKS } from "../../content/blocks";
import { V_DIMMED } from "../../world/variants";
import { waveWake } from "../moments/wave";
import type { N, TerrainVertex } from "../types";
import { abs, dot, float, floor, hash3, int, ivec2, max, mix, mod, select, step, textureLoad, vec2, vec3, vec4 } from "./tsl";

let shared: THREE.DataTexture | null = null;
function table(): THREE.DataTexture {
  if (shared) return shared;
  shared = new THREE.DataTexture(shownTable(PLACES) as Uint8Array<ArrayBuffer>, TABLE_WIDE, BLOCKS.length, THREE.RGBAFormat, THREE.UnsignedByteType);
  shared.name = "surface-table"; shared.needsUpdate = true;
  return shared;
}
const bits = (word: N, from: number, count: number): N => mod(floor(word.div(2 ** from)), 2 ** count);
const row = (column: N, block: N): N => textureLoad(table(), ivec2(int(column), int(block))).mul(255).add(0.5).floor();
const differ = (a: N, b: N): N => abs(a.sub(b));

export interface SurfaceLookup {
  /** int: texture layer for this fragment. */
  layer: N;
  /** float 0..1: how strongly the block shines. */
  glow: N;
  /** 0..1: 1 where the block itself lies on its side here, as a log that was laid down. Not the turns from cell to cell. */
  turned: N;
  /** int: index into the family list of src/content/blocks.ts, earth 0 to liquid 10. */
  family: N;
  /**
   * vec3 of 0 and 1 for a cell of the face (floor of the mesh uv): how its drawing lies there. x swaps the two directions,
   * then y and z turn them round. Feed it to `onTile` and `toMesh`. A wide field of one material lies differently in every cell.
   */
  lies: (cell: N) => N;
}

/** How a drawing lies on a face, before any turning of its own: the first row is up, and faces 0 and 5 run from right to left. */
const upright = (face: N): N => vec2(select(face.equal(int(0)).or(face.equal(int(5))), float(1), float(0)), select(face.equal(int(2)).or(face.equal(int(3))), float(0), float(1)));
/** `turn` 0..3 quarter turns and `mirror`, folded together with the way the face runs. */
function folded(first: N, turn: N, mirror: N): N {
  const swap = mod(turn, 2), from = vec2(differ(first.x, mirror), first.y), after = mix(from, from.yx, swap);
  return vec3(swap, differ(after.x, step(1.5, turn)), differ(after.y, step(abs(turn.sub(1.5)), 0.6)));
}
/** A place inside a cell, 0..1 along the mesh, on the drawing: from the left and from the top. */
export const onTile = (lies: N, at: N): N => { const p = mix(at, at.yx, lies.x); return mix(p, p.oneMinus(), lies.yz); };
/** The same for a texel number, 0 to 15. */
export const onTexel = (lies: N, texel: N): N => { const p = mix(texel, texel.yx, lies.x); return mix(p, float(15).sub(p), lies.yz); };
/** Four values that belong to the left, right, upper and lower side of a drawn texel, as the mesh counts: -u, +u, -v, +v. */
export const toMesh = (lies: N, s: N): N => { const x = mix(s.xy, s.yx, lies.y), y = mix(s.zw, s.wz, lies.z); return mix(vec4(x, y), vec4(y, x), lies.x); };

/**
 * float: 0 on a lamp or a fire that is out, else 1. Every style multiplies the light a block gives by this. While
 * the front of a wave of light passes, lamps that are out flicker up and glowing plants flare; then it is the truth again.
 */
export const awake = (v: TerrainVertex): N => select(v.variant.bitAnd(int(V_DIMMED)).equal(int(0)), float(1), float(0)).add(waveWake(v.worldPosition));

/** Reads the table for the current fragment. */
export function surfaceLookup(v: TerrainVertex): SurfaceLookup {
  const entry = row(v.variant.mul(8).add(v.face), v.block).toVar(), first = upright(v.face).toVar();
  const loose = bits(entry.z, 3, 2).toVar(), turn = bits(entry.z, 0, 2).toVar(), mirror = bits(entry.z, 2, 1).toVar(), plane = floor(dot(v.worldPosition, abs(v.normal)).add(0.5)).add(float(v.face).mul(37)).toVar();
  return {
    layer: int(entry.x.add(0.5)), glow: mod(entry.w, 16).div(15).mul(awake(v)), family: int(entry.w.div(16).floor()), turned: mod(turn, 2),
    lies: (cell) => {
      const luck = hash3(vec3(cell, plane)).mul(7.999).floor().toVar();
      const more = step(2.5, loose).mul(mod(luck, 2)).add(step(1.5, loose).mul(bits(luck, 1, 1)).mul(2));
      return folded(first, mod(turn.add(more), 4), max(mirror, step(0.5, loose).mul(bits(luck, 2, 1))));
    },
  };
}

/** What a carried block shows on one of its sides, in the state such a block has. */
export function carriedLookup(block: N, face: number | N): Omit<SurfaceLookup, "lies" | "turned"> & { lies: N } {
  const state = row(float(CARRIED), block).x, entry = row(state.mul(8).add(float(face)), block).toVar();
  return { layer: int(entry.x.add(0.5)), glow: mod(entry.w, 16).div(15), family: int(entry.w.div(16).floor()), lies: folded(upright(int(face)), bits(entry.z, 0, 2), bits(entry.z, 2, 1)).toVar() };
}
