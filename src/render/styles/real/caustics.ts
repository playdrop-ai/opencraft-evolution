/**
 * Sunlight that the waves gather: the bright nets on a bed. A wave is a lens, and how strong a lens follows from how its slope changes. So each place asks the very waves that stand between it and the sun
 * (`waves.ts`), the rings of whoever wades there among them, and no picture of a net is moved about. That gives what one sees in life by itself: fine quick lines at the shore, wide slow ones in the
 * deep, all drawn out along a low sun, and next to nothing under a smooth pond.
 *
 * It costs sums and six reads of the noise, no picture of its own and no draw, and is the same from both sides of the surface. tests/render/real-caustics.test.ts counts single rays through the same waves
 * and holds this against them.
 */
import { ringCount, ringRows } from "../../moments/rings";
import { breeze } from "./breeze";
import { WATER } from "./optics";
import { TRAINS, WRAP, drifts, lensOf, seaOf, type Sea } from "./waves";
import { If, Loop, abs, cos, dot, exp, float, int, length, log2, max, min, select, sin, smoothstep, sqrt, texture, vec2, vec3, vec4, type N } from "./tsl";

/**
 * What a level surface does to a beam. `slant`: metres that one has to go toward the sun for each metre away from the surface, along x and z, to come to where the light went through it. `power`: metres
 * that the light moves there, uphill, for each unit of slope.
 */
export interface Lens { readonly slant: N; readonly power: N }
/** For light on its way down through the water. The lower the sun, the stronger. `toSun`: unit vector. */
export const intoWater = (toSun: N): Lens => {
  const flat = toSun.xz.div(WATER).toVar(), down = sqrt(dot(flat, flat).oneMinus()).toVar();
  return { slant: flat.div(down).toVar(), power: down.sub(toSun.y.div(WATER)).div(down).toVar() };
};

/** Half the width of the sun, as metres that its light spreads for each metre of the way. */
const SUN_WIDE = 0.002;
/** Trains that have come to their focus long before the light lands only blur the others and themselves. How much of its own slope a train counts to that. */
const OWN = 2;
/** Least that a place may be pressed together while one looks for where its light came from. Closer to a focus every way leads there. */
const LEAST = 0.8;
/** How far blur rounds the brightest lines off. */
const ROUND = 0.045;
/** Near its focus light comes to one place by several ways, and the one way back that is followed makes a little too much of it. What is taken off again, by how strong the lens is there and how much of it is still sharp. */
const TWICE = 0.65;
/** The most that a place may be brighter than without waves. */
export const BRIGHTEST = 5;
/** Slopes finer than a ring, that blur what it gathers: those of the last two trains. */
const FINER = (TRAINS[6][2] + TRAINS[7][2]) / 1000;

export interface Fallen {
  /** The place that is lit, along x and z, how many metres it lies below the surface, and how high that surface is. */
  at: N; far: N; level: N;
  lens: Lens; time: N; sea: Sea;
  /** Metres over which this is seen or lit softly anyway: what a pixel holds, and what dust in the water spreads. */
  soft: N;
  pairs: boolean;
}

