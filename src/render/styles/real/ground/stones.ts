/**
 * How rock is parted into stones.
 *
 * A picture repeats after two or three metres, so rock shows another piece of it from place to place. Were every cube a piece of its own, every border would be a cut
 * along a ruler. Here two, four or eight cubes can be one stone, and every other pair of courses is moved by a block, so that no joint runs on through a wall. A joint
 * that is left strays from the border of its blocks by less than a hand, and there `shade.ts` lets the two stones reach into each other as high as each of them stands.
 *
 * All this hangs on the place in the world: the blocks on both sides of a border come to the same answer, and a joint goes on round an edge. There is one exception. A
 * block knows where it ends itself, but not where the one beside it does. Where two blocks side by side end at different heights, the last hand of the border between them
 * can stay a straight cut. It only chooses between pictures. No point of the ground moves for it, so planes, rims and the place where a pick lands stay those of the block.
 *
 * Both searches are functions with a name of their own: what they keep for themselves does not count for the pixel stage, which has little room left.
 */
import { Fn, If, abs, clamp, dot, float, floor, fract, ivec3, max, min, mix, smoothstep, step, uint, uvec3, vec2, vec3, vec4, type N } from "../tsl";
import type { SheetPixel } from "./sheets";

/** Metres that a joint strays from the border of its blocks at most, and how far to each side of it one stone reaches into the next. */
export const STRAY = 0.07, LAP = 0.055;
/** How near a joint has to be to be looked for: as far as relief can push what is seen aside. Beyond it there is none, as far as anybody here knows. */
const REACH = 0.18, NONE = 9;
/** How often two blocks that could be one stone are one, along x, y and z. Half of all neighbours could be. */
const TOGETHER = [0.7, 0.45, 0.7] as const;

/** Three numbers from 0 to 1 for three whole ones above zero: the sum of `hash33`, written out for use inside of a function that has a name. */
export const dice = (p: N): N => {
  const v = p.mul(uint(1664525)).add(uint(1013904223)).toVar(), stir = (): void => { v.x.addAssign(v.y.mul(v.z)); v.y.addAssign(v.z.mul(v.x)); v.z.addAssign(v.x.mul(v.y)); };
  stir(); v.assign(v.bitXor(v.shiftRight(uvec3(16, 16, 16)))); stir(); return vec3(v).div(4294967296).toVar();
};

/** Where in its picture the stone begins that a block belongs to: 0 to 1 each way, the same for all blocks of one stone. */
const stoneOf: N = Fn(([cell]: [N]) => {
  const c = uvec3(ivec3(cell).add(ivec3(8192, 8192, 8192))).toVar(), course = c.y.shiftRight(uint(1)).bitAnd(uint(1)).toVar();
  c.addAssign(uvec3(course, uint(0), course));
  const odd = c.bitAnd(uvec3(1, 1, 1)).toVar(), how = dice(c.sub(odd)), first = c.sub(odd.mul(uvec3(step(how, vec3(...TOGETHER))))).toVar();
  return dice(first.add(uvec3(4096, 4096, 4096))).xy;
}).setLayout({ name: "groundStone", type: "vec2", inputs: [{ name: "cell", type: "vec3" }] });

/**
 * The nearest border behind which another stone lies: where the picture of that one begins, how far it is, and in one number which way it is (0 and 2: up the side,
 * 1 and 3: along it, from 2 on toward the larger numbers) and behind the point how far it is to where a third stone begins, a quarter of a metre at most.
 */
