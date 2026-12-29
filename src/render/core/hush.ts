/**
 * Shared air: the Hush, the end of the loaded land, and the dark of caves. All four styles read it here, so the same
 * trees, towers and shores show or hide in every look. A style may choose how the air is drawn (steps, bands, drift),
 * never how far one can see through it.
 *
 * Distances are metres (blocks) and do not depend on the device: a phone sees as far into the Hush as a desktop.
 * Under a full Hush a surface keeps all its contrast up to 9 m, half of it at 30 m, a tenth at 70 m, none at 90 m. A
 * thinner Hush (dusk, or a lamp close to the camera) stretches the way behind the clear metres: at half strength the
 * last trace is gone at 171 m.
 */
import type { FrameNodes, N } from "../types";
import { cut, screenRay, stepped } from "../moments/view";
import { waveClear } from "../moments/wave";
import { moonlit } from "./evening";
import { cameraOpen, landReach } from "./surroundings";
import { Fn, abs, clamp, dot, exp, float, max, mix, pow, rgb, sin, smoothstep } from "./tsl";

/** Metres that stay clear, and where the last trace is gone. From FADE on, what is left is taken down to nothing. */
export const HUSH_CLEAR = 9, HUSH_FADE = 70, HUSH_GONE = 90;
/** exp(-(a x + b x x)) with x metres behind the clear ones: exactly 1/2 at `half`, 1/10 at `tenth`, and nothing left at `gone`. */
interface Fall { a: number; b: number; tenth: number; gone: number }
function fall(half: number, tenth: number, gone: number): Fall {
  const b = (Math.log(10) / tenth - Math.log(2) / half) / (tenth - half);
  return { a: Math.log(2) / half - b * half, b, tenth, gone };
}
const HUSH_FALL = fall(30 - HUSH_CLEAR, HUSH_FADE - HUSH_CLEAR, HUSH_GONE - HUSH_CLEAR);
/** Share of the way through the Hush that full lamplight saves. A lit camp at 45 m looks as clear as a dark one at 18 m. */
const LAMP_CUT = 0.75;
/** Block light, 0..1, at which the Hush starts to thin and where it is as thin as it gets (about 2 and 10 of 15). */
const LAMP_FROM = 0.14, LAMP_FULL = 0.62;
/**
 * Where the end of the land starts to close and where it is closed, as shares of the way to which land is drawn: with the
 * coarse land behind the real one that is 224 m on a desktop and 160 on a phone, else the live view distance. It is measured
 * over the ground, as land is loaded: a tower or a tree then goes from root to crown at once, not top first. New land
 * comes in 4 m before the view distance, when next to nothing of it shows yet.
 */
const END_FROM = 0.8, END_FULL = 0.95;
/**
 * The most that clear air may take from anything this side of that end. Haze that went on to the full, as it did in every
 * style, let a phone see straight through its trees from half the view distance on: at 45 m a trunk was half sky.
 */
export const HAZE_MOST = 0.45;
/** The same where the coarse land ends: things grow paler with every hill, and stay solid. */
export const FAR_MOST = 0.74;

/** The little arithmetic both versions need, so that shader and tests run the very same formula. */
interface Ops<T> { n(v: number): T; add(a: T, b: T): T; mul(a: T, b: T): T; exp(a: T): T; over(a: T, from: number, to: number): T }
const plain: Ops<number> = {
  n: (v) => v, add: (a, b) => a + b, mul: (a, b) => a * b, exp: Math.exp,
  over: (a, from, to) => { const k = Math.min(1, Math.max(0, (a - from) / (to - from))); return k * k * (3 - 2 * k); },
};
const shader: Ops<N> = { n: (v) => float(v), add: (a, b) => a.add(b), mul: (a, b) => a.mul(b), exp: (a) => exp(a), over: (a, from, to) => smoothstep(from, to, a) };

