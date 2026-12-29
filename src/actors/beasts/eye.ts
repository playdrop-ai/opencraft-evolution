/**
 * An eye of the real look. The ball is a clear, wet window, and what one looks at lies deeper: the iris a third of the ball below it, with fibres that run in to the pupil, and a dark rim. What makes an
 * eye look at somebody is mostly what it mirrors. A lid and a brow hide the sky from its upper part and the land lies in its lower one, so of the sky only a bright patch is left.
 */
import * as TSL from "three/tsl";
import type { N } from "../../render/types";
import { falling } from "./coat";

const { atan, clamp, cos, cross, dot, float, max, min, mix, reflect, refract, sin, smoothstep, vec2, vec3 } = TSL as unknown as Record<string, N>;

/** How much slower light is in the wet of an eye. */
const WET = 1.336;
/** How far the lids open above and below for a `wide` of 1, in radians: the angles of the bakery. */
const ABOVE = 0.646, BELOW = 0.663;
/** What is left of the mirrored light where the eye mirrors land, lid or lashes. */
const HIDDEN = 0.24;

export interface Ball {
  /** Way over the ball from the middle of the iris, radians: to its side and up. */
  at: N;
  /** Radians of the ball to one point of the screen. */
  fine: N;
  /** In view space: the ball's normal, the way up for this eye, up in the world, and the way to who looks. */
  normal: N; up: N; sky: N; eye: N;
  iris: N; /** 1 for a level bar. */ bar: N; wide: N; /** Radians from the middle to the rim of the iris. */ rim: N;
  /** 1 or -1: which way along the side the nose is. */ nose: N;
  /** Light of the day at the place, 0 to 1. Pupils open in the dark. */ day: N;
}

export function eyeball(b: Ball): { color: N; normal: N; rough: N; open: N; relief: N } {
  const turn = b.at.length().max(1e-4).toVar() as N, over = b.at.mul(sin(turn).div(turn)).toVar() as N, ahead = cos(turn).toVar() as N;
  // The normal and the way up are known here, and how the two lie to the axis of the eye. That gives the axis.
  // At the very top and bottom of the ball every way is level; a trace of another one keeps these from being no way at all.
  const level = b.normal.sub(b.up.mul(dot(b.normal, b.up))).add(b.eye.mul(1e-3)).normalize().toVar() as N, look = level.mul(ahead).sub(cross(b.up, level).mul(over.x)).add(level.mul(1e-3)).normalize().toVar() as N, side = cross(b.up, look).toVar() as N;
  const place = vec3(over, ahead).toVar() as N, from = vec3(dot(b.eye, side), dot(b.eye, b.up), dot(b.eye, look)).toVar() as N, into = refract(from.negate(), place, float(1 / WET)).toVar() as N;
  const flat = cos(b.rim).toVar() as N, deep = ahead.sub(flat).max(0).div(max(into.z.negate(), 0.25)).toVar() as N, hit = place.xy.add(into.xy.mul(deep)).div(sin(b.rim)).toVar() as N, out = hit.length().toVar() as N;

  const soft = clamp(b.fine.div(b.rim).mul(0.9), 0.02, 0.6).toVar() as N, wide = mix(vec2(mix(float(0.5), float(0.32), b.day)), vec2(0.56, mix(float(0.4), float(0.22), b.day)), b.bar).toVar() as N;
  const pupil = hit.div(wide).length().toVar() as N, blur = soft.div(min(wide.x, wide.y)).min(0.8).toVar() as N, black = smoothstep(blur.oneMinus(), blur.add(1), pupil).oneMinus().toVar() as N;
  // Whole numbers of waves, so that the fibres close round the eye.
  const round = atan(hit.y, hit.x.add(1e-5)).toVar() as N, fibre = sin(round.mul(23).add(sin(round.mul(7)).mul(1.7)).add(out.mul(2))).mul(0.6).add(sin(round.mul(41).add(out.mul(5))).mul(0.4)).mul(falling(0.05, 0.22, soft)).toVar() as N;
  // Light that comes in from above through the window falls on the lower half of the iris.
  const lit = clamp(hit.y.mul(-0.7).add(0.45), 0, 1).mul(1.1).add(0.6) as N, rim = smoothstep(0.7, 1, out).mul(0.8).oneMinus() as N, ruff = falling(0.05, 0.5, pupil.sub(1).max(0)).mul(0.3).add(1) as N;
  const iris = b.iris.mul(1.9).mul(fibre.mul(0.3).add(1)).mul(lit).mul(rim).mul(ruff) as N;
  const corner = smoothstep(0.95, 1.4, b.at.x.mul(b.nose)) as N, white = mix(mix(vec3(0.075, 0.052, 0.042), b.iris, 0.25), vec3(0.2, 0.07, 0.06), corner) as N, edge = b.rim.mul(soft).add(0.05).toVar() as N;
  const inside = smoothstep(b.rim.sub(edge), b.rim.add(edge), turn).oneMinus().toVar() as N;
  const deepColor = mix(white, mix(iris, vec3(0.004), black), inside).toVar() as N;

  // The lid lies over the ball and keeps light from it, most right under its edge.
  const above = b.wide.mul(ABOVE).sub(b.at.y).toVar() as N, below = b.wide.mul(BELOW).add(b.at.y).toVar() as N, shade = smoothstep(-0.05, 0.42, above).mul(0.68).add(0.32).mul(smoothstep(-0.05, 0.22, below).mul(0.35).add(0.65)).toVar() as N;
  // Along the lower lid stands a line of tears, and it holds the sky.
  const tear = falling(0.03, 0.13, below.abs()).mul(falling(0.05, 0.3, b.fine)).toVar() as N, normal = b.normal.add(b.up.mul(tear.mul(0.75))).normalize().toVar() as N;
  const mirror = reflect(b.eye.negate(), normal).toVar() as N, seen = smoothstep(0.02, 0.34, dot(mirror, b.sky)).mul(falling(0.8, 0.98, dot(mirror, b.up))).mul(smoothstep(-0.02, 0.3, above)).toVar() as N;
  const open = mix(float(HIDDEN), float(1), seen).toVar() as N;
  // A ball that is a few points wide would throw the sun at one of them in one frame and at none in the next. So it is as dull as it is small.
  const rough = clamp(b.fine.mul(b.fine).mul(0.08), 0, 0.02).add(1e-4).pow(0.25) as N;
  // `open` takes soft light from the iris as well, and that one lies in no shade: most of it is given back.
  return { color: deepColor.mul(shade).div(open.pow(0.6)), normal, rough, open, relief: open.pow(0.6).mul(shade.mul(0.4).add(0.6)) };
}
