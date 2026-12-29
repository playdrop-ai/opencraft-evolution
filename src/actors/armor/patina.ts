/**
 * What the armor of the Real look is made of, and what it has been through. Hide is cut in straps that overlap, sewn along every edge and laced over its rims.
 * Iron is beaten flat blow by blow, brushed, browned where nobody polishes it and bright where straps and hands do. Gold is a thin skin over bronze with a border
 * punched into it. Diamond is cut: flat faces, and behind them others that light up and go out as the eye moves.
 *
 * All of it lies in the rest pose, in metres, so it goes where the body goes. Each mark fades by its own size on the screen, and the slopes that are lost that way come
 * back as roughness: far off a beaten plate is duller, and never a field of sparks. Only one of the four branches runs for a pixel.
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import type { N } from "../../render/types";
import { hash33, smoothstep } from "../../render/styles/real/tsl";
import { drawable, grain, line, lineRise } from "../draw/grain";
import { PLATE, STITCH, STRAP, STUD, TRIM } from "./smith";
import { MADE, type Made } from "./worn";

const { abs, clamp, dot, exp, float, floor, Fn, fract, If, int, mat4, max, min, mix, select, sign, step, uniformArray, vec2, vec3, vec4 } = TSL as unknown as Record<string, N>;

/** The factory takes this share of every paint, as for matter that is no metal (`styles/real/objects.ts`). Every colour here is what is left after that. */
export const FACTORY = 0.72;
type RGB = readonly [number, number, number];
/** Light that comes back, red, green and blue, then roughness and metal. No metal is all metal: a worn skin scatters a little, and that little is all one sees of it where nothing shines. */
type Matter = readonly [color: RGB, rough: number, metal: number];
/** For each stuff its sheet, its rolled edge, its straps and its rivets. */
export const TRUE: Record<Made, readonly [Matter, Matter, Matter, Matter]> = {
  leather: [[[0.165, 0.082, 0.04], 0.56, 0], [[0.1, 0.05, 0.026], 0.6, 0], [[0.085, 0.042, 0.023], 0.56, 0], [[0.52, 0.36, 0.15], 0.36, 0.84]],
  iron: [[[0.5, 0.49, 0.47], 0.41, 0.82], [[0.55, 0.54, 0.52], 0.35, 0.86], [[0.1, 0.053, 0.03], 0.58, 0], [[0.47, 0.455, 0.43], 0.36, 0.84]],
  gold: [[[0.74, 0.51, 0.2], 0.33, 0.84], [[0.76, 0.545, 0.235], 0.31, 0.86], [[0.11, 0.05, 0.03], 0.58, 0], [[0.62, 0.38, 0.15], 0.36, 0.84]],
  diamond: [[[0.31, 0.53, 0.62], 0.24, 0.54], [[0.42, 0.5, 0.55], 0.34, 0.84], [[0.05, 0.066, 0.082], 0.56, 0], [[0.52, 0.58, 0.62], 0.33, 0.84]],
};
/** The other colour of each: raw hide under the dye, browned iron, bronze under the gold, the depth of the stone. */
const UNDER: Record<Made, RGB> = { leather: [0.33, 0.205, 0.12], iron: [0.205, 0.19, 0.172], gold: [0.44, 0.25, 0.115], diamond: [0.085, 0.235, 0.345] };
const GRIME: RGB = [0.42, 0.36, 0.3], THREAD: RGB = [0.44, 0.35, 0.235], ICE: RGB = [0.46, 0.685, 0.745], ARRIS: RGB = [0.6, 0.755, 0.8];
/** Nothing worn throws back more than this. A sheet that did would be a white spot under the sun, and nothing else. */
export const MOST = 0.8;
const LEATHER = MADE.indexOf("leather"), IRON = MADE.indexOf("iron"), GOLD = MADE.indexOf("gold"), DIAMOND = MADE.indexOf("diamond");

