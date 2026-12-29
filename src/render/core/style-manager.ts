/**
 * Loads, warms and switches styles. The first style is built alone so the game starts fast; the others warm up in
 * spare frame time, small and one at a time. A switch to a warm style is a short wipe: two live pictures on desktop, a
 * frozen one on phones.
 */
import * as THREE from "three/webgpu";
import { STYLES, type FrameView, type StyleId } from "../../contract";
import type { ObjectLook, QualityProfile, RenderContext, SceneLayer, StyleFactory, StyleLoader, StyleRenderer, StyleStatus, TerrainSource, TerrainView, TerrainViewOptions } from "../types";
import { cutFor } from "../moments/view";
import { Compositor } from "./compositor";
import { anotherFrame, distinctDrawables, inPieces, materialsIn, throughWith, wearing } from "./warmup";

/** Seconds from key press to the finished new picture. The gate is 0.3. */
const WIPE_SECONDS = 0.26, WIPE_SECONDS_PHONE = 0.2;
/**
 * A style that warms behind another one works at this share of the size, its shadow maps included. No pipeline asks how
 * large its target is, and the full targets of two styles at once are more than a graphics card is granted here.
 */
const WARM_SHARE = 1 / 8;
/** Milliseconds before a style that did not come over the network is asked for again. */
const ASK_AGAIN = [300, 1200, 3000];

interface Slot extends StyleStatus {
  style?: StyleRenderer; target?: THREE.RenderTarget; work?: Promise<void>; layers: Map<SceneLayer, THREE.Group>; error?: string;
  /** Off screen, with its large textures given back. */
  resting?: boolean;
  trimAt?: number;
  /** Warming behind the style on screen. */
  small?: boolean;
}

export interface StyleManagerOptions {
  loaders: Partial<Record<StyleId, StyleLoader>>;
  onStatus?: (status: StyleStatus) => void;
  /** Called when a wipe finishes. `ms` runs from the request to the last frame of the wipe. */
  onSwitched?: (id: StyleId, ms: number) => void;
}

/** The frame with bodies and dropped things on the ground as this look draws it. */
export function afoot(frame: FrameView, style: Required<Pick<StyleRenderer, "footing">>): FrameView {
  const on = <T extends { x: number; y: number; z: number }>(o: T): T => { const up = style.footing(o.x, o.y, o.z); return up ? { ...o, y: o.y + up } : o; };
  return { ...frame, actors: frame.actors.map(on), drops: frame.drops.map(on) };
}

export class StyleManager {
  active: StyleId | null = null;
  /** A style the player asked for that is still warming. */
  pending: StyleId | null = null;
  private wipe: { from: StyleId; startedAt: number; elapsed: number; frozen: boolean } | null = null;
  private readonly slots: Record<StyleId, Slot>;
  private readonly layers: SceneLayer[] = [];
  private size = { width: 1, height: 1, scale: 1 };
  private lastFrame: FrameView | null = null;
  private closed = false;
  /** What the layers of the first style wear and it has yet to draw once, see `warmRest`. */
  private due: { id: StyleId; materials: THREE.Material[] } | null = null;
  /** Layers that came after their style was warm. */
  private joining: Promise<void> = Promise.resolve();
  private hidden = 0;
  private readonly retiring = new Set<StyleId>();

  constructor(private readonly ctx: RenderContext, readonly compositor: Compositor, private readonly options: StyleManagerOptions) {
    this.slots = Object.fromEntries(STYLES.map((id) => [id, { id, state: "unloaded", progress: 0, layers: new Map() }])) as unknown as Record<StyleId, Slot>;
  }

  status(id: StyleId): StyleStatus { const { state, progress } = this.slots[id]; return { id, state, progress }; }
  errorOf(id: StyleId): string | undefined { return this.slots[id].error; }
  available(): StyleId[] { return STYLES.filter((id) => this.options.loaders[id]); }
  get(id: StyleId): StyleRenderer | undefined { return this.slots[id].style; }
  get switching(): boolean { return this.wipe !== null; }
  /** Bodies wait, unseen, for what they are drawn with. */
  get waiting(): boolean { return this.hidden > 0; }
  get warming(): boolean { return STYLES.some((id) => this.slots[id].state === "warming"); }

