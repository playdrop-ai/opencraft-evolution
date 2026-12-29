/**
 * What a fire burns on: the four logs of a campfire over a bed of embers, and the iron bowl of a brazier.
 *
 * The models are plain boxes. Within them the logs are round, felled with an axe at both ends and eaten away where the fire has been at them; the bowl has a
 * belly, a rolled lip and a waisted foot (`carve.ts`). Nothing of a fire is painted on. Wood goes from bark over brown to black by how far it is from the fire,
 * black wood cracks into small blocks as real charcoal does, and only the cracks near the fire are hot. Light of the flame falls on what faces it. When the fire
 * is out the same cracks, ash and burnt places are still there, only cold.
 *
 * Each of the two is a function of its own (`sheet.ts`). All measures are sixteenths of a block.
 */
import { Break, Fn, If, Loop, abs, atan, clamp, cos, dot, exp, float, floor, fract, hash33, int, ivec3, length, max, min, mix, mod, normalize, select, sign, sin, smoothstep, sqrt, step, vec2, vec3, vec4, type N } from "../tsl";
import { soot } from "../flame";
import { MISSED, housed, slab, square, tracer } from "./carve";
import type { Dress, Where } from "./motifs";
import { hills } from "./shape";
import { BARK, BARK_FLAT, COAL, IRON, ask, fixture, type Sheet } from "./sheet";

/** Light of burning wood on what stands around it, as the lamps of the style have it. */
const WARM = [1, 0.6, 0.22] as const;
/** Bark in the photo, on average. */
const PHOTO = [0.13, 0.11, 0.086] as const;
/** Bark untouched by fire, and bark that has only just been scorched. */
const FRESH = [1.12, 1.04, 0.96] as const, SCORCHED = [0.44, 0.27, 0.18] as const;

/** The light of a flame wavers with it. */
const waver = (t: N, one: N): N => sin(t.mul(6.7).add(one.mul(19))).mul(0.07).add(sin(t.mul(11.3).add(one.mul(41))).mul(0.045)).add(1);

// ---- embers

/** Broken coals in two layers, each a squared lump turned its own way. Returns how high it is here, 0 to 1, a number of its own, and how the surface leans. */
const coalAt: N = Fn(([g, s]: [N, N]) => {
  const best = vec4(0).toVar();
  for (const [size, c, n, top, salt] of [[1.5, 0.96, 0.28, 1, 3], [1.14, 0.6, -0.8, 0.78, 11]] as const) {
    const q = vec2(g.x.mul(c).sub(g.y.mul(n)), g.x.mul(n).add(g.y.mul(c))).div(size).add(s.mul(7.3)).toVar(), i = floor(q).toVar(), r = hash33(ivec3(vec3(i.x, i.y, salt).add(4096.5))).toVar();
    const e = q.sub(i).sub(0.5).sub(r.xy.sub(0.5).mul(0.2)).toVar(), a = r.z.mul(6.283).toVar(), v = vec2(e.x.mul(cos(a)).sub(e.y.mul(sin(a))), e.x.mul(sin(a)).add(e.y.mul(cos(a)))).div(r.x.mul(0.1).add(0.38)).toVar();
    const k = sqrt(length(v.mul(v))).toVar(), h = sqrt(max(k.mul(k).mul(k).oneMinus(), 0)).mul(r.y.mul(0.3).add(0.7)).mul(top).toVar();
    If(h.greaterThan(best.x), () => { const lean = e.mul(k.mul(k)).mul(3).toVar(); best.assign(vec4(h, fract(r.x.mul(7.31).add(r.y)), lean.x.mul(c).add(lean.y.mul(n)), lean.y.mul(c).sub(lean.x.mul(n)))); });
  }
  return best;
}).setLayout({ name: "hearthCoal", type: "vec4", inputs: [{ name: "g", type: "vec2" }, { name: "s", type: "vec2" }] });
/** Follows the eye down between the coals. `slope`: how far it goes aside until it is as deep as they are high. */
const bedAt: N = Fn(([g, slope, s]: [N, N, N]) => {
  const k = float(0).toVar(), c = coalAt(g, s).toVar();
  Loop({ start: int(0), end: int(5), name: "b" }, () => { If(c.x.greaterThanEqual(k.oneMinus()), () => { Break(); }); k.addAssign(0.2); c.assign(coalAt(g.add(slope.mul(k)), s)); });
  return c;
}).setLayout({ name: "hearthBed", type: "vec4", inputs: [{ name: "g", type: "vec2" }, { name: "slope", type: "vec2" }, { name: "s", type: "vec2" }] });