/** How much brighter the waves make a place: 1 on the whole, for they only gather light and never add to it. */
export function gathered({ at, far, level, lens, time, sea, soft, pairs }: Fallen): N {
  const { slant } = lens, move = far.mul(lens.power).toVar(), from = at.add(slant.mul(far)).toVar(), long = dot(slant, slant).toVar(), wide = long.add(1).toVar();
  const reach = move.mul(move).mul(0.5).toVar(), dull = soft.mul(soft).add(far.mul(far).mul(wide).mul(SUN_WIDE * SUN_WIDE)).toVar(), blur = dull.toVar(), keen = float(0).toVar(), bends = float(0).toVar(), would = float(1e-6).toVar();
  const strong = [(sea.long as N).mul(sea.long).toVar(), (sea.short as N).mul(sea.short).toVar()] as const;
  // What is left of each train: how far all that is finer throws its light about, against its own length. Its partner is so like it that it goes by the same number.
  const kept = ([0, 1] as const).map((half) => {
    const turn = (Math.PI * 2) / WRAP, four = TRAINS.slice(half * 4, half * 4 + 4).map(([x, z, s]) => ({ x: x * turn, z: z * turn, s: s / 1000 })), pick = (of: (t: { x: number; z: number; s: number }, i: number) => number): N => vec4(...four.map(of));
    const finer = pick((t, i) => four.slice(i + 1).reduce((sum, o) => sum + o.s, OWN * t.s)).mul(strong[half]).toVar(); if (!half) finer.addAssign(strong[1].mul(TRAINS.slice(4).reduce((sum, [, , s]) => sum + s / 1000, 0)));
    const along = pick((t) => t.x).mul(slant.x).add(pick((t) => t.z).mul(slant.y)).toVar(), square = pick((t) => t.x * t.x + t.z * t.z);
    const share = exp(finer.mul(reach).mul(along.mul(along).mul(long.add(2)).add(square)).add(square.mul(dull)).mul(-0.5)).toVar(), light = share.mul(share).toVar(), weight = strong[half].mul(reach).mul(wide);
    blur.addAssign(dot(light.oneMinus(), pick((t) => t.s)).mul(weight)); bends.addAssign(dot(light, pick((t) => t.s * (t.x * t.x + t.z * t.z))).mul(weight)); would.addAssign(weight.mul(four.reduce((sum, t) => sum + t.s * (t.x * t.x + t.z * t.z), 0))); keen.addAssign(dot(light, pick((t) => t.s * (t.x * t.x + t.z * t.z) ** 2)).mul(weight));
    return share;
  }) as [N, N];

  /** The water over a place, its rings with it. */
  const water = (p: N): { rise: N; turns: N } => {
    const { rise, turns } = lensOf(p, time, sea, kept, pairs);
    If(ringCount.greaterThan(0), () => {
      Loop({ start: int(0), end: int(ringCount), name: "drop" }, ({ drop }: { drop: N }) => {
        // As in ripples.ts, which bends the surface by them.
        const place = ringRows.element(int(drop).mul(int(2))).toVar(), wave = ringRows.element(int(drop).mul(int(2)).add(int(1))).toVar(), off = p.sub(place.xz).toVar(), gap = length(off).toVar(), past = gap.sub(place.w).toVar(), q = past.div(select(past.greaterThan(0), wave.z, wave.w)).toVar();
        If(abs(q).lessThan(2.5).and(abs(level.sub(place.y)).lessThan(0.3)), () => {
          const way = off.div(max(gap, 1e-3)).toVar(), high = wave.x.mul(exp(q.mul(q).negate())).mul(smoothstep(0.01, 0.11, gap)).toVar(), k = wave.y;
          high.mulAssign(exp(high.mul(high).mul(OWN).add(strong[1].mul(FINER)).mul(reach).add(dull).mul(k.mul(k)).mul(-0.5)));
          const slope = cos(past.mul(k)).mul(high).toVar(), change = sin(past.mul(k)).mul(k).mul(high).negate().toVar(), round = slope.div(max(gap, 0.05)).toVar();
          rise.addAssign(way.mul(slope)); turns.addAssign(vec3(way.x.mul(way.x), way.y.mul(way.y), way.x.mul(way.y)).mul(change.sub(round)).add(vec3(round, round, 0)));
        });
      });
    });
    return { rise, turns };
  };
  /** What the lens makes of a small square of light there: by how much its sides change in all, and by how much their product does. A slanting beam is moved farther along its slant. */
  const pressed = (turns: N): { sum: N; both: N } => ({
    sum: turns.x.mul(slant.x.mul(slant.x).add(1)).add(turns.y.mul(slant.y.mul(slant.y).add(1))).add(turns.z.mul(slant.x).mul(slant.y).mul(2)).mul(move).toVar(), both: turns.x.mul(turns.y).sub(turns.z.mul(turns.z)).mul(move.mul(move)).mul(wide).toVar(),
  });
  const moved = (v: N): N => v.add(slant.mul(dot(slant, v))).mul(move);

  // The light that lands here did not go through the surface straight over here. One step back along its way finds where it did. Taken from the lens itself it is exact on both sides of a wave alike; near a
  // focus, where every way leads there, it is held to a length that ends beside it. Without this step the lines would be several times too wide and lie under the crests, and not where the light goes.
  const here = water(from), first = pressed(here.turns), middle = first.sum.mul(0.5).add(1).toVar(), apart = sqrt(max(first.sum.mul(first.sum).mul(0.25).sub(first.both), 0)).toVar(), a = middle.sub(apart).toVar(), b = middle.add(apart).toVar();
  const back = (side: N): N => float(1).div(max(side, LEAST)), backA = back(a).toVar(), tilt = backA.sub(back(b)).div(min(a.sub(b), -1e-3)).toVar(), level0 = backA.sub(tilt.mul(a));
  const by = moved(here.rise).toVar(), again = by.add(moved(vec2(here.turns.x.mul(by.x).add(here.turns.z.mul(by.y)), here.turns.z.mul(by.x).add(here.turns.y.mul(by.y)))));
  const last = pressed(water(from.sub(by.mul(level0)).sub(again.mul(tilt)).toVar()).turns), whole = last.sum.add(last.both).add(1).toVar(), sides = last.sum.add(2);
  const round = sqrt(blur.mul(keen)).mul(2 * ROUND).toVar();
  return min(float(1).div(bends.mul(bends).div(would).mul(TWICE).add(1)).div(sqrt(whole.mul(whole).add(round.mul(max(sides.mul(sides).sub(whole.mul(2)), 0))).add(round.mul(round)).add(1e-4))), BRIGHTEST);
}