  addLayer(layer: SceneLayer): void {
    if (this.closed) return;
    this.layers.push(layer);
    for (const id of STYLES) {
      const slot = this.slots[id];
      if (!slot.style) continue;
      this.attach(slot, layer);
      if (slot.state !== "ready" || !slot.style.join) continue;
      // What it needs is built while the land still loads. Left to the first picture with a body in it, that stood still for
      // half a second. Until then the layer stays hidden: three draws a pipeline that is asked for but not there yet all the
      // same, and the graphics card refuses.
      const root = slot.layers.get(layer)!, show = () => { root.visible = true; this.hidden--; };
      root.visible = false; this.hidden++;
      const joined = slot.style.join(root).then(show, show);
      this.joining = Promise.all([this.joining, joined]).then(() => undefined);
    }
  }

  /** Build one style completely. Resolves when it can be drawn without building anything. One that failed starts anew. */
  prepare(id: StyleId): Promise<void> {
    const slot = this.slots[id];
    return this.closed ? Promise.reject(new Error("The graphics device is gone")) : (slot.work ??= this.build(slot));
  }

  private async build(slot: Slot): Promise<void> {
    const tell = () => { if (!this.closed) this.options.onStatus?.(this.status(slot.id)); };
    const report = (progress: number) => { slot.progress = Math.max(slot.progress, Math.min(1, progress)); tell(); };
    const views: TerrainView[] = [];
    let style: StyleRenderer | undefined;
    try {
      slot.state = "warming"; slot.error = undefined; slot.progress = 0; report(0.02);
      style = (await this.load(slot.id))();
      report(0.1);
      await style.create(noting(this.ctx, views));
      if (this.closed) { this.scrap(slot, style, views); return; }
      for (const layer of this.layers) this.attach(slot, layer, style);
      const { depth, samples, hdr } = style.output;
      slot.target = new THREE.RenderTarget(1, 1, {
        depthBuffer: depth, samples: samples === 4 ? 4 : 0, generateMipmaps: false,
        type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
        // An sRGB target encodes on write and decodes on read, so 8 bits are enough for dark scenes.
        colorSpace: hdr ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace,
      });
      slot.target.texture.name = `out-${slot.id}`;
      slot.style = style;
      slot.small = this.active !== null; slot.resting = false;
      // The tier may have changed while the style was being made. Changes from here on reach it like any other.
      style.setQuality?.(this.qualityOf(slot));
      this.sizeSlot(slot);
      // WebGL drivers can defer most of Real's compilation to the first
      // draw. Allow for those draws on a switch, when we actually do them.
      const deferred = slot.small && slot.id === "real" && this.ctx.caps.backend === "webgl2";
      const compiled = deferred ? 0.56 : 0.95;
      await style.warm((p) => report(0.1 + p * (compiled - 0.1)));
      await this.rehearse(slot, (p) => {
        // The first few draws include the full pipeline and terrain.
        const done = deferred ? Math.sqrt(p) : p;
        report(compiled + done * (0.99 - compiled));
      });
      if (this.closed) return;
      slot.state = "ready"; report(1);
    } catch (error) {
      this.scrap(slot, style, views);
      slot.state = "failed"; slot.error = error instanceof Error ? error.message : String(error);
      if (!this.closed) console.error(`Style ${slot.id} could not be built`, error);
      tell();
      throw error;
    }
  }

  private async load(id: StyleId): Promise<StyleFactory> {
    const loader = this.options.loaders[id];
    if (!loader) throw new Error(`No loader for style "${id}"`);
    for (let i = 0; ; i++) {
      try { return await loader(); } catch (error) {
        if (this.closed || i >= ASK_AGAIN.length) throw error;
        await new Promise((done) => setTimeout(done, ASK_AGAIN[i]));
      }
    }
  }

  /** Clears away what a style left behind that broke off half way, so that it can be tried again from the start. */
  private scrap(slot: Slot, style: StyleRenderer | undefined, views: readonly TerrainView[]): void {
    for (const layer of slot.layers.keys()) quietly(() => layer.detach?.(slot.id));
    slot.layers.clear();
    quietly(() => style?.dispose());
    for (const view of views) view.dispose();
    slot.target?.dispose();
    slot.style = slot.target = slot.work = undefined; slot.resting = slot.small = false; slot.trimAt = undefined;
  }