/** Paints a bed of coals. `g`: place on it, `slope` as above, `k` as in `Given`. Returns how the surface leans. */
function embers(d: Sheet, g: N, slope: N, one: N, k: N): N {
  const c = bedAt(g, slope, one.xy).toVar(), h = c.x.toVar(), id = c.y.toVar(), breath = sin(k.y.mul(id.mul(0.8).add(0.7)).add(id.mul(19))).mul(0.15).add(0.85).toVar();
  // Fire sits in the gaps, where the coals keep each other hot. A few glow through at their edges. Ash lies on what sticks out, and coal that has gone cold is black.
  const gap = smoothstep(0.68, 0.1, h).toVar(), live = smoothstep(0.6, 0.92, id).toVar(), ash = smoothstep(0.45, 0.82, h).mul(smoothstep(0.2, 0.62, fract(id.mul(5.7)))).mul(live.mul(-0.55).add(1)).toVar();
  const color = mix(vec3(0.022, 0.02, 0.02), vec3(0.21, 0.2, 0.19), ash.mul(0.8)).toVar(), heat = gap.mul(0.72).add(live.mul(smoothstep(1, 0.5, h)).mul(0.5)).mul(breath).add(0.08).toVar();
  d.over.assign(vec4(color, 1)); d.under.assign(COAL); d.open.assign(smoothstep(0, 0.75, h).mul(0.7).add(0.3));
  d.glow.assign(soot(heat).mul(4.6).mul(k.w).add(color.mul(vec3(...WARM)).mul(5).mul(waver(k.y, one.z)).mul(sqrt(k.w))).mul(k.z));
  return c.zw;
}

// ---- wood

/**
 * A log in its own directions: x along it, y toward the fire, z up. `s`: three numbers of its own, and 1 when it is one of the upper two.
 * It waves a little, is thinner where it has burnt, on the side of the fire most, and both ends are two cuts of an axe.
 */
const log: N = tracer("hearthLog", (p, s) => {
  const far = abs(p.x).toVar(), bite = smoothstep(5, 0.6, far).mul(sin(p.x.mul(1.7).add(s.x.mul(6.3))).mul(0.1).add(0.44)).toVar();
  const half = float(1.9).sub(sin(p.x.mul(0.83).add(s.y.mul(6.3))).mul(0.05)).sub(sin(p.x.mul(2.1).add(p.y.mul(0.8)).add(s.z.mul(9))).mul(0.03)).sub(bite).toVar();
  const round = square(p.yz.sub(vec2(bite.mul(-0.9), bite.mul(s.w.mul(1.1).sub(0.6)))), half, half.mul(0.64)).toVar();
  const a = s.x.mul(6.283).add(sign(p.x).mul(1.9)).toVar(), w = p.y.mul(cos(a)).add(p.z.mul(sin(a))).toVar();
  const cut = max(far.sub(7.92).add(max(w.add(0.4), 0).mul(0.4)), far.sub(7.7).add(max(w.negate().sub(0.8), 0).mul(0.8))).mul(0.86).toVar();
  return max(max(round, cut), round.add(cut).mul(0.7071).add(0.16));
}, 12);

/**
 * Cracks of bark and of charcoal: long ones with the grain, and short ones across it that do not line up from strip to strip. On a cut end the long ones run to the middle.
 * `p`: place in the log, w 1 on an end. Returns how far off the next crack is, a number for each piece between them, and how its edges fall off around the log and along it.
 */
