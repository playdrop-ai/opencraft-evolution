/**
 * A wash of sky blue, a flat sun disc, and clouds built from overlapping round bulges in three
 * flat paints. `backdrop` is the sky without its stars and its sun. Haze over far land and the mirror of the water ask it
 * for the same direction, so a far tower melts into exactly what stands behind it, clouds included.
 */
import * as THREE from "three/webgpu";
import { uniformArray } from "three/tsl";
import type { FrameNodes, N } from "../../types";
import {
  Fn, If, Loop, abs, cameraProjectionMatrix, cameraViewMatrix, clamp, dot, float, floor, fract, fwidth, int, length, max, min, mix, normalize, positionGeometry, rgb, select, smoothstep, sin, sqrt, varying, vec2, vec3, vec4,
} from "../../core/tsl";
import { discDir, keyLight, moonlit } from "../../core/evening";
import { clearSky, hushCover } from "../../core/hush";
import { bankHeight, bankPlace } from "../../core/sky-rule";
import { brassPaint, noiseTap, onBrass } from "./enamel";
import { bareMaterial, type ToonLight } from "./light";

/**
 * Where clouds hang. The four heaps of the shared sky rule, on their flat floors a little over the horizon, turn with the
 * rule, so the great one is always beside the landmark. Three small ones hang higher, `turn` radians on the compass from
 * the great heap, and none of them over the landmark. `floor`, `crown` and `half` are the rule's: heights and half a width, in radians.
 */
export const PUFFS = [{ turn: 2.24, floor: 0.46, crown: 0.58, half: 0.21 }, { turn: 3.82, floor: 0.42, crown: 0.56, half: 0.25 }, { turn: 5.34, floor: 0.47, crown: 0.6, half: 0.22 }] as const;
/**
 * A cloud as a painter puts it down: round bulges, one over the other, the high ones behind and small ones in front along
 * the floor. x from -1 to 1 across the cloud; height and radius as shares of how tall it is.
 */
export const BULGES: readonly (readonly [number, number, number])[] = [
  [-0.05, 0.62, 0.38], [0.3, 0.5, 0.34], [-0.4, 0.46, 0.32], [0.6, 0.34, 0.28], [-0.7, 0.28, 0.25], [0.08, 0.36, 0.34], [-0.24, 0.28, 0.3],
  [0.42, 0.24, 0.27], [-0.9, 0.13, 0.15], [0.88, 0.14, 0.16], [-0.52, 0.15, 0.22], [0.16, 0.1, 0.22], [0.68, 0.1, 0.18],
];
/** The three paints of a cloud: its floor, its body and what the light falls on. By day, and with a low sun far from it and close to it. */
const PAINTS = { day: ["#8dbad6", "#d1e3ec", "#fffbed"], away: ["#7A6CA8", "#B87AA6", "#EDA79E"], near: ["#C8708E", "#F79A66", "#FFE09A"] } as const;
const hash2 = (p: N): N => fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))).mul(43758.5453));

/** What the sky shows in a direction. `between` paints what hangs behind the clouds: stars, sun and moon. */
export type Backdrop = (dir: N, clouds: boolean, between?: (color: N, night: N) => void) => N;