export interface Bed {
  /** The place that is lit, in the world, and how high the surface over it is. */
  at: N; level: N;
  /** How much water lies before the wind there: 0 to 1. And where that is known how open it lies to the wind, and 1 where it runs from level to level, as in waves.ts. */
  room: N; outside?: N; flows?: N;
  soft: N;
  pairs: boolean;
}
/** The sky as far as it is asked for here. */
export interface Above { readonly lightDir: N; readonly noise: unknown }
/** The waves at a place on open water, by what the wind does there: as `Fluids` has them, read at one level of the noise, for this is asked inside of branches. */
function seaOver(sky: Above, at: N, time: N, { room, outside = float(1), flows = float(0) }: Pick<Bed, "room" | "outside" | "flows">, foot: N): Sea {
  const noise = sky.noise as Parameters<typeof breeze>[0], read = (q: N, tiles: number): N => (texture(noise, q) as N).level(max(log2(max(foot, 1e-3).mul(tiles * 256)), 0)), { slow, quick } = drifts(at, time);
  const a = read(slow, 0.047).toVar(), c = read(quick, 0.31).toVar(), { ruffle, lanes } = breeze(noise, at, time, foot), { long, short } = seaOf({ ruffle, lanes, outside, room, flows });
  return { long: long.toVar(), short: short.mul(c.r.mul(0.9).add(0.55)).toVar(), bend: a.a, bendShort: c.a };
}
/** What the waves over a bed make of the sun or the moon on it. 1 on the whole. */
export function sunOnBed(sky: Above, time: N, bed: Bed): N {
  const { at, level, soft, pairs } = bed, lens = intoWater(sky.lightDir), far = max(level.sub(at.y), 0).toVar();
  return gathered({ at: at.xz, far, level, lens, time, sea: seaOver(sky, at.xz.add(lens.slant.mul(far)).toVar(), time, bed, soft), soft, pairs });
}
