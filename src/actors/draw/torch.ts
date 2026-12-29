/**
 * The flame of a torch in the hand, in the Real look. It is held half a metre before the eye, so it is drawn finer than the fires on the ground (`styles/real/flame.ts`),
 * which stay as they are.
 *
 * Soot shines in thin sheets that hang folded in the hot gas. Looked at along a fold there is a bright strand, across it hardly anything, and between two of them
 * one sees what is behind. Low down, where the gas is deepest, all of it glows: that is the core. A few tongues share one root. Rings of air roll up along
 * them and pinch them, so that tips come loose.
 *
 * Every fold, bend and ring rides on the same rising gas. What tells them is not how high they are but how long ago they left the root, so where each of them was one
 * picture ago is a plain sum (`before`). Steadying is told of a part of it (`FOLLOWS`), so that it smears the folds less.
 *
 * The pass has no half-clear pixels. Thin gas leaves out a share of its pixels, others in every picture. That is noise until it is averaged, so there is as little of
 * it as can be: gas is there or it is not, only the narrow way between goes by shares (`shareOf`), and which pixels are left out makes no lines that move along with the gas (`sift`).
 */
import * as THREE from "three/webgpu";
import { burning, postAt, startAt, turn } from "../../render/styles/real/flame";
import { skylit } from "../../render/styles/real/ground/fires";
import { Break, Fn, If, Loop, abs, clamp, cos, dot, exp, float, fract, int, log, luminance, mat3, max, min, mix, pow, select, sin, smoothstep, sqrt, uniform, vec2, vec3, vec4, type N } from "../../render/styles/real/tsl";
import { between, lumps } from "./blaze-gas";

/** In metres of the item: half the width of the flame, its height, and the head it burns on with its top. All from the foot of the flame. */
export const TORCH = { wide: 0.036, high: 0.235, head: 0.0215, top: 0.025 } as const;
const ASPECT = TORCH.high / TORCH.wide;
/** The upright pipe that holds all of the gas: how wide it is in half widths of the flame, its floor and its lid in heights. */
export const HOLDS = { round: 1.5, low: -0.06, high: 1.14 } as const;

/** Heights a second at which gas climbs at the root, and how much faster for each height above it. */
const SLOW = 0.8, GAINS = 1.5;
/** Seconds since the gas at this height left the root. All that rides on the gas goes by this number less the clock. */
const ageAt = (v: N): N => log(max(v, -0.3).mul(GAINS / SLOW).add(1)).div(GAINS);
/** How many heights lower the gas at `v` was `dt` seconds ago. */
export const before = (v: N, dt: N): N => max(v, -0.3).add(SLOW / GAINS).mul(exp(dt.mul(-GAINS)).oneMinus());

/** Half the thickness of a sheet, by the noise it lies in, and how much a half width of nothing but sheet, of the core and of the haze between them hides. */
const SHEET = 0.1, STRAND = 7, CORE = 0.8, HAZE = 0.22;
/** How softly two tongues run together, in half widths. */
const MELT = 0.06;
const TURN = Math.PI * 2;

/** Light of the gas by its heat: a deep orange at the tips, gold in the strands, and a core that no picture can hold. How thin gas fades is for `shareOf` to say. */
const lightOf = (heat: N): N => { const h = clamp(heat, 0, 1.3).toVar(); return vec3(1, h.mul(0.34).add(0.235), h.mul(h).mul(0.055).add(0.006)).mul(pow(h, 1.8).mul(3.5).add(1.2)); };

/**
 * What gas gives to the picture, by the share of the light behind it that it takes away: something from `thin` on, and all of its light from `full` on. In the dark, and before a bright sky.
 *
 * `least`: gas is drawn that often or not at all, or steadying loses sight of it (see `sift`: 0.29 is the limit). `more`: in the dark there is mostly little behind gas that has to come
 * through it, so gas is drawn that much more often than its share and is as much darker. That looks the same, but a dot that is left out here and there misses two thirds of the light at most,
 * and from a share of two thirds on none is left out. It is no higher, for before a lit wall such gas gets darker than what it hides. Before a sky, by day and until its last glow is gone, dark gas would be dirt and half of an orange over blue is mauve: there it ends sooner, and as bright gold. Gas that is nearly
 * whole is whole, for a hole in one picture out of six is seen as a spark.
 */