export function backdropOf(nodes: FrameNodes, light: ToonLight, marks: THREE.Texture): Backdrop {
  const field = (at: N, scale: number): N => noiseTap(marks, at, scale, 0), bulges: N = uniformArray(BULGES.map((b) => new THREE.Vector4(...b, 0)), "vec4");
  return (dir, clouds, between) => {
    const t = light.tint, up = dir.y.toVar(), night = smoothstep(0.35, 0.05, nodes.daylight).toVar(), low = light.low;
    // Radians per pixel. Taken from the picture size, because haze asks from inside a branch and at the edges of things.
    const pixel = float(1.3).div(nodes.resolution.y).toVar();

    // A continuous wash from the horizon. Bent horizontal brush strokes pick up
    // sunlight without putting circular steps around the player's head.
    const beam = vec2(dir.x.add(dir.z.mul(0.7)), dir.z.sub(dir.x.mul(0.4))).toVar();
    const veil = field(beam.add(dir.y.mul(vec2(0.6, 3.5))), 4.8).toVar();
    const h = up.add(veil.x.sub(0.5).mul(0.024).mul(smoothstep(0.02, 0.2, up))).toVar();
    const lower = mix(t.horizon, t.haze, smoothstep(-0.02, 0.26, h)).toVar();
    const color = mix(lower, t.zenith, smoothstep(0.12, 0.78, h)).toVar();
    const strain = field(beam.mul(vec2(0.8, 0.72)).add(dir.y.mul(vec2(0.98, 8.1))).add(veil.xy.mul(0.17)), 3.6);
    const streaks = smoothstep(0.55, 0.88, strain.y.mul(0.43).add(veil.w.mul(0.57)));
    const faint = smoothstep(0.14, 0.4, up).mul(smoothstep(0.99, 0.54, up)).mul(night.oneMinus()).mul(0.17);
    color.assign(mix(color, t.glow, streaks.mul(faint)));

    // A narrow ring close around the sun or moon, with a wide glow beyond it.
    const c = dot(dir, discDir(nodes)).toVar(), a = c.clamp(-1, 1).acos().toVar();
    const inside = (r: number) => smoothstep(float(r).add(pixel), float(r).sub(pixel), a);
    const warmth = mix(float(0.34), float(0.12), night).mul(keyLight(nodes)).toVar();
    color.assign(mix(color, t.glow, smoothstep(0.55, 0.08, a).mul(warmth.mul(0.6))));
    color.assign(mix(color, t.glow, inside(0.115).mul(warmth)));
    between?.(color, night);

    /**
     * Clouds are cut from paper: a heap of round bulges on a flat floor, in three flat paints with clean edges and without
     * any line. Light comes from above and from the side of the sun, so every bulge has a bright brow, and the next one
     * stands before its shade. When the sun is low they take its gold on the near side of the sky and rose and violet on
     * the other. They never close the sky.
     */
    if (clouds) If(up.greaterThan(0.03), () => {
      const flat = dir.xz.div(dir.xz.length().max(1e-4)).toVar(), tall = up.clamp(-1, 1).asin().toVar();
      // The cloud next to this ray: how far to its left and how high in it the ray passes, its sizes, and where it stands.
      const at = vec4(0, 0, 0, 99).toVar(), form = vec3(1, 1, 0).toVar(), to = vec2(0, 1).toVar();
      const ask = (way: N, floor: N, crown: N, half: N, shape: N): void => {
        const mid = floor.add(crown).mul(0.5), x = flat.x.mul(way.y).sub(flat.y.mul(way.x)).mul(mid.cos()).toVar(), high = crown.sub(floor).toVar();
        const off = vec2(x.div(half), tall.sub(mid).div(high)).length().add(select(dot(flat, way).lessThan(0), float(99), float(0))).toVar(), closer = off.lessThan(at.w).toVar();
        at.assign(select(closer, vec4(x, tall.sub(floor), 0, off), at)); form.assign(select(closer, vec3(half, high, shape), form)); to.assign(select(closer, way, to));
      };
      bankPlace.forEach((b, i) => ask(b.xy, bankHeight[i].x, bankHeight[i].y, b.z, b.w));
      const great = bankPlace[0].xy;
      PUFFS.forEach((p, i) => ask(vec2(great.x.mul(Math.cos(p.turn)).add(great.y.mul(Math.sin(p.turn))), great.y.mul(Math.cos(p.turn)).sub(great.x.mul(Math.sin(p.turn)))), float(p.floor), float(p.crown), float(p.half), bankPlace[0].w.add(i * 1.7 + 0.9)));
      If(at.w.lessThan(1.45), () => {
        const half = form.x, high = form.y, shape = form.z;
        const span = at.x.div(half).toVar(), y = at.y.div(high).toVar();
        // Join the lit crests over a single wash of shadow. Ripples in the brush
        // follow the bank instead of the screen, including in the water reflection.
        const page = vec2(at.x.div(high), y).add(vec2(shape, shape.mul(0.34))).toVar();
        const wide = field(page, 4.2).sub(0.5).toVar();
        const fine = field(page.mul(vec2(1.5, 1.74)).add(wide.xy.mul(0.24)), 2.1).sub(0.5).toVar();
        const ripple = wide.x.mul(0.13).add(wide.z.mul(0.063)).add(fine.y.mul(0.027)).toVar();
        const x = at.x.add(high.mul(wide.y.mul(0.058).add(y.mul(0.068)))).toVar();
        const floor = span.mul(span).mul(0.054).add(ripple.mul(0.29)).add(fine.z.mul(0.009)).toVar();
        const body = float(0).toVar(), tone = float(0).toVar(), height = float(0).toVar();
        const sun = light.aim, key = normalize(vec3(sun.x.mul(to.y).sub(sun.z.mul(to.x)).mul(0.54), 1, 0.37)).toVar();
        const local = y.add(ripple).toVar();
        Loop(BULGES.length, ({ i }: { i: N }) => {
          const b = bulges.element(i), n = float(i);
          const radius = b.z.mul(sin(shape.mul(2.3).add(n.mul(1.7))).mul(0.15).add(1)).mul(low.mul(0.06).add(1)).toVar();
          const centre = b.x.add(sin(shape.mul(1.3).add(n.mul(2.1))).mul(0.044)).mul(half.sub(high.mul(0.1)));
          const off = x.sub(centre).div(high).mul(0.79).toVar();
          // At a given x, shade all the way down from the rim. No stack of disconnected circles.
          const height2 = radius.mul(radius).sub(off.mul(off)).toVar();
          const rise = sqrt(max(height2, 0.000001)).toVar();
          const top = rise.add(b.y).mul(smoothstep(0, radius.mul(radius).mul(0.36), height2));
          height.assign(max(height, top));
          const o = vec2(off, local.sub(b.y)).div(radius).toVar(), d = dot(o, o).toVar();
          const lean = dot(vec3(o, sqrt(max(d.oneMinus(), 0))), key);
          const lit = smoothstep(1.03, 0.91, d).mul(lean.add(b.y.mul(0.28)).mul(0.7));
          tone.assign(max(tone, lit));
        });
        // A trail of paint along the base ties the little wisps into the larger cloud.
        const tail = smoothstep(1.06, 0.78, abs(span)).mul(wide.w.mul(0.11).add(0.23)).toVar();
        height.assign(max(height, tail).mul(smoothstep(1.06, 0.79, abs(span))));
        const edge = pixel.div(high).mul(1.06).toVar();
        body.assign(smoothstep(edge.negate(), edge, min(height.sub(local), y.sub(floor))).mul(smoothstep(1.05, 0.94, abs(span))));
        const soft = edge.mul(1.5).add(0.026).toVar();
        const shade = tone.mul(0.54).add(local.mul(0.74)).add(wide.g.mul(0.22)).add(fine.x.mul(0.095)).toVar();
        const cut = (e: number): N => smoothstep(float(e).sub(soft), float(e).add(soft), shade);
        const near = smoothstep(-0.35, 0.9, dot(to, nodes.sunAt.xz)).toVar();
        const lightEdge = smoothstep(0.063, 0, height.sub(local)).mul(smoothstep(0.15, 0.5, local));
        const lit = max(cut(0.58), lightEdge).toVar(), full = cut(0.24).toVar();
        const paint = (k: 0 | 1 | 2): N => mix(rgb(PAINTS.day[k]).mul(mix(vec3(1), t.mid.mul(1.1), night.mul(0.94).add(nodes.daylight.oneMinus().mul(0.06)))), mix(rgb(PAINTS.away[k]), rgb(PAINTS.near[k]), near), low);
        const cloud = mix(mix(paint(0), paint(1), full), paint(2), lit);
        color.assign(mix(color, cloud, body.mul(smoothstep(0.035, 0.12, up)).mul(0.97)));
      });
    });
    // The Hush lies over all of it.
    return mix(color, light.hushGlaze(dir), hushCover(nodes));
  };
}