  /**
   * Draws a style that warmed behind the active one a few times, unseen. Uploads, lazy buffers and the odd pipeline that
   * only a real frame asks for then happen in spare time and not in the first frame of the wipe.
   *
   * It is drawn in pieces (see `inPieces`), and every piece has to be through before the style counts as ready.
   */
  private async rehearse(slot: Slot, progress: (done: number) => void): Promise<void> {
    if (!this.active || this.active === slot.id) return;
    const picture = () => { if (this.lastFrame && !this.closed) this.draw(slot, withStandIn(this.lastFrame), null, true); };
    // GL drivers can defer a program's compilation to its first draw. Keep
    // water, fire and full-screen passes out of the same first frame.
    const style = slot.style!;
    const extra = this.ctx.caps?.backend === "webgl2" ? style.warmScenes?.() : undefined;
    await inPieces(this.ctx, materialsIn(style.scene, ...(extra ?? [])), picture, progress);
    for (let i = 0; i < 2 && !this.closed; i++) { await this.ctx.breathe(); picture(); await throughWith(this.ctx); }
    if (!this.closed) this.rest(slot);
  }

  /** Four sets of full-screen textures would fill a phone. Only what is on screen keeps them. */
  private rest(slot: Slot): void {
    const small = slot.small;
    slot.resting = true; slot.small = false;
    slot.style!.sleep?.();
    slot.trimAt = performance.now() + 2000;
    if (small) slot.style!.setQuality?.(this.ctx.quality);
    slot.style!.resize(1, 1); slot.target!.setSize(1, 1);
  }
  private wake(slot: Slot): void {
    if (!slot.resting) return;
    slot.resting = false; slot.trimAt = undefined;
    this.sizeSlot(slot);
  }

  private attach(slot: Slot, layer: SceneLayer, style = slot.style!): void {
    const root = new THREE.Group();
    slot.layers.set(layer, root);
    style.scene.add(root);
    layer.attach(style, root, this.ctx);
  }

  /** First style. Shown at once, without a wipe. */
  async start(id: StyleId): Promise<void> { await this.prepare(id); this.active = id; }

  /** Rehearse new layers in the active style. Capture tools can also request every other style. */
  async warmRest(preload = true): Promise<void> {
    // The bodies joined the style on screen after it was warm. Pictures with a body right in front, painted over before
    // anybody can see them, build what they and their shadows need. Creatures that are there already do not count: they may
    // stand too far off to throw a shadow, and the first one to come near would stall a frame in play. They come first in
    // the next frames, not last in this one: three draws a shadow map once a frame, and this frame has had its own.
    await this.ctx.breathe();
    if (this.closed) return;
    await this.joining;
    if (this.closed) return;
    if (this.active) this.due = { id: this.active, materials: materialsIn(...this.slots[this.active].layers.values()) };
    if (!preload) return;
    for (;;) {
      const next = this.pending ?? this.available().find((id) => this.slots[id].state === "unloaded");
      if (!next || this.closed) return;
      await this.prepare(next).catch(() => undefined);
      if (this.pending === next) { this.pending = null; if (this.slots[next].state === "ready") this.request(next); }
    }
  }

  /** A postcard can visit three costly looks just once on a phone. Retire
   * only those borrowed for it, once any pending builds or wipes are done. */
  retireOnPhone(ids: readonly StyleId[]): void {
    if (this.ctx.caps.mobile) for (const id of ids) this.retiring.add(id);
  }

  private retireOne(): void {
    if (this.waiting || this.wipe) return;
    for (const id of this.retiring) {
      const slot = this.slots[id];
      if (slot.state === "warming") continue;
      this.retiring.delete(id);
      if (slot.state !== "ready" || this.active === id || this.pending === id) continue;
      if (this.due?.id === id) this.due = null;
      this.scrap(slot, slot.style, []);
      slot.state = "unloaded"; slot.progress = 0;
      this.options.onStatus?.(this.status(id));
      break;
    }
  }

  /** Ask for a style. Returns true when the wipe starts now, false when it will start once the style is warm. */
  request(id: StyleId): boolean {
    const slot = this.slots[id];
    this.retiring.delete(id);
    // A closed manager starts nothing any more: a style picked while the graphics recover is remembered by core.
    if (this.closed || !this.options.loaders[id]) return false;
    if (slot.state !== "ready") {
      this.pending = id;
      void this.prepare(id).then(() => { if (this.pending === id) { this.pending = null; this.request(id); } }, () => { if (this.pending === id) this.pending = null; });
      return false;
    }
    this.pending = null;
    if (id === this.active || !this.active) return false;
    // A second press during a wipe lands on the newest choice straight away.
    if (this.wipe) this.finish(performance.now());
    if (id === this.active) return true;
    this.wake(slot);
    this.wipe = { from: this.active, startedAt: performance.now(), elapsed: 0, frozen: this.ctx.caps.mobile };
    this.active = id;
    return true;
  }

