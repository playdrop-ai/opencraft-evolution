/**
 * Things that are known by their drawing: a crafting table, a furnace, a chest, a flower, an ore. Real paints ground, rock, wood
 * and cloth from recipes of its own. These show the drawing that all looks share, lit like everything else.
 */
import * as THREE from "three/webgpu";
import { voxelArt } from "../../../art/styles/voxel";
import { createStyleTextures } from "../../../art/textures";
import { BLOCKS } from "../../../content/blocks";
import { carriedLookup, onTile, surfaceLookup } from "../../core/surface-table";
import type { BlockPlace, TerrainVertex } from "../../types";
import { clamp, dFdx, dFdy, floor, fract, mix, texture, type N } from "./tsl";

export interface DrawnMaps { color: THREE.DataArrayTexture; relief: THREE.DataArrayTexture }
/** `paint`: linear colour and coverage. `relief`: height, roughness, glow, metal. */
export interface DrawnHere { paint: N; relief: N; /** How strongly the block shines in this state. */ glow: N }

/** Everything else of these names is made of matter that has a recipe. */
const KEYS = new Set([
  "farmland", "cobblestone", "mossy_cobblestone", "cobblestone_slab", "cobblestone_stairs", "cobblestone_wall", "glow_crystal", "iron_bars", "bookshelf", "hay_bale", "crafting_table", "furnace", "chest",
  "bed", "torch", "lantern", "campfire", "powder_keg", "brazier",
]);
/** By id: whether a block shows its drawing in Real. Doors, and all that grows and is no leaf, do. */
export const DRAWN: readonly boolean[] = BLOCKS.map((b) => b.id > 0 && (KEYS.has(b.key) || b.key.endsWith("_ore") || b.family === "plant" || b.shape === "door"));

export function drawnMaps(renderer: THREE.WebGPURenderer): DrawnMaps {
  const { color, relief } = voxelArt();
  return createStyleTextures({ color, relief }, renderer);
}

const read = (maps: DrawnMaps, layer: N, lies: N, at: N, dx: N, dy: N): { paint: N; relief: N } => {
  const seen = onTile(lies, at).toVar(), laid = (g: N): N => mix(g, g.yx, lies.x), gx = laid(dx).toVar(), gy = laid(dy).toVar();
  return { paint: texture(maps.color, seen).depth(layer).grad(gx, gy).toVar(), relief: texture(maps.relief, seen).depth(layer).grad(gx, gy).toVar() };
};
/** The drawing at this fragment of the land. */
export function drawnHere(maps: DrawnMaps, v: TerrainVertex): DrawnHere {
  const look = surfaceLookup(v);
  return { ...read(maps, look.layer, look.lies(floor(v.uv)).toVar(), fract(v.uv), dFdx(v.uv), dFdy(v.uv)), glow: look.glow };
}
/** Coverage alone, for the shadow pass. */
export function drawnCover(maps: DrawnMaps, v: TerrainVertex): N {
  const look = surfaceLookup(v);
  return texture(maps.color, onTile(look.lies(floor(v.uv)), fract(v.uv))).depth(look.layer).level(0).w;
}
/** The same on a block that is carried or lies on the ground. */
export function drawnCarried(maps: DrawnMaps, at: BlockPlace): DrawnHere {
  const look = carriedLookup(at.block, at.face);
  return { ...read(maps, look.layer, look.lies, clamp(at.uv, 0, 1), at.dx, at.dy), glow: look.glow };
}
