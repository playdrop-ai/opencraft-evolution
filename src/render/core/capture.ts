/**
 * Hooks for screenshots and tests. A page that calls `installCapture()` can be driven by tools/shot.mjs:
 * pick a style, seed, place and time in the address, wait for `ready`, then read the report.
 */
import { STYLES, makeState, type FrameView, type SimEvent, type StyleId, type Tier } from "../../contract";
import { BLOCK } from "../../content/blocks";
import type { Preview } from "../../sim/hands";
import type { RenderCore } from "./core";
import type { MemoryReport } from "./ledger";

export interface CaptureParams {
  style: StyleId | null; seed: number | null; tier: Tier | null; backend: "webgl" | null;
  x: number | null; y: number | null; z: number | null; yaw: number | null; pitch: number | null; fov: number | null;
  /** Day phase 0..1. */
  time: number | null;
  /** Seconds on the animation clock. Setting it freezes wind, water and particles. */
  clock: number | null;
  /** Hides everything that is not the world: overlays and UI. */
  clean: boolean;
}

/** Address parameters: style, seed, tier, backend=webgl, pos=x,y,z, look=yaw,pitch in degrees, time, clock, fov, clean=1. */
export function readCaptureParams(search: string = location.search): CaptureParams {
  const q = new URLSearchParams(search);
  const num = (k: string) => { const v = q.get(k); return v === null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v); };
  const list = (k: string) => (q.get(k) ?? "").split(",").map((v) => (v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null));
  const [x = null, y = null, z = null] = list("pos"), [yaw = null, pitch = null] = list("look");
  const style = q.get("style"), tier = q.get("tier");
  const rad = (d: number | null) => (d === null ? null : (d * Math.PI) / 180);
  return {
    style: STYLES.includes(style as StyleId) ? (style as StyleId) : null,
    tier: tier === "low" || tier === "medium" || tier === "high" ? tier : null,
    backend: q.get("backend") === "webgl" ? "webgl" : null,
    seed: num("seed"), x, y, z, yaw: rad(yaw), pitch: rad(pitch), fov: num("fov"), time: num("time"), clock: num("clock"), clean: q.get("clean") === "1",
  };
}

export interface CaptureStats {
  style: StyleId | null; backend: string; tier: Tier; hdr: boolean;
  width: number; height: number; scale: number;
  fps: number; frameMs: number; cpuMs: number;
  draws: number; triangles: number; regions: number; regionMB: number; textures: number; geometries: number;
  /** Everything alive on the graphics card, also what styles off the screen keep. */
  memory: MemoryReport;
  pipelines: number; styles: Record<string, string>; extra: Record<string, number | string>;
  frame: Pick<FrameView, "time" | "dayPhase"> | null;
}

export interface CaptureApi {
  /** Resolves when the first style is on screen and its nearby world is loaded. */
  ready: Promise<void>;
  stats(): CaptureStats;
  /** Resolves with the milliseconds from the request to the end of the wipe. */
  switchTo(style: StyleId): Promise<number>;
  /** Waits until a style is warm. */
  warmed(style: StyleId): Promise<void>;
  /** Milliseconds from submission through GPU completion, one frame at a time with regular draws paused. */
  benchmark(frames?: number): Promise<{ ms: number; worst: number }>;
  /** Freeze or release the animation clock and the time of day. */
  hold(at: { clock?: number; time?: number } | null): void;
  /**
   * Sets blocks for a picture, for example a lit camp: `["lantern@12,54,-3", "lantern:32@14,54,-3"]`, key, optional
   * variant bits, place. Only what is on screen changes, no save and no rule sees it. Returns how many could be set.
   */
  build(blocks: readonly string[]): number;
  /**
   * Plays events of the game for a picture and lets the world answer for `seconds`, in even steps, also while the clock
   * is held. The next picture shows that moment, the same one in every style and on every run. Call it again with only
   * `seconds` to look further ahead. `hush` and `target` replace the strength of the Hush and the block being dug from
   * here on, null gives them back. `plan` shows the marks of a next block, and `refuse` shakes them, as a refused press does.
   */
  stage(what: { events?: readonly SimEvent[]; seconds?: number; hush?: number | null; target?: FrameView["target"]; plan?: Preview | null; refuse?: boolean }): void;
  core: RenderCore;
}
declare global { interface Window { __oce?: CaptureApi } }

export function installCapture(core: RenderCore, ready: Promise<void>): CaptureApi {
  const api: CaptureApi = {
    ready, core,
    stats: () => core.stats(),
    switchTo: (style) => core.switchAndWait(style),
    warmed: (style) => core.styles.prepare(style),
    benchmark: (frames) => core.benchmark(frames),
    hold: (at) => core.hold(at),
    stage: ({ events = [], seconds = 0, hush, target, plan, refuse }) => {
      if (hush !== undefined) { core.staged.hush = hush; if (!events.length && !seconds) core.moments.veil.reset(); }
      if (target !== undefined) core.staged.target = target;
      if (plan !== undefined) { core.staged.plan = plan ?? undefined; core.plan(plan); }
      if (refuse && plan) core.sign({ type: "cantPlace", why: "room", block: "", x: plan.x, y: plan.y, z: plan.z });
      for (const e of events) core.handle(e);
      core.advance(seconds);
    },
    build(blocks) {
      const land = core.land as { setBlock?(x: number, y: number, z: number, state: number): boolean } | null;
      return blocks.filter((text) => {
        const [what, where = ""] = text.split("@"), [key, variant = "0"] = what.split(":"), [x, y, z] = where.split(",").map(Number);
        if (BLOCK[key] === undefined || ![x, y, z].every(Number.isFinite)) throw new Error(`Cannot read the block "${text}"`);
        return land?.setBlock?.(x, y, z, makeState(BLOCK[key], Number(variant))) ?? false;
      }).length;
    },
  };
  window.__oce = api;
  return api;
}
