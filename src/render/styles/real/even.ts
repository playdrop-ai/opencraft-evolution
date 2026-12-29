/**
 * Even numbers for the rays that look for a flame, and the spot of the flame they aim at.
 *
 * A pixel can pay for one look at a lamp in each picture. What makes the edge of a shadow soft are its neighbours and the pictures that follow. By plain chance they take long to agree: where
 * three of nine should see the flame it is now one and now six, and the edge is full of dots. So nothing falls by chance here. From one pixel to the next, and from one picture to the next,
 * each number goes on by a fixed step, round and round between 0 and 1. The steps are such that the numbers of any three by three pixels lie about equally far apart, and those of one pixel
 * in any sixteen pictures as well.
 */
import { Fn, abs, cross, float, fract, min, normalize, screenCoordinate, select, vec3, type N } from "./tsl";

/** Pictures after which the numbers begin anew. */
export const ROUND = 64;
/**
 * How far a step to the right, a step down and the next picture take each of the three numbers. The first two are the grid of pixels itself, turned and drawn together, and so they are even as
 * a pair, too. In time all three go by odd parts of a round: they begin anew together, and the eight pictures that share one shift of the camera (view.ts) are even among themselves.
 *
 * The lit pixels of one picture stand in a grid, and steadying (post.ts) only wipes that out if the next pictures fill its gaps. Seven steps to the right, or nine or thirteen, come to nearly whole
 * rounds: those are the coarse grids that an eye finds, some five pixels wide. So seven pictures must not come to a whole round as well, or the grid stands still. 37 parts of 64 do, and
 * that step belongs to the third number. On surfaces it draws no edge, and in the air, where it does (mist.ts), three by three pixels are smoothed anyway.
 */
const RIGHT = [0.5557, -0.3093, 0.2817], DOWN = [0.3093, 0.5557, -0.1193], NEXT = [49 / ROUND, 23 / ROUND, 37 / ROUND];
/** Three numbers from 0 to 1 for a pixel in a picture. `turn` counts the pictures, 0 to `ROUND` - 1. */
export const lotAt = (pixel: N, turn: N): N => fract(vec3(...RIGHT).mul(pixel.x).add(vec3(...DOWN).mul(pixel.y)).add(vec3(...NEXT).mul(turn)));

/** The same from a single number, for work that has no pixels. The second of the three is that number itself, and 0.5 gives the middle of all three. */
const wound = (one: N): N => fract(one.sub(0.5).mul(vec3(19, 1, 27)).add(0.5));
/** `aside`: pixels to the side, so that two passes over one picture do not share their numbers. */
const lots = (aside: number): N => Fn(([turn, one]: [N, N], builder: { shaderStage: string }) => (builder.shaderStage === "fragment" ? lotAt(screenCoordinate.xy.add(aside), turn) : wound(float(one))));
/** Three even numbers for this pixel and this picture: for light on surfaces, and for light in the air. `(turn, one)`, where `one` is what work without pixels brings instead. */
export const surfaceLots: N = lots(0), airLots: N = lots(31);

/** Metres across what a ray may aim at, from so far away. Close by it is less than the flame itself, or the foot of every shadow would be washed out. */
export const widthAt = (far: N): N => min(far.mul(0.25), 0.3);

/** A light that stands steeper than this over a place is aimed at along another edge. */
const STEEP = 0.8;
/** Makes a flame spread as wide as an even cube with a side of one metre: 1/4 of the root of (1/12) / (19/70), which is what the curve below spreads by itself. */
const SPREAD = 0.13852;
/**
 * A spot of a flame one metre across, from its middle, as seen along `way`. `lot`: two even numbers.
 *
 * Each number moves the spot along a line of its own, the first level and the second upright to that, for so do the edges of blocks run. Behind an upright edge only the first one counts, and one number
 * alone fills its line far more evenly than two fill a disc. The flame is twice as bright in the middle as at its rim, so the shade begins and ends softly, yet has no long thin tail, where a
 * single lit pixel among nine dark ones would be a dot. Two numbers and what is left of them to 1 give opposite spots.
 */
export function ball(way: N, lot: N): N {
  const s = lot.mul(2).sub(1).toVar(), off = s.mul(s.mul(s).add(3)).mul(SPREAD).toVar();
  // Under a steep light most edges lie level, and those along x are followed instead. (The tiny part is for a place right in the flame.)
  const side = normalize(select(abs(way.y).greaterThan(STEEP), vec3(0, way.z, way.y.negate()), vec3(way.z.add(1e-5), 0, way.x.negate()))).toVar();
  return side.mul(off.x).add(cross(way, side).mul(off.y));
}
/** The same for the opening of an oven or a gourd, which is flat and even. `shape`: its side, as `pastFoot` in relight.ts has it. No spot of it lies inside of its block. */
export const opening = (shape: N, lot: N): N => { const a = lot.sub(0.5).toVar(); return select(shape.lessThan(-2.5), vec3(a.x, a.y, 0), vec3(0, a.y, a.x)); };
