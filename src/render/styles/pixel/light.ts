/**
 * Light of the Pixel look. Every surface is its drawing times one brightness, worked out as it should look on the screen:
 * a fixed shade for the way a face looks, the corner shade, and what sky and lamps give. There are no shadows and no sun
 * on the land, so a side of a house looks the same all day, and only the hour moves over it as a tone.
 */
import type { FrameNodes, N, TerrainVertex } from "../../types";
import { cameraOpen } from "../../core/surroundings";
import { airShare, caveAir, lampPeak, overGround, skyBehind, waterKeep } from "../../core/hush";
import { clamp, float, max, mix, pow, select, sin, smoothstep, vec3 } from "../../core/tsl";
import { hourOf, skyTone, waterMurk } from "./sky";

/** Brightness of a face by the way it looks, on the screen: up, along z, along x, down. */
export const SHADE = { up: 1, z: 0.82, x: 0.66, down: 0.52 } as const;
/** What a corner with three blocks around it keeps. */
export const CORNER = 0.42;
/** Light falls off quickly near its source and slowly far from it: `l / (BEND - (BEND - 1) l)`. */
export const BEND = 1.55;
/** The same for lamps, bent the other way: one torch has to show all four walls and the ceiling of a room, so seven tenths of it still lie on a wall six blocks on. */
export const LAMP_BEND = 0.48;
/** How much brighter than by day a surface right beside a lamp is drawn: that is what one sees as its pool of light. */
export const POOL = 0.32;
/** What is left where neither sky nor lamp reaches. Enough to see the way through a cave, too little to find what is in its walls. */
export const DARKEST = 0.21;

export const levelAt = (l: number, bend = BEND): number => l / (bend - (bend - 1) * l);
const level = (l: N, bend = BEND): N => l.div(l.mul(1 - bend).add(bend));

/** What the open sky throws on a surface now, as shares of the screen. A night is blue and dark but one still finds home. */
export function skyLight(n: FrameNodes): N {
  const { day, dusk } = hourOf(n), clear = mix(vec3(0.17, 0.2, 0.33), vec3(1), day);
  const low = clear.mul(mix(vec3(1), vec3(1.06, 0.88, 0.76), dusk.mul(smoothstep(0.1, 0.6, day))));
  return mix(low, low.mul(vec3(0.62, 0.6, 0.74)), n.hush);
}
/**
 * Lamplight, in the hue of its lamp. The three colours of a light run out one after the other in the land, blue first, each
 * by the same step for every block. Adding those steps again gives the hue the lamp had, so a far wall is as amber as a near
 * one and never red or olive. Some white goes in.
 */
export function lampLight(block: N): N {
  const peak = lampPeak(block).toVar();
  return mix(block.add(peak.oneMinus()), vec3(1), 0.42).mul(level(peak, LAMP_BEND));
}
/** Brightness on the screen, 0..1 for each colour, of a surface that sees `sky` of the sky and gets `block` from lamps. */
export function brightness(n: FrameNodes, sky: N, block: N): N {
  const above = skyLight(n).mul(level(sky)), lamp = lampLight(block).add(clamp(n.pulse.mul(0.22), 0, 0.8));
  // Two lights never add up to more than white.
  const sum = above.oneMinus().max(0).mul(clamp(lamp, 0, 1).oneMinus()).oneMinus();
  const pool = lamp.mul(smoothstep(0.5, 1, lampPeak(block))).mul(above.x.oneMinus().max(0)).mul(POOL);
  return sum.mul(1 - DARKEST).add(vec3(DARKEST * 0.92, DARKEST * 0.95, DARKEST * 1.12)).add(pool);
}
/** Fixed shade of a normal. Slanted things take a mixture. */
export function faceShade(normal: N): N {
  const q = normal.mul(normal), top = select(normal.y.greaterThan(0), float(SHADE.up), float(SHADE.down));
  return q.x.mul(SHADE.x).add(q.y.mul(top)).add(q.z.mul(SHADE.z));
}
export const cornerShade = (ao: N): N => ao.mul(1 - CORNER).add(CORNER);
/** From a brightness on the screen to a factor for linear colour. */
export const toLinear = (b: N): N => pow(max(b, 0), vec3(2.2));

/** Lit colour of the land. `glow` is how much of a texel shines by itself. */
export function litLand(n: FrameNodes, v: TerrainVertex, color: N, glow: N): N {
  // Cards stand for leaves that look every way, so they keep the full light.
  const shade = select(v.face.greaterThan(5), float(0.96), faceShade(v.normal)).mul(cornerShade(v.ao));
  const lit = color.mul(mix(toLinear(brightness(n, v.sky, v.blockLight).mul(shade)), vec3(1), glow)).toVar();
  // Compress all three channels together near white. Sandstone and cloth still show their pixels next to a lamp.
  const peak = max(0.6, lampPeak(lit)).toVar(), extra = peak.sub(0.6);
  return lit.mul(extra.div(extra.mul(2.5).add(1)).add(0.6).div(peak));
}

/** Haze of a clear day: nothing near by, a breath from a third of the view on. */
const ownHaze = (n: FrameNodes, metres: N): N => smoothstep(n.viewDistance.mul(0.3), n.viewDistance.mul(1.15), metres).mul(0.62);
/** Lays the air before a surface at `world`: haze in the colour of the sky behind it, dark in caves, blue under water. */
export function throughAir(n: FrameNodes, color: N, world: N, sky: N, block: N): N {
  const way = world.sub(n.cameraPos).toVar(), metres = way.length().toVar(), dir = way.div(max(metres, 1e-4)).toVar();
  const share = airShare(n, metres, ownHaze(n, metres), lampPeak(block), overGround(n, world), sky);
  const air = mix(caveAir(n).mul(0.3), skyTone(n, dir), skyBehind(sky));
  const dry = mix(color, air, share), wet = mix(waterMurk(n, cameraOpen).mul(clamp(dir.y.mul(0.35).add(0.9), 0.4, 1.3)), color, waterKeep(metres));
  return mix(dry, wet, n.underwater);
}

/** Slow drift of the green of the land: some meadows are drier and some lusher, over dozens of metres and without a seam. */
export function meadow(world: N): N {
  const x = world.x, z = world.z;
  const wide = sin(x.mul(0.021).add(sin(z.mul(0.017).add(1.3)).mul(1.9))).add(sin(z.mul(0.026).sub(sin(x.mul(0.013)).mul(2.2)))).mul(0.5);
  const small = sin(x.mul(0.11).add(sin(z.mul(0.083)).mul(1.4))).mul(sin(z.mul(0.097).add(sin(x.mul(0.071)).mul(1.7))));
  const dry = clamp(wide.mul(0.36).add(small.mul(0.14)).add(0.5), 0, 1);
  return mix(vec3(0.86, 0.96, 0.96), vec3(1.16, 1.03, 0.9), dry);
}
