/**
 * RenderCore: the one object the app talks to for drawing. It opens the device, keeps region geometry, feeds the
 * styles, runs the wipe, scales resolution and comes back after a lost device.
 */
import * as THREE from "three/webgpu";
import type { SimCue } from "../../sim/cues";
import type { Preview } from "../../sim/hands";
import type { FrameView, RegionMesh, SimEvent, StyleId, Tier, WorldView } from "../../contract";
import { blockDef } from "../../content/blocks";
import { GraphicsLostError, type QualityProfile, type RenderCaps, type RenderContext, type SceneLayer, type StyleLoader, type StyleStatus } from "../types";
import type { CaptureStats } from "./capture";
import { Compositor } from "./compositor";
import { pictureRows } from "./rows";
import { openDevice, type Device } from "./device";
import { paceLinks } from "./webgl-links";
import { Drops } from "./drops";
import { FrameUniforms } from "./frame-nodes";
import { styleLoaders } from "./loaders";
import { Moments } from "../moments/moments";
import { lookThrough } from "../moments/view";
import { TargetOverlay } from "./overlay";
import { Particles } from "./particles";
import { PlanMarks } from "./plan-marks";
import { DynamicResolution, FramePacer, TierKeeper, isMobile, outputSize, profileFor } from "./quality";
import { skyAt } from "./sky-clock";
import { skyRule } from "./sky-rule";
import { StyleManager } from "./style-manager";
import { TerrainStore } from "./terrain";
import { Cord } from "./cord";
import { Backdrop } from "./backdrop";
import { FarLand } from "./far-land";
import { Surroundings, cameraOpen, eyeSky } from "./surroundings";
import { Breather, compileObjects, distinctDrawables } from "./warmup";
import { WorkClock, workDone } from "./work-clock";

export interface RenderCoreOptions {
  canvas: HTMLCanvasElement;
  /** Style to show first. Default pixel, the cheapest. */
  style?: StyleId;
  /** Leave it out to start from the device and step down when even the lowest resolution is too slow. */
  tier?: Tier;
  forceWebGL?: boolean;
  /** Try the requested style and Pixel only at first boot. The app can retry on a fresh WebGL surface. */
  conservativeStart?: boolean;
  /** Actors to build alongside the terrain shaders for the very first view. */
  dropLayer?: SceneLayer;
  hdr?: boolean;
  loaders?: Partial<Record<StyleId, StyleLoader>>;
  onStatus?: (status: StyleStatus) => void;
  onSwitched?: (style: StyleId, ms: number) => void;
  /** The graphics device went away. Nothing is drawn until `onShow`, so a game for one should stand still. */
  onLost?: () => void;
  /**
   * A style is on screen without a wipe: the first one, and again each time a lost device is back. It is another one
   * than asked for when that one could not be built, or when the player picked a new one in the meantime.
   */
  onShow?: (style: StyleId, forcedPixel: boolean) => void;
  /** The device was lost and could not be brought back. Show a message. */
  onFatal?: (message: string) => void;
}

/** Seconds that somebody has to wait in front of the page before a lost device is given up. A hidden page waits for ever. */
const PATIENCE = 20;
/** Seconds before a device is asked for again, longer from try to try. */
const PAUSES = [0.25, 0.5, 1, 2, 4];

/** So many losses in a minute and the cheapest style takes over; so many and it is no use. */
const LOSSES_CALM = 3, LOSSES_END = 6;

export class RenderCore {
  readonly terrain = new TerrainStore();
  private realSince = 0;
  readonly particles = new Particles();
  readonly drops = new Drops();
  /** Everything that answers what happens in the world. */
  readonly moments = new Moments(this.particles, (x, y, z, out) => this.lightAt(x, y, z, out));
  styles!: StyleManager;
  caps!: RenderCaps;
  quality: QualityProfile;
  /** True once a style is on screen. */
  running = false;

