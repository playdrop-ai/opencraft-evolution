/**
 * Fire on a body, in the Real look: burning gas with its roots on legs, back, shoulders and forearms as they are posed (`blaze-limbs.ts`). One card a body covers all of
 * it, and each pixel walks through the gas behind that card.
 *
 * What shines in a flame is soot, and soot glows in thin sheets where gas meets air. Here a sheet is where a folded noise goes through nothing. Between two steps of
 * the walk that noise is taken to run straight, and then the light of the sheet between them is a plain sum: it is met however thin it is, bright where one looks
 * along it and faint where one looks through. So there are ribbons with gaps between them, and no outline around a tongue, which made candles of them.
 *
 * Each limb gives off gas all around, most on its outer side, and it rises from there, gets thinner and is torn by the noise. The body ends the walk. The last few
 * centimetres before it are left to the body itself (`blaze-body.ts`), which can show gas that one looks through; the solid pass cannot. Before the face it is cut away: one
 * has to see whom one fights.
 *
 * Gas that is too thin leaves out a share of its pixels, others in every picture, and steadying makes gas of that again. For this it has to know where the gas was. All
 * folds climb as `heightOf` says, so that is known for the gas as well as for the body that carries it.
 */
import { burning, sieve, startAt, turn } from "../../render/styles/real/flame";
import {
  Break, Fn, If, Loop, abs, cameraFar, cameraNear, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, cos, cross, dot, exp, float, floor, fract, int, length, log, mat3, max, min, mix, normalize, positionGeometry, positionWorld, pow, screenCoordinate, select, sin, smoothstep, sqrt, step, varying, vec2, vec3, vec4, type N,
} from "../../render/styles/real/tsl";
import { LIMBS } from "./blaze-limbs";

/** Metres a second at which the gas climbs once it is over the head. */
export const RISE = 2.1;
/** It gathers pace on its way: a quarter of `RISE` at the feet, all of it `span - from` metres up. Folds are drawn out by as much, so they are short about the legs and long at the tips. */
const PACE = { from: 0.733, span: 2.933 } as const;
/** The upright pipe that holds all of the gas, in metres from the feet: half its width, its floor and its lid. */
export const PIPE = { wide: 0.66, low: -0.05, high: 2.25 } as const;
/** The limbs, four at a time: how thick they are, how far their gas reaches out from them, how high it climbs over them, and how much of it keeps out of the way of the eye before the chest. */
interface Limbs { girth: readonly number[]; fuel: readonly number[]; tall: readonly number[]; shy: readonly number[] }
const CORE: Limbs = { girth: [0.13, 0.06, 0.075, 0.075], fuel: [0.11, 0.07, 0.2, 0.2], tall: [0.36, 0.5, 0.5, 0.5], shy: [1, 1, 1, 1] };
const ENDS: Limbs = { girth: [0.052, 0.052, 0.04, 0.04], fuel: [0.2, 0.2, 0.065, 0.065], tall: [0.42, 0.42, 0.28, 0.28], shy: [0.4, 0.4, 0.3, 0.3] };
/** Radius of the skull, and what is left of all of these on bare bones. */
const SKULL = 0.09, BONES = 0.4;
/** Metres before the skin that the body draws itself, and how near the gas comes to a body that draws none: only the common dead do. */
export const SKIN = 0.08;
const PLAIN = 0.02;
/** How softly the gas of two limbs runs together, and how far the eye has to be from gas to see it, in metres. */
const MELT = 0.03, EYE = [0.25, 0.8] as const;
/** Half the thickness of a sheet, by the noise it lies in, and how much a metre of nothing but sheet hides and shines. */
const SHEET = 0.1;
export const DENSE = 24;
/** Metres that a pixel covers at most. Beyond that somebody is a few pixels high, and all that is left of the folds is what is wider than this. */
const COARSE = 0.04;
/** Share of the light behind it that gas has to take away to be drawn now and then, and in every picture. What is drawn at all has to be found by steadying: see `sieve`. */
const THIN = 0.12, FULL = 0.46, FOUND = 0.22;
/** How much further than its own way up running air takes the gas along. */
const STREAM = 2;
const SPARKS = 6;

