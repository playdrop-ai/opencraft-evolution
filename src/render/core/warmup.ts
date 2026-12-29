/** Builds pipelines ahead of time, for the exact target they will be used with, without freezing play. */
import * as THREE from "three/webgpu";
import type { RenderContext } from "../types";
import { rememberNodeTypes } from "./node-types";

rememberNodeTypes();

/** Milliseconds a frame must have left over before warm-up may use it. */
const SPARE = 3;
/** How long warm-up rests after a piece of work, as a multiple of what that piece took. In a hurry it hardly rests. */
const REST = 3, HURRY = 0.25;
/** A frame that never has time to spare still gives warm-up one piece this often, or a style would never become ready. */
const PATIENCE = 500;
/** Bound the cost and number of short pieces even on a display with plenty of frame time. */
const BURST_MS = 7, BURST_LIMIT = 5;
/** A paused host stops sending frames. A slow shader link can cause the same gap. */
const UNSEEN = 250, RETRY = 8;

/**
 * Lets warm-up work in the time that frames leave over, one piece at a time. A piece cannot be interrupted, and some
 * take longer than a frame has left, so each is followed by a rest in proportion: a long one costs a single late
 * picture and never a row of them.
 */
export class Breather {
  /** Somebody waits for the result: the player asked for a style that is not ready, or there is nothing to play yet. */
  hurry = false;
  private waiting: (() => void)[] = [];
  private lastFrame = -Infinity; private lastWork = -Infinity; private restUntil = 0; private since = Infinity; private timer = 0;

  /** False in frames that warm-up has just worked in. How long those take says nothing about the scene. */
  get quiet(): boolean { return this.since > 2; }

  breathe(): Promise<void> {
    return new Promise((done) => {
      if (this.lastFrame === -Infinity) { setTimeout(done, 0); return; }
      this.waiting.push(done);
      this.guard();
    });
  }
  private get unseen(): boolean { return performance.now() - this.lastFrame > UNSEEN; }

  /** Call at the end of every frame with the milliseconds left before the next one is due. */
  frameDone(spareMs: number): void {
    const now = this.lastFrame = performance.now();
    this.since++;
    if (!this.waiting.length || now < this.restUntil || (spareMs < SPARE && now - this.lastWork < (this.hurry ? 64 : PATIENCE))) return;
    this.lastWork = now; this.restUntil = Infinity; this.since = 0;
    // Give each compiler call its own turn so its synchronous work is included before deciding whether
    // another fits. Background work never takes a second slice. Long shaders always get a rest.
    const until = now + Math.min(BURST_MS, spareMs - 1);
    let pieces = 0;
    const run = () => {
      pieces++;
      this.waiting.shift()!();
      setTimeout(() => {
        const end = performance.now();
        if (this.hurry && pieces < BURST_LIMIT && end < until && this.waiting.length) run();
        else this.restUntil = end + (end - now) * (this.hurry ? HURRY : REST);
      }, 0);
    };
    run();
  }
  /** Frames may stop at any moment. Let a paused renderer finish. If just one
   * frame ran long, give the browser a chance to paint before the next job.
   * Waking every job here used to put a whole style in a single long frame. */
  private guard(): void {
    if (this.timer || !this.waiting.length) return;
    this.timer = setTimeout(() => {
      this.timer = 0;
      if (this.unseen && this.waiting.length) {
        this.lastWork = performance.now(); this.since = 0;
        if (typeof document !== "undefined" && document.hidden) {
          for (const done of this.waiting.splice(0)) done();
        } else this.waiting.shift()!();
      }
      this.guard();
    }, this.unseen ? RETRY : UNSEEN) as unknown as number;
  }
}

type Compiler = THREE.WebGPURenderer & { depth: boolean; compileAsync(o: THREE.Object3D, c: THREE.Camera, s: THREE.Object3D | null): Promise<void> };

/**
 * Starts one object's pipelines. three r183 reads the target synchronously, before its first await, so state is
 * restored as soon as the call returns. It also takes "has depth" from the renderer and not from the target, which
 * would build the wrong pipeline for targets without depth. And it takes fog, background and override material from an
 * empty scene of its own unless the thing to compile is a scene. So the real scene goes in, with this object and its
 * lights as its only children for as long as the call lasts; otherwise the first real draw builds everything again.
 */
function start(renderer: Compiler, object: THREE.Object3D, scene: THREE.Scene | null, camera: THREE.Camera, target: THREE.RenderTarget | null, worn: THREE.Material | null): Promise<void> {
  const before = renderer.getRenderTarget(), hadDepth = renderer.depth, dress = scene?.overrideMaterial ?? null;
  const { children, visible, frustumCulled } = object, mask = object.layers.mask, cast = scene?.children;
  object.children = [];                   // only this drawable; its children are compiled on their own
  object.visible = true; object.frustumCulled = false; object.layers.mask = camera.layers.mask;
  renderer.setRenderTarget(target);
  if (target) renderer.depth = target.depthBuffer;
  try {
    if (!scene) return renderer.compileAsync(object, camera, object);
    const lights: THREE.Object3D[] = [];
    scene.traverseVisible((o) => { if ((o as THREE.Light).isLight && o !== object) lights.push(o); });
    scene.children = [object, ...lights];
    if (worn) scene.overrideMaterial = worn;
    return renderer.compileAsync(scene, camera, null);
  } finally {
    object.children = children; object.visible = visible; object.frustumCulled = frustumCulled; object.layers.mask = mask;
    if (scene) { scene.children = cast!; scene.overrideMaterial = dress; }
    renderer.depth = hadDepth;
    renderer.setRenderTarget(before);
  }
}

