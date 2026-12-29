/**
 * Voxel: every block is a model made of 16x16 little cubes a side. Order of a frame: sun map, a small picture of the bare
 * sky for the haze, solid things into a high-range target, soft corners, bloom, then the film pass with water and glass
 * drawn over it.
 */
import * as THREE from "three/webgpu";
import type { FrameView } from "../../../contract";
import { prepareVoxel } from "./bake";
import { createStyleTextures } from "../../../art/textures";
import { crackMap } from "../../core/cracks";
import { cachedMaterials } from "../../core/style-manager";
import { scissor } from "../../core/scissor";
import { viewCounts } from "../../core/terrain";
import { distinctDrawables } from "../../core/warmup";
import { uniform } from "../../core/tsl";
import type { N, ObjectLook, OutputSpec, QualityProfile, RenderContext, StyleOutput, StyleRenderer, TerrainView } from "../../types";
import { objectMaterial, shadowMaterials, terrainMaterials, type Stage } from "./materials";
import { softField } from "./field";
import { voxelClouds } from "./clouds";
import { VoxelPost } from "./post";
import type { VoxelMaps } from "./relief";
import { SunShadow } from "./shadow";
import { voxelSky } from "./sky";
import { Vegetation } from "./vegetation";
import { wetMaterials } from "./water";

class VoxelStyle implements StyleRenderer {
  readonly id = "voxel" as const;
  readonly output: OutputSpec = { depth: true, samples: 1, hdr: false };
  readonly scene = new THREE.Scene();

  private readonly wet = new THREE.Scene();
  private readonly solid: THREE.RenderTarget;
  /** Sky and clouds behind everything, a quarter of the size: what far things fade into. */
  private readonly far: THREE.RenderTarget;
  private readonly heaven = new THREE.Scene();
  private ctx!: RenderContext;
  private maps!: VoxelMaps;
  private clouds!: ReturnType<typeof voxelClouds>;
  private shadow!: SunShadow;
  private stage!: Stage;
  private vegetation!: Vegetation;
  private post!: VoxelPost;
  private views!: { solid: TerrainView; wet: TerrainView; shadow: TerrainView };
  private caster!: THREE.NodeMaterial;
  private readonly reliefDistance: N = uniform(0);
  private readonly owned: { dispose(): void }[] = [];
  private readonly materials = cachedMaterials((look: ObjectLook) => objectMaterial(this.ctx, look, this.stage));

  constructor() {
    const depth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    depth.name = "voxel-depth";
    this.solid = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthTexture: depth, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.solid.texture.name = "voxel-solid";
    this.far = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.far.texture.name = "voxel-far";
    this.scene.name = "voxel"; this.wet.name = "voxel-wet"; this.heaven.name = "voxel-far";
  }

  // Record ownership at each successful step. A failed build can be retried on the same device.
  private own<T extends { dispose(): void }>(object: T): T { this.owned.push(object); return object; }

  async create(ctx: RenderContext): Promise<void> {
    this.ctx = ctx;
    this.reliefDistance.value = ctx.quality.reliefDistance;
    const data = await prepareVoxel();
    this.maps = createStyleTextures(data.maps, ctx.renderer);
    this.owned.push(...Object.values(this.maps));
    this.shadow = this.own(new SunShadow(ctx.quality, ctx.renderer.hasCompatibility(THREE.Compatibility.TEXTURE_COMPARE)));
    this.shadow.adopt(ctx.renderer.coordinateSystem);
    const field = this.own(softField(256, data.field)), cracks = this.own(crackMap());
    this.stage = { shadow: this.shadow, field, behind: this.far.texture, cracks };
    this.vegetation = this.own(new Vegetation(ctx, this.stage, this.scene));
    const terrain = terrainMaterials(ctx, this.maps, this.stage, this.reliefDistance, this.vegetation.range);
    this.owned.push(...Object.values(terrain));
    const casters = shadowMaterials(ctx, this.maps, this.vegetation.range);
    this.owned.push(...Object.values(casters.terrain), casters.solid);
    const wet = wetMaterials(ctx, this.maps, this.stage, { color: this.solid.texture, depth: this.solid.depthTexture! });
    this.owned.push(...Object.values(wet));
    this.caster = casters.solid;
    this.views = {
      solid: this.own(ctx.terrain.createView({ scene: this.scene, materials: terrain })),
      wet: this.own(ctx.terrain.createView({ scene: this.wet, materials: wet })),
      shadow: this.own(ctx.terrain.createView({ scene: this.shadow.scene, materials: casters.terrain, castShadow: { opaque: true, cutout: true } })),
    };
    const sky = this.own(voxelSky(ctx.nodes)), bare = this.own(voxelSky(ctx.nodes, true));
    const clouds = this.clouds = this.own(voxelClouds(ctx.nodes, ctx.caps.backend === "webgpu", data.clouds));
    this.scene.add(sky.mesh, clouds.meshes[0]); this.heaven.add(bare.mesh, clouds.meshes[1]);
    this.post = this.own(new VoxelPost(this.solid, ctx.nodes, ctx.caps.backend === "webgpu"));
  }