function veil<T>(o: Ops<T>, behind: T, { a, b, tenth, gone }: Fall): T {
  return o.mul(o.exp(o.mul(o.n(-1), o.mul(behind, o.add(o.n(a), o.mul(behind, o.n(b)))))), o.add(o.n(1), o.mul(o.n(-1), o.over(behind, tenth, gone))));
}
const lampCut = <T>(o: Ops<T>, lamp: T): T => o.add(o.n(1), o.mul(o.n(-LAMP_CUT), o.over(lamp, LAMP_FROM, LAMP_FULL)));

/** Plain version: share of contrast a surface keeps. `lamp` is the strongest channel of its block light, 0..1. */
export function hushKeepAt(metres: number, hush = 1, lamp = 0): number {
  return veil(plain, Math.max(0, metres - HUSH_CLEAR) * lampCut(plain, lamp) * hush, HUSH_FALL);
}
/** 1 - x. */
const rest = <T>(o: Ops<T>, x: T): T => o.add(o.n(1), o.mul(o.n(-1), x));
/** Haze of a clear day: thin haze stays nearly as the style lays it, full haze ends at `most`; then comes the end of the land. */
const hazed = <T>(o: Ops<T>, own: T, end: T, most: T): T => rest(o, o.mul(rest(o, o.mul(own, rest(o, o.mul(own, rest(o, most))))), rest(o, end)));
/** Plain version of `landEnd`. */
export const landEndAt = (ground: number, reach: number): number => plain.over(ground / reach, END_FROM, END_FULL);
/** Plain version of `hazeMost` in the open. `far` is how far the coarse land goes. */
export const hazeMostAt = (ground: number, reach: number, far: number): number => HAZE_MOST + (FAR_MOST - HAZE_MOST) * plain.over(ground, reach * 0.8, Math.max(reach * 1.6, far));
/** Plain version of `airShare` in the open. `far` is how far the coarse land goes. */
export function airShareAt(metres: number, own: number, hush: number, reach: number, lamp = 0, ground = metres, far = reach): number {
  const end = landEndAt(ground, far), clear = hazed(plain, own, end, hazeMostAt(ground, reach, far));
  return 1 - hushKeepAt(metres, hush, lamp) * (1 - clear - (end - clear) * hushCoverAt(hush));
}

/** Strongest channel of coloured block light: what `airShare` takes as `lamp`. */
export const lampPeak = (blockLight: N): N => max(max(blockLight.x, blockLight.y), blockLight.z);
/** Share of contrast that gets through the Hush alone. Metres that a Waylamp's wave has just swept do not count. */
export const hushKeep = (n: FrameNodes, metres: N, lamp: N = float(0)): N =>
  veil(shader, max(metres.sub(waveClear(metres)).sub(HUSH_CLEAR), 0).mul(lampCut(shader, lamp)).mul(n.hush), HUSH_FALL);
/** The least contrast `lampGain` counts on. Too little to see, enough to divide by. */
export const HUSH_TRACE = 1 / 512;
/**
 * For styles that lay the air over a finished picture, where nobody knows any more what a lamp lights: brighten the
 * surface by this, then lay `max(hushKeep(n, metres), HUSH_TRACE)` over all of it.
 */
export const lampGain = (n: FrameNodes, metres: N, lamp: N): N => hushKeep(n, metres, lamp).div(max(hushKeep(n, metres), HUSH_TRACE)).max(1);
/** Metres to a point as a map shows them, without the height. */
export const overGround = (n: FrameNodes, world: N): N => world.xz.sub(n.cameraPos.xz).length();
/** 0 on near land, 1 where the drawn land ends, `metres` over the ground. That way is shorter while land is missing. */
export const landEnd = (n: FrameNodes, metres: N): N => smoothstep(END_FROM, END_FULL, metres.div(max(n.viewDistance, landReach)));
/**
 * What a style's own haze may take at the most: HAZE_MOST in the open, all of it inside the ground, where no sky stands
 * behind. With `ground`, metres over the ground, it grows to FAR_MOST over the coarse land. With `sky`, the sky light of the
 * surface, land seen from under a roof keeps the haze of the open, or every window would show a paler world.
 */
