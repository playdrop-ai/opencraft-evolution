/**
 * The furnace: dressed stone at its corners, foot and top, rough stone between, and a front that is built to be used. Under an arch of cut stones lies the hearth with its
 * grate, above it a barred opening for what is to be baked, and on top a grate over the flue (`relief.ts`).
 *
 * Behind the front there is a room as deep as the block allows. The eye goes on into it over the coals to the sooty bricks at the back. While it burns the coals glow in
 * their gaps, tongues of flame stand on them, and both light the bricks and the iron. When the fire is out the same coals lie there cold.
 * All measures are sixteenths of a block from the middle of the side.
 */
import { If, abs, atan, clamp, exp, float, floor, fract, length, max, min, mix, normalize, select, sin, smoothstep, sqrt, step, vec2, vec3, vec4, type N } from "../tsl";
import { soot } from "../flame";
import { FLANK, TOP, UNDER, arris, cover, iron, joint, lay, pieceOf, plate, raised, reach, relief, stock, without, workpiece } from "./relief";
import { hills } from "./shape";

/** What is not there at all. */
const NONE = 99;
/** Light of burning wood on what stands around it, as the lamps of the style have it. */
const WARM = [1, 0.6, 0.22] as const;
/** The arch: half its width, where it begins to bend, its highest place, and the middle and radius of the circle through these. */
const WIDE = 3.6, SPRING = -2.6, CROWN = -0.9, ROUND = (WIDE ** 2 + (CROWN - SPRING) ** 2) / (2 * (CROWN - SPRING)), CENTRE = CROWN - ROUND;
/** Angle that each of the seven stones of the arch takes, and the height of those of its posts. */
const WEDGE = (2 * Math.asin(WIDE / ROUND)) / 7, POST = 1.65;
/** Top of the foot, underside of the cap, height of a course of the corner stones between them. */
const FOOT = -5.9, CAP = 5.7, COURSE = (CAP - FOOT) / 4;
/** Top of the bed of coals, and how deep the room is. */
const BED = -4.75, DEEP = 10;
/** Half the side of the grate on top. */
const FLUE = 3.5;

/** How far outside of the mouth and of the upper opening a place of the front lies. */
const mouth = (q: N): N => max(max(abs(q.x).sub(WIDE), length(q.sub(vec2(0, CENTRE))).sub(ROUND)), float(FOOT).sub(q.y)), slit = (q: N): N => plate(q.sub(vec2(0, 3.7)), 3.4, 1, 0.2);
/** Broken coal: how high it lies over the bed. */
const lumps = (p: N): N => sin(p.x.mul(2.3).add(p.z.mul(0.9))).mul(sin(p.z.mul(2.1).sub(p.x.mul(0.8)))).mul(0.3);
/** How wide the corner stones are: long and short ones by turns, and short where the other side has long ones. On the front there is only room for short ones. */
const quoin = (course: N, kind: N): N => select(kind.greaterThan(0.5).and(fract(course.add(select(kind.greaterThan(FLANK - 0.5), float(1), float(0))).mul(0.5)).greaterThan(0.25)), float(3.6), float(2.2));

