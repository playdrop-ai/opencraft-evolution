/**
 * How photo materials lie on the shaped ground.
 *
 * Every matter is laid through the world, not through the block: flat sides from the front, bent places from the two
 * nearest axes. Two shifted copies of the picture, chosen by a slow noise, hide its repeat; while the ground is cut into
 * blocks rock is parted into stones instead, each with a piece of its own (`stones.ts`). Where two matters meet, a ragged seam follows the height of
 * both, the same from either side. Close to the eye the relief is traced and shades itself. It only ever goes into the
 * block: its highest points lie on the face. Far away it fades into roughness.
 *
 * What rock looks like follows from its relief: what lies deep is dark, dusty and hidden, what stands out is pale and worn
 * smooth. Slow noises only change the tone of whole stretches.
 *
 * Pictures are what costs most here. Each is read only where it can be seen: a second copy or a second matter not before it
 * shows, the shadow of the relief only where the sun may come. The way through the relief asks for one size of the picture,
 * not for many along the view.
 */
import { Vector4, type Texture } from "three/webgpu";
import { MATTERS } from "../../../../world/matter";
import type { FrameNodes } from "../../../types";
import { cell } from "../cell";
import { giveRelief, hollowShade, type KeyLamps } from "../key-lamp";
import { findLead, type Leads } from "../lead";
import type { Sky } from "../sky";
import type { Stuff } from "../stuff";
import { filmed, pores, shoreAlone, shored, standing } from "../wet";
import { farMeadow, hasDrifts, meadowFar } from "./drifts";
import { SPARKS, glint } from "./frost";
import { mineralSurface } from "./minerals";
import {
  Break, Fn, If, Loop, abs, cameraPosition, ceil, clamp, dFdx, dFdy, dot, float, floor, fract, int, ivec2, length, log2, max, min, mix, normalize, select, sin, smoothstep, sqrt, step, texture, textureLoad, uint, uniformArray, vec2, vec3, vec4, type N,
} from "../tsl";
import { ROW } from "./maps";
import { bits } from "./shape";
import type { GroundUniforms, SheetPixel } from "./sheets";
import { underground } from "./seep";
import { LAP, STRAY, jointAt } from "./stones";
import { LIP, bedsAt, hemAt, lipAt, meadowAt, meadowTint, patchAt, turfBefore, underLip } from "./tone";
import { growRound } from "./trunk";

const M = Object.fromEntries(MATTERS.map((n, i) => [n, i])) as Record<(typeof MATTERS)[number], number>;
export interface ShadeDeps { maps: Stuff; table: Texture; noise: Texture; sky: Sky; nodes: FrameNodes; ground: GroundUniforms; reach: N; blades: N; /** Lamps that relief close by is shaded for where the sun is weaker. */ key?: KeyLamps; /** Who tells from where the soft light of caves comes. It is asked when the shader is written, for the ground is there before the light. */ leads?(): Leads | null; dig?(color: N, open: N, normal: N, rough: N, face: N, wp: N, patch: N, fine: N, own: N, share: N, depth?: N): void }

