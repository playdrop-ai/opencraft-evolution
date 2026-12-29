/**
 * The film of Real: how light becomes a picture. `post.ts` puts these pieces into its last pass.
 *
 * Three kinds of numbers meet here, all of them linear, none of them bent for a screen:
 *
 * - **Light of the land**, as the passes before hand it over. 1 unit is about 730 lux. At noon a white card sends 37, open shade 1 to 2.
 * - **Exposed light**: that times the exposure. 0.18 is middle grey, about 1 a white card in the noon sun, 1 to 4 flames, lava and a low sun, 30 the sun itself.
 *   One stop is a factor of two. Everything that is said in stops here is `log2` of exposed light, so middle grey lies at -2.5 and the white card at 0.
 * - **Light of the screen**: 1 is white paper. An ordinary screen ends there, one with room above goes on to `peak`.
 *
 * The order: see how bright the surroundings are (`surroundings`), set the exposure of each place by them (`placed`), develop (`develop`), round for the
 * screen (`stepAt`). A camera has one exposure and loses either the shade or the clouds. An eye looks at one place after the other and adapts to each, and
 * whoever prints a photograph by hand does the same with it. So wide areas move toward each other, and bark, leaves and stone within them, up to about a stop
 * apart, keep all of their contrast. What stands out by more, like a spot of sun on the ground of a wood, is a place of its own and is not lifted with the shade.
 */
import { abs, clamp, dot, exp, float, floor, length, log2, luminance, max, min, mix, pow, sign, smoothstep, sqrt, vec2, vec3, type N } from "./tsl";

/** Middle grey, which every step here leaves where it is. */
export const GREY = 0.18;

// ---- Each place in the light of its surroundings --------------------------------------------------------------------

/** How far deep shade under a day's sky is opened, in stops, and between which brightnesses of the surroundings that comes in. */
const LIFT = 2.05, SHADE = [-2.6, -7.2] as const;
/** How far wide bright areas are held back: clouds around a low sun, a wall behind a torch. A white card at noon still counts as paper and stays. */
const HOLD = 1.7, BRIGHT = [-0.1, 4] as const;
/** In a dim room a patch of sky can be many stops above white. Start a stop
 * below white, ease into the bend over half a stop and keep at least 30% of
 * each further stop. Only the bright half of the curve changes. */
const START = -1, SOFTNESS = 0.5, COMPRESSION = 0.7;
/**
 * By how much faint differences grow, in the middle and where the film runs flat toward white and would swallow them. This is for the grain of stone, ripples
 * in sand and the folds of a cloud. Blades of grass and leaves differ by a stop and more and are left alone, or a meadow would look like wire.
 */
const FAINT = 0.3, FAINT_BRIGHT = 0.5;
/**
 * How strictly the most similar neighbours win, in stops, and the weight a point has among them. The weights fall so fast that only their order counts: where
 * all differ from the point by a stop, all of them still count alike. A point more than 1.3 stops from everything around it is left with itself.
 */
const APART = 0.6, SELF = 0.01;
/** How unlike the surroundings may be among themselves, as a variance in stops, for faint differences to be helped: not at all, and fully. */
const UNLIKE = [0.05, 0.005] as const;
/**
 * What tells a border from leaves: a cell that lies this many stops or more from the area found, and how little weight of such cells is enough. Soft as the copy
 * is, leaves in one shade stay within a stop of each other there. `SHUN` is how strongly, per stop, the cells on the far side from it are then preferred.
 * `LEAK` stands for what a sky adds even to those: none to most of a stop, by where the border lies in its cell, and more the brighter the sky is. It is taken
 * off again, half of it, for all leaves alike, and never more than 0.36: the copy itself holds flames down. The other way round there is nothing to take off, for
 * a little shade in the copy of a sky hardly changes it.
 */
const FOREIGN = 1, HINT = 0.05, SHUN = 2, LEAK = 0.135;

/** Stops of a colour in light of the land. The smallest number only keeps black finite. */
export const stopsOf = (c: N): N => log2(luminance(c).add(1e-7));

/**
 * What lies around a point, from a soft copy of the picture, read at the middles of a grid of `size` cells, sixteen pixels each. The copy is an eighth of the
 * picture: in one as coarse as the grid itself the sky reaches two cells into a wood, and dark bands ran along every trunk. `light` is the plain soft picture.
 * `wide` is how bright, in stops, the area is that the point belongs to. `calm` is 1 where the surroundings are alike, as on snow or a wall, and 0 where a
 * border runs through them.
 *
 * Nine cells are weighed by their distance, as a smooth curve that shows no squares. For `wide` they also count less the more they differ from the point
 * itself, `own`. So the trunk before the sky asks the wood and not the sky. The cell right at the border still holds a little of both. So wherever something
 * foreign is among the nine, the cells least like it are asked, even if they lie further off. (To go by the point alone there took the contrast out of leaves.)
 */
