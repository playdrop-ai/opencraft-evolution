/**
 * What the sky holds besides air and clouds: the stars and the band of the Milky Way, and the country that goes on where the drawn land ends.
 * All of it is worked out for one direction from the one small noise picture that the style has anyway.
 */
import { abs, dot, exp, float, floor, fract, hash33, ivec3, length, log2, max, mix, normalize, pow, sign, sin, smoothstep, sqrt, step, texture, vec2, vec3, type N } from "./tsl";

/**
 * Light that stands far over what a picture can hold, led back to a little over `top`. It goes as one number, so a red sky stays red where
 * three numbers cut off one by one turn white. Dark light passes unchanged, and more light is always brighter: twice as much near the end still shows.
 */
export const temper = (light: N, top: N): N => { const c = light.toVar(), k = dot(c, vec3(0.36, 0.5, 0.14)).div(top).toVar(); return c.div(pow(k.mul(k).add(1), 0.42)); };

// ---- The country beyond ---------------------------------------------------------------------------------------------

/** Height of the plain that goes on beyond the drawn land, and how near it may lie: there the drawn land stops. */
const PLAIN = 44, NEAREST = 224;
/** Share of the view that a metre of clear air takes. After 700 m a third of the land is left, after two kilometres next to nothing. */
const HAZY = 1 / 700;
/** What the land gives back of its light, as in light.ts, and how wide a point of the picture is, in radians. */
const LAND = [0.125, 0.12, 0.07] as const, POINT = 0.0014;

/**
 * What shows below the horizon where nothing is drawn: woods, meadows and lakes on a plain, paler with every mile, until they are the air itself at the
 * horizon. `air`: the haze in this direction. Drawn land fades into the same picture, so nobody sees where it stops. Only asked where `dir.y` is under 0.
 */
export function beyond(noise: N, dir: N, eye: N, ground: N, air: N): N {
  const down = max(dir.y.negate(), 1e-3).toVar(), way = max(max(eye.y.sub(PLAIN), 3).div(down), NEAREST).toVar(), at = eye.xz.add(dir.xz.mul(way)).toVar();
  // A point of the picture covers more and more land toward the horizon. The smaller copies of the noise hold the mean of it, so nothing glitters there.
  const size = log2(way.mul(POINT).div(sqrt(down))).toVar(), broad: N = texture(noise, at.mul(0.0011)).level(max(size.sub(1.83), 0)).toVar(), near: N = texture(noise, at.mul(0.0046)).level(max(size.add(0.24), 0)).toVar();
  const woods = smoothstep(0.4, 0.6, broad.r.mul(0.7).add(near.g.mul(0.3))), lake = smoothstep(0.36, 0.28, broad.a), low = smoothstep(0.5, 0.78, broad.g.mul(0.6).add(near.a.mul(0.4))).mul(0.45);
  const soil = ground.mul(vec3(...LAND)).div(Math.PI).mul(mix(vec3(1.25, 1.2, 1.05), vec3(0.5, 0.62, 0.62), woods)).mul(near.r.mul(0.5).add(0.75));
  const keep = exp(way.mul(-HAZY)).mul(low.oneMinus()).mul(smoothstep(0, 0.004, max(dir.y.negate(), 0)));
  return mix(air, mix(soil, air.mul(0.5), lake), keep);
}

// ---- The stars ------------------------------------------------------------------------------------------------------

/** A crowd of stars: cells along one side of a face of the cube they are dealt out on, the share of cells that hold one, how many more in the Milky Way, how wide each is in radians, and its light. */
interface Crowd { cells: number; share: number; more: number; wide: number; least: number; most: number; steep: number }
const BRIGHT: Crowd = { cells: 28, share: 0.055, more: 0.02, wide: 0.0017, least: 0.45, most: 2.2, steep: 3 }, FAINT: Crowd = { cells: 90, share: 0.07, more: 0.17, wide: 0.0012, least: 0.1, most: 0.55, steep: 4 };

