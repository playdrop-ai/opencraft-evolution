/**
 * The Real style: physically based matter under a computed sky, with light that bounces.
 * One frame: traced light -> sun shadows -> solid world -> occlusion and air -> water and glass -> steadying, glow, film.
 */
import * as THREE from "three/webgpu";
import type { FrameView, Vec3, WorldView } from "../../../contract";
import type { BlockPaint, BlockPlace, ObjectLook, OutputSpec, QualityProfile, RenderContext, StyleFactory, StyleOutput, StyleRenderer, TerrainView, N } from "../../types";
import { LightsOnWater } from "../../core/camps";
import { Ridges } from "./ridges";
import { PlacedLights } from "./placed-lights";
import { cachedMaterials } from "../../core/style-manager";
import { distinctDrawables } from "../../core/warmup";
import { Air } from "./air";
import { Around } from "./around";
import { RoomLight } from "./room-light";
import { followSky, SkyAccess } from "./shelter";
import { RealLight, registerLight } from "./light";
import { BounceVolume } from "./bounce";
import { HandLight } from "./carried-lamps";
import { KeyLamps } from "./key-lamp";
import { Fluids } from "./fluids";
import { drawRefraction } from "./refraction";
import { Ground, withoutNatural, type GroundForm } from "./ground";
import { Fires } from "./ground/fires";
import { buildLooks, type LookTables } from "./looks";
import { buildNoiseTexture } from "./noise-texture";
import { objectMaterial } from "./objects";
import { farMaterial } from "./far";
import { COLUMNS } from "./far-steps";
import { farTones } from "./far-tones";
import { lampPeak } from "../../core/hush";
import { cell } from "./cell";
import { drawnMaps, type DrawnMaps } from "./drawn";
import { tintCrystals } from "./crystals";
import { Post } from "./post";
import type { HandShadow } from "./hand-shadow";
import { SunShadows, mapsOf } from "./shadows";
import { Sky } from "./sky";
import { cameraPosition, output, positionView, positionWorld, vec4 } from "./tsl";
import { View } from "./view";

const ease = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Preserve bright detail beyond an opening as the eye adapts to a dark room.
 * A sealed cave can be lit by lava or fire alone, even at noon. */
export function windowLight(sky: number, night: number, underwater: boolean): number {
  if (underwater) return 0;
  return (1 - night) * (1 - ease(0, 0.12, sky)) * ease(0, 0.004, sky);
}

/**
 * Who shines for the flames in hands in this frame, and whose shade the relief close by takes. The volume follows their light only while it is on and knows the place: never on low settings, and
 * not yet in the moments after they were raised again, after travel or a leap of the hour. `hand` gets just the share that is missing, so the two add up to one flame and none goes out with the
 * quality. The share goes into its light here, once a frame: with light followed in full it is 0, nobody looks for a flame in sight, and each pixel is through with one question.
 * Call it after the volume has moved on, or a cut would leave one dark frame.
 */
export function carryFlames(hand: HandLight, keys: KeyLamps | null, bounce: BounceVolume | null, world: WorldView | null, camera: Vec3, eye: THREE.Vector3, ahead: Vec3, dt: number, cut: boolean): void {
  const share = (bounce?.share.value as number | undefined) ?? 0, left = 1 - share;
  hand.update(left > 0 ? world : null, camera);
  if (share > 0) hand.light.value.multiplyScalar(left);
  if (!keys) return;
  const lamps = bounce?.sources, found = lamps?.some((l) => l !== null) ?? false;
  // While nothing of the volume shows, its lamps are chosen without easing in: the flame in the hand has shaded the relief all along, and must not let go of it for that.
  if (bounce && lamps) keys.follow(lamps, bounce.occupancy, eye, ahead, dt, cut || (found && share === 0), (l) => bounce.strength(l, eye) * share + ("holder" in l ? left : 0));
  if (left > 0 && !found) keys.hold(hand);
}

/** Draws a frame may reach before work that can wait has to. The last few belong to the compositor. */
const FULL = 138;