  private finish(now: number): void {
    if (!this.wipe) return;
    const { from, startedAt } = this.wipe;
    this.wipe = null;
    this.rest(this.slots[from]);
    if (this.active) this.options.onSwitched?.(this.active, now - startedAt);
  }

  resize(width: number, height: number, scale: number): void {
    if (this.closed) return;
    // A frozen picture is never drawn again: with a new size its texture would be empty, and gone from the graphics card.
    // A phone that is turned has no use for it any more, so the wipe ends there.
    if (this.wipe?.frozen && (width !== this.size.width || height !== this.size.height)) this.finish(performance.now());
    this.size = { width, height, scale };
    for (const id of STYLES) if (this.slots[id].style) this.sizeSlot(this.slots[id]);
  }
  private sizeSlot(slot: Slot): void {
    // The frozen picture of a wipe stays as sharp as it was when the resolution steps under it.
    if (slot.resting || (this.wipe?.frozen && slot.id === this.wipe.from)) return;
    const s = (slot.style!.fixedResolution ? 1 : this.size.scale) * (slot.small ? WARM_SHARE : 1);
    const w = Math.max(1, Math.round(this.size.width * s)), h = Math.max(1, Math.round(this.size.height * s));
    if (slot.target!.width === w && slot.target!.height === h) return;
    slot.target!.setSize(w, h);
    slot.style!.resize(w, h);
  }

  qualityChanged(): void { if (!this.closed) for (const id of STYLES) this.slots[id].style?.setQuality?.(this.qualityOf(this.slots[id])); }
  private qualityOf(slot: Slot): QualityProfile {
    const q = this.ctx.quality;
    return slot.small ? { ...q, shadowMapSize: Math.ceil(q.shadowMapSize * WARM_SHARE) } : q;
  }

  render(frame: FrameView): void {
    this.lastFrame = frame;
    if (!this.active) return;
    const now = performance.now();
    for (const id of STYLES) {
      const slot = this.slots[id];
      if (slot.trimAt !== undefined && slot.resting && now >= slot.trimAt) {
        slot.trimAt = undefined;
        slot.style?.trim?.();
        for (const layer of slot.layers.keys()) layer.trim?.(id);
      }
    }
    let progress = 1;
    if (this.wipe) {
      // At least one new picture must be on screen before the edge moves, or the first step is lost to a hitch.
      progress = ease(Math.min(1, this.wipe.elapsed / (this.wipe.frozen ? WIPE_SECONDS_PHONE : WIPE_SECONDS)));
      this.wipe.elapsed += Math.min(0.05, Math.max(frame.dt, 1 / 240));
    }
    if (this.due?.id === this.active && !this.wipe) {
      // One material a frame. The picture on screen then gets a shadow map of its own, without the body that nobody may see.
      const one = this.due.materials.shift(), undress = wearing(materialsIn(...this.slots[this.active].layers.values()), one);
      if (!one) this.due = null;
      try { if (one) { this.draw(this.slots[this.active], withStandIn(frame), null, true); anotherFrame(this.ctx.renderer); } } finally { undress(); }
    }
    const { width, height } = this.size, ragged = Compositor.RAGGED;
    this.draw(this.slots[this.active], frame, this.wipe ? { left: 0, right: Math.min(1, progress + ragged) } : null);
    if (this.wipe && !this.wipe.frozen && progress < 1) this.draw(this.slots[this.wipe.from], frame, { left: Math.max(0, progress - ragged), right: 1 });
    const to = this.slots[this.active].target!.texture, from = this.wipe && progress < 1 ? this.slots[this.wipe.from].target!.texture : null;
    this.compositor.set(to, from, progress, this.active);
    this.compositor.present(this.ctx.renderer, width, height);
    if (this.wipe && progress >= 1) this.finish(performance.now());
    if (this.retiring.size) this.retireOne();
  }