/**
 * What a fire is told of the body it burns on. `past`: how far off its feet were in the last picture, and the seconds since then, below 0 if there is no such picture.
 * `limbs`: those of all fires, `most` of them, `LIMBS` rows each. `rows`: how many pixels high the picture is. Without that it is taken for a small one.
 */
export interface Burner { foot: N; own: N; clock: N; drift: N; past: N; limbs: N; most: number; rows?: N }
/** `light` is what leaves the surface, `hit` 1 where this pixel is drawn, `was` where that gas was a picture ago, `depth` what the depth buffer gets. */
export interface BodyFire { position: N; light: N; hit: N; was: N; depth: N }

// ---- What the gas and the skin under it share -----------------------------------------------------------------------

/** Soft lumps without a table, mostly between -1 and 1. */
export const lumps = (p: N): N => dot(sin(p), cos(p.yzx.mul(1.19).add(0.7))).mul(0.6);
/** Height over the feet as the folds count it: in this measure all of them climb at `RISE`. */
export const heightOf = (y: N): N => log(max(y, -0.3).add(PACE.from)).mul(PACE.span);
/** What a fire says of its clock: never less than 1, so that 0 is left for whoever does not burn. */
export const climbAt = (clock: number): number => 1 + RISE * clock;

/**
 * How fine the picture is `far` metres off: how much one sees of the middle folds (x) and of the fine ones (y), half the thickness of a sheet (z) and its strength (w).
 * A fold finer than three pixels only flickers. A sheet thinner than a pixel is taken as thick as that, and as much fainter.
 */
export const lensAt = (far: N, rows?: N): N => {
  const pixel = rows ? clamp(far.mul(2).div(abs(cameraProjectionMatrix.element(1).element(1)).mul(rows)), 0.002, COARSE) : float(COARSE);
  const middle = smoothstep(0.055, 0.02, pixel), fine = smoothstep(0.024, 0.008, pixel), steep = middle.mul(11.6).add(fine.mul(18)).add(2.6).mul(evened(middle, fine)).mul(pixel).mul(0.5);
  const wide = sqrt(steep.mul(steep).add(SHEET * SHEET));
  return vec4(middle, fine, wide, float(SHEET).div(wide));
};
/** Keeps the noise as strong as it is with all of its folds, or a far fire would be thicker than a near one. */
const evened = (middle: N, fine: N): N => float(0.807).div(sqrt(middle.mul(middle).mul(0.36).add(fine.mul(fine).mul(0.176)).add(0.1156)));

/** The folds at a place, whose y is `heightOf` less the climb: a sheet lies where x is 0. The three sizes of lumps it is made of follow, each bent by the one before. */
export const folds: N = Fn(([p, lens]: [N, N]) => {
  const one = lumps(p.mul(vec3(10.5, 2.9, 10.9))).toVar();
  const q = vec3(p.x.mul(0.8).sub(p.z.mul(0.6)), p.y, p.x.mul(0.6).add(p.z.mul(0.8))).mul(vec3(23, 5.8, 23.6)).add(vec3(one.mul(1.5), 1.7, one.mul(-1.3))).toVar();
  const two = lumps(q).toVar(), three = lumps(q.zyx.mul(2.05).add(two.mul(1.5))).toVar();
  return vec4(one.mul(0.34).add(two.mul(lens.x).mul(0.6)).add(three.mul(lens.y).mul(0.42)).mul(evened(lens.x, lens.y)), one, two, three);
}).setLayout({ name: "bodyFolds", type: "vec4", inputs: [{ name: "p", type: "vec3" }, { name: "lens", type: "vec4" }] });

/** How much of a way lies in a sheet, 0 to 1, when the noise runs straight from `a` to `b` along it. */
export const between = (a: N, b: N, wide: N): N => {
  const p = a.div(wide).toVar(), q = b.div(wide).toVar(), apart = q.sub(p).toVar(), mid = p.add(q).mul(0.5).toVar(), sum = (v: N): N => v.div(sqrt(v.mul(v).add(1)));
  // Where it hardly changes there is no difference to divide by.
  return select(abs(apart).lessThan(0.05), pow(mid.mul(mid).add(1), float(-1.5)), sum(q).sub(sum(p)).div(select(abs(apart).lessThan(0.05), float(1), apart)));
};