  resize(width: number, height: number): void {
    this.solid.setSize(width, height); this.post.resize(width, height);
    this.far.setSize(Math.max(1, width >> 2), Math.max(1, height >> 2));
  }
  setQuality(q: QualityProfile): void { this.shadow.configure(q); this.reliefDistance.value = q.reliefDistance; }

  async warm(progress: (done: number) => void): Promise<void> {
    const { ctx } = this;
    await ctx.compile(this.heaven.children, this.heaven, this.far);
    progress(0.08);
    await ctx.compileScene(this.scene, this.solid, (p) => progress(0.08 + p * 0.52));
    // Each crop stage and each limb used to wait a separate turn for a pipeline
    // shared by the whole row or outfit. Keep layer membership in the key so
    // a non-casting copy can never displace the copy the light actually sees.
    const plants = distinctDrawables(this.vegetation.casters());
    await ctx.compile([...this.views.shadow.warmObjects(), ...plants], this.shadow.scene, this.shadow.target, this.shadow.camera);
    const movers = distinctDrawables(this.scene, (o) => String(o.layers.isEnabled(1)))
      .filter((o) => (o as THREE.Mesh).isMesh && o.layers.isEnabled(1));
    await ctx.compile(movers, this.scene, this.shadow.target, this.shadow.camera, this.caster);
    progress(0.75);
    const out = new THREE.RenderTarget(4, 4, { depthBuffer: true, generateMipmaps: false, type: THREE.UnsignedByteType, colorSpace: THREE.SRGBColorSpace });
    try {
      await this.post.warm(ctx, out);
      await ctx.compile(this.views.wet.warmObjects(), this.wet, out);
    } finally { out.dispose(); }
    progress(1);
  }

  async join(layer: THREE.Object3D): Promise<void> {
    const { ctx, scene, shadow } = this, things = distinctDrawables(layer, (o) => `${o.castShadow}`), casts = things.filter((o) => o.castShadow);
    await ctx.compile(things, scene, this.solid);
    await ctx.compile(casts, scene, shadow.target, shadow.camera, this.caster);
  }

  render(frame: FrameView, out: StyleOutput): void {
    const { renderer, camera, quality } = this.ctx, { solid, clear } = { solid: this.solid, clear: renderer.autoClear };
    this.vegetation.update();
    this.shadow.render(renderer, frame, this.views.shadow, camera, this.scene, this.caster);
    this.views.solid.cull(camera); this.views.wet.cull(camera);
    renderer.setRenderTarget(this.far);
    renderer.render(this.heaven, camera);
    scissor(solid, out.clip);
    renderer.setRenderTarget(solid);
    renderer.render(this.scene, camera);
    this.post.gather(renderer, camera, quality.post);
    scissor(out.target, out.clip);
    renderer.setRenderTarget(out.target);
    this.post.draw(renderer);
    renderer.autoClear = false;
    renderer.render(this.wet, camera);
    renderer.autoClear = clear;
    scissor(out.target, null);
    renderer.setRenderTarget(null);
  }

  sleep(): void { this.shadow.sleep(); }
  trim(): void { this.clouds.trim(); }
  objectMaterial(look: ObjectLook): THREE.Material { return this.materials.get(look); }
  stats(): Record<string, number | string> {
    return { size: `${this.solid.width}x${this.solid.height}`, solidDraws: viewCounts(this.views.solid).draws, wetDraws: viewCounts(this.views.wet).draws, shadowRadius: this.shadow.active ? this.shadow.radius : 0 };
  }

  dispose(): void {
    while (this.owned.length) this.owned.pop()!.dispose();
    this.materials.dispose();
    this.solid.depthTexture?.dispose(); this.solid.dispose(); this.far.dispose();
  }
}

export const createVoxelStyle = (): StyleRenderer => new VoxelStyle();
