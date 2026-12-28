/**
 * Clouds of the Pixel look: flat white slabs on a grid of large squares, all at one height, that drift with the wind over
 * the whole land. One piece of the pattern is built once; the vertex shader lays it around the camera again and again.
 */
import * as THREE from "three/webgpu";
import type { FrameNodes } from "../../types";
import { rnd } from "../../../art/noise";
import { HEIGHT } from "../../../contract";
import { clearSky } from "../../core/hush";
import { skyRule } from "../../core/sky-rule";
import { Fn, attribute, cameraProjectionMatrix, cameraViewMatrix, float, fract, mix, rgb, smoothstep, uniform, varying, vec2, vec3, vec4 } from "../../core/tsl";
import { hourOf, skyAt, skyTone, waterMurk } from "./sky";

/** Metres of one square, of the slab, and of its underside over the lowest ground: above the highest peak. */
export const CELL = 12, THICK = 4, LEVEL = HEIGHT + 6;
/** Squares after which the pattern begins again. Farther than one sees it. */
export const SPAN = 64;
/** Metres a second. */
const SPEED = 0.9;
/** Metres over the ground at which clouds begin to pale and are gone. */
const PALE = 150, GONE = 372;
/** They keep behind everything that stands on the ground, in the last sliver of the depth, and in their own right order there. */
const SLIVER = 0.01, BEHIND = 700;

/** Whether a square of the pattern holds cloud. Soft heaps of two sizes, a good third of the sky. */
export function clouded(x: number, z: number): boolean {
  const soft = (size: number, seed: number): number => {
    const n = SPAN / size, fx = x / size, fz = z / size, x0 = Math.floor(fx), z0 = Math.floor(fz), a = fx - x0, b = fz - z0, s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b);
    const at = (i: number, j: number): number => rnd(((i % n) + n) % n, ((j % n) + n) % n, seed);
    return (at(x0, z0) * (1 - s) + at(x0 + 1, z0) * s) * (1 - t) + (at(x0, z0 + 1) * (1 - s) + at(x0 + 1, z0 + 1) * s) * t;
  };
  return soft(8, 71) * 0.55 + soft(4, 72) * 0.32 + soft(2, 73) * 0.13 > 0.555;
}

/** One piece of the pattern. `cell` is the corner of the square a vertex belongs to, so that a square is never torn when the pattern wraps. */
export function cloudGeometry(): THREE.BufferGeometry {
  const corner: number[] = [], cell: number[] = [], tone: number[] = [], index: number[] = [];
  const face = (x: number, z: number, light: number, points: readonly (readonly [number, number, number])[]): void => {
    const first = tone.length;
    for (const [a, b, c] of points) { corner.push(a * CELL, b * THICK, c * CELL); cell.push(x * CELL, z * CELL); tone.push(light); }
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };
  const wrap = (v: number): number => (v + SPAN) % SPAN, is = (x: number, z: number): boolean => clouded(wrap(x), wrap(z));
  for (let z = 0; z < SPAN; z++) for (let x = 0; x < SPAN; x++) {
    if (!is(x, z)) continue;
    face(x, z, 1, [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]]);
    face(x, z, 0.84, [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]);
    if (!is(x + 1, z)) face(x, z, 0.94, [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]);
    if (!is(x - 1, z)) face(x, z, 0.94, [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]]);
    if (!is(x, z + 1)) face(x, z, 0.89, [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]);
    if (!is(x, z - 1)) face(x, z, 0.89, [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(corner, 3)); g.setAttribute("cell", new THREE.Float32BufferAttribute(cell, 2)); g.setAttribute("tone", new THREE.Float32BufferAttribute(tone, 1));
  g.setIndex(index);
  return g;
}

export function pixelClouds(n: FrameNodes, moon: THREE.Texture, webgpu: boolean): { mesh: THREE.Mesh; drift(time: number): void; dispose(): void } {
  const m = new THREE.NodeMaterial(), carried = uniform(new THREE.Vector2());
  m.name = "pixel-clouds"; m.side = THREE.DoubleSide;
  const wide = SPAN * CELL, cell = attribute("cell", "vec2").add(carried).sub(n.cameraPos.xz);
  const near = fract(cell.div(wide).add(0.5)).sub(0.5).mul(wide), corner = attribute("position", "vec3");
  const place = vec3(near.x.add(corner.x), corner.y.add(LEVEL).sub(n.cameraPos.y), near.y.add(corner.z)).toVar();
  const clip = cameraProjectionMatrix.mul(vec4(cameraViewMatrix.mul(vec4(place, 0)).xyz, 1)).toVar();
  m.vertexNode = vec4(clip.xy, clip.w.sub(clip.w.div(BEHIND).oneMinus().mul(webgpu ? SLIVER : SLIVER * 2)), clip.w);
  const ray = varying(place, "v_cloudRay"), tone = varying(attribute("tone", "float"), "v_cloudTone");
  m.fragmentNode = Fn(() => {
    const { day, dusk } = hourOf(n), dir = ray.normalize().toVar();
    const over = vec2(ray.x, ray.z).length();
    // Clouds let a little of the sky through and pale into it far out. Sun, moon and stars stand behind them: a cloud hides them, unless it is nearly gone itself.
    const keep = smoothstep(GONE, PALE, over).mul(0.86).mul(clearSky(n)).toVar(), behind = mix(skyAt(n, moon, dir), skyTone(n, dir), smoothstep(0.1, 0.4, keep)).toVar();
    const lit = mix(rgb("#26304a"), rgb("#ffffff"), day).toVar(), low = mix(rgb("#c46a6e"), rgb("#ffd9b0"), smoothstep(0.7, 1, tone));
    const color = mix(lit, low, dusk.mul(0.75)).mul(mix(float(1), tone, float(0.9)).pow(2.2).mul(mix(vec3(0.94, 0.97, 1), vec3(1), tone)));
    const seen = mix(behind, color, keep);
    return vec4(mix(seen, waterMurk(n, float(1)).mul(dir.y.mul(0.35).add(0.9)), n.underwater), 1);
  })();
  const g = cloudGeometry(), mesh = new THREE.Mesh(g, m);
  mesh.name = "clouds"; mesh.frustumCulled = false; mesh.renderOrder = 11;
  return {
    mesh,
    drift(time) { const w = skyRule.blows; carried.value.set((w.x * time * SPEED) % (SPAN * CELL), (w.z * time * SPEED) % (SPAN * CELL)); },
    dispose() { g.dispose(); m.dispose(); },
  };
}
