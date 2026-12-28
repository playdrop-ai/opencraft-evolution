/**
 * Water as poured glass. Its colour steps with depth, and the borders between steps are smooth curves instead of block
 * corners. Swells lie at two depths inside the glass and slide past each other as you walk; ripples on top are inlaid in
 * brass and flash where the sun meets them. Rings leave every bank. Seen along, the glass mirrors the panes of the sky.
 * One texture tap for depth, two for movement, a third and the mirror on desktop: cheap on phones.
 */
import * as THREE from "three/webgpu";
import { BLOCK } from "../../../content/blocks";
import { uniformArray } from "three/tsl";
import { CRYSTAL_GLOW } from "../../../art/bible";
import { Fn, If, Loop, abs, clamp, dot, float, floor, fract, fwidth, hash3, int, length, log2, max, min, mix, normalize, reflect, rgb, select, sin, smoothstep, vec2, vec3, vec4 } from "../../core/tsl";
import { BED_UNKNOWN, bedKeep, lampPeak } from "../../core/hush";
import { waterBelow } from "../../core/water-map";
import type { N } from "../../types";
import { brassPaint, cutField, markTap, noiseTap, onBrass } from "./enamel";
import { bareMaterial, viewNormal } from "./light";
import { PATTERN_SPAN, layerOf } from "./marks";
import type { ToonKit } from "./terrain";
import { MIRRORED, type WorldScan } from "./scan";
import { MIRRORED_LIGHTS, type LightsOnWater } from "../../core/camps";

/** Blocks of depth at which the glaze gets one pour thicker. */
const DEPTHS = [1.45, 3.1, 5.6] as const;
const POND = ["#86D3D6", "#3DA6C2", "#1D74A2", "#1B4A7E"] as const;
/** A glowing lake is deepest in the middle: a bright rim, a clear green pool, then blue-green, then night blue. */
const SPRING = ["#C9FFE2", "#4FD3B4", "#159596", "#0F6480"] as const;
/** Lava: cooled skin, the red under it, orange, and the yellow of the cracks. */
const MOLTEN = ["#6E2318", "#C23A17", "#F47A22", "#FFD15A"] as const;
/** Blocks from the bank at which it gets a step deeper, on top of what its own depth does. */
const SPRING_STEPS = [0.62, 1.9, 3.7] as const;

/** The road a lamp lays over the water, from its heart to its edge. */
const ROAD = ["#FFD27A", "#E8772E"] as const;
/** Where that road ends toward the eye: how much steeper one looks down there than where a still mirror shows the lamp. */
const ROAD_END = 2.4;

