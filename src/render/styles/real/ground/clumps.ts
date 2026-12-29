/**
 * The clumps of a crown. A branch carries its leaves in tufts of about half a metre, and from some ten metres on it is they that give a tree its depth: each
 * has a side to the sun, a side in its own shade, and a dark gap beside it. The cells of the land are too coarse to know of them, and a bough on its card is too flat.
 *
 * How thick the leaves stand is told by four waves that lie still in the land, each running its own way. No picture is read for it, and two boughs that cross agree about
 * the clump they cross in, so that a clump goes on from card to card and the cards are lost in it. A wave summed up along a ray is a wave again: how much leaf lies
 * between a place and the light is known at once, without a walk (`crossing`). And because the mean of the light behind such a wave is known too, it is taken out again:
 * a crown gets brighter and darker places, and stays as bright as it was, to a few hundredths.
 */
import * as THREE from "three/webgpu";
import { If, cos, dot, exp, float, fract, max, sin, smoothstep, uniform, vec3, vec4, type N } from "../tsl";
import { ofTree } from "./habit";

type Four = readonly [number, number, number, number];
type Way = readonly [x: number, y: number, z: number];
const TURN = Math.PI * 2;

/**
 * Turns a metre of the four waves along x, y and z: the four corners of a tetrahedron, turned so that none lies along the grid. Upright they are a fifth shorter: tufts lie on
 * their branches, wider than high.
 */
export const WAVES: readonly [Way, Way, Way, Way] = [[0.564, 0.394, 0.338], [0.235, -0.282, -0.772], [-0.731, 0.729, -0.062], [-0.3, -1.039, 0.563]];
/**
 * Four straight waves nearly come round to the same sum every two metres, whatever their numbers, and a wood seen from a hill would stand in rows. So each is bent by a slow one of its own, `BOW` turns
 * to and fro. That makes them longer here and shorter there, by a fifth at the most, and one clump larger than the next. `crossing` takes them for straight, over the little way that it looks.
 */
export const SLOW: readonly [Way, Way, Way, Way] = [[0.071, 0.02, -0.043], [-0.038, 0.031, 0.079], [0.052, -0.024, 0.067], [-0.083, 0.017, 0.029]], BOW = 0.3;
/** Share of each. Together they are 1: in the deepest gap there is no leaf left, but never less than none. */
export const SHARE: Four = [0.3, 0.27, 0.23, 0.2];
/** Metres from the middle of a block at which its clumps begin to show, and at which they are there in full. Nearer to the eye than ten metres single leaves do their work, and a leaf stands up to a good metre from that middle. */
export const FROM = 11.2, FULL = 25;
/** Light lost on a metre through leaves (`DENSE` and `through` for an oak), and metres of a crown over which clumps shade each other. What lies farther is known by the cells. */
const LOST = 1.6, REACH = 0.8;
/** The same for light that comes from all over the sky, most of it from above. */
const LOST_SKY = 0.7, REACH_SKY = 0.7;
/** A clump stands out of the crown and a gap leads into it. What that is worth, for sun and for sky, in the measure of leaf that light has crossed. */
const RISE = 1.15, RISE_SKY = 0.55;
/** How far leaves turn outward from their clump. */
const BEND = 0.26;
/** How clumped the leaves of an oak, a birch and a spruce are. */
const CLUMPED = [1, 0.8, 0.9] as const;
/** What a full clump has more of each colour than the mean, and a gap less: young leaves grow at its outside. */
const YOUNG = [0.12, 0.045, -0.08] as const;

/** Weights of the sine and of the cosine of each wave, and what their mean is worth. */
export interface Crossing { sine: Four; cosine: Four; quiet: number }
/**
 * Light at a place among clumps, as the power of e: what the clump stands out, less what lies between it and the light. `to`: toward the light. For one wave the latter is
 * lost * (integral of sin(q + k t) for t from 0 to reach) = lost * reach * (sin q * sin h / h + cos q * (1 - cos h) / h), with h = k * reach.
 * The mean of e^(a sin q) is the Bessel function I0(a), which is e^(a * a / 4) but for a thousandth at strengths like these: that is `quiet`.
 */
