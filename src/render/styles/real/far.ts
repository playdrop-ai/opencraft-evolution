/**
 * The land beyond the real blocks (`core/far-round.ts`): bent nets with a tone at every corner. Close to its near end, which on a
 * phone is sixty blocks away, flat tones would look like clay. So crowns get lumps of leaves and a torn rim, rock gets ribs, turf
 * gets patches, and water is water: dark, almost smooth, and a mirror of the sky like the lake that it goes on from.
 */
import * as THREE from "three/webgpu";
import type { FrameNodes } from "../../types";
import { cell } from "./cell";
import { useCell } from "./surface";
import { Discard, Fn, cameraPosition, clamp, dot, float, max, min, mix, normalize, normalLocal, positionWorld, smoothstep, step, texture, vec2, vec3, vec4, type N } from "./tsl";

/** Drawn colours as they are outside: leaves and grass far darker and duller than paint, rock, sand and snow nearly as light. */
function natural(color: N): N {
  const most = max(color.r, max(color.g, color.b)).toVar(), dye = most.sub(min(color.r, min(color.g, color.b))).div(max(most, 1e-3)), duller = mix(vec3(color.dot(vec3(0.3, 0.6, 0.1))), color, 0.55);
  return duller.mul(mix(vec3(0.78, 0.78, 0.76), vec3(0.72, 0.72, 0.38), smoothstep(0.1, 0.8, dye)));
}

