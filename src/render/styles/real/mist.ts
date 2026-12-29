/**
 * Light of lamps in the air before the eye: the glow around a flame, and the wedge of light that falls through a door into a dark room.
 *
 * What a lamp sends into a line of sight with nothing in its way needs no steps: it is the angle under which the lamp sees the stretch of the line that it reaches. Only what stands
 * between has to be asked, and for that a ray or two are enough. They start from places on the line that are picked as often as light comes from there, so where all of the stretch is lit, or
 * none of it, every pixel has the same answer and there is no grain. Only at the border of a wedge do neighbours differ, and the mist picture is smoothed over three by three of them.
 */
import { ball, widthAt } from "./even";
import { SPAN } from "./occupancy";
import { LAMP_CORE, pastFoot, shortOf } from "./relight";
import type { Tracer } from "./tracer";
import {
  Break, If, Loop, abs, atan, clamp, cos, dot, float, floor, fract, int, ivec3, length, max, min, mix, pow, select, sin, sqrt, step, vec3, vec4, type N,
} from "./tsl";

/** Strength of the glow in the air around a lamp. */
export const HALO = 2.1;
/** Share of the square of its reach within which a lamp makes the air glow. */
export const INNER = 0.4;
/**
 * How steeply the glow falls toward that border, as a power. Under the open sky the air is clear and only the inner part glows visibly, or every flower would sit in a ball of chalk. Under a
 * roof dust hangs in it: a wedge of light has to be seen some way from its lamp. `EDGE`: metres over which one goes over into the other.
 */
export const FALL = { roof: 3, sky: 7 } as const;
const EDGE = 2;
/** Less than any screen shows, however far the camera opens in a cave: no ray is spent on it. And the least that gets a second one, for below it no grain shows. */
const FAINT = 1e-4, STRONG = 6e-3;

/** The lamps that are followed, as `Relight` holds them. */
interface Followed { readonly places: N; readonly colors: N; readonly lampCount: N }

/** Metres from a place to the side of its cell, going `way`. */
const toSide = (p: N, cell: N, way: N): N => {
  const w = way.add(step(abs(way), vec3(1e-5)).mul(2e-5)).toVar(), d = cell.add(step(vec3(0), w)).sub(p).div(w).toVar();
  return min(d.x, min(d.y, d.z));
};

/**
 * Lamp light that reaches the eye from the air on its way along `dir` to `end`, for air that scatters all of it evenly. `lots`: `airLots` in even.ts. The second number says where on the
 * line a ray starts, for it is even in halves of a round as well, and two rays that far apart use it. The two others are the spot of the flame.
 */