export function skyMesh(nodes: FrameNodes, backdrop: Backdrop): THREE.Mesh {
  const m = bareMaterial("toon-sky");
  m.side = THREE.BackSide;
  m.depthWrite = false;
  // Rotation only, and pinned to the far plane: the sky has no place and no size.
  m.vertexNode = Fn(() => {
    const clip = cameraProjectionMatrix.mul(vec4(cameraViewMatrix.mul(vec4(positionGeometry, 0)).xyz, 1));
    return vec4(clip.xy, clip.w.mul(0.999999), clip.w);
  })();
  const ray = varying(positionGeometry, "v_toonRay");
  m.fragmentNode = Fn(() => {
    const dir = normalize(ray).toVar(), up = dir.y, clear = clearSky(nodes).toVar();
    const color = backdrop(dir, true, (color, night) => {
      const body = discDir(nodes).toVar(), a = dot(dir, body).clamp(-1, 1).acos().toVar(), aw = fwidth(a).mul(0.75).add(0.0006).toVar();
      const inside = (r: number) => smoothstep(float(r).add(aw), float(r).sub(aw), a).mul(keyLight(nodes));
      If(night.mul(clear).greaterThan(0.01).and(up.greaterThan(0.1)), () => {
        // Stars are tiny brass diamonds, each in its own cell.
        const grid = vec2(dir.x, dir.z).div(up.add(0.35)).mul(17), id = floor(grid), r = hash2(id).toVar();
        const o = abs(fract(grid).sub(r.mul(0.6).add(0.2))), size = r.x.mul(r.y).mul(0.07).add(0.012);
        const star = smoothstep(fwidth(grid.x).mul(0.9), 0, o.x.add(o.y).sub(size)).mul(select(fract(r.x.mul(7.3)).greaterThan(0.52), float(1), float(0)));
        color.assign(mix(color, brassPaint.light, star.mul(night).mul(smoothstep(0.12, 0.3, up)).mul(0.85)));
      });
      // A wire, a disc.
      color.assign(mix(color, mix(brassPaint.mid, brassPaint.light, 0.4), inside(0.0565)));
      const face = mix(rgb("#FFF6DC"), rgb("#E6EFE6"), night);
      // The moon keeps a second, darker cell so that it reads as a moon and not as a pale sun.
      const bite = dot(dir, normalize(body.add(vec3(0.028, 0.012, 0.02)))).clamp(-1, 1).acos();
      const moon = mix(face, rgb("#9FC3C6"), smoothstep(aw, aw.negate(), bite.sub(0.04)).oneMinus().mul(moonlit(nodes)));
      color.assign(mix(color, moon, inside(0.05)));
    });
    return vec4(clamp(color, 0, 1), 1);
  })();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), m);
  mesh.name = "toon-sky";
  mesh.frustumCulled = false;
  mesh.renderOrder = 0.5;        // after solid blocks, before water, so hidden sky costs nothing
  return mesh;
}
