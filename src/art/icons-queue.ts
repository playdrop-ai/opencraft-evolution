/**
 * Item pictures without a stutter: painted in a worker, the ones a player can see first, and remembered.
 *
 *   const studio = new IconQueue();
 *   studio.show(img, "stone_pickaxe", "toon");        // an <img>: at once when painted, otherwise as soon as it is
 *   await studio.icon("stone_pickaxe", "toon");       // one address
 *   await studio.icons(keys, "toon", { each });    // many, in the order asked for; `each` hears of every one
 *   studio.warm(keys, "toon");                     // in the background, after everything else; cheap to call often
 *
 * All looks share one studio, so what was painted in one is still there after a switch and back. One picture of a block
 * takes up to 55 ms, so the page loads the painter only when a worker cannot start.
 */
import type { StyleId } from "../contract";
import { DEFAULT_ICON_SIZE } from "./icons-keys";
import { importModule } from "../retry-module";

/** `last`: nothing else is waiting, so the worker may forget its painted block sides. */
export interface IconOrder { id: number; key: string; style: StyleId; size: number; last: boolean }
export interface IconAnswer { id: number; url?: string; pixels?: Uint8ClampedArray<ArrayBuffer>; error?: string }

/** How soon a picture is wanted. Lower comes first. */
export const ICON_RANK = { seen: 0, soon: 2, someday: 5 } as const;
export interface IconStudioOptions {
  size?: number;
  /** Pictures to remember, all looks together. The ones not asked for longest go first. */
  keep?: number;
  /** False paints on the page, one picture at a time with a pause after each. */
  worker?: boolean;
}
export interface IconsOptions {
  rank?: number;
  /** Hears of every picture as it is ready, those already painted at once. */
  each?: (key: string, url: string) => void;
  /** Stops waiting. What nobody else waits for is no longer painted. */
  signal?: AbortSignal;
}
interface Job { id: number; name: string; key: string; style: StyleId; rank: number; turn: number; waiting: Set<(url: string) => void>; /** How soon it was wanted ahead of time, by nobody who waits. Infinity when it was not. */ ahead: number }

/** A clear pixel: an <img> without an address would show a broken picture. */
export const NO_ICON = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
/** Orders given to the worker ahead of time, so that it never idles between two. */
const AHEAD = 2;

export class IconQueue {
  protected readonly size: number; private readonly keep: number;
  /** Oldest first: a picture moves to the end whenever it is asked for. */
  private readonly done = new Map<string, string>();
  private readonly jobs = new Map<string, Job>();
  private readonly out = new Map<number, Job>();
  private readonly wanted = new WeakMap<object, string>();
  /** Takes back what an <img> still waits for. */
  private readonly wishes = new WeakMap<object, () => void>();
  private worker: Worker | null = null; private broken = false; private busy = false; private closed = false;
  private next = 1; private turn = 0;

  constructor(private readonly options: IconStudioOptions = {}) { this.size = options.size ?? DEFAULT_ICON_SIZE; this.keep = Math.max(1, options.keep ?? 640); }