const grain: N = Fn(([p, s]: [N, N]) => {
  const k = atan(p.z, p.y).div(2 * Math.PI).add(0.5).mul(15).add(sin(p.x.mul(1.1).add(s.x.mul(6.3))).mul(0.36).add(sin(p.x.mul(2.7).add(s.y.mul(9))).mul(0.16)).mul(p.w.oneMinus())).toVar(), i = mod(floor(k), 15).toVar(), f = fract(k).toVar(), salt = s.z.mul(997).add(s.w.mul(31)).toVar();
  const h = hash33(ivec3(vec3(i, 0, salt).add(4096.5))).toVar(), m = p.x.mul(h.y.mul(0.3).add(0.6)).add(h.x.mul(7)).add(sin(f.mul(3)).mul(0.16)).toVar(), j = floor(m).toVar(), g = fract(m).toVar(), e = hash33(ivec3(vec3(i, j.add(64), salt).add(4096.5))).toVar();
  const across = min(f, f.oneMinus()).mul(length(p.yz)).mul(0.419).toVar(), along = min(g, g.oneMinus()).mul(1.32).add(step(0.74, e.x).mul(2)).add(p.w.mul(9)).toVar();
  const rag = sin(dot(p.xyz, vec3(5.1, 6.3, 4.7))).mul(sin(dot(p.xyz, vec3(-3.7, 4.9, 7.1)))).mul(0.045);
  return vec4(max(min(across, along).add(rag), 0), e.y, smoothstep(0.27, 0.03, across).mul(sign(f.sub(0.5))), smoothstep(0.27, 0.03, along).mul(sign(g.sub(0.5))));
}).setLayout({ name: "hearthGrain", type: "vec4", inputs: [{ name: "p", type: "vec4" }, { name: "s", type: "vec4" }] });

