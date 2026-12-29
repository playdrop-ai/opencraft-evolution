/**
 * The land beyond the real blocks (`core/far-round.ts`): bent nets with a tone at every corner. Close to its near end, which on a
 * phone is sixty blocks away, flat tones would look like clay. So crowns get lumps of leaves and a torn rim, rock gets ribs, turf
 * gets patches, and water is water: dark, almost smooth, and a mirror of the sky like the lake that it goes on from. Ground goes
 * on in the steps of the blocks before it (`far-steps.ts`), and its tones are those of the photos on them (`far-tones.ts`).
 */
import * as THREE from "three/webgpu";
import type { FrameNodes } from "../../types";
import { cell } from "./cell";
import { gradeOf, steps } from "./far-steps";
import { shownColour } from "./far-tones";
import { useCell } from "./surface";
import { Discard, Fn, cameraPosition, clamp, cross, dFdx, dFdy, dot, float, length, max, min, mix, normalize, normalLocal, positionWorld, smoothstep, step, texture, vec2, vec3, vec4, type N } from "./tsl";

const least = (c: readonly number[]): number => Math.min(...c), greyness = (c: readonly number[]): number => least(c) / Math.max(...c);
/**
 * Metres that ground of the net asks further out for its shadow. It runs through the middle of the steps, and the map of the land holds real blocks that
 * are loaded but not drawn there. Their upper halves stood over the net and laid black slabs on it. Crowns lie as near to their own leaf cubes.
 */
const OUT = { ground: 3, crown: 1.2 } as const;