const DARK = { thin: 0.04, full: 0.74, least: 0.36, more: 1.5 } as const, SUNNY = { thin: 0.18, full: 0.7, least: 0.6, more: 1 } as const;
const WHOLE = [0.6, 0.8] as const;
/** Gas by the share it takes away: how often it is drawn (x) and how much of its light it has then (y). */
export const shareOf = (seen: N, day: N): N => {
  const of = (k: keyof typeof DARK): N => mix(float(DARK[k]), float(SUNNY[k]), day), thin = of("thin").toVar(), k = clamp(seen.sub(thin).div(of("full").sub(thin)), 0, 1).toVar();
  const due = mix(k, float(1), smoothstep(WHOLE[0], WHOLE[1], k)).toVar(), often = clamp(due.mul(of("more")), of("least"), 1).toVar();
  return vec2(select(k.lessThan(0.03), float(0), often), mix(due.div(often), float(1), day));
};

/**
 * Share of a gas that a pixel has to have to be drawn in this picture, 0 to 1: what `sieve` is for the fire on a body (`blaze-gas.ts`), for a flame before the eye.
 *
 * The lines of `sieve` lie three pixels apart. The averaging looks for the gas of a tip two to four pixels further down, and with that the step from picture to picture comes to nearly a whole
 * one: the lines of all pictures fell on each other and the tip was hatched. Here they lie two pixels apart, as fine as pixels can show, and rather level than upright.
 * What is that fine seldom outlasts being looked for between two pixels. At the few speeds where it does, an eye still runs most of it together. A step fills most of what the last picture
 * left out, and in a pixel and its four corners there is one below 0.29.
 */
export const sift = (spot: N): N => fract(dot(spot, vec2(0.22, 0.42)).add(turn.mul(0.6123)));

/**
 * The gas along a line of sight. `eye` and `dir` as metres of the item from the foot of the flame, upright; `own`: 0 to 1, tells one torch from the next;
 * `grain`: metres that a pixel covers there. Returns light in the first column, and in the second how much of what is behind is hidden and how high the gas is.
 */