/** The last four numbers it returns: how scorched the bark is and how light, how rough the place is, and the share of that. */
const wood: N = fixture("hearthWood", ({ part: part0, face, own: own0, look: look0, f, k }, d) => {
  // Out of the world into the directions of the block, and back.
  const c = select(f.equal(int(0)), float(1), select(f.equal(int(1)), float(-1), float(0))).toVar(), r = select(f.equal(int(2)), float(1), select(f.equal(int(3)), float(-1), float(0))).toVar();
  const turn = (v: N): N => vec3(v.x.mul(c).add(v.z.mul(r)), v.y, v.z.mul(c).sub(v.x.mul(r))), back = (v: N): N => vec3(v.x.mul(c).sub(v.z.mul(r)), v.y, v.z.mul(c).add(v.x.mul(r)));
  const { part, own } = housed(part0, face, own0), at = turn(part.mul(16).sub(8)).add(8).toVar(), n = turn(face).toVar(), go = turn(look0).toVar(), px = k.x.toVar(), t = k.y.toVar();
  const flank = abs(n.x).greaterThan(0.5).toVar(), bed = at.y.lessThan(2.05).and(n.y.greaterThan(0.5).or(flank.and(abs(at.x.sub(8)).lessThan(2.05)))).toVar();
  const high = at.y.greaterThan(4.01).or(at.y.greaterThan(3.99).and(n.y.lessThan(-0.5))).toVar(), up = float(high).toVar();
  // Into the directions of the log at hand, with the fire on its y side.
  const beside = select(high, at.x, at.z).toVar(), side = select(beside.lessThan(8), float(1), float(-1)).toVar(), foot = up.mul(4).add(2).toVar();
  const s = vec4(hash33(ivec3(own.add(vec3(up.mul(17), 0, side.mul(31))).add(4096.5))), up).toVar(), from = vec3(select(high, at.z, at.x).sub(8), beside.sub(8).mul(side).add(4), at.y.sub(foot)).toVar(), way = vec3(select(high, go.z, go.x), select(high, go.x, go.z).mul(side), go.y).toVar();
  const met = vec4(0, 1, 0, 0).toVar(), spot = select(flank, at.zy, at.xz).toVar(), slope = select(flank, go.zy, go.xz).div(max(abs(n.dot(go)), 0.2)).toVar(), gap = float(0).toVar();
  If(bed.not(), () => {
    met.assign(log(from, way, s));
    // The two sides of the embers that lie against the lower logs are left out of the mesh, for the plain boxes cover them. A burnt log is thinner than its box: what
    // passes it on the side of the fire meets the embers there.
    const reach = float(2).sub(from.y).div(max(way.y, 1e-3)).toVar(), there = from.add(way.mul(reach)).toVar();
    If(met.w.greaterThan(MISSED).and(high.not()).and(way.y.greaterThan(1e-3)).and(reach.greaterThan(-0.01)).and(abs(there.x).lessThan(2)).and(abs(there.z.add(1)).lessThan(1)), () => { gap.assign(1); spot.assign(vec2(there.x.add(8), there.z.add(2))); slope.assign(way.xz.div(max(way.y, 0.2))); });
  });
  If(bed.or(gap.greaterThan(0.5)), () => {
    const lean = embers(d, spot, slope.mul(0.85), hash33(ivec3(own.add(4096.5))).toVar(), k).toVar();
    d.lean.assign(back(select(gap.greaterThan(0.5), vec3(lean.x, lean.y, side.negate()), select(flank, vec3(0, lean.y, lean.x), vec3(lean.x, 0, lean.y)))).sub(face.mul(gap.mul(0.96)))); d.more.assign(vec4(0, 1, 0.88, 1));
  }).Else(() => {
    const p = from.add(way.mul(min(met.w, 6))).toVar(), N0 = met.xyz.toVar(), y = p.z.add(foot).toVar(), end = smoothstep(0.42, 0.72, abs(N0.x)).toVar(); d.hole.assign(select(met.w.greaterThan(MISSED), float(1), float(0)));
    const g = grain(vec4(p, end), s).toVar(), slow = hills(p.mul(vec3(0.5, 0.62, 0.62)).add(s.xyz.mul(37)).add(64)).w.toVar(), quick = hills(p.mul(vec3(1.3, 2.1, 2.1)).add(s.zxy.mul(53)).add(64)).w.toVar(), near = smoothstep(1.1, 0.3, px).toVar();

    // How far it is to the fire decides what has become of the wood.
    const off = length(vec2(p.x, p.y.sub(4))).sub(N0.y.mul(0.45)).add(slow.sub(0.5).mul(2.6)).toVar(), brown = max(smoothstep(8, 5.2, off), end.mul(0.8)).toVar(), black = max(smoothstep(6, 4.3, off), end.mul(smoothstep(0.22, 0.62, quick.mul(0.5).add(slow.mul(0.5))).mul(0.55).add(0.4))).toVar(), hot = smoothstep(6, 3, off).toVar();
    const crack = smoothstep(max(px.mul(0.7), 0.05).add(0.09), 0.015, g.x).mul(near).toVar(), rings = sin(length(p.yz).mul(8.6).add(slow.mul(5))).mul(0.5).add(0.5).mul(near), shade = g.y.mul(0.34).add(0.83).mul(crack.mul(-0.62).add(1)).toVar();
    d.under.assign(select(abs(n.y).lessThan(0.5).or(f.lessThan(int(2)).equal(high.not())), float(BARK), float(BARK_FLAT)));
    // Ash settles on what looks up and never in a crack.
    const ash = smoothstep(0.3, 0.86, N0.z).mul(smoothstep(0.36, 0.66, quick)).mul(black).mul(crack.oneMinus()).mul(end.oneMinus()).toVar();
    const heart = vec3(0.2, 0.118, 0.06).mul(rings.mul(0.45).add(0.68)), coal = mix(vec3(0.021, 0.0195, 0.019).mul(g.y.mul(0.9).add(0.6)), vec3(0.17, 0.162, 0.155), ash.mul(0.8)).mul(crack.mul(-0.7).add(1));
    d.over.assign(vec4(mix(heart, coal, black), max(black, end))); d.more.assign(vec4(brown, shade, mix(float(0.7), float(0.94), ash), black));

    // The small blocks of charcoal are rounded, and so are the plates of the bark.
    const around = vec3(0, N0.z.negate(), N0.y), look = normalize(N0.add(around.mul(g.z).add(vec3(g.w.mul(end.oneMinus()), 0, 0)).mul(near).mul(0.55)).add(vec3(0, quick.sub(0.5), slow.sub(0.5)).mul(0.3))).toVar();
    d.lean.assign(back(select(high, vec3(look.y.mul(side), look.z, look.x), vec3(look.x, look.z, look.y.mul(side)))).sub(face.mul(0.96)));
    // Shade at the foot, in the cracks, and where an upper log lies across a lower one.
    const under = up.oneMinus().mul(smoothstep(3.3, 1.6, abs(abs(p.x).sub(4)))).mul(smoothstep(-0.2, 0.7, N0.z)).toVar();
    d.open.assign(smoothstep(-0.2, 2.2, y).mul(0.6).add(0.4).mul(under.mul(-0.6).add(1)).mul(crack.mul(-0.55).add(1)).mul(smoothstep(-1, 0.1, N0.z).mul(0.4).add(0.6)));

    // Light of the flame, from the part of it that is nearest. The lamp of the style already lights the tops of the lower logs from above.
    const to = vec3(p.x.negate(), float(4).sub(p.y), clamp(y.add(3), 4, 12).sub(y)).toVar(), far2 = dot(to, to).toVar(), faces = max(dot(look, to.div(sqrt(far2))).mul(0.9).add(0.1), 0);
    const skin = mix(vec3(...PHOTO).mul(mix(vec3(...FRESH), vec3(...SCORCHED), brown)).mul(shade), d.over.xyz, d.over.w), shone = float(19).div(far2.div(24).add(1)).mul(faces).mul(under.mul(-0.75).add(1)).mul(up.oneMinus().mul(smoothstep(0.5, 0.95, N0.z)).mul(-0.6).add(1)).mul(waver(t, fract(own.x.add(own.z).mul(0.37))));
    // Fire eats along the cracks. A crack narrower than a pixel is not drawn wider and as bright, but fainter by as much; whole stretches are dead, and others wake.
    const wide = max(px.mul(0.6), 0.07).toVar(), awake = smoothstep(0.36, 0.62, quick.mul(0.62).add(g.y.mul(0.38)).add(hot.mul(0.16)).add(sin(t.mul(0.9).add(g.y.mul(17))).mul(0.05))).mul(hot).mul(black).toVar();
    const line = smoothstep(wide.mul(1.7), wide.mul(0.3), g.x).mul(float(0.07).div(wide)), ember = soot(awake.mul(0.5).add(0.5)).mul(line.mul(6).add(exp(g.x.mul(-9)).mul(0.22))).mul(awake);
    // What the camera is given of a flame by day is more than the flame has. What it lights must not outshine the sun, so that goes only halfway.
    d.glow.assign(skin.mul(vec3(...WARM)).mul(shone).mul(sqrt(k.w)).add(ember.mul(k.w)).mul(k.z));
  });
  // Both sides of a wall with holes are drawn. The far one is nothing here: what one sees through a hole is the next log.
  If(n.dot(go).greaterThanEqual(0), () => { d.hole.assign(1); });
});