/** Cells for each metre: blotches of wear, blows of a hammer, faces of the stone, and those behind them. */
const SLOW = 38, BLOWS = 58, FACES = 29, BEHIND = 46;
/** Width of a strap of hide, how thick it is, and how steep its cut end is drawn. */
const LAYER = { wide: 0.04, thick: 0.0021, lip: 0.55 } as const;

/** Everything is asked for before any branch: how a value runs over the screen may not be asked inside of one. */
export interface Plate {
  /** Place in the rest pose, and how it runs over the screen, a point to the right and a point down. */
  at: N; dx: N; dy: N;
  /** Metres along the edge and from it (`Lay` in `smith.ts`), and how both run, right and down. */
  along: N; alongRun: N; edge: N; edgeRun: N;
  /** The way to the eye along the skin, in the axes of the rest pose: 0 seen straight on, 1 at the rim. */
  gaze: N;
  color: N; rough: N; metal: N; open: N;
  /** Whole numbers: place in `MADE`, matter of the part, axis it was worked along. `seed` is the sheet's own. */
  made: N; sub: N; axis: N; seed: N;
}
export interface Worked {
  color: N; rough: N; metal: N; open: N;
  /** Share of the sun that gets past the relief of the skin itself. */ sun: N;
  /** How the relief rises from one point of the screen to the next, right and down, in metres of the rest pose. */ slope: N;
  /** Points of the screen, right and down, from the middle of the flat face this place is on to here. 0 where nothing is flat. */ back: N;
  /** Slopes that are too fine to be drawn, as the square of a roughness squared. */ spread: N;
  /** How strongly the brush draws a light out, and how its way runs over the screen. */ brush: N; brushRun: N;
}

/** The three ways of a lattice that lies askew in the body, so that no plate is cut along one of its layers. They stand square on each other. */
const ASKEW: readonly RGB[] = [[0.8, 0.36, 0.48], [-0.6, 0.48, 0.64], [0, -0.8, 0.6]];
const askew = (p: N): N => vec3(...ASKEW.map((a) => dot(p, vec3(...a)))) as N;
const upright = (v: N): N => vec3(...ASKEW[0]).mul(v.x).add(vec3(...ASKEW[1]).mul(v.y)).add(vec3(...ASKEW[2]).mul(v.z)) as N;
/**
 * Space cut into equal bodies with fourteen sides, the middles of which lie as the atoms do in iron. Any sheet that runs through them shows polygons of many shapes, and
 * the nearest middle is always one of two, so it costs no search. `to`: from that middle to here, in cells; `rim`: how far off the nearest side is; `id`: whole numbers.
 */
function cut(p: N): { to: N; rim: N; id: N } {
  const a = floor(p.add(0.5)).toVar() as N, b = floor(p).add(0.5).toVar() as N, va = p.sub(a).toVar() as N, vb = p.sub(b).toVar() as N, la = dot(va, va).toVar() as N, lb = dot(vb, vb).toVar() as N, first = la.lessThan(lb).toVar() as N;
  const to = select(first, va, vb).toVar() as N, far = to.abs() as N;
  return { to, rim: min(abs(la.sub(lb)).div(Math.sqrt(3)), max(max(far.x, far.y), far.z).oneMinus().sub(0.5)).toVar() as N, id: select(first, a, b).mul(2).add(4096).toVar() as N };
}
/** 1 within `half` of the middle of a line and 0 past it. Its side is as soft as a point of the screen is wide. */
const within = (off: N, half: number, point: N): N => clamp(off.sub(half).div(max(point, half * 0.35)).add(0.5), 0, 1).oneMinus() as N;
/** 1 for one whole number and 0 for the others. */
const is = (v: N, n: number): N => step(v.sub(n).abs(), 0.5) as N;

type Given = Record<"at" | "dx" | "dy" | "along" | "alongRun" | "edge" | "edgeRun" | "gaze" | "made" | "sub" | "way" | "seed" | "slow" | "pixel" | "under", N>;
type Taken = Record<"color" | "rough" | "metal" | "open" | "sun" | "slope" | "back" | "spread" | "brush", N>;