export function surroundings(look: (at: N) => N, at: N, size: N, own: N): { light: N; wide: N; calm: N } {
  const p = at.mul(size).toVar(), middle = floor(p).add(0.5).toVar(), f = p.sub(middle).toVar(), before = f.sub(0.5), after = f.add(0.5);
  const near = [before.mul(before).mul(0.5).toVar(), f.mul(f).negate().add(0.75).toVar(), after.mul(after).mul(0.5).toVar()];
  // All in stops from the point: `d` of each cell, `drawn` of the area that the most similar cells make out.
  const light = vec3(0).toVar(), sum = float(0).toVar(), all = float(SELF).toVar(), mean = float(0).toVar(), square = float(0).toVar(), cells: { w: N; d: N }[] = [];
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
    const c = look(middle.add(vec2(x - 1, y - 1)).div(size)).toVar(), w = near[x].x.mul(near[y].y).toVar(), d = stopsOf(c).sub(own).toVar(), off = d.div(APART).toVar(), k = w.mul(exp(off.mul(off).negate())).toVar();
    light.addAssign(c.mul(w)); sum.addAssign(d.mul(k)); all.addAssign(k); mean.addAssign(d.mul(w)); square.addAssign(d.mul(d).mul(w)); cells.push({ w, d });
  }
  // Which way, and how surely, something foreign pulls. Every term fades to nothing before a cell leaves the nine or the pull turns round, so no squares show.
  const drawn = sum.div(all).toVar(), pull = float(0).toVar();
  for (const { w, d } of cells) { const e = d.sub(drawn).toVar(), far = max(abs(e).sub(FOREIGN), 0).toVar(); pull.addAssign(far.mul(far).mul(sign(e)).mul(w)); }
  const side = pull.div(abs(pull).add(HINT)).toVar(), clean = float(0).toVar(), some = float(SELF).toVar();
  // The root lets a cell speak that is far off, but free of the other side.
  for (const { w, d } of cells) { const off = d.div(APART), k = sqrt(w).mul(exp(off.mul(off).add(d.sub(drawn).mul(side).mul(SHUN)).negate())).toVar(); clean.addAssign(d.mul(k)); some.addAssign(k); }
  return { light, wide: own.add(mix(drawn, clean.div(some), abs(side))).sub(sqrt(clamp(pull, 0, 7)).mul(LEAK)), calm: smoothstep(UNLIKE[0], UNLIKE[1], square.sub(mean.mul(mean))) };
}

/**
 * Stops to add to a point. `own` and `wide` are in stops of exposed light, `opened` is how much of the lift this hour and place allow, 0 to 1.
 *
 * Shade and bright areas move by what `wide` says, the same for all that lies in them. Brighter never becomes darker: the lift takes two thirds of a step
 * from one area to the next at most, and the last term falls by an eighth of its strength at most where it runs back to nothing. That one stays away from
 * borders, where the copy holds some of both sides and a sky would grow a bright seam along every roof.
 */
export function placed(own: N, wide: N, opened: N, calm: N = float(1), daylight: N = float(0)): N {
  const lift = smoothstep(SHADE[0], SHADE[1], wide).mul(LIFT).mul(opened);
  const over = max(wide.sub(START), 0).toVar();
  const held = mix(smoothstep(BRIGHT[0], BRIGHT[1], wide).mul(HOLD),
    over.mul(over).div(over.add(SOFTNESS)).mul(COMPRESSION), daylight);
  // A response that vanishes for strong differences. In near darkness there is only noise to find, so it stops there.
  const d = own.sub(wide).toVar(), faint = d.div(d.mul(d).add(1)).mul(mix(float(FAINT), float(FAINT_BRIGHT), smoothstep(-1.5, 1, wide))).mul(smoothstep(-9.5, -7, wide)).mul(calm);
  return lift.sub(held).add(faint);
}

/**
 * Dark adaptation in open air. The eye gets more sensitive to dim moonlight
 * while a lamp stays the same brightness. A scale on RGB keeps the hue.
 * For x = luminance / half, x + k*x/(1+x²) has minimum slope 1-k/8.
 * Keep k below eight so no two brightness levels swap order, even in twilight.
 */
export function nightSight(exposed: N, outsideAtNight: N): N {
  const x = luminance(exposed).div(0.012).toVar();
  return exposed.mul(outsideAtNight.mul(1.85).div(x.mul(x).add(1)).add(1));
}

// ---- From light to the screen ---------------------------------------------------------------------------------------

/**
 * The curve: steepness of the straight part, where it would end without a shoulder, and where the shoulder begins. Up to a white card at noon it is the
 * curve that Real always had, to a few hundredths. Beyond, that one was full three stops over middle grey. This one still tells five from six.
 */
const SLOPE = 1.3, TOP = 2, KNEE = 0.64;
/** How brightly the three layers of the film see, how much each sees of the others, and how much of that is taken out again afterwards. */
const LAYERS = [0.24, 0.6, 0.16] as const, MIXED = 0.14, BACK = 0.165;
/** Stops of exposed light over which a screen with room above paper white uses that room: from the white card up to the sun, once that is held back. */
const SHINES = [0.2, 3.3] as const;

