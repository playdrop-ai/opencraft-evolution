/** Toon style, "Enamel": flat pools of coloured glass split by thin brass wire. See docs/DESIGN.md. */
import * as THREE from "three/webgpu";
import type { FrameView } from "../../../contract";
import { SHADOW_LAYER, type BlockPaint, type BlockPlace, type ObjectLook, type OutputSpec, type QualityProfile, type RenderContext, type StyleFactory, type StyleOutput, type StyleRenderer, type TerrainView } from "../../types";
import { crackMap } from "../../core/cracks";
import { uniform } from "../../core/tsl";
import { landStamp } from "../../core/shadow-beat";
import { distinctDrawables, inPieces, materialsIn } from "../../core/warmup";
import { carriedPaint } from "./carried";
import { LightsOnWater } from "../../core/camps";
import { Crowns } from "./crown";
import { CrownLeaves } from "./foliage";
import { Crops } from "./crops";
import { TurfLeaves } from "./grass";
import { Halos } from "./halo";
import { ToonLight } from "./light";
import { paintSheets } from "./paint";
import { ToonObjects } from "./objects";
import { buildPaletteTexture } from "./palette";
import { WorldScan } from "./scan";
import { backdropOf, skyMesh } from "./sky";
import { cutoutMaterial, glassMaterial, solidMaterial, type ToonKit } from "./terrain";
import { waterMaterial } from "./water";


/** What each tier buys. Leaves are the only large vertex cost, so they carry most of the difference. */
interface Extras { lean: boolean; /** Leaves with a third of the triangles, for phones. */ slim: boolean; leafRange: number; leafCapacity: number; density: number; lamps: number; roundLamps: number }
function extrasFor(q: QualityProfile): Extras {
  if (q.mobile) return q.tier === "low" ? { lean: true, slim: true, leafRange: 16, leafCapacity: 700, density: 0.6, lamps: 24, roundLamps: 0 }
    : q.tier === "medium" ? { lean: true, slim: true, leafRange: 24, leafCapacity: 1600, density: 0.8, lamps: 32, roundLamps: 3 }
      : { lean: false, slim: true, leafRange: 28, leafCapacity: 2200, density: 0.85, lamps: 48, roundLamps: 4 };
  return q.tier === "low" ? { lean: true, slim: true, leafRange: 28, leafCapacity: 2400, density: 0.8, lamps: 48, roundLamps: 4 }
    : q.tier === "medium" ? { lean: false, slim: false, leafRange: 42, leafCapacity: 5000, density: 1, lamps: 96, roundLamps: 8 }
      : { lean: false, slim: false, leafRange: 56, leafCapacity: 9000, density: 1.1, lamps: 96, roundLamps: 10 };
}

let own = 0;
const lend: THREE.Object3D["onBeforeShadow"] = (_renderer, object, _camera, _light, geometry) => { own = geometry.drawRange.count; geometry.setDrawRange(0, object.userData.share as number); };
const giveBack: THREE.Object3D["onAfterShadow"] = (_renderer, _object, _camera, _light, geometry) => { geometry.setDrawRange(0, own); };

class ToonStyle implements StyleRenderer {
  readonly id = "toon" as const;
  readonly scene = new THREE.Scene();
  output: OutputSpec = { depth: true, samples: 1, hdr: false };

  private ctx!: RenderContext;
  private light!: ToonLight;
  private view!: TerrainView;
  /** A second view of the land for the shadow map alone. It leaves out every wall that no sky light reaches. */
  private casters!: TerrainView;
  private casterRoot!: THREE.Object3D;
  private objects!: ToonObjects;
  private kit!: ToonKit;
  private paint!: ReturnType<typeof paintSheets>;
  private scan!: WorldScan;
  private readonly lights = new LightsOnWater();
  private leaves!: TurfLeaves;
  private foliage!: CrownLeaves;
  private crops!: Crops;
  private land!: THREE.Object3D;
  private halos!: Halos;
  private crowns!: Crowns;
  private sky!: THREE.Mesh;
  private readonly textures: THREE.Texture[] = [];
  private readonly materials: THREE.Material[] = [];

