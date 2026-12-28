/**
 * How photo materials lie on the shaped ground.
 *
 * Every matter is laid through the world, not through the block: flat sides from the front, bent places from the two
 * nearest axes. Two shifted copies of the picture, chosen by a slow noise, hide its repeat; while the ground is cut into
 * blocks each cube of rock shows a piece of its own. Where two matters meet, a ragged seam follows the height of both, the
 * same from either side. Close to the eye the relief is traced and shades itself. Far away it fades into roughness.
 */
import { Vector4, type Texture } from "three/webgpu";
import { SEA } from "../../../../contract";
import { MATTERS } from "../../../../world/matter";
import type { FrameNodes } from "../../../types";
import { cell } from "../cell";
import type { Sky } from "../sky";
import type { Stuff } from "../stuff";
import { mineralSurface } from "./minerals";
import {
  Break, Fn, If, Loop, abs, cameraPosition, clamp, dFdx, dFdy, dot, float, floor, fract, hash33, int, ivec2, ivec3, max, min, mix, normalize, select, sin, smoothstep, step, texture, textureLoad, uint, uniformArray, vec2, vec3, vec4, type N,
} from "../tsl";
import { ROW } from "./maps";
import { bits, hills } from "./shape";
import type { GroundUniforms, SheetPixel } from "./sheets";
import { bedsAt, meadowAt, meadowTint } from "./tone";

const M = Object.fromEntries(MATTERS.map((n, i) => [n, i])) as Record<(typeof MATTERS)[number], number>;
export interface ShadeDeps { maps: Stuff; table: Texture; noise: Texture; sky: Sky; nodes: FrameNodes; ground: GroundUniforms; reach: N; blades: N; dig?(color: N, open: N, normal: N, rough: N, face: N, wp: N, patch: N, fine: N, own: N, share: N): void }

