/**
 * The waves of open water: trains of them, from three metres long down to a hand's breadth, that run mostly with the wind and cross each other. They are sums and
 * no picture, so they never repeat within sight, cost no reads, and know how steep they are at every size. A train too fine for a pixel is not drawn there.
 * Its slopes are not forgotten: they are handed on as roughness, and the sun on far water stays as bright and grows as wide as it should.
 */
import { gust } from "../../core/decode";
import { cos, dot, exp, float, fract, max, mix, sin, vec2, vec3, vec4, type N } from "./tsl";

/** Metres after which the field meets itself. Every train goes round in whole turns there, so places far from the middle of the world keep their full precision. */
export const WRAP = 64;
/** Whole turns along x and z on that way, and how steep the train is: the mean square of its slope, in thousandths. */
export const TRAINS = [
  [20, 9, 2.2], [24, -23, 3.0], [51, 17, 3.6], [38, 73, 4.0],
  [128, -102, 3.8], [283, 161, 3.2], [182, -530, 2.6], [874, 217, 1.8],
] as const;
/**
 * A second train beside each of these, nearly as long and nearly the same way, that goes round on a way of its own. Two such trains now help and now hinder each other, so waves come in groups with
 * quiet water between them, as they do on every lake, and where one field meets itself the other does not: both together only do after 320 metres. The two share the steepness of the one.
 */
export const SECOND = 80;
export const PARTNERS = [
  [32, 5], [32, -17], [47, 35], [86, 81],
  [168, -59], [226, 261], [393, -467], [955, -131],
] as const;
/** Slope that is always too fine to see: ripples shorter than any train, under a light wind. */
export const RIPPLES = 0.0006;
/** Weight that small waves run by, against that of the earth: a pond that hurries looks like a model of one. */
const SLOW = 0.6, GRAVITY = 9.81, TENSION = 7.3e-5;
/** Crests are sharper than troughs. `EVEN` keeps the steepness of a train the same whatever this is: the root of twice the mean of (cos p · exp(SHARP sin p))². */
const SHARP = 0.6, EVEN = 1.0914;
/** How fast a train fades as it turns by more of its length from pixel to pixel. Three quarters are left at a fifth of a turn, a fifth at the half. */
export const FADE = 0.18;
/** How the two slow numbers of `Sea` bend each train, for the first field and the second: the long ones, then the short ones by their own number and by that of the long ones. */
const BENDS = [
  [[2.4, -3.8, 5.2, -6.6], [3.1, -2.6, 4.3, -5.2], [-4, 5, 6, -7]],
  [[-3.1, 4.4, -2.7, 5.9], [-4.6, 3.4, -3.3, 2.9], [3, -6, 4, 5]],
] as const;

export interface Sea {
  /** Strength of the long trains and of the short ones. 1 is a light wind. */
  long: N; short: N;
  /** Two slow, unrelated numbers from 0 to 1 that drift over the water. They bend the crests, or the trains would lie like corduroy. */
  bend: N; bendShort: N;
}
/** Where the two slow numbers are read in the noise: `bend` from the last channel of the first, `bendShort` from that of the second, whose first channel also makes the short waves uneven. */
export const drifts = (at: N, time: N): { slow: N; quick: N } => ({ slow: at.mul(0.047).add(vec2(time.mul(0.011), time.mul(0.007))), quick: at.mul(0.31).add(vec2(time.mul(0.03), time.mul(-0.041))) });
/** Metres before the wind at which a place on the water asks whether there is water, and what each of them counts. */
export const FETCH = [[2, 0.3], [7, 0.35], [16, 0.35]] as const;
/** What stirs a place on the water. `ruffle`, `lanes`: as in breeze.ts. `outside`: how open it lies to the wind, `room`: how much water lies before the wind, `flows`: 1 where it runs from level to level. */
export interface Stirred { ruffle: N; lanes: N; outside: N; room: N; flows: N }
/**
 * How strong the waves are there: that of the long trains and of the short ones, before the noise makes those uneven, and how far the wind has roused it. The surface and the light under it both go by
 * this, so the nets on a bed are those of the waves over it.
 */
export function seaOf({ ruffle, lanes, outside, room, flows }: Stirred): { roused: N; long: N; short: N } {
  // Before the Hush it freshens. Water in a cave only breathes, and what runs is never still, wherever it is.
  const fresh = (gust as N).mul(0.35).add(1).toVar(), roused = max(ruffle.mul(outside).mul(room.mul(0.7).add(0.3)).mul(fresh), flows.mul(0.7)).toVar();
  return { roused, long: mix(float(0.2), lanes.mul(0.6).add(0.4).mul(fresh), outside).mul(room.mul(0.65).add(0.35)), short: roused.mul(1.15).add(0.08) };
}

