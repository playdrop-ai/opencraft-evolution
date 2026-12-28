/**
 * The Real style: physically based matter under a computed sky, with light that bounces.
 * One frame: traced light -> sun shadows -> solid world -> occlusion and air -> water and glass -> steadying, glow, film.
 */
import * as THREE from "three/webgpu";
import type { FrameView } from "../../../contract";
import type { BlockPaint, BlockPlace, ObjectLook, OutputSpec, QualityProfile, RenderContext, StyleFactory, StyleOutput, StyleRenderer, TerrainView, N } from "../../types";
import { LampWatch, LightsOnWater } from "../../core/camps";
import { cachedMaterials } from "../../core/style-manager";
import { distinctDrawables } from "../../core/warmup";
import { Air } from "./air";
import { RealLight, registerLight } from "./light";
import { BounceVolume } from "./bounce";
import { Fluids } from "./fluids";
import { Ground, leavesByNeed, withoutNatural, type GroundForm } from "./ground";
import { Fires } from "./ground/fires";
import { buildLooks, type LookTables } from "./looks";
import { buildNoiseTexture } from "./noise-texture";
import { objectMaterial } from "./objects";
import { farMaterial } from "./far";
import { lampPeak } from "../../core/hush";
import { cell } from "./cell";
import { drawnMaps, type DrawnMaps } from "./drawn";
import { tintCrystals } from "./crystals";
import { Post } from "./post";
import { SunShadows, mapsOf } from "./shadows";
import { Sky } from "./sky";
import { cameraPosition, output, positionView, positionWorld, vec4 } from "./tsl";
import { View } from "./view";

/** True when an object or one of its visible children has something to draw. */
const shown = (o: THREE.Object3D): boolean => o.visible && ((o as THREE.Mesh).isMesh || o.children.some(shown));

const ease = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Draws a frame may reach before work that can wait has to. The last few belong to the compositor. */
const FULL = 138;

/** The most the camera opens up, inside the ground. */
const MOST_OPEN = 3.2;

class RealStyle implements StyleRenderer {
  readonly id = "real" as const;
  readonly output: OutputSpec = { depth: false, samples: 1, hdr: false };
  readonly ownAimMarks = true;
  readonly scene = new THREE.Scene();

  private ctx!: RenderContext;
  private noise!: THREE.DataTexture;
  private sky!: Sky;
  private looks!: LookTables;
  private shadows!: SunShadows;
  private air!: Air;
  private post!: Post;
  private bounce: BounceVolume | null = null;
  private fluids!: Fluids;
  private terrain!: TerrainView;
  private fluidTerrain!: TerrainView;
  private readonly fluidScene = new THREE.Scene();
  private readonly view = new View();
  private readonly materials: THREE.Material[] = [];
  private ground!: Ground;
  private readonly objects = cachedMaterials((look: ObjectLook) => objectMaterial(look, this.ctx.nodes));
  private size = { width: 1, height: 1 };
  /** Only where the water cannot mirror the picture: the lamps around, and the camps it shows instead. */
  private lights: LightsOnWater | null = null;
  private readonly lamps = new LampWatch(80);
  private fires!: Fires;
  private asleep = false;
  /** Draws of the last frame without its shadow maps. */
  private usual = 0;
  private hour = 0;

