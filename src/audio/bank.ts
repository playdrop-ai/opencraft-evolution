import { close, empty, open, pack, weight, type Pack } from "./pack";
import { renderSliced } from "./render";

/** What comes first when several clips are wanted: something that should sound now, then what is needed soon, then the rest. */
export type Rank = 0 | 1 | 2 | 3;
interface Job { id: string; rank: Rank; order: number; done: ((b: AudioBuffer | null) => void)[] }
/** Milliseconds of work before the page gets its turn, where no worker may run. */
const SLICE = 3;
/**
 * What a hand, a foot or a button makes. Hundreds of these are heard in an hour and none may come late. And what a storm does in its
 * first seconds: it comes when somebody touches a lamp, and nothing announces that. All of them packed take 5.5 MB, and they stay.
 */
const STAYS = /^(m|t|ui)\.|^(pickup|hit|hurt|splash|swim|thump|eat|flap|card|swing\.\w+|lamp\.\w+|door\.\w+)$|^(storm|storm\.first|storm\.tire|storm\.reel|gust\.\w+|flame\.hold)$|^c\.dimming\./;
export const stays = (id: string): boolean => STAYS.test(id);
/**
 * A packed clip opens within the call, a dropped one has to be made again. So a clip may lie packed this many times longer than one
 * of its size may lie open.
 */
const PATIENCE = 8;
/** Open clips larger than this have had their moment: loops and lamps. They are dropped, because packing one takes a phone 7 ms. */
const LONG = 6e5;
/** Room kept free below the limit, so that a loop that comes in finds its place and the frame does not have to make it. */
const ROOM = 1.5e6;
/** Exactly one of `buffer` (open, can play) and `pack` (at rest, half the size). */
interface Held { buffer: AudioBuffer | null; pack: Pack | null; bytes: number; /** The request it last answered, counted from the start. */ used: number }

/**
 * Finds clips by id, making them in a worker so play never hitches. Memory has a hard limit, and two ways to keep to it. A clip that
 * has not played for a while is packed to half its size and opens again within the same call, so nobody hears a difference. Long
 * ones, and any when that is not enough, are dropped and have to be made again. What goes first is what costs most to keep: its size times
 * the number of requests since somebody last wanted it, so a long call goes long before a short one that just sounded. Everyday
 * sounds, and what the director needs for the piece and the storm at hand, are packed at most, never dropped.
 */
export class Bank {
  private readonly held = new Map<string, Held>();
  private soon: ReadonlySet<string> = new Set(); private readonly seen = new Set<string>(); private requests = 0;
  private readonly pinned = new Set<string>();
  private readonly jobs = new Map<string, Job>();
  private readonly running = new Map<string, Job>();
  private worker: Worker | null = null; private bell: MessageChannel | null = null; private readonly turns: (() => void)[] = [];
  private order = 0; private closed = false;
  bytes = 0; made = 0; dropped = 0;
  /** Clips made another time because they had been dropped, and everyday ones that were dropped. The second stays 0. */
  again = 0; lost = 0;
  /** Clips opened to play, and packed to make room. */
  opened = 0; packed = 0;
  /** Buffers that sound now. Packing one of them would free nothing, because the voice holds on to it. */
  sounding: () => ReadonlySet<AudioBuffer> = () => new Set();