/** The colour, roughness and metal that a corner sends, by stuff and part. */
export function matterOf(made: N, sub: N): { color: N; rough: N; metal: N } {
  const all = MADE.flatMap((m) => TRUE[m]), slot = int(made.mul(4).add(sub).add(0.5)) as N, row = (uniformArray(all.map(([c, r]) => new THREE.Vector4(...c, r)), "vec4") as N).element(slot) as N;
  return { color: row.xyz, rough: row.w, metal: (uniformArray(all.map(([, , m]) => m), "float") as N).element(slot) };
}

export function worked(h: Plate): Worked {
  const underneath = uniformArray(MADE.map((m) => new THREE.Vector4(...UNDER[m], 0)), "vec4") as N, runs = vec3(is(h.axis, 0), is(h.axis, 1), is(h.axis, 2)) as N;
  const all = Fn(() => {
    const at = h.at.toVar() as N, dx = h.dx.toVar() as N, dy = h.dy.toVar() as N, seed = h.seed.toVar() as N, made = h.made.toVar() as N, sub = h.sub.toVar() as N, way = runs.toVar() as N;
    // Slow blotches, a finger wide. Every sheet has its own, as if each had been through something else.
    const slow = grain(at.mul(SLOW).add(vec3(17, 31, 53).mul(seed))).mul(drawable(dx, dy, vec3(SLOW))).toVar() as N;
    const g: Given = { at, dx, dy, along: h.along.toVar(), alongRun: h.alongRun.toVar(), edge: h.edge.toVar(), edgeRun: h.edgeRun.toVar(), gaze: h.gaze.toVar(), made, sub, way, seed, slow, pixel: max(dx.length(), dy.length()).toVar(), under: underneath.element(int(made.add(0.5))).xyz.toVar() };
    const t: Taken = { color: h.color.toVar(), rough: h.rough.toVar(), metal: h.metal.toVar(), open: h.open.toVar(), sun: float(1).toVar(), slope: vec2(0).toVar(), back: vec2(0).toVar(), spread: float(0).toVar(), brush: float(0).toVar() };
    const rivet = is(sub, STUD).toVar() as N, hide = max(is(made, LEATHER).mul(rivet.oneMinus()), is(sub, STRAP)).toVar() as N, stone = is(made, DIAMOND).mul(is(sub, PLATE)).toVar() as N;
    If(hide.greaterThan(0.5), () => leather(g, t)).ElseIf(stone.greaterThan(0.5), () => gem(g, t)).ElseIf(rivet.greaterThan(0.5), () => stud(g, t)).Else(() => metals(g, t));
    return mat4(vec4(t.color.clamp(0.003, MOST), t.rough), vec4(t.metal, t.open, t.sun, t.spread), vec4(t.slope, t.back), vec4(t.brush, 0, 0, 0));
  })().toVar() as N, a = all.element(int(0)) as N, b = all.element(int(1)) as N, c = all.element(int(2)) as N;
  return { color: a.xyz.div(FACTORY), rough: a.w, metal: b.x, open: b.y, sun: b.z, spread: b.w, slope: c.xy, back: c.zw, brush: all.element(int(3)).x, brushRun: vec2(dot(runs, h.dx), dot(runs, h.dy)) };
}
/** Adds a relief that rises by `rise` along the three axes. */
const lean = (g: Given, t: Taken, rise: N): void => { t.slope.addAssign(vec2(dot(rise, g.dx), dot(rise, g.dy))); };
/** Slopes of this size are lost by as much as `seen` lacks to 1. The square of the roughness widens by twice their square. */
const lose = (t: Taken, size: number, seen: N): void => { t.spread.addAssign(seen.mul(seen).oneMinus().mul(2 * size * size)); };

