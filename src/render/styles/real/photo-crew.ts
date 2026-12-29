/** Workers that unpack photo layers beside the game, and how one that died or got stuck is replaced. See photo-layers.ts. */
import { makeLayer, type LayerData, type LayerJob } from "./stuff-work";

/** No answer in time. Unlike a refusal, this kept a worker busy for as long as it lasted. */
export class PhotoStall extends Error {}
class WorkerLost extends Error {}

/** What the hands of one set of layers know of each other. Disposing of it ends every job and every worker at once. */
export class PhotoCrew {
  /** A worker has answered once, so its script loads and runs here. One that dies later met with an accident. */
  proven = false;
  /** Workers that may still start before any has answered: one a lane, and one more. With none left the page unpacks. */
  spare = 4;
  private trial = true;
  /** The hands that hold a live worker. */
  readonly hired = new Set<PhotoHand>();
  private readonly closing = new AbortController();
  get signal(): AbortSignal { return this.closing.signal; }

  /** A new round of retries. While nothing at all has come, the line may have kept the workers from starting, so they get another chance. */
  renew(): void { if (this.trial) this.spare = 2; }
  /** The page has brought a layer, so the line works. One last worker may show whether they do as well. If not, the page goes on alone. */
  pageWorks(): void { if (this.trial) { this.trial = false; this.spare++; } }

  /** `page`: this one may unpack on the page where no worker can be had. */
  hand(page: boolean): PhotoHand { return new PhotoHand(this, page); }
  dispose(): void { this.closing.abort(); for (const hand of [...this.hired]) hand.quit(); }
}

/** Unpacks one layer at a time in a worker of its own, which it keeps from job to job. */
export class PhotoHand {
  private worker: Worker | null = null;
  constructor(private readonly crew: PhotoCrew, private readonly page: boolean) {}

  /** One layer within `limit` milliseconds. If the worker dies on it, a new one gets a second try in what is left of that time. */
  async ask(job: LayerJob, limit: number): Promise<LayerData> {
    const { crew } = this, end = performance.now() + limit;
    for (let second = false; ; second = true) {
      if (crew.signal.aborted) throw new Error("photo load cancelled");
      const worker = this.hire();
      if (!worker && !this.page) throw new Error("No photo worker");
      try { return await this.run(job, worker, end - performance.now()); } catch (error) {
        if (!(error instanceof WorkerLost) || (second && (crew.proven || !this.page))) throw error;
      }
    }
  }

  quit(): void { this.worker?.terminate(); this.worker = null; this.crew.hired.delete(this); }

  private hire(): Worker | null {
    const { crew } = this;
    if (this.worker) return this.worker;
    const limited = this.page && !crew.proven;
    if (typeof Worker !== "function" || typeof OffscreenCanvas !== "function" || (limited && crew.spare <= 0)) return null;
    try { this.worker = new Worker(new URL("./stuff-worker.ts", import.meta.url), { type: "module", name: "stuff" }); } catch { return null; }
    if (limited) crew.spare--;
    crew.hired.add(this);
    return this.worker;
  }

  /** Whatever comes first settles it: the answer, the end of the worker, the end of the time, or the end of the whole set. */
  private run(job: LayerJob, worker: Worker | null, left: number): Promise<LayerData> {
    const { crew } = this;
    return new Promise((done, fail) => {
      let open = true;
      const settle = (error: unknown, data?: LayerData, keep = false): void => {
        if (!open) return;
        open = false; clearTimeout(timer); crew.signal.removeEventListener("abort", cancel);
        if (worker) worker.onmessage = worker.onerror = worker.onmessageerror = null;
        if (!keep) this.quit();
        // One that fails between two jobs is not asked again.
        else if (worker) worker.onerror = (e) => { e.preventDefault?.(); if (this.worker === worker) this.quit(); };
        if (data) done(data); else fail(error);
      };
      const cancel = (): void => settle(new Error("photo load cancelled"));
      const timer = setTimeout(() => settle(new PhotoStall("photo load timed out")), Math.max(0, left));
      crew.signal.addEventListener("abort", cancel, { once: true });
      if (!worker) { makeLayer(job).then((data) => { crew.pageWorks(); settle(null, data); }, settle); return; }
      const lost = (why: string): void => settle(new WorkerLost(why));
      worker.onmessage = ({ data }: MessageEvent<LayerData & { error?: string }>) => {
        crew.proven = true;
        if (data.error) settle(new Error(data.error), undefined, true); else settle(null, data, true);
      };
      worker.onerror = (e) => { e.preventDefault?.(); lost(e.message || "the photo worker ended"); };
      worker.onmessageerror = () => lost("unreadable photo layer");
      try { worker.postMessage(job); } catch { lost("photo request failed"); }
    });
  }
}