export function waterMaterial(kit: ToonKit, scan: WorldScan, lights: LightsOnWater): THREE.NodeMaterial {
  const { vertex: v, light, nodes, marks } = kit, m = bareMaterial("toon-water");
  const columns: N = uniformArray(scan.mirrored.place, "vec4"), kinds: N = uniformArray(scan.mirrored.kind, "vec4");
  const fires: N = uniformArray(lights.spots, "vec4");
  m.transparent = true;
  m.depthWrite = true;
  m.side = THREE.DoubleSide;
  m.positionNode = v.position;
  m.normalNode = viewNormal(v.normal);
  m.fragmentNode = Fn(() => {
    const at = v.worldPosition.xz.toVar(), t = nodes.time, spring = v.block.equal(int(BLOCK.glowspring)).toVar(), hot = v.block.equal(int(BLOCK.lava)).toVar();
    const drift = noiseTap(marks, at.add(vec2(t.mul(0.32), t.mul(0.19))), 21).toVar();
    const px = max(fwidth(at.x), fwidth(at.y)).toVar();

    // Depth and distance to the bank are stored per column and read with smoothing, which rounds every contour. Cave
    // water has no column.
    const { known, depth, shore } = waterBelow(scan.water, v, at.add(drift.xy.sub(0.5).mul(0.5)));
    const w = clamp(px.mul(0.8), 0.015, 0.6).toVar();
    const past = (edge: number) => smoothstep(float(edge).sub(w), float(edge).add(w), depth);

    const pours = (set: readonly string[]) => {
      const c = mix(rgb(set[0]), rgb(set[1]), past(DEPTHS[0])).toVar();
      c.assign(mix(c, rgb(set[2]), past(DEPTHS[1])));
      return mix(c, rgb(set[3]), past(DEPTHS[2]));
    };
    const glaze = select(spring.or(hot), vec3(1), pours(POND)).toVar();

    // Swells: long lenses, one tone up or one tone down, that ride the current and bend with it. A second, finer set
    // crosses them and carries the flecks that catch the light.
    const bend = drift.wx.sub(0.5).mul(vec2(0.9, 0.6)), cut = (f: N) => cutField(f, px, PATTERN_SPAN).toVar();
    // How far a ray moves sideways per block of depth, as glass bends it.
    const toCam = normalize(nodes.cameraPos.sub(v.worldPosition)).toVar(), slip = toCam.xz.div(max(abs(toCam.y), 0.28)).div(-1.4).toVar();
    const slow = markTap(marks, at.add(slip.mul(0.75)).mul(0.62).add(bend).add(vec2(t.mul(0.16), t.mul(0.05))), int(layerOf("swell")));
    const fine = kit.lean ? slow : markTap(marks, at.add(slip.mul(0.12)).mul(1.15).sub(bend.yx.mul(0.6)).add(vec2(t.mul(-0.1), t.mul(0.2))), int(layerOf("swell")));
    const calm = smoothstep(0.7, 2.2, shore).toVar();
    const down = cut(slow.x).mul(calm), up = cut(slow.y).mul(calm), flecks = cut(fine.z).toVar();

    // Ripples: long strips of brass that run side by side with the current, swell in the middle and end in points.
    const flow = at.y.mul(0.46).add(at.x.mul(0.1)).add(drift.x.mul(1.1)).add(drift.w.mul(0.2)).sub(t.mul(0.07)).toVar(), rate = fwidth(flow).max(1e-4);
    const strip = smoothstep(0.4, 0.72, drift.z).mul(0.05).mul(calm).toVar(), breadth = strip.div(px).toVar();
    const crest = smoothstep(0.7, -0.7, abs(fract(flow).sub(0.5)).div(rate).sub(breadth)).mul(smoothstep(0.25, 0.9, breadth)).toVar();

    const seen = light.visibility(v.worldPosition, v.normal, v.sky);
    const steps = light.steps(light.energy(v.normal, seen, v.sky, drift.z.sub(0.5)));
    const sky = light.skyTint(steps, v.sky).toVar(), lamp = light.lampPools(v.blockLight, drift.x.sub(0.5)), all = sky.add(lamp.color).toVar();

    /**
     * A glowing lake is lit from below. Its steps follow the bank. Veins of light run slowly through it, bubbles climb to
     * the top and open as rings, and the crystals that stand over it hang in it as long broken strokes.
     */
    const shine = vec3(0).toVar(), bright = float(0).toVar();
    If(spring, () => {
      const off = max(shore.add(drift.x.sub(0.5).mul(1.5)), 0).toVar(), sw = clamp(px, 0.02, 0.5).toVar();
      const step = (edge: number) => smoothstep(float(edge).sub(sw), float(edge).add(sw), off);
      const pool = mix(rgb(SPRING[0]), rgb(SPRING[1]), step(SPRING_STEPS[0])).toVar();
      pool.assign(mix(pool, rgb(SPRING[2]), step(SPRING_STEPS[1])));
      pool.assign(mix(pool, rgb(SPRING[3]), step(SPRING_STEPS[2])));
      // Veins: the line where a slow field crosses its middle, thick and thin by a second field.
      const sunk = at.add(slip.mul(0.9)), n = noiseTap(marks, sunk.add(vec2(t.mul(0.11), t.mul(-0.07))), 19, 0).toVar(), m2 = noiseTap(marks, sunk.mul(1.7).sub(vec2(t.mul(0.09), t.mul(0.05))), 23, 0).toVar();
      // Where a vein runs out it ends, for one thinner than a pixel breaks up into dots.
      const line = (f: N, half: N): N => smoothstep(half.max(0.002).add(sw.mul(0.05)), half.max(0.002), abs(f.sub(0.5))).mul(smoothstep(sw.mul(0.02), sw.mul(0.06).add(0.003), half));
      const veins = max(line(n.x, m2.z.mul(0.05).sub(0.008)), line(m2.y, n.w.mul(0.036).sub(0.008)).mul(0.7)).mul(smoothstep(0.5, 0.16, px)).toVar();
      pool.assign(mix(pool, rgb(SPRING[0]).mul(0.94), veins.mul(0.62)));
      // Bubbles, one to a patch of water, each at its own time.
      const spot = at.mul(0.9), patch = floor(spot).toVar(), luck = vec3(hash3(vec3(patch, 1)), hash3(vec3(patch, 7)), hash3(vec3(patch, 13))).toVar();
      const age = fract(t.mul(luck.z.mul(0.1).add(0.1)).add(luck.x.mul(7))).toVar(), deep = smoothstep(0.82, 0, age).mul(1.5);
      const away = length(fract(spot.add(slip.mul(deep))).sub(luck.xy.mul(0.4).add(0.3))).div(0.9).toVar(), opened = smoothstep(0.82, 1, age).toVar();
      const size = mix(float(0.05).mul(age.mul(0.7).add(0.5)), float(0.3), opened), rim = smoothstep(px, px.negate(), abs(away.sub(size)).sub(0.014)), ball = smoothstep(px, px.negate(), away.sub(size)).mul(0.45);
      const bubble = mix(max(ball, rim), rim, opened).mul(opened.oneMinus()).mul(select(luck.y.lessThan(0.4), float(1), float(0))).mul(smoothstep(0.09, 0.03, px)).toVar();
      pool.assign(mix(pool, rgb("#EFFFF2"), bubble.mul(0.85)));
      // The crystals over it. A ray that glances off the water runs on in the plane of the eye, so a column shows wherever
      // that plane meets it, stretched toward the eye by every ripple.
      const level = float(0).toVar(), hue = vec3(0).toVar(), way = v.worldPosition.xz.sub(nodes.cameraPos.xz).toVar(), run = length(way).max(0.05).toVar(), ahead = way.div(run).toVar();
      const climb = nodes.cameraPos.y.sub(v.worldPosition.y).max(0).div(run).toVar(), sway = sin(run.mul(2.1).add(t.mul(0.7)).add(drift.y.mul(9))).mul(0.12).add(drift.w.sub(0.5).mul(0.9)).toVar();
      Loop(MIRRORED, ({ i }: { i: N }) => {
        const place = columns.element(i), kind = kinds.element(i), to = place.xy.sub(v.worldPosition.xz), far = dot(to, ahead).toVar();
        const aside = abs(to.x.mul(ahead.y).sub(to.y.mul(ahead.x)).add(sway)), height = v.worldPosition.y.add(far.mul(climb)), soft = far.mul(0.012).add(sw.mul(0.6)).add(0.02);
        const inside = smoothstep(soft, soft.negate(), aside.sub(kind.y.mul(0.8))).mul(smoothstep(place.z.sub(2.5), place.z.sub(0.5), height)).mul(smoothstep(place.w.add(5), place.w.add(0.5), height)).mul(smoothstep(0.1, 0.8, far)).toVar();
        const own = select(kind.x.equal(float(BLOCK.glow_crystal)), rgb(CRYSTAL_GLOW.glow_crystal.color), select(kind.x.equal(float(BLOCK.diamond_ore)), rgb("#4FE6E0"), rgb(CRYSTAL_GLOW.umbrite_ore.color)));
        If(inside.greaterThan(level), () => { level.assign(inside); hue.assign(own); });
      });
      // Broken by the ripples into strokes that lie across it.
      const beat = fract(run.mul(1.25).add(drift.y.mul(2.2)).add(drift.x).sub(t.mul(0.16))).toVar(), fall = fwidth(run).mul(1.25).add(0.03);
      const stroke = smoothstep(fall.negate(), fall, abs(beat.sub(0.5)).negate().add(0.33)).toVar();
      pool.assign(mix(pool, hue, level.mul(mix(float(0.12), float(0.88), stroke))));
      glaze.assign(pool); shine.assign(pool.mul(0.62)); bright.assign(max(veins.mul(0.5), max(level, bubble)));
    });

    // Lava creeps: plates of dark skin that part along bright cracks, in four flat steps. On a fall they stretch downward.
    If(hot, () => {
      const fall = v.normal.y.abs().lessThan(0.5), place = select(fall, vec2(v.worldPosition.x.add(v.worldPosition.z), v.worldPosition.y.mul(0.3).add(t.mul(0.16))), at).toVar();
      const slow = noiseTap(marks, place.add(vec2(t.mul(0.05), t.mul(0.03))), 17, 0).toVar(), warp = slow.xy.sub(0.5).mul(1.6), n = noiseTap(marks, place.mul(1.5).add(warp).sub(vec2(t.mul(0.03), t.mul(0.04))), 23, 0).toVar();
      const heat = abs(n.x.sub(0.5)).mul(5).oneMinus().max(0).mul(0.62).add(abs(slow.w.sub(0.5)).mul(4).oneMinus().max(0).mul(0.5)).add(sin(t.mul(0.7).add(slow.z.mul(9))).mul(0.04)).toVar();
      const hw = max(fwidth(heat).mul(0.75), 0.004).toVar(), over = (edge: number): N => smoothstep(hw.negate(), hw, heat.sub(edge));
      glaze.assign(mix(mix(mix(rgb(MOLTEN[0]), rgb(MOLTEN[1]), over(0.22)), rgb(MOLTEN[2]), over(0.5)), rgb(MOLTEN[3]), over(0.8)));
      shine.assign(glaze); bright.assign(1);
    });

    // Mirror of the sky, in one step only: seen flat on, water shows its depth; seen along, it shows the sky.
    const lean = vec3(drift.y.sub(0.5), 0, drift.w.sub(0.5)).mul(0.5).toVar(), flatness = abs(dot(toCam, normalize(v.normal.add(lean.mul(0.35))))).toVar();
    const fa = fwidth(flatness).mul(0.8).add(0.004);
    // In the evening the sky is worth more than the bed: its panes reach toward the eye, broken into long strokes.
    const evening = light.low.mul(v.sky).toVar(), stroke = drift.x.add(sin(at.x.mul(0.35).add(at.y.mul(1.9)).add(drift.w.mul(7)).sub(t.mul(0.25))).mul(0.17)).toVar();
    const near = smoothstep(fa, fa.negate(), flatness.sub(0.3).sub(stroke.sub(0.5).mul(0.62)));
    const mirror = max(smoothstep(fa, fa.negate(), flatness.sub(0.2)).mul(0.42).add(smoothstep(fa, fa.negate(), flatness.sub(0.1)).mul(0.25)).mul(evening.mul(0.35).add(1)), near.mul(evening).mul(0.66)).toVar();

    // How much of the bed shows is the same in all styles. What falls stands white before the rock. A thin pour is a pale
    // one: it glows where the bed comes through, or the shallows would turn grey.
    const bed = select(spring.or(hot), float(BED_UNKNOWN), depth).toVar(), kept = bedKeep(bed, v.worldPosition.sub(nodes.cameraPos).length().div(abs(v.worldPosition.y.sub(nodes.cameraPos.y)).max(0.05)).mul(bed)).toVar();
    const clear = max(kept.oneMinus(), select(v.normal.y.greaterThan(0.5), float(0), float(0.84)));
    const color = glaze.mul(all).mul(kept.mul(kept).mul(0.9).add(1)).toVar();
    // Blue glass over yellow sand is grey. So past the shallows a sheen of clear blue lies on the water, as it does under an
    // open sky, and hides a third of what red comes up.
    const sheen = past(0.8).mul(select(known.and(spring.or(hot).not()).and(v.normal.y.greaterThan(0.5)), float(0.36), float(0))).mul(nodes.daylight).toVar();
    color.assign(mix(color, rgb("#1F9FDC").mul(all), sheen.mul(kept)));
    color.mulAssign(up.mul(0.2).sub(down.mul(0.14)).add(1));
    const above = mix(light.tint.haze, light.tint.horizon, 0.4).toVar();
    if (!kit.lean) If(mirror.greaterThan(0.05).and(v.sky.greaterThan(0.3)), () => {
      // The mirror bends in steps too: one tilt per swell, so the panes of the clouds break along the drawn lines.
      const tilt = vec3(drift.y.sub(0.5).mul(0.1), 1, drift.w.sub(0.5).mul(0.1)).add(vec3(up.sub(down).mul(0.035), 0, 0));
      const seenIn = reflect(toCam.negate(), normalize(tilt)).toVar();
      above.assign(light.backdrop(normalize(vec3(seenIn.x, abs(seenIn.y).max(0.02), seenIn.z)), true).mul(0.96));
    });
    color.assign(mix(color, above, mirror.mul(select(spring, float(0.3), float(1)))));

    // The road of the sun or moon: flecks light up along it, one after the other, and die away to the sides.
    const wet = normalize(v.normal.add(lean.mul(0.6))), aim = dot(wet, normalize(toCam.add(nodes.sunDir))).toVar();
    const twinkle = fract(drift.w.mul(3).add(t.mul(0.13))), road = smoothstep(0.86, 0.985, aim);
    const lit = flecks.mul(smoothstep(0, 0.1, road.sub(twinkle.mul(0.85).add(0.16)))).mul(steps.light).toVar();
    color.assign(mix(color, light.tint.glow, lit.mul(mix(float(0.6), float(0.85), nodes.daylight))));
    color.addAssign(light.tint.glow.mul(smoothstep(0.9945, 0.996, aim)).mul(steps.light).mul(0.5));
    // Ripples laid in brass. Each is a thin strip that lights up when the half vector stands square to it, then goes dark.
    const across = abs(normalize(toCam.add(nodes.sunDir)).x.add(drift.y.sub(0.5).mul(0.7))), flare = smoothstep(0.2, 0.08, across).mul(steps.light).toVar();
    const inlay = mix(mix(brassPaint.mid, brassPaint.light, 0.6).mul(onBrass(all)), light.tint.glow, flare.mul(0.85));
    color.assign(mix(color, inlay, crest.mul(select(spring, float(0.35), float(0.8))).mul(mix(float(0.45), float(1), nodes.daylight)).mul(select(hot, float(0), float(1)))));
    // Lamps scatter over the same flecks.
    color.addAssign(brassPaint.light.mul(lamp.color).mul(max(flecks, crest)).mul(1.1));

    // Lamps on the far bank. Each lays a few strokes of enamel on the water where a still mirror would show it, gold in the
    // middle and ember at the rims. Toward the eye they grow shorter and dimmer and end long before it; far lamps give less.
    const paved = float(0).toVar(), heart = float(0).toVar(), dark = nodes.daylight.oneMinus().toVar();
    If(dark.greaterThan(0.2).and(spring.or(hot).not()).and(v.normal.y.greaterThan(0.5)).and(v.sky.greaterThan(0.2)), () => {
      const way = v.worldPosition.xz.sub(nodes.cameraPos.xz).toVar(), run = length(way).max(0.05).toVar(), ahead = way.div(run).toVar(), climb = nodes.cameraPos.y.sub(v.worldPosition.y).max(0.1).div(run).toVar();
      Loop(MIRRORED_LIGHTS, ({ i }: { i: N }) => {
        const fire = fires.element(i), to = fire.xz.sub(v.worldPosition.xz), far = dot(to, ahead).toVar();
        // 1 where the mirror stands right, more toward the eye. Equal steps of its logarithm look equally long, near and far.
        const tilt = far.max(0.01).mul(climb).div(fire.y.sub(v.worldPosition.y).max(0.4)).toVar();
        If(far.greaterThan(0.4).and(tilt.greaterThan(0.3)).and(tilt.lessThan(ROAD_END)).and(fire.w.greaterThan(0.01)), () => {
          const pace = log2(tilt).mul(4).add(drift.y.sub(0.5).mul(0.5)).sub(t.mul(0.12)).toVar(), id = floor(pace), u = fract(pace).sub(0.5).mul(2.8).toVar(), roll = vec2(hash3(vec3(id, fire.x, 1)), hash3(vec3(id, fire.x, 7))).toVar();
          const stands = smoothstep(0.3, 0.75, tilt).mul(smoothstep(ROAD_END, 0.9, tilt)).toVar(), left = stands.mul(smoothstep(84, 20, run.add(far)).mul(0.45).add(0.55)).mul(fire.w).mul(1.2).min(1).toVar();
          const half = run.mul(0.027).add(0.45).mul(roll.x.mul(0.6).add(0.7)).mul(stands).mul(max(u.mul(u).oneMinus(), 0).sqrt()).toVar(), aside = abs(to.x.mul(ahead.y).sub(to.y.mul(ahead.x)).add(roll.y.sub(0.5).mul(run.mul(0.02).add(0.25)))), soft = run.mul(0.0016).add(0.006).toVar();
          paved.assign(max(paved, smoothstep(soft, soft.negate(), aside.sub(half)).mul(smoothstep(0, soft, half)).mul(left)));
          heart.assign(max(heart, smoothstep(soft, soft.negate(), aside.sub(half.mul(0.5))).mul(smoothstep(0.4, 0.7, left))));
        });
      });
      paved.mulAssign(dark);
    });
    color.assign(mix(color, mix(rgb(ROAD[1]), rgb(ROAD[0]), heart).mul(light.lamp), paved.mul(0.88)));

    // Banks: a cream line where glaze meets land, then rings that leave it, thinner and more broken as they go.
    const sw = clamp(px.mul(0.9), 0.008, 0.3).toVar(), reach = shore.add(drift.x.sub(0.5).mul(0.34)).toVar();
    const lip = smoothstep(sw, sw.negate(), reach.sub(0.36)).mul(smoothstep(0.5, 0.16, sw));
    const phase = reach.mul(1.25).sub(t.mul(0.24)).toVar(), pw = fwidth(phase).mul(0.8).add(0.004).toVar();
    const age = smoothstep(0.35, 2.7, reach).toVar(), thick = mix(float(0.06), float(0.012), age);
    const ring = smoothstep(pw, pw.negate(), abs(fract(phase).sub(0.5)).sub(thick)).mul(smoothstep(0.35, 0.14, pw)).mul(age.oneMinus())
      .mul(smoothstep(0, 0.03, drift.z.sub(age.mul(0.55).add(0.18))));
    const foam = select(known, max(lip, ring.mul(0.8)), float(0)).toVar();
    color.assign(mix(color, rgb("#F6EDD2").mul(all), foam.mul(0.85)));
    // What glows from below needs no lamp: here its own colour takes the place of the light that falls on it.
    color.assign(mix(color, shine.add(color.mul(0.3)), select(spring, float(1), float(0))));
    color.assign(mix(color, shine, select(hot, float(1), float(0))));

    const alpha = max(max(max(kept.mul(sheen.oneMinus()).oneMinus().max(clear), mirror), bright), max(max(foam, paved), max(lit, crest.mul(0.8))));
    // From below, the surface is a bright lid.
    const under = nodes.underwater;
    return vec4(light.fog(mix(color, light.tint.haze.mul(1.1), under.mul(0.5)), v.worldPosition, v.sky, max(lampPeak(v.blockLight), paved)), mix(alpha, float(0.8), under));
  })();
  return m;
}