/** `f`: which of the four ways it was laid. */
export function campfire(w: Where, d: Dress, f: N, lit: N): void {
  const more = ask(wood, w, d, lit, f); d.tint.assign(mix(vec3(...FRESH), vec3(...SCORCHED), more.x).mul(more.y)); d.rough.assign(more.zw); d.metal.assign(vec2(0, 1));
}

// ---- iron

/** Half the width of the round belly of the bowl at a height. */
const belly = (y: N): N => sqrt(max(clamp(float(9.3).sub(y).div(2.35), 0, 1).pow(2).oneMinus(), 0)).mul(2.6).add(3.16);
/** Height of the band about the bowl that its rivets hold. */
const BAND = 9.75;
/** The brazier from its middle: a stepped foot, a waisted stem with a knop, a collar, the bowl with its band and its rolled lip. */
const iron: N = tracer("hearthIron", (p, _s) => {
  const y = p.y.toVar(), stem = y.sub(3.7).toVar(), across = (half: N | number, round: number): N => square(p.xz, half, round);
  const foot = min(slab(across(2.92, 0.8), y, 0, 0.62, 0.16), slab(across(2.35, 0.7), y, 0.4, 1.15, 0.2)), post = max(across(stem.mul(stem).mul(0.058).add(1.12), 0.55), y.sub(7.2)), knop = slab(across(1.86, 0.7), y, 3.15, 4.25, 0.42), collar = slab(across(2.7, 0.8), y, 6.35, 7.1, 0.24);
  const wall = across(belly(y).add(smoothstep(0.5, 0.42, abs(y.sub(BAND))).mul(0.12)), 1.3).toVar(), bowl = max(max(wall, float(7.02).sub(y)), y.sub(11.6)), hollow = max(across(5.12, 0.9), float(10.96).sub(y));
  const lip = length(vec2(across(5.54, 1.2), y.sub(11.55))).sub(0.42);
  return min(min(min(foot, post), min(knop, collar)), min(max(bowl, hollow.negate()), lip));
}, 18, 0.86);