/** One star at most in each cell, anywhere in it, and as round at the corners of the cube as in the middle of a face. `restless`: how much they twinkle. */
function stars(d: N, band: N, time: N, restless: N, c: Crowd, salt: number): N {
  const a = abs(d).toVar(), most = max(a.x, max(a.y, a.z)).toVar(), onX = step(most, a.x).toVar(), onY = step(most, a.y).mul(onX.oneMinus()).toVar(), onZ = onX.add(onY).oneMinus().toVar();
  const at = d.yz.mul(onX).add(d.xz.mul(onY)).add(d.xy.mul(onZ)).div(most).toVar(), side = dot(vec3(onX, onY, onZ), sign(d).mul(0.5).add(vec3(0.5, 2.5, 4.5)));
  const cell = floor(at.mul(c.cells / 2)).toVar(), luck = hash33(ivec3(vec3(cell.add(256.5), side.add(salt + 0.5)))).toVar();
  // Cells near the corners are smaller. Fewer of them hold a star, or the cube would show.
  const chance = band.mul(c.more).add(c.share).div(pow(dot(at, at).add(1), 1.5)), rank = luck.x.div(chance).toVar();
  const own = cell.add(luck.yz.mul(0.6).add(0.2)).div(c.cells / 2), off = length(normalize(vec3(at, 1)).sub(normalize(vec3(own, 1)))).div(c.wide).toVar();
  // Most are faint, a few are not: `rank` runs evenly from 0 to 1 among those that are there.
  const power = pow(rank.oneMinus().clamp(0, 1), c.steep).mul(c.most).add(c.least), beat = sin(time.mul(luck.z.mul(5).add(3)).add(luck.y.mul(80))).mul(restless).add(1);
  return mix(vec3(1.25, 0.93, 0.66), vec3(0.74, 0.92, 1.32), fract(luck.y.mul(61.7))).mul(step(rank, float(1))).mul(exp(off.mul(off).negate())).mul(power).mul(beat);
}

/** Across the Milky Way, toward its heart, and along it. At midnight the heart stands a third of the way down from overhead. */
const ACROSS = [0.48, 0.36, -0.8] as const, HEART = [-0.8575, 0, -0.5145] as const, ALONG = [-0.1852, 0.933, 0.3087] as const;

/** Stars and Milky Way in a direction. `turn`: cosine and sine of the hour, for the dome goes round with the sun. The bright stars come out first. */
export function nightSky(noise: N, dir: N, turn: N, night: N, time: N): N {
  const d = vec3(dir.x.mul(turn.x).add(dir.y.mul(turn.y)), dir.y.mul(turn.x).sub(dir.x.mul(turn.y)), dir.z).toVar(), high = dir.y.max(0).toVar();
  const off = dot(d, vec3(...ACROSS)).toVar(), way = vec2(dot(d, vec3(...HEART)), dot(d, vec3(...ALONG))).toVar();
  const broad: N = texture(noise, way.mul(0.55).add(off.mul(0.4))).level(0).toVar(), fine: N = texture(noise, way.mul(1.9).add(vec2(off.mul(-1.3), off.mul(1.6))).add(broad.rg.mul(0.12))).level(0).toVar();
  const middle = off.add(broad.r.sub(0.5).mul(0.14)).toVar(), band = exp(middle.mul(middle).mul(-26)).toVar(), heart = exp(way.x.oneMinus().mul(-5).sub(off.mul(off).mul(12)));
  // Clouds of dust lie along its middle and hide what is behind them.
  const lane = off.add(broad.a.sub(0.5).mul(0.13)).toVar(), clear = exp(lane.mul(lane).mul(-300)).mul(smoothstep(0.25, 0.6, fine.r)).mul(0.8).oneMinus();
  const arms = vec3(0.3, 0.42, 0.72).mul(band).mul(fine.g.mul(0.9).add(0.25)).mul(broad.a.mul(0.7).add(0.5)).mul(0.055), milk = arms.add(vec3(0.72, 0.5, 0.34).mul(heart).mul(fine.r.mul(0.6).add(0.6)).mul(0.07)).mul(clear);
  // Low down there is more air before them. It takes their light and makes them flicker.
  const thin = exp(float(-0.12).div(high.add(0.05))), restless = exp(high.mul(-6)).mul(0.35).add(0.1).toVar();
  return stars(d, band, time, restless, BRIGHT, 0).mul(smoothstep(0.45, 0.8, night)).add(stars(d, band, time, restless, FAINT, 8).add(milk).mul(smoothstep(0.65, 1, night))).mul(thin);
}
