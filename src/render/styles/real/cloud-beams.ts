/**
 * Sunlight in the open air as the clouds let it through: shafts below their gaps, and lanes of shade between those.
 *
 * All of it goes by the shadows that lie on the ground (`Sky.cloudShade`), so a shaft ends in the sunny spot it belongs to. Close by, the mist asks for `cloudGap` at every step of its walk
 * (`post.ts`). Farther out there is only an even haze, as bright in the shade of a cloud as beside it. `sunnyShare` follows the line of sight through that in a few long strides, and
 * `shadeTakes` tells how much light the haze loses by it. Clouds only ever take light away. Under a clear sky the picture is what it was, no sky burns out, and noon keeps its contrast.
 */
import { SEA } from "../../../contract";
import { LAYER_BLOCKS } from "./clouds";
import type { Sky } from "./sky";
import { Fn, If, Loop, abs, clamp, dot, exp, float, int, luminance, max, min, mix, select, smoothstep, vec3, type N } from "./tsl";

/** What `cloudShade` leaves of the sun under the thickest cloud, and the height of the land for which it lays its shadows. */
export const UNDER = 0.4, LEVEL = 50;
/**
 * The ground takes no sun for lower than the first of these, or its shadows would run away over the land. Beams have to point at the sun that one sees, so they go on to the second.
 * At `LEVEL` both agree at every hour, and under a higher sun they do so everywhere.
 */
const GROUND_LEAN = 0.2, AIR_LEAN = 0.12;
/** Share of the sun that mist in the middle of a shade still gets, from drops that throw it on. */
export const LEAK = 0.15;
/** Metres at which the walk through the haze begins, at which its haze is there in full, at which it ends, and the strides it takes. */
export const NEAR = 24, REACH = 900, STRIDES = 8;
const FULL = 160;
/** Haze to a metre, as `Air` has it, how much more of it stands before the open sky under a low sun, and the share of it that hangs at any height up to the clouds. */
export const HAZE = 0.0006;
const LATE = 1.4, ALOFT = 0.3;
/** Share of the light in the haze that comes straight from the sun: across its beams, and toward it. */
const ACROSS = 0.38, TOWARD = 0.75;
/** The most that shade takes of the light in the haze before a hill, and what is left of any pixel. */
const MOST = 0.85, LEFT = 0.3;
/** Less than any screen shows. */
const FAINT = 0.004;

/** How low the light stands: 1 at the horizon, 0 from the middle of the morning on. */
export const lowSun = (sky: Sky): N => smoothstep(0.55, 0.08, sky.lightDir.y);
/** How much of all this an hour has. Sun and moon change places at the horizon, the moon is too weak to draw rays, and a closed sky has no gaps. */
const hourOf = (sky: Sky): N => smoothstep(0.02, 0.1, sky.lightDir.y).mul(sky.night.oneMinus()).mul(sky.overcast.oneMinus());

/** Tells for any place in the air how much of the sun passes the clouds on its way there: 0 in full shade, 1 in a gap. */
export function cloudGap(sky: Sky): (at: N) => N {
  const y = sky.lightDir.y, lean = sky.lightDir.xz.mul(float(1).div(max(y, AIR_LEAN)).sub(float(1).div(max(y, GROUND_LEAN)))).toVar();
  return (at) => {
    const p = vec3(at).toVar(), off = lean.mul(float(LEVEL).sub(p.y)).toVar();
    return clamp(sky.cloudShade(vec3(p.x.add(off.x), p.y, p.z.add(off.y))).sub(UNDER).div(1 - UNDER), 0, 1);
  };
}

/** A line of sight. */
export interface Look {
  /** Where it starts, which way it goes, one long, and metres to what it meets. */
  eye: N; dir: N; metres: N;
  /** 1 where it meets the sky, 0 on land, and between the two where the drawn land gives way to the sky. */
  beyond: N;
}
/** Metres to the floor of the clouds, or to the sea where the land is not drawn that far. */
const openWay = ({ eye, dir }: Look): N => min(select(dir.y.greaterThan(0), max(float(LEVEL + LAYER_BLOCKS).sub(eye.y), 0), max(eye.y.sub(SEA), 2)).div(max(abs(dir.y), 1e-4)), REACH);
/** Haze at a height, against that at 52. */
const lies = (y: N): N => exp(y.sub(52).mul(-0.05)).min(2.2);