  async create(ctx: RenderContext): Promise<void> {
    this.ctx = ctx;
    this.output.hdr = ctx.caps.hdr;
    const q = ctx.quality, webgpu = ctx.caps.backend === "webgpu";
    registerLight(ctx.renderer);
    this.noise = buildNoiseTexture();
    this.sky = new Sky(ctx, this.noise);
    if (ctx.live) await ctx.breathe();
    this.looks = buildLooks(); tintCrystals(this.looks);
    if (ctx.live) await ctx.breathe();
    this.ground = new Ground(ctx, this.scene, this.noise, this.sky, this.looks, mapsOf(q).use || !q.mobile, q.post ? this.view.frame : null);
    this.shadows = new SunShadows(ctx, this.ground.made, webgpu && !q.mobile, { solid: withoutNatural, cut: leavesByNeed, torn: this.ground.torn, naturalSolids: true });
    this.air = new Air(this.sky, ctx.nodes);
    if (ctx.caps.compute && !q.mobile && q.tier !== "low") this.bounce = new BounceVolume(ctx, this.sky, this.looks.mean, this.air.openness, q.tier === "high");
    if (this.bounce) this.ground.sheets.rebuilt = (x, z, size) => this.bounce!.rebuilt(x, z, size);
    this.post = new Post(ctx, this.view, this.sky, this.air, this.shadows, this.bounce);
    const deps = { sky: this.sky, shadows: this.shadows, bounce: this.bounce, frame: this.view.frame, pulse: ctx.nodes.pulse, hush: ctx.nodes.hush, time: ctx.nodes.time };
    this.scene.add(new RealLight(deps));
    (this.scene as unknown as { fogNode: unknown }).fogNode = vec4(this.air.see(output.rgb, positionWorld, cameraPosition, positionView.z.negate(), lampPeak(cell.lamp)), output.a);
    if (!q.post) this.lights = new LightsOnWater();
    this.fires = new Fires(this.noise, ctx.nodes); this.scene.add(this.fires.mesh);
    this.fluids = new Fluids({ vertex: ctx.terrain.vertex, nodes: ctx.nodes, sky: this.sky, shadows: this.shadows, air: this.air, view: this.view, looks: this.looks, noise: this.noise, stuff: this.ground.stuff, bounce: this.bounce, solid: this.post.behind.texture, depth: this.post.main.depthTexture!, mirror: q.post, lights: this.lights, webgpu: ctx.caps.backend === "webgpu" });
    this.post.seen = (t) => this.fluids.through(t);
    this.shadows.useSheets(this.ground);
    if (import.meta.env.DEV) (globalThis as { __ground?: (form: GroundForm) => void }).__ground = (form) => this.ground.setForm(form);
    const opaque = this.ground.terrain("opaque"), cutout = this.ground.terrain("cutout");
    this.materials.push(opaque, cutout, this.fluids.water, this.fluids.glass);
    if (ctx.live) await ctx.breathe();
    this.terrain = ctx.terrain.createView({ scene: this.scene, materials: { opaque, cutout }, madeOnly: true });
    this.fluidTerrain = ctx.terrain.createView({ scene: this.fluidScene, materials: { liquid: this.fluids.water, glass: this.fluids.glass } });
  }

  resize(width: number, height: number): void { this.size = { width, height }; if (!this.asleep) this.post.resize(width, height); }

  /** "a" is the playable terrain. "b" is a development-only comparison. */
  get groundForm(): GroundForm { return this.ground.form; }
  set groundForm(form: GroundForm) { this.ground.setForm(form); }

  async warm(progress: (done: number) => void): Promise<void> {
    // Image decoding runs in workers. The shader compiler only needs the already-allocated texture arrays.
    // Let both settle before disposing a failed look so the other cannot write to freed textures.
    let maps = 0, shaders = 0;
    const report = () => progress((maps + shaders) * 0.5);
    const results = await Promise.allSettled([
      this.ground.load((p) => { maps = p; report(); }),
      this.warmShaders((p) => { shaders = p; report(); }),
    ]);
    for (const result of results) if (result.status === "rejected") throw result.reason;
    progress(1);
  }