/** `tone.w` tells what a corner is (`KIND` in core/far-tile.ts): 1 land, 0.5 water, 0.38 the hem of a tile, 0.33 built, 0.25 a trunk, 0 a crown. `columns`: see `steps`. */
export function farMaterial(tone: N, light: N, noise: THREE.Texture, nodes: FrameNodes, columns = 0): THREE.Material {
  const SNOW = shownColour("snow_block", "top"), ROCK = shownColour("stone", "side"), EARTH = shownColour("dirt", "side"), grey = Math.min(greyness(SNOW), greyness(ROCK));
  const m = new THREE.MeshStandardNodeMaterial(); m.name = "real-far-land"; m.fog = false;
  m.colorNode = Fn(() => {
    // Square roots are stored, and they are what runs from corner to corner.
    const raw = tone.rgb.mul(tone.rgb).toVar(), color = raw.toVar();
    const p = positionWorld.toVar(), n = normalize(normalLocal).toVar(), to = cameraPosition.sub(p).toVar(), dist = to.length().toVar(), v = to.div(dist).toVar(), kind = tone.w.toVar();
    const crown = step(kind, 0.12).toVar(), soil = step(0.345, kind).toVar(), wet = step(0.42, kind).mul(smoothstep(0.8, 0.62, kind)).toVar(), hem = soil.mul(step(kind, 0.42)).toVar(), land = smoothstep(0.8, 0.96, kind).toVar();
    // A hem hangs where the real land lies a little lower. It stands for ground that one would see from above, not for a wall.
    n.assign(normalize(mix(n, vec3(n.x.mul(0.3), 1, n.z.mul(0.3)), hem)));
    const steep = smoothstep(0.93, 0.72, n.y).mul(crown.oneMinus()).toVar();
    const slant = p.xz.add(p.y.mul(vec2(0.71, 0.53))).toVar(), big: N = texture(noise, slant.mul(0.031)).toVar(), turn = smoothstep(0.35, 0.65, n.x.abs().div(n.x.abs().add(n.z.abs()).add(1e-3)));
    // Two upright planes, or the ground's own: one slanted plane for all would draw a crown out into streaks.
    const on = (k: number, off: number): N => mix(texture(noise, slant.mul(k).add(off)), mix(texture(noise, vec2(p.x, p.y.add(p.z.mul(0.3))).mul(k).add(off)), texture(noise, vec2(p.z, p.y.add(p.x.mul(0.3))).mul(k).add(off + 0.21)), turn), crown);
    const mid = on(0.147, 0.37).toVar(), small = on(0.62, 0.11).toVar(), sprays = on(0.25, 0.43).toVar();
    // The blocks that the net stands for. The slope of the triangle itself is asked, for that of its corners is bent and would let the steps swim.
    const grade = gradeOf(cross(dFdx(p), dFdy(p)), n), size = float(1).div(max(dist.mul(max(length(dFdx(v)), length(dFdy(v)))), 1e-4)).toVar(), cut = steps(p, v, grade, size, columns).toVar();
    // A corner of the net tells of four blocks at once, so snow would melt into rock over the width of a house. It lies where it can, and ends there.
    const low = min(raw.r, min(raw.g, raw.b)).toVar(), white = clamp(low.sub(least(ROCK)).div(least(SNOW) - least(ROCK)), 0, 1).toVar();
    const pale = smoothstep(grey - 0.1, grey - 0.02, low.div(max(max(raw.r, max(raw.g, raw.b)), 1e-3))).mul(smoothstep(0.12, 0.3, white)).mul(soil).toVar();
    const holds = smoothstep(0.46, 0.54, white.add(big.g.sub(0.5).mul(0.35)).add(mid.b.sub(0.5).mul(0.5)).add(small.g.sub(0.5).mul(0.3)).add(n.y.sub(0.86).mul(0.9))), snowy = pale.mul(holds).toVar();
    color.assign(mix(color, mix(vec3(...ROCK), vec3(...SNOW), holds), pale));
    // The side of a block shows what lies under turf and snow. Turf hangs far over it, and snow is blown against it.
    const green = clamp(raw.g.sub(max(raw.r, raw.b)).div(max(raw.g, 1e-3)).mul(6), 0, 1), below = mix(mix(color.mul(0.94), vec3(...EARTH), green.mul(0.4)), vec3(...ROCK), snowy.mul(0.5));
    color.assign(mix(color, below, cut.w.mul(land)));
    // The normals of a crown lean upward, as leaves do. Taken back, they tell how near its rim a place is, and the rim is torn into sprays.
    const flat = max(vec2(n.x, n.z).length(), 1e-3).toVar(), body = normalize(vec3(n.x.div(flat), clamp(n.y.div(flat).sub(0.91).mul(1.3), -3, 3), n.z.div(flat))), rim = dot(body, v).toVar();
    Discard(crown.greaterThan(0.5).and(rim.lessThan(sprays.g.mul(-1.15).add(small.r.mul(0.3)).add(0.8))));
    const lumps = mid.g.mul(0.2).add(small.g.mul(0.25)).add(sprays.g.mul(0.55)).toVar(), bump = vec3(mid.r, mid.b, mid.a).mul(0.6).add(vec3(small.r, small.b, small.a).mul(0.4)).sub(0.5).toVar();
    const ribs = vec3(big.r.sub(0.5).mul(1.7).add(mid.r.sub(0.5)), big.b.sub(0.5).mul(0.7), big.a.sub(0.5).mul(1.7).add(mid.a.sub(0.5))).toVar();
    // Ripples wide enough to be seen from here. They calm down with distance, where a pixel holds many of them.
    const drift: N = texture(noise, p.xz.mul(vec2(0.083, 0.131)).add(nodes.time.mul(0.006))).toVar(), wave = vec3(drift.r.sub(0.5), 0, drift.a.sub(0.5)).mul(smoothstep(200, 40, dist).mul(0.05).add(0.012));
    // Patches move a tone about its mean and never the mean itself. Snow has the least of them.
    const patches = mix(big.g.mul(0.5).add(mid.b.mul(0.36)).add(0.57), big.r.mul(0.5).add(small.b.mul(0.5)).add(0.5), steep), ground = color.mul(mix(patches, float(1), snowy.mul(0.75))).toVar();
    const leaves = color.mul(smoothstep(0.34, 0.66, lumps).mul(1.15).add(0.2)).mul(smoothstep(-1.1, 0.35, body.y).mul(0.55).add(0.45)).toVar();
    // Tops and sides of blocks take light as they look. Where they are too small to be told apart their ways are averaged, and the shorter that mean is, the less of the sun it catches.
    const mean = max(length(cut.xyz), 1e-3).toVar(), base = normalize(mix(n, cut.xyz.div(mean), land)).toVar(), rough = steep.mul(land.mul(-0.5).add(0.75));
    const way = normalize(mix(mix(base.add(ribs.mul(rough)).add(bump.mul(0.35)), n.add(bump.mul(1.9)), crown), vec3(0, 1, 0).add(wave), wet)).toVar();
    cell.sky.assign(light.x); cell.lamp.assign(light.yzw); cell.open.assign(mix(float(1), lumps.mul(1.1).add(0.3).min(1), crown)); cell.thin.assign(crown.mul(0.22)); cell.relief.assign(mix(mix(float(1), mean.min(1), land), lumps.mul(0.9).add(0.45).min(1), crown));
    cell.normal.assign(way); cell.face.assign(mix(n, vec3(0, 1, 0), wet)); cell.rough.assign(mix(float(0.95), float(0.09), wet)); cell.metal.assign(0); cell.glow.assign(vec3(0));
    cell.sunk.assign(mix(float(OUT.crown), float(OUT.ground).mul(wet.oneMinus()), soil));
    return vec4(max(mix(mix(ground, leaves, crown), vec3(0.006, 0.02, 0.026), wet), vec3(0.003)), 1);
  })();
  useCell(m, nodes, true);
  return m;
}