export const torchGas = (eye: N, dir: N, end: N, t: N, own: N, jump: N, grain: N): N => Fn(() => {
  const s = own.mul(TURN).toVar(), c0 = cos(s).toVar(), s0 = sin(s).toVar(), spin = (v: N): N => vec3(v.x.mul(c0).sub(v.z.mul(s0)), v.y, v.x.mul(s0).add(v.z.mul(c0)));
  // From here on in half widths, and turned: no two torches burn the same way round.
  const from = spin(eye).div(TORCH.wide).toVar(), way = spin(dir).toVar(), pixel = clamp(grain.div(TORCH.wide), 0.01, 1).toVar(), heat = float(0).toVar(), lit = float(0).toVar(), glow = float(0).toVar(), tau = float(0).toVar(), high = float(0).toVar(), weight = float(1e-5).toVar();
  const a = max(dot(way.xz, way.xz), 1e-5).toVar(), b = dot(from.xz, way.xz).toVar(), under = b.mul(b).sub(a.mul(dot(from.xz, from.xz).sub(HOLDS.round ** 2))).toVar(), root = sqrt(max(under, 0)).toVar();
  const rise = select(abs(way.y).lessThan(1e-4), float(1e-4), way.y).toVar(), y0 = float(HOLDS.low * ASPECT).sub(from.y).div(rise).toVar(), y1 = float(HOLDS.high * ASPECT).sub(from.y).div(rise).toVar();
  const near = max(max(b.negate().sub(root).div(a), min(y0, y1)), 0).toVar(), far = min(min(b.negate().add(root).div(a), max(y0, y1)), end.div(TORCH.wide)).toVar();
  If(under.greaterThan(0).and(far.greaterThan(near)), () => {
    const phase = vec4(0, 2.1, 4.4, 1.3).add(s).toVar();
    // Where the tongues stand, how thick they are and how high each of them reaches just now.
    const east = vec4(0, 0.4, -0.36, 0.03), south = vec4(0.02, -0.17, -0.27, 0.43), girth = vec4(0.74, 0.42, 0.4, 0.38);
    const tall = vec4(1.12, 0.8, 0.64, 0.72).mul(sin(vec4(0.68, 0.94, 0.81, 1.07).mul(t.mul(TURN)).add(phase.mul(1.9))).mul(vec4(0.07, 0.24, 0.27, 0.28)).add(vec4(0.97, 0.96, 0.98, 0.95))).toVar();
    const gusts = sin(vec4(0.27, 0.46, 0.33, 0.59).mul(t.mul(TURN)).add(vec4(1, 2.1, 1.7, 1).mul(s))).toVar(), breath = gusts.xz.add(gusts.yw.mul(vec2(0.6, 0.5))).mul(0.14).toVar();
    // What is finer than a pixel only flickers. A sheet thinner than that is as thick as it, and as much fainter. What is left of the folds is as strong as all of them were (`even`), or
    // more of the gas would lie in a sheet and a far flame would outshine a near one.
    const middle = smoothstep(0.4, 0.15, pixel).toVar(), fine = smoothstep(0.16, 0.06, pixel).toVar(), even = float(0.796).div(sqrt(middle.mul(middle).mul(0.384).add(fine.mul(fine).mul(0.16)).add(0.09))).toVar(), steep = middle.mul(3).add(fine.mul(4)).add(0.7).mul(even).mul(pixel).mul(0.5).toVar(), thick = sqrt(steep.mul(steep).add(SHEET * SHEET)).toVar(), faint = float(SHEET).div(thick).toVar();
    const steps = mix(float(20), float(7), smoothstep(0.08, 0.5, pixel)).toVar(), least = max(far.sub(near).div(steps.mul(1.5)), 0.09).toVar(), k = near.add(least.mul(jump)).toVar();
    const gone = least.toVar(), held = float(0).toVar(), last = float(0).toVar(), had = float(0).toVar();
    Loop({ start: int(0), end: int(steps.mul(1.5).add(1)), name: "s" }, () => {
      If(k.greaterThan(far).or(tau.greaterThan(4.5)), () => { Break(); });
      const q = from.add(way.mul(k)).toVar(), y = q.y.div(ASPECT).toVar(), up = clamp(y, 0, 1.2).toVar(), v = clamp(vec4(y).div(tall), -0.2, 1.3).toVar(), over = v.max(0).toVar();
      /** Clock of the gas here: the same number wherever this gas goes. */
      const c = ageAt(y).sub(t).toVar(), climb = vec4(c.mul(TURN * 1.25)).add(phase).toVar(), lean = breath.mul(up.mul(up)).toVar();
      // Roots draw together as they rise, for fire breathes in from all sides. Bends climb along each tongue.
      const draw = over.mul(over).mul(-0.3).add(1).toVar(), bends = over.mul(over.mul(0.12).add(0.14)).toVar();
      const dx = vec4(q.x.sub(lean.x)).sub(east.mul(draw)).sub(sin(climb).mul(bends)), dz = vec4(q.z.sub(lean.y)).sub(south.mul(draw)).sub(cos(climb.mul(0.84).add(phase)).mul(bends));
      const ring = sin(climb.mul(2.6).add(phase.mul(1.7))).mul(over.mul(0.42).min(0.4)).add(1);
      const full = girth.mul(sqrt(smoothstep(-0.14, 0.2, v))).mul(pow(max(v.oneMinus(), 0), vec4(0.7))).mul(ring);
      const each = exp(full.sub(sqrt(dx.mul(dx).add(dz.mul(dz)).add(1e-5))).div(MELT)).add(1e-20).toVar(), sum = dot(each, vec4(1)).toVar(), whole = log(sum).mul(MELT).toVar();
      const next = clamp(whole.negate().sub(0.2).mul(0.85), least, max(least, 0.6)).toVar();
      If(whole.greaterThan(-0.3), () => {
        const tip = clamp(dot(each, v).div(sum), 0, 1.2).toVar(), x = q.x.sub(lean.x).toVar(), z = q.z.sub(lean.y).toVar();
        // Lumps of three sizes, each bent by the one before. All of them are drawn out along the way up.
        const one = lumps(vec3(x.mul(2.1).add(s), c.mul(TURN * 1.3), z.mul(2.2).add(s.mul(0.7)))).toVar();
        const p = vec3(x.mul(0.8).sub(z.mul(0.6)).mul(4.6).add(one.mul(1.3)), c.mul(TURN * 1.9).add(s), x.mul(0.6).add(z.mul(0.8)).mul(4.8).sub(one.mul(1.1))).toVar(), two = lumps(p).toVar();
        const three = lumps(vec3(p.z.mul(2.1).add(two.mul(1.1)), c.mul(TURN * 3.1), p.x.mul(2.1).sub(two))).toVar();
        const folds = one.mul(0.3).add(two.mul(middle).mul(0.62)).add(three.mul(fine).mul(0.4)).mul(even).toVar();
        /** How deep inside of the gas this place is, in half widths. The higher it gets, the more it is torn. */
        const deep = whole.add(one.mul(0.3).add(two.mul(middle).mul(0.26)).add(three.mul(fine).mul(0.13)).mul(tip.mul(0.95).add(0.12))).toVar();
        const there = smoothstep(-0.04, 0.12, deep).mul(smoothstep(-0.04, 0.08, y.sub(one.mul(0.03)))).mul(smoothstep(1.12, 0.94, y)).toVar(), inner = smoothstep(0.08, 0.42, deep).toVar(), low = smoothstep(0, 0.14, y).mul(smoothstep(0.62, 0.16, y)).toVar();
        const long = min(gone, least.mul(1.5)), body = there.add(had).mul(0.5).mul(long).toVar();
        const strand = between(mix(folds, last, held), folds, thick).mul(faint).mul(tip.mul(0.9).add(1)).mul(STRAND).mul(body).toVar(), core = inner.mul(low).mul(CORE).mul(body).toVar(), haze = body.mul(HAZE).toVar();
        const clear = exp(tau.negate()).toVar(), cool = tip.mul(0.62).toVar();
        const all = strand.add(core).add(haze).toVar(), here = strand.mul(clear).toVar();
        heat.addAssign(here.mul(inner.mul(0.3).add(0.78).add(three.mul(fine).mul(0.12)).sub(cool))); lit.addAssign(here); glow.addAssign(core.mul(clear));
        high.addAssign(all.mul(clear).mul(y)); weight.addAssign(all.mul(clear)); tau.addAssign(all);
        last.assign(folds); had.assign(there); held.assign(1);
      }).Else(() => { held.assign(0); had.assign(0); });
      gone.assign(next); k.addAssign(next);
    });
  });
  // How much sheet one looks along says how hot a pixel looks. By the mean of the heat alone, strands before other strands would be a blank wall.
  const rich = pow(clamp(lit.sub(0.16).div(0.75), 0, 1), 1.3).toVar(), hot = rich.mul(heat.div(lit.add(1e-4))).add(glow.mul(rich.mul(1.5).add(0.6)));
  return mat3(lightOf(hot), vec3(exp(tau.negate()).oneMinus(), high.div(weight), 0), vec3(0));
})();