const nextStone: N = Fn(([rock, cell, part, own, right, up, ends]: N[]) => {
  const found = vec4(0, 0, NONE, 0.99).toVar(), gaps = vec4(part.x, part.x.oneMinus(), part.y, part.y.oneMinus()).add(ends).toVar(), least = min(gaps.xz, gaps.yw).toVar();
  If(rock.greaterThan(0.5).and(min(least.x, least.y).lessThan(REACH)), () => {
    const way = step(gaps.yw, gaps.xz).toVar(), a = right.mul(way.x.mul(2).sub(1)).toVar(), b = up.mul(way.y.mul(2).sub(1)).toVar(), other = (s: N, t: N): N => step(1e-6, dot(abs(s.sub(t)), vec2(1, 1)));
    const beside = stoneOf(cell.add(a)).toVar(), over = stoneOf(cell.add(b)).toVar(), across = stoneOf(cell.add(a).add(b)).toVar(), parts = vec2(other(own, beside), other(own, over)).toVar();
    // Two blocks of one stone have no joint. The one that counts is the nearer of those that are left.
    const far = least.add(parts.oneMinus().mul(NONE)).toVar(), along = step(far.x, far.y).toVar(), next = mix(over, beside, along).toVar();
    // Along the joint this goes on until the stone on one of its two sides is another.
    const turns = max(mix(parts.x, parts.y, along), other(across, next)), clear = mix(float(1), mix(least.x, least.y, along), turns);
    found.assign(vec4(next, min(far.x, far.y), along.add(mix(way.y, way.x, along).mul(2)).add(clamp(clear, 0, 0.24).mul(4))));
  });
  return found;
}).setLayout({ name: "groundNextStone", type: "vec4", inputs: [["rock", "float"], ["cell", "vec3"], ["part", "vec2"], ["own", "vec2"], ["right", "vec3"], ["up", "vec3"], ["ends", "vec4"]].map(([name, type]) => ({ name, type })) });

/**
 * `own`, `next`: where the pictures of the stone at a place and of the one across the nearest joint begin. `gap`: metres to that joint, `toward`: the way there, one long.
 * `clear`: 1 along a joint, down to 0 where three stones meet and at the foot of a wall. `level`: the same over a longer way, for relief that would tear there.
 * `right`, `up`: along the side of the block, for whoever needs them later.
 */
export interface Joint { own: N; next: N; gap: N; toward: N; clear: N; level: N; right: N; up: N }
/**
 * Has to be called inside of a function of the shader, before any of its branches. `rock`: 1 if anybody asks. `ends`: 1 for each border of the side (-u, +u, -v, +v)
 * where it ends in the open. `stray`: how far joints stray here along the axes of the world, metres.
 */
export function jointAt(p: SheetPixel, cell: N, share: N, rock: N, ends: N, stray: N): Joint {
  // Beyond an open edge, or behind a wall that rises, there is no stone to stray into. Toward both a joint comes back to the border, and `bend` tells of the wall.
  const right = p.tangent.toVar(), up = p.bitangent.toVar(), plain = clamp(p.bend, 0, 1).oneMinus().toVar(), room = mix(vec4(1), clamp(vec4(share.x, share.x.oneMinus(), share.y, share.y.oneMinus()).mul(5), 0, 1), ends).toVar();
  const at = share.add(vec2(dot(stray, right).mul(min(room.x, room.y)), dot(stray, up).mul(min(room.z, room.w))).mul(plain)).toVar(), over = floor(at).toVar(), inside = abs(over).oneMinus().toVar();
  const place = cell.add(right.mul(over.x)).add(up.mul(over.y)).toVar(), own = stoneOf(place).toVar();
  // Open borders are those of this block. They mean nothing once the place belongs to the stone beside it.
  const found = nextStone(rock, place, at.sub(over), own, right, up, ends.mul(vec4(inside.xx, inside.yy))).toVar(), way = floor(found.w).toVar(), clear = fract(found.w).mul(0.25).toVar();
  const toward = mix(up, right, fract(way.mul(0.5)).mul(2)).mul(step(1.5, way).mul(2).sub(1)).toVar();
  return { own, next: found.xy, gap: found.z, toward, clear: smoothstep(0, 0.05, clear).mul(plain).toVar(), level: smoothstep(0, 0.1, clear).toVar(), right, up };
}
