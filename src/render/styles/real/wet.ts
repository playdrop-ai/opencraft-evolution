/**
 * Wet matter. Two things happen to it, and they do not go together everywhere.
 *
 * Water in the pores makes it dark. Light that has entered is thrown back at the surface of the water from below, about half of it, and meets the matter once more. Pale matter
 * gives most of that back again and dark matter hardly any, so wet sand stays bright and deepens in colour while wet slate turns nearly black. No table of tints is needed for
 * that. Matter without pores, glassy or soaked already, stays as it is.
 *
 * Water that stands on it as a film makes it shine. That needs more water than the dark does: a shore is dark farther up than it is bright, and under water there is no film.
 *
 * All of it is laid on once, by the light (`light.ts`), whoever says that a place is wet. The ground only tells what it knows (`ground/shade.ts`).
 */
import { SEA } from "../../../contract";
import { clamp, float, max, min, mix, property, select, smoothstep, vec3, vec4, type N } from "./tsl";

/**
 * What ground hands to the light node beside `cell`: how wet it would be by its height and its edges alone, how far above its neighbourhood it lies for water that creeps in
 * (0.5 as most, less where it is wet sooner), how dull it is under a film, and how much of it is pores. Only read for materials that say they are `shored`.
 */
export const shored = property("vec4", "realShored") as N;

/** Share of the light coming out of wet matter that the surface of the water throws back in: all that meets it flatter than 49 degrees, and a little of the rest. */
const HELD = 0.47;
/** Where the surface of the sea is drawn, and from where on the blocks of the volume (`bounce.ts`) count height. */
const LEVEL = SEA - 0.125, DRY = SEA - 0.14;
/** Metres from the eye between which the blocks of the volume stop to answer for what lies under water, as `shore` in `bounce.ts` has it. */
const KNOWN = [40, 54] as const;

/** How dull matter of this dullness is under a film. Never duller than dry: water does not roughen glass. */
export const filmed = (rough: N): N => min(rough, rough.mul(0.42).add(0.05));
/** How much of a matter is pores, by how dull it is while dry. */
export const pores = (rough: N): N => smoothstep(0.15, 0.6, rough);
/** How much of a film stands on matter that is soaked this far. */
export const standing = (soaked: N): N => smoothstep(0.55, 1, soaked);
/** The colour of matter whose pores are filled this far. */
export const wetted = (color: N, full: N): N => color.mul(mix(vec3(1), vec3(1 - HELD).div(vec3(1).sub(color.mul(HELD))), full));

/**
 * How wet a side of a block is at the shore of the sea, 0 to 1, as far as it can tell by itself. It is what WebGL 2 and phones have, and all others for what lies far off. The
 * profile is that of `shore` in `bounce.ts`. `ends`: which of its four edges are open, at -u, +u, -v and +v, `share`: the place between them. `bank`: 1 on a wall that has ground
 * at its foot. It ends under water, where the surface of the sea darkens what is seen through it (`fluids.ts`): once is enough.
 */
export function shoreAlone(y: N, uneven: N, floorSide: N, ends: N, share: N, cellY: N, bank: N): N {
  const edges = vec4(share.x, share.x.oneMinus(), share.y, share.y.oneMinus()).add(ends.oneMinus().mul(9)).toVar(), wall = select(cellY.greaterThan(SEA - 0.5), bank.mul(9), float(0));
  const gap = select(floorSide, min(min(edges.x, edges.y), min(edges.z, edges.w)), wall), near = gap.add(max(y.sub(DRY), 0).mul(1.7));
  return smoothstep(0.62, 0.12, near.add(uneven.sub(0.5).mul(0.42))).mul(smoothstep(LEVEL - 0.25, LEVEL, y));
}
/**
 * The two answers put together. `alone`: that of `shoreAlone`, `asked`: that of the blocks around the eye, which stops at the end of them. `far`: metres to the eye, `share`: how
 * much those blocks have to say at all. Where they answer nothing else counts. Beyond that the guess takes over, and never do both add up.
 */
export const agreed = (alone: N, asked: N, far: N, share: N): N => min(alone.mul(smoothstep(KNOWN[1], KNOWN[0], far).mul(share).oneMinus()).add(asked), max(alone, asked));
/** How far matter lets water in at all, by how much of it is metal, and living leaves, from which it runs off. At `SHEDS` nothing is left, so whoever is past that need not ask for water. */
export const SHEDS = { metal: 0.5, thin: 0.2 } as const;
export const drinks = (metal: N, thin: N): N => clamp(metal.div(-SHEDS.metal).add(1), 0, 1).mul(clamp(thin.div(-SHEDS.thin).add(1), 0, 1));