/** Light of a sheet by its heat, 0 to 1: a deep orange where it is thin, gold where one looks along it. Never dark, and never so blue that it would be cream. */
export const glowOf = (heat: N): N => vec3(1, heat.mul(0.39).add(0.19), heat.mul(heat).mul(0.07).add(0.006)).mul(heat.mul(1.45).add(1.55));

// ---- The gas around the limbs ----------------------------------------------------------------------------------------

/** How far the gas leans for each metre that it has climbed: it stays behind a body that runs, and every breath of air moves its tips. */
const breathAt = (t: N, own: N, drift: N): N => {
  const s = own.mul(40);
  return drift.mul(STREAM).add(vec2(sin(t.mul(1.7).add(s)).add(sin(t.mul(2.9).add(s.mul(2.1))).mul(0.6)), sin(t.mul(2.1).add(s.mul(1.7))).add(sin(t.mul(3.7).add(s)).mul(0.5))).mul(0.05));
};

const four = (v: readonly number[]): N => vec4(v[0], v[1], v[2], v[3]);
/** Four limbs as the walk needs them. `out`: which way from the middle of the body each of them lies, `long`: its length, squared, `share`: what a way along it is divided by. */
interface Four { x: N; y: N; z: N; dx: N; dy: N; dz: N; outX: N; outZ: N; long: N; share: N }
const LEVEL = 0.3;
const limbsAt = (row: (i: number) => N, first: number, middle: N | null): Four => {
  const [x, y, z, dx, dy, dz] = [0, 1, 2, 3, 4, 5].map((i): N => row(first + i).toVar());
  // The back comes first, and its middle is that of the body.
  const mid = middle ?? vec2(x.x.add(dx.x.mul(0.5)), z.x.add(dz.x.mul(0.5))), ax = x.add(dx.mul(0.5)).sub(mid.x).toVar(), az = z.add(dz.mul(0.5)).sub(mid.y).toVar(), far = sqrt(ax.mul(ax).add(az.mul(az))).add(0.012).toVar();
  return { x, y, z, dx, dy, dz, outX: ax.div(far).toVar(), outZ: az.div(far).toVar(), long: dx.mul(dx).add(dy.mul(dy)).add(dz.mul(dz)).add(1e-5).toVar(), share: float(1).div(dx.mul(dx).add(dz.mul(dz)).add(dy.mul(dy).mul(LEVEL)).add(1e-5)).toVar() };
};

/** How far off the nearest of four limbs is along a line of sight, or 99. Taken where the line passes closest: at a round end that is a ball, elsewhere a pipe that the line may cross at a slant. */
const met = (l: Four, from: N, dir: N, girth: N): N => {
  const ox = vec4(from.x).sub(l.x).toVar(), oy = vec4(from.y).sub(l.y).toVar(), oz = vec4(from.z).sub(l.z).toVar(), along = l.dx.mul(dir.x).add(l.dy.mul(dir.y)).add(l.dz.mul(dir.z)).toVar(), ahead = ox.mul(dir.x).add(oy.mul(dir.y)).add(oz.mul(dir.z)).toVar();
  const down = l.dx.mul(ox).add(l.dy.mul(oy)).add(l.dz.mul(oz)), h = min(max(down.sub(ahead.mul(along)).div(max(l.long.sub(along.mul(along)), vec4(1e-5))), vec4(0)), vec4(1)).toVar(), k = h.mul(along).sub(ahead).toVar();
  const x = ox.add(k.mul(dir.x)).sub(h.mul(l.dx)), y = oy.add(k.mul(dir.y)).sub(h.mul(l.dy)), z = oz.add(k.mul(dir.z)).sub(h.mul(l.dz)), room = girth.mul(girth).sub(x.mul(x)).sub(y.mul(y)).sub(z.mul(z)).toVar();
  const slant = mix(vec4(1), sqrt(max(along.mul(along).div(l.long).oneMinus(), vec4(0.12))), step(vec4(1e-4), h).mul(step(h, vec4(1 - 1e-4)))), all = mix(vec4(99), k.sub(sqrt(max(room, vec4(0))).div(slant)), step(vec4(1e-7), room).mul(step(vec4(0.02), k))).toVar();
  return min(min(all.x, all.y), min(all.z, all.w));
};

