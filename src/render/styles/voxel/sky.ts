/**
 * Sky of the Voxel style: a clean gradient, a round sun in a thin halo, our broken-ring moon and a slow night veil. The
 * clouds before it are built of cubes: see clouds.ts.
 */
import * as THREE from "three/webgpu";
import type { FrameNodes, N } from "../../types";
import {
  Fn, If, abs, atan, cameraProjectionMatrix, cameraProjectionMatrixInverse, cameraViewMatrix, cameraWorldMatrix, clamp, cross, dot, exp, float, floor, fract, hash3, max, mix,
  positionGeometry, rgb, sin, smoothstep, step, texture, varying, vec2, vec3, vec4,
} from "../../core/tsl";

import { discDir, moonlit, sunlit } from "../../core/evening";
import { caveAir as sharedCaveAir, clearSky, hushCover, hushSky } from "../../core/hush";

export interface Hour { day: N; dusk: N; night: N; /** The part of the dusk that lies on the land as light: it goes with the sun. The sky keeps its own a while longer. */ gold: N }
export function hourOf(n: Pick<FrameNodes, "dayPhase" | "daylight" | "sunSide">): Hour {
  const height = sin(n.dayPhase.mul(Math.PI * 2)), dusk = exp(height.mul(height).mul(-13));
  return { day: n.daylight, dusk, night: n.daylight.oneMinus(), gold: dusk.mul(sunlit(n)) };
}

/** Smooth sky without sun, clouds or stars. Fog and reflections use it, so the far land melts into it. */
export function skyGradient(n: FrameNodes, dir: N): N {
  const { day, dusk } = hourOf(n);
  return mix(domeColor(dir, n.sunAt, day, dusk), beforeFilm(hushSky(n, dir)), hushCover(n));
}

/** Fog and every reflective material use the same sky. Its palette only needs these four inputs. */
const domeColor = Fn(([dir, sunAt, day, dusk]: N[]) => {
  const up = max(dir.y, 0), low = exp(up.mul(-5.5)), mid = exp(up.mul(-1.7));
  const noon = mix(mix(rgb("#133e98"), rgb("#1185df"), mid), rgb("#c4efff"), low.mul(low).mul(0.63)).mul(1.7);
  const dark = mix(mix(rgb("#0b1230"), rgb("#152850"), mid), rgb("#2a4a6e"), low.mul(0.8)).mul(0.62);
  const toward = dot(vec2(dir.x, dir.z).normalize(), vec2(sunAt.x, sunAt.z).normalize()).mul(0.5).add(0.5);
  // Evening: a wide band of gold around the sun that turns to coral and rose on the way round, under a violet dome.
  const near = toward.mul(toward).toVar(), band = exp(up.mul(mix(float(7), float(3.4), near)).negate());
  const dome = mix(mix(rgb("#34408f"), rgb("#5b4a9c"), near), mix(rgb("#8a78c4"), rgb("#e07d86"), near), mid);
  const warm = mix(dome, mix(rgb("#d98fa6"), rgb("#ffa23f").mul(1.5), near), band).mul(1.25);
  return mix(mix(dark, noon, day), warm, dusk.mul(mix(float(0.8), float(0.97), toward)));
}).setLayout({ name: "voxelDome", type: "vec3", inputs: [
  { name: "dir", type: "vec3" }, { name: "sunAt", type: "vec3" }, { name: "day", type: "float" }, { name: "dusk", type: "float" },
] });

/**
 * Light that the film curve turns into this colour on screen. Shared air colours are given as they should look, and the
 * curve would sink them into black.
 */
const beforeFilm = Fn(([c]: N[]): N => {
  const a = c.mul(-2.43).add(2.51), b = c.mul(-0.59).add(0.03);
  return b.mul(b).add(a.mul(c).mul(0.56)).sqrt().sub(b).div(a.mul(2)).div(0.55);
}).setLayout({ name: "voxelBeforeFilm", type: "vec3", inputs: [{ name: "colour", type: "vec3" }] });
/** Air inside the ground: far cave walls sink into it one behind the other, whatever the hour is outside. */
export const caveAir = (n: FrameNodes): N => beforeFilm(sharedCaveAir(n));

/**
 * Sky as calm water gives it back. What lies in the picture, clouds included, is read from the small picture of the bare
 * sky; the rest is the plain gradient.
 */
export function mirrored(n: FrameNodes, behind: THREE.Texture, dir: N): N {
  const seen = cameraProjectionMatrix.mul(vec4(cameraViewMatrix.mul(vec4(dir, 0)).xyz, 1)).toVar(), at = seen.xy.div(max(seen.w, 0.001)).toVar();
  const inside = step(0.05, seen.w).mul(smoothstep(1, 0.8, abs(at.x))).mul(smoothstep(1, 0.8, abs(at.y)));
  const uv = clamp(vec2(at.x.mul(0.5).add(0.5), float(0.5).sub(at.y.mul(0.5))), 0.002, 0.998);
  return mix(skyGradient(n, dir), texture(behind, uv).level(0).rgb, inside);
}