  async create(ctx: RenderContext): Promise<void> {
    this.ctx = ctx;
    const q = ctx.quality, extras = extrasFor(q);
    // Marks, wires and bands smooth themselves in the shader, so only block outlines need help. Four samples fix
    // those at a fraction of the cost of a post pass, and nothing gets blurred.
    this.output = { depth: true, samples: q.tier === "low" ? 1 : 4, hdr: false };
    this.scene.name = "toon";
    this.light = new ToonLight(ctx.nodes, extras.roundLamps);
    this.light.setQuality(q);
    // The sun stays out of the scene on purpose. three draws the shadow map in the middle of the main pass; a light
    // that one of the two cameras cannot see changes the light list in between, and then every object after it is
    // thrown away and rebuilt, in every frame. No shader here reads scene lights, so nothing misses it.

    const palette = buildPaletteTexture();
    const { marks, pictures } = this.paint = paintSheets(extras.lean);
    this.textures.push(marks, palette, pictures);
    await ctx.breathe();
    this.scan = new WorldScan(extras.leafRange, Math.min(72, q.viewDistance), q.viewDistance, extras.density);
    this.light.backdrop = backdropOf(ctx.nodes, this.light, marks);
    const cracks = crackMap(); this.textures.push(cracks);
    const kit: ToonKit = { cracks, nodes: ctx.nodes, light: this.light, vertex: ctx.terrain.vertex, palette, marks, pictures, lean: extras.lean, crownEnd: uniform(1), tuftEnd: uniform(1) };
    const crops = uniform(new THREE.Vector4());
    const opaque = solidMaterial(kit), cutout = cutoutMaterial(kit, crops), glass = glassMaterial(kit), liquid = waterMaterial(kit, this.scan, this.lights);
    cutout.alphaToCoverage = this.output.samples > 1;
    this.view = ctx.terrain.createView({ scene: this.scene, materials: { opaque, cutout, glass, liquid }, receiveShadow: true });
    this.land = this.scene.children[this.scene.children.length - 1];
    this.casters = ctx.terrain.createView({ scene: this.scene, materials: { opaque, cutout }, castShadow: { opaque: true, cutout: true }, receiveShadow: true });
    this.casterRoot = this.scene.children[this.scene.children.length - 1];
    this.sky = skyMesh(ctx.nodes, this.light.backdrop);
    this.leaves = new TurfLeaves(kit, extrasFor({ ...q, tier: "high" }).leafCapacity, extras.slim);
    this.leaves.tune(extras.leafCapacity, extras.leafRange);
    this.crops = new Crops(kit, this.scene, ctx, crops);
    this.foliage = new CrownLeaves(kit, extras.slim);
    this.foliage.tune(q);
    this.halos = new Halos(ctx.nodes, this.light, extras.lamps);
    this.crowns = new Crowns(ctx.nodes, this.light);
    this.materials.push(opaque, cutout, glass, liquid, this.sky.material as THREE.Material);
    this.scene.add(this.sky, this.leaves.mesh, this.foliage.mesh, this.halos.mesh, this.crowns.mesh);
    this.objects = new ToonObjects((this.kit = kit));
  }

  resize(): void { /* draws straight into core's target */ }