/** The gas of four limbs at a place: how deep it lies in each, as powers of e that can be summed, how far over each it is, and which share of its climb that is. */
const around = (l: Four, q: N, girth: N, fuel: N, tall: N, shy: N, breath: N): { each: N; lift: N; up: N } => {
  const ex = vec4(q.x).sub(l.x).toVar(), ey = vec4(q.y).sub(l.y).toVar(), ez = vec4(q.z).sub(l.z).toVar();
  // The place on the limb that this gas comes from. It lies below rather than beside, for gas rises.
  const h = min(max(ex.mul(l.dx).add(ez.mul(l.dz)).add(ey.mul(l.dy).mul(LEVEL)).mul(l.share), vec4(0)), vec4(1)).toVar(), y = ey.sub(h.mul(l.dy)).toVar(), lift = min(max(y, vec4(0)), tall).toVar(), up = lift.div(tall).toVar();
  const x = ex.sub(h.mul(l.dx)).sub(lift.mul(breath.x)).toVar(), z = ez.sub(h.mul(l.dz)).sub(lift.mul(breath.y)).toVar(), flat = x.mul(x).add(z.mul(z)).add(1e-6).toVar();
  // Hardly any on the side that looks at the other leg. Fire there was a burning crotch and candles between the knees.
  const outward = min(max(x.mul(l.outX).add(z.mul(l.outZ)).div(sqrt(flat)).mul(1.2).add(1.15), vec4(0.15)), vec4(1));
  const full = girth.add(fuel.mul(outward)).mul(pow(max(up.oneMinus(), vec4(0)), vec4(0.75))).sub(shy), low = min(y, vec4(0)), over = max(y.sub(tall), vec4(0));
  return { each: exp(full.sub(sqrt(flat.add(low.mul(low).mul(1.6)).add(over.mul(over)))).div(MELT)).add(1e-20).toVar(), lift, up };
};