export const ovenBox = relief("ovenBox", (p, s) => {
  const z = p.z.toVar(), q = p.xy.toVar(), a = abs(q).toVar(), most = max(a.x, a.y).toVar(), cut = float(NONE).toVar(), rough = float(NONE).toVar(), metal = float(NONE).toVar(), coal = float(NONE).toVar();
  If(s.x.greaterThan(UNDER - 0.5), () => { cut.assign(z); }).ElseIf(s.x.greaterThan(TOP - 0.5), () => {
    // Four slabs about an iron grate. Two run through, two lie between them.
    cut.assign(raised(max(float(FLUE).sub(most), select(a.x.greaterThan(FLUE), float(0.06).sub(abs(a.y.sub(FLUE))), float(-1))), z, 0, 0.16));
    const bars = max(min(raised(joint(p.y.add(0.7), 1.4).sub(0.32), z, -0.45, 0.14), raised(a.x.sub(0.28), z, -0.62, 0.1)), most.sub(3));
    metal.assign(min(raised(abs(most.sub(3.15)).sub(0.33), z, -0.2, 0.1), max(bars, float(-1.2).sub(z)))); coal.assign(z.add(3.6));
  }).Else(() => {
    const row = p.y.sub(FOOT).div(COURSE).toVar(), course = floor(row).toVar(), front = s.x.lessThan(0.5).toVar();
    const foot = raised(max(p.y.sub(FOOT), float(0.06).sub(abs(a.x.sub(2.7)))), z, 0, 0.16), cap = raised(max(float(CAP).sub(p.y), select(s.x.greaterThan(FLANK - 0.5), float(0.06).sub(abs(a.x.sub(FLUE))), float(-1))), z, 0, 0.18);
    const corner = raised(max(float(8).sub(quoin(course, s.x)).sub(a.x), float(0.06).sub(joint(p.y.sub(FOOT), COURSE))), z, -0.1, 0.18);
    cut.assign(min(min(foot, cap), corner)); rough.assign(z.add(0.78));
    If(front, () => {
      const m = mouth(q).toVar(), l = slit(q).toVar(), hole = max(min(m, l), float(-DEEP).sub(z)).toVar(), low = p.y.lessThan(0.8).toVar(); cut.assign(without(min(cut, raised(min(m.sub(1.4), l.sub(0.95)), z, -0.06, 0.18)), hole)); rough.assign(without(rough, hole));
      // A lip of iron in both openings, bars before the coals and in the upper one.
      const bar = abs(fract(p.x.div(1.3)).sub(0.5)).mul(1.3), lip = max(raised(abs(min(m, l)).sub(0.24), z, 0, 0.12), float(-1.3).sub(z));
      metal.assign(min(lip, select(low, min(max(length(vec2(bar, z.add(1.7))).sub(0.17), max(p.y.add(3.9), m.sub(0.1))), max(length(vec2(p.y.add(3.9), z.add(1.7))).sub(0.24), m.sub(0.1))), max(length(vec2(bar, z.add(0.75))).sub(0.21), l.sub(0.1)))));
      coal.assign(max(p.y.sub(BED).sub(lumps(p)).mul(0.8), max(z.add(2.1), m.sub(0.2))));
    });
  });
  return vec4(cut, rough, metal, coal);
}, 30);

/** Fire that wavers. */
const waver = (t: N, one: N): N => sin(t.mul(6.7).add(one.mul(19))).mul(0.07).add(sin(t.mul(11.3).add(one.mul(41))).mul(0.045)).add(1);