export const hazeMost = (n?: FrameNodes, ground?: N, sky?: N): N => {
  const most: N = n && ground ? mix(float(HAZE_MOST), float(FAR_MOST), smoothstep(n.viewDistance.mul(0.8), max(n.viewDistance.mul(1.6), landReach), ground)) : float(HAZE_MOST);
  return mix(float(1), most, sky ? skyBehind(sky) : smoothstep(0.35, 0.65, cameraOpen));
};
/**
 * How much air covers a surface, 0..1. `own` is the haze a style has in clear weather, 0 to 1; it gives way to the shared
 * veil as the Hush closes the sky, and the end of the land stays hidden throughout. `ground` is `overGround` of the surface,
 * `sky` its sky light.
 */
export const airShare = (n: FrameNodes, metres: N, own: N, lamp: N = float(0), ground: N = metres, sky?: N): N => {
  const end = landEnd(n, ground).toVar();
  return float(1).sub(hushKeep(n, metres, lamp).mul(mix(hazed(shader, own, end, hazeMost(n, ground, sky)), end, hushCover(n)).oneMinus()));
};
/**
 * How much of the finished sky, clouds and bands included, may show in the air before a surface: all of it where the land
 * ends or the Hush has swallowed the thing, so that no outline stays, and nothing before, for haze is one even tone there,
 * or a hill would look like glass. `air` is what `airShare` gave.
 */
export const skyShows = (n: FrameNodes, air: N, ground: N): N => max(landEnd(n, ground), smoothstep(0.82, 1, air));

/**
 * Water. A diver sees everything 2 m ahead, half of it at 9 m, a tenth at 22 m, nothing at 30 m. Seen from above, the
 * bed keeps half its contrast under 1.6 blocks of water, a tenth under 5.4, and is gone at 8. Both are totals: whatever a
 * style lays between eye and thing (silt, murk, tint, glaze) adds up to this. Red may go sooner than green, that is
 * beauty; mirror, foam and glints may cover more, for they lie on the water and not in it.
 */
export const WATER_CLEAR = 2, WATER_GONE = 30, BED_GONE = 8;
const WATER_FALL = fall(9 - WATER_CLEAR, 22 - WATER_CLEAR, WATER_GONE - WATER_CLEAR), BED_FALL = fall(1.6, 5.4, BED_GONE);
/** Who looks along the water sees through more of it than it is deep. From this share on, the way counts and not the depth. */
const BED_SLANT = 0.6;
/** Depth to count with where nobody knows it: water under a roof, in styles that cannot measure it. */
export const BED_UNKNOWN = 2;
/** Plain version: share of contrast a thing keeps for a diver, `metres` away. */
export const waterKeepAt = (metres: number): number => veil(plain, Math.max(0, metres - WATER_CLEAR), WATER_FALL);
/** Plain version: share of contrast the bed keeps from above, `depth` blocks under the surface, after `way` blocks of water. */
export const bedKeepAt = (depth: number, way = depth): number => veil(plain, Math.max(0, depth, way * BED_SLANT), BED_FALL);
export const waterKeep = (metres: N): N => veil(shader, max(metres.sub(WATER_CLEAR), 0), WATER_FALL);
export const bedKeep = (depth: N, way: N): N => veil(shader, max(max(depth, way.mul(BED_SLANT)), 0), BED_FALL);

/** Colours of the shared air as they should look on screen: a bruised violet, darker overhead, a little lighter low down. */
export const HUSH_LOW = "#312545", HUSH_HIGH = "#181325", HUSH_MOON = "#7f729c";
/** What fills a cave in the distance: slate, never black, never sky. Under the Hush it leans to violet. */
export const CAVE_AIR = "#232b3d", CAVE_HUSH = "#2a2440";

