/**
 * Burning gas as a body in space, for the fires of the land and for the torch in a hand.
 *
 * What shines in the flame of wood or pitch is soot, and soot glows in a thin sheet where the gas meets the air. Inside of it there is hardly any light.
 * So a flame is a hollow, folded sheet: bright where one looks along a fold, clear between two of them. Those lines are what an eye knows as fire, and
 * they only come from walking through it. A picture on a card has none, from no side.
 *
 * A fire has more than one tongue. Four of them stand on roots of their own, flare and die down each in its own time, and run together where they touch: one body of
 * gas, walked through once. Being apart in space, they pass before each other as one goes round. Hot gas shines and hides next to nothing of what is behind it.
 */
import { Break, Fn, If, Loop, abs, clamp, cos, dot, exp, float, fract, int, length, log, max, min, mix, pixelNoise, pow, select, sin, smoothstep, sqrt, uniform, vec2, vec3, vec4, type N } from "./tsl";

/**
 * How much light burning things give here, beside what they would at night. A flame at noon is as bright as one in a cave, but no film shows both: with one
 * number for all it is a grey ghost before a blue sky or a white hole in the dark. `Fires` sets this for every frame from what the camera is set to.
 */
export const burning: N = uniform(1);

/**
 * Number of the picture, for noise that the averaging of the pictures takes away again, or -1 where they are not averaged, as on phones. There such noise would
 * boil, so everything that asks for it stands still. `Fires` sets this too.
 */
export const turn: N = uniform(-1);
/** Where in its first step a walk through a flame begins, 0 to 1. */
export const startAt = (spot: N): N => select(turn.lessThan(0), float(0.5), pixelNoise(spot, turn));
/**
 * Share of a gas that a pixel has to have to be drawn in this picture, 0 to 1. The five places where the averaging looks for a body, a pixel and its four corners,
 * always lie a fifth apart: gas that covers that much is found in every picture and never loses what was averaged. From picture to picture it goes on by the golden ratio.
 */
export const sieve = (spot: N): N => fract(dot(spot, vec2(0.3043, -0.0957)).add(turn.mul(0.618034)));

/** Soft lumps without a table: waves that cross each other. Mostly between -1 and 1. */
const lumps = (p: N): N => dot(sin(p), cos(p.yzx.mul(1.19).add(0.7))).mul(0.6);

/** Colour of glowing coal, lava and the like by its heat: a red that is nearly gone, orange, gold. Light grows much faster than heat does. */
export const soot = (heat: N): N => {
  const h = clamp(heat, 0, 1.2).toVar();
  return mix(mix(vec3(1, 0.075, 0.002), vec3(1, 0.215, 0.012), smoothstep(0.1, 0.5, h)), vec3(1, 0.43, 0.075), smoothstep(0.5, 1.05, h)).mul(pow(h, 2.6));
};
/** The same for soot that floats in gas. It gets hotter than any coal, so its heart leaves orange behind: green follows red late and blue later still. */
const blaze = (heat: N): N => pow(vec3(clamp(heat, 0, 1.25)), vec3(2.2, 3.8, 6.4)).mul(vec3(1, 0.56, 0.09));

/** How far off an upright round post is that a flame burns on, cut off flat at `top` and without end below, or 99. All measured from the foot of the flame. */
export const postAt = (from: N, dir: N, r: N, top: N): N => {
  const a = max(dot(dir.xz, dir.xz), 1e-5).toVar(), b = dot(from.xz, dir.xz).toVar(), under = b.mul(b).sub(a.mul(dot(from.xz, from.xz).sub(r.mul(r)))).toVar();
  const wall = b.negate().sub(sqrt(max(under, 0))).div(a).toVar(), lid = top.sub(from.y).div(select(abs(dir.y).lessThan(1e-4), float(1e-4), dir.y));
  // From above the lid comes last, from below or level there is only the wall.
  const met = select(from.y.greaterThan(top), max(wall, lid), wall).toVar(), p = from.add(dir.mul(met)).toVar();
  return select(under.greaterThan(0).and(met.greaterThan(0)).and(length(p.xz).lessThan(r.mul(1.02))).and(p.y.lessThan(top.add(r.mul(0.02)))), met, float(99));
};

/** How softly two tongues run together, in half widths of the fire. */
const MELT = 0.05;

