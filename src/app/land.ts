/** Connects the world thread to the renderer: what to stream, and how many new regions one frame may take in. */
import { feltAs } from "../audio/materials";
import { blockDef } from "../content/blocks";
import type { RegionMesh } from "../contract";
import type { RenderCore } from "../render/core";
import { isFenced } from "../sim/variants";
import { WorldClient, prepareWorldWorker } from "../world";

/** What the sound hears at a place. Air is nothing at all, or nobody could tell it from water. */
export const familyAt = (world: { get(x: number, y: number, z: number): number } | undefined, x: number, y: number, z: number): string => { const s = world?.get(x, y, z) ?? 0; return s ? feltAs(blockDef(s)) : ""; };
/** Fences, walls and gates that are shut reach half a block into the cell above. */
export const tallAt = (world: { get(x: number, y: number, z: number): number } | undefined, x: number, y: number, z: number): boolean => isFenced(world?.get(x, y, z) ?? 0);

/** Milliseconds of a frame that new regions may cost during play. */
const PLAY_BUDGET = 2.5;

interface PendingLand { world: WorldClient; waiting: Map<string, RegionMesh> }

/** The first columns can grow on the worker while the GPU compiles its
 * shaders. Only warm a new, unedited world. If a save or party turns up
 * instead, drop the speculative world before sending the new seed. */
export class LandLoader {
  private readonly worker: ReturnType<typeof prepareWorldWorker>;
  private opening?: PendingLand & { detach: () => void };

  constructor(make?: () => Worker) { this.worker = prepareWorldWorker(make); }

  prepare(seed: number, radius: number, at?: { x: number; z: number }): void {
    if (!this.worker || this.opening) return;
    const world = new WorldClient(seed, { worker: this.worker.take });
    const waiting = new Map<string, RegionMesh>();
    const put = world.onRegion((m) => waiting.set(`${m.rx},${m.rz}`, m));
    const gone = world.onRegionGone((x, z) => waiting.delete(`${x},${z}`));
    this.opening = { world, waiting, detach: () => { put(); gone(); } };
    if (world.fallback) return;
    const { x, z } = at ?? world.spawn;
    world.bend(import.meta.env.DEV);
    world.stream(x, z, radius, world.look);
  }

  take(seed: number | string, edits: string | null): PendingLand {
    const first = this.opening;
    this.opening = undefined;
    if (first) {
      first.detach();
      if (first.world.seed === seed && edits === null) return first;
      first.world.dispose();
    }
    return { world: new WorldClient(seed, { edits, worker: this.worker?.take }), waiting: new Map() };
  }

  dispose(): void {
    this.opening?.detach(); this.opening?.world.dispose(); this.opening = undefined;
    this.worker?.dispose();
  }
}

export class Land {
  readonly world: WorldClient;
  /** Edits this land started from. With the seed it tells whether a save fits the world that is already running. */
  edits: string | null;
  /** A game runs here and may have changed anything since. */
  inUse = false;
  private readonly waiting: Map<string, RegionMesh>;
  private readonly shown = new Set<string>();
  private readonly off: (() => void)[];

  constructor(private readonly core: RenderCore, seed: number | string, edits: string | null, loader: LandLoader) {
    this.edits = edits;
    const pending = loader.take(seed, edits);
    this.world = pending.world;
    this.waiting = pending.waiting;
    core.setWorld(this.world);
    this.off = [
      this.world.onRegion((mesh) => {
        const key = `${mesh.rx},${mesh.rz}`;
        // A region on screen was rebuilt because of an edit: the player is looking at it, so it may not wait.
        if (!this.shown.has(key)) { this.waiting.set(key, mesh); return; }
        // After a crash of the worker its replacement counts versions from the start again.
        if (this.world.fallback) core.removeRegion(mesh.rx, mesh.rz);
        core.setRegion(mesh);
      }),
      this.world.onRegionGone((rx, rz) => {
        const key = `${rx},${rz}`;
        this.waiting.delete(key);
        if (this.shown.delete(key)) core.removeRegion(rx, rz);
      }),
    ];
  }

  matches(seed: number, edits: string | null): boolean { return !this.inUse && this.world.seed === seed && this.edits === edits; }

  /** Call every frame. `yaw` lets the side the player looks at arrive first. */
  stream(x: number, z: number, yaw: number): void { this.world.bend(this.core.bendsLand); this.world.stream(x, z, this.core.quality.viewDistance, { x: -Math.sin(yaw), z: -Math.cos(yaw) }); }

  /** Hands arrived regions to the renderer: all of them behind a loading screen, a few per frame during play. */
  take(budget = PLAY_BUDGET): void {
    const end = performance.now() + budget;
    for (const [key, mesh] of this.waiting) {
      this.waiting.delete(key); this.shown.add(key);
      this.core.setRegion(mesh);
      if (performance.now() >= end) return;
    }
  }

  /** Every region in view has arrived and is on screen. */
  get settled(): boolean { const p = this.world.progress; return p.total > 0 && p.done >= p.total && this.waiting.size === 0; }
  get regions(): number { return this.shown.size; }

  dispose(): void {
    for (const f of this.off) f();
    this.world.dispose();
    this.core.terrain.clear();
    this.waiting.clear(); this.shown.clear();
    this.core.setWorld(null);
  }
}