  private device!: Device;
  private compositor!: Compositor;
  private readonly uniforms = new FrameUniforms();
  private readonly overlay = new TargetOverlay();
  private readonly marks = new PlanMarks();
  private readonly cord = new Cord();
  private readonly around = new Surroundings();
  private readonly backdrop = new Backdrop(this.around);
  /** The coarse land behind the real one. */
  private readonly farLand = new FarLand();
  private readonly layers: SceneLayer[] = [this.overlay, this.marks, this.particles, this.moments.marks, this.moments.seat, this.moments.air, this.moments.smoke, this.drops, this.cord, this.backdrop, this.farLand];
  private readonly camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 256);
  private readonly breather = new Breather();
  private readonly resolution: DynamicResolution;
  private readonly pacer: FramePacer;
  private readonly tiers = new TierKeeper();
  private readonly clock = new WorkClock(() => workDone(this.device.renderer), (ms) => this.resolution.spent(ms));
  private world: WorldView | null = null;
  private size = { width: 0, height: 0 };
  private observer: ResizeObserver | null = null;
  private resized = true;
  private held: { clock?: number; time?: number } | null = null;
  private times: number[] = [];
  private cpuMs = 0;
  private lastPresent = 0;
  private measuring = false;
  /** Frame before and frame now. Styles may skip their shadow map every other frame, so reports take the larger. */
  private counts = [{ draws: 0, triangles: 0 }, { draws: 0, triangles: 0 }];
  private autoTier: boolean;
  private recovering = false;
  /** Devices opened so far. Whatever belongs to an earlier one is out of date. */
  private turn = 0;
  /** Why the device of this turn is gone, and when that happened in the last minute. */
  private lost: string | null = null;
  private losses: number[] = [];
  /** A device is being opened right now. A loss then only sends that work round once more. */
  private interrupt: ((reason: Error) => void) | null = null;
  /** There is something to take down. */
  private standing = false;
  /** The style to start with. */
  private wanted: StyleId;
  private closed = false;
  private readonly waiters: ((style: StyleId, ms: number) => void)[] = [];
  /** The frame as the picture shows it. One object for all frames, so nothing is allocated for it. */
  private readonly shown = {} as FrameView;
  /** Seconds the moments still have to run before the next picture, while a capture steps through them. */
  private ahead = 0;

  private constructor(private readonly options: RenderCoreOptions) {
    const mobile = isMobile();
    this.quality = profileFor(options.tier ?? (mobile ? "medium" : "high"), mobile);
    this.autoTier = !options.tier;
    this.wanted = options.style ?? "pixel";
    if (options.dropLayer) { this.drops.enabled = false; this.layers.push(options.dropLayer); }
    this.resolution = new DynamicResolution(this.quality.minScale, 1000 / this.quality.fpsCap);
    this.pacer = new FramePacer(this.quality.fpsCap);
    this.fitMoments();
  }
  private fitMoments(): void { this.particles.setLimit(this.quality.maxParticles); this.moments.air.setScale(this.quality.mobile ? 0.4 : this.quality.tier === "low" ? 0.5 : this.quality.tier === "medium" ? 0.75 : 1); }

  /** Opens the device and builds the first style. After this resolves, `render` draws real frames. */
  static async open(options: RenderCoreOptions): Promise<RenderCore> {
    const core = new RenderCore(options);
    try { await core.bringUp(); } catch (error) {
      // No caller gets this core to dispose if the device opened but preparation failed.
      core.dispose();
      throw error;
    }
    core.observer = new ResizeObserver(() => { core.resized = true; });
    core.observer.observe(options.canvas);
    // Some web views come back from the background with a stale size; measure again.
    document.addEventListener("visibilitychange", core.onVisible);
    return core;
  }

  private readonly onVisible = (): void => { if (!document.hidden) { this.resized = true; this.resolution.settle(); this.lastPresent = 0; } };

  private async connect(turn: number, style: StyleId): Promise<void> {
    const stale = () => this.closed || turn !== this.turn || this.lost !== null, before = this.caps?.backend;
    const device = await openDevice({
      canvas: this.options.canvas, forceWebGL: this.options.forceWebGL || before === "webgl2", webgpuOnly: before === "webgpu", hdr: this.options.hdr ?? true, onLost: (m) => this.deviceLost(turn, m),
    });
    if (stale()) { device.dispose(!this.closed); return; }
    this.device = device; this.standing = true;
    this.caps = this.device.caps;
    this.camera.coordinateSystem = this.device.renderer.coordinateSystem;
    if (this.caps.backend === "webgl2" && this.autoTier && this.quality.tier === "high") {
      this.quality = profileFor("medium", this.quality.mobile);
      this.fitMoments();
    }
    this.compositor = new Compositor();
    const ctx = this.context();
    if (this.caps.backend === "webgl2") paceLinks(device.renderer.backend, ctx.breathe, stale);
    const styles = this.styles = new StyleManager(ctx, this.compositor, {
      loaders: this.options.loaders ?? styleLoaders(),
      onStatus: this.options.onStatus,
      onSwitched: (id, ms) => { this.resolution.settle(); this.options.onSwitched?.(id, ms); for (const w of this.waiters.splice(0)) w(id, ms); },
    });
    for (const layer of this.layers) this.styles.addLayer(layer);
    this.resized = true;
    this.measure();
    const present = this.compositor.warmObject();
    await compileObjects(this.device.renderer, [present.object], null, present.camera, null, () => Promise.resolve(), 1);
    if (stale()) return;
    // Don't download the expensive styles while the app is trying to recover its first canvas.
    const available = styles.available(), more = this.options.conservativeStart && !before ? [] : available;
    const others = [...new Set<StyleId>([style, "pixel", ...more])].filter((id) => available.includes(id));
    if (!others.length) throw new Error("No startup style available");
    for (const id of others) try { await styles.start(id); break; } catch (error) { if (stale() || id === others[others.length - 1]) throw error; }
    if (!stale()) this.running = true;
  }

  private context(): RenderContext {
    const core = this, renderer = this.device.renderer;
    // Without a picture on screen there is no frame to spare: a lost device then comes back many times faster.
    const breathe = () => (core.running ? core.breather.breathe() : new Promise<void>((done) => setTimeout(done, 0)));
    const lanes = this.caps.mobile ? 4 : 8;
    return {
      renderer, caps: this.caps, nodes: this.uniforms.nodes, terrain: this.terrain, camera: this.camera,
      get quality() { return core.quality; },
      get world() { return core.world; },
      get live() { return core.running; },
      lightAt: (x, y, z, out) => core.lightAt(x, y, z, out),
      breathe, finished: () => workDone(renderer),
      compile: (objects, scene, target, camera, worn, progress) => compileObjects(renderer, objects, scene, camera ?? core.camera, target, breathe, lanes, worn, progress),
      compileScene: (scene, target, progress) => compileObjects(renderer, distinctDrawables(scene), scene, core.camera, target, breathe, lanes, null, progress),
    };
  }

  // ---- World ------------------------------------------------------------------------------------------------------

  /** The world on screen, for tools. */
  get land(): WorldView | null { return this.world; }
  setWorld(world: WorldView | null): void {
    this.world = world;
    this.around.reset(); skyRule.setWorld(world); this.farLand.setWorld(world);
    this.overlay.setBlockLookup((x, y, z) => world?.get(x, y, z) ?? 0);
    this.particles.clear(); this.moments.marks.clear(); this.marks.plan(null);
    this.moments.setWorld(world);
  }
  setRegion(mesh: RegionMesh): void { this.terrain.setRegion(mesh); }
  removeRegion(rx: number, rz: number): void { this.terrain.removeRegion(rx, rz); }

  /** Actors, held items, weather: anything drawn in every style. */
  addLayer(layer: SceneLayer): void { this.layers.push(layer); this.styles.addLayer(layer); }
  /** Replaces the built-in beads with real item models. */
  setDropLayer(layer: SceneLayer): void { this.drops.enabled = false; this.addLayer(layer); }

  /** Smoothed light at a point. Opaque cells are left out, so an actor beside a wall does not turn dark. */
  lightAt(x: number, y: number, z: number, out = new THREE.Vector4()): THREE.Vector4 {
    const w = this.world;
    if (!w) return out.set(1, 0, 0, 0);
    out.set(0, 0, 0, 0);
    const fx = x - 0.5, fy = y - 0.5, fz = z - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), z0 = Math.floor(fz);
    let sum = 0;
    for (let i = 0; i < 8; i++) {
      const cx = x0 + (i & 1), cy = y0 + ((i >> 1) & 1), cz = z0 + (i >> 2);
      const s = w.get(cx, cy, cz);
      if (s !== 0) { const d = blockDef(s); if (d.shape === "cube" && d.bucket === "opaque") continue; }
      const k = (1 - Math.abs(fx - cx)) * (1 - Math.abs(fy - cy)) * (1 - Math.abs(fz - cz)), l = w.light(cx, cy, cz);
      sum += k;
      out.x += k * (l >> 12); out.y += k * ((l >> 8) & 15); out.z += k * ((l >> 4) & 15); out.w += k * (l & 15);
    }
    return sum > 0 ? out.multiplyScalar(1 / (15 * sum)) : out;
  }

  /** Tell the picture what happened: every event of the simulation, unknown ones are ignored. */
  handle(e: SimEvent): void { this.moments.handle(e); }
  /** What `sim.preview()` says about the next block, once a frame, and whether a finger on glass will set it. Null takes the line away. */
  plan(at: Preview | null, glass = false): void { if (this.staged.plan === undefined) this.marks.plan(at, glass); else this.marks.plan(this.staged.plan, true); }
  /** Every cue of the simulation, before the events of the same frame. The picture answers to a refused block. */
  sign(cue: SimCue): void { if (cue.type === "cantPlace") this.marks.shake(); }
  /** Less motion: no light that runs over the land, thinner air, no gusts. Left alone, the page is asked for the setting. */
  set calm(on: boolean) { this.moments.calm = on; this.moments.asks = false; }

  // ---- Quality and size -------------------------------------------------------------------------------------------

  /** The player's choice. A named tier no longer changes by itself; "auto" follows what the device can do. */
  setTier(tier: Tier | "auto"): void {
    this.autoTier = tier === "auto"; this.tiers.reset();
    this.applyTier(tier === "auto" ? this.startTier() : tier);
  }
  private startTier(): Tier { return this.quality.mobile || this.caps?.backend === "webgl2" ? "medium" : "high"; }

  private applyTier(tier: Tier): void {
    this.quality = profileFor(tier, this.quality.mobile);
    this.around.reset();
    this.pacer.fps = this.quality.fpsCap;
    this.resolution.configure(this.quality.minScale, 1000 / this.quality.fpsCap);
    this.fitMoments();
    this.styles.qualityChanged();
    this.resized = true;
  }

  /** Reads the real canvas size. A canvas without a size (hidden page) keeps its last one. */
  private measure(): void {
    const c = this.options.canvas, w = c.clientWidth, h = c.clientHeight;
    if (w > 0 && h > 0) {
      const next = outputSize(w, h, window.devicePixelRatio || 1, this.quality);
      if (next.width !== this.size.width || next.height !== this.size.height || c.width !== next.width) {
        this.size = next;
        this.device.renderer.setSize(next.width, next.height, false);
      }
    }
    if (this.size.width) { this.styles.resize(this.size.width, this.size.height, this.resolution.scale); this.resized = false; }
  }

  // ---- Frames -----------------------------------------------------------------------------------------------------

  /** True when the frame cap allows a new frame now. Call from requestAnimationFrame. */
  due(now: number): boolean { return this.pacer.due(now); }

  /** Freeze the animation clock and the time of day, for captures that must match pixel for pixel. */
  hold(at: { clock?: number; time?: number } | null): void { this.held = at && { ...at }; }

  private applyHold(frame: FrameView): FrameView {
    if (!this.held) return frame;
    const { clock, time } = this.held;
    return {
      ...frame,
      ...(clock !== undefined ? { time: clock, dt: 0 } : {}),
      ...(time !== undefined ? { dayPhase: time, ...skyAt(time) } : {}),
    };
  }

  /** Draw one frame. */
  render(input: FrameView): void {
    // A GPU wait in benchmark() yields to the browser. Never sneak a live
    // draw or an automatic quality adjustment into the timed work.
    if (this.measuring || !this.running || this.recovering || this.closed) return;
    const start = performance.now(), renderer = this.device.renderer;
    if (this.resized) this.measure();
    if (!this.size.width) return;
    const real = this.applyHold(input);
    this.lookAround(real);
    this.placeCamera(real);
    const frame = this.live(real);
    this.uniforms.update(frame, this.around.reach); skyRule.update(frame);
    renderer.info.reset();
    this.styles.render(this.held?.clock !== undefined ? { ...frame, dt: input.dt } : frame);
    // A quick tour through the looks should not re-upload the world. Give it two seconds to settle.
    if (this.styles.active !== "real" || this.styles.switching || this.styles.pending || this.styles.waiting || this.styles.warming) this.realSince = 0;
    else if (!this.realSince) this.realSince = start;
    else if (start - this.realSince >= 2000) { this.terrain.restNaturalSolids(); this.realSince = Infinity; }
    this.counts = [this.counts[1], { draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles }];

    const end = performance.now(), gap = this.lastPresent ? start - this.lastPresent : 0;
    this.lastPresent = start;
    this.cpuMs += (end - start - this.cpuMs) * 0.1;
    if (gap > 0) {
      this.times.push(gap);
      if (this.times.length > 120) this.times.shift();
      // A wipe draws two styles, and warm-up holds frames up. Neither says how heavy the scene is.
      if (this.styles.switching || document.hidden) this.resolution.fresh();
      else if (this.breather.quiet) {
        if (this.resolution.sample(gap, this.pacer.tick)) this.styles.resize(this.size.width, this.size.height, this.resolution.scale);
        const tier = this.autoTier && this.tiers.next(this.quality.tier, this.startTier(), this.resolution, gap);
        if (tier) this.applyTier(tier);
        this.clock.drawn(start);
      }
    }
    this.breather.hurry = this.styles.pending !== null || this.styles.waiting;
    this.breather.frameDone(1000 / this.quality.fpsCap - (end - start) - 2);
  }

  /** Lets the world answer, and returns the frame with the Hush as the picture shows it. */
  private live(real: FrameView): FrameView {
    const { hush: air, target } = this.staged;
    if (air != null || target) real = { ...real, hush: air ?? real.hush, target: target ?? real.target };
    const frame = Object.assign(this.shown, real), step = 1 / 60;
    let hush = this.moments.step(real, Math.min(real.dt, 0.05), cameraOpen.value);
    this.compositor.setGlow(this.moments.calm ? 0 : 1); this.marks.calm = this.moments.calm;
    for (; this.ahead > step / 2; this.ahead -= step) {
      if (this.held?.clock !== undefined) { this.held.clock += step; real.time = frame.time = this.held.clock; }
      hush = this.moments.step(real, step, cameraOpen.value);
    }
    frame.hush = hush;
    return frame;
  }
  /** For pictures: a Hush of 0..1 or a block being dug, instead of what the game tells. */
  staged: { hush?: number | null; target?: FrameView["target"]; plan?: Preview | null } = {};
  /** Runs the moments ahead by `seconds` in the next picture, in steps of a sixtieth. For captures with a held clock. */
  advance(seconds: number): void { this.ahead += seconds; }

  /** Cave or open sky, and how much land stands: decides what is drawn far away and where the fog ends. */
  private lookAround(frame: FrameView): void {
    const { x, y, z } = frame.camera, { terrain, around } = this;
    const stands = (rx: number, rz: number): boolean => terrain.has(rx, rz), { farLand } = this;
    farLand.step(frame, this.quality, stands, this.styles.active === "real");
    around.update(frame, this.world, eyeSky(this.world, x, y, z, this.lightAt(x, y, z, this.eyeLight).x), this.quality.viewDistance, stands, farLand.reach, (rx, rz) => farLand.has(rx, rz));
    farLand.show(frame, this.size.width / this.size.height, !around.inside || around.far > around.reach + 1);
    terrain.viewDistance = this.quality.viewDistance; terrain.inside = around.inside;
  }
  private readonly eyeLight = new THREE.Vector4();

  private placeCamera({ camera: c }: FrameView): void {
    const cam = this.camera;
    cam.position.set(c.x, c.y, c.z);
    cam.rotation.set(c.pitch, c.yaw, c.roll ?? 0, "YXZ");       // yaw 0 looks along -Z, positive pitch looks up
    const far = Math.max(this.quality.viewDistance, this.farLand.reach) + 64, aspect = this.size.width / this.size.height;
    if (cam.fov !== c.fov || cam.aspect !== aspect || cam.far !== far) { cam.fov = c.fov; cam.aspect = aspect; cam.far = far; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
    lookThrough(cam);
  }

  // ---- Styles -----------------------------------------------------------------------------------------------------

  /** Only the local terrain comparison needs the old smoothed-corner data. No work on it during play. */
  get bendsLand(): boolean { return import.meta.env.DEV && (!this.quality.mobile || this.styles.pending === "real" || this.styles.active === "real"); }

  /** Player asked for a style. Returns true when the wipe starts at once, false when it waits for the warm-up. */
  switchStyle(id: StyleId): boolean {
    if (!this.running) { this.wanted = id; return false; }      // the graphics are away and come back with it
    return this.styles.request(id);
  }

  async switchAndWait(id: StyleId): Promise<number> {
    if (this.styles.active === id && !this.styles.switching) return 0;
    await this.styles.prepare(id);
    return new Promise((done) => { this.waiters.push((_, ms) => done(ms)); this.styles.request(id); });
  }
  /** Don't compete with an already struggling device. A missing history
   * is common at startup. An explicit change of style always takes priority. */
  get canWarmAhead(): boolean {
    if (!this.running || this.recent || this.times.length < 20) return false;
    let elapsed = 0;
    for (let i = this.times.length - 20; i < this.times.length; i++) elapsed += this.times[i];
    return elapsed <= 1000;
  }

  /** Warm late layers once the game is playable. Full warm-up is opt-in for captures and benchmarks. */
  warmOthers(preload = true): Promise<void> { return this.running ? this.styles.warmRest(preload) : Promise.resolve(); }

  // ---- Reports ----------------------------------------------------------------------------------------------------

  stats(): CaptureStats {
    const { width, height } = this.size, info = this.device.renderer.info;
    const mean = this.times.length ? this.times.reduce((a, b) => a + b, 0) / this.times.length : 0;
    const active = this.styles.active, frame = this.styles.frame();
    return {
      style: active, backend: this.caps.backend, tier: this.quality.tier, hdr: this.caps.hdr,
      width, height, scale: this.resolution.scale,
      fps: mean ? Math.round(10000 / mean) / 10 : 0, frameMs: Math.round(mean * 100) / 100, cpuMs: Math.round(this.cpuMs * 100) / 100,
      draws: Math.max(...this.counts.map((c) => c.draws)), triangles: Math.round(Math.max(...this.counts.map((c) => c.triangles))), regions: this.terrain.regionCount,
      regionMB: Math.round(this.terrain.bytes() / 10485.76) / 100, textures: info.memory.textures, geometries: info.memory.geometries,
      memory: this.device.memory.report(),
      pipelines: this.device.pipelines(),
      styles: Object.fromEntries(this.styles.available().map((id) => { const s = this.styles.status(id); return [id, s.state === "failed" ? `failed: ${this.styles.errorOf(id)}` : s.state]; })),
      extra: (active && this.styles.get(active)?.stats?.()) || {},
      frame: frame ? { time: frame.time, dayPhase: frame.dayPhase } : null,
    };
  }

  /** Time one draw and its queue drain at a time. Includes CPU submission
   * and GPU completion, unlike frame cadence or individual GPU timestamps. */
  async benchmark(frames = 60): Promise<{ ms: number; worst: number }> {
    if (this.measuring) throw new Error("A frame measurement is already running");
    if (!Number.isSafeInteger(frames) || frames < 1) throw new RangeError("Use a positive number of frames");
    const current = this.styles.frame();
    if (!current || !this.running || this.closed || this.recovering) return { ms: 0, worst: 0 };
    const frame = { ...current, dt: 0 }, renderer = this.device.renderer;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const backend = renderer.backend as any;
    const finish = this.caps.backend === "webgpu"
      ? () => backend.device.queue.onSubmittedWorkDone()
      : () => backend.gl.readPixels(0, 0, 1, 1, backend.gl.RGBA, backend.gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.measuring = true;
    let sum = 0, worst = 0;
    try {
      for (let i = -5; i < frames; i++) {
        if (!this.running || this.closed || this.recovering || this.device.renderer !== renderer) throw new Error("The renderer changed during measurement");
        const t = performance.now();
        renderer.info.reset();
        this.uniforms.update(frame, this.around.reach);
        this.placeCamera(frame);
        this.styles.render(frame);
        await finish();
        if (i < 0) continue;
        const ms = performance.now() - t;
        sum += ms; worst = Math.max(worst, ms);
      }
      return { ms: sum / frames, worst };
    } finally {
      this.measuring = false;
      this.lastPresent = 0;
    }
  }

  /** The finished picture of the active style as 8-bit RGBA, top row first, before the canvas encodes it. */
  async readPicture(): Promise<{ width: number; height: number; data: Uint8Array } | null> {
    const t = this.styles.picture();
    if (!t || t.texture.type !== THREE.UnsignedByteType) return null;
    // The target can resize or change devices while these rows are in flight.
    const { width, height } = t, bottomUp = this.caps.backend === "webgl2";
    const data = (await this.device.renderer.readRenderTargetPixelsAsync(t, 0, 0, width, height)) as Uint8Array;
    return { width, height, data: pictureRows(data, width, height, bottomUp) };
  }

  /** Draws a small scene of its own beside the game and reads it back, top row first: for a picture in the interface. Null while there are no graphics. */
  async portrait(scene: THREE.Scene, camera: THREE.Camera, target: THREE.RenderTarget): Promise<Uint8Array | null> {
    if (!this.running || this.recovering || this.closed) return null;
    const { renderer } = this.device, { turn } = this, was = renderer.getRenderTarget(), color = renderer.getClearColor(new THREE.Color() as never).clone() as THREE.Color, alpha = renderer.getClearAlpha(), auto = renderer.autoClear;
    try { renderer.setRenderTarget(target); renderer.autoClear = true; renderer.setClearColor(0x000000, 0); renderer.render(scene, camera); } finally { renderer.setRenderTarget(was); renderer.setClearColor(color, alpha); renderer.autoClear = auto; }
    const { width, height } = target;
    const data = (await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height)) as Uint8Array;
    return turn !== this.turn || this.closed ? null : pictureRows(data, width, height, this.caps.backend === "webgl2");
  }

  // ---- Lost device ------------------------------------------------------------------------------------------------

  private deviceLost(turn: number, message: string): void {
    if (this.closed || turn !== this.turn || this.lost !== null) return;
    this.lost = message; this.losses.push(performance.now());
    console.warn(`Graphics device lost (${message}). Opening a new one.`);
    if (this.interrupt) this.interrupt(new Error(message)); else void this.recover();
  }
  /** Losses in the last minute. */
  private get recent(): number { const now = performance.now(); return (this.losses = this.losses.filter((t) => now - t < 60000)).length; }

  /** Geometry and layers live on the CPU side, so a new device only needs new styles. */
  private async recover(): Promise<void> {
    this.recovering = true; this.running = false;
    this.options.onLost?.();
    this.wanted = this.styles.pending ?? this.styles.active ?? this.wanted;
    try { await this.bringUp(); } catch (error) {
      if (!this.closed) this.options.onFatal?.(error instanceof Error ? error.message : String(error));
    }
    this.recovering = false;
    // Where devices keep getting lost, the other styles wait until somebody asks for them.
    if (this.running && this.recent < LOSSES_CALM) void this.warmOthers(false);
  }

  /**
   * Opens a device and puts a style on it, once more for every device that is lost on the way. Only one of these runs at
   * a time. It fails when a first device cannot be had, or when patience has run out.
   */
  private async bringUp(): Promise<void> {
    const waited = { seconds: 0 };
    let why: unknown = null, patient = this.recovering;
    for (let round = 0; !this.closed; round++) {
      if (this.lost !== null || why) {
        this.teardown(true);
        if (this.recent >= LOSSES_END) throw new Error(`The graphics device was lost ${this.recent} times in a minute`);
        await this.pause(PAUSES[Math.min(round, PAUSES.length - 1)], waited, why);
        if (this.closed) return;
      }
      const turn = ++this.turn;
      this.lost = null; why = null;
      const cut = new Promise<never>((_, fail) => { this.interrupt = fail; });
      try {
        // A device that is gone leaves promises behind that never end, so its loss ends the wait.
        await Promise.race([this.connect(turn, this.recent >= LOSSES_CALM ? "pixel" : this.wanted), cut]);
      } catch (error) { why = error; } finally { this.interrupt = null; }
      if (this.closed) return;
      if (this.lost === null && !why) {
        const active = this.styles.active!;
        this.recovering = false; this.lastPresent = 0;
        this.options.onShow?.(active, this.recent >= LOSSES_CALM);
        // Picked while the graphics were away, too late for this start.
        if (this.wanted !== active && this.recent < LOSSES_CALM && this.styles.status(this.wanted).state === "unloaded") this.styles.request(this.wanted);
        return;
      }
      if (this.lost !== null && this.options.conservativeStart && !this.recovering) throw new GraphicsLostError(this.lost);
      if (this.lost !== null) patient = true;
      if (!patient) throw why;                                   // the first device of all: nothing was lost, there is none
    }
  }

  /**
   * Lets time pass before the next try. It only counts while the page is seen: a phone may take the graphics away from a
   * game in the background and give them back an hour later. WebGL has to wait for the browser, too, which restores the
   * context by itself.
   */
  private async pause(seconds: number, waited: { seconds: number }, why: unknown): Promise<void> {
    const gone = () => this.caps?.backend === "webgl2" && this.options.canvas.getContext("webgl2")?.isContextLost() !== false;
    for (let here = 0; !this.closed && (here < seconds || document.hidden || gone());) {
      if (waited.seconds >= PATIENCE) throw why instanceof Error ? why : new Error(this.lost ?? "The graphics device did not come back");
      await new Promise((done) => setTimeout(done, 100));
      if (!document.hidden) { here += 0.1; waited.seconds += 0.1; }
    }
  }

  /** `again`: another device follows on this canvas. */
  private teardown(again = false): void {
    if (!this.standing) return;
    this.standing = this.running = false;
    this.styles.dispose();
    this.compositor.dispose();
    this.device.dispose(again);
    this.size = { width: 0, height: 0 };
  }

  dispose(): void {
    this.closed = true; this.running = false;
    this.observer?.disconnect();
    document.removeEventListener("visibilitychange", this.onVisible);
    // Layers go first: three asks the renderer about every material it forgets, so the device has to live until then.
    this.particles.dispose(); this.drops.dispose(); this.overlay.dispose(); this.marks.dispose(); this.cord.dispose(); this.backdrop.dispose(); this.farLand.dispose(); this.moments.dispose();
    this.teardown();
    this.terrain.dispose();
  }
}