export function crossing(to: { x: number; y: number; z: number }, lost: number, reach: number, rise: number): Crossing {
  const sine = [0, 0, 0, 0], cosine = [0, 0, 0, 0]; let quiet = 0;
  WAVES.forEach(([x, y, z], i) => {
    const h = TURN * reach * (x * to.x + y * to.y + z * to.z), flat = Math.abs(h) < 1e-4;
    sine[i] = SHARE[i] * (rise - lost * reach * (flat ? 1 : Math.sin(h) / h)); cosine[i] = -SHARE[i] * lost * reach * (flat ? h / 2 : (1 - Math.cos(h)) / h); quiet += (sine[i] ** 2 + cosine[i] ** 2) / 4;
  });
  return { sine: sine as unknown as Four, cosine: cosine as unknown as Four, quiet };
}
/** The same toward the sun, as it is used. */
export const towardSun = (sun: { x: number; y: number; z: number }): Crossing => crossing(sun, LOST, REACH, RISE);
export const TOWARD_SKY = crossing({ x: 0, y: 1, z: 0 }, LOST_SKY, REACH_SKY, RISE_SKY);

/** Clumps at one pixel. `sun`, `sky`: what they leave of either, 1 in the mean. `lean`: to be taken from the normal. `hue`: to be multiplied onto the colour. */
export interface ClumpLight { sun: N; sky: N; lean: N; hue: N }

export class Clumps {
  private readonly sine: N = uniform(new THREE.Vector4()); private readonly cosine: N = uniform(new THREE.Vector4()); private readonly quiet: N = uniform(0);
  private readonly was = new THREE.Vector3(0, 0, 0);

  /** `sun`: where the light comes from. */
  constructor(private readonly sun: N) { this.aim(); }

  /** Follows the light, once a picture: nine numbers for all crowns together. */
  aim(): void {
    const to = this.sun.value as THREE.Vector3; if (this.was.equals(to)) return;
    const c = towardSun(this.was.copy(to)); (this.sine.value as THREE.Vector4).set(...c.sine); (this.cosine.value as THREE.Vector4).set(...c.cosine); this.quiet.value = c.quiet;
  }

  /**
   * For the corners of a card: where each wave stands at `at`, a place before the wind has moved it, so that leaves carry their clump along. `corner`: of the block. Whole turns up to there are left
   * out, or far from the middle of the world the numbers would run out of places. Within a block the slow bow goes on straight from its middle: a wave then grows evenly over every card, what comes out
   * between the corners is exact, and nothing jumps where cards with more corners give way to those with fewer.
   */
  static wave(at: N, corner: N): N {
    const turns = (p: N, ways: typeof WAVES): N => vec4(...ways.map((w) => dot(p, vec3(...w)))), from = at.sub(corner).toVar(), slow = fract(turns(corner.add(0.5), SLOW)).mul(TURN).toVar();
    return fract(turns(corner, WAVES)).add(turns(from, WAVES)).add(sin(slow).add(cos(slow).mul(turns(from.sub(0.5), SLOW)).mul(TURN)).mul(BOW)).mul(TURN);
  }
  /** How far a crown at this distance has given way from leaves to clumps. */
  static far(away: N): N { return smoothstep(FROM, FULL, away); }
  /**
   * How strongly they show. They fade as they shrink toward a pixel, by what is left of a wave that one averages over a pixel and its neighbours, long before one could flicker.
   * `half`: half a pixel in metres at one metre, `facing`: 1 for a card that is seen from the front, 0 along its edge, where a pixel covers more of it.
   */
  static strength(away: N, half: N, facing: N, tree: N): N { const wide = away.mul(half).div(max(facing, 0.12)).mul(TURN).toVar(); return exp(wide.mul(wide).mul(-1.6)).mul(Clumps.far(away)).mul(ofTree(tree, ...CLUMPED)); }

  /** For pixels. Those of a crown overhead, which fills the picture and has no clumps yet, pay nothing: `strength` is one number for a whole card. */
  light(wave: N, strength: N): ClumpLight {
    const sun = float(1).toVar(), sky = float(1).toVar(), lean = vec3(0).toVar(), hue = vec3(1).toVar();
    If(strength.greaterThan(0.002), () => {
      const s = sin(wave).toVar(), c = cos(wave).toVar(), left = (a: N, b: N, quiet: N): N => exp(dot(s, a).add(dot(c, b)).sub(strength.mul(quiet)).mul(strength));
      const slope = (axis: 0 | 1 | 2): N => dot(c, vec4(...WAVES.map((w, i) => w[axis] * SHARE[i] * TURN * BEND)));
      sun.assign(left(this.sine, this.cosine, this.quiet)); sky.assign(left(vec4(...TOWARD_SKY.sine), vec4(...TOWARD_SKY.cosine), float(TOWARD_SKY.quiet)));
      lean.assign(vec3(slope(0), slope(1), slope(2)).mul(strength)); hue.assign(vec3(...YOUNG).mul(dot(s, vec4(...SHARE)).mul(strength)).add(1));
    });
    return { sun, sky, lean, hue };
  }
}
