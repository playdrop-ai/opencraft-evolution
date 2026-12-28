/**
 * Full-screen passes of the Voxel style: soft corners, a small bloom chain, and the film pass with edge smoothing and focus.
 * The film pass comes in two versions, because weak devices do without corners, glow and focus and must not pay for them.
 */
import * as THREE from "three/webgpu";
import type { FrameNodes, N, RenderContext } from "../../types";
import { Fn, If, abs, clamp, dFdx, dFdy, dot, float, max, min, mix, screenUV, select, smoothstep, step, texture, uniform, vec2, vec3, vec4 } from "../../core/tsl";
import { cameraOpen } from "../../core/surroundings";
import { CORNER_FAR, cornerNode, Lens } from "./corners";
import { film, outside } from "./shade";

const LEVELS = 3;

export class VoxelPost {
  readonly bloom: THREE.RenderTarget[];
  private readonly downs: THREE.QuadMesh[] = [];
  /** The film pass with everything, and the plain one: film and edge smoothing alone. */
  private readonly finish: { full: THREE.QuadMesh; plain: THREE.QuadMesh };
  private full = true;
  private readonly pixel = uniform(new THREE.Vector2());
  private readonly steps = Array.from({ length: LEVELS }, () => uniform(new THREE.Vector2()));
  /** Half size: how closed a place is, and what light its neighbours lend it. */
  private readonly corners: THREE.RenderTarget;
  private readonly around: THREE.QuadMesh;
  private readonly lens: Lens;

