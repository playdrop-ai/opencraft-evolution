/**
 * Values a material hands to the light node for the current pixel. A material fills them in its colour step, which
 * three always runs before lighting, so terrain, creatures and particles share one light node.
 */
import { property, type N } from "./tsl";

export const cell = {
  /** Base light at the surface from the flood fill: sky share and lamp colour, 0..1. */
  sky: property("float", "realSky") as N,
  lamp: property("vec3", "realLamp") as N,
  /** Light lost in cracks and corners. Acts on indirect light only. */
  open: property("float", "realOpen") as N,
  /** Light lost by the corners between blocks, 0 to 1. Light that is followed through the world knows of them already. */
  corner: property("float", "realCorner") as N,
  /** Share of light that passes through thin matter such as leaves. */
  thin: property("float", "realThin") as N,
  /** Share of that light, from the sun or moon alone, that other matter keeps on its way. Only read for materials that say they have a `handShadow`. */
  stopped: property("float", "realStopped") as N,
  /** Direct light kept by the fine relief of the surface itself. */
  relief: property("float", "realRelief") as N,
  /** Shading normal and flat face normal, world space. */
  normal: property("vec3", "realNormal") as N,
  face: property("vec3", "realFace") as N,
  rough: property("float", "realRough") as N,
  metal: property("float", "realMetal") as N,
  /** Share of the sun that single crystals throw at the eye. Only read for materials that say they `sparkle`. */
  spark: property("float", "realSpark") as N,
  glow: property("vec3", "realGlow") as N,
  /**
   * 1 where the surface is the one body of the land, which lies up to a block off the cubes that light is traced through (a round trunk counts by 0.6),
   * and paints for itself how far a lake has soaked its shore. Left alone it is 0.
   */
  body: property("float", "realBody") as N,
  /** Return a recessed surface to the occupancy grid before testing visibility of a lamp. */
  toGrid: property("vec3", "realToGrid") as N,
  /** How far, in metres, a surface may lie under the round shape that its shading shows, where the net bends. Shadows ask that much further out. Left alone it is 0. */
  sunk: property("float", "realSunk") as N,
  /** Written by the light node: diffuse part of indirect light, so ambient occlusion can act on it alone. */
  soft: property("vec3", "realSoft") as N,
  /** Written by the light node: brightness of all that the sun or the moon itself adds here, shine and light through leaves with it, so the short shadows can act on it alone. */
  sun: property("float", "realSun") as N,
};
