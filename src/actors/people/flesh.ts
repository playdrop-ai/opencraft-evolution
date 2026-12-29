/**
 * Real look: the skin of one's own hand, a hand's breadth before the eye. A net of fine lines that runs round the fingers more than along them, each a groove that is
 * darker, redder and duller than the skin between; blood and brown that come and go over a finger's breadth; and nails that shine and lie in a dull fold. A line of
 * skin is a fifth of a millimetre wide and a point of the picture three times that, so the net is drawn larger than life, or there would be none.
 *
 * All of it goes up and down about the colour that the body brings along: on the whole a hand stays as dark and as warm as it was.
 */
import * as TSL from "three/tsl";
import type { N } from "../../render/types";
import { drawable, grain, line, lineRise } from "../draw/grain";

const { dot, max, mix, sin, smoothstep, vec2, vec3 } = TSL as unknown as Record<string, N>;

/**
 * Whether a paint can be skin of ours: red before green before blue, none of them far off. Gloves of rubber, blue people and grey stone are not, and get none of this.
 * Brown leather is, as far as a colour can tell, and lines suit it too.
 */
export const skinlike = (color: N): N => {
  const top = color.x.max(0.004) as N, g = color.y.div(top) as N, b = color.z.div(top) as N;
  return smoothstep(0.25, 0.36, g).mul(smoothstep(0.78, 0.9, g).oneMinus()).mul(smoothstep(0.08, 0.16, b)).mul(smoothstep(0.66, 0.82, b).oneMinus()) as N;
};

/** The two ways of the net at rest, where an arm lies along X: how fast it changes along a line, across it, and through the hand, in cells for each metre. */
const NET = [{ along: [0.309, 0.951], cells: [115, 345, 265], deep: 0.019, tone: 0.31 }, { along: [0.669, -0.743], cells: [140, 430, 330], deep: 0.014, tone: 0.235 }] as const;
/** The higher, the narrower a line. */
export const THIN = 40;
/** What a line of the net is on the whole. Taken off, so that the net darkens no hand. */
export const MEAN = 0.44;

export interface Skin { at: N; ax: N; ay: N; color: N; open: N; nail: N; /** How dull the picture of the body says it is. */ dull: N; /** 1 where there is blood under it for certain. */ blood: N; /** Fine noise, -1 to 1, as far as it can be drawn. */ fuzz: N }
/** `slope`: how the relief rises to the right and down, from point to point, in metres of the body. May stand inside a branch. */
export function flesh({ at, ax, ay, color, open, nail, dull, blood, fuzz }: Skin): { color: N; rough: N; slope: N } {
  const slope = vec2(0).toVar() as N, net = TSL.float(0).toVar() as N, soft = nail.oneMinus().toVar() as N, lost = TSL.float(0).toVar() as N;
  NET.forEach(({ along: [c, s], cells, deep, tone }, i) => {
    const turn = (v: N): N => vec3(v.x.mul(c).add(v.z.mul(s)), v.z.mul(c).sub(v.x.mul(s)), v.y) as N, scale = vec3(...cells), n = grain(turn(at).mul(scale).add(3.1 + i * 7.7)).toVar() as N, tx = turn(ax).toVar() as N, ty = turn(ay).toVar() as N;
    const see = drawable(tx, ty, scale).mul(soft).toVar() as N, on = line(n.x, THIN).toVar() as N, rise = n.yzw.mul(scale.div(cells[1])).mul(lineRise(n.x, on, THIN).mul(see).mul(-deep)).toVar() as N;
    slope.addAssign(vec2(dot(rise, tx), dot(rise, ty))); net.addAssign(on.sub(MEAN).mul(tone).mul(see)); lost.addAssign(see.oneMinus().mul(0.5));
  });
  const slow = grain(at.mul(vec3(64, 74, 74)).add(2.6)).toVar() as N, fold = nail.mul(soft).mul(4).toVar() as N;
  // A nail has fine ridges from its root to its tip. They break its light into lines.
  const ridge = sin(at.z.mul(3600).add(slow.y.mul(2))).mul(nail).mul(drawable(ax, ay, vec3(0, 0, 860))).mul(0.045).toVar() as N; slope.addAssign(vec2(ax.z, ay.z).mul(ridge));

  const flush = vec3(0.022, -0.082, -0.108).mul(slow.x).add(vec3(-0.035, -0.055, -0.07).mul(slow.z.mul(0.6))).mul(blood) as N, lines = mix(vec3(-0.38), vec3(-0.35, -0.45, -0.48), blood).mul(net) as N, pores = fuzz.mul(-0.032).mul(soft) as N;
  const tone = color.mul(flush.add(lines).add(pores).add(1)).toVar() as N;
  // Light that comes out from between two fingers has been on skin before, and took its colour each time. Other bodies have grey there.
  const deeper = tone.div(max(tone.x, 0.004)).clamp(0, 1).toVar() as N; tone.mulAssign(mix(vec3(1), deeper, open.oneMinus().mul(blood).mul(0.42)));
  // A nail is clear and shows the flesh under it: a trace paler than the finger. More than that was white paint, in full sun and on dark skin above all.
  const light = dot(color, vec3(0.3, 0.55, 0.15)) as N, plate = color.mul(0.97).add(light.mul(vec3(0.13, 0.08, 0.065))).add(vec3(0.008, 0.005, 0.004)) as N;
  tone.assign(mix(tone, plate.mul(slow.x.mul(0.05).add(1)), nail.mul(0.85)).mul(mix(vec3(1), vec3(0.8, 0.7, 0.67), fold.mul(0.6))));
  // Broaden the highlights across the knuckles. Only the nail plate has a sharp reflection.
  const skin = dull.mul(0.28).add(0.554).add(net.mul(0.295)).sub(smoothstep(-0.1, 0.5, slow.y).mul(0.068)).add(fuzz.mul(0.028)).add(lost.mul(0.028)).clamp(0.59, 0.84) as N;
  return { color: tone.max(0), rough: mix(skin, mix(TSL.float(0.49), TSL.float(0.65), fold), nail.mul(0.9)), slope };
}