/** The ways a picture can be thrown along: x, y and z, then the six halfway between two of them. With each what lies to the right in its picture, and what up. */
const PLANES: readonly (readonly [readonly number[], readonly number[], readonly number[]])[] = [
  [[1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  [[1, 1, 0], [0, 0, 1], [-1, 1, 0]], [[-1, 1, 0], [0, 0, 1], [1, 1, 0]], [[0, 1, 1], [1, 0, 0], [0, 1, -1]], [[0, 1, -1], [1, 0, 0], [0, 1, 1]], [[1, 0, 1], [1, 0, -1], [0, 1, 0]], [[1, 0, -1], [1, 0, 1], [0, 1, 0]],
];
/** One axis a picture is thrown along: where a point falls in metres, how that changes from pixel to pixel, and where its right and its up lie in the world. */
interface Plane { uv: N; dx: N; dy: N; right: N; up: N; axis: N }
interface Laid { color: N; height: N; tilt: N; rough: N; open: N }

export function shadeGround(d: ShadeDeps, p: SheetPixel, near: boolean, steps: number): N {
  const { maps, table, noise, sky } = d, form = d.ground.form;
  const row = (m: N, r: number): N => textureLoad(table, ivec2(m, int(r)));
  const [ways, rights, ups] = [0, 1, 2].map((k): N => uniformArray(PLANES.map((q) => { const v = new Vector4(q[k][0], q[k][1], q[k][2], 0); return v.normalize(); }), "vec4"));
  return Fn(() => {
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
    // The seam between two matters wanders by half a block over some metres and by a hand's width within a step. Any more, and the two sides of an edge would not agree.
    const seam: N = texture(noise, slant.mul(0.37).add(0.71)).level(0), at = share.add(clamp(fine.rg.sub(0.5).mul(0.36).add(patch.ga.sub(0.5).mul(0.3)).add(seam.br.sub(0.5).mul(0.66)), -0.46, 0.46)).toVar(), low = vec2(at.lessThan(vec2(0.5))).toVar(), gap = mix(at.oneMinus(), at, low).toVar(), a = clamp(float(0.5).sub(gap.div(0.96)), 0, 1).toVar(); // Mixed over the whole block, or a border that runs askew would show its stairs.
    If(a.x.add(a.y).greaterThan(0.001), () => {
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
    const lean0 = N0.y.add(patch.r.sub(0.5).mul(0.5)).add(fine.g.sub(0.5).mul(0.34)).add(texture(noise, slant.mul(3.3)).r.sub(0.5).mul(0.3)).toVar(), holds = smoothstep(0.36, 0.72, lean0).toVar();
    // On the one body of the land turf asks how steep it is, on the top of a block as on its side: where each had a rule of its own, a slope showed the squares of its blocks in green and brown.
    const roots = smoothstep(0.34, 0.62, lean0).toVar();
    // Turf hangs over the cut in ragged tongues. A bank one block high is grown over nearly down to its foot.
    const drop = share.y.oneMinus().toVar(), bank = float(bits(words.w, 23, 1)).toVar(), lip = float(bits(w7, 29, 1)).toVar(), dry = own.equal(int(M.snowy_grass)).or(own.equal(int(M.snow)));
    If(topped.and(wall), () => {
      const tooth = fine.g.sub(0.5).mul(0.3).add(patch.r.sub(0.5).mul(0.75)), deep = mix(mix(float(0.16), float(0.34), bank), mix(float(0.3), float(0.98), bank), form).add(tooth.mul(bank.mul(0.6).add(0.4))).sub(select(dry, float(0.12), float(0))).max(0.05);
      const cover = max(smoothstep(deep.add(0.1), deep.sub(0.1), drop), smoothstep(0.5, 0.85, N0.y.add(tooth.mul(0.4)))).mul(lip).toVar();
      // Here and there a low step has broken off, and the earth looks out where it is steepest.
      // Snow asks only how steep it is, not where a block ends: it holds on what is flatter than a roof and slides off the rest.
      cover.assign(select(dry, mix(cover, holds.mul(lip), form), cover));
      cover.mulAssign(smoothstep(0.5, 0.64, broad.b.mul(0.45).add(patch.g.mul(0.55))).mul(smoothstep(0.72, 0.4, N0.y.add(tooth.mul(0.35)))).mul(form).oneMinus());
      // Where the slope goes on under this side in bare earth or rock, the turf ends in rags before it. Where a floor of the same turf begins there, it runs on into it.
      const goes = [0, 5, 10].map((b) => float(five(w6, b).equal(own)).toVar()), turf0 = mix(mix(goes[0], goes[1], smoothstep(-0.5, 0.5, share.x)), goes[2], smoothstep(0.5, 1.5, share.x)), foot = smoothstep(0.02, 0.62, share.y.add(tooth.mul(0.6)));
      cover.assign(select(dry, cover, mix(cover, roots.mul(mix(foot, float(1), turf0)).mul(lip), land)));
      If(cover.greaterThan(k).or(m2.equal(own)), () => { k.assign(max(cover, select(m2.equal(own), k, float(0)))); m2.assign(own); });
    });
    If(topped.and(floorSide), () => { const off = select(dry, holds.oneMinus().mul(form), roots.oneMinus().mul(land)).toVar(); If(off.greaterThan(k), () => { k.assign(off); m2.assign(wallM); }); });
    // Deep snow has snow for its sides too. On a mountain it slides off them all the same, and the rock looks out.
    const slides = holds.oneMinus().mul(land).toVar(), white = int(M.snow);
    If(slides.greaterThan(0.01).and(m1.equal(white).or(m2.equal(white))), () => {
      If(m1.notEqual(white), () => { k.mulAssign(slides.oneMinus()); }).Else(() => { k.assign(select(m2.equal(white), float(0), k)); m2.assign(select(m2.equal(white).or(slides.greaterThan(k)), int(M.stone), m2)); k.assign(max(k, slides)); });
    });
    const grassy = own.equal(int(M.grass)).or(own.equal(int(M.dry_grass))).toVar(), field = meadowAt(noise, wp.xz).toVar();
    // Bare earth shows where the grass is thin and where an edge has been walked off.
    If(floorSide.and(grassy), () => {
      const bare = smoothstep(0.2, -0.02, field.y.add(fine.r.sub(0.5).mul(0.34))).mul(0.95).add(smoothstep(0.35, 1.0, p.bend.negate()).mul(smoothstep(0.45, 0.75, patch.b)).mul(0.6)).toVar();
      If(bare.greaterThan(k), () => { k.assign(bare); m2.assign(wallM); });
    });
    // Moss: ledges, joints and the side the sun never reaches.
    const damp = clamp(smoothstep(44.5, 41, wp.y).mul(step1(wp.y, 37)).mul(0.5).add(smoothstep(0.75, 0.2, p.light.x).mul(0.35)), 0, 1).toVar(), mossy = row(m1, ROW.ways).y.mul(smoothstep(92, 62, wp.y)).toVar();
    If(mossy.greaterThan(0.05).and(p.light.x.greaterThan(0.12)), () => {
      const wish = N0.y.max(0).mul(0.5).add(N0.z.negate().mul(0.24)).add(damp.mul(0.35)).add(patch.r.sub(0.5).mul(1.25)).add(broad.g.sub(0.5).mul(1.2)).add(fine.r.sub(0.5).mul(0.45)), amount = smoothstep(0.42, 0.92, wish.mul(0.8).add(mossy.mul(0.3))).mul(mossy).toVar();
      If(amount.greaterThan(k), () => { k.assign(amount); m2.assign(int(M.mossy_stone)); });
    });

    // The mesh omits buried ends. Rings remain visible around a lantern or a fence on a sawn post.
    // Only a live crown wraps its bark over the end of the wood.
    const stands = lies.equal(int(0)).toVar(), axis = p.face.shiftRight(int(1)).toVar(), sawn = select(stands, wall.not(), select(lies.equal(int(1)), axis.equal(int(0)), axis.equal(int(2)))).and(bits(words.x, 29, 1).equal(uint(0))).toVar();

    // ---- laying
    // Seen from where the net really runs: a small step in a cliff would draw the picture out into threads, if only the soft way out counted.
    const px = dFdx(wp).toVar(), py = dFdy(wp).toVar(), facet = px.cross(py).toVar(), true0 = facet.div(max(facet.length(), 1e-12)).mul(select(dot(facet, N0).lessThan(0), float(-1), float(1))).toVar(), astray = smoothstep(0.06, 0.3, dot(true0, N0).oneMinus()).mul(form).toVar();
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
    const A = laid(plane(first)), B = laid(plane(second)), wB = smoothstep(0.075, 0, d1.sub(d2)).mul(0.5).toVar();
    // Copies of a picture slide by an amount of their own.
    const pickAt = patch.r.mul(2.6).add(broad.g.mul(4.7)).toVar(), pick = floor(pickAt).toVar(), part = fract(pickAt).toVar(), slide = (i: N): N => fract(sin(vec2(3.1, 7.7).mul(i.add(1))).mul(43.7));
    const s1 = slide(pick).toVar(), s2 = slide(pick.add(1)).toVar(), mine = hash33(ivec3(p.cell).add(8192)).xy.toVar();
    /** Layer, uv and slopes of one matter on one plane. Sawn ends of logs show their rings, one block wide. */
    const spot = (m: N, q: Plane): { layer: N; uv: N; dx: N; dy: N; rate: N; numbers: N; end: N; free: N; tint: N } => {
      const n = row(m, ROW.place).toVar(), l = row(m, ROW.level).toVar(), level = q.axis.equal(int(1)).and(l.x.greaterThan(-0.5)).toVar(), end = q.axis.equal(axis).and(row(m, ROW.more).y.greaterThan(0.5)).and(sawn).toVar(), piece = row(m, ROW.ways).w.mul(form.oneMinus());
      return { tint: select(end, row(m, ROW.end).yzw, select(level, l.yzw, row(m, ROW.tint).xyz)).toVar(), layer: int(select(end, row(m, ROW.end).x, select(level, l.x, n.x)).add(0.5)).toVar(), uv: select(end, share, q.uv.mul(n.y).add(mine.mul(piece))).toVar(), dx: q.dx.mul(select(end, float(1), n.y)).toVar(), dy: q.dy.mul(select(end, float(1), n.y)).toVar(), rate: select(end, float(0), float(1)).toVar(), numbers: n, end, free: row(m, ROW.lies).yz.mul(select(end, float(0), float(1))).toVar() };
    };

    // ---- relief close by, on the first matter and the first plane
    const move = vec2(0).toVar(), lit = float(1).toVar();
    if (near && steps > 0) {
      const s = spot(m1, A), sign = select(dot(A.right.cross(A.up), N0).greaterThan(0), float(1), float(-1)), face = N0, facing = max(dot(look, face), 0.001).toVar();
      const strong = row(m1, ROW.tint).w.mul(row(m1, ROW.more).z), depth = min(s.numbers.z, 0.09).mul(strong).mul(smoothstep(d.reach, d.reach.mul(0.4), dist)).mul(smoothstep(0.06, 0.32, facing)).mul(s.rate).mul(wB.mul(2).oneMinus()).toVar(); void sign;
      If(depth.greaterThan(0.002), () => {
        const o = select(part.greaterThan(0.5), s2, s1).mul(s.free).toVar(), zero = row(m1, ROW.lies).x.toVar(), heightAt = (m: N): N => texture(maps.colour, s.uv.add(o).add(m.mul(s.numbers.y))).depth(s.layer).grad(s.dx, s.dy).w;
        // uv runs right and down in the picture, `up` points up.
        const along = vec2(dot(look, A.right), dot(look, A.up).negate()).div(max(facing, 0.12)).mul(depth).negate().toVar(), count = mix(float(steps), float(steps * 0.5), facing).ceil().toVar(), dStep = float(1).div(count).toVar();
        const ray = float(1).toVar(), last = float(1).toVar(), h = heightAt(along.mul(zero.sub(1))).toVar(), was = h.toVar();
        Loop({ start: int(0), end: int(steps + 1), name: "p" }, () => { If(h.greaterThanEqual(ray), () => { Break(); }); last.assign(ray); was.assign(h); ray.subAssign(dStep); h.assign(heightAt(along.mul(zero.sub(ray)))); });
        const over = was.sub(last).abs(), into = h.sub(ray).abs(), hit = mix(ray, last, into.div(over.add(into).add(1e-4)));
        // The face of the block lies at the middle of the relief, not at its highest point.
        move.assign(along.mul(zero.sub(hit)));
        const L = sky.lightDir, up = dot(L, face).toVar();
        If(up.greaterThan(0.04), () => {
          const start = heightAt(move).toVar(), toward = vec2(dot(L, A.right), dot(L, A.up).negate()).div(max(up, 0.16)).mul(depth).toVar(), hidden = float(0).toVar();
          for (let i = 1; i <= 4; i++) { const q = (i / 4) ** 1.4 * 0.75; hidden.assign(max(hidden, heightAt(move.add(toward.mul(q))).sub(start.add(q)).mul(1.3 - i * 0.14))); }
          lit.assign(smoothstep(0.0, 0.22, hidden).mul(0.9).oneMinus());
        });
      });
    }

    const calm = smoothstep(110, 14, dist).mul(0.72).add(0.28).toVar();
    const lay = (m: N): Laid => {
      const tint = row(m, ROW.tint).toVar(), dull = row(m, ROW.ways).x, there = row(m, ROW.more).z.toVar(), plain = row(m, ROW.mean).toVar(), color = vec4(0).toVar(), relief = vec4(0).toVar(), tilt = vec3(0).toVar();
      const one = (q: Plane, w: N, moved: boolean): void => {
        const s = spot(m, q), uv = moved ? s.uv.add(move.mul(s.numbers.y).mul(s.rate)) : s.uv, u1 = uv.add(s1.mul(s.free)), u2 = uv.add(s2.mul(s.free));
        const c1: N = texture(maps.colour, u1).depth(s.layer).grad(s.dx, s.dy).toVar(), c2: N = texture(maps.colour, u2).depth(s.layer).grad(s.dx, s.dy).toVar(), r1: N = texture(maps.surface, u1).depth(s.layer).grad(s.dx, s.dy), r2: N = texture(maps.surface, u2).depth(s.layer).grad(s.dx, s.dy);
        const by = smoothstep(0.3, 0.7, part.add(c2.w.sub(c1.w).mul(0.45).mul(part.mul(part.oneMinus()).mul(4)))).mul(s.rate).toVar(), r = mix(r1, r2, by).toVar(), n = r.xy.mul(2).sub(1);
        const c = mix(c1, c2, by).toVar(); c.xyz.mulAssign(s.tint); color.addAssign(c.mul(w)); relief.addAssign(r.mul(w)); tilt.addAssign(q.right.mul(n.x).add(q.up.mul(n.y)).mul(w));
      };
      one(A, wB.oneMinus(), true); If(wB.greaterThan(0.001), () => { one(B, wB, false); });
      return { color: mix(plain.xyz, color.xyz, there).toVar(), height: mix(float(0.5), color.w, there).toVar(), tilt: tilt.mul(tint.w).mul(there).toVar(), rough: max(mix(plain.w, relief.z, there), dull).toVar(), open: mix(float(1), relief.w, there).toVar() };
    };
    const g = lay(m1), blend = float(0).toVar(), slow = smoothstep(0.22, 0.78, texture(noise, slant.mul(0.041).add(0.63)).level(0).b.mul(0.6).add(broad.r.mul(0.4))).toVar();
    // The two matters that change with the place, the living and the bedded ones, are toned before they are mixed.
    const tone = (m: N, c: N): void => {
      If(m.equal(int(M.grass)).or(m.equal(int(M.dry_grass))), () => {
        // Dry turf is straw and litter with little green left in it, not green made brighter.
        const plain = row(m, ROW.mean).xyz; c.assign(mix(c, plain.mul(dot(c, vec3(0.2126, 0.7152, 0.0722)).div(dot(plain, vec3(0.2126, 0.7152, 0.0722)))), select(m.equal(int(M.dry_grass)), float(0.8), field.x.mul(0.35)))); c.mulAssign(meadowTint(field));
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
        const thick: N = bed(0.031, 0.17).r, thin: N = bed(0.23, 0.61).g, hard = smoothstep(0.46, 0.54, thick.mul(0.62).add(thin.mul(0.38))).toVar();
        c.assign(mix(c, row(m, ROW.mean).xyz.mul(dot(c, vec3(0.2126, 0.7152, 0.0722)).div(dot(row(m, ROW.mean).xyz, vec3(0.2126, 0.7152, 0.0722))).mul(0.4).add(0.6)), 0.66)); c.mulAssign(mix(vec3(0.86, 0.83, 0.8), vec3(1.1, 1.08, 1.04), hard));
      });
      // Stony earth between sand and turf is full of blown dust; what looks out of it are single stones.
      If(m.equal(int(M.coarse_dirt)), () => { c.assign(mix(c, mix(row(m, ROW.mean).xyz, vec3(0.31, 0.25, 0.175), smoothstep(0.38, 0.66, patch.r.mul(0.55).add(fine.g.mul(0.45)))), 0.62)); });
      // Slow changes over tens of metres, warm to cold and dark to pale: no eye finds the repeat of a picture through them.
      c.mulAssign(mix(row(m, ROW.from).xyz, row(m, ROW.to).xyz, slow));
      const beds = row(m, ROW.ways).z.toVar();
      If(beds.greaterThan(0.01), () => { const b = bedsAt(noise, wp).mul(beds).toVar(); c.mulAssign(mix(vec3(1), vec3(1.16, 1.08, 0.98), b.max(0)).mul(mix(vec3(1), vec3(0.68, 0.66, 0.67), b.min(0).negate()))); });
    };
    tone(m1, g.color);
    If(k.greaterThan(0.004), () => {
      const h = lay(m2); tone(m2, h.color);
      blend.assign(smoothstep(0.32, 0.68, k.add(h.height.sub(g.height).mul(k.mul(k.oneMinus())).mul(2.2))));
      g.color.assign(mix(g.color, h.color, blend)); g.height.assign(mix(g.height, h.height, blend)); g.tilt.assign(mix(g.tilt, h.tilt, blend)); g.rough.assign(mix(g.rough, h.rough, blend)); g.open.assign(mix(g.open, h.open, blend));
    });
    // A picture of three metres is soft at arm's length. Rock looks like itself at every size, so it is laid once more, six times smaller.
    if (near) If(dist.lessThan(7).and(row(m1, ROW.ways).w.greaterThan(0.5)), () => {
      const t = spot(m1, A), grain = 6.3, f = smoothstep(7, 1.8, dist).mul(blend.oneMinus()).toVar(), u = t.uv.mul(grain).add(move.mul(t.numbers.y).mul(grain)).add(0.37).toVar(), c: N = texture(maps.colour, u).depth(t.layer).grad(t.dx.mul(grain), t.dy.mul(grain)), r: N = texture(maps.surface, u).depth(t.layer).grad(t.dx.mul(grain), t.dy.mul(grain)).toVar();
      const light = vec3(0.2126, 0.7152, 0.0722), n = r.xy.mul(2).sub(1); g.color.mulAssign(mix(float(1), clamp(dot(c.xyz.mul(t.tint), light).div(dot(row(m1, ROW.mean).xyz, light)), 0.4, 1.8), f.mul(0.7))); g.tilt.addAssign(A.right.mul(n.x).add(A.up.mul(n.y)).mul(f.mul(0.75))); g.open.mulAssign(mix(float(1), r.w, f.mul(0.6)));
    });
    const { color, rough, height } = g, open = mix(float(1), g.open, calm.mul(0.5).add(0.5)).toVar(), metal = float(0).toVar(), glow = vec3(0).toVar(), turf = select(m1.equal(own), blend.oneMinus(), select(m2.equal(own), blend, float(0))).mul(float(grassy)).toVar();

    // ---- the place on top of the picture
    color.mulAssign(broad.r.sub(0.5).mul(0.5).add(patch.b.sub(0.5).mul(0.2)).add(1)); color.mulAssign(mix(vec3(1.05, 1.0, 0.93), vec3(0.96, 1.0, 1.05), broad.a));
    // Earth is darker and damper low on a wall and in a hollow, paler and drier on a worn edge.
    const worn = p.bend.negate().max(0).mul(turf.oneMinus()).toVar(), hollow = p.bend.max(0).toVar(); color.mulAssign(worn.mul(0.22).sub(hollow.mul(turf.mul(-0.16).add(0.2))).add(1)); open.mulAssign(hollow.mul(turf.mul(-0.24).add(0.38)).oneMinus());
    // Tussocks: turf is never level. Their sunny side is paler, the gaps between them are dark, and all of it survives where no blade is drawn.
    const tuft = vec3(0).toVar();
    If(turf.greaterThan(0.05).and(dist.lessThan(170)), () => {
      // Seen from above only: on a slope the tussocks are drawn out up and down, as grass stands, and never lie across it like shingles.
      const on = wp.xz.toVar(), lump = (q: N): N => { const u: N = texture(noise, q.mul(1.13)), v: N = texture(noise, q.mul(0.31).add(0.4)); return u.g.mul(0.55).add(v.r.mul(0.45)); };
      const here = lump(on).toVar(), fall = vec2(lump(on.add(vec2(0.11, 0))).sub(here), lump(on.add(vec2(0, 0.11))).sub(here)).toVar(), stay = turf.mul(smoothstep(170, 60, dist)).mul(smoothstep(4, 16, dist).mul(0.5).add(0.5)).toVar();
      tuft.assign(vec3(fall.x, 0, fall.y).mul(-1.5).mul(stay)); const deep = smoothstep(0.56, 0.36, here).mul(stay).toVar();
      color.mulAssign(mix(vec3(1), vec3(0.84, 0.88, 0.8), deep).mul(smoothstep(0.5, 0.68, here).mul(stay).mul(0.14).add(1))); open.mulAssign(deep.mul(0.28).oneMinus());
    });
    // Rain runs down a face in the same places for ages.
    If(wall.and(row(m1, ROW.ways).w.greaterThan(0.5)), () => {
      const run: N = texture(noise, vec2(flat.x.mul(0.19).add(wp.y.mul(0.006)), wp.y.mul(0.016).add(0.6))).level(0), streak = smoothstep(0.5, 0.78, run.r.mul(0.65).add(fine.g.mul(0.35))).mul(blend.oneMinus()).mul(mix(float(1), smoothstep(0.62, 0.25, N0.y), form)).toVar(); color.mulAssign(streak.mul(-0.42).add(1)); rough.mulAssign(streak.mul(-0.2).add(1));
    });
    // What the water reaches stays dark, in a ragged line.
    const tide = smoothstep(SEA + 0.07, SEA - 0.08, wp.y.add(patch.r.sub(0.5).mul(0.26)).add(fine.r.sub(0.5).mul(0.08))).mul(step1(wp.y, 36)).mul(smoothstep(0.15, 0.5, p.light.x)).toVar();
    color.mulAssign(mix(vec3(1), vec3(0.47, 0.45, 0.43), tide)); rough.assign(mix(rough, rough.mul(0.5).add(0.08), tide));

    const lean = mineralSurface(p, maps, noise, { color, rough, metal, open, glow },
      { A, move, patch, fine, calm, N0, wp, look, dist, share, words });

    // Detail too small to see becomes roughness.
    const normal = normalize(N0.add(g.tilt.mul(calm).mul(1.15)).add(lean).add(tuft)).toVar(); rough.assign(clamp(rough.add(calm.oneMinus().mul(0.16)), 0.05, 1));
    // Under standing blades the ground lies in their shade; further off they have become part of its picture.
    const stand = turf.mul(smoothstep(d.blades.y, d.blades.x, dist)).toVar(); open.mulAssign(stand.mul(0.42).oneMinus()); lit.mulAssign(stand.mul(0.3).oneMinus());
    d.dig?.(color, open, normal, rough, p.normal, wp, patch, fine, p.cell, p.share);

    // The one body of the land has no such corners: they are those of the blocks under it.
    cell.sky.assign(p.light.x); cell.lamp.assign(p.light.yzw); cell.thin.assign(turf.mul(0.22)); cell.open.assign(open); cell.corner.assign(float(0.58).sub(turf.mul(form).mul(0.2)).mul(p.shade.oneMinus()).mul(land.mul(-0.8).add(1))); cell.relief.assign(lit); cell.normal.assign(normal); cell.face.assign(N0);
    // Where the sun only grazes the slope, a lean of a few degrees is enough to lie in one's own shade.
    const grazed = smoothstep(0.02, 0.1, dot(N0, sky.lightDir).sub(dot(true0, sky.lightDir))).mul(smoothstep(0.42, 0.12, dot(true0, sky.lightDir)));
    cell.toGrid.assign(p.flat.sub(wp).mul(form.oneMinus()));
    cell.sunk.assign(max(smoothstep(0.012, 0.22, dot(true0, N0).oneMinus()), grazed).mul(land).mul(0.6));
    cell.rough.assign(rough); cell.metal.assign(metal); cell.glow.assign(glow); cell.spark.assign(0); cell.body.assign(max(p.whole, 0.6).mul(form)); // A round trunk lies inside its cubes as well, and lamp light may not ask from in there.
    return vec4(max(color, vec3(0.002)), 1);
  })();
}
/** 1 above a height, 0 below. */
const step1 = (y: N, at: number): N => smoothstep(at - 0.5, at + 0.5, y);
