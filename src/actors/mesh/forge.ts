/**
 * Orders meshes from the worker, or builds them on the page one at a time when no worker can start. The most urgent
 * order goes first: a tool that was just taken in hand must not wait behind creatures that nobody has met yet.
 */
import type { StyleId } from "../../contract";
import type { Detail, LookMesh } from "./build";
import { makeMesh } from "./make";

interface Waiting { id: number; key: string; look: StyleId; detail: Detail; rank: number; done(m: LookMesh): void; fail(e: Error): void }
/** Orders handed to the worker ahead of time, so that it never idles between two. */
const AHEAD = 2;

export class Forge {
  private worker: Worker | null = null;
  private readonly waiting = new Map<number, Waiting>();
  private readonly out = new Map<number, Waiting>();
  private next = 1;
  private busy = false;
  constructor(useWorker = true) {
    if (!useWorker || typeof Worker === "undefined") return;
    try {
      this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
      this.worker.onmessage = (e: MessageEvent<{ id: number; mesh?: LookMesh; error?: string }>) => {
        const w = this.out.get(e.data.id);
        this.out.delete(e.data.id); this.send();
        if (e.data.mesh) w?.done(e.data.mesh); else w?.fail(new Error(e.data.error));
      };
      this.worker.onerror = () => this.fallBack();
    } catch { this.worker = null; }
  }
  /** Lower ranks are built first; orders of one rank keep their turn. */
  build(key: string, look: StyleId, detail: Detail, rank = 5): Promise<LookMesh> {
    return new Promise((done, fail) => {
      const id = this.next++;
      this.waiting.set(id, { id, key, look, detail, rank, done, fail });
      if (this.worker) this.send(); else void this.work();
    });
  }
  /** Moves an order that is still waiting forward. */
  hurry(key: string, look: StyleId, detail: Detail, rank: number): void {
    for (const w of this.waiting.values()) if (w.rank > rank && w.key === key && w.look === look && w.detail === detail) w.rank = rank;
  }
  /** Jobs still open. */
  get pending(): number { return this.waiting.size + this.out.size; }

  private first(): Waiting | null {
    let best: Waiting | null = null;
    for (const w of this.waiting.values()) if (!best || w.rank < best.rank) best = w;
    if (best) this.waiting.delete(best.id);
    return best;
  }
  private send(): void {
    while (this.worker && this.out.size < AHEAD) {
      const w = this.first();
      if (!w) return;
      this.out.set(w.id, w); this.worker.postMessage({ id: w.id, key: w.key, look: w.look, detail: w.detail });
    }
  }
  private fallBack(): void {
    this.worker?.terminate(); this.worker = null;
    for (const [id, w] of this.out) this.waiting.set(id, w);
    this.out.clear(); void this.work();
  }
  private async work(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    for (let w = this.first(); w; w = this.first()) {
      try { w.done(makeMesh(w.key, w.look, w.detail)); } catch (e) { w.fail(e as Error); }
      await new Promise((r) => setTimeout(r, 0));                               // one model a task keeps frames coming
    }
    this.busy = false;
  }
  dispose(): void { this.worker?.terminate(); this.worker = null; this.waiting.clear(); this.out.clear(); }
}