/** Iron, gold, and the bright setting around the stones. */
function metals(g: Given, t: Taken): void {
  const { at, dx, dy, edge, edgeRun, along, alongRun, slow, way, pixel, under } = g, iron = is(g.made, IRON).toVar() as N, gold = is(g.made, GOLD).toVar() as N, roll = is(g.sub, TRIM).toVar() as N, sheet = roll.oneMinus().toVar() as N;
  // The brush runs along the plate: a dozen cells for each metre that way and hundreds across.
  const hair = mix(vec3(430), vec3(14), way).toVar() as N, seeHair = drawable(dx, dy, hair).toVar() as N, streak = float(0).toVar() as N, much = mix(float(1), float(0.45), gold).toVar() as N;
  If(seeHair.greaterThan(0), () => { const n = grain(at.mul(hair).add(g.seed.mul(29))).toVar() as N; streak.assign(n.x.mul(seeHair)); lean(g, t, n.yzw.mul(mix(vec3(1), vec3(0.033), way)).mul(seeHair.mul(much).mul(0.045))); });
  lose(t, 0.028, seeHair); t.brush.assign(mix(float(0.75), float(0.35), gold));

  // Each blow of the hammer leaves a shallow bowl, and where two meet there is a soft ridge, which is rubbed bright.
  const ridge = float(0).toVar() as N, blows = iron.mul(roll.mul(-0.75).add(1)).toVar() as N, seeBlow = drawable(dx, dy, vec3(BLOWS * 1.7)).toVar() as N;
  If(blows.mul(seeBlow).greaterThan(0), () => {
    const c = cut(askew(at.mul(BLOWS)).add(slow.yzw.mul(0.24)).add(g.seed.mul(7)).toVar()), hit = hash33(c.id).x.mul(0.8).add(0.45) as N;
    lean(g, t, upright(c.to).mul(hit.mul(blows).mul(seeBlow).mul(0.16))); ridge.assign(smoothstep(0.17, 0.02, c.rim).mul(blows).mul(seeBlow));
  });
  lose(t, 0.05, max(seeBlow, blows.oneMinus()));
  // Thin gold is never quite flat.
  lean(g, t, slow.yzw.mul(gold.mul(sheet).mul(0.034)));

  // Dirt lies at the foot of the rolled edge and wherever one plate goes under another. The top of the roll is what everything rubs against.
  const foot = smoothstep(0.0135, 0.005, edge).mul(sheet).mul(clamp(float(0.012).div(pixel.max(1e-6)), 0, 1)).toVar() as N, crest = smoothstep(0.86, 1, t.open).mul(roll).toVar() as N, covered = smoothstep(0.86, 0.4, t.open).toVar() as N, dirt = clamp(foot.mul(slow.x.mul(0.6).add(0.5)).add(covered.mul(0.85)), 0, 1).toVar() as N;
  const bare = t.color.toVar() as N;
  // Rust stays in corners. On broad faces fade the dark flecks with the brush marks so a distant suit still reads as steel.
  const brown = smoothstep(-0.22, 0.4, slow.x.mul(0.8).add(slow.z.mul(0.13)).add(foot.mul(0.34)).add(covered.mul(0.7)).sub(ridge.mul(0.3)).sub(crest.mul(0.95)).add(streak.mul(0.24)).sub(0.02)).mul(iron).mul(mix(seeHair.mul(0.45).add(0.22), float(0.88), max(foot, covered))).toVar() as N;
  // Gold worn through to the bronze, first along the rims.
  const thin = smoothstep(0.14, 0.62, slow.x.mul(0.62).add(crest.mul(0.36)).add(streak.mul(0.14)).add(foot.mul(0.06))).mul(gold).mul(0.72).toVar() as N;
  const gone = max(brown, thin).toVar() as N;
  t.color.assign(mix(bare, under, gone).mul(streak.mul(0.15).add(1)).mul(slow.y.mul(0.05).add(1)).mul(crest.mul(0.07).add(1)));
  t.rough.addAssign(brown.mul(0.12).add(thin.mul(0.07)).sub(crest.mul(0.04)).sub(ridge.mul(0.03)).add(slow.z.mul(0.035)).add(streak.mul(0.05)).add(seeHair.oneMinus().mul(0.03)));
  t.metal.subAssign(brown.mul(0.16).add(thin.mul(0.04)));

  // Single cuts, straight and short. One thinner than a point of the screen is drawn as wide as one and as much weaker.
  const wide = 0.0125, long = 0.046, up = dot(at, way) as N, upRun = vec2(dot(way, dx), dot(way, dy)) as N, s = vec2(along, up).div(vec2(wide, long)).toVar() as N, r = hash33(vec3(floor(s).add(4096), g.seed.mul(512).add(0.5))).toVar() as N, f =fract(s).sub(0.5).mul(vec2(wide, long)).toVar() as N;
  const slant = r.x.sub(0.5).mul(0.34).toVar() as N, l = f.y.sub(r.z.sub(0.5).mul(0.3 * long)).toVar() as N, run = alongRun.sub(upRun.mul(slant)).toVar() as N, d = f.x.sub(fract(r.x.mul(17.3)).sub(0.5).mul(0.3 * wide)).sub(l.mul(slant)).toVar() as N;
  const thick = fract(r.y.mul(9.7)).mul(0.00016).add(0.00014) as N, drawn = max(thick, run.length().mul(0.62)).toVar() as N, on = smoothstep(1, 0.25, d.abs().div(drawn)).mul(smoothstep(1, 0.5, l.abs().div(r.y.mul(0.2).add(0.1).mul(long)))).mul(smoothstep(0.35, 0.55, fract(r.z.mul(5.1)))).mul(thick.div(drawn)).mul(sheet).toVar() as N;
  t.slope.addAssign(run.mul(d.div(drawn).clamp(-1, 1).mul(on).mul(0.17))); t.color.assign(mix(t.color, bare.mul(1.12), on.mul(0.7)));

  // The border of gold: two lines, and a row of beads between them that comes out even round every ring.
  If(gold.mul(sheet).greaterThan(0.5).and(edge.lessThan(0.021)).and(pixel.lessThan(0.004)), () => {
    const off = edge.sub(0.0138).toVar() as N, point = edgeRun.length().toVar() as N, rule = (c: number): N => {
      const w = 0.00065, own = max(point.mul(0.6), w).toVar() as N, x = off.sub(c).div(own).toVar() as N, k = exp(x.mul(x).negate()).mul(float(w).div(own)).toVar() as N; t.slope.addAssign(edgeRun.mul(x.mul(k).mul(0.5))); return k;
    };
    const lines = rule(-0.0031).add(rule(0.0031)).toVar() as N, q = vec2(fract(along.div(STITCH / 2)).sub(0.5).mul(STITCH / 2), off).toVar() as N, seen = smoothstep(0.0021, 0.0008, pixel).toVar() as N, bead = smoothstep(0.00165, 0.00105, q.length()).mul(seen).toVar() as N;
    t.slope.subAssign(alongRun.mul(q.x).add(edgeRun.mul(q.y)).mul(bead.mul(330)));
    const deep = max(lines, smoothstep(0.0031, 0.0024, off.abs()).mul(bead.oneMinus()).mul(seen).mul(0.55)).clamp(0, 1).toVar() as N; t.color.mulAssign(mix(vec3(1), vec3(...GRIME), deep.mul(0.75))); t.rough.addAssign(deep.mul(0.1)); t.sun.mulAssign(deep.mul(-0.3).add(1)); lose(t, 0.1, max(seen, smoothstep(0.0036, 0.006, off.abs())));
  });

  // Rust, where water stands: a few freckles at the foot of a roll, no more than that.
  const rust = smoothstep(0.42, 0.85, foot.mul(0.55).add(covered.mul(0.2)).add(slow.w.mul(0.42)).add(streak.mul(0.2))).mul(iron).mul(0.55).toVar() as N;
  t.color.assign(mix(t.color.mul(mix(vec3(1), vec3(...GRIME), dirt.mul(0.72))), vec3(0.135, 0.066, 0.034), rust));
  // A sharper mirror than this would be a white spot in the sun and nothing else.
  t.rough.assign(t.rough.add(dirt.mul(0.15)).add(rust.mul(0.22)).max(0.28)); t.metal.mulAssign(dirt.mul(-0.3).add(1).mul(rust.mul(-0.6).add(1))); t.open.mulAssign(foot.mul(-0.28).add(1)); t.brush.mulAssign(dirt.mul(-0.6).add(1));
}