  private async warmShaders(progress: (done: number) => void): Promise<void> {
    const { ctx, post } = this;
    // The camera must look like the one used in play: same layers, same coordinate system.
    this.view.update(ctx.camera, this.size.width, this.size.height, false);
    await this.sky.maps.warm();
    if (this.bounce) await this.bounce.warm();
    const shadow = this.shadows.warmParts();
    await ctx.compile([...shadow.objects, ...this.ground.warmShadow()], shadow.scene, shadow.target, shadow.camera);
    progress(0.16);
    // No region has arrived yet, so the terrain is warmed with sample meshes. Everything goes to the target it is really
    // drawn into: solid things to `main`, see-through ones to `scene`, or the first real frame would build them again.
    const clear = (o: THREE.Object3D): boolean => ((m) => (Array.isArray(m) ? m.some((x) => x.transparent) : m.transparent))((o as THREE.Mesh).material);
    const things = distinctDrawables(this.scene);
    // Bodies wear one plain material in the shadow maps. Without this the first creature that came near built it in play.
    this.scene.overrideMaterial = shadow.movers;
    try { await ctx.compile(things.filter((o) => o.castShadow), this.scene, shadow.target, shadow.camera); } finally { this.scene.overrideMaterial = null; }
    await ctx.compile([...this.terrain.warmObjects(), ...things.filter((o) => !clear(o))], this.scene, post.main, this.view.camera);
    await ctx.compile(this.fluidTerrain.warmObjects(), this.fluidScene, post.scene, this.view.camera);
    await ctx.compile(things.filter(clear), this.scene, post.scene, this.view.camera);
    progress(0.6);
    const last = new THREE.RenderTarget(1, 1, { depthBuffer: false, generateMipmaps: false, type: this.output.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType, colorSpace: this.output.hdr ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace });
    let done = 0;
    try {
      await post.warm(last, () => progress(0.6 + (0.4 * ++done) / post.passes));
    } finally { last.dispose(); }
  }

  async join(layer: THREE.Object3D): Promise<void> {
    const { ctx, post, scene } = this, shadow = this.shadows.warmParts(), things = distinctDrawables(layer, (o) => `${o.castShadow}`), casts = things.filter((o) => o.castShadow);
    const clear = things.filter((o) => ((o as THREE.Mesh).material as THREE.Material).transparent), solid = things.filter((o) => !clear.includes(o));
    await ctx.compile(solid, scene, post.main, this.view.camera);
    await ctx.compile(casts, scene, shadow.target, shadow.camera, shadow.movers);
    await ctx.compile(clear, scene, post.scene, this.view.camera);
  }

  render(frame: FrameView, out: StyleOutput): void {
    const { ctx, view, post, sky } = this, r = ctx.renderer;
    if (this.asleep) { this.asleep = false; post.resize(this.size.width, this.size.height); post.reset(); view.forget(); }
    const before = { target: r.getRenderTarget(), auto: r.autoClear, opaque: r.opaque, transparent: r.transparent };
    const dt = Math.min(0.1, Math.max(0, frame.dt));
    sky.update(frame); sky.maps.update(view.cut || this.hourJumped(frame));
    view.update(ctx.camera, this.size.width, this.size.height, post.steady);
    const c = frame.camera, around = ctx.lightAt(c.x, c.y, c.z);
    this.air.openness.value += (Math.pow(around.x, 1.6) - this.air.openness.value) * (view.cut ? 1 : Math.min(1, dt * 1.6));
    this.setHour(frame);
    const world = ctx.world;
    this.lamps.setWorld(world);
    if (world) this.lamps.step(world, c.x, c.z);
    this.fires.update(this.lamps.lamps, this.lamps.version, c);
    if (this.lights && world && (sky.night.value as number) > 0.1) { this.lights.update(this.lamps.lamps, this.lamps.version, c, c.yaw, world, dt); }
    this.ground.picture(this.size.height, view.camera.fov, post.steady); this.ground.update(frame, view.camera, around.x < 0.2);
    this.shadows.watchTerrain(); this.bounce?.update(view.camera.position, dt);
    const drawn = (): number => r.info.render.drawCalls, start = drawn();
    this.shadows.update(sky.lightVector, sky.lightColor.value.y, this.scene, frame, FULL - this.usual);
    const forShadows = drawn() - start;

    this.terrain.cull(view.camera);
    r.autoClear = true; r.opaque = true; r.transparent = false;
    r.setRenderTarget(post.main); r.render(this.scene, view.camera);
    r.opaque = before.opaque; r.transparent = before.transparent;
    this.fluidTerrain.cull(view.camera);
    const wet = this.fluidScene.children.some(shown);
    post.beforeFluids(wet);
    r.autoClear = false; r.setRenderTarget(post.scene);
    if (wet) r.render(this.fluidScene, view.camera);
    r.opaque = false; r.transparent = true; r.render(this.scene, view.camera);
    r.opaque = before.opaque; r.transparent = before.transparent; r.autoClear = true;
    // The wide shadow map makes a frame heavier than its neighbours, so such a frame saves elsewhere.
    post.finish(out, dt, forShadows > 20);
    this.usual = drawn() - start - forShadows;
    r.setRenderTarget(before.target); r.autoClear = before.auto;
  }