  constructor(solid: THREE.RenderTarget, n: FrameNodes, webgpu: boolean) {
    const lens = (this.lens = new Lens(solid.depthTexture!, webgpu));
    this.corners = new THREE.RenderTarget(1, 1, { depthBuffer: false, generateMipmaps: false, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.corners.texture.name = "voxel-corners";
    this.around = quad("voxel-corners", cornerNode(solid.texture, lens, this.pixel));
    this.bloom = Array.from({ length: LEVELS }, (_, i) => {
      const t = new THREE.RenderTarget(1, 1, { depthBuffer: false, generateMipmaps: false, type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
      t.texture.name = `voxel-bloom-${i}`;
      return t;
    });
    for (let i = 0; i < LEVELS; i++) {
      const from = i ? this.bloom[i - 1].texture : solid.texture, d = this.steps[i];
      this.downs.push(quad(`voxel-bloom-${i}`, Fn(() => {
        const tap = (x: number, y: number) => texture(from, screenUV.add(d.mul(vec2(x, y)))).level(0).rgb;
        const sum = tap(-1, -1).add(tap(1, -1)).add(tap(-1, 1)).add(tap(1, 1)).mul(0.25).toVar();
        // Only what is brighter than sunlit ground blooms, or in the dark what is brighter than a lit wall. The cap stops
        // single hot pixels from flickering.
        if (i === 0) { const top = max(sum.r, max(sum.g, sum.b)), day = outside(n); sum.assign(min(sum.mul(smoothstep(mix(float(0.7), float(3.4), day), mix(float(2.6), float(7), day), top)), vec3(6))); }
        return vec4(sum, 1);
      })()));
    }
    this.finish = { full: this.film(solid, n, true), plain: this.film(solid, n, false) };
  }

  private film(solid: THREE.RenderTarget, n: FrameNodes, full: boolean): THREE.QuadMesh {
    const { lens } = this;
    return quad(full ? "voxel-finish" : "voxel-finish-plain", Fn(() => {
      const map = solid.texture, uv = screenUV, px = this.pixel, z = full ? lens.away(uv).toVar() : null, spot = vec4(0, 0, 0, 1).toVar();
      const lit = texture(map, uv).level(0).rgb.toVar(), bright = dot(lit, vec3(0.25, 0.6, 0.15)).toVar();
      if (full) {
        // Ground seen at a flat angle runs away fast: how much depth changes from one pixel to the next is no edge.
        const run = min(abs(dFdx(z)).add(abs(dFdy(z))).mul(3.2), z.mul(0.05)).toVar();
        // Corners come at half size: four looks between their pixels, and only those at our own depth count.
        const sum = vec4(0).toVar(), count = float(0.0001).toVar();
        If(z.lessThan(CORNER_FAR), () => {
          for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
            const u = uv.add(px.mul(vec2(x, y))), w = float(1).div(max(abs(lens.away(u).sub(z)).sub(run), 0).div(z).mul(80).add(0.04));
            sum.addAssign(texture(this.corners.texture, u).level(0).mul(w)); count.addAssign(w);
          }
        });
        spot.assign(mix(spot, sum.div(count), smoothstep(CORNER_FAR, CORNER_FAR * 0.8, z)));
      }
      // What the sun hits keeps more of its light than what lies in the open shade.
      const raw = spot.rgb.mul(spot.rgb).mul(4), lent = mix(raw, vec3(dot(raw, vec3(0.3, 0.55, 0.15))), 0.4);
      const open = mix(spot.a, float(1), max(smoothstep(0.35, 1.3, bright).mul(0.17), cameraOpen.oneMinus().mul(0.35))), gain = mix(vec3(0.22, 0.2, 0.32), vec3(1), open.mul(open.mul(-0.2).add(1.2))).add(lent.mul(smoothstep(0.9, 0.1, bright)).mul(0.67)).toVar();
      const at = (u: N) => film(texture(map, u).level(0).rgb.mul(gain)), luma = (c: N) => dot(c, vec3(0.3, 0.59, 0.11)).sqrt();
      const own = at(uv).toVar(), m = luma(own);
      const a = luma(at(uv.add(px.mul(vec2(-0.5, -0.5))))).toVar(), b = luma(at(uv.add(px.mul(vec2(0.5, -0.5))))).toVar();
      const c = luma(at(uv.add(px.mul(vec2(-0.5, 0.5))))).toVar(), d = luma(at(uv.add(px.mul(vec2(0.5, 0.5))))).toVar();
      const low = min(m, min(min(a, b), min(c, d))).toVar(), high = max(m, max(max(a, b), max(c, d))).toVar();
      // Blur along the edge, never across it.
      const along = vec2(c.add(d).sub(a.add(b)).negate(), a.add(c).sub(b.add(d))).toVar();
      const scale = float(1).div(min(abs(along.x), abs(along.y)).add(a.add(b).add(c).add(d).mul(0.03)).add(0.004));
      const dir = clamp(along.mul(scale), -6, 6).mul(px).toVar();
      const near = at(uv.add(dir.mul(-0.17))).add(at(uv.add(dir.mul(0.17)))).mul(0.5).toVar();
      const wide = near.mul(0.5).add(at(uv.add(dir.mul(-0.5))).add(at(uv.add(dir.mul(0.5)))).mul(0.25)).toVar(), w = luma(wide);
      const smooth = select(w.lessThan(low).or(w.greaterThan(high)), near, wide);
      const color = mix(own, smooth, smoothstep(0.03, 0.09, high.sub(low))).toVar();
      if (!full) return vec4(color, 1);
      // A touch of the camera that photographs models: far land and the ground at the very feet lie just out of focus,
      // more toward the upper and lower edge. The middle, where the player aims, and whatever is held stay sharp, and so does the open sky.
      const off = uv.sub(0.5).mul(vec2(lens.wide, 1)), aim = smoothstep(0.1, 0.34, off.length()), band = smoothstep(0.16, 0.5, abs(off.y));
      const focus = max(smoothstep(48, 128, z).mul(band.mul(0.62).add(1)), smoothstep(3, 1.9, z).mul(smoothstep(1.5, 1.7, z)).mul(band).mul(1.5)).mul(aim).mul(step(z, lens.end.mul(0.97))).toVar();
      If(focus.greaterThan(0.3), () => {
        const all = color.toVar(), weight = float(1).toVar(), size = focus.mul(1.32 / 1080);
        for (let i = 0; i < 5; i++) {
          const a = i * 2.39996 + 0.4, far = Math.sqrt((i + 1) / 5), u = uv.add(vec2(size.mul(Math.cos(a) * far).div(lens.wide), size.mul(Math.sin(a) * far))).toVar();
          // Nothing that stands in front lends its colour, or sharp edges would grow a halo.
          const w = smoothstep(0.75, 0.9, lens.away(u).div(z)); all.addAssign(film(texture(map, u).level(0).rgb.mul(gain)).mul(w)); weight.addAssign(w);
        }
        color.assign(mix(color, all.div(weight), smoothstep(0.3, 0.6, focus)));
      });
      const glow = texture(this.bloom[0].texture, uv).level(0).rgb.mul(0.4).add(texture(this.bloom[1].texture, uv).level(0).rgb.mul(0.35)).add(texture(this.bloom[2].texture, uv).level(0).rgb.mul(mix(float(0.9), float(0.35), outside(n))));
      // Screen blend: glow lifts dark surroundings and cannot clip bright ones.
      const g = clamp(glow.mul(mix(float(0.5), float(0.185), outside(n))), 0, 1);
      return vec4(color.add(g.mul(color.oneMinus())), 1);
    })());
  }

  resize(width: number, height: number): void {
    this.pixel.value.set(1 / width, 1 / height);
    this.corners.setSize(Math.max(1, width >> 1), Math.max(1, height >> 1));
    let w = width, h = height;
    this.bloom.forEach((t, i) => {
      this.steps[i].value.set(1 / w, 1 / h);
      const cut = i === 0 ? 4 : 2;
      w = Math.max(1, Math.round(w / cut)); h = Math.max(1, Math.round(h / cut));
      t.setSize(w, h);
    });
  }

  async warm(ctx: RenderContext, out: THREE.RenderTarget): Promise<void> {
    for (let i = 0; i < LEVELS; i++) await ctx.compile([this.downs[i]], null, this.bloom[i], this.downs[i].camera);
    await ctx.compile([this.around], null, this.corners, this.around.camera);
    // Both, on every device: the tier can change in play, and a pipeline built then would stall it.
    for (const q of [this.finish.full, this.finish.plain]) await ctx.compile([q], null, out, q.camera);
  }

  /** Passes over the solid picture. `on` is off on weak devices; vertex shade and plain light then carry the look. */
  gather(renderer: THREE.WebGPURenderer, camera: THREE.PerspectiveCamera, on: boolean): void {
    this.full = on;
    this.lens.aim(camera);
    if (on) {
      renderer.setRenderTarget(this.corners); this.around.render(renderer);
      this.downs.forEach((q, i) => { renderer.setRenderTarget(this.bloom[i]); q.render(renderer); });
    }
  }
  draw(renderer: THREE.WebGPURenderer): void { (this.full ? this.finish.full : this.finish.plain).render(renderer); }

  dispose(): void {
    for (const t of [this.corners, ...this.bloom]) t.dispose();
    for (const q of [...this.downs, this.around, this.finish.full, this.finish.plain]) (q.material as THREE.Material).dispose();
  }
}

function quad(name: string, node: N): THREE.QuadMesh {
  const m = new THREE.NodeMaterial();
  m.name = name; m.depthTest = m.depthWrite = false; m.fragmentNode = node;
  return new THREE.QuadMesh(m);
}