export function lampAir({ places, colors, lampCount }: Followed, tracer: Tracer, eye: N, dir: N, end: N, lots: N): N {
  const lot = vec3(lots).toVar();
  /** The stretch of the line that a lamp reaches, by the angles to its ends from where the line passes the lamp, and what the lamp gives there under a roof when nothing is in its way. */
  const stretch = (lamp: N): { place: N; color: N; mid: N; d: N; a: N; b: N; near: N; gives: N } => {
    const place = places.element(lamp).toVar(), color = colors.element(lamp).toVar(), to = place.xyz.sub(eye).toVar(), mid = dot(to, dir).toVar(), miss = max(dot(to, to).sub(mid.mul(mid)), 0).toVar(), core = place.w.mul(INNER).toVar();
    const near = max(miss.div(core).oneMinus(), 0).toVar(), half = sqrt(core.mul(near)).toVar(), d = sqrt(miss.add(1)).toVar(), a = atan(clamp(mid.sub(half), 0, end).sub(mid).div(d)).toVar(), b = atan(clamp(mid.add(half), 0, end).sub(mid).div(d)).toVar();
    // An oven or a gourd has no glow around it.
    return { place, color, mid, d, a, b, near, gives: max(color.r, max(color.g, color.b)).mul(near.mul(near).mul(near)).mul(b.sub(a)).div(d).mul(step(0, color.w)).toVar() };
  };
  const total = float(0).toVar(), out = vec3(0).toVar(), picks = [int(0).toVar(), int(0).toVar()], chances = [lot.y.toVar(), fract(lot.y.add(0.5)).toVar()];
  // Each ray chooses its lamp by what that would give. Whichever way the choice falls, what is left of the number is as even as before, and chooses again. On one lamp the two rays are half of
  // the stretch apart. With more of them the second number is turned at every step, or both could end up at the same place.
  Loop({ start: int(0), end: int(lampCount), name: "lamp" }, ({ lamp }: { lamp: N }) => {
    const { gives } = stretch(lamp);
    If(gives.greaterThan(1e-7), () => {
      const before = total.toVar(); total.addAssign(gives); chances[1].assign(fract(chances[1].add(select(before.greaterThan(0), float(0.381966), float(0)))));
      picks.forEach((pick, i) => { const at = chances[i].mul(total).toVar(), own = at.lessThan(gives).toVar(); pick.assign(select(own, int(lamp), pick)); chances[i].assign(select(own, at.div(gives), at.sub(gives).div(max(before, 1e-7)))); });
    });
  });
  If(total.greaterThan(FAINT), () => {
    const rays = select(total.greaterThan(STRONG), int(2), int(1)).toVar();
    Loop({ start: int(0), end: rays, name: "beam" }, ({ beam }: { beam: N }) => {
      const first = int(beam).equal(int(0)).toVar(), s = stretch(select(first, picks[0], picks[1]).toVar()), dice = fract(lot.y.add(float(beam).mul(0.618034))).toVar(), aim = select(first, lot.xz, lot.xz.oneMinus()).toVar();
      // Even steps of the angle lie close together where the lamp is close.
      const angle = mix(s.a, s.b, select(first, chances[0], chances[1])).toVar(), t = clamp(s.mid.add(s.d.mul(sin(angle)).div(cos(angle))), 0, end).toVar(), spot = eye.add(dir.mul(t)).toVar(), p = vec3(spot).toVar(), cell = floor(p).toVar(), rock = float(1).toVar();
      // A ray never stops in the cell it starts in. The line of sight ends a little inside of a worn or dug block, or over the tread of a stair, and from in there a lamp behind that very wall
      // would be in sight: such a place goes back to where the line came in. In a corner, or across a joint, that is another block, and it has to go on. Out of the leaf of a door or out of a
      // slab it goes back in the same way, and stays in the air beside it.
      Loop({ start: int(0), end: int(4), name: "back" }, () => {
        // (Over the top of the world and beyond the blocks that are known there is only air. The table begins anew there, and would tell of the bedrock.)
        const local = cell.sub(vec3(tracer.window.x, 0, tracer.window.y)).toVar(), known = select(min(local.x, min(local.y, local.z)).greaterThanEqual(0).and(max(local.x, max(local.y, local.z)).lessThan(SPAN)), float(1), float(0)).toVar();
        const found = tracer.at(ivec3(cell)).toVar(), fill = tracer.fills(found), whole = fill.whole.mul(known).toVar(), deep = tracer.depth(found, p.sub(cell).toVar(), dir.negate()).mul(known).toVar(); rock.assign(max(whole, fill.part.mul(known)));
        If(rock.lessThan(0.5).and(deep.lessThanEqual(0)), () => { Break(); });
        // The eye itself can be under a stair in the ceiling. There is no way back from there, and the air around it is open.
        const gone = select(rock.lessThan(0.5), deep, toSide(p, cell, dir.negate())).add(0.01).toVar(); If(gone.greaterThan(t), () => { rock.assign(whole); Break(); });
        t.subAssign(gone); p.subAssign(dir.mul(gone)); cell.assign(floor(p));
      });
      // A flame in a hand can be in the cell of a door that is shut, or close over half a slab. Whole blocks are asked for up to the border of such a cell, and the ray aims
      // at the middle of the flame alone, or a spot of it would lie behind the leaf. A lamp that was placed has its cell for itself.
      const straight = s.place.xyz.sub(p).toVar(), home = floor(s.place.xyz).toVar(), held = tracer.fills(tracer.at(ivec3(home)).toVar()).leaf.toVar(), apart = step(dot(abs(held), vec3(1)), 0.5).toVar();
      // The same ball of light as for surfaces, so that both have equally soft borders. The two rays aim at opposite spots of it, which leaves less grain than two of their own.
      const off = length(straight).toVar(), to = straight.add(ball(straight.div(off.max(0.05)).toVar(), aim).mul(widthAt(off)).mul(apart)).toVar(), far = length(to).max(0.05).toVar(), way = to.div(far).toVar(), reach = far.sub(mix(toSide(s.place.xyz, home, way.negate()).add(0.01), shortOf(s.color.w, 0.5), apart)).max(0).toVar();
      // Under the open sky most of the glow is gone some way from the lamp, and what no screen shows needs no ray. Beyond the blocks that are known nobody can tell what stands between.
      const clear = mix(float(1), pow(s.near, FALL.sky - FALL.roof), tracer.underSky(p.add(vec3(aim.y.sub(0.5), 0, aim.x.sub(0.5)).mul(EDGE)))).toVar(), side = cell.xz.sub(tracer.window).toVar();
      const seen = rock.oneMinus().mul(step(FAINT, clear.mul(total))).mul(step(0, min(side.x, side.y))).mul(step(max(side.x, side.y), SPAN - 1)).toVar();
      // No whole block fits between a bare flame and what is so close to it, but the leaf of a door does, or a wall: see `lamps` in bounce.ts.
      If(seen.greaterThan(0).and(far.greaterThan(0.06)), () => { seen.assign(tracer.seek(p, way, select(far.greaterThan(0.75), reach, float(0)).toVar(), dice, vec4(straight, far).toVar()).w.oneMinus()); });
      // Air near a flame takes the colour of the flame, deeper than the light on a wall: thin pale light over violet air would only be mud.
      const flame = pow(s.color.xyz.div(max(max(s.color.r, max(s.color.g, s.color.b)), 1e-3)), vec3(1.9));
      out.addAssign(flame.mul(seen).mul(clear).mul(pastFoot(s.place.xyz.sub(spot), s.color.w)));
    });
    out.mulAssign(total.mul(LAMP_CORE * HALO).div(float(rays)));
  });
  return out;
}
