/**
 * Single crystals of snow that throw the sun at the eye.
 *
 * Each crystal lies its own way and shines only when it happens to lie halfway between the sun and the eye, so they go on and off as one walks and never by themselves.
 * They are points of the picture and not of the snow: the net they lie in grows with the distance, or they would be hand-sized plates close by and a shimmer far off. It
 * grows by doubling, and the next size comes in as the last one goes, so that no ring of new crystals runs before one's feet.
 */
import { Fn, dot, exp2, float, floor, fract, ivec3, log2, max, normalize, smoothstep, step, uvec3, vec3, type N } from "../tsl";
import { dice } from "./stones";

/** Metres from the eye up to which crystals can be told apart. */
export const SPARKS = 24;
/** Width of a cell of the net one metre from the eye, metres. Of the nets that count most, a cell is two to four pixels wide and its crystal half of that. */
const NET = 0.0026;
/** How far crystals lean from the snow they lie on, and the share of cells without one that is clean enough. */
const LEAN = 1.7, BLIND = 0.76;

/**
 * Share of the sun that comes back, 0 to 1. `at`: the place along the side, metres. `right` and `up`: where the two numbers of `at` lie in the world.
 * All it needs is given to it. A function with a name is written once for every shader, and must not ask for a uniform itself.
 */
export const glint: N = Fn(([at, dist, look, normal, right, up, light]: N[]) => {
  const size = log2(max(dist, 1)).toVar(), first = floor(size).toVar(), late = fract(size).toVar(), half = normalize(look.add(light)).toVar(), sum = float(0).toVar();
  for (const i of [0, 1]) {
    const net = first.add(i).toVar(), q = at.div(exp2(net).mul(NET)).toVar(), id = floor(q).toVar(), r = dice(uvec3(ivec3(vec3(id, net.add(7))))), way = normalize(normal.add(right.mul(r.x.sub(0.5).mul(LEAN))).add(up.mul(r.y.sub(0.5).mul(LEAN))));
    sum.addAssign(smoothstep(0.985, 0.998, dot(way, half)).mul(step(BLIND, r.z)).mul(smoothstep(0.5, 0.15, q.sub(id).sub(0.5).length())).mul(i ? late : late.oneMinus()));
  }
  return sum;
}).setLayout({ name: "groundGlint", type: "float", inputs: [["at", "vec2"], ["dist", "float"], ["look", "vec3"], ["normal", "vec3"], ["right", "vec3"], ["up", "vec3"], ["light", "vec3"]].map(([name, type]) => ({ name, type })) });