  /** Someone slept, or the picture is held at another hour. */
  private hourJumped(frame: FrameView): boolean { const leap = Math.abs(frame.dayPhase - this.hour); return Math.min(leap, 1 - leap) > 0.02; }

  /** What the hour and the place ask of air and film: mist at dawn, beams of a low sun, how far the camera opens. */
  private setHour(frame: FrameView): void {
    const { sky, air, post } = this, p = frame.dayPhase - Math.floor(frame.dayPhase + 0.5), night = sky.night.value as number, high = sky.lightVector.y, open = ease(0, 0.12, air.openness.value as number);
    // There is nothing to get used to slowly then.
    if (this.hourJumped(frame)) post.reset();
    this.hour = frame.dayPhase;
    air.dawn.value = ease(-0.04, 0.008, p) * ease(0.12, 0.045, p) * open;
    post.beams.value = (1 - night) * ease(0.0, 0.05, high) * ease(0.66, 0.2, high);
    // The exposure of the hour in the open. Under a crown or a roof less light falls than there, and the camera follows the
    // picture further; inside the ground it opens up by up to a hundred times, and still leaves what no lamp reaches dark.
    const set = sky.exposure.value as number, deep = Math.min(MOST_OPEN, Math.max(set * 3.4, set * Math.pow(100, 1 - open)));
    post.setting.value.set(set, (1 - (0.3 + 0.49 * open) * night) * (0.075 + 0.925 * open), Math.max(1.05, (deep / set) * (1 - 0.35 * night * open)));
  }

  objectMaterial(look: ObjectLook): THREE.Material { return this.objects.get(look); }
  farMaterial(tone: N, light: N): THREE.Material { return farMaterial(tone, light, this.noise, this.ctx.nodes); }
  footing(x: number, y: number, z: number): number { return this.ground.footing(x, y, z); }
  blockPaint(at: BlockPlace): BlockPaint { return this.ground.made.carried(at); }

  /** Lower settings take effect at once. Extras that were not built at the start need a restart to appear. */
  setQuality(q: QualityProfile): void {
    this.ground.tune(q);
    this.shadows.retune(q);
    this.post.setExtras(q.post); if (this.bounce) this.bounce.enabled = q.tier !== "low";
  }

  sleep(): void { this.asleep = true; this.post.resize(1, 1); this.shadows.sleep(); }
  trim(): void { this.ground.sheets.sleep(); this.ground.stuff.trim(); this.sky.maps.trim(); }

  stats(): Record<string, number | string> {
    return { materials: this.materials.length, targetsMB: Math.round(this.post.bytes / 1048576), shadowMB: Math.round(this.shadows.bytes / 1048576), cloudMB: Math.round(this.sky.maps.bytes / 1048576), bounceMB: Math.round((this.bounce?.bytes ?? 0) / 104857.6) / 10, shadowDraws: this.shadows.draws, shadowTris: this.shadows.triangles, ...this.ground.stats() };
  }

  dispose(): void {
    // Creation can stop between work slices or while attaching the second view.
    this.terrain?.dispose(); this.fluidTerrain?.dispose(); this.fires?.dispose();
    this.ground?.dispose(); this.fluids?.dispose(); this.bounce?.dispose();
    this.shadows?.dispose(); this.post?.dispose(); this.objects.dispose();
    for (const m of this.materials) m.dispose();
    this.noise?.dispose(); this.sky?.table.dispose(); this.sky?.maps.dispose();
    this.looks?.ramp.dispose(); this.looks?.numbers.dispose();
  }
}

export const createRealStyle: StyleFactory = () => new RealStyle();
