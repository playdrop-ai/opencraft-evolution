/**
 * How a map of the sun is asked for its light.
 *
 * A point of a map is two centimetres wide and holds one depth. Under a low sun the ground falls by many times that from one point to the
 * next, so flat ground would shade itself. The usual cure, a fixed distance under which nothing counts, takes the foot of every shadow with
 * it: a rail, the stick of a torch and a worn edge are all smaller. Here the surface itself says how it lies in the map. Its plane is
 * followed at every place that is asked, and it is lifted by just what one point can be wrong at its slope. What is left to forgive
 * is about a centimetre.
 */
import { If, clamp, cos, dot, float, floor, ivec2, length, max, min, mix, select, sin, vec2, vec3, vec4, type N } from "./tsl";

/** Metres of depth in every map of the sun. */
export const DEPTH = 300;
/** What sixteen bits make of it: under five millimetres. */
export const DEPTH_STEP = DEPTH / 65535;

/** Points a surface is lifted for its slope. A filtered look reaches one point to each side, and hardly weighs what lies that far. */
const SPAN = 0.9;
/** Metres it is lifted at any slope, for the small lumps that only the finest net of the ground has. */
export const LIFT = 0.008;
/** Metres along the light that are never a shadow: two steps of the depth. */
export const SLACK = DEPTH_STEP * 2;
/** Metres toward the light within which a surface is followed in any case. A shut door is hardly thicker. */
const THIN = 0.16;
/** Radius of the soft edge for each metre between a thing and its shadow. The sun itself would give 0.0047; the air around it adds some. */
const SPREAD = 0.0065;
/** Metres around a place in which something is looked for that may shade it, and the widest soft edge. */
const SEARCH = 0.13;
/** Places looked at for that. Each stands for the ground around it, about this many metres. */
const BLOCKERS = 9, EACH = SEARCH / Math.sqrt(BLOCKERS);

/** A place of a sunflower with `count` seeds: spread evenly over the disc, the last ones at its rim. */
export const seedOf = (i: number, count: number): readonly [number, number] => { const r = Math.sqrt((i + 0.5) / count), a = i * 2.39996323; return [Math.cos(a) * r, Math.sin(a) * r]; };

/** One map, as a shader knows it. */
export interface SunMap {
  /** From the world to the map. */
  matrix: N;
  /** Half its width in metres, points along a side, metres a point. */
  extent: N; points: N; texel: N;
  /** Metres by which its casters may lie before what is drawn, where that is more than `LIFT`. */
  play?: number;
  /** Metres of the thinnest wall that has to keep the light out, where that is not `THIN`. */
  thin?: number;
  /** The depth in one whole point. Only asked where edges are soft. */
  held(point: N): N;
  /** Share of the light that gets as deep as `depth` at a place between points. */
  lit(at: N, depth: N): N;
}

/** A surface in a map: its place (0 to 1 each, z is the depth), how much deeper it gets over the whole width of the map to each side, and the metres it was lifted along the light. */
export interface Seat { at: N; tilt: N; along: N }

/**
 * Finds a surface in a map. `face` is the way its plane looks. `plane`: 0 where `face` says little of the plane, as in a crown, 1 elsewhere.
 * `halves`: the depth of the projection runs from -1 to 1, as in WebGL.
 */
export function seat(map: SunMap, world: N, face: N, plane: N | null, halves: boolean): Seat {
  // The way it looks, seen along the light: to the right, up, and toward the light.
  const way = map.matrix.mul(vec4(face, 0)).xyz.toVar(), across = way.xy.mul(map.extent).toVar(), toward = way.z.mul(halves ? -DEPTH / 2 : -DEPTH).toVar();
  const steep = select(toward.lessThan(0), min(toward, -0.03), max(toward, 0.03)).toVar(), tilt = vec2(across.x, across.y.negate()).div(steep).mul(map.extent.mul(2 / DEPTH));
  // It is lifted along the light as far as two points are wide: that moves no shadow. Further would reach through what stands close before it,
  // so the rest goes straight out of the surface, and there a shadow slides a little toward what throws it.
  const lift = dot(across.abs(), vec2(1)).mul(map.texel).mul(SPAN).add(map.play ?? LIFT).toVar(), along = min(lift.div(steep.abs()), map.texel.mul(2)).toVar();
  // A leaf or a card that shows its back to the light is lifted out of the other side, or it would stand in its own shadow.
  const out = lift.sub(along.mul(steep.abs())).mul(clamp(toward.mul(12).add(1), -1, 1));
  const p = map.matrix.mul(vec4(world.add(face.mul(out)), 1)).xyz.toVar();
  return { at: vec3(p.x.mul(0.5).add(0.5), p.y.mul(-0.5).add(0.5), (halves ? p.z.mul(0.5).add(0.5) : p.z).sub(along.div(DEPTH))).toVar(), tilt: (plane ? tilt.mul(plane) : tilt).toVar(), along };
}