/** `bare` leaves out stars, sun and moon: that picture is what far land fades into, and no disc may shine through a hill. */
export function voxelSky(n: FrameNodes, bare = false): { mesh: THREE.Mesh; dispose(): void } {
  const m = new THREE.NodeMaterial();
  m.name = bare ? "voxel-sky-bare" : "voxel-sky"; m.depthWrite = false; m.side = THREE.DoubleSide;
  m.vertexNode = vec4(positionGeometry.xy, 1, 1);
  const ray = varying(cameraWorldMatrix.mul(vec4(cameraProjectionMatrixInverse.mul(vec4(positionGeometry.xy, 1, 1)).xyz, 0)).xyz, "v_skyRay");

  m.fragmentNode = Fn(() => {
    const dir = ray.normalize().toVar(), { dusk, night } = hourOf(n);
    const color = skyGradient(n, dir).toVar(), clear = clearSky(n).toVar();
    const s = discDir(n).normalize(), side = cross(vec3(0, 1, 0), s).normalize(), up = cross(s, side);
    const facing = max(dot(dir, s), 0), front = step(0.2, dot(dir, s)), p = vec2(dot(dir, side), dot(dir, up)).toVar(), r = p.length();

    // Night: stars in a fixed grid on the sky's sphere, and two slow curtains of teal and violet.
    If(night.greaterThan(0.02), () => {
      const g = vec2(atan(dir.x, dir.z).mul(30), dir.y.asin().mul(34)), cell = floor(g), at = fract(g).sub(0.5);
      const h = hash3(vec3(cell, 7)), off = vec2(hash3(vec3(cell, 1)), hash3(vec3(cell, 2))).sub(0.5).mul(0.6);
      const big = hash3(vec3(cell, 5)).pow(6), size = mix(float(0.055), float(0.15), big);
      const star = bare ? float(0) : smoothstep(size, size.mul(0.2), at.sub(off).length()).mul(big.mul(0.9).add(0.55)).mul(step(0.6, h)).mul(sin(n.time.mul(1.3).add(h.mul(60))).mul(0.25).add(0.75));
      color.addAssign(mix(rgb("#cfe4ff"), rgb("#ffe6b8"), hash3(vec3(cell, 3))).mul(star).mul(night.pow(2)).mul(smoothstep(0.02, 0.25, dir.y)).mul(clear).mul(dusk.oneMinus()));
      const fold = sin(dir.x.mul(4).add(dir.z.mul(2.2)).add(n.time.mul(0.05))).mul(0.12), veil = exp(abs(dir.y.sub(0.42).sub(fold)).mul(-9));
      const thread = sin(atan(dir.x, dir.z).mul(46).add(sin(n.time.mul(0.21).add(dir.x.mul(9))).mul(2))).mul(0.3).add(0.7);
      color.addAssign(mix(rgb("#2fc4a6"), rgb("#7a4bd0"), clamp(dir.y.sub(0.3).mul(2.6), 0, 1)).mul(veil).mul(thread).mul(night.pow(3)).mul(0.16).mul(clear));
    });

    // Sun: a round disc, a dark gap and one thin ring, plus a wide soft glow.
    const disc = smoothstep(0.047, 0.041, r).mul(front), halo = smoothstep(0.004, 0, abs(r.sub(0.066))).mul(front);
    const glow = facing.pow(220).mul(0.5).add(facing.pow(18).mul(0.16)).add(facing.pow(4).mul(0.06));
    const sun = mix(rgb("#fff1cf"), rgb("#ffa45c"), dusk);
    color.addAssign(sun.mul(bare ? glow : disc.mul(9).add(halo.mul(0.6)).add(glow)).mul(sunlit(n)).mul(clear));
    // Moon: a ring with one piece missing around a small pearl.
    const ring = smoothstep(0.008, 0.005, abs(r.sub(0.034))), gap = smoothstep(0.012, 0.02, p.sub(vec2(0.024, 0.024)).length()), pearl = smoothstep(0.012, 0.009, r);
    color.addAssign(rgb("#dcecff").mul((bare ? float(0) : max(ring.mul(gap), pearl).mul(front).mul(1.7)).add(facing.pow(60).mul(0.12))).mul(moonlit(n)).mul(smoothstep(0.1, 0.5, night)).mul(clear));

    color.assign(mix(color, waterMurk(n).mul(smoothstep(-0.6, 1, dir.y).add(0.35)), n.underwater));
    return vec4(color, 1);
  })();

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mesh = new THREE.Mesh(g, m);
  mesh.name = "sky"; mesh.frustumCulled = false; mesh.renderOrder = 10;
  return { mesh, dispose() { g.dispose(); m.dispose(); } };
}
/** Colour deep water fades to. */
export const waterMurk = (n: FrameNodes): N => mix(rgb("#062430").mul(0.35), rgb("#1f8f92").mul(0.75), n.daylight);