  constructor(private readonly limit: number, threads = true) {
    if (!threads) return;
    try {
      this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name: "sound" });
      this.worker.onmessage = (e: MessageEvent<{ id: string; clip: Pack | null }>) => { const job = this.running.get(e.data.id); if (job) this.settle(job, e.data.clip); };
      // Some hosts refuse workers after the fact. Whatever was asked for is then made here, a slice per turn.
      this.worker.onerror = () => { this.worker = null; const left = [...this.running.values()]; this.running.clear(); for (const j of left) this.jobs.set(j.id, j); this.next(); };
    } catch { this.worker = null; }
  }
  /** Clips are made beside the page, not by it. */
  get threaded(): boolean { return !!this.worker; }
  get waiting(): number { return this.jobs.size + this.running.size; }
  has(id: string): boolean { return this.held.has(id); }
  /** The clip if it is there, opened if it was packed. Otherwise starts making it and returns null: a late footstep is worse than none. */
  get(id: string): AudioBuffer | null {
    const h = this.held.get(id);
    if (!h) { this.make(id, 0); return null; }
    h.used = ++this.requests;
    return h.buffer ?? this.unpack(id, h);
  }
  /** Sees to it that the clip is there when it is needed. It arrives packed. */
  make(id: string, rank: Rank = 2): Job | null {
    const h = this.held.get(id); this.requests++;
    if (h) { h.used = this.requests; return null; }
    let job = this.jobs.get(id) ?? this.running.get(id);
    if (job) { job.rank = Math.min(job.rank, rank) as Rank; return job; }
    this.jobs.set(id, (job = { id, rank, order: this.order++, done: [] })); this.next();
    return job;
  }
  /** The clip as soon as it can play. */
  load(id: string, rank: Rank = 2): Promise<AudioBuffer | null> {
    const job = this.make(id, rank);
    return job ? new Promise((done) => { job.done.push(done); }) : Promise.resolve(this.get(id));
  }
  /** Keeps a clip open, such as a loop that plays, until `free`. */
  async hold(id: string, rank: Rank = 1): Promise<AudioBuffer | null> { this.pinned.add(id); return this.load(id, rank); }
  /** What the piece that plays and the storm that rages will ask for. It is kept until the next call. */
  keep(ids: Iterable<string>): void { this.soon = new Set(ids); }
  free(id: string): void { this.pinned.delete(id); this.trim(); }
  /** Once per frame: makes room before it is needed, one clip at a time. */
  tidy(): void { this.trim("", this.limit - ROOM, 1); }
  owns(b: AudioBuffer): boolean { for (const h of this.held.values()) if (h.buffer === b) return true; return false; }
  destroy(): void { this.closed = true; this.worker?.terminate(); this.worker = null; this.bell?.port1.close(); this.bell = null; this.turns.length = 0; for (const j of [...this.jobs.values(), ...this.running.values()]) for (const done of j.done) done(null); this.jobs.clear(); this.running.clear(); this.held.clear(); this.bytes = 0; }

  private next(): void {
    // Two at a time: one in the works and one waiting in the worker, so it never idles and urgent clips still overtake.
    while (!this.closed && this.jobs.size && this.running.size < (this.worker ? 2 : 1)) {
      let job: Job | null = null;
      for (const j of this.jobs.values()) if (!job || j.rank < job.rank || (j.rank === job.rank && j.order < job.order)) job = j;
      this.jobs.delete(job!.id); this.running.set(job!.id, job!);
      if (this.worker) this.worker.postMessage(job!.id);
      else { const it = job!; void this.pause().then(() => renderSliced(it.id, SLICE, this.pause)).then((clip) => this.settle(it, clip && pack(clip)), () => this.settle(it, null)); }
    }
  }
  /** One turn for the page. A message, because timers that call each other wait at least 4 ms. */
  private readonly pause = (): Promise<void> => new Promise((done) => {
    if (!this.bell) { this.bell = new MessageChannel(); this.bell.port1.onmessage = () => this.turns.shift()?.(); }
    this.turns.push(done); this.bell.port2.postMessage(0);
  });
  private settle(job: Job, clip: Pack | null): void {
    this.running.delete(job.id);
    if (this.closed) return;
    let buffer: AudioBuffer | null = null;
    if (clip) {
      const h: Held = { buffer: null, pack: clip, bytes: weight(clip), used: this.requests }; this.held.set(job.id, h); this.bytes += h.bytes; this.made++;
      if (this.seen.has(job.id)) this.again++; else this.seen.add(job.id);
      // Somebody waits for it. What was only fetched ahead stays packed until it plays.
      if (job.done.length) buffer = this.unpack(job.id, h); else this.trim(job.id);
    }
    for (const done of job.done) done(buffer);
    this.next();
  }
  private unpack(id: string, h: Held): AudioBuffer { const p = h.pack!, b = open(p); this.opened++; this.become(h, b, null); empty(p.channels); this.trim(id); return b; }
  private become(h: Held, buffer: AudioBuffer | null, clip: Pack | null): void { const bytes = buffer ? buffer.length * buffer.numberOfChannels * 4 : weight(clip!); this.bytes += bytes - h.bytes; h.buffer = buffer; h.pack = clip; h.bytes = bytes; }
  /** `fresh` was made or opened a moment ago for somebody who wants it, so it is not the one to go. */
  private trim(fresh = "", limit = this.limit, packs = Infinity): void {
    if (this.bytes <= limit) return;
    const sounding = this.sounding();
    while (this.bytes > limit && packs > 0) {
      let out: Held | null = null, name = "", most = 0;
      for (const [id, h] of this.held) {
        if (id === fresh || this.pinned.has(id) || (h.buffer ? sounding.has(h.buffer) : this.soon.has(id) || stays(id))) continue;
        const cost = (h.bytes * (this.requests - h.used + 1)) / (h.buffer ? 1 : PATIENCE);
        if (cost > most) { most = cost; out = h; name = id; }
      }
      if (!out) return;
      if (out.buffer && (out.bytes <= LONG || stays(name))) { this.become(out, null, close(out.buffer)); this.packed++; packs--; continue; }
      this.bytes -= out.bytes; this.held.delete(name); this.dropped++; if (stays(name)) this.lost++;
    }
  }
}