  private draw(slot: Slot, told: FrameView, part: { left: number; right: number } | null, unseen = false): void {
    const target = slot.target!, style = slot.style!, frame = style.footing ? afoot(told, style as Required<Pick<StyleRenderer, "footing">>) : told;
    const { width, height } = target;
    this.ctx.nodes.resolution.value.set(width, height);
    cutFor(slot.id);
    for (const layer of slot.layers.keys()) layer.update(slot.id, frame);
    const x = part ? Math.floor(part.left * width) : 0, cover = unseen ? reveal([...slot.layers.values()]) : null;
    try { style.render(frame, { target, clip: part ? { x, y: 0, width: Math.max(1, Math.ceil(part.right * width) - x), height } : null }); } finally { cover?.(); }
  }

  /** The finished picture of the active style, for captures. */
  picture(): THREE.RenderTarget | null { return this.active ? this.slots[this.active].target! : null; }
  frame(): FrameView | null { return this.lastFrame; }

  dispose(): void {
    this.closed = true;
    for (const id of STYLES) this.scrap(this.slots[id], this.slots[id].style, []);
  }
}

/** The graphics may be gone already, or a style only half there. What it cannot free then is gone with the device. */
function quietly(work: () => void): void { try { work(); } catch { /* nothing to be done about it */ } }

/** The same context, with a note of every view of the land that a style takes. */
function noting(ctx: RenderContext, views: TerrainView[]): RenderContext {
  const { terrain } = ctx;
  if (!terrain) return ctx;
  const createView = (options: TerrainViewOptions): TerrainView => { const view = terrain.createView(options); views.push(view); return view; };
  return Object.create(ctx, { terrain: { value: Object.create(terrain, { createView: { value: createView } }) as TerrainSource } }) as RenderContext;
}

/**
 * Shows one hidden thing of every kind, and returns how to hide them again. Models of creatures and items arrive long
 * after a style is warm; their stand-ins have to be drawn once, or the first creature after a switch stalls a frame.
 */
function reveal(roots: readonly THREE.Object3D[]): () => void {
  const undo: (() => void)[] = [];
  for (const root of roots) for (const thing of distinctDrawables(root, (o) => `${o.castShadow}${o.layers.mask}`)) {
    const culled = thing.frustumCulled;
    thing.frustumCulled = false; undo.push(() => { thing.frustumCulled = culled; });
    for (let o: THREE.Object3D | null = thing; o && o !== root; o = o.parent) if (!o.visible) { const hidden = o; hidden.visible = true; undo.push(() => { hidden.visible = false; }); }
  }
  return () => { for (const back of undo.reverse()) back(); };
}

/** The same frame with a maker first of all and a dropped item in view, for frames that only exist to build pipelines. */
function withStandIn(frame: FrameView): FrameView {
  const { x, y, z, yaw } = frame.camera, at = { x: x - Math.sin(yaw) * 3, y: y - 1, z: z - Math.cos(yaw) * 3 };
  const maker = { id: -1, kind: "maker" as const, ...at, yaw, pitch: 0, vx: 0, vy: 0, vz: 0, action: "idle" as const, actionTime: 0, stride: 0, held: null, hurt: 0 };
  return {
    ...frame, dt: 0, actors: [maker, ...frame.actors], drops: frame.drops.length ? frame.drops : [{ id: -1, item: "string", ...at, age: 9 }],
    target: frame.target ?? { x: Math.floor(at.x), y: Math.floor(at.y), z: Math.floor(at.z), face: 2, dig: 0.5 }, grapple: frame.grapple ?? at,
  };
}

const ease = (t: number): number => t * t * (3 - 2 * t);

/** Caches `objectMaterial` by look, so actors, drops and particles share pipelines. */
export function cachedMaterials(make: (look: ObjectLook) => THREE.Material): { get(look: ObjectLook): THREE.Material; dispose(): void } {
  const cache = new Map<string, THREE.Material>();
  let unnamed = 0;
  return {
    get(look) {
      const hasNodes = look.colorNode || look.positionNode || look.lightNode;
      const key = hasNodes ? `node:${look.key ?? unnamed++}` : JSON.stringify([look.color, look.vertexColors, look.rough, look.metal, look.glow, look.opacity, look.doubleSided, look.skinned, look.diffuseOnly]);
      let material = cache.get(key);
      if (!material) {
        const fresh = material = make(look);
        // Profile meshes can leave a running style. A returning player needs new texture nodes.
        const release = () => {
          fresh.removeEventListener("dispose", release);
          if (cache.get(key) === fresh) cache.delete(key);
        };
        fresh.addEventListener("dispose", release);
        cache.set(key, fresh);
      }
      return material;
    },
    dispose() { for (const m of cache.values()) m.dispose(); cache.clear(); },
  };
}