/**
 * Share of the haze along a look that lies in the sun, 0 to 1. `share`: how much of the open is seen at all; without any there is nothing to ask. `jitter`: 0 to 1, another one for
 * each pixel and picture.
 */
export const sunnyShare = (sky: Sky, look: Look, share: N, jitter: N, strides = STRIDES): N => Fn(() => {
  // Land that gives way to the sky takes over its way too, or the horizon would be a line.
  const { eye, dir, metres, beyond } = look, open = openWay(look).toVar(), last = mix(min(metres, open), open, beyond).toVar(), out = float(1).toVar();
  If(share.mul(hourOf(sky)).greaterThan(FAINT).and(last.greaterThan(NEAR)), () => {
    const gap = cloudGap(sky), span = last.sub(NEAR).toVar(), from = float(NEAR).toVar(), keep = float(1).toVar(), sum = float(0).toVar(), all = float(1e-6).toVar();
    const along = (k: N): N => span.mul(k.mul(k).mul(0.65).add(k.mul(0.35))).add(NEAR);
    Loop({ start: int(0), end: int(strides), name: "stride" }, ({ stride }: { stride: N }) => {
      // Each stride counts by its whole length, wherever in it the look falls. So the grain is only that of the shade itself.
      const to = along(float(stride).add(1).div(strides)).toVar(), t = along(float(stride).add(jitter).div(strides)).toVar(), p = eye.add(dir.mul(t)).toVar();
      const thick = smoothstep(NEAR, FULL, t).mul(max(lies(p.y), ALOFT)).mul(to.sub(from)).mul(HAZE), part = exp(thick.negate()).oneMinus().mul(keep).toVar();
      sum.addAssign(gap(p).mul(part)); all.addAssign(part); keep.subAssign(part); from.assign(to);
    });
    out.assign(sum.add(1e-6).div(all));
  });
  return out;
})();

/** A pixel without the light that its haze has lost to clouds. `sunny`: what `sunnyShare` found around it. The same `share`. */
export const shadeTakes = (color: N, sky: Sky, look: Look, share: N, sunny: N): N => Fn(() => {
  const { eye, dir, metres, beyond } = look, out = vec3(color).toVar(), lost = share.mul(hourOf(sky)).mul(sunny.oneMinus()).toVar(), far = max(metres, NEAR).toVar();
  If(lost.greaterThan(FAINT).and(max(far.sub(NEAR), beyond).greaterThan(0)), () => {
    // The sum over the way, as `Air` has it. How far away a thing is tells the pixel itself, so a twig before a far hill keeps its colour.
    const haze = (long: N, least: number): N => { const rise = dir.y.mul(long).mul(0.05).toVar(); return lies(eye.y).mul(select(abs(rise).lessThan(1e-3), float(1), exp(rise.negate()).oneMinus().div(rise))).max(least).mul(long).mul(HAZE); };
    // Shade can take no more from the air before a hill than hangs there. Before the open sky all of the air is behind it.
    const near = exp(haze(far, 0).mul(smoothstep(40, 210, far).mul(0.75).add(0.25)).negate()).oneMinus().mul(smoothstep(NEAR, FULL * 0.6, far)).mul(MOST), wide = exp(haze(openWay(look), ALOFT).mul(lowSun(sky).mul(LATE).add(1)).negate()).oneMinus();
    const toward = max(dot(dir, sky.lightDir), 0).toVar(), direct = mix(float(ACROSS), float(TOWARD), toward.mul(toward).mul(toward)), hue = mix(vec3(1), sky.lightColor.div(max(luminance(sky.lightColor), 1e-4)), 0.4).min(1 / MOST);
    out.assign(max(out.sub(sky.haze(dir, float(0.025)).mul(hue).mul(direct).mul(mix(near, wide, beyond)).mul(lost)), out.mul(LEFT)));
  });
  return out;
})();