/**
 * The depth of the surface itself a step to the side. It follows the plane toward the light, where the ground would else shade itself, and
 * not away from it: past the foot of a wall there is no such plane any more, and the lit wall would throw a dark seam on the ground.
 */
export const levelAt = (s: Seat, step: N): N => s.at.z.add(min(dot(s.tilt, step), 0)).sub(SLACK / DEPTH);

/** Where the sunflower turns to in this pixel, as cosine and sine. */
export const turnOf = (angle: N): N => vec2(cos(angle), sin(angle)).toVar();
export const turned = (turn: N, i: number, count: number): N => { const [x, y] = seedOf(i, count); return vec2(turn.x.mul(x).sub(turn.y.mul(y)), turn.y.mul(x).add(turn.x.mul(y))); };

/**
 * Share of the light that reaches a surface. The places asked lie on a fixed sunflower that only turns from pixel to pixel: were their
 * distances to change as well, the soft edge would break up into a hatching that steadying never quite removes. What throws the shadow is
 * looked for without any turning, for the same reason.
 *
 * `least`: radius of the hardest edge in points of the map. `soft`: edges grow softer with the distance to what throws them.
 */
export function shade(map: SunMap, s: Seat, turn: N, taps: number, least: number, soft: boolean): N {
  const metre = float(0.5).div(map.extent).toVar(), radius = map.texel.mul(least).toVar(), lit = float(0).toVar(), open = float(0).toVar(), partly = float(0).toVar(), reach = max(float(map.thin ?? THIN).sub(s.along), 0.02).toVar();
  if (soft) {
    const above = float(0).toVar(), count = float(0).toVar(), sum = float(0).toVar(), start = s.at.xy.mul(map.points).toVar();
    for (let i = 0; i < BLOCKERS; i++) {
      const [x, y] = seedOf(i, BLOCKERS), aside = Math.hypot(x, y) * SEARCH, point = floor(start.add(vec2(x, y).mul(SEARCH).div(map.texel))).toVar();
      const gap = levelAt(s, point.add(0.5).div(map.points).sub(s.at.xy)).sub(map.held(ivec2(point))).toVar();
      above.addAssign(select(gap.greaterThan(0), float(1), float(0)));
      // The sun is a small disc. What stands a hand to the side has to be some metres off before it can hide a part of it.
      const hides = select(gap.greaterThan(Math.max(0, aside - EACH) / SPREAD / DEPTH), float(1), float(0)).toVar();
      count.addAssign(hides); sum.addAssign(gap.mul(hides));
    }
    const away = sum.div(max(count, 1)).mul(DEPTH).toVar();
    radius.assign(mix(radius, clamp(away.mul(SPREAD), radius, max(radius, float(SEARCH))), min(count, 1)));
    reach.assign(max(reach, away.mul(0.6)));
    partly.assign(select(count.greaterThan(0.5).and(above.lessThan(BLOCKERS - 0.5)), float(1), float(0)));
  }
  // Under a low sun a small step in the map is a long way over the ground, and may lead out under a wall into the light. So a look goes no
  // further along the light than a wall is thick, or than a good part of the way to what throws the shadow: it is drawn in along the slope, and only there.
  const slope = length(s.tilt).toVar(), down = s.tilt.div(max(slope, 1e-6)).toVar(), most = reach.div(max(slope.mul(DEPTH), 1e-6)).toVar();
  const ask = (i: number): N => { const wish = turned(turn, i, taps).mul(radius).mul(metre).toVar(), far = dot(wish, down).toVar(), step = wish.sub(down.mul(far.sub(clamp(far, most.negate(), most)))).toVar(); return map.lit(s.at.xy.add(step), levelAt(s, step)); };
  // Four places at the rim are asked always, for something thin slips through the search. Where they agree and nothing far off stands
  // before the sun, they are right.
  const first = Math.min(4, taps);
  for (let i = taps - first; i < taps; i++) lit.addAssign(ask(i));
  open.assign(lit.div(first));
  if (taps > first) If(partly.greaterThan(0.5).or(open.greaterThan(0.001).and(open.lessThan(0.999))), () => { for (let i = 0; i < taps - first; i++) lit.addAssign(ask(i)); open.assign(lit.div(taps)); });
  return open;
}