/** Four trains of a field. `half`: 0 for the long ones, 1 for the short ones. `pick`: one number of each, by its radians to a metre along x and z. `phase`: where in its turn each of them is. */
interface Four { half: 0 | 1; pick: (of: (kx: number, kz: number) => number) => N; phase: N; steep: N }
function trainsAt(at: N, time: N, sea: Sea, pairs: boolean, each: (four: Four) => void): void {
  const fields: [number, readonly (readonly number[])[]][] = pairs ? [[WRAP, TRAINS], [SECOND, PARTNERS]] : [[WRAP, TRAINS]];
  fields.forEach(([wrap, trains], field) => {
    const p = fract(at.div(wrap)).mul(wrap).toVar(), turn = (Math.PI * 2) / wrap, [slow, own, other] = BENDS[field];
    for (const half of [0, 1] as const) {
      const first = half * 4, four = trains.slice(first, first + 4), pick: Four["pick"] = (of) => vec4(...four.map(([x, z]) => of(x * turn, z * turn)));
      const speed = pick((x, z) => { const k = Math.hypot(x, z); return SLOW * Math.sqrt(GRAVITY * k + TENSION * k ** 3); });
      const phase = pick((x) => x).mul(p.x).add(pick((_, z) => z).mul(p.y)).sub(speed.mul(time)).add(half ? vec4(...own).mul(sea.bendShort).add(vec4(...other).mul(sea.bend)) : vec4(...slow).mul(sea.bend)).toVar();
      const steep = vec4(...TRAINS.slice(first, first + 4).map(([, , s]) => Math.sqrt((s / 1000) * (2 / fields.length)))).mul(half ? sea.short : sea.long).toVar();
      each({ half, pick, phase, steep });
    }
  });
}
/**
 * `at`: a place on the water in metres. `across`, `along`: how that place moves from one pixel to the next, sideways and upward. `pairs`: with the second train beside each.
 * Returns the way the surface leans, to be added to a normal that points straight up, and the slope that a pixel cannot hold.
 */
export function waves(at: N, time: N, across: N, along: N, sea: Sea, pairs = true): { lean: N; lost: N } {
  const lean = vec2(0).toVar(), lost = float(0).toVar();
  trainsAt(at, time, sea, pairs, ({ pick, phase, steep }) => {
    const kx = pick((x) => x), kz = pick((_, z) => z), x = kx.mul(across.x).add(kz.mul(across.y)), y = kx.mul(along.x).add(kz.mul(along.y)), kept = exp(x.mul(x).add(y.mul(y)).mul(-FADE)).toVar();
    const slope = cos(phase).mul(exp(sin(phase).mul(SHARP))).mul(steep).mul(kept).div(EVEN).toVar();
    lean.subAssign(vec2(dot(slope, pick((x, z) => x / Math.hypot(x, z))), dot(slope, pick((x, z) => z / Math.hypot(x, z)))));
    lost.addAssign(dot(steep.mul(steep), kept.mul(kept).oneMinus()).mul(0.5));
  });
  return { lean, lost };
}
/**
 * The same water as a lens. `kept`: the share of each train that counts, four long ones and four short ones. Returns how steeply the surface rises along x and z, and vec3(how that changes with each metre
 * along x, along z, and of the one along the other).
 */
export function lensOf(at: N, time: N, sea: Sea, kept: readonly [N, N], pairs = true): { rise: N; turns: N } {
  const rise = vec2(0).toVar(), turns = vec3(0).toVar();
  trainsAt(at, time, sea, pairs, ({ half, pick, phase, steep }) => {
    const s = sin(phase).toVar(), c = cos(phase).toVar(), high = exp(s.mul(SHARP)).mul(steep).mul(kept[half]).div(EVEN).toVar(), slope = c.mul(high).toVar(), change = c.mul(c).mul(SHARP).sub(s).mul(high).toVar();
    rise.addAssign(vec2(dot(slope, pick((x, z) => x / Math.hypot(x, z))), dot(slope, pick((x, z) => z / Math.hypot(x, z)))));
    turns.addAssign(vec3(dot(change, pick((x, z) => (x * x) / Math.hypot(x, z))), dot(change, pick((x, z) => (z * z) / Math.hypot(x, z))), dot(change, pick((x, z) => (x * z) / Math.hypot(x, z)))));
  });
  return { rise, turns };
}