/** `tone.w` tells what a corner is: 1 land, 0.5 water, 0.25 a trunk, 0 a crown. */
export function farMaterial(tone: N, light: N, noise: THREE.Texture, nodes: FrameNodes): THREE.Material {
  const m = new THREE.MeshStandardNodeMaterial(); m.name = "real-far-land"; m.fog = false;
  m.colorNode = Fn(() => {
    // Close enough to the curve of a screen, and the same in every style.
    const raw = tone.rgb.mul(tone.rgb).toVar(), color = natural(raw).toVar();
    const p = positionWorld.toVar(), n = normalize(normalLocal).toVar(), to = cameraPosition.sub(p).toVar(), dist = to.length().toVar(), v = to.div(dist).toVar(), kind = tone.w.toVar();
    const crown = step(kind, 0.12).toVar(), wet = step(0.3, kind).mul(smoothstep(0.8, 0.62, kind)).toVar(), steep = smoothstep(0.93, 0.72, n.y).mul(crown.oneMinus()).toVar();
    const slant = p.xz.add(p.y.mul(vec2(0.71, 0.53))).toVar(), big: N = texture(noise, slant.mul(0.031)).toVar(), turn = smoothstep(0.35, 0.65, n.x.abs().div(n.x.abs().add(n.z.abs()).add(1e-3)));
    // Two upright planes, or the ground's own: one slanted plane for all would draw a crown out into streaks.
    const on = (k: number, off: number): N => mix(texture(noise, slant.mul(k).add(off)), mix(texture(noise, vec2(p.x, p.y.add(p.z.mul(0.3))).mul(k).add(off)), texture(noise, vec2(p.z, p.y.add(p.x.mul(0.3))).mul(k).add(off + 0.21)), turn), crown);
    const mid = on(0.147, 0.37).toVar(), small = on(0.62, 0.11).toVar(), sprays = on(0.25, 0.43).toVar();
    // Turf and leaves of the real blocks are warmer than those of the drawn looks, and sand is less yellow.
    const greener = clamp(raw.g.sub(max(raw.r, raw.b)).div(max(raw.g, 1e-3)).mul(4), 0, 1), yellow = clamp(raw.r.sub(raw.b).div(max(raw.r, 1e-3)).mul(2.5), 0, 1).mul(greener.oneMinus()).mul(smoothstep(0.25, 0.5, raw.r));
    color.mulAssign(mix(mix(vec3(1), vec3(0.92, 0.85, 0.9), yellow), mix(vec3(1.12, 0.96, 0.7), vec3(1.2, 0.98, 0.52), crown), greener));
    // A corner of the net tells of four blocks at once, so snow would melt into rock over the width of a house. It lies where it can, and ends there.
    const least = min(raw.r, min(raw.g, raw.b)).toVar(), pale = smoothstep(0.86, 0.94, least.div(max(max(raw.r, max(raw.g, raw.b)), 1e-3))).mul(smoothstep(0.3, 0.42, least)).mul(crown.oneMinus()).toVar();
    const holds = smoothstep(0.46, 0.54, least.add(big.g.sub(0.5).mul(0.35)).add(mid.b.sub(0.5).mul(0.5)).add(small.g.sub(0.5).mul(0.3)).add(n.y.sub(0.86).mul(0.9)));
    color.assign(mix(color, mix(vec3(0.17, 0.158, 0.142), vec3(0.62, 0.64, 0.66), holds), pale));
    // The normals of a crown lean upward, as leaves do. Taken back, they tell how near its rim a place is, and the rim is torn into sprays.
    const flat = max(vec2(n.x, n.z).length(), 1e-3).toVar(), body = normalize(vec3(n.x.div(flat), clamp(n.y.div(flat).sub(0.91).mul(1.3), -3, 3), n.z.div(flat))), rim = dot(body, v).toVar();
    Discard(crown.greaterThan(0.5).and(rim.lessThan(sprays.g.mul(-1.15).add(small.r.mul(0.3)).add(0.8))));
    const lumps = mid.g.mul(0.2).add(small.g.mul(0.25)).add(sprays.g.mul(0.55)).toVar(), bump = vec3(mid.r, mid.b, mid.a).mul(0.6).add(vec3(small.r, small.b, small.a).mul(0.4)).sub(0.5).toVar();
    const ribs = vec3(big.r.sub(0.5).mul(1.7).add(mid.r.sub(0.5)), big.b.sub(0.5).mul(0.7), big.a.sub(0.5).mul(1.7).add(mid.a.sub(0.5))).toVar();
    // Ripples wide enough to be seen from here. They calm down with distance, where a pixel holds many of them.
    const drift: N = texture(noise, p.xz.mul(vec2(0.083, 0.131)).add(nodes.time.mul(0.006))).toVar(), wave = vec3(drift.r.sub(0.5), 0, drift.a.sub(0.5)).mul(smoothstep(200, 40, dist).mul(0.05).add(0.012));
    const land = color.mul(mix(big.g.mul(0.5).add(mid.b.mul(0.36)).add(0.57), big.r.mul(0.5).add(small.b.mul(0.5)).add(0.5), steep)).toVar(), leaves = color.mul(smoothstep(0.34, 0.66, lumps).mul(1.15).add(0.2)).mul(smoothstep(-1.1, 0.35, body.y).mul(0.55).add(0.45)).toVar();
    const way = normalize(mix(mix(n.add(ribs.mul(steep.mul(0.75))).add(bump.mul(0.35)), n.add(bump.mul(1.9)), crown), vec3(0, 1, 0).add(wave), wet)).toVar();
    cell.sky.assign(light.x); cell.lamp.assign(light.yzw); cell.open.assign(mix(float(1), lumps.mul(1.1).add(0.3).min(1), crown)); cell.thin.assign(crown.mul(0.22)); cell.relief.assign(mix(float(1), lumps.mul(0.9).add(0.45).min(1), crown));
    cell.normal.assign(way); cell.face.assign(mix(n, vec3(0, 1, 0), wet)); cell.rough.assign(mix(float(0.95), float(0.09), wet)); cell.metal.assign(0); cell.glow.assign(vec3(0));
    return vec4(max(mix(mix(land, leaves, crown), vec3(0.006, 0.02, 0.026), wet), vec3(0.003)), 1);
  })();
  useCell(m, nodes, true);
  return m;
}