/** A rivet or a buckle: rubbed on top, with dirt round its foot. Six or ten sides hold no more than that. */
function stud(g: Given, t: Taken): void {
  const round = smoothstep(0.97, 0.8, t.open).toVar() as N; lean(g, t, g.slow.yzw.mul(0.02));
  t.color.mulAssign(mix(vec3(1), vec3(...GRIME), round.mul(0.62)).mul(g.slow.x.mul(0.1).add(1))); t.rough.addAssign(round.mul(0.14).add(g.slow.z.mul(0.04))); t.metal.mulAssign(round.mul(-0.2).add(1)); t.open.assign(mix(t.open, float(0.62), round));
}

/** Hide: the plates of a leather suit, and the straps of all others. */
function leather(g: Given, t: Taken): void {
  const { at, dx, dy, edge, edgeRun, along, alongRun, slow, way, pixel } = g, own = is(g.made, LEATHER).toVar() as N, sheet = is(g.sub, PLATE).toVar() as N, roll = is(g.sub, TRIM).toVar() as N, belt = is(g.sub, STRAP).toVar() as N;
  // The fine net of its grain, and creases across the way it bends. Both are gone long before their cells are as small as a point.
  const NET = 410, folds = mix(vec3(30), vec3(105), way).toVar() as N, seeNet = drawable(dx, dy, vec3(NET)).toVar() as N, seeFold = drawable(dx, dy, folds.mul(1.5)).toVar() as N, deep = float(0).toVar() as N, pebble = float(0).toVar() as N, fold = float(0).toVar() as N;
  If(seeNet.greaterThan(0), () => { const n = grain(at.mul(NET).add(2.2)).toVar() as N, k = line(n.x, 34).toVar() as N; deep.assign(k.sub(0.43).mul(seeNet)); pebble.assign(n.x.mul(seeNet)); lean(g, t, n.yzw.mul(lineRise(n.x, k, 34).mul(-0.026).add(0.02).mul(seeNet))); });
  If(seeFold.greaterThan(0), () => { const n = grain(at.mul(folds).add(g.seed.mul(41))).toVar() as N, k = line(n.x, 15).toVar() as N; fold.assign(k.sub(0.5).mul(seeFold)); lean(g, t, n.yzw.mul(folds.div(105)).mul(lineRise(n.x, k, 15).mul(seeFold).mul(-0.034))); });
  lose(t, 0.05, seeNet); lose(t, 0.035, seeFold);

  // A suit of hide is made of straps, each a hand's breadth lower and over the one before. `off`: metres past the cut end of the one above, below 0 on that one.
  const down = vec3(way.x.mul(sign(at.x)), way.y.negate(), way.z).toVar() as N, fall = vec2(dot(down, dx), dot(down, dy)).toVar() as N, step1 = fall.length().toVar() as N, m = fract(dot(at, down).div(LAYER.wide).add(slow.x.mul(0.035)).add(g.seed)).mul(LAYER.wide).toVar() as N, off = select(m.lessThan(LAYER.wide / 2), m, m.sub(LAYER.wide)).toVar() as N;
  const layered = own.mul(sheet).mul(smoothstep(0.018, 0.009, step1)).toVar() as N, soft = max(step1.mul(0.7), 0.0003).toVar() as N, past = clamp(off.div(soft).mul(0.5).add(0.5), 0, 1).toVar() as N;
  const reach = max(step1, 0.0042).toVar() as N, shade = exp(off.max(0).div(reach).negate()).mul(past).mul(float(0.0042).div(reach)).mul(layered).toVar() as N, round = max(step1, 0.002).toVar() as N, lip = smoothstep(-1, 0, off.div(round)).mul(past.oneMinus()).mul(float(0.002).div(round)).mul(layered).toVar() as N;
  t.slope.addAssign(fall.mul(layered.mul(LAYER.thick / LAYER.wide).sub(lip.mul(LAYER.lip))));

  // One thread runs beside every end: of a strap of the suit, of the plate, and of a belt. Between two stitches it dives, and the hide is drawn in.
  const inner = layered.mul(step(0.0135, edge)).toVar() as N, d = select(inner.greaterThan(0.5), off.add(0.0062), edge.sub(mix(float(0.0098), float(0.0035), belt))).toVar() as N, dRun = select(inner.greaterThan(0.5), fall, edgeRun).toVar() as N;
  const seen = smoothstep(0.0024, 0.0009, max(alongRun.length(), dRun.length())).mul(roll.oneMinus()).toVar() as N, thread = float(0).toVar() as N, groove = float(0).toVar() as N;
  If(seen.greaterThan(0), () => {
    const s = fract(along.div(STITCH)).sub(0.5).mul(STITCH).toVar() as N, beside = within(d.abs(), 0.00058, dRun.length()).toVar() as N;
    thread.assign(beside.mul(within(s.abs(), 0.0021, alongRun.length())).mul(seen)); groove.assign(within(d.abs(), 0.00115, dRun.length()).mul(seen).mul(thread.oneMinus()));
    t.slope.subAssign(dRun.mul(d.mul(700)).add(alongRun.mul(s.mul(110))).mul(thread)); t.slope.addAssign(dRun.mul(d.mul(190).mul(groove)));
  });

  // The rims of the suit are wound with a lace, on a slant.
  const wound = own.mul(roll).mul(smoothstep(0.005, 0.0022, pixel)).toVar() as N, laceRun = alongRun.add(edgeRun.mul(0.55)).toVar() as N, z = fract(along.add(edge.mul(0.55)).div(STITCH * 2)).sub(0.5).mul(STITCH * 2).toVar() as N, lace = within(z.abs(), 0.0033, laceRun.length()).mul(wound).toVar() as N, beside = smoothstep(0.0058, 0.0034, z.abs()).mul(lace.oneMinus()).mul(wound).toVar() as N;
  t.slope.subAssign(laceRun.mul(z.mul(150).mul(lace)));
  // From afar the lace and the gaps between its turns run together. What is left of them is their mean, or the rim would grow darker with every step back.
  const blur = own.mul(roll).sub(wound).toVar() as N; lace.addAssign(blur.mul(0.5)); beside.addAssign(blur.mul(0.26));

  // Dye goes first where hide is rubbed: on cut ends, along the edges, and in blotches. What is below is paler and dry. Wax and hands darken the rest.
  const near = smoothstep(0.014, 0.004, edge).mul(max(sheet, belt)) as N, covered = smoothstep(0.86, 0.4, t.open).toVar() as N;
  const scuff = smoothstep(0.12, 0.78, slow.x.mul(0.62).add(pebble.mul(0.3)).add(lip.mul(0.62)).add(near.mul(0.2)).add(lace.mul(0.22)).sub(covered.mul(0.6)).add(0.06)).mul(deep.mul(-0.5).add(1)).toVar() as N, raw = vec3(...UNDER.leather).mul(mix(float(0.62), float(1), own)).toVar() as N;
  // Thread and raw spots make a belt of the suit a little paler. From afar only that is left of them.
  const dyed = t.color.mul(slow.y.mul(0.16).sub(deep.mul(0.34)).sub(fold.mul(0.2)).add(own.mul(belt).mul(seen.oneMinus()).mul(0.09)).add(1)) as N;
  t.color.assign(mix(mix(dyed, raw, scuff.mul(0.6)), raw.mul(0.66), lace.mul(0.7)));
  t.color.assign(mix(t.color.mul(max(max(groove.mul(0.55), beside.mul(0.5)), max(shade.mul(0.62), covered.mul(0.45))).oneMinus()), vec3(...THREAD).mul(slow.x.mul(0.12).add(1)), thread.mul(0.9)));
  t.rough.assign(t.rough.add(deep.mul(0.15)).add(scuff.mul(0.14)).sub(smoothstep(0, 0.5, slow.z).mul(0.07)).add(thread.mul(0.25)).add(seeNet.oneMinus().mul(0.03)).add(covered.mul(0.1)));
  t.open.mulAssign(max(shade.mul(0.6), max(groove.mul(0.4), beside.mul(0.35))).oneMinus()); t.sun.assign(max(shade.mul(0.62), max(groove.mul(0.4), max(beside.mul(0.35), deep.max(0).mul(0.3)))).oneMinus());
}