/** How much of the sky the Hush has closed, 0..1. It closes well before it is full, so a lamp nearby brings no star back. */
const COVER_FROM = 0.12, COVER_FULL = 0.68;
export const hushCoverAt = (hush: number): number => plain.over(hush, COVER_FROM, COVER_FULL);
/** How soft the edge of the Hush is in the sky, as a share of the way it has to climb. */
const COVER_SOFT = 0.3;
/**
 * The Hush does not dim the sky like a lamp, it comes: a bank that rises out of the horizon away from the sunset, climbs
 * overhead and closes over the last light in the west. In the morning it opens toward the sunrise first and sinks back.
 * `climb` is 0 where it arrives first and 1 where it arrives last; `total` is `hushCoverAt`.
 */
export const coverAlong = (total: number, climb: number): number => plain.over(total * (1 + COVER_SOFT) - climb, 0, COVER_SOFT);
/** Mix every sky and fog colour toward `hushSky` by how closed the Hush is along
 * the view ray. Pass the unit world direction for partial render targets. */
export const hushCover = (n: FrameNodes, ray: N = screenRay()): N => skyCover(ray, n.dayPhase, n.time, n.hush, cut.z);
const skyCover = Fn(([ray, phase, time, hush, steps]: N[]) => {
  const high = abs(ray.y), day = clamp(phase.sub(0.75).mul(16), -1, 1);
  const slow = time.mul(0.05), lobes = sin(ray.x.mul(5.3).add(ray.z.mul(3.1)).add(slow)).mul(0.05).add(sin(ray.z.mul(9.7).sub(ray.x.mul(4.3)).sub(slow.mul(1.7))).mul(0.03));
  // The sun sets toward -X and rises toward +X.
  const climb = clamp(high.mul(0.72).add(ray.x.mul(day).mul(0.5).add(0.5).mul(0.28)).add(lobes), 0, 1);
  return stepped(smoothstep(0, COVER_SOFT, smoothstep(COVER_FROM, COVER_FULL, hush).mul(1 + COVER_SOFT).sub(climb)), steps);
}).setLayout({ name: "hushSkyCover", type: "float", inputs: [
  { name: "ray", type: "vec3" }, { name: "phase", type: "float" }, { name: "time", type: "float" },
  { name: "hush", type: "float" }, { name: "steps", type: "float" },
] });

/** Multiply stars, clouds, curtains, sun and moon discs by this: 1 in clear air, 0 once the sky is closed. */
export const clearSky = (n: FrameNodes): N => hushCover(n).oneMinus();

/** The Hush by height of the view ray, linear light. `up` is dir.y; a style may cut it into steps first. */
export const hushAir = (up: N): N => mix(rgb(HUSH_LOW), rgb(HUSH_HIGH), smoothstep(0, 0.62, max(up, 0)));
/** All that is left of the moon: a wide smear without an edge, 0..1. Mix toward `rgb(HUSH_MOON)` by it. */
export const moonSmear = (n: FrameNodes, dir: N): N => {
  const near = clamp(dot(dir, n.sunDir), 0, 1).mul(moonlit(n));
  return pow(near, float(26)).mul(0.34).add(pow(near, float(5)).mul(0.14)).mul(n.daylight.oneMinus());
};
/** Sky under the Hush, smear included. Fog must use the same colour as the sky, so that nothing shows past 90 m. */
export const hushSky = (n: FrameNodes, dir: N, up: N = dir.y): N => mix(hushAir(up), rgb(HUSH_MOON), moonSmear(n, dir));
/** Colour of far rock inside the ground, linear light, the same at noon and at midnight. */
export const caveAir = (n: FrameNodes): N => mix(rgb(CAVE_AIR), rgb(CAVE_HUSH), n.hush);
/**
 * 1 where distance ends in the sky, 0 where it ends in rock. `sky` is the sky light of the surface: seen from inside a
 * cave only what stands under the sky fades to the sky; from the open everything does.
 */
export const skyBehind = (sky: N): N => mix(smoothstep(0.3, 0.5, sky), float(1), smoothstep(0.35, 0.65, cameraOpen));