export const oven: N = workpiece("craftOven", 8, null, (v, o) => {
  const top = v.kind.greaterThan(TOP - 0.5).and(v.kind.lessThan(UNDER - 0.5)).toVar(), front = v.kind.lessThan(0.5).toVar(), { p, d, least, t } = reach(ovenBox, v, o, vec4(v.kind, 0, 0, v.px)), a = abs(p.xy).toVar(), worn = arris(o.out).mul(v.near).toVar();
  const m = select(front, mouth(p.xy), float(NONE)).toVar(), l = select(front, slit(p.xy), float(NONE)).toVar(), within = min(m, l).lessThan(0.12).and(p.z.lessThan(-0.35)).toVar(), grime = hills(p.mul(0.7).add(v.one.mul(29)).add(4096)).w.toVar(), fire = v.burns.mul(waver(v.time, v.one.x)).toVar();
  /** Light of the coals and of the flames over them on a place in the room. */
  const heat = vec3(...WARM).mul(exp(p.y.sub(BED).max(0).mul(-0.34)).mul(select(p.y.greaterThan(1), float(0.5), float(1)))).toVar();
  If(d.w.lessThanEqual(least), () => {
    // Coal goes dark before it goes red. Fire sits in the gaps, ash on what sticks out, and here and there a piece glows through.
    const big = hills(p.mul(1.25).add(v.one.mul(17)).add(4096)).toVar(), small = hills(p.mul(3.1).add(v.one.mul(23)).add(4096)).w.toVar(), gap = smoothstep(0.62, 0.26, big.w.mul(0.62).add(small.mul(0.38))).toVar(), ash = smoothstep(0.52, 0.76, small).mul(smoothstep(0.4, 0.66, big.w)).toVar(), breath = sin(v.time.mul(1.6).add(big.w.mul(23))).mul(0.16).add(0.84);
    o.matter.assign(stock("ashlar")); o.over.assign(vec4(mix(vec3(0.024, 0.022, 0.021), vec3(0.2, 0.19, 0.18), ash.mul(0.75)), 1)); o.rough.assign(0.92); o.out.assign(normalize(o.out.sub(big.xyz.mul(0.55)))); o.open.mulAssign(gap.mul(-0.6).add(1));
    o.glow.assign(soot(gap.mul(breath).mul(0.95).add(0.12)).mul(select(top, float(0.35), float(4.2))).mul(v.bright).add(o.over.xyz.mul(heat).mul(select(top, float(0.25), float(2.4))).mul(sqrt(v.bright))).mul(v.burns));
  }).ElseIf(d.z.lessThanEqual(least), () => {
    iron(v, o, p, worn.mul(0.8)); cover(o, vec3(0.028, 0.024, 0.022), smoothstep(-0.3, -1.4, p.z).mul(0.6));
    // The grate stands in the fire. What of the iron looks into the room is lit by it, and the lower ends of the bars are red.
    const inner = smoothstep(0, -0.5, p.z).mul(smoothstep(0.5, -0.1, min(m, l))).toVar(), red = smoothstep(-3.6, -5.6, p.y).mul(smoothstep(-1.2, -1.6, p.z)).mul(select(front, float(1), float(0)));
    o.glow.assign(vec3(...WARM).mul(o.over.xyz).mul(heat).mul(inner).mul(5).mul(fire).mul(sqrt(v.bright)).add(soot(red.mul(grime.mul(0.4).add(0.35))).mul(red).mul(1.6).mul(v.burns).mul(v.bright)));
  }).ElseIf(within, () => {
    // The room is walled with bricks and black with soot. Only low down the fire has burnt it clean.
    const across = select(abs(o.out.z).greaterThan(0.6), p.x, p.z).toVar(), row = p.y.div(1.15).toVar(), seat = across.div(2.4).add(floor(row).mul(0.5)).toVar(), seam = min(joint(p.y, 1.15), joint(across.add(floor(row).mul(1.2)), 2.4)).toVar(), clean = smoothstep(-0.5, -4.4, p.y.add(grime.mul(2.4))).toVar();
    o.matter.assign(stock("ashlar")); o.lay.assign(vec2(across, p.y).div(16)); o.over.assign(vec4(mix(vec3(0.03, 0.026, 0.024), vec3(0.2, 0.085, 0.045), clean).mul(fract(floor(seat).mul(0.618).add(floor(row).mul(0.37))).mul(0.4).add(0.72)).mul(smoothstep(0.02, 0.14, seam).mul(0.55).add(0.45)), 0.96)); o.rough.assign(0.93);
    o.glow.assign(o.over.xyz.add(0.012).mul(heat).mul(7.5).mul(fire).mul(sqrt(v.bright)));
  }).Else(() => {
    const rough = d.y.lessThanEqual(least).toVar(), course = floor(p.y.sub(FOOT).div(COURSE)).toVar(), side = step(0, p.x).toVar();
    If(rough, () => {
      // Between two cut stones there is mortar, not another stone.
      lay(v, o, "rubble", p, v.one.xy.add(v.kind.mul(0.31))); const wall = a.x.lessThan(float(8.05).sub(quoin(course, v.kind))).and(p.y.greaterThan(FOOT + 0.05)).and(p.y.lessThan(CAP - 0.05)).and(min(m.sub(1.36), l.sub(0.9)).greaterThan(0)); cover(o, vec3(0.2, 0.185, 0.16).mul(grime.mul(0.4).add(0.7)), select(wall, float(0), float(0.85)));
    }).Else(() => {
      // Which stone it is: of the arch, of its two posts, round the upper opening, of a corner, the foot or the cap.
      const bow = p.xy.sub(vec2(0, CENTRE)).toVar(), angle = atan(bow.x, bow.y).toVar(), arch = min(m.sub(1.42), l.sub(0.97)).lessThan(0).and(p.y.greaterThan(FOOT + 0.02)).and(p.y.lessThan(CAP)).toVar(), above = l.lessThan(m).toVar(), bent = p.y.greaterThan(SPRING).toVar(), jamb = a.x.greaterThan(3.45).toVar();
      const seam = select(above, min(abs(a.x.sub(1.2)), abs(a.x.sub(3.45))), select(bent, joint(angle.add(WEDGE / 2), WEDGE).mul(length(bow)), joint(p.y.sub(SPRING), POST))).toVar();
      /** Number of a stone that is one of three in a row: 0 in the middle, 1 and 2 beside it. */
      const third = (half: number): N => step(half, a.x).mul(side.add(1));
      const ofArch = select(above, select(jamb, side, third(1.2).add(select(p.y.greaterThan(3.7), float(5), float(2)))), select(bent, floor(angle.div(WEDGE).add(0.5)).add(20), floor(p.y.sub(SPRING).div(POST)).add(side.mul(9)).add(40)));
      const ofWall = select(p.y.lessThan(FOOT), third(2.7).add(60), select(p.y.greaterThan(CAP), select(v.kind.greaterThan(FLANK - 0.5), third(FLUE), float(0)).add(70), course.mul(2).add(side).add(80)));
      const id = select(top, select(a.y.greaterThan(FLUE), step(0, p.y), side.add(2)), select(v.kind.greaterThan(UNDER - 0.5), float(9), select(arch, ofArch, ofWall))), r = pieceOf(v.one, id.add(v.kind.mul(23))).toVar(); lay(v, o, "ashlar", p, r.xy.mul(3));
      o.tone.assign(r.z.mul(0.26).add(1.02).mul(smoothstep(0.1, 0.9, o.open).mul(0.35).add(0.68))); cover(o, vec3(0.42, 0.4, 0.365), worn.mul(grime.mul(0.5).add(0.2)).mul(0.55));
      const gap = smoothstep(v.px.mul(0.5).add(0.13), 0.03, seam).mul(select(arch.and(front), float(1), float(0))).mul(v.near).toVar(); o.tone.mulAssign(gap.mul(-0.62).add(1)); o.open.mulAssign(gap.mul(-0.4).add(1));
    });
    // Smoke has blackened the stone over both openings, and around the grate on top.
    const over = max(smoothstep(4.4, 0.1, m).mul(smoothstep(-4, -0.6, p.y)), smoothstep(2.4, 0.1, l).mul(smoothstep(3.3, 5, p.y))), black = select(front, over, select(top, smoothstep(6.4, FLUE, max(a.x, a.y)), float(0))).mul(grime.mul(0.9).add(0.25)); cover(o, vec3(0.026, 0.023, 0.021), clamp(black, 0, 1).mul(0.74));
  });
  // Two sheets of flame stand on the coals, one behind the other, and are seen before whatever is behind them.
  If(front.and(v.burns.greaterThan(0.001)).and(mouth(v.at.xy).lessThan(1.5)), () => {
    for (const [deep, high, salt] of [[-3.3, 2.6, 3.7], [-6.2, 3.5, 11.3]] as const) {
      const far = float(deep).sub(v.at.z).div(v.go.z).toVar(), q = v.at.xy.add(v.go.xy.mul(far)).toVar();
      If(far.lessThan(t).and(abs(q.x).lessThan(WIDE + 0.4)), () => {
        const up = q.y.sub(BED).add(0.2).div(high).toVar(), n = hills(vec3(q.x.mul(0.95).add(v.one.x.mul(50)), q.y.mul(0.62).sub(v.time.mul(3.1)), v.time.mul(0.7).add(salt)).add(4096)).w, body = n.mul(1.5).sub(up.mul(0.95)).sub(0.16).sub(smoothstep(1.6, WIDE, abs(q.x)).mul(0.55)).toVar(), sheet = smoothstep(0, 0.16, body).mul(smoothstep(0.62, 0.2, body).mul(0.7).add(0.3)).mul(smoothstep(-0.05, 0.12, up));
        o.glow.addAssign(soot(body.mul(0.8).add(0.5)).mul(sheet).mul(3.4).mul(v.bright).mul(v.burns));
      });
    }
  });
});