/** Cut stone, cold and clear. A face is as flat as the mesh allows, and one looks through it on others that lie behind. */
function gem(g: Given, t: Taken): void {
  const { at, dx, dy, edge, slow, pixel, under, gaze } = g, seen = drawable(dx, dy, vec3(FACES * 1.35)).toVar() as N, c = cut(askew(at.mul(FACES)).add(slow.yzw.mul(0.1)).add(g.seed.mul(3)).toVar()), r = hash33(c.id).toVar() as N, to = upright(c.to).div(FACES).toVar() as N;
  // How many points of the screen it is back to the middle of the face. There the skin of the plate looks the way the whole face does.
  const e = dot(dx, dx).toVar() as N, f = dot(dx, dy).toVar() as N, k = dot(dy, dy).toVar() as N, p = dot(to, dx).toVar() as N, q = dot(to, dy).toVar() as N;
  t.back.assign(vec2(k.mul(p).sub(f.mul(q)), e.mul(q).sub(f.mul(p))).div(e.mul(k).sub(f.mul(f)).max(1e-20)).mul(seen.mul(0.92)));
  lean(g, t, r.sub(0.5).mul(seen.mul(0.52)).add(slow.yzw.mul(0.007))); lose(t, 0.13, seen);

  // The look goes on into the stone, bent toward the straight way in, and meets the faces of the far side. Each of those hands on the light from somewhere else.
  const inner = cut(askew(at.sub(gaze.mul(0.0085)).yzx.mul(BEHIND)).add(9.3).toVar()), own = hash33(inner.id).toVar() as N, seeInner = drawable(dx, dy, vec3(BEHIND * 1.3)).toVar() as N;
  const turned = dot(gaze, own.sub(0.5).mul(2.2)).mul(0.5) as N, soft = smoothstep(0, max(pixel.mul(BEHIND), 0.05), inner.rim) as N, lights = mix(float(0.52), smoothstep(0.08, 0.95, own.x.mul(0.8).add(0.12).add(turned)), soft.mul(seeInner)).toVar() as N;
  // A long way through the stone takes the red out first and leaves a colder, deeper blue.
  const face = r.y.sub(0.5).mul(0.3).mul(seen).add(1) as N, body = mix(under, vec3(...ICE), lights.mul(0.86).add(0.07)).mul(face).mul(mix(vec3(1), vec3(0.8, 0.93, 1), dot(gaze, gaze).clamp(0, 1).mul(0.6))) as N;

  // Where two faces meet the edge is worn to a line that is always a little brighter. Along the rim of the plate it has splintered.
  const width = 0.00075, drawn = max(pixel.mul(0.6), width).toVar() as N, arris = smoothstep(1.4, 0.35, c.rim.div(FACES).div(drawn)).mul(float(width).div(drawn)).toVar() as N, chip = smoothstep(0.012, 0.004, edge).mul(smoothstep(0.05, 0.4, slow.x.add(r.z.sub(0.5).mul(0.5)))).toVar() as N;
  t.color.assign(mix(body, vec3(...ARRIS), max(arris.mul(0.6), chip.mul(0.4))).mul(smoothstep(0.86, 0.4, t.open).mul(-0.35).add(1)));
  t.rough.addAssign(r.z.mul(0.05).add(arris.mul(0.08)).add(chip.mul(0.14)).add(slow.z.mul(0.02))); t.open.assign(t.open.max(0.6));
}