  /** Painted already. Does not count as asking for it. */
  has(key: string, style: StyleId): boolean { return this.done.has(`${style}/${key}`); }
  /** Pictures are painted away from the page. */
  get away(): boolean { return this.open() !== null; }
  /** The address of a picture that is already painted. */
  ready(key: string, style: StyleId): string | undefined {
    const name = `${style}/${key}`, url = this.done.get(name);
    if (url !== undefined) { this.done.delete(name); this.done.set(name, url); }
    return url;
  }
  icon(key: string, style: StyleId, rank: number = ICON_RANK.seen): Promise<string> {
    return new Promise((done) => { this.ask(key, style, rank, done); this.send(); });
  }
  /** Resolves when all have arrived or the signal stops it. */
  icons(keys: readonly string[], style: StyleId, { rank = ICON_RANK.seen, each, signal }: IconsOptions = {}): Promise<void> {
    return new Promise((resolve) => {
      const open = new Map<string, (url: string) => void>();
      const stop = () => { for (const [key, take] of open) this.leave(key, style, take); open.clear(); signal?.removeEventListener("abort", stop); resolve(); };
      if (signal?.aborted) { resolve(); return; }
      signal?.addEventListener("abort", stop);
      // Entered before asking, since those already painted answer at once.
      const list = [...new Set(keys)];
      for (const key of list) open.set(key, (url) => { if (!open.delete(key)) return; each?.(key, url); if (!open.size) stop(); });
      if (!list.length) stop();
      for (const key of list) { const take = open.get(key); if (take) this.ask(key, style, rank, take); }
      this.send();
    });
  }
  /**
   * Puts a picture into an <img>. While a new one is being painted, the same thing keeps its picture of another look and
   * another thing leaves an empty place. Only the last picture asked for ever arrives, and the one before it no longer stands in its way.
   * Asked for again and sooner, it moves up. `null` clears the place.
   */
  show(img: Pick<HTMLImageElement, "src"> & object, key: string | null, style: StyleId, rank: number = ICON_RANK.seen): void {
    const name = key === null ? "" : `${style}/${key}`;
    const before = this.wanted.get(img);
    if (before === name && name) { const job = this.jobs.get(name); if (job && rank < job.rank) { job.rank = rank; job.turn = this.turn++; } return; }
    this.wishes.get(img)?.(); this.wishes.delete(img);
    this.wanted.set(img, name);
    if (key === null) { img.src = NO_ICON; return; }
    const have = this.ready(key, style);
    if (have !== undefined) { img.src = have; return; }
    if (before === undefined || before.slice(before.indexOf("/") + 1) !== key) img.src = this.other(key) ?? NO_ICON;
    const take = (url: string) => {
      if (this.wanted.get(img) !== name) return;
      this.wishes.delete(img);
      if (url === NO_ICON) this.wanted.delete(img); // a later draw can ask again
      else img.src = url;
    };
    this.wishes.set(img, () => this.leave(key, style, take));
    this.ask(key, style, rank, take);
    this.send();
  }
  /** Asks for pictures nobody looks at yet. Returns how many of them are still to come. */
  warm(keys: readonly string[], style: StyleId, rank: number = ICON_RANK.someday): number {
    let left = 0;
    for (const key of keys) if (!this.done.has(`${style}/${key}`)) { this.ask(key, style, rank, null); left++; }
    if (left) this.send();
    return left;
  }
  /** Pictures still to come. */
  get pending(): number { return this.jobs.size; }
  dispose(): void { this.closed = true; this.worker?.terminate(); this.worker = null; this.out.clear(); this.done.clear(); this.release(); }

  /** A missing painter or a closed game must not leave callers waiting on a picture. */
  private release(): void {
    const jobs = [...this.jobs.values()];
    this.jobs.clear();
    for (const job of jobs) for (const take of job.waiting) take(NO_ICON);
  }

