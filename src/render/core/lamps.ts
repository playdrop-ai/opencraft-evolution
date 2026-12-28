/**
 * What all styles agree on about lamps: the glass of one that does not burn, and the hue of a glowspring's light.
 *
 * Dead glass is dull teal with one pale ring, without a warm tone and without light of its own. It lies on the lens of
 * the dark Waylamp. The drawings show it so; a style that paints the lamp by itself asks here.
 */
import { BLOCK } from "../../content/blocks";
import { DEAD_GLASS, SPRING_LIGHT } from "../../art/bible";
import { hexToLinear } from "../../art/color";
import type { N, TerrainVertex } from "../types";
import { abs, clamp, float, floor, int, length, max, min, mix, rgb, select, smoothstep, vec2, vec3 } from "./tsl";

/** Where the lens sits on the Waylamp, in sixteenths of a block: from, to, and half its width. */
const LENS = [10, 15, 3] as const;
/** Ring and dot, measured from the middle of the glass (1 is the middle of an edge). */
const RING = [0.7, 0.12, 0.14] as const;
/** Tone of the glass itself and of its marks, 0 the deepest step of DEAD_GLASS, 1 the palest. */
const GLASS = 0.3, MARK = 0.86;

export interface DeadGlass {
  /** float 0 or 1: this fragment is glass, and no flame stands behind it. */
  at: N;
  /** float 0..1 over the four tones of DEAD_GLASS. */
  tone: N;
  /** vec3, linear: the tone as a colour. */
  color: N;
}

const mix4 = (tone: N): N => {
  const c = DEAD_GLASS.map((hex) => rgb(hex)), t = clamp(tone, 0, 1).mul(3).toVar();
  return mix(mix(c[0], c[1], clamp(t, 0, 1)), mix(c[2], c[3], clamp(t.sub(2), 0, 1)), clamp(t.sub(1), 0, 1));
};

export function deadGlass(v: TerrainVertex): DeadGlass {
  const [middle, half, dot] = RING, [from, to, wide] = LENS, wall = abs(v.normal.y).lessThan(0.5);
  const p = v.worldPosition.sub(floor(v.worldPosition.sub(v.normal.mul(0.01)))).mul(16).toVar(), out = max(abs(p.x.sub(8)), abs(p.z.sub(8)));
  const inside = p.y.greaterThan(from + 0.02).and(p.y.lessThan(to + 0.05)).and(out.lessThan(wide + 0.05));
  const side = select(abs(v.normal.x).greaterThan(0.5), p.z, p.x).sub(8), q = select(wall, vec2(side.div(wide), p.y.sub((from + to) / 2).div((to - from) / 2)), p.xz.sub(8).div(wide));
  const r = length(q).toVar(), soft = 0.05, mark = max(smoothstep(half + soft, half - soft, abs(r.sub(middle))), smoothstep(dot + soft, dot - soft, r));
  const tone = mix(float(GLASS), float(MARK), mark).toVar();
  return { at: select(v.block.equal(int(BLOCK.waylamp_dark)).and(inside), float(1), float(0)).toVar(), tone, color: mix4(tone) };
}

/** SPRING_LIGHT as a light: linear, its strongest channel 1. */
export const SPRING_HUE: readonly [number, number, number] = (() => { const c = hexToLinear(SPRING_LIGHT), top = Math.max(...c); return [c[0] / top, c[1] / top, c[2] / top]; })();
/** How much of a light comes from a glowspring, 0..1, by its hue: green and blue together, hardly any red. */
export const springShareAt = (r: number, g: number, b: number): number => {
  const top = Math.max(r, g, b, 1e-3), t = Math.min(1, Math.max(0, ((Math.min(g, b) - r) / top - 0.42) / 0.16));
  return t * t * (3 - 2 * t);
};
export const springShare = (light: N): N => smoothstep(0.42, 0.58, min(light.y, light.z).sub(light.x).div(max(max(light.x, light.y), max(light.z, 1e-3))));
/**
 * Block light with the shared hue of a spring. Each style used to filter the raw levels its own way, and the same chalk
 * came out lime in one, white in another and cream in a third. Strength and every other light stay as they are.
 */
export const springLit = (light: N): N => mix(light, vec3(...SPRING_HUE).mul(max(max(light.x, light.y), light.z)), springShare(light));