/** Exposed light to light of the screen, for one number or for each of three. Rises everywhere, meets the knee without a corner and never reaches 1. */
export function tone(x: N): N {
  const p = pow(max(x, 1e-6), SLOPE).toVar(), y = p.mul(TOP).div(p.add(GREY ** SLOPE * (TOP / GREY - 1))).toVar();
  const room = 1 - KNEE, end = (TOP - KNEE) / room, over = max(y.sub(KNEE), 0).div(room).toVar();
  return min(y, KNEE).add(over.mul(over.div(end * end).add(1)).div(over.add(1)).mul(room));
}

/** What a screen with room above paper white adds to that. Nothing below a white card, so that both kinds of screen show the same picture up to there. */
export const shine = (x: N, peak: N): N => smoothstep(SHINES[0], SHINES[1], log2(max(x, 1e-6))).mul(float(peak).sub(1));

/**
 * Oklab, the published space of B. Ottosson in which equal steps look equal. Only hue and strength of a colour are read from it: x is how light, y runs from
 * green to red, z from blue to yellow.
 */
const toLab = (c: N): N => {
  const l = pow(max(vec3(dot(c, vec3(0.4122214708, 0.5363325363, 0.0514459929)), dot(c, vec3(0.2119034982, 0.6806995451, 0.1073969566)), dot(c, vec3(0.0883024619, 0.2817188376, 0.6299787005))), 0), vec3(1 / 3)).toVar();
  return vec3(dot(l, vec3(0.2104542553, 0.793617785, -0.0040720468)), dot(l, vec3(1.9779984951, -2.428592205, 0.4505937099)), dot(l, vec3(0.0259040371, 0.7827717662, -0.808675766)));
};
const fromLab = (c: N): N => {
  const l = vec3(dot(c, vec3(1, 0.3963377774, 0.2158037573)), dot(c, vec3(1, -0.1055613458, -0.0638541728)), dot(c, vec3(1, -0.0894841775, -1.291485548))).toVar(), q = l.mul(l).mul(l).toVar();
  return vec3(dot(q, vec3(4.0767416621, -3.3077115913, 0.2309699292)), dot(q, vec3(-1.2684380046, 2.6097574011, -0.3413193965)), dot(q, vec3(-0.0041960863, -0.7034186147, 1.707614701)));
};

/** How much of its own hue bright light keeps, and from which strength of its strongest colour to which that comes in: where the shoulder bends colours. */
const HUE = 0.79, BENDS = [0.35, 1.18] as const;

/** Takes a colour that no screen can show toward the grey of the same brightness, just as far as it has to go. */
export function within(c: N, peak: N): N {
  const y = clamp(luminance(c), 0, peak).toVar(), most = max(c.x, max(c.y, c.z)), least = min(c.x, min(c.y, c.z));
  const share = min(float(peak).sub(y).div(max(most.sub(y), 1e-5)), y.div(max(y.sub(least), 1e-5))).min(1);
  return clamp(c.sub(y).mul(share).add(y), 0, peak);
}

/**
 * Exposed light to the colour on the screen.
 *
 * Three layers that each run full by themselves give a film its grace: strong light pales instead of standing there as a flat pure colour. But they also turn
 * it. Of an orange flame red is full first, green catches up, and what comes out is lemon. So the paling is kept as the layers have it, and the
 * hue is led back to that of the light. In the middle and in the shade nothing bends, and nothing is touched there.
 */
export function develop(light: N, peak: N): N {
  const c = max(light, vec3(0)).toVar(), layers = vec3(...LAYERS), seen = mix(c, vec3(dot(c, layers)), MIXED).toVar();
  // SDR canvases have a constant limit. Extended canvases can move to a screen without headroom while playing.
  const film = (peak === 1 ? tone(seen) : tone(seen).add(shine(seen, peak))).toVar();
  const shown = toLab(max(film.sub(dot(film, layers).mul(BACK)).div(1 - BACK), 0)).toVar(), own = toLab(c).yz.toVar(), strong = length(shown.yz).toVar();
  const held = smoothstep(BENDS[0], BENDS[1], max(c.x, max(c.y, c.z))).mul(HUE), way = mix(shown.yz.div(max(strong, 1e-5)), own.div(max(length(own), 1e-5)), held).toVar();
  const mapped = fromLab(vec3(shown.x, way.div(max(length(way), 1e-4)).mul(strong))).toVar();
  // Hold back a bright colour together first. Pulling only the strongest
  // channel down to fit would wash a hot seam in lava almost to white.
  // A screen with more room needs less of this before gamut mapping.
  const crest = max(mapped.r, max(mapped.g, mapped.b));
  const scale = mix(float(1), float(peak).div(max(peak, crest)), peak === 1 ? 0.78 : float(0.78).div(sqrt(peak)));
  return within(mapped.mul(scale).toVar(), peak);
}

/**
 * How far apart two neighbouring numbers of a screen lie, in light of the screen, when it counts `levels` of them up to paper white. They lie thirty times
 * closer in black than in white. Noise of one size for all was far too much for a night sky and too little to hide the steps of a bright one.
 */
export const stepAt = (shown: N, levels: number): N => max(pow(max(shown, 1e-6), vec3(1.4 / 2.4)).mul(2.275), 1 / 12.92).div(levels);