/**
 * The clock of these flames and the seconds since the last picture, as one uniform: x and y. The clock starts anew after `LAP` seconds, for far from 0 the folds would move in
 * jerks. Nobody sees it, as everything in the gas goes round a whole number of times by then. `turn` tells one picture from the next, however often a picture is drawn into.
 */
export const LAP = 1000, LONGEST = 0.25;
export function pulse(time: { value: unknown }): N {
  let last = NaN, seen = NaN, since = 0;
  return (uniform(new THREE.Vector2()) as N).onRenderUpdate((_: unknown, self: { value: THREE.Vector2 }) => {
    const now = Number(time.value), picture = Number(turn.value);
    // A clock that stands still is a pause, and one that ran back or far ahead belongs to a picture that shows nothing of this one.
    if (picture !== seen || now !== last) { const gone = now - last; since = gone > 0 && gone <= LONGEST ? gone : 0; last = now; seen = picture; }
    self.value.set(((now % LAP) + LAP) % LAP, since);
  });
}

/**
 * Share of the way of the gas that steadying is told of. Told of none, it smears the folds; told of all, it trusts the last pictures less, for that is what it does with whatever moves,
 * and thin gas turns to grain. At this share there is no more grain than without, and at 30, 60 and 120 pictures a second the average lies nearer to the gas.
 */
