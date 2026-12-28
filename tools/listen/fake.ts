/** Enough of a browser to run the director without sound: it counts nodes and refuses every number a browser would refuse. */
import { pack } from "../../src/audio/pack";
import { render } from "../../src/audio/render";

export class Param {
  value: number; constructor(v = 0, private readonly name = "") { this.value = v; }
  private ok(...n: number[]): void { for (const v of n) if (!Number.isFinite(v)) throw new Error(`${this.name} got ${v}`); }
  setValueAtTime(v: number, t: number): this { this.ok(v, t); this.value = v; return this; }
  linearRampToValueAtTime(v: number, t: number): this { this.ok(v, t); this.value = v; return this; }
  setTargetAtTime(v: number, t: number, c: number): this { this.ok(v, t, c); if (c < 0) throw new Error("negative time"); this.value = v; return this; }
  cancelScheduledValues(t: number): this { this.ok(t); return this; }
}
export class Node { outs = new Set<Node>(); constructor(readonly context: Fake) {} connect(n: Node): Node { this.outs.add(n); return n; } disconnect(): void { this.outs.clear(); } }
export class Source extends Node {
  buffer: FakeBuffer | null = null; loop = false; playbackRate = new Param(1, "speed"); onended: (() => void) | null = null; from = Infinity; until = Infinity;
  skipped = 0;
  start(t = 0, offset = 0): void { if (!Number.isFinite(t) || !(offset >= 0)) throw new Error("bad start"); this.from = t; this.skipped = offset; this.until = this.loop ? Infinity : t + Math.max(0, this.buffer!.duration - offset) / this.playbackRate.value; this.context.sources.add(this); }
  stop(t = 0): void { if (this.from === Infinity) throw new Error("not started"); this.until = Math.min(this.until, Math.max(t, this.context.currentTime)); }
}
/** A context whose clock only moves when it is told to. Suspended, it stands still, as a real one does. */
export class Fake {
  currentTime = 0; sampleRate = 48000; state = "running"; destination = new Node(this); sources = new Set<Source>(); nodes = 0; most = 0;
  /** What `resume` does: a phone may refuse it until the next touch. */
  willing = true; onstatechange: (() => void) | null = null;
  private make<T extends object>(extra: T): Node & T { this.nodes++; return Object.assign(new Node(this), extra); }
  createGain() { return this.make({ gain: new Param(1, "gain") }); } createBiquadFilter() { return this.make({ type: "", frequency: new Param(350, "cutoff"), Q: new Param(1, "q") }); }
  createStereoPanner() { return this.make({ pan: new Param(0, "pan") }); } createConvolver() { return this.make({ normalize: true, buffer: null }); } createWaveShaper() { return this.make({ curve: null }); } createDelay() { return this.make({ delayTime: new Param(0, "delay") }); }
  createDynamicsCompressor() { return this.make({ threshold: new Param(), knee: new Param(), ratio: new Param(), attack: new Param(), release: new Param() }); }
  createBufferSource() { return new Source(this); }
  async resume(): Promise<void> { await null; if (!this.willing) throw new Error("not without a gesture"); this.become("running"); }
  async suspend(): Promise<void> { await null; this.become("suspended"); }
  async close(): Promise<void> { this.become("closed"); }
  /** Also from outside: a call on a phone stops the sound without asking anybody. */
  become(state: string): void { if (state === this.state) return; this.state = state; this.onstatechange?.(); }
  run(dt: number): void { if (this.state !== "running") return; this.currentTime += dt; this.most = Math.max(this.most, this.sources.size); for (const s of this.sources) if (s.until <= this.currentTime) { this.sources.delete(s); s.onended?.(); } }
}
export class FakeBuffer {
  readonly length: number; readonly numberOfChannels: number; readonly sampleRate: number; private readonly data: Float32Array[] = [];
  constructor(o: { length: number; numberOfChannels: number; sampleRate: number }) { this.length = o.length; this.numberOfChannels = o.numberOfChannels; this.sampleRate = o.sampleRate; }
  get duration(): number { return this.length / this.sampleRate; }
  getChannelData(c: number): Float32Array { return (this.data[c] ??= new Float32Array(this.length)); }
  copyToChannel(from: Float32Array, c: number): void { this.getChannelData(c).set(from); }
}
type Answer = { data: { id: string; clip: unknown } };
const made = new Map<string, ReturnType<typeof pack>>();
/** What the worker sends for a clip. Made once, because the same id always sounds the same. */
/** The kept one is lent out as a copy, because the bank empties what it has opened. */
const post = (id: string): ReturnType<typeof pack> | null => { const p = answer(id); return p && { ...p, channels: p.channels.map((c) => c.slice()) }; };
export const answer = (id: string): ReturnType<typeof pack> | null => { let p = made.get(id) ?? null; if (!p) { const c = render(id); if (c) made.set(id, (p = pack(c))); } return p; };
/** A worker that answers at once, but like a real one never inside the call. */
export class QuickWorker { onmessage: ((e: Answer) => void) | null = null; onerror = null; async postMessage(id: string): Promise<void> { await null; this.onmessage?.({ data: { id, clip: post(id) } }); } terminate(): void { this.onmessage = null; } }
/** A worker on a clock that we turn. It makes one clip after another and takes as long as `cost` says, in seconds. */
export class SlowWorker {
  static now = 0; static cost: (id: string) => number = () => 0; static busy = 0; static readonly all = new Set<SlowWorker>();
  onmessage: ((e: Answer) => void) | null = null; onerror = null; private readonly queue: string[] = []; private free = 0;
  constructor() { SlowWorker.all.add(this); }
  postMessage(id: string): void { this.free = Math.max(this.free, SlowWorker.now); this.queue.push(id); }
  terminate(): void { this.onmessage = null; SlowWorker.all.delete(this); }
  static run(to: number): void {
    for (const w of SlowWorker.all) while (w.queue.length && w.free + SlowWorker.cost(w.queue[0]) <= to) { const id = w.queue.shift()!, c = SlowWorker.cost(id); w.free += c; SlowWorker.busy += c; SlowWorker.now = w.free; w.onmessage?.({ data: { id, clip: post(id) } }); }
    SlowWorker.now = to;
  }
}