/** The last four numbers it returns: how much of a metal the place is, how rough, and the share of both. */
const forged: N = fixture("hearthForged", ({ part: part0, face: n, own: own0, look: go, k }, d) => {
  const { part, own } = housed(part0, n, own0), from = part.mul(16).sub(vec3(8, 0, 8)).toVar(), px = k.x.toVar(), one = hash33(ivec3(own.add(4096.5))).toVar();
  const met = iron(from, go, vec4(0)).toVar(), p = from.add(go.mul(min(met.w, 26))).toVar(), N0 = met.xyz.toVar(), y = p.y.toVar(), off = max(abs(p.x), abs(p.z)).toVar();
  If(off.lessThan(5.06).and(y.lessThan(11.06)).and(y.greaterThan(10.6)).and(N0.y.greaterThan(0.6)), () => {
    const lean = embers(d, p.xz, go.xz.div(max(go.y.negate(), 0.2)).mul(0.9), one, k).toVar(); d.lean.assign(vec3(lean.x, 1, lean.y).sub(n.mul(0.96)));
    d.open.mulAssign(smoothstep(5.1, 3.9, off).mul(0.5).add(0.5)); d.more.assign(vec4(0, 0.88, 1, 1));
  }).Else(() => {
    const beat = hills(p.mul(0.72).add(one.mul(37)).add(64)).toVar(), fine = hills(p.mul(2.3).add(one.mul(71)).add(64)).w.toVar(), within = smoothstep(5.55, 5.3, off).mul(smoothstep(10.7, 10.95, y)).toVar(), lip = smoothstep(11.05, 11.4, y).toVar();
    // Rivets: heads in a row along the band.
    const sideways = abs(p.x).greaterThan(abs(p.z)).toVar(), run = select(sideways, p.z, p.x), spot = vec2(fract(run.div(2.1).add(0.5)).sub(0.5).mul(2.1), y.sub(BAND)).toVar(), r = length(spot).toVar(), near = smoothstep(0.5, 0.2, px).toVar(), head = smoothstep(0.31, 0.24, r).mul(near).mul(within.oneMinus()).mul(smoothstep(4.6, 5, off)).toVar();
    // Forged iron is black with scale. What hands and tongs rub is bare: the lip, the rivets, the corners of the foot. Heat has blued and browned the bowl under the lip, rust sits at the foot.
    const corner = smoothstep(0.6, 0.85, max(abs(N0.x), abs(N0.z)).oneMinus().add(abs(N0.y).mul(0.4))), bare = clamp(lip.mul(smoothstep(-0.5, 0.5, N0.y)).mul(smoothstep(0.24, 0.6, fine)).mul(within.mul(-0.7).add(1)).add(head.mul(0.8)).add(corner.mul(smoothstep(0.5, 0.72, fine)).mul(0.45)), 0, 1).toVar();
    const temper = smoothstep(8.8, 11.2, y.add(beat.w.sub(0.5).mul(1.4))).mul(within.oneMinus()), rust = smoothstep(2.4, 0, y).mul(smoothstep(0.42, 0.72, beat.w.mul(0.6).add(fine.mul(0.4)))).toVar();
    const color = vec3(0.135, 0.13, 0.126).mul(beat.w.mul(0.5).add(0.72)).toVar(); color.assign(mix(color, mix(vec3(0.19, 0.11, 0.058), vec3(0.085, 0.09, 0.135), smoothstep(10.2, 11.4, y)), temper.mul(0.55))); color.assign(mix(color, vec3(0.15, 0.066, 0.03), rust.mul(0.75)));
    color.assign(mix(color, vec3(0.034, 0.03, 0.028), within.mul(0.8))); color.assign(mix(color, vec3(0.42, 0.4, 0.375), bare.mul(0.8)));
    d.under.assign(IRON); d.over.assign(vec4(color, 0.88)); d.more.assign(vec4(mix(float(0.54), float(0.86), bare), mix(fine.mul(0.16).add(0.5), float(0.33), bare).add(rust.mul(0.25)), 1, 1));
    const dome = select(sideways, vec3(0, spot.y, spot.x), vec3(spot.x, spot.y, 0)).mul(3).mul(head), look = normalize(N0.sub(beat.xyz.mul(0.17)).add(dome)).toVar(); d.lean.assign(look.sub(n.mul(0.96)));
    // Shade under the belly and at the foot, along the edges of the band, about the rivets, and inside.
    const step1 = abs(y.sub(BAND)).toVar(), ledge = smoothstep(0.36, 0.62, step1).mul(smoothstep(0.95, 0.6, step1)), about = smoothstep(0.28, 0.36, r).mul(smoothstep(0.62, 0.4, r)).mul(near);
    d.open.assign(smoothstep(7.6, 5, y).add(smoothstep(6.9, 9.6, y)).min(1).mul(0.6).add(0.4).mul(smoothstep(-0.3, 1.4, y).mul(0.4).add(0.6)).mul(ledge.mul(-0.3).add(1)).mul(about.mul(-0.3).add(1)).mul(within.mul(-0.4).add(1)));
    // The flame stands above the bowl: it lights the lip and the walls inside. The bowl itself keeps it from the stem and the foot. Those walls also see the coals.
    const to = vec3(p.x.negate(), clamp(y.add(2.4), 12.6, 17).sub(y), p.z.negate()).toVar(), far2 = dot(to, to).toVar(), faces = max(dot(look, to.div(sqrt(far2))).mul(0.92).add(0.08), 0);
    const shone = vec3(...WARM).mul(float(15).div(far2.div(30).add(1))).mul(faces).add(vec3(1, 0.24, 0.03).mul(within).mul(exp(y.sub(11).mul(-1.6))).mul(9));
    d.glow.assign(color.mul(shone).mul(smoothstep(7.4, 9.6, y)).mul(waver(k.y, one.z)).mul(sqrt(k.w)).mul(k.z));
  });
  If(met.w.greaterThan(MISSED).or(n.dot(go).greaterThanEqual(0)), () => { d.hole.assign(1); });
});

export function brazier(w: Where, d: Dress, f: N, lit: N): void {
  const more = ask(forged, w, d, lit, f); d.metal.assign(more.xz); d.rough.assign(more.yw);
}