const FOLLOWS = 0.35;
/** Between these numbers of `burning` the camera goes from the dark to a bright sky. Before that, thin gas is gold and never red, for red over blue is mauve. */
const DAY = [2.5, 8] as const;
/**
 * The same for how often gas is drawn. A low sun leaves no blue sky, but one far too bright for dark gas before it. Once it is down, by night and under the ground `burning` is less than the first.
 * The sky outlasts the sun, so from there until it is dark `skylit` has the say in both.
 */
const DUSK = [1.3, 2.2] as const;
/** How much of its light gas that is drawn more often gives up beyond its share. The averaging holds bright light down, so two dim pictures would come out brighter than one bright and one dark. */
const HELD = 0.4;

/**
 * What one pixel of the case shows. `eye` and `at` as metres of the item from the foot of the flame, `spot` its place on the screen, `beat` from `pulse`.
 * First column: the light. Second: whether it is drawn, and how many metres of the item lower its gas was one picture ago.
 */
export const torchPixel = ({ eye, at, own, spot, beat, grain }: { eye: N; at: N; own: N; spot: N; beat: N; grain: N }): N => {
  const dir = at.sub(eye).normalize().toVar(), end = postAt(eye, dir, float(TORCH.head), float(TORCH.top)).toVar(), gas = torchGas(eye, dir, end, beat.x, own, startAt(spot), grain).toVar(), seen = gas.element(int(1)).x.toVar(), high = gas.element(int(1)).y;
  // Where pictures are not averaged there are no shares, and gas gets a clean edge.
  const still = turn.lessThan(0).toVar(), day = max(smoothstep(DAY[0], DAY[1], burning), skylit).toVar(), share = shareOf(seen, max(smoothstep(DUSK[0], DUSK[1], burning), skylit)).toVar(), often = select(still, seen, share.x).toVar(), drawn = select(often.greaterThan(select(still, float(0.35), sift(spot))), float(1), float(0));
  const whole = gas.element(int(0)).toVar(), light = whole.mul(select(still, float(1), share.y.div(luminance(whole).mul(HELD).mul(share.y.oneMinus()).add(1)))).toVar();
  // Before a sky: `through` is how much of the blue comes in beside it, and so much green the gas needs for the two to meet in warm white.
  const through = select(still, float(0), share.x.oneMinus().div(max(share.x, 0.2))).toVar(), red = max(light.x, through.mul(0.75).add(1.55).min(2.2)).toVar(), green = max(light.y.div(max(light.x, 1e-4)), through.mul(through.mul(0.31).add(0.36)).add(0.29).min(0.6));
  return mat3(mix(light, vec3(red, red.mul(green), light.z), day).mul(burning), vec3(drawn, before(high, beat.y).mul(TORCH.high * FOLLOWS), 0), vec3(0));
};