/** The ways a picture can be thrown along: x, y and z, then the six halfway between two of them. With each what lies to the right in its picture, and what up. */
const PLANES: readonly (readonly [readonly number[], readonly number[], readonly number[]])[] = [
  [[1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  [[1, 1, 0], [0, 0, 1], [-1, 1, 0]], [[-1, 1, 0], [0, 0, 1], [1, 1, 0]], [[0, 1, 1], [1, 0, 0], [0, 1, -1]], [[0, 1, -1], [1, 0, 0], [0, 1, 1]], [[1, 0, 1], [1, 0, -1], [0, 1, 0]], [[1, 0, -1], [1, 0, 1], [0, 1, 0]],
];
/** One axis a picture is thrown along: where a point falls in metres, how that changes from pixel to pixel, and where its right and its up lie in the world. */
interface Plane { uv: N; dx: N; dy: N; right: N; up: N; axis: N }
/**
 * Where one matter lies on one plane. `scale`: repeats a metre, `free`: how far its two copies may slide (0 where there is only one), `cut`: how far stones may (0 for all
 * but rock), `piece`: 1 where it is parted into stones, `facts`: of the layer itself, from `stuff.ts`.
 */
interface Spot { layer: N; uv: N; dx: N; dy: N; tint: N; end: N; free: N; cut: N; piece: N; scale: N; facts: N }
/** `lead`: how far a place stands out of what lies around it, below 0 how deep it lies. */
interface Laid { color: N; height: N; lead: N; tilt: N; rough: N; open: N }
/** The whole column of a matter in the table (`maps.ts`). */
type About = Record<keyof typeof ROW, N>;

/** Metres over which the large shapes of a matter are told from its grain. */
const SWELL = 0.085;
/** How much smaller the picture is that shows the grain at arm's length. */
const GRAIN = 6.3;
/** Below this share a second matter cannot be seen, however high it stands: see the two sums for `blend`. */
const SEEN = 0.1;

export function shadeGround(d: ShadeDeps, p: SheetPixel, near: boolean, steps: number): N {
  const { maps, table, noise, sky } = d, form = d.ground.form, traced = near && steps > 0;
  const row = (m: N, r: number): N => textureLoad(table, ivec2(m, int(r)));
  /** Read once, before anything asks for it. */
  const about = (m: N): About => Object.fromEntries(Object.entries(ROW).map(([name, r]) => [name, row(m, r).toVar()])) as unknown as About;
  const [ways, rights, ups] = [0, 1, 2].map((k): N => uniformArray(PLANES.map((q) => { const v = new Vector4(q[k][0], q[k][1], q[k][2], 0); return v.normalize(); }), "vec4"));
  return Fn((_: unknown, builder: N) => {
    // Snow close by has crystals in it (`frost.ts`). The light asks the material whether to look for them.
    if (near && builder?.material) builder.material.userData.sparkle = true;
    if (builder?.material) builder.material.userData.shored = true;
    const wp = p.place.toVar(), eye = cameraPosition.sub(wp).toVar(), dist = eye.length().toVar(), look = eye.div(dist).toVar(), N0 = normalize(p.out).toVar(), share = p.share.toVar();
    const floorSide = p.face.equal(int(2)).toVar(), wall = p.face.greaterThan(int(3)).or(p.face.lessThan(int(2))).toVar(), words = p.words.toVar(), block = p.matter.toVar();
    // A thin layer of snow is part of the ground it lies on.
    const own = select(bits(words.x, 28, 1).equal(uint(1)), int(M.snow), block).toVar(), lies = int(bits(words.x, 26, 3)).toVar();
    const flat = select(p.face.lessThan(int(2)), wp.zy, select(wall, wp.xy, wp.xz)).toVar(), slant = wp.xz.add(wp.y.mul(vec2(0.71, 0.53))).toVar();
    // Slow changes are read along one slanted plane for every side of a block, or each side would have a tone of its own.
    const broad: N = texture(noise, slant.mul(0.019)).level(0).toVar(), patch: N = texture(noise, slant.mul(0.127).add(0.37)).level(0).toVar(), fine: N = texture(noise, slant.mul(0.83)).toVar();

    // Bark bends with the trunk, but it is no land: nothing of what follows from a slope is meant for it.
    const bark = int(row(own, ROW.more).y.add(0.5)).equal(int(1)).toVar(), land = select(bark, float(0), p.whole.mul(form)).toVar();

    // Far rock: ribs and gullies some metres wide, that no net is fine enough for. Snow lies in them and light plays on them.
    const craggy = smoothstep(16, 55, dist).mul(smoothstep(0.93, 0.7, N0.y)).mul(land).toVar();
    If(craggy.greaterThan(0.01), () => {
      const side = normalize(vec3(N0.z, 0, N0.x.negate()).add(vec3(1e-4, 0, 0))).toVar(), up = side.cross(N0).toVar();
      const crag = (q: N): N => { const at = q.xz.add(q.y.mul(vec2(0.31, 0.23))), a: N = texture(noise, at.mul(0.021)).level(1), b: N = texture(noise, at.mul(0.057).add(q.y.mul(0.013))).level(1); return abs(a.r.sub(0.5)).mul(-2.6).add(abs(b.g.sub(0.5)).mul(-1.3)); };
      const h = crag(wp).toVar(), step0 = 1.3; N0.assign(normalize(N0.sub(side.mul(crag(wp.add(side.mul(step0))).sub(h)).add(up.mul(crag(wp.add(up.mul(step0))).sub(h))).mul(craggy.mul(1.9)))));
    });

    // ---- which two matters meet here, and how much of the second there is
    const wallM = int(row(block, ROW.more).x.add(0.5)).toVar(), topped = wallM.notEqual(own).toVar(), m1 = select(floorSide, own, wallM).toVar(), m2 = m1.toVar(), k = float(0).toVar();
    const w6 = words.y, w7 = words.z, five = (w: N, from: number): N => int(bits(w, from, 31));
    // Most sides have nothing but their own matter around them, eight times the same five bits. There is no seam to look for then.
    const other = w6.bitAnd(uint(0x3fffffff)).notEqual(uint(m1).mul(uint(0x02108421))).or(w7.bitAnd(uint(0x3ff)).notEqual(uint(m1).mul(uint(0x421)))).toVar();
    If(other, () => {
      // The seam between two matters wanders by half a block over some metres and by a hand's width within a step. Any more, and the two sides of an edge would not agree.
      const seam: N = texture(noise, slant.mul(0.37).add(0.71)).level(0), at = share.add(clamp(fine.rg.sub(0.5).mul(0.36).add(patch.ga.sub(0.5).mul(0.3)).add(seam.br.sub(0.5).mul(0.66)), -0.46, 0.46)).toVar(), low = vec2(at.lessThan(vec2(0.5))).toVar(), gap = mix(at.oneMinus(), at, low).toVar(), a = clamp(float(0.5).sub(gap.div(0.96)), 0, 1).toVar(); // Mixed over the whole block, or a border that runs askew would show its stairs.
      const left = low.x.greaterThan(0.5).toVar(), under = low.y.greaterThan(0.5).toVar();
      const mu = select(left, five(w6, 15), five(w6, 20)).toVar(), mv = select(under, five(w6, 5), five(w7, 0)).toVar(), mc = select(under, select(left, five(w6, 0), five(w6, 10)), select(left, five(w6, 25), five(w7, 5))).toVar();
      // Up to four matters share a corner. The two strongest are laid, and the weight of the third is taken off both, so that
      // every square around the corner comes to the same answer and nothing jumps at its edge.
      const wo = a.x.oneMinus().mul(a.y.oneMinus()), wu = a.x.mul(a.y.oneMinus()).toVar(), wv = a.x.oneMinus().mul(a.y).toVar(), wc = a.x.mul(a.y).toVar(), also = (m: N, o: N, w: N): N => select(m.equal(o), w, float(0));
      const raw = (m: N): N => { const c = m.mod(int(3)); return select(c.equal(int(0)), fine.b, select(c.equal(int(1)), fine.g, patch.r)).mul(0.9).add(0.55); };
      const own4 = m1.toVar(), s0 = wo.add(also(mu, own4, wu)).add(also(mv, own4, wv)).add(also(mc, own4, wc)).mul(raw(own4)).toVar();
      const s1 = select(mu.equal(own4), float(0), wu.add(also(mv, mu, wv)).add(also(mc, mu, wc)).mul(raw(mu))).toVar();
      const s2 = select(mv.equal(own4).or(mv.equal(mu)), float(0), wv.add(also(mc, mv, wc)).mul(raw(mv))).toVar();
      const s3 = select(mc.equal(own4).or(mc.equal(mu)).or(mc.equal(mv)), float(0), wc.mul(raw(mc))).toVar();
      const best = s0.toVar(), next = float(0).toVar(), third = float(0).toVar(); m2.assign(m1);
      for (const [m, w] of [[mu, s1], [mv, s2], [mc, s3]]) {
        If(w.greaterThan(best), () => { third.assign(next); next.assign(best); m2.assign(m1); best.assign(w); m1.assign(m); })
          .ElseIf(w.greaterThan(next), () => { third.assign(next); next.assign(w); m2.assign(m); })
          .Else(() => { third.assign(max(third, w)); });
      }
      k.assign(clamp(next.sub(third).div(max(best.add(next).sub(third.mul(2)), 1e-3)), 0, 1));
      // Grass and sand creep over what lies beside them, rock never does.
      k.addAssign(row(m2, ROW.place).w.sub(row(m1, ROW.place).w).mul(0.9).mul(k).mul(k.oneMinus()));
    });
    // Only the hillside of the art lab asks how steep the land is. Its switch is the same for every pixel, so this picture may find its own size in there.
    const grit = float(0.5).toVar(); If(form.greaterThan(0.5), () => { grit.assign(texture(noise, slant.mul(3.3)).r); });
    const lean0 = N0.y.add(patch.r.sub(0.5).mul(0.5)).add(fine.g.sub(0.5).mul(0.34)).add(grit.sub(0.5).mul(0.3)).toVar(), holds = smoothstep(0.36, 0.72, lean0).toVar();
    // On the one body of the land turf asks how steep it is, on the top of a block as on its side: where each had a rule of its own, a slope showed the squares of its blocks in green and brown.
    const roots = smoothstep(0.34, 0.62, lean0).toVar();
    // Turf hangs over the cut in ragged tongues. A bank one block high is grown over nearly down to its foot.
    const drop = share.y.oneMinus().toVar(), bank = float(bits(words.w, 23, 1)).toVar(), lip = float(bits(w7, 29, 1)).toVar(), dry = own.equal(int(M.snowy_grass)).or(own.equal(int(M.snow)));
    /** Metres below the lower end of the turf, and how thick it hangs there. -9 where none does. */
    const brow = vec2(-9, 0).toVar();
    If(topped.and(wall), () => {
      // Only turf that lives has a lip. Needles and snow lie on such earth too, and nothing holds them together over an edge.
      const living = own.equal(int(M.grass)).or(own.equal(int(M.dry_grass))).toVar(), thick = float(0).toVar(), hangs = float(1).toVar(); If(living, () => { thick.assign(lipAt(patchAt(noise, wp.xz))); hangs.assign(mix(float(LIP[0]), float(LIP[1]), thick)); });
      // A low step with the same turf at its foot is no edge to it: it grows on down, thin and ragged at its hem. Over a dug side or a cliff it only hangs.
      const goes = [0, 5, 10].map((b) => float(five(w6, b).equal(own)).toVar()), turf0 = turfBefore(goes, share.x).toVar(), grown = select(living, turf0, float(0)).mul(form.oneMinus()).toVar(), rag = grown.mul(0.12).add(0.1);
      const tooth = fine.g.sub(0.5).mul(0.3).add(patch.r.sub(0.5).mul(0.75)), deep = mix(mix(mix(float(0.16), float(0.34), bank).mul(hangs), hemAt(thick), grown), mix(float(0.3), float(0.98), bank), form).add(tooth.mul(bank.mul(0.6).add(0.4))).sub(select(dry, float(0.12), float(0))).max(0.05).toVar();
      brow.assign(select(living.not().or(lip.lessThan(0.5)).or(form.greaterThan(0.5)), brow, vec2(drop.sub(deep), thick)));
      const cover = max(smoothstep(deep.add(rag), deep.sub(rag), drop), smoothstep(0.5, 0.85, N0.y.add(tooth.mul(0.4)))).mul(lip).toVar();
      // Here and there a low step has broken off, and the earth looks out where it is steepest.
      // Snow asks only how steep it is, not where a block ends: it holds on what is flatter than a roof and slides off the rest.
      cover.assign(select(dry, mix(cover, holds.mul(lip), form), cover));
      cover.mulAssign(smoothstep(0.5, 0.64, broad.b.mul(0.45).add(patch.g.mul(0.55))).mul(smoothstep(0.72, 0.4, N0.y.add(tooth.mul(0.35)))).mul(form).oneMinus());
      // Where the slope goes on under this side in bare earth or rock, the turf ends in rags before it. Where a floor of the same turf begins there, it runs on into it.
      const foot = smoothstep(0.02, 0.62, share.y.add(tooth.mul(0.6)));
      cover.assign(select(dry, cover, mix(cover, roots.mul(mix(foot, float(1), turf0)).mul(lip), land)));
      If(cover.greaterThan(k).or(m2.equal(own)), () => { k.assign(max(cover, select(m2.equal(own), k, float(0)))); m2.assign(own); });
    });
    If(topped.and(floorSide), () => { const off = select(dry, holds.oneMinus().mul(form), roots.oneMinus().mul(land)).toVar(); If(off.greaterThan(k), () => { k.assign(off); m2.assign(wallM); }); });
    // Deep snow has snow for its sides too. On a mountain it slides off them all the same, and the rock looks out.
    const slides = holds.oneMinus().mul(land).toVar(), white = int(M.snow);
    If(slides.greaterThan(0.01).and(m1.equal(white).or(m2.equal(white))), () => {
      If(m1.notEqual(white), () => { k.mulAssign(slides.oneMinus()); }).Else(() => { k.assign(select(m2.equal(white), float(0), k)); m2.assign(select(m2.equal(white).or(slides.greaterThan(k)), int(M.stone), m2)); k.assign(max(k, slides)); });
    });
    const isGrass = (m: N): N => m.equal(int(M.grass)).or(m.equal(int(M.dry_grass))), grassy = isGrass(own).toVar(), field = vec4(0, 1, 0, 0).toVar();
    // What comes later puts earth, rock or moss there, never grass.
    If(floorSide.and(grassy).or(isGrass(m1)).or(isGrass(m2)), () => { field.assign(meadowAt(noise, wp.xz)); });
    // Bare earth shows where the grass is thin and where an edge has been walked off.
    If(floorSide.and(grassy), () => {
      const bare = smoothstep(0.2, -0.02, field.y.add(fine.r.sub(0.5).mul(0.34))).mul(0.95).add(smoothstep(0.35, 1.0, p.bend.negate()).mul(max(smoothstep(0.45, 0.75, patch.b).mul(0.6), lipAt(field.w).oneMinus().mul(0.75)))).toVar();
      If(bare.greaterThan(k), () => { k.assign(bare); m2.assign(wallM); });
    });
    // From here on the first matter stays what it is.
    const t1 = about(m1);
    // Moss: ledges, joints and the side the sun never reaches.
    const damp = clamp(smoothstep(44.5, 41, wp.y).mul(step1(wp.y, 37)).mul(0.5).add(smoothstep(0.75, 0.2, p.light.x).mul(0.35)), 0, 1).toVar(), mossy = t1.ways.y.mul(smoothstep(92, 62, wp.y)).toVar();
    If(mossy.greaterThan(0.05).and(p.light.x.greaterThan(0.12)), () => {
      const wish = N0.y.max(0).mul(0.5).add(N0.z.negate().mul(0.24)).add(damp.mul(0.35)).add(patch.r.sub(0.5).mul(1.25)).add(broad.g.sub(0.5).mul(1.2)).add(fine.r.sub(0.5).mul(0.45)), amount = smoothstep(0.42, 0.92, wish.mul(0.8).add(mossy.mul(0.3))).mul(mossy).toVar();
      If(amount.greaterThan(k), () => { k.assign(amount); m2.assign(int(M.mossy_stone)); });
    });

    // The mesh omits buried ends. Rings remain visible around a lantern or a fence on a sawn post.
    // Only a live crown wraps its bark over the end of the wood.
    const stands = lies.equal(int(0)).toVar(), axis = p.face.shiftRight(int(1)).toVar(), sawn = select(stands, wall.not(), select(lies.equal(int(1)), axis.equal(int(0)), axis.equal(int(2)))).and(bits(words.x, 29, 1).equal(uint(0))).toVar();

    // ---- laying
    // Seen from where the net really runs: a small step in a cliff would draw the picture out into threads, if only the soft way out counted.
    const px = dFdx(wp).toVar(), py = dFdy(wp).toVar(), pixel = max(length(px), length(py)).toVar(), facet = px.cross(py).toVar(), true0 = facet.div(max(facet.length(), 1e-12)).mul(select(dot(facet, N0).lessThan(0), float(-1), float(1))).toVar(), astray = smoothstep(0.06, 0.3, dot(true0, N0).oneMinus()).mul(form).toVar();
    // Three planes along the axes and six between them, so that no slope draws the picture out by more than a sixth. Bark keeps to the axes.
    const leans = normalize(mix(N0, true0, astray)).toVar(), d1 = float(-1).toVar(), d2 = float(-1).toVar(), first = int(1).toVar(), second = int(0).toVar();
    Loop({ start: int(0), end: int(PLANES.length), name: "f" }, ({ f }: { f: N }) => {
      const s = abs(dot(leans, vec4(ways.element(f)).xyz)).sub(select(f.greaterThan(int(2)).and(bark), float(4), float(0))).toVar();
      If(s.greaterThan(d1), () => { d2.assign(d1); second.assign(first); d1.assign(s); first.assign(int(f)); }).ElseIf(s.greaterThan(d2), () => { d2.assign(s); second.assign(int(f)); });
    });
    const plane = (i: N): Plane => { const right = vec4(rights.element(i)).xyz.toVar(), up = vec4(ups.element(i)).xyz.toVar(), on = (v: N): N => vec2(dot(v, right), dot(v, up).negate()); return { uv: on(wp).toVar(), dx: on(px).toVar(), dy: on(py).toVar(), right, up, axis: i }; };
    // The grain of a trunk that lies runs along it, so its bark is laid a quarter turn round.
    const laid = (q: Plane): Plane => {
      const turn = select(lies.equal(int(1)), q.axis.notEqual(int(0)), lies.equal(int(2)).and(q.axis.equal(int(0)))).toVar(), t = (v: N): N => select(turn, vec2(v.y, v.x.negate()), v);
      return { uv: t(q.uv).toVar(), dx: t(q.dx).toVar(), dy: t(q.dy).toVar(), right: select(turn, q.up.negate(), q.right).toVar(), up: select(turn, q.right, q.up).toVar(), axis: q.axis };
    };
    const A = laid(plane(first)), B = laid(plane(second)), wB = smoothstep(0.05, 0, d1.sub(d2)).mul(0.5).toVar();
    // Copies of a picture slide by an amount of their own. One of them leads, the other shows only near the line where they change places, as far as `rest` says: 0 up to half.
    const pickAt = patch.r.mul(2.6).add(broad.g.mul(4.7)).toVar(), pick = floor(pickAt).toVar(), part = fract(pickAt).toVar(), slide = (i: N): N => fract(sin(vec2(3.1, 7.7).mul(i.add(1))).mul(43.7));
    const s1 = slide(pick).toVar(), s2 = slide(pick.add(1)).toVar(), late = part.greaterThan(0.5).toVar(), lead1 = select(late, s2, s1).toVar(), lead2 = select(late, s1, s2).toVar(), rest = max(float(0.5).sub(abs(part.sub(0.5)).div(0.36)), 0).toVar();
    const cube = p.cell.toVar(), middle = wp.sub(cube).sub(0.5).toVar();
    // Joints stray with the place in the world, in all three directions, so that both sides of an edge see the same one. Mostly slowly: where they strayed by more than they run on, a
    // joint would fold back over itself and leave islands. That is why the quick noise has so little say, and the cells of its green channel, which change fastest, none.
    const strays = (v: N): N => vec3(v.a, v.r, v.a.add(v.r).mul(0.7).sub(0.2)).sub(0.5), stray = clamp(strays(patch).mul(0.3).add(strays(fine).mul(0.06)), -STRAY, STRAY).toVar(), ends = vec4(bits(w7, 26, 1), bits(w7, 27, 1), bits(w7, 28, 1), bits(w7, 29, 1)).toVar();
    const joint = jointAt(p, cube, share, max(t1.ways.w, step(SEEN, k)).mul(form.oneMinus()), ends, stray), ahead = vec2(dot(joint.toward, A.right), dot(joint.toward, A.up).negate()).toVar();
    /**
     * Layer, uv and slopes of one matter on one plane. Sawn ends of logs show their rings, one block wide, turned as every other picture is: down the picture is down the wall.
     * Beds of rock run on from stone to stone at their height, and only along them does each show a piece of its own. A level cut through them is free both ways; ripples are not.
     */
    const spot = (t: About, q: Plane): Spot => {
      const level = q.axis.equal(int(1)).and(t.level.x.greaterThan(-0.5)).toVar(), end = q.axis.equal(axis).and(t.more.y.greaterThan(0.5)).and(sawn).toVar();
      const layer = int(select(end, t.end.x, select(level, t.level.x, t.place.x)).add(0.5)).toVar(), facts = maps.facts(layer).toVar(), scale = select(end, float(1), select(level, facts.x, t.place.y)).toVar();
      const piece = t.ways.w.mul(form.oneMinus()).toVar(), along = mix(t.lies.yz, vec2(1), float(level.and(t.ways.w.greaterThan(0.5)))).toVar(), inside = vec2(dot(middle, q.right), dot(middle, q.up).negate()).add(0.5).toVar();
      return {
        layer, facts, scale, end, piece, tint: select(end, t.end.yzw, select(level, t.level.yzw, t.tint.xyz)).toVar(), uv: select(end, inside, q.uv.mul(scale)).toVar(),
        dx: q.dx.mul(scale).toVar(), dy: q.dy.mul(scale).toVar(), free: along.mul(piece.oneMinus()).mul(float(end).oneMinus()).toVar(), cut: along.mul(piece).toVar(),
      };
    };
    /** A sawn end has no other end beside it to run on into. */
    const within = (s: Spot, uv: N): N => select(s.end, clamp(uv, 0.003, 0.997), uv);
    const here = spot(t1, A), two = here.free.x.add(here.free.y).greaterThan(0).toVar();

    // ---- relief close by, on the first matter and the first plane
    /** How far the picture is pushed aside, in metres along the plane. `swell`: how the large shapes lean and how high they stand, as far as `swells` says. */
    const move = vec2(0).toVar(), lit = float(1).toVar(), swell = vec4(0).toVar(), swells = float(0).toVar(), leads = near && d.key ? d.leads?.() : null, leader = leads ? findLead(leads, wp, N0, p.face, p.light.x, dist).toVar() : undefined, aim = near ? d.key?.aim(wp, N0, p.light, dist, d.reach, leader) : undefined;
    // The light asks the material whether there is any of this.
    if (leader && builder?.material) builder.material.userData.led = true;
    /**
     * The stone that is seen in the end, `a`, and the one across the joint, `b`: relief may have pushed the eye past the joint. `near`: how far `b` reaches in here, half
     * at the joint itself and so the same from both sides. From far away a joint is thinner than a pixel, and nothing has to reach across it.
     */
    const fades = joint.clear.mul(smoothstep(0.03, 0.01, pixel)).mul(0.5).toVar(), meet = (): { a: N; b: N; near: N } => {
      const left = joint.gap.sub(dot(move, ahead)).toVar(), past = step(left, 0).toVar();
      return { a: mix(joint.own, joint.next, past).toVar(), b: mix(joint.next, joint.own, past).toVar(), near: clamp(abs(left).div(LAP).oneMinus(), 0, 1).mul(fades).toVar() };
    };
    if (traced) {
      // Where two matters or two copies change places the relief is level, or it would jump there. Across a joint it goes on in the picture of the other stone, and is only level where three of them meet.
      const close = smoothstep(d.reach, d.reach.mul(0.4), dist).mul(wB.mul(2).oneMinus()).mul(smoothstep(0.5, 0.3, k)).mul(select(two, smoothstep(0.5, 0.3, rest), float(1))).mul(mix(float(1), joint.level, here.piece)).mul(t1.more.z).toVar();
      If(close.greaterThan(0.004), () => {
        const texels = maps.texels, level = max(log2(max(dot(here.dx, here.dx).mul(texels).mul(dot(here.dy, here.dy).mul(texels)), 1e-12)).mul(0.25), 0).toVar(), base = here.uv.add(lead1.mul(here.free)).toVar();
        const root = base.add(joint.own.mul(here.cut)).toVar(), jump = joint.next.sub(joint.own).mul(here.cut).toVar(), border = joint.gap.mul(here.scale).toVar();
        const facing = max(dot(look, N0), 0.001).toVar(), depth = min(here.facts.y, 0.09).mul(t1.tint.w).mul(close).mul(smoothstep(0.08, 0.35, facing)).toVar();
        If(depth.greaterThan(0.002), () => {
          // The place has a name of its own: two branches of the read ask for it.
          const heightAt = (off: N): N => { const by = vec2(off).toVar(), at = within(here, root.add(by).add(jump.mul(step(border, dot(by, ahead))))).toVar(); return maps.read("colour", here.layer, at, undefined, level).w; };
          // uv runs right and down in the picture, `up` points up. The highest points lie on the face of the block, all others behind it.
          const along = vec2(dot(look, A.right), dot(look, A.up).negate()).div(max(facing, 0.2)).mul(depth).negate().toVar(), slip = along.mul(here.scale).toVar();
          const count = max(ceil(float(steps).mul(mix(float(1), float(0.4), facing))), 3).toVar(), pace = float(1).div(count).toVar();
          const ray = float(1).toVar(), over = float(1).toVar(), was = float(1).toVar(), h = heightAt(vec2(0)).toVar();
          Loop({ start: int(0), end: int(steps), name: "p" }, () => { If(h.greaterThanEqual(ray), () => { Break(); }); over.assign(ray); was.assign(h); ray.subAssign(pace); h.assign(heightAt(slip.mul(ray.oneMinus()))); });
          // Between the last place in the open and the first one inside: a straight line tells where to look, and once more.
          const between = (): N => mix(over, ray, over.sub(was).div(over.sub(was).add(h.sub(ray)).add(1e-4)));
          for (let i = 0; i < (steps > 6 ? 2 : 1); i++) {
            const mid = between().toVar(), found = heightAt(slip.mul(mid.oneMinus())).toVar();
            If(found.greaterThanEqual(mid), () => { ray.assign(mid); h.assign(found); }).Else(() => { over.assign(mid); was.assign(found); });
          }
          const hit = between().toVar(); move.assign(along.mul(hit.oneMinus()));
          // No sun gets in where no sky does (`light.ts`), so nobody asks for its shadow there.
          // Where a lamp outshines it the same walk goes toward the lamp instead.
          const L = aim?.dir ?? sky.lightDir, up = dot(L, N0).toVar(), sunny = p.light.x.greaterThan(0);
          If(up.greaterThan(0.04).and(aim ? aim.sure.greaterThan(0.01).and(sunny.or(aim.lamp)) : sunny), () => {
            const from = slip.mul(hit.oneMinus()).toVar(), toward = vec2(dot(L, A.right), dot(L, A.up).negate()).div(max(up, 0.16)).mul(depth).mul(here.scale).toVar(), hidden = float(0).toVar();
            // The farther out, the higher something has to stand to be in the way. Once nothing can be high enough, or it is dark already, the rest is left out.
            const ask = (i: number): void => {
              const q = (i / 4) ** 1.4 * 0.75, w = 1.3 - i * 0.14;
              If(hit.oneMinus().sub(q).mul(w).greaterThan(hidden).and(hidden.lessThan(0.22)), () => { hidden.assign(max(hidden, heightAt(from.add(toward.mul(q))).sub(hit.add(q + 0.015)).mul(w))); if (i < 4) ask(i + 1); });
            };
            ask(1); lit.assign(smoothstep(0.0, 0.22, hidden).mul(0.9).oneMinus());
          });
        });
        // The large shapes: the same two pictures in one of their smallest sizes, where a point is as wide as a hand. They end before a joint, for those of the next stone are others.
        If(t1.from.w.add(t1.lies.w).greaterThan(0), () => {
          const seen = meet(), large = max(log2(texels).mul(0.5).add(log2(here.scale.mul(SWELL))), level.add(1)).toVar(), at = within(here, base.add(seen.a.mul(here.cut)).add(move.mul(here.scale))).toVar(), n = maps.read("surface", here.layer, at, undefined, large).xy.mul(2).sub(1).toVar();
          swell.assign(vec4(A.right.mul(n.x).add(A.up.mul(n.y)).mul(t1.from.w), maps.read("colour", here.layer, at, undefined, large).w)); swells.assign(close.mul(seen.near.mul(here.piece).mul(-2).add(1)));
        });
      });
    }

    const calm = smoothstep(110, 14, dist).mul(0.72).add(0.28).toVar(), stone = meet();
    /** `large`: whether the large shapes found above are those of this matter. */
    const lay = (t: About, s0: Spot, large: boolean): Laid => {
      const there = t.more.z, color = vec4(0).toVar(), relief = vec4(0).toVar(), tilt = vec3(0).toVar(), lead = float(0).toVar();
      const one = (s: Spot, q: Plane, w: N, moved: boolean): void => {
        const uv = (moved ? within(s, s.uv.add(move.mul(s.scale))) : s.uv).toVar(), u1 = uv.add(lead1.mul(s.free)).add(stone.a.mul(s.cut)).toVar(), c: N = maps.read("colour", s.layer, u1, [s.dx, s.dy]).toVar(), r: N = maps.read("surface", s.layer, u1, [s.dx, s.dy]).toVar();
        // The other copy, or the stone across the joint, shows through from where it stands higher. Below `from` of this sum it cannot be seen, whatever its height. Two copies run into
        // each other softly, two stones do not: there height counts for twice as much, and the change is as sharp as that between two rocks.
        const also = mix(rest.mul(step(1e-6, s.free.x.add(s.free.y))), stone.near, s.piece).toVar(), lap = also.mul(also.oneMinus()).mul(mix(float(1.8), float(3.6), s.piece)).toVar(), from = mix(float(0.3), float(0.42), s.piece).toVar();
        If(also.add(c.w.oneMinus().mul(lap)).greaterThan(from), () => {
          const u2 = uv.add(lead2.mul(s.free)).add(stone.b.mul(s.cut)).toVar(), c2: N = maps.read("colour", s.layer, u2, [s.dx, s.dy]).toVar(), by = smoothstep(from, from.oneMinus(), also.add(c2.w.sub(c.w).mul(lap))).toVar();
          If(by.greaterThan(0), () => {
            // A joint is a dark line only where one stone stands over the other, and never beside the seam to another rock, or there would be two.
            const crack = by.mul(by.oneMinus()).mul(clamp(abs(c2.w.sub(c.w)).mul(6), 0, 1)).mul(s.piece).mul(k.mul(k.oneMinus()).mul(-4).add(1)).toVar(), dim = crack.mul(-0.7).add(1).toVar();
            r.assign(mix(r, maps.read("surface", s.layer, u2, [s.dx, s.dy]), by).mul(vec4(1, 1, 1, crack.mul(-1.2).add(1)))); c.assign(mix(c, c2, by).mul(vec4(dim, dim, dim, 1)));
          });
        });
        const n = r.xy.mul(2).sub(1).toVar(); lead.addAssign(c.w.sub(s.facts.z).mul(w)); color.addAssign(vec4(c.xyz.mul(s.tint), c.w).mul(w)); relief.addAssign(r.mul(w)); tilt.addAssign(q.right.mul(n.x).add(q.up.mul(n.y)).mul(w));
      };
      one(s0, A, wB.oneMinus(), true); If(wB.greaterThan(0.001), () => { one(spot(t, B), B, wB, false); });
      // Close by a place is measured against what lies around it, farther off against the whole picture. By then its small sizes have levelled both out.
      if (large && traced) { lead.assign(mix(lead, color.w.sub(swell.w).add(swell.w.sub(s0.facts.z).mul(0.35)), swells)); tilt.addAssign(swell.xyz.mul(swells)); }
      lead.mulAssign(there);
      // What lies deep keeps its dust and sees little of the sky. What stands out has been rubbed pale and smooth. The mean colour stays what it is.
      const low = clamp(lead.negate().mul(t.lies.w), 0, 0.6).toVar(), top = clamp(lead.mul(3), 0, 1), worn = clamp(lead.mul(t.lies.w).mul(1.15), -0.45, 0.22).add(1);
      return {
        lead, color: mix(t.mean.xyz, color.xyz.mul(worn).mul(mix(vec3(1), vec3(1.04, 1, 0.94), low)), there).toVar(), height: mix(float(0.5), color.w, there).toVar(), tilt: tilt.mul(t.tint.w).mul(there).toVar(),
        rough: max(mix(t.mean.w, relief.z, there), t.ways.x.sub(t.to.w)).sub(top.mul(t.to.w)).add(low.mul(0.12)).toVar(), open: mix(float(1), relief.w, there).mul(low.mul(0.9).oneMinus()).toVar(),
      };
    };
    const g = lay(t1, here, true), blend = float(0).toVar(), rocky = t1.ways.w.toVar(), ledge = clamp(swell.w.sub(here.facts.z), -0.3, 0.3).mul(swells).mul(0.4).toVar();
    // The two matters that change with the place, the living and the bedded ones, are toned before they are mixed.
    const tone = (m: N, t: About, { color: c, lead, tilt }: Laid, ledge: N): void => {
      If(m.equal(int(M.grass)).or(m.equal(int(M.dry_grass))), () => {
        // Dry turf is straw and litter with little green left in it, not green made brighter.
        const plain = t.mean.xyz; c.assign(mix(c, plain.mul(dot(c, vec3(0.2126, 0.7152, 0.0722)).div(dot(plain, vec3(0.2126, 0.7152, 0.0722)))), select(m.equal(int(M.dry_grass)), float(0.8), field.x.mul(0.35)))); c.mulAssign(meadowTint(field));
      });
      // Earth that lies open on a slope is its own dust, grey and stony, more so in some places than in others. Only where somebody digs it is fresh and brown. It does not matter
      // whether its block has turf on top: a side of such a block kept its brown once, and lay in the grey of the next like the squares of a chessboard.
      If(m.equal(int(M.dirt)), () => { c.assign(mix(c, vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))).mul(vec3(1.62, 1.5, 1.32)), land.mul(smoothstep(0.97, 0.78, N0.y)).mul(smoothstep(0.3, 0.7, broad.g.mul(0.5).add(patch.b.mul(0.5))).mul(0.5).add(0.32)))); });
      // A birch is white only where it is young: scars of fallen boughs, and old bark that has burst, are black and rough.
      If(m.equal(int(M.birch_bark)), () => {
        const scars: N = texture(noise, vec2(wp.x.add(wp.z).mul(0.21).add(0.4), wp.y.mul(0.33))).toVar(), torn: N = texture(noise, vec2(wp.x.add(wp.z).mul(0.9), wp.y.mul(1.7))).toVar();
        c.mulAssign(mix(vec3(0.84, 0.81, 0.76), vec3(0.16, 0.145, 0.13), smoothstep(0.6, 0.72, scars.r.add(torn.g.sub(0.5).mul(0.42)))));
        // At its foot the white has burst long ago: grey ridges with black clefts between them, and moss where it leaves the ground.
        const low = share.y.add(select(bits(words.z, 30, 1).equal(uint(1)), float(0), float(2))).toVar(), cleft: N = texture(noise, vec2(wp.x.add(wp.z).mul(0.83).add(torn.a.mul(0.1)), wp.y.mul(0.31).add(0.7))).toVar();
        const foot = smoothstep(0.82, 0.42, low.add(cleft.r.sub(0.5).mul(1.1)).add(torn.r.sub(0.5).mul(0.5))).mul(float(wall)).toVar();
        const old = mix(vec3(0.024, 0.021, 0.018), vec3(0.135, 0.118, 0.098), smoothstep(0.42, 0.64, cleft.g.mul(0.7).add(torn.b.mul(0.3)))).toVar();
        c.assign(mix(c, mix(old, vec3(0.075, 0.09, 0.03), smoothstep(0.5, 0.7, scars.b).mul(0.55)), foot.mul(0.92)));
      });
      // Beds of sandstone differ by a shade, not by a colour, and are a finger or an arm high, never all alike: hard ones stand pale, soft ones keep the dust.
      If(m.equal(int(M.sandstone)).or(m.equal(int(M.red_sandstone))), () => {
        const lie = wp.y.add(broad.r.mul(0.5)).add(patch.g.mul(0.05)).toVar(), bed = (size: number, seed: number): N => texture(noise, vec2(lie.mul(size), seed)).level(0);
        // Where the ledges of the picture can be seen, they are the hard beds.
        const thick: N = bed(0.031, 0.17).r, thin: N = bed(0.23, 0.61).g, hard = smoothstep(0.45, 0.55, thick.mul(0.62).add(thin.mul(0.38)).add(ledge)).toVar(), plain = t.mean.xyz;
        c.assign(mix(c, plain.mul(dot(c, vec3(0.2126, 0.7152, 0.0722)).div(dot(plain, vec3(0.2126, 0.7152, 0.0722))).mul(0.4).add(0.6)), 0.3)); c.mulAssign(mix(vec3(0.88, 0.85, 0.82), vec3(1.08, 1.06, 1.03), hard));
      });
      // Stony earth between sand and turf is full of blown dust. It lies between the stones as water would, and the higher ones look out of it bare and dark.
      If(m.equal(int(M.coarse_dirt)), () => {
        // It is of one colour everywhere, and only lies thicker in some places: where it was pale here and dark there, open ground looked dappled by trees that nobody saw.
        const blown = smoothstep(0.3, 0.7, broad.g.mul(0.6).add(patch.r.mul(0.4))).mul(0.4), dust = clamp(lead.mul(-4).add(blown).add(0.2), 0, 0.85).toVar();
        c.assign(mix(c, mix(t.mean.xyz, vec3(0.31, 0.25, 0.175), 0.5), dust)); tilt.mulAssign(dust.mul(-0.5).add(1));
      });
      // Wind combs red sand in some stretches and has swept it smooth in others.
      If(m.equal(int(M.red_sand)), () => {
        const swept = smoothstep(0.42, 0.66, patch.a.mul(0.5).add(broad.g.mul(0.5))).mul(0.65).toVar(); c.assign(mix(c, t.mean.xyz, swept.mul(0.6))); tilt.mulAssign(swept.oneMinus());
      });
      // Slow changes over tens of metres, warm to cold and dark to pale: no eye finds the repeat of a picture through them.
      If(abs(t.from.x.sub(t.to.x)).greaterThan(0.001), () => {
        const slow = smoothstep(0.22, 0.78, texture(noise, slant.mul(0.041).add(0.63)).level(0).b.mul(0.6).add(broad.r.mul(0.4)));
        c.mulAssign(mix(t.from.xyz, t.to.xyz, slow));
      });
      const beds = t.ways.z;
      If(beds.greaterThan(0.01), () => { const b = bedsAt(noise, wp).mul(beds).toVar(); c.mulAssign(mix(vec3(1), vec3(1.16, 1.08, 0.98), b.max(0)).mul(mix(vec3(1), vec3(0.68, 0.66, 0.67), b.min(0).negate()))); });
    };
    tone(m1, t1, g, ledge);
    If(k.greaterThan(SEEN), () => {
      const t2 = about(m2), h = lay(t2, spot(t2, A), false); tone(m2, t2, h, float(0));
      // Soil, sand and turf run into each other. Two rocks do not: one ends where the other begins, along the line where they stand equally high, and light gets less far into that joint.
      const both = rocky.mul(t2.ways.w).toVar(), higher = h.height.sub(g.height).mul(k.mul(k.oneMinus())).toVar();
      blend.assign(mix(smoothstep(0.32, 0.68, k.add(higher.mul(2.2))), smoothstep(0.46, 0.54, k.add(higher.mul(3.6))), both));
      g.color.assign(mix(g.color, h.color, blend)); g.lead.assign(mix(g.lead, h.lead, blend)); g.tilt.assign(mix(g.tilt, h.tilt, blend)); g.rough.assign(mix(g.rough, h.rough, blend)); g.open.assign(mix(g.open, h.open, blend).mul(both.mul(blend).mul(blend.oneMinus()).mul(0.9).oneMinus()));
      rocky.assign(mix(rocky, t2.ways.w, blend));
    });
    // A picture of three metres is soft at arm's length. Rock and bark look like themselves at every size, so their surface is laid once more, six times smaller, and clearest on
    // what stands out. It changes how light runs over them and not their colour, which is why it cannot spot them. Bedded rock takes its flat cut for that: it would get beds within its beds.
    // Each stone has a grain of its own, which runs out before a joint.
    if (near) {
      const f = smoothstep(5.5, 1.5, dist).mul(blend.oneMinus()).mul(t1.more.w).mul(t1.more.z).mul(select(here.end, float(0), float(1))).mul(stone.near.mul(here.piece).mul(-2).add(1)).toVar();
      If(f.greaterThan(0.01), () => {
        const layer = int(select(t1.level.x.greaterThan(-0.5), t1.level.x, float(here.layer)).add(0.5)).toVar(), u = here.uv.add(stone.a.mul(here.cut)).add(move.mul(here.scale)).mul(GRAIN).add(0.37).toVar(), r: N = maps.read("surface", layer, u, [here.dx.mul(GRAIN), here.dy.mul(GRAIN)]).toVar();
        const n = r.xy.mul(2).sub(1).toVar(), much = f.mul(clamp(g.lead.mul(1.5).add(1), 0.4, 1.4)).toVar();
        g.tilt.addAssign(A.right.mul(n.x).add(A.up.mul(n.y)).mul(much).mul(t1.tint.w)); g.open.mulAssign(mix(float(1), r.w, f)); g.rough.addAssign(r.z.sub(maps.mean(layer).w).mul(much));
      });
    }
    const { color, rough, lead } = g, open = mix(float(1), g.open, calm.mul(0.5).add(0.5)).toVar(), metal = float(0).toVar(), glow = vec3(0).toVar(), turf = select(m1.equal(own), blend.oneMinus(), select(m2.equal(own), blend, float(0))).mul(float(grassy)).toVar();

    // ---- the place on top of the picture
    // On rock less of it: there the relief gives light and dark, and clouds that know nothing of it make the stone look like clay.
    color.mulAssign(broad.r.sub(0.5).mul(mix(float(0.5), float(0.18), rocky)).add(patch.b.sub(0.5).mul(mix(float(0.2), float(0.07), rocky))).add(1)); color.mulAssign(mix(vec3(1.05, 1.0, 0.93), vec3(0.96, 1.0, 1.05), broad.a));
    // Earth is darker and damper low on a wall and in a hollow, paler and drier on a worn edge. An edge is rubbed where it stands out, not all along like a painted line.
    const worn = p.bend.negate().max(0).mul(turf.oneMinus()).mul(clamp(lead.mul(1.6).add(0.62), 0, 1)).toVar(), hollow = p.bend.max(0).toVar(); color.mulAssign(worn.mul(0.28).sub(hollow.mul(turf.mul(-0.16).add(0.2))).add(1)); open.mulAssign(hollow.mul(turf.mul(-0.24).add(0.38)).oneMinus());
    // Frost has broken some stretches of rock and left others whole. There splinters are gone from what stands out and from open edges, and the stone under them is fresh: paler, duller and
    // flatter. What lies low keeps the silt that water leaves. All of it follows the relief, so a level face stays as it is, and it goes on across every joint.
    If(rocky.greaterThan(0.01), () => {
      const broken = smoothstep(0.48, 0.64, broad.g.mul(0.4).add(patch.g.mul(0.35)).add(patch.b.mul(0.25))).toVar(), edge = p.bend.negate().max(0).mul(smoothstep(0.48, 0.62, fine.b.add(fine.r).mul(0.5)));
      const chip = max(smoothstep(0.09, 0.17, lead.add(fine.b.sub(0.5).mul(0.1))), smoothstep(0.2, 0.5, edge)).mul(broken).mul(rocky).toVar(), silt = smoothstep(0.05, 0.28, lead.negate()).mul(broken.mul(0.6).add(0.4)).mul(rocky).toVar();
      color.mulAssign(vec3(1).add(chip.mul(vec3(0.2, 0.19, 0.17))).sub(silt.mul(vec3(0.13, 0.16, 0.2)))); rough.addAssign(chip.mul(0.05)); g.tilt.mulAssign(chip.mul(-0.35).add(1));
    });
    // Drifts of flowers, dry places and the fronts of the wind, from where the blades no longer show them (`drifts.ts`). Phones and WebGL 2 have none of it.
    if (hasDrifts(builder)) If(turf.greaterThan(0.05).and(floorSide).and(dist.lessThan(farMeadow.w)), () => { color.assign(mix(color, meadowFar(noise, wp.xz, color, field, { time: d.nodes.time, dist, foot: pixel, sky: p.light.x, straw: own.equal(int(M.dry_grass)) }), turf)); });
    // Tussocks: turf is never level. Their sunny side is paler, the gaps between them are dark, and all of it survives where no blade is drawn.
    const tuft = vec3(0).toVar();
    If(turf.greaterThan(0.05).and(dist.lessThan(170)), () => {
      // Seen from above only: on a slope the tussocks are drawn out up and down, as grass stands, and never lie across it like shingles.
      const on = wp.xz.toVar(), lump = (q: N): N => { const u: N = texture(noise, q.mul(1.13)), v: N = texture(noise, q.mul(0.31).add(0.4)); return u.g.mul(0.55).add(v.r.mul(0.45)); };
      const here = lump(on).toVar(), fall = vec2(lump(on.add(vec2(0.11, 0))).sub(here), lump(on.add(vec2(0, 0.11))).sub(here)).toVar(), stay = turf.mul(smoothstep(170, 60, dist)).mul(smoothstep(4, 16, dist).mul(0.5).add(0.5)).toVar();
      tuft.assign(vec3(fall.x, 0, fall.y).mul(-1.5).mul(stay)); const deep = smoothstep(0.56, 0.36, here).mul(stay).toVar();
      color.mulAssign(mix(vec3(1), vec3(0.84, 0.88, 0.8), deep).mul(smoothstep(0.5, 0.68, here).mul(stay).mul(0.14).add(1))); open.mulAssign(deep.mul(0.28).oneMinus());
    });
    // Logs are hewn square and have grown round all the same (`trunk.ts`). Turf hangs over the earth below it and keeps light off it (`underLip`).
    // Under a layer of snow the block counts as snow, and its sides are bark all the same, up to where the snow hangs over them.
    const beams = aim?.dir ?? sky.lightDir;
    If(bark.or(t1.more.y.greaterThan(0.5).and(blend.lessThan(0.5))), () => { growRound(noise, p, { color, rough, open, lit, lean: tuft }, { wp, out: N0, share, lies, sawn, ends, fine, pixel, sun: beams, bark: t1.mean.xyz }); });
    If(brow.x.greaterThan(-1), () => {
      const kept = underLip(brow.x, brow.y, drop, beams.y, dot(beams, N0), fine.g).toVar(), earth = turf.oneMinus().toVar();
      lit.mulAssign(mix(float(1), kept.x, earth)); open.mulAssign(mix(float(1), kept.y, earth)); color.mulAssign(mix(vec3(1), vec3(0.6, 0.55, 0.48), kept.z.mul(earth)));
    });
    // Old snow: the sun has eaten bowls into it, a third to half a metre wide and drawn out by the wind, with sharp ridges between them. In some stretches the wind has packed it smooth. Light goes
    // farther into a bowl and comes back blue. Melting leaves dust at the bottom, but only beside bare earth and rock: open snow is clean. All that takes one channel of the noise, read three times.
    const isSnow = (m: N): N => float(m.equal(int(M.snow)).or(m.equal(int(M.snowy_grass)))), snow1 = isSnow(m1).toVar(), snow2 = isSnow(m2).toVar(), snowy = mix(snow1, snow2, blend).toVar(), clean = near ? float(0).toVar() : undefined;
    If(snowy.greaterThan(0.05).and(dist.lessThan(90)), () => {
      const size = vec2(0.36, 0.5), q = flat.mul(size).add(vec2(patch.r, patch.a).mul(0.4)).toVar(), fineness = max(log2(max(pixel.mul(128), 1)), 0).toVar(), bowl = (x: number, y: number): N => { const v: N = texture(noise, q.add(size.mul(vec2(x, y)))).level(fineness); return v.g; };
      const deep0 = bowl(0, 0).toVar(), fall = vec2(bowl(0.09, 0).sub(deep0), bowl(0, 0.09).sub(deep0)).toVar();
      const eaten = smoothstep(0.36, 0.6, patch.a.mul(0.7).add(broad.r.mul(0.3))).mul(0.8).add(0.2).mul(float(floorSide).mul(0.55).add(0.45)).mul(smoothstep(90, 35, dist)).mul(snowy).toVar();
      const deep = smoothstep(0.5, 0.86, deep0).mul(eaten).toVar(), ridge = smoothstep(0.5, 0.2, deep0).mul(eaten), low = clamp(lead.mul(-1.6), 0, 0.5).mul(snowy).toVar();
      // Snow creeps over what lies beside it, so the other matter has little say on this side of their seam: a tenth of it is near enough to be dirty.
      const seam = snow1.mul(snow2).oneMinus().mul(min(k, k.oneMinus())).toVar(), bare = smoothstep(0.02, 0.3, seam), beside = smoothstep(0.06, 0.36, seam).mul(smoothstep(0.35, 0.65, fine.b.add(deep0).mul(0.5)));
      const dust = smoothstep(0.62, 0.9, deep0).mul(eaten).mul(smoothstep(0.42, 0.66, broad.b.add(patch.g).mul(0.5))).mul(0.5).add(low.mul(0.25)), dirt = clamp(dust.mul(bare.mul(0.88).add(0.12)).add(beside.mul(0.5)), 0, 0.6).mul(snowy).toVar();
      color.mulAssign(mix(vec3(1), vec3(0.77, 0.87, 0.98), clamp(deep.mul(0.85).add(low), 0, 1)).mul(ridge.mul(0.08).add(1))); color.assign(mix(color, vec3(0.27, 0.235, 0.19), dirt));
      open.mulAssign(deep.mul(-0.22).add(1)); rough.subAssign(deep.mul(0.08)); tuft.addAssign(joint.right.mul(fall.x).add(joint.up.mul(fall.y)).mul(eaten).mul(0.9));
      // What a hollow loses of the sky, the snow across from it throws back, again and again: nearly all of it where that is clean, little where it is dirty.
      open.assign(mix(open, open.div(open.oneMinus().mul(color.y.min(0.92)).oneMinus()), snowy.mul(smoothstep(90, 35, dist))));
      clean?.assign(snowy.mul(clamp(dirt.mul(-2).add(1), 0, 1)));
    });
    // Rain runs down a face in the same places for ages, in its low parts more than over its ridges. None falls inside the ground.
    If(wall.and(rocky.greaterThan(0.01)).and(p.light.x.greaterThan(0.35)), () => {
      const run: N = texture(noise, vec2(flat.x.mul(0.19).add(wp.y.mul(0.006)), wp.y.mul(0.016).add(0.6))).level(0), wet = smoothstep(0.35, 0.8, p.light.x).mul(clamp(lead.mul(-1.6).add(0.85), 0.25, 1)).mul(rocky);
      const streak = smoothstep(0.5, 0.78, run.r.mul(0.65).add(fine.g.mul(0.35))).mul(wet).mul(mix(float(1), smoothstep(0.62, 0.25, N0.y), form)).toVar(); color.mulAssign(streak.mul(-0.34).add(1)); rough.mulAssign(streak.mul(-0.2).add(1));
    });
    // What the water reaches is dark, in a ragged line: low places drink first. The light lays that on (`wet.ts`), for it knows where water really is. Here is only said what the side can tell.
    const uneven = clamp(patch.r.sub(0.5).mul(0.6).add(fine.r.sub(0.5).mul(0.6)).add(clamp(lead, -0.3, 0.3).mul(0.8)).add(0.5), 0, 1).toVar();
    const alone = shoreAlone(wp.y, uneven, floorSide, mix(ends, vec4(1), form), mix(share, vec2(0), form), p.cell.y, bank.mul(form.oneMinus())).mul(smoothstep(0.15, 0.5, p.light.x)).toVar();

    // In caves water comes through the rock here and there, and dust lies on the floor. Ore sits in that rock and stays as clean as it is.
    const seeps = underground(noise, p, { color, rough, tilt: g.tilt }, { wp, up: N0.y, lead, rocky, broad, patch, pixel });

    // Ore and cracks belong to the rock where the eye meets it, not to a pane of glass before it: they slide with the picture.
    const aside = A.right.mul(move.x).sub(A.up.mul(move.y)).toVar();
    const lean = mineralSurface(p, maps, noise, { color, rough, metal, open, glow, tilt: g.tilt },
      { A, move, aside, pixel, patch, fine, N0, wp, look, dist, share, words });

    // Detail too small to see becomes roughness.
    const normal = normalize(N0.add(g.tilt.mul(calm).mul(1.1)).add(lean).add(tuft)).toVar(); rough.assign(clamp(rough.add(calm.oneMinus().mul(0.16)), 0.05, 1));
    // Under standing blades the ground lies in their shade; further off they have become part of its picture.
    const stand = turf.mul(smoothstep(d.blades.y, d.blades.x, dist)).toVar(); open.mulAssign(stand.mul(0.42).oneMinus());
    const deep = aim && d.dig ? float(0).toVar() : undefined, bit = wp.add(aside).toVar();
    d.dig?.(color, open, normal, rough, p.normal, bit, patch, fine, cube, share, deep);
    if (aim) {
      if (deep) If(aim.lamp, () => { lit.mulAssign(hollowShade(d.nodes, aim.dir, cube, bit, p.normal, deep)); });
      lit.assign(giveRelief(aim, lit));
    }
    lit.mulAssign(stand.mul(0.3).oneMinus());
    // A surface that turns faster than the pixels can follow shines as widely as all its facets together. Without this a ridge would flash on and off as a torch goes by.
    const nx = dFdx(normal).toVar(), ny = dFdy(normal).toVar(), turns = min(dot(nx, nx).add(dot(ny, ny)).mul(0.25), 0.16).toVar(), widened = (r: N): N => { const sharp = r.mul(r).toVar(); return sqrt(sqrt(sharp.mul(sharp).add(turns))).min(1); };
    // A film lies on those facets too, so it is widened as they are, and not made smooth after that.
    // Where rock is soaked already a lake finds only the rest of its pores empty, and no second film lies on the first.
    shored.assign(vec4(alone, uneven, widened(mix(filmed(rough), rough, standing(seeps))), pores(rough).mul(seeps.oneMinus()))); rough.assign(widened(rough));

    // The one body of the land has no such corners: they are those of the blocks under it.
    cell.sky.assign(p.light.x); cell.lamp.assign(p.light.yzw); cell.thin.assign(turf.mul(0.22)); cell.open.assign(open); cell.corner.assign(float(0.58).sub(turf.mul(form).mul(0.2)).mul(p.shade.oneMinus()).mul(land.mul(-0.8).add(1))); cell.relief.assign(lit); cell.normal.assign(normal); cell.face.assign(N0);
    // Where the sun only grazes the slope, a lean of a few degrees is enough to lie in one's own shade.
    const grazed = smoothstep(0.02, 0.1, dot(N0, sky.lightDir).sub(dot(true0, sky.lightDir))).mul(smoothstep(0.42, 0.12, dot(true0, sky.lightDir)));
    cell.toGrid.assign(p.flat.sub(wp).mul(form.oneMinus()));
    cell.sunk.assign(max(smoothstep(0.012, 0.22, dot(true0, N0).oneMinus()), grazed).mul(land).mul(0.6));
    cell.rough.assign(rough); cell.metal.assign(metal); cell.glow.assign(glow); cell.spark.assign(0); cell.body.assign(max(p.whole, 0.6).mul(form)); // A round trunk lies inside its cubes as well, and lamp light may not ask from in there.
    // Crystals in clean snow throw the sun, where the relief does not keep it off them. What the light makes of this is in the shade of the world already.
    if (clean) If(clean.greaterThan(0.1).and(dist.lessThan(SPARKS)).and(p.light.x.greaterThan(0)), () => { cell.spark.assign(glint(flat, dist, look, normal, joint.right, joint.up, sky.lightDir).mul(clean).mul(lit).mul(smoothstep(SPARKS, SPARKS * 0.4, dist)).mul(0.8)); });
    // Nothing on earth gives back more light than fresh snow.
    return vec4(clamp(color, 0.002, 0.92), 1);
  })();
}
/** 1 above a height, 0 below. */
const step1 = (y: N, at: number): N => smoothstep(at - 0.5, at + 0.5, y);
