/**
 * Soft corners. A model on a desk is dark where its parts meet, and a bright part tints the one beside it. This pass
 * looks around every spot of the finished solid picture at half size, over about one block, and notes both: how closed
 * the place is (alpha, 1 open) and the light its neighbours hand over (colour, square root of a quarter of the light).
 * It works on whole block faces, because little cubes are not in the depth map: calm, and it cannot shimmer.
 */
import * as THREE from "three/webgpu";
import type { N } from "../../types";
import { Fn, If, abs, clamp, cos, cross, dot, float, floor, max, min, mix, mod, screenCoordinate, screenUV, select, sin, smoothstep, sqrt, texture, uniform, vec2, vec3, vec4 } from "../../core/tsl";

/** Where the picture came from: lets a full-screen pass turn depth back into places. */
export class Lens {
  /** Half width and half height of the view at one metre, near and far. */
  private readonly shape = uniform(new THREE.Vector4(1, 1, 0.05, 200));
  constructor(private readonly depth: THREE.DepthTexture, private readonly webgpu: boolean) {}
  aim(camera: THREE.PerspectiveCamera): void {
    const m = camera.projectionMatrix.elements;
    this.shape.value.set(1 / m[0], 1 / m[5], camera.near, camera.far);
  }
  /** Metres along the view axis; the far end where there is only sky. */
  away(uv: N): N {
    // WGSL wants a level inside branches; r183 writes broken GLSL for a depth map with one, and this map has no mips.
    const d = (this.webgpu ? texture(this.depth, uv).level(0) : texture(this.depth, uv)).r, { z: near, w: far } = this.shape;
    return near.mul(far).div(far.sub(d.mul(far.sub(near))));
  }
  place(uv: N, away: N): N { return vec3(uv.x.mul(2).sub(1).mul(this.shape.x), float(1).sub(uv.y.mul(2)).mul(this.shape.y), -1).mul(away); }
  /** Height on screen, 0..1, of one block at a distance, and how much wider than high the picture is. */
  span(away: N): N { return float(0.5).div(this.shape.y.mul(away)); }
  /** Distance that stands for the open sky. */
  get end(): N { return this.shape.w; }
  get wide(): N { return this.shape.x.div(this.shape.y); }
}

const TAPS = 8, REACH = 1.15;
/** Distance over which corners fade: further out they are smaller than a pixel of this pass. */
export const CORNER_FAR = 62;

export function cornerNode(solid: THREE.Texture, lens: Lens, pixel: N): N {
  return Fn(() => {
    // Depth is read at the middle of real pixels. Half-size pixels lie between them, and a read there falls to either side.
    const real = (u: N) => floor(u.div(pixel)).add(0.5).mul(pixel), uv = real(screenUV.add(pixel.mul(0.25))).toVar(), z = lens.away(uv).toVar(), out = vec4(0, 0, 0, 1).toVar(), at = floor(screenCoordinate.xy).toVar();
    // Slope of the face from the closer neighbour on each side, so that edges do not bend it.
    const near = (o: N) => { const u = uv.add(o.mul(2)); return lens.place(u, lens.away(u)); };
    const here = lens.place(uv, z).toVar(), l = near(vec2(pixel.x.negate(), 0)).toVar(), r = near(vec2(pixel.x, 0)).toVar(), t = near(vec2(0, pixel.y.negate())).toVar(), b = near(vec2(0, pixel.y)).toVar();
    const dx = select(abs(l.z.sub(here.z)).lessThan(abs(r.z.sub(here.z))), here.sub(l), r.sub(here)), dy = select(abs(t.z.sub(here.z)).lessThan(abs(b.z.sub(here.z))), here.sub(t), b.sub(here));
    const face = cross(dy, dx).normalize().toVar();
    face.mulAssign(select(dot(face, here).greaterThan(0), float(-1), float(1)));
    If(z.lessThan(CORNER_FAR), () => {
      // Four turns of the same star, one for each pixel of a 2x2 tile. The film pass reads between them, so they even out.
      const cell = mod(at, 2), turn = cell.x.mul(0.5).add(cell.y.mul(0.25)).mul(2.39996).toVar();
      const size = min(lens.span(z).mul(REACH), 0.22).toVar(), closed = float(0).toVar(), light = vec3(0).toVar();
      for (let i = 0; i < TAPS; i++) {
        const a = turn.add(i * 2.39996), far = size.mul(Math.sqrt((i + 0.6) / TAPS)), u = real(uv.add(vec2(cos(a).div(lens.wide), sin(a)).mul(far))).toVar();
        const v = lens.place(u, lens.away(u)).sub(here).toVar(), vv = dot(v, v).toVar();
        const f = max(dot(v, face).sub(z.mul(0.0015).add(0.012)), 0).div(vv.add(0.05)).mul(clamp(float(1).sub(vv.div(REACH * REACH * 1.7)), 0, 1)).toVar();
        // Most looks meet nothing: open ground pays for depth alone.
        If(f.greaterThan(0.01), () => { closed.addAssign(f); light.addAssign(min(texture(solid, u).level(0).rgb, vec3(1.6)).mul(min(f, 1.2))); });
      }
      const fade = smoothstep(CORNER_FAR, CORNER_FAR * 0.45, z);
      out.assign(vec4(sqrt(light.mul(1.6 / TAPS).mul(fade).mul(0.25)), mix(float(1), clamp(float(1).sub(closed.mul(3.55 / TAPS)), 0, 1), fade)));
    });
    return out;
  })();
}