interface Walk { from: N; dir: N; t: N; own: N; drift: N; spot: N; first: N; limbs: N; rows?: N }
/** The gas along a line of sight, from the eye at `from` (metres from the feet) along `dir`: [its light] [1 if it is drawn here, how far off it is, how dense it is] [how far it has climbed]. */
const walk = ({ from, dir, t, own, drift, spot, first, limbs, rows }: Walk): N => {
  const row = (i: number): N => limbs.element(first.add(int(i))), still = turn.lessThan(0).toVar();
  const tau = float(0).toVar(), where = float(0).toVar(), weight = float(1e-5).toVar(), heat = float(0).toVar(), high = float(0).toVar(), ember = float(0).toVar();
  const core = limbsAt(row, 1, null), mid = vec2(core.x.x.add(core.dx.x.mul(0.5)), core.z.x.add(core.dz.x.mul(0.5))).toVar(), ends = limbsAt(row, 7, mid), head = row(13).toVar(), kind = abs(head.w).toVar(), bony = step(1.5, kind).toVar(), size = kind.sub(bony.mul(2)).toVar(), last0 = select(head.w.lessThan(0), float(PLAIN), float(SKIN)).toVar();
  // The body ends the walk. It is a little thinner here than it is: an arm or a leg that stands out of this hides the gas by its own depth, and between ribs one sees the fire.
  const flesh = mix(float(1), float(BONES), bony).mul(size).toVar(), th = dot(head.xyz.sub(from), dir).toVar(), rd = length(from.add(dir.mul(th)).sub(head.xyz)).toVar(), skull = flesh.mul(SKULL).toVar();
  const body = min(min(met(core, from, dir, four(CORE.girth).mul(flesh)), met(ends, from, dir, four(ENDS.girth).mul(flesh))), select(rd.lessThan(skull).and(th.greaterThan(0)), th.sub(sqrt(max(skull.mul(skull).sub(rd.mul(rd)), 0))), float(99))).toVar();
  const o = from.xz.sub(mid).toVar(), a = max(dot(dir.xz, dir.xz), 1e-5).toVar(), b = dot(o, dir.xz).toVar(), under = b.mul(b).sub(a.mul(dot(o, o).sub(PIPE.wide ** 2))).toVar(), root = sqrt(max(under, 0)).toVar();
  const rise = select(abs(dir.y).lessThan(1e-4), float(1e-4), dir.y).toVar(), y0 = float(PIPE.low).sub(from.y).div(rise).toVar(), y1 = float(PIPE.high).sub(from.y).div(rise).toVar();
  const near = max(max(b.negate().sub(root).div(a), min(y0, y1)), EYE[0]).toVar(), far = min(min(b.negate().add(root).div(a), max(y0, y1)), body.sub(last0)).toVar();
  If(under.greaterThan(0).and(far.greaterThan(near)), () => {
    const breath = breathAt(t, own, drift).toVar(), climb = t.mul(RISE).add(1).toVar(), sight = o.div(length(o).add(0.2)).toVar();
    const girth = mix(float(1), float(0.7), bony).mul(size).toVar(), girthCore = four(CORE.girth).mul(girth).toVar(), girthEnds = four(ENDS.girth).mul(girth).toVar(), tallCore = four(CORE.tall).mul(max(size, 0.02)).toVar(), tallEnds = four(ENDS.tall).mul(max(size, 0.02)).toVar();
    // A body a few pixels high needs few steps.
    const steps = select(still, float(12), mix(float(18), float(8), smoothstep(3, 22, length(from)))).toVar(), least = max(far.sub(near).div(steps.mul(1.8)), 0.02).toVar(), k = near.add(least.mul(startAt(spot))).toVar();
    // Folds finer than a step would be met by chance.
    const raw = lensAt(length(from.sub(vec3(0, 1, 0))), rows).toVar(), lens = vec4(raw.x, raw.y.mul(smoothstep(0.08, 0.04, least)), raw.z, raw.w).toVar();
    // What the last step found: how far back it lies, whether it was in the gas, the noise there and how much gas there was.
    const gone = least.toVar(), held = float(0).toVar(), last = float(0).toVar(), had = float(0).toVar();
    // As many of the shortest steps as the whole way has: hardly any line needs them all, for they are long where there is no gas.
    Loop({ start: int(0), end: int(steps.mul(1.8).add(1)), name: "s" }, () => {
      If(k.greaterThan(far).or(tau.greaterThan(4.5)), () => { Break(); });
      const q = from.add(dir.mul(k)).toVar(), aside = q.xz.sub(mid).toVar(), shy = smoothstep(-0.02, 0.14, dot(aside, sight)).mul(smoothstep(0.78, 1.15, q.y)).mul(0.14).toVar();
      // It gets thicker on its way up from the ankles.
      const fuel = mix(float(0.7), float(1), smoothstep(0, 0.5, q.y)).mul(size).toVar();
      const one4 = around(core, q, girthCore, four(CORE.fuel).mul(fuel), tallCore, four(CORE.shy).mul(shy), breath), two4 = around(ends, q, girthEnds, four(ENDS.fuel).mul(fuel), tallEnds, four(ENDS.shy).mul(shy), breath);
      /** How deep inside of the gas this place is before the noise gets at it, in metres. */
      const sum = dot(one4.each, vec4(1)).add(dot(two4.each, vec4(1))).toVar(), whole = log(sum).mul(MELT).toVar(), next = clamp(whole.negate().sub(0.08).mul(0.85), least, 0.22).toVar();
      If(whole.greaterThan(-0.11), () => {
        const up = dot(one4.each, one4.up).add(dot(two4.each, two4.up)).div(sum).toVar(), lift = dot(one4.each, one4.lift).add(dot(two4.each, two4.lift)).div(sum).toVar();
        const f = folds(vec3(q.x.sub(breath.x.mul(lift)), heightOf(q.y).sub(climb), q.z.sub(breath.y.mul(lift))), lens).toVar();
        // The higher it gets, the more it is torn.
        const deep = whole.add(f.y.mul(0.1).add(f.z.mul(lens.x).mul(0.075)).add(f.w.mul(lens.y).mul(0.045)).mul(up.mul(0.95).add(0.3))).toVar();
        // Nothing before the face, and little right behind it. The edge of that is as ragged as the gas is.
        const beside = rd.add(f.y.mul(0.03)).toVar(), clear = select(k.lessThan(th), smoothstep(0.13, 0.26, beside), mix(float(1), smoothstep(0.11, 0.19, beside), smoothstep(0.75, 0.35, k.sub(th)))).toVar();
        const there = smoothstep(-0.005, 0.045, deep).mul(clear).mul(smoothstep(-0.01, 0.07, q.y)).mul(smoothstep(2.2, 2, q.y)).mul(smoothstep(0.65, 0.57, length(aside))).mul(smoothstep(EYE[0], EYE[1], k)).mul(smoothstep(0, 0.035, far.sub(k))).toVar();
        const thick = between(mix(f.x, last, held), f.x, lens.z).mul(lens.w).mul(there.add(had).mul(0.5)).mul(min(gone, least.mul(1.5))).mul(DENSE).toVar(), share = thick.mul(exp(tau.negate())).toVar();
        // Hottest where the gas is deep and low, cooler toward every tip.
        heat.addAssign(share.mul(smoothstep(0.02, 0.14, deep).mul(0.22).add(0.7).sub(up.mul(0.5)).add(f.y.mul(0.14)).add(f.w.mul(lens.y).mul(0.16))));
        where.addAssign(share.mul(k)); high.addAssign(share.mul(lift)); weight.addAssign(share); tau.addAssign(thick);
        last.assign(f.x); had.assign(there); held.assign(1);
      }).Else(() => { held.assign(0); had.assign(0); });
      gone.assign(next); k.addAssign(next);
    });
    // Embers that the gas carries off, drawn out along their way. None is ever finer than a pixel, or it would blink.
    for (let i = 0; i < SPARKS; i++) {
      const age = t.mul(0.86 + 0.07 * i).add(own.mul(7)).add(i * 0.37).toVar(), life = fract(age).toVar(), way = floor(age).mul(2.4).add(i * 1.7).toVar(), y = life.mul(1.6).add(0.35).toVar(), out = life.mul(0.24).add(0.16).toVar();
      const to = vec3(cos(way).mul(out).add(mid.x).add(breath.x.mul(life).mul(0.6)), y, sin(way).mul(out).add(mid.y).add(breath.y.mul(life).mul(0.6))).sub(from).toVar(), along = dot(to, dir).toVar(), wide = max(along.mul(0.0015), 0.0055).toVar(), off = to.sub(dir.mul(along)).toVar();
      const spark = select(along.greaterThan(EYE[1]).and(along.lessThan(far)), exp(off.x.mul(off.x).add(off.z.mul(off.z)).add(off.y.mul(off.y).mul(0.16)).div(wide.mul(wide)).negate()).mul(float(0.0055).div(wide)).mul(smoothstep(0, 0.12, life)).mul(smoothstep(1, 0.6, life)).mul(5).mul(step(0.5, size)), float(0)).toVar();
      ember.addAssign(spark); where.addAssign(spark.mul(along)); weight.addAssign(spark); heat.addAssign(spark.mul(0.6));
    }
  });
  // A pixel that is drawn at all is as bright as fire is: thin gas breaks up instead of growing dark. How much of it one looks through says how hot it looks.
  const seen = max(exp(tau.negate()).oneMinus(), min(ember, 1)).toVar(), share = clamp(seen.sub(THIN).div(FULL - THIN), 0, 1).toVar(), often = select(share.lessThan(0.1), float(0), max(share, FOUND)), hit = select(select(still, seen, often).greaterThan(select(still, float(0.3), sieve(spot))), float(1), float(0));
  const own1 = heat.div(weight).toVar(), rich = pow(clamp(max(tau, ember).sub(0.3).div(2.2), 0, 1), float(0.6)), hot = clamp(rich.mul(own1.mul(0.45).add(0.55)).add(own1.sub(0.5).mul(0.3)), 0, 1).toVar();
  return mat3(glowOf(hot).mul(burning), vec3(hit, where.div(weight), smoothstep(0.04, 0.4, seen)), vec3(high.div(weight), 0, 0));
};

