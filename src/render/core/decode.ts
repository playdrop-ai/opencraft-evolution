/**
 * Decodes the packed `RegionMesh` vertex in the shader. The packed uvec4 is bound as the attribute "position", so
 * three finds the attribute it always asks for and nothing is stored twice.
 */
import { waveBend } from "../moments/wave";
import type { N, TerrainVertex } from "../types";
import { BLOCKS } from "../../content/blocks";
import { attribute, cameraPosition, float, int, length, modelWorldMatrix, select, sin, uint, uniform, uvec2, varying, vec2, vec3, vec4 } from "./tsl";

/** Liquids and glass let light through, so their quads must not overlap. */
const CLEAR = BLOCKS.filter((b) => b.shape === "liquid" || b.bucket === "glass").map((b) => b.id);
/** How far a corner reaches over its neighbour, in blocks: a little, and more with every block of distance. A tenth of a pixel. */
export const HAIR = { least: 2e-4, perBlock: 1.5e-4 };
/** The corners of a quad that lie on its far side along u and along v. Corner 0 is the near one of both. */
export const FAR_CORNERS = { u: [1, 2], v: [2, 3] } as const;

const bits = (word: N, shift: number, mask: number): N => (shift ? word.shiftRight(uint(shift)) : word).bitAnd(uint(mask));

export function decodeTerrain(): TerrainVertex {
  const raw = attribute("position", "uvec4");
  const local = vec3(float(bits(raw.x, 0, 1023)), float(bits(raw.x, 20, 4095)), float(bits(raw.x, 10, 1023))).div(16).toVar("tLocal");

  // Constant over a quad: two integers, never interpolated.
  const flat = varying(uvec2(raw.y, raw.z.shiftRight(uint(16))), "v_terrainFlat");
  const state = flat.x, masks = flat.y;
  const face = int(bits(state, 16, 7));

  // Smooth over a quad. AO rides in the third slot of the tile coordinate.
  const uvw = varying(vec3(float(bits(raw.w, 0, 65535)).div(16), float(bits(raw.w, 16, 65535)).div(16), float(bits(raw.y, 19, 3)).div(3)), "v_terrainUv");
  const light = varying(vec4(bits(raw.z, 12, 15), bits(raw.z, 8, 15), bits(raw.z, 4, 15), bits(raw.z, 0, 15)).div(15), "v_terrainLight");
  const world = varying(modelWorldMatrix.mul(vec4(local, 1)).xyz, "v_terrainWorld");

  // 0 +X, 1 -X, 2 +Y, 3 -Y, 4 +Z, 5 -Z, 6 plant cards, which count as facing up.
  const axis = face.shiftRight(int(1));
  const side = float(1).sub(float(face.bitAnd(int(1))).mul(2));
  const normal = select(axis.equal(int(3)), vec3(0, 1, 0), vec3(float(axis.equal(int(0))), float(axis.equal(int(1))), float(axis.equal(int(2)))).mul(side));
  // u runs along +Z on X faces and along +X elsewhere; v runs up on walls and along +Z on floors.
  const tangent = select(axis.equal(int(0)), vec3(0, 0, 1), vec3(1, 0, 0));
  const bitangent = select(axis.equal(int(1)), vec3(0, 0, 1), vec3(0, 1, 0));
  // Merged quads meet in T-junctions: a long edge runs past the corners of its smaller neighbours, and rounding opened a
  // pixel of sky between them now and then. So every solid corner reaches a hair over its neighbour.
  // The face is read once more from the packed words, and `axis`, `tangent` and `bitangent` stay out of it: a value that
  // the vertex stage has used is kept in one place for the whole shader, and three r183 then writes it only into the first
  // branch of a pixel shader that asks for it. What comes after that branch reads zero. Sums only and no `select`, for the
  // same reason. tests/render/shader-shared-values.test.ts looks for such values.
  const id = int(bits(raw.y, 0, 1023)), turn = int(bits(raw.y, 22, 3)), lies = int(bits(raw.y, 16, 7)).shiftRight(int(1));
  const onX = float(lies.equal(int(0))), onY = float(lies.equal(int(1)));
  const alongU = vec3(onX.oneMinus(), 0, onX), alongV = vec3(0, onY.oneMinus(), onY);
  const clear = CLEAR.reduce((any: N, b) => any.or(id.equal(int(b))), lies.equal(int(3)));
  const away = length(cameraPosition.sub(modelWorldMatrix.mul(vec4(local, 1)).xyz));
  const hair = away.mul(HAIR.perBlock).add(HAIR.least).mul(float(1).sub(float(clear)));
  const outward = ([a, b]: readonly [number, number]): N => float(turn.equal(int(a)).or(turn.equal(int(b)))).mul(2).sub(1);
  const reach = alongU.mul(outward(FAR_CORNERS.u)).add(alongV.mul(outward(FAR_CORNERS.v))).mul(hair);
  const mask4 = (from: number) => vec4(bits(masks, from, 1), bits(masks, from + 1, 1), bits(masks, from + 2, 1), bits(masks, from + 3, 1));

  return {
    position: local.add(reach), normal, worldPosition: world,
    block: int(bits(state, 0, 1023)), variant: int(bits(state, 10, 63)), face,
    ao: uvw.z, sway: float(bits(raw.y, 21, 1)), sky: light.x, blockLight: light.yzw,
    edges: mask4(0), seams: mask4(4), uv: uvw.xy, tangent, bitangent,
  };
}

/** float: extra wind, 0 on a quiet day. Gusts announce the Hush at dusk. Set by core. */
export const gust: N = uniform(0);
/** Wind shared by every style, so leaves do not jump during a wipe: how far it moves a leaf at a place in the world. */
export function swayAt(w: N, time: N, amount: number | N = 1): N {
  const blow = sin(w.x.mul(0.19).add(w.z.mul(0.13)).sub(time.mul(0.9))).mul(0.5).add(0.6).mul(gust.mul(1.6).add(1));
  const flutter = vec2(sin(time.mul(2.3).add(w.x.mul(1.7)).add(w.y)), sin(time.mul(1.9).add(w.z.mul(1.9)).add(w.y.mul(0.7))));
  return vec3(flutter.x, 0, flutter.y).mul(blow).mul(float(amount).mul(0.055)).add(waveBend(w));
}
/** The same for a vertex of the land. Returns the moved region-local position. */
export function swayPosition(v: TerrainVertex, time: N, amount: number | N = 1): N {
  return v.position.add(swayAt(modelWorldMatrix.mul(vec4(v.position, 1)).xyz, time, amount).mul(v.sway));
}

/** World cell a surface point belongs to: step half a block inward along the normal, then floor. */
export const ownerCell = (v: TerrainVertex): N => v.worldPosition.sub(v.normal.mul(0.5)).floor();