  /** Everything is compiled against a small stand-in with the same formats as core's target. */
  async warm(progress: (done: number) => void): Promise<void> {
    const { samples, depth } = this.output, { ctx, scene } = this;
    const stand = new THREE.RenderTarget(16, 16, { depthBuffer: depth, samples: samples === 4 ? 4 : 0, colorSpace: THREE.SRGBColorSpace, generateMipmaps: false });
    const saved: Array<[THREE.Object3D, boolean, boolean, number]> = [];
    try {
      let paint = 0, pipelines = 0;
      const report = () => progress((paint + pipelines) * 0.4);
      // Settle both before throwing so neither can write to a disposed target.
      const results = await Promise.allSettled([
        this.paint.load(() => ctx.breathe()).then(() => { paint = 1; report(); }),
        ctx.compileScene(scene, stand, (p) => { pipelines = p; report(); }),
      ]);
      for (const result of results) if (result.status === "rejected") throw result.reason;
      await ctx.breathe();
      // The first draw creates the shadow pipelines. Include every caster
      // even if this tier starts without shadows, as it may be raised in play.
      scene.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh || !o.castShadow) return;
        saved.push([o, o.visible, o.frustumCulled, o.layers.mask]);
        o.visible = true; o.frustumCulled = false; o.layers.enable(SHADOW_LAYER);
      });
      const picture = () => { this.light.renew(); this.draw(stand); };
      if (ctx.live) await inPieces(ctx, materialsIn(scene), picture, (p) => progress(0.8 + p * 0.2)); else picture();
    } finally {
      for (const [o, visible, culled, mask] of saved) { o.visible = visible; o.frustumCulled = culled; o.layers.mask = mask; }
      this.light.renew();
      stand.dispose();
    }
    progress(1);
  }

  /** All but the shadow map, which three keeps to itself: the first picture with a body in it builds that. */
  async join(layer: THREE.Object3D): Promise<void> {
    const { samples, depth } = this.output, stand = new THREE.RenderTarget(16, 16, { depthBuffer: depth, samples: samples === 4 ? 4 : 0, colorSpace: THREE.SRGBColorSpace, generateMipmaps: false });
    try { await this.ctx.compile(distinctDrawables(layer), this.scene, stand); } finally { stand.dispose(); }
  }

  private draw(target: THREE.RenderTarget): void {
    const { renderer, camera } = this.ctx, before = renderer.getRenderTarget(), clear = renderer.autoClear;
    renderer.setRenderTarget(target);
    renderer.autoClear = true;
    renderer.render(this.scene, camera);
    renderer.autoClear = clear;
    renderer.setRenderTarget(before);
  }

  render(frame: FrameView, out: StyleOutput): void {
    const { camera, quality, world } = this.ctx, at = camera.position;
    this.light.update(frame, this.ctx.nodes.viewDistance.value as number);
    if (world) {
      this.scan.update(world, at.x, at.z, quality.mobile ? 0.5 : 0.7, frame.camera.yaw);
      this.leaves.sync(this.scan.tufts, this.scan.tuftVersion, at.x, at.z);
      this.crops.update();
      this.foliage.update(this.land, camera, frame.camera);
      this.light.setLamps(this.scan.lamps, at.x, at.y, at.z);
      this.lights.update(this.scan.lamps, this.scan.lampVersion, at, frame.camera.yaw, world, frame.dt);
      this.halos.sync(this.scan.lamps, this.scan.lampVersion, at, world);
      this.crowns.sync(this.scan.crowns, this.scan.crownVersion, at.x, at.z);
    }
    this.cullCasters(frame);
    this.view.cull(camera, null);
    const { target, clip } = out;
    if (clip) { target.scissor.set(clip.x, clip.y, clip.width, clip.height); target.scissorTest = true; }
    this.draw(target);
    if (clip) { target.scissor.set(0, 0, target.width, target.height); target.scissorTest = false; }
  }

  /**
   * Both views draw the same geometry, each its own share of it, and three draws the shadow map in the middle of the main
   * pass. So the share of a caster is noted here and lent to the geometry for just that one draw.
   */
  private cullCasters(frame: FrameView): void {
    const shadow = this.light.follow(frame, landStamp(this.casterRoot));
    this.casters.setVisible(shadow !== null);
    if (!shadow) return;
    this.casters.cull(this.ctx.camera, { ...shadow, castersOnly: true });
    for (const o of this.casterRoot.children) {
      if (!o.visible) continue;
      o.userData.share = (o as THREE.Mesh).geometry.drawRange.count;
      o.onBeforeShadow = lend; o.onAfterShadow = giveBack;
    }
  }

  sleep(): void {
    this.light.sleep();
  }
  trim(): void {
    this.scan.water.trim();
    // Both arrays are painted once in RAM. Dispose only the GPU copies between visits.
    for (const t of [this.paint.marks, this.paint.pictures]) { t.dispose(); t.needsUpdate = true; }
  }
  objectMaterial(look: ObjectLook): THREE.Material { return this.objects.material(look); }
  blockPaint(at: BlockPlace): BlockPaint { return carriedPaint(this.kit, at); }
  /**
   * Leaves and shadows follow a new quality at once: they are most of what this style costs. Smoothing of the block
   * outlines, the shape of a leaf and the width of the shadow filter are part of pipelines and stay as they were built.
   */
  setQuality(q: QualityProfile): void {
    const extras = extrasFor(q);
    this.light.setQuality(q);
    this.leaves.tune(extras.leafCapacity, extras.leafRange);
    this.foliage.tune(q);
    this.scan.tune(extras.leafRange, extras.density);
  }
  stats(): Record<string, number> { return { tufts: this.scan?.tufts.length ?? 0, crownTris: this.foliage?.triangles ?? 0, lamps: this.scan?.lamps.length ?? 0, waylamps: this.scan?.crowns.length ?? 0, materials: this.materials.length + 4 }; }

  dispose(): void {
    this.view?.dispose(); this.casters?.dispose();
    for (const t of this.textures) t.dispose();
    for (const m of this.materials) m.dispose();
    this.leaves?.dispose(); this.crops?.dispose(); this.foliage?.dispose(); this.halos?.dispose(); this.crowns?.dispose(); this.scan?.dispose();
    this.light?.sun.shadow.dispose();
    this.sky?.geometry.dispose();
  }
}

export const createToonStyle: StyleFactory = () => new ToonStyle();