  /** The same thing in another look, if that is painted. */
  private other(key: string): string | undefined {
    for (const [name, url] of this.done) if (name.slice(name.indexOf("/") + 1) === key) return url;
    return undefined;
  }
  /** Enters a wish; `send` passes on the most urgent ones once all are known. */
  private ask(key: string, style: StyleId, rank: number, take: ((url: string) => void) | null): void {
    const have = take ? this.ready(key, style) : undefined, name = `${style}/${key}`;
    if (have !== undefined) { take!(have); return; }
    if (this.closed) { take?.(NO_ICON); return; }
    let job = this.jobs.get(name);
    if (!job) this.jobs.set(name, (job = { id: this.next++, name, key, style, rank, turn: this.turn++, waiting: new Set(), ahead: Infinity }));
    // Asked for again and sooner: it moves up, behind what was already that urgent.
    else if (rank < job.rank) { job.rank = rank; job.turn = this.turn++; }
    if (take) job.waiting.add(take); else job.ahead = Math.min(job.ahead, rank);
  }
  private leave(key: string, style: StyleId, take: (url: string) => void): void {
    const job = this.jobs.get(`${style}/${key}`);
    if (!job) return;
    job.waiting.delete(take);
    if (job.waiting.size) return;
    // Nobody looks at it any more. What was wanted ahead of time goes back to its place in line.
    if (job.ahead < Infinity) job.rank = job.ahead; else if (!this.out.has(job.id)) this.jobs.delete(job.name);
  }
  private first(): Job | null {
    let best: Job | null = null;
    for (const j of this.jobs.values()) if (!this.out.has(j.id) && (!best || j.rank < best.rank || (j.rank === best.rank && j.turn < best.turn))) best = j;
    return best;
  }
  private open(): Worker | null {
    if (this.closed || this.worker || this.broken) return this.worker;
    if (this.options.worker === false || typeof Worker === "undefined") { this.broken = true; return null; }
    try {
      const w = new Worker(new URL("./icons-worker.ts", import.meta.url), { type: "module", name: "icons" });
      w.onmessage = (e: MessageEvent<IconAnswer>) => {
        const job = this.out.get(e.data.id); this.out.delete(e.data.id);
        if (job) { const { url, pixels, error } = e.data; if (error) this.fail(job, error); else this.finish(job, url ?? this.address(pixels!)); }
        this.send();
      };
      // A worker that cannot start or falls over is not tried again: what it had goes back in line.
      w.onerror = (e) => { e.preventDefault?.(); w.terminate(); this.worker = null; this.broken = true; this.out.clear(); this.send(); };
      this.worker = w;
    } catch { this.broken = true; }
    return this.worker;
  }
  private send(): void {
    if (this.closed) return;
    const w = this.open();
    if (!w) { void this.work(); return; }
    while (this.out.size < AHEAD) {
      const job = this.first();
      if (!job) return;
      this.out.set(job.id, job);
      w.postMessage({ id: job.id, key: job.key, style: job.style, size: this.size, last: this.out.size === this.jobs.size } satisfies IconOrder);
    }
  }
  /** Without a worker: one picture a task, and as long a pause as it took, so frames keep coming. */
  private async work(): Promise<void> {
    if (this.busy || !this.jobs.size) return;
    this.busy = true;
    await new Promise((r) => setTimeout(r, 0));
    if (!this.jobs.size) { this.busy = false; return; }
    let paint: typeof import("./icons-paint");
    const load = () => importModule("icons-paint", () => import("./icons-paint"));
    try {
      try { paint = await load(); } catch (error) {
        if (!(error instanceof TypeError)) throw error;
        await new Promise((r) => setTimeout(r, 500));
        if (this.closed || !this.jobs.size) { this.busy = false; return; }
        paint = await load();
      }
    } catch (error) {
      this.busy = false;
      if (!this.closed) console.warn("Icon painter could not load", error);
      this.release();
      return;
    }
    const { renderIcon, forgetPatches } = paint;
    for (let job = this.first(); job && !this.closed; job = this.first()) {
      const from = performance.now();
      try { this.finish(job, this.done.get(job.name) ?? this.address(renderIcon(job.key, job.style, this.size))); } catch (e) { this.fail(job, e); }
      await new Promise((r) => setTimeout(r, Math.min(60, performance.now() - from)));
    }
    this.busy = false;
    if (!this.jobs.size) forgetPatches();
  }
  /** Nobody may wait forever for a thing that cannot be painted: they get an empty picture, which is not kept. */
  private fail(job: Job, why: unknown): void {
    console.error(`icons: ${job.name} failed`, why); this.jobs.delete(job.name);
    for (const take of [...job.waiting]) take(NO_ICON);
  }
  private finish(job: Job, url: string): void {
    this.jobs.delete(job.name); this.store(job.name, url);
    for (const take of [...job.waiting]) take(url);
  }
  protected store(name: string, url: string): void {
    this.done.delete(name); this.done.set(name, url);
    for (const old of this.done.keys()) { if (this.done.size <= this.keep) break; this.done.delete(old); }
  }
  protected address(pixels: Uint8ClampedArray<ArrayBuffer>): string {
    const c = document.createElement("canvas"); c.width = c.height = this.size;
    c.getContext("2d")!.putImageData(new ImageData(pixels, this.size, this.size), 0, 0);
    return c.toDataURL("image/png");
  }
}