/** Which of the fires this one is, by whose feet these are: its rows lie as deep in the list. */
const slotOf = (limbs: N, foot: N, own: N, most: number): N => Fn(() => {
  const least = float(1e9).toVar(), slot = float(0).toVar(), me = vec4(foot, own).toVar();
  for (let i = 0; i < most; i++) { const off = dot(abs(limbs.element(int(i * LIMBS)).sub(me)), vec4(1)).toVar(); If(off.lessThan(least), () => { least.assign(off); slot.assign(float(i)); }); }
  return slot;
})();

export function bodyFire({ foot, own, clock, drift, past, limbs, most, rows }: Burner): BodyFire {
  // The card stands across the line of sight, on this side of the body, as large as the pipe looks from here. It never comes nearer than the near plane of the camera.
  const middle = (PIPE.high + PIPE.low) / 2, half = (PIPE.high - PIPE.low) / 2, position = Fn(() => {
    // Whoever falls has their back elsewhere than over their feet, and the pipe goes along.
    const first = int(slotOf(limbs, foot, own, most).add(0.5)).mul(int(LIMBS)).toVar(), at = (i: number): N => limbs.element(first.add(int(i))).x, base = foot.add(vec3(at(1).add(at(4).mul(0.5)), middle, at(3).add(at(6).mul(0.5)))).toVar();
    const p = positionGeometry, to = cameraPosition.sub(base).toVar(), away = max(length(to), 1e-3).toVar(), ahead = to.div(away).toVar(), side = normalize(vec3(ahead.z.add(1e-4), 0, ahead.x.negate())).toVar(), up = cross(ahead, side).toVar();
    const near = min(PIPE.wide * 0.6, max(away.sub(0.11), 0)).toVar(), grow = clamp(max(away.sub(near), 0.02).div(max(away.sub(PIPE.wide).sub(abs(ahead.y).mul(half)), 0.03)), 1, 5).toVar(), high = abs(up.y).mul(half).add(length(up.xz).mul(PIPE.wide));
    return base.add(ahead.mul(near)).add(side.mul(p.x).mul(PIPE.wide).mul(grow)).add(up.mul(p.y).mul(high).mul(grow));
  })();
  const eye = varying(vec4(cameraPosition.sub(foot), own), "vFireEye"), at = varying(vec4(position.sub(foot), clock), "vFireAt"), before = varying(past, "vFirePast"), wind = varying(vec3(drift, slotOf(limbs, foot, own, most)), "vFireWind");
  const dir = normalize(at.xyz.sub(eye.xyz)), all = Fn(() => walk({ from: eye.xyz.toVar(), dir: dir.toVar(), t: at.w, own: eye.w, drift: wind.xy, spot: screenCoordinate.xy.toVar(), first: int(wind.z.add(0.5)).mul(int(LIMBS)).toVar(), limbs, rows }))().toVar(), facts = all.element(int(1)), far = max(facts.y, 0.05);
  const was = Fn(() => {
    // All folds climb at one pace in the measure of `heightOf`, so how far they came is known without looking.
    const dt = max(before.w, 0).toVar(), k = far.toVar(), y = eye.y.add(dir.y.mul(k)).toVar(), climbed = max(y, -0.3).add(PACE.from).mul(exp(dt.mul(-RISE / PACE.span)).oneMinus()).toVar(), lift = all.element(int(2)).x.toVar();
    const lean = breathAt(at.w.sub(dt), eye.w, wind.xy).mul(max(lift.sub(climbed), 0)).sub(breathAt(at.w, eye.w, wind.xy).mul(lift)).toVar();
    // The visible sheet combines climbing folds with a flame rooted in the limb. Follow the body exactly,
    // then give the folds more of the motion as the gas rises clear. Wisps expose the still surface behind.
    const moving = facts.z.mul(mix(float(0.34), float(0.72), smoothstep(0.05, 0.62, lift)));
    const moved = before.xyz.add(vec3(lean.x, climbed.negate(), lean.y).mul(moving));
    // The way is taken on the card, which is nearer than the gas, so there it is as much shorter. A place behind the camera was in no picture, and steadying begins anew.
    return select(before.w.lessThan(0), cameraPosition.add(normalize(cameraPosition.sub(positionWorld)).mul(1000)), positionWorld.add(moved.mul(length(at.xyz.sub(eye.xyz)).div(k))));
  })();
  // As `View.metres`, the other way round: the same number for both kinds of graphics card.
  const metres = max(cameraViewMatrix.mul(vec4(dir.mul(far), 0)).z.negate(), cameraNear.mul(1.01)), depth = cameraFar.mul(metres.sub(cameraNear)).div(cameraFar.sub(cameraNear).mul(metres));
  return { position, light: all.element(int(0)), hit: facts.x, was, depth };
}