/** Share of a day without a picture from which on the clouds look at what they hold: a second and a half, shorter than any rest after which they are trimmed. */
const PAUSE = 1.5 / 1200;

/** The most the camera opens up, inside the ground, and how many times as far as in the open at the same hour: twice of both where light is followed, for nothing fills the dark there. */
const MOST_OPEN = 3.2, DEEPEST = 100;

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
  private readonly skyAccess = new SkyAccess();
  private post!: Post;
  private ridges?: Ridges;
  private bounce: BounceVolume | null = null;
  private around?: Around;
  /** Only without `bounce`: daylight under roofs. (`bounce` has one that stands by for low settings.) */
  private room?: RoomLight;
  /** The flames in hands, as whoever draws them tells of them, and their light wherever `bounce` does not follow it. The tier can drop in play, so it is always there. */
  private readonly handLight = new HandLight();
  private keyLamps: KeyLamps | null = null;
  private readonly ahead = new THREE.Vector3();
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
  private readonly lamps = new PlacedLights();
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
    const traced = ctx.caps.compute && !q.mobile && q.tier !== "low", apart = q.tier === "high";
    // Relief can only be shaded for a lamp where its light is still told from all other light: on medium it is part of what the walls hand on.
    this.keyLamps = !traced ? new KeyLamps(this.sky, 1) : apart ? new KeyLamps(this.sky) : null;
    this.ground = new Ground(ctx, this.scene, this.noise, this.sky, this.looks, mapsOf(q).use || !q.mobile, q.post ? this.view.frame : null, this.keyLamps);
    this.shadows = new SunShadows(ctx, this.ground.made, webgpu && !q.mobile, { solid: withoutNatural, cut: withoutNatural, naturalSolids: true });
    this.air = new Air(this.sky, ctx.nodes);
    if (traced) this.bounce = new BounceVolume(ctx, this.sky, this.looks.mean, apart, this.handLight.carried);
    if (this.bounce) this.ground.sheets.rebuilt = (x, z, size) => this.bounce!.rebuilt(x, z, size);
    if (apart) this.ground.leads = this.bounce;
    // (Steadying lends the mountains their space. Without it that picture holds no alpha. The tier may have changed since `q` was read, and `Post` goes by the new one.)
    if (webgpu && !q.mobile && q.tier === "high" && ctx.quality.post && typeof Worker !== "undefined") this.ridges = new Ridges(ctx, this.sky, this.view);
    this.post = new Post(ctx, this.view, this.sky, this.air, this.shadows, this.bounce, this.ridges);
    const few = q.mobile || q.tier === "low"; if (!this.bounce) this.room = new RoomLight(this.sky, this.looks.mean, few);
    this.around = new Around(this.sky, this.looks.mean, !this.bounce, few, this.room ?? this.bounce?.room);
    const deps = { sky: this.sky, around: this.around, room: this.room, handLight: this.handLight, openness: this.air.openness, shadows: this.shadows, bounce: this.bounce, frame: this.view.frame, pulse: ctx.nodes.pulse, hush: ctx.nodes.hush, time: ctx.nodes.time };
    this.scene.add(new RealLight(deps));
    (this.scene as unknown as { fogNode: unknown }).fogNode = vec4(this.air.see(output.rgb, positionWorld, cameraPosition, positionView.z.negate(), lampPeak(cell.lamp)), output.a);
    if (!q.post) this.lights = new LightsOnWater();
    this.fires = new Fires(ctx.nodes, { depth: this.post.main.depthTexture!, view: this.view, webgpu });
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

  warmScenes(): THREE.Object3D[] { return [this.fluidScene, this.fires.scene, ...this.post.warmScenes()]; }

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
    const shadow = this.shadows.warmParts();
    const terrainShadow = [...shadow.objects, ...this.ground.warmShadow()];
    // No region has arrived yet, so the terrain is warmed with sample meshes. Everything goes to the target it is really
    // drawn into: solid things to `main`, see-through ones to `scene`, or the first real frame would build them again.
    const clear = (o: THREE.Object3D): boolean => ((m) => (Array.isArray(m) ? m.some((x) => x.transparent) : m.transparent))((o as THREE.Mesh).material);
    const things = distinctDrawables(this.scene, (o) => `${o.castShadow}:${o.layers.mask}`);
    const cast = things.filter((o) => o.castShadow), transparent = things.filter(clear);
    const solid = [...this.terrain.warmObjects(), ...things.filter((o) => o.layers.test(this.view.camera.layers) && !clear(o))];
    const liquid = this.fluidTerrain.warmObjects();
    const last = new THREE.RenderTarget(1, 1, { depthBuffer: false, generateMipmaps: false, type: this.output.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType, colorSpace: this.output.hdr ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace });
    // Track cumulative progress across concurrent batches, with one share per pipeline.
    const count = terrainShadow.length + cast.length + solid.length + liquid.length + transparent.length + post.passes + 4;
    let done = 0;
    const batch = (objects: readonly THREE.Object3D[]) => {
      let before = 0;
      return (p: number) => {
        done += objects.length * (p - before); before = p;
        progress(Math.min(1, done / count));
      };
    };
    const tick = () => progress(Math.min(1, ++done / count));
    try {
      // Each call yields through the same frame budget. Wait for every lane,
      // even on failure, before releasing any targets shared by the jobs.
      const results = await Promise.allSettled([
        this.sky.maps.warm().then(tick),
        Promise.resolve(this.bounce?.warm()).then(tick),
        ctx.compile(terrainShadow, shadow.scene, shadow.target, shadow.camera, undefined, batch(terrainShadow)),
        ctx.compile(cast, this.scene, shadow.target, shadow.camera, shadow.movers, batch(cast)),
        ctx.compile(solid, this.scene, post.main, this.view.camera, undefined, batch(solid)),
        ctx.compile(liquid, this.fluidScene, post.scene, this.view.camera, undefined, batch(liquid)),
        ctx.compile(transparent, this.scene, post.scene, this.view.camera, undefined, batch(transparent)),
        ctx.compile([this.fires.mesh], this.fires.scene, post.scene, this.view.camera).then(tick),
        Promise.resolve(this.hands?.warm()).then(tick),
        post.warm(last, tick),
      ]);
      for (const result of results) if (result.status === "rejected") throw result.reason;
    } finally { last.dispose(); }
  }

  async join(layer: THREE.Object3D): Promise<void> {
    const { ctx, post, scene } = this, shadow = this.shadows.warmParts(), things = distinctDrawables(layer, (o) => `${o.castShadow}`), casts = things.filter((o) => o.castShadow);
    const clear = things.filter((o) => ((o as THREE.Mesh).material as THREE.Material).transparent), solid = things.filter((o) => !clear.includes(o));
    await ctx.compile(solid, scene, post.main, this.view.camera);
    await ctx.compile(casts, scene, shadow.target, shadow.camera, shadow.movers);
    await ctx.compile(clear, scene, post.scene, this.view.camera);
    await this.hands?.warm();
  }

  render(frame: FrameView, out: StyleOutput): void {
    const { ctx, view, post, sky } = this, r = ctx.renderer;
    if (this.asleep) { this.asleep = false; post.resize(this.size.width, this.size.height); post.reset(); view.forget(); }
    const before = { target: r.getRenderTarget(), auto: r.autoClear, opaque: r.opaque, transparent: r.transparent };
    const dt = Math.min(0.1, Math.max(0, frame.dt));
    // The same sky stands over every place, so a respawn or a return from another style paints nothing anew by itself.
    const leapt = this.hourJumped(frame); sky.update(frame); sky.maps.update(leapt, this.hourJumped(frame, PAUSE));
    view.update(ctx.camera, this.size.width, this.size.height, post.steady);
    const c = frame.camera, around = ctx.lightAt(c.x, c.y, c.z);
    // Who knows of roofs: the volume, or whoever stands in for it. The camera must not open for the day in a shut room either.
    this.room?.update(ctx.world, c, dt, view.cut || leapt); const roofs = this.bounce ? this.bounce.stand(c, dt, view.cut || leapt) : this.room ?? null;
    const visible = this.skyAccess.at(this.bounce?.share.value ? this.bounce.occupancy : roofs, c, around.x, view.cut);
    this.air.openness.value = followSky(this.air.openness.value, visible, dt, view.cut);
    this.setHour(frame, visible);
    const world = ctx.world;
    this.lamps.update(ctx.terrain, c);
    // (Before anything reads the sky in this frame, for it is written into the same picture.)
    // On a live downgrade the High pipeline stays in place, but no longer
    // lights metal lamp by lamp. Include them in reflections until it resumes.
    const individualLamps = this.bounce?.lampsApart && !roofs;
    this.around?.update(world, c, around, dt, view.cut || leapt, individualLamps ? undefined : this.lamps.lamps);
    this.fires.setLight(sky.exposure.value as number, this.air.openness.value as number, post.steady ? (view.frame.value as number) : -1, sky.up.value as THREE.Vector3);
    // (After the fires: lava is as bright for the camera as they are.)
    const under = this.air.water.follow(world, view.camera.position, frame.underwater, this.ahead.setFromMatrixColumn(view.camera.matrixWorld, 2).negate(), view.camera.near);
    this.fires.update(this.lamps.lamps, this.lamps.version, c);
    if (this.lights && world && (sky.night.value as number) > 0.1) { this.lights.update(this.lamps.lamps, this.lamps.version, c, c.yaw, world, dt); }
    this.ground.picture(this.size.height, view.camera.fov, post.steady); this.ground.update(frame, view.camera, around.x < 0.2);
    this.shadows.watchTerrain(); this.bounce?.living.follow(frame.time, dt); this.bounce?.update(view.camera.position, dt);
    const drawn = (): number => r.info.render.drawCalls, start = drawn();
    carryFlames(this.handLight, this.keyLamps, this.bounce, world, c, view.camera.position, this.ahead.setFromMatrixColumn(view.camera.matrixWorld, 2).negate(), dt, view.cut);
    this.shadows.update(sky.lightVector, sky.lightColor.value.y, this.scene, frame, FULL - this.usual, this.bounce?.sources);
    const forShadows = drawn() - start;

    this.terrain.cull(view.camera);
    r.autoClear = true; r.opaque = true; r.transparent = false;
    this.ridges?.update(view.camera, this.size.width, this.size.height, this.air.openness.value, dt);
    r.setRenderTarget(post.main); r.render(this.scene, view.camera);
    r.opaque = before.opaque; r.transparent = before.transparent;
    this.fluidTerrain.cull(view.camera);
    drawRefraction(r, post, this.fluidScene, view.camera, this.fluids, under, this.fires.mesh.visible ? this.fires.scene : undefined);
    r.opaque = false; r.transparent = true; r.render(this.scene, view.camera);
    r.opaque = before.opaque; r.transparent = before.transparent; r.autoClear = true;
    // The wide shadow map makes a frame heavier than its neighbours, so such a frame saves elsewhere.
    post.finish(out, dt);
    this.usual = drawn() - start - forShadows;
    r.setRenderTarget(before.target); r.autoClear = before.auto;
  }

  /** Someone slept, or the picture is held at another hour. */
  private hourJumped(frame: FrameView, by = 0.02): boolean { const leap = Math.abs(frame.dayPhase - this.hour); return Math.min(leap, 1 - leap) > by; }

  /** What the hour and the place ask of air and film: mist at dawn, beams of a low sun, how far the camera opens. */
  private setHour(frame: FrameView, visible: number): void {
    const { sky, air, post } = this, p = frame.dayPhase - Math.floor(frame.dayPhase + 0.5), night = sky.night.value as number, high = sky.lightVector.y, open = ease(0, 0.12, air.openness.value as number);
    // There is nothing to get used to slowly then.
    if (this.hourJumped(frame)) post.reset();
    this.hour = frame.dayPhase;
    post.windowLight.value = windowLight(air.openness.value as number, night, frame.underwater);
    air.dawn.value = ease(-0.04, 0.008, p) * ease(0.12, 0.045, p) * open;
    post.beams.value = (1 - night) * ease(0.0, 0.05, high) * ease(0.66, 0.2, high);
    // The exposure of the hour in the open. Under a crown or a roof less light falls than there, and the camera follows the
    // picture further; inside the ground it opens up as far as eyes do in a minute or two, and still leaves what no lamp reaches dark.
    // The meter already follows a change in brightness over time. When the
    // last skylight closes, let it see into the dark before the mist settles.
    const aperture = Math.min(open, ease(0, 0.12, visible));
    const followed = 1 + ((this.bounce?.share.value as number | undefined) ?? 0) * (1 - aperture);
    const set = sky.exposure.value as number, deep = Math.min(MOST_OPEN * followed, Math.max(set * 3.4, set * Math.pow(DEEPEST * followed, 1 - aperture)));
    post.setting.value.set(set, (1 - (0.3 + 0.49 * open) * night) * (0.075 + 0.925 * open), Math.max(1.05, (deep / set) * (1 - 0.35 * night * open)));
  }

  objectMaterial(look: ObjectLook): THREE.Material { return this.objects.get(look); }
  get carriedLamps() { return this.handLight.carried; }
  /** Whoever draws one's own hands registers them here. */
  get hands(): HandShadow | null { return this.shadows.hands; }
  readonly farTones = farTones;
  farMaterial(tone: N, light: N): THREE.Material {
    const { caps, quality: q } = this.ctx;
    return farMaterial(tone, light, this.noise, this.ctx.nodes, caps.backend === "webgpu" && !q.mobile && q.tier !== "low" ? COLUMNS : 0);
  }
  footing(x: number, y: number, z: number): number { return this.ground.footing(x, y, z); }
  blockPaint(at: BlockPlace): BlockPaint { return this.ground.made.carried(at); }

  /** Lower settings take effect at once. Extras that were not built at the start need a restart to appear. */
  setQuality(q: QualityProfile): void {
    this.ground.tune(q);
    this.shadows.retune(q);
    this.post.setExtras(q.post); if (this.ridges) this.ridges.enabled = q.tier === "high"; if (this.bounce) this.bounce.enabled = q.tier !== "low";
  }

  /** (Reset first: a picture that is still to be read would keep its size, and its memory.) */
  sleep(): void { this.asleep = true; this.post.reset(); this.post.resize(1, 1); this.ridges?.sleep(); this.shadows.sleep(); }
  trim(): void { this.ground.sheets.sleep(); this.ground.stuff.trim(); this.sky.maps.trim(); }

  stats(): Record<string, number | string> {
    return { materials: this.materials.length, targetsMB: Math.round((this.post.bytes + (this.ridges?.bytes ?? 0)) / 1048576), shadowMB: Math.round(this.shadows.bytes / 1048576), cloudMB: Math.round(this.sky.maps.bytes / 1048576), bounceMB: Math.round((this.bounce?.bytes ?? 0) / 104857.6) / 10, bounceFaces: this.bounce?.faces ?? 0, mirrorRays: this.around?.rays ?? 0, mirrorSteps: this.around?.steps ?? 0, roomSweeps: (this.room ?? this.bounce?.room)?.sweeps ?? 0, shadowDraws: this.shadows.draws, shadowTris: this.shadows.triangles, ...this.ground.stats() };
  }

  dispose(): void {
    // Creation can stop between work slices or while attaching the second view.
    this.terrain?.dispose(); this.fluidTerrain?.dispose(); this.fires?.dispose();
    this.ground?.dispose(); this.fluids?.dispose(); this.bounce?.dispose(); this.room?.dispose();
    this.shadows?.dispose(); this.ridges?.dispose(); this.post?.dispose(); this.objects.dispose();
    for (const m of this.materials) m.dispose();
    this.noise?.dispose(); this.sky?.table.dispose(); this.sky?.maps.dispose();
    this.looks?.ramp.dispose(); this.looks?.numbers.dispose();
  }
}

export const createRealStyle: StyleFactory = () => new RealStyle();
