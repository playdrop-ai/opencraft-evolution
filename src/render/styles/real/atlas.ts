/**
 * Draws every material recipe into two texture arrays on the graphics card during warm-up.
 *  detail: height, tone, accent, roughness or coverage      relief: normal x, normal y, cavity, coverage
 */
import * as THREE from "three/webgpu";
import type { RenderContext } from "../../types";
import { throughWith } from "../../core/warmup";
import { Fn, clamp, exp, float, normalize, screenCoordinate, smoothstep, texture, uniform, vec2, vec3, vec4, type N } from "./tsl";
import { RECIPES, RECIPE_NAMES, type Recipe } from "./recipes";

export class SurfaceAtlas {
  readonly detail: THREE.Texture;
  readonly relief: THREE.Texture;
  readonly names = RECIPE_NAMES;
  private readonly targets: [THREE.RenderTarget, THREE.RenderTarget];

  constructor(readonly size: number, anisotropy: number) {
    const make = (name: string): THREE.RenderTarget => {
      const t = new THREE.RenderTarget(size, size, {
        depth: RECIPE_NAMES.length, depthBuffer: false, type: THREE.UnsignedByteType, format: THREE.RGBAFormat, colorSpace: THREE.NoColorSpace,
        magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, anisotropy,
      } as THREE.RenderTargetOptions);
      t.texture.name = name;
      return t;
    };
    this.targets = [make("real-detail"), make("real-relief")];
    [this.detail, this.relief] = this.targets.map((t) => t.texture);
  }

  async bake(ctx: RenderContext, progress: (share: number) => void): Promise<void> {
    const { renderer } = ctx, [detail, relief] = this.targets, count = RECIPE_NAMES.length;
    const at = screenCoordinate.xy.div(this.size);
    const quads = RECIPE_NAMES.map((name) => {
      const material = new THREE.NodeMaterial(); material.name = `bake-${name}`;
      material.fragmentNode = Fn(() => (RECIPES[name] as Recipe).draw(at))(); material.depthTest = material.depthWrite = false;
      return new THREE.QuadMesh(material);
    });
    const layer = uniform(0), slope = uniform(1), reliefQuad = new THREE.QuadMesh(this.reliefMaterial(at, layer, slope));
    let done = 0;
    await Promise.all(quads.map(async (q) => { await ctx.compile([q], null, detail, q.camera); progress((++done / count) * 0.8); }));

    // Mip chains are rebuilt after every draw into a target that asks for them, so ask only at the last layer.
    const draw = (target: THREE.RenderTarget, index: number, quad: THREE.QuadMesh) => {
      const before = renderer.getRenderTarget(), auto = renderer.autoClear;
      target.texture.generateMipmaps = index === count - 1;
      renderer.setRenderTarget(target, index); renderer.autoClear = false;
      quad.render(renderer);
      renderer.setRenderTarget(before); renderer.autoClear = auto;
      target.texture.generateMipmaps = true;
    };
    // The first draw into a new array is lost when three settles its mip chain, so the first layer is drawn twice.
    draw(detail, 0, quads[0]);
    // The first draw of a shader may take long (see `inPieces`). While that is so, each has a frame to itself.
    for (let i = 0, group = 0; i < count; i++) {
      const begun = performance.now();
      draw(detail, i, quads[i]);
      await throughWith(ctx);
      if (++group === 6 || performance.now() - begun > 12) { group = 0; await ctx.breathe(); }
    }
    await ctx.breathe();
    // This one shader is built by its first draw. Handed to `ctx.compile` before, now or earlier, it drew no relief at all:
    // every stone in Real came out flat, on both backends.
    draw(relief, 0, reliefQuad);
    for (let i = 0; i < count; i++) {
      const recipe = RECIPES[RECIPE_NAMES[i]] as Recipe;
      layer.value = i; slope.value = (recipe.depth / recipe.span) * this.size;
      draw(relief, i, reliefQuad);
      if (i % 12 === 11) await ctx.breathe();
    }
    for (const q of quads) (q.material as THREE.Material).dispose();
    (reliefQuad.material as THREE.Material).dispose();
    progress(1);
  }

  private reliefMaterial(at: N, layer: N, slope: N): THREE.NodeMaterial {
    const material = new THREE.NodeMaterial(); material.name = "bake-relief"; material.depthTest = material.depthWrite = false;
    const h = (x: number, y: number): N => texture(this.detail, at.add(vec2(x, y).div(this.size))).depth(layer).level(0);
    material.fragmentNode = Fn(() => {
      const mid = h(0, 0).toVar(), k = this.size / 512;
      const gx = h(1, 0).x.sub(h(-1, 0).x), gy = h(0, 1).x.sub(h(0, -1).x);
      const wide = h(2, 1).x.sub(h(-2, 1).x).add(h(2, -1).x).sub(h(-2, -1).x).mul(0.25), wideY = h(1, 2).x.sub(h(1, -2).x).add(h(-1, 2).x).sub(h(-1, -2).x).mul(0.25);
      const n = normalize(vec3(vec2(gx.mul(0.3).add(wide.mul(0.35)), gy.mul(0.3).add(wideY.mul(0.35))).mul(slope).negate(), 1));
      // How much of the sky a hollow has lost, from the mean height around it at three distances.
      let hidden: N = float(0);
      for (const [radius, weight] of [[3, 0.4], [9, 0.35], [24, 0.25]]) {
        let mean: N = float(0);
        for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + radius; mean = mean.add(h(Math.cos(a) * radius * k, Math.sin(a) * radius * k).x); }
        hidden = hidden.add(clamp(mean.div(8).sub(mid.x), 0, 1).mul(slope).div(radius * k).mul(weight));
      }
      return vec4(n.xy.mul(0.5).add(0.5), exp(hidden.mul(-2.4)), smoothstep(0.35, 0.65, mid.w));
    })();
    return material;
  }

  get bytes(): number { return this.size * this.size * RECIPE_NAMES.length * 8 * 1.333; }
  dispose(): void { for (const t of this.targets) t.dispose(); }
}