/**
 * Walks along a line of sight through a fire. `from` is the eye and `dir` a unit way, both in metres from its foot; `size`: half its width and its height;
 * nothing beyond `end` metres is seen. `own` tells one fire from the next, `spread` how far apart its roots are: 0 on a torch, 1 on a hearth.
 * Returns the light of it, and in w what still comes through from behind.
 */
export const fire: N = Fn(([from0, dir0, size, end, t, own, jump, steps, spread]: [N, N, N, N, N, N, N, N, N]) => {
  const wide = size.x.toVar(), high = size.y.toVar(), out = vec4(0, 0, 0, 1).toVar(), around = wide.mul(1.5);
  // It stands in an upright pipe with a floor and a lid.
  const a = max(dot(dir0.xz, dir0.xz), 1e-5).toVar(), b = dot(from0.xz, dir0.xz).toVar(), under = b.mul(b).sub(a.mul(dot(from0.xz, from0.xz).sub(around.mul(around)))).toVar();
  const rise = select(abs(dir0.y).lessThan(1e-4), float(1e-4), dir0.y).toVar(), y0 = high.mul(-0.06).sub(from0.y).div(rise).toVar(), y1 = high.mul(1.12).sub(from0.y).div(rise).toVar(), root = sqrt(max(under, 0)).toVar();
  const near = max(max(b.negate().sub(root).div(a), min(y0, y1)), 0).toVar(), far = min(min(b.negate().add(root).div(a), max(y0, y1)), end).toVar();
  If(under.greaterThan(0).and(far.greaterThan(near)), () => {
    // No two fires stand the same way round. Turning the line of sight once does that for all of its roots.
    const s = own.mul(43).toVar(), c = cos(s).toVar(), n = sin(s).toVar(), spin = (v: N): N => vec3(v.x.mul(c).sub(v.z.mul(n)), v.y, v.x.mul(n).add(v.z.mul(c)));
    const from = spin(from0).div(vec3(wide, high, wide)).toVar(), dir = spin(dir0).div(vec3(wide, high, wide)).toVar(), phase = vec4(0, 2.1, 4.4, 1.3).add(s).toVar();
    // The four tongues: where they stand, how thick they are, and how high each of them reaches just now.
    const east = mix(vec4(0, 0.4, -0.37, 0.05), vec4(0.05, 0.67, -0.63, 0.1), spread).toVar(), south = mix(vec4(0, -0.19, -0.24, 0.42), vec4(0.03, -0.36, -0.4, 0.7), spread).toVar();
    const girth = mix(vec4(0.8, 0.42, 0.4, 0.38), vec4(0.515, 0.395, 0.39, 0.375), spread).toVar();
    const tall = mix(vec4(1, 0.7, 0.56, 0.62), vec4(1, 0.8, 0.62, 0.71), spread).mul(sin(vec4(2.3, 3.7, 3.1, 4.3).mul(t).add(phase.mul(1.9))).mul(vec4(0.05, 0.21, 0.24, 0.26)).add(vec4(0.98, 0.93, 0.94, 0.92))).toVar();
    // All of it leans with every breath of air.
    const wind = vec2(sin(t.mul(1.7).add(s)).add(sin(t.mul(2.9).add(s.mul(2.1))).mul(0.6)), sin(t.mul(2.1).add(s.mul(1.7))).add(sin(t.mul(3.7).add(s)).mul(0.5))).mul(0.2).toVar();
    // Pitch and rag burn with more soot than dry logs do, so a torch stands out before a bright sky and a hearth stays clear.
    const murk = mix(float(-1.55), float(-0.8), spread).toVar();
    const k = near.toVar(), least = max(wide.mul(0.075), far.sub(near).div(steps.mul(1.5))).toVar(); k.addAssign(least.mul(jump));
    // A sheet thinner than the steps would be missed as often as met. It is taken as thick as they are, and as much fainter.
    const sharp = max(least.div(wide).mul(0.62), 0.085).toVar(), thin = float(0.085).div(sharp).toVar();
    Loop({ start: int(0), end: int(steps), name: "s" }, () => {
      If(k.greaterThan(far).or(out.w.lessThan(0.03)), () => { Break(); });
      const q = from.add(dir.mul(k)).toVar(), y = q.y.toVar(), up = clamp(y, 0, 1.2).toVar(), v = clamp(vec4(y).div(tall), -0.2, 1.3).toVar();
      // Roots draw toward each other as they rise, for the fire breathes in from all sides. Bends climb up along each tongue, and none ever leaves its root.
      const draw = v.max(0).mul(v.max(0)).mul(-0.17).add(1).toVar(), bends = v.max(0).mul(0.28).toVar(), climb = vec4(y.mul(5.1).sub(t.mul(9.1))).add(phase).toVar(), lean = wind.mul(up.mul(up)).toVar();
      const dx = vec4(q.x.sub(lean.x)).sub(east.mul(draw)).sub(sin(climb).mul(bends)), dz = vec4(q.z.sub(lean.y)).sub(south.mul(draw)).sub(cos(climb.mul(0.86).add(phase)).mul(bends));
      // Widest a quarter of the way up, and with a waist that travels: fire breathes in puffs.
      const full = girth.mul(sqrt(smoothstep(-0.12, 0.24, v))).mul(pow(max(v.oneMinus(), 0), vec4(0.72))).mul(sin(climb.mul(1.6).add(phase)).mul(v.max(0)).mul(0.2).add(1));
      const each = exp(full.sub(sqrt(dx.mul(dx).add(dz.mul(dz)))).div(MELT)).add(1e-20).toVar(), sum = dot(each, vec4(1)).toVar(), high1 = dot(each, v).div(sum).toVar();
      // Hot gas is drawn out as it goes up and gets faster: folds are longer than wide, and longer still at the tips.
      const p = vec3(q.x.sub(lean.x), pow(max(y, 0).add(0.05), 0.82).mul(2.6).sub(t.mul(3.1)), q.z.sub(lean.y)).toVar();
      const one = lumps(p.mul(vec3(1.7, 1.5, 1.7)).add(vec3(s, 0, s.mul(0.7)))).toVar();
      const p2 = vec3(p.x.mul(0.8).sub(p.z.mul(0.6)), p.y, p.x.mul(0.6).add(p.z.mul(0.8))).mul(vec3(3.6, 2.5, 3.6)).add(vec3(one.mul(0.9), s, one.mul(-0.7))).toVar(), two = lumps(p2).toVar();
      const three = lumps(vec3(p2.z, p2.y.mul(1.1).sub(t.mul(1.7)), p2.x).mul(1.9).add(two.mul(0.8))).toVar();
      /** How far inside of the gas this place is, in half widths. */
      const deep = log(sum).mul(MELT).add(one.mul(0.39).add(two.mul(0.34)).add(three.mul(0.185)).mul(high1.max(0).mul(0.8).add(0.1))).toVar();
      // Short steps in the sheet, long ones where there is nothing.
      const step = clamp(abs(deep.sub(0.08)).mul(wide).mul(0.5), least, wide.mul(0.42)).toVar(), long = step.div(wide).toVar();
      If(deep.greaterThan(-0.16), () => {
        // The skin of the gas, the folds that hang inside of it, and a haze between them. Folds are where the noise goes through nothing, and that is a sheet as well.
        const off = deep.sub(0.08).div(sharp).toVar(), skin = exp(off.mul(off).negate()).toVar(), inside = smoothstep(0.06, 0.44, deep).toVar(), fold = two.add(three.mul(0.35)).mul(0.36).div(max(sharp, 0.1)).toVar(), veil = exp(fold.mul(fold).negate()).toVar();
        const thick = skin.mul(0.9).mul(thin).add(inside.mul(veil.mul(1.15).mul(min(thin.mul(1.17), 1)).add(0.05))).mul(smoothstep(-0.04, 0.13, y)).mul(smoothstep(1.12, 0.62, high1)).toVar();
        // Hot where the gas is deep, hottest low down where the roots of a hearth meet over the embers, and cooler toward every tip.
        const heat = inside.mul(0.46).add(0.72).sub(high1.max(0).mul(0.44)).add(spread.mul(0.114)).add(three.mul(0.09)).add(smoothstep(0.5, 0.06, y).mul(inside.mul(0.6).add(0.4)).mul(spread).mul(0.2)).toVar();
        out.xyz.addAssign(blaze(heat).mul(thick).mul(long).mul(out.w).mul(7)); out.w.mulAssign(exp(thick.mul(long).mul(murk)));
      });
      k.addAssign(step);
    });
  });
  return out;
});
/** The fire of a torch: as `fire`, on one root. */
export const flame = (from: N, dir: N, size: N, end: N, t: N, own: N, jump: N, steps: N): N => fire(from, dir, size, end, t, own, jump, steps, float(0));