/** `worn`: one material for all of them, as in a shadow map. The scene has it on only while nothing else can draw it. */
export async function compileObjects(
  renderer: THREE.WebGPURenderer, objects: readonly THREE.Object3D[], scene: THREE.Scene | null, camera: THREE.Camera,
  target: THREE.RenderTarget | null, breathe: () => Promise<void>, lanes: number, worn: THREE.Material | null = null,
  progress?: (done: number) => void,
): Promise<void> {
  const count = objects.length;
  if (!count) { progress?.(1); return; }
  const queue = [...objects];
  let completed = 0, failed = false;
  // Safari builds in parallel when several requests are in flight. After
  // a failure let those finish before the caller can dispose the target.
  const results = await Promise.allSettled(Array.from({ length: Math.min(lanes, count) }, async () => {
    try {
      for (let o = queue.shift(); o; o = queue.shift()) {
        await breathe();
        if (failed) return;
        await start(renderer as Compiler, o, scene, camera, target, worn);
        if (failed) return;
        progress?.(++completed / count);
      }
    } catch (error) { failed = true; throw error; }
  }));
  for (const result of results) if (result.status === "rejected") throw result.reason;
}

/** Every material that something in these scenes wears, once. */
export function materialsIn(...scenes: readonly THREE.Object3D[]): THREE.Material[] {
  const found = new Set<THREE.Material>();
  for (const scene of scenes) scene.traverse((o) => { for (const m of [(o as THREE.Mesh).material ?? []].flat()) found.add(m); });
  return [...found];
}
/** Only the requested materials are visible for this draw. Preserve any materials already hidden. */
export function wearing(all: readonly THREE.Material[], one: THREE.Material | readonly THREE.Material[] | undefined): () => void {
  const rest = all.filter((m) => m.visible && !(Array.isArray(one) ? one.includes(m) : m === one));
  for (const m of rest) m.visible = false;
  return () => { for (const m of rest) m.visible = true; };
}

/** three draws a shadow map at most once a frame. After this, the next picture counts as another frame and gets its own. */
export function anotherFrame(renderer: THREE.WebGPURenderer): void {
  (renderer as unknown as { _nodes?: { nodeFrame?: { update(): void } } })._nodes?.nodeFrame?.update();
}

type Pace = Pick<RenderContext, "breathe" | "finished" | "live"> & { caps?: Pick<RenderContext["caps"], "backend" | "mobile"> };
/** Waits until the graphics card is through with all it was given, if there is a picture on screen that would stand still. */
export const throughWith = async (ctx: Pace): Promise<void> => {
  // A card that never answers must not keep a look from ever being ready, so patience has an end.
  if (!ctx.live || !ctx.finished) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([ctx.finished().catch(() => undefined), new Promise((done) => { timer = setTimeout(done, 4000); })]);
  } finally { clearTimeout(timer); }
};

/**
 * Full-screen passes run alone. WebGL can take a long time to finish a shader
 * on first draw, so it always takes one material at a time. WebGPU already has
 * compiled pipelines here. Probe with one material, then group short draws so the
 * game does not pay for a full frame and a GPU fence per piece of an outfit.
 */
export async function inPieces(ctx: Pace, materials: readonly THREE.Material[], draw: () => void, progress?: (done: number) => void): Promise<void> {
  const limit = ctx.caps?.backend === "webgpu" ? (ctx.caps.mobile ? 2 : 6) : 1;
  let batch = 1;
  for (let i = -1; i < materials.length;) {
    await ctx.breathe();
    const count = i === -1 ? 1 : batch;
    const at = performance.now();
    const show = i < 0 ? [] : materials.slice(i, i + count);
    const undress = wearing(materials, show);
    try { draw(); } finally { undress(); }
    const cpu = performance.now() - at;
    await throughWith(ctx);
    const elapsed = performance.now() - at;
    if (i >= 0 && limit > 1) {
      if (cpu > 8 || elapsed > 23) batch = 1;
      else if (cpu < 5 && elapsed < 14) batch = Math.min(limit, batch * 2);
    }
    i += count;
    progress?.(Math.min(1, (i + 1) / (materials.length + 1)));
  }
}

/** One drawable per distinct pipeline: same material, same vertex layout, same kind of object. `also` can split them further. */
export function distinctDrawables(scene: THREE.Object3D | readonly THREE.Object3D[], also?: (o: THREE.Object3D) => string): THREE.Object3D[] {
  const found = new Map<string, THREE.Object3D>();
  const visit = (o: THREE.Object3D) => {
    const m = o as THREE.Mesh & { isSkinnedMesh?: boolean; isInstancedMesh?: boolean; isSprite?: boolean; isLine?: boolean; isPoints?: boolean };
    if (!(m.isMesh || m.isSprite || m.isLine || m.isPoints)) return;
    const layout = m.geometry ? Object.entries(m.geometry.attributes).map(([k, a]) => `${k}${a.itemSize}${a.normalized ? "n" : ""}`).sort().join() + (m.geometry.index ? "i" : "") : "";
    const materials = Array.isArray(m.material) ? m.material : [m.material];
    const key = [materials.map((x) => x.uuid).join(), layout, (m as unknown as THREE.SkinnedMesh).skeleton?.bones.length ?? "", m.isInstancedMesh ? m.uuid : "", m.receiveShadow, also?.(o)].join("|");
    if (!found.has(key)) found.set(key, o);
  };
  if ("traverse" in scene) scene.traverse(visit);
  else for (const object of scene) object.traverse(visit);
  return [...found.values()];
}
