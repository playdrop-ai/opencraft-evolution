/**
 * A line between a client and the room without a network: it has a delay, can stand still and can be cut, and counts what it carries. Colyseus
 * and its client are the real ones on both ends. @colyseus/sdk looks for a WebSocket once, when it is loaded, so this has to be loaded before it.
 */
import { EventEmitter } from "node:events";

/** What the transport of Colyseus knows of a connection. */
type Accept = (raw: unknown, request: unknown) => unknown;
/** One friend's way to the room, with a delay, that can stand still or be cut. Counts what it carries. */
export class Cable {
  private static readonly byId = new Map<string, Cable>();
  private static next = 1;
  readonly id = `cable${Cable.next++}`;
  readonly up = new Meter(); readonly down = new Meter();
  private downUntil = -1; private stillUntil = -1;
  private readonly live = new Set<Wire>();
  constructor(readonly accept: Accept, readonly delay: number) { Cable.byId.set(this.id, this); }
  static of(url: string): Cable | undefined { return Cable.byId.get(new URL(url).hostname); }
  get broken(): boolean { return performance.now() < this.downUntil; }
  /** When something sent now gets there. */
  arrives(): number { return Math.max(performance.now(), this.stillUntil) + this.delay; }
  /** No goodbye, and nobody gets through for `ms`. */
  cut(ms: number): void { this.downUntil = performance.now() + ms; for (const w of [...this.live]) w.snap(); }
  /** Nothing arrives for `ms`, then all of it at once. */
  stall(ms: number): void { this.stillUntil = performance.now() + ms; }
  /** The line is dead for `ms`, and neither end is told: nothing arrives, and nobody new gets through. What was sent into it arrives afterwards. */
  die(ms: number): void { this.downUntil = performance.now() + ms; this.stall(ms); }
  hold(w: Wire): void { this.live.add(w); }
  drop(w: Wire): void { this.live.delete(w); }
  close(): void { for (const w of [...this.live]) w.snap(); Cable.byId.delete(this.id); }
}
/** Messages and bytes, by the second and by the minute. */
export class Meter {
  messages = 0; bytes = 0; largest = 0; busiest = 0; most = 0;
  private times: { at: number; n: number }[] = []; private second = 0;
  count(n: number): void {
    const at = performance.now();
    this.messages++; this.bytes += n; this.largest = Math.max(this.largest, n);
    this.times.push({ at, n }); this.second += n;
    while (at - this.times[0].at >= 1000) this.second -= this.times.shift()!.n;
    this.busiest = Math.max(this.busiest, this.times.length); this.most = Math.max(this.most, this.second);
  }
  /** What there was since the last look. */
  read(): { messages: number; bytes: number; largest: number; busiest: number; most: number } {
    const { messages, bytes, largest, busiest, most } = this;
    this.messages = this.bytes = this.largest = this.busiest = this.most = 0;
    return { messages, bytes, largest, busiest, most };
  }
}

const CONNECTING = 0, OPEN = 1, CLOSED = 3;
/** The room's end, with as much of the "ws" package as Colyseus and the room use. */
class FarEnd extends EventEmitter {
  readyState: number = OPEN; bufferedAmount = 0; pingCount = 0;
  constructor(private readonly wire: Wire) { super(); }
  send(data: Uint8Array | string, options?: unknown, done?: () => void): void {
    if (typeof options === "function") (done = options as () => void);
    if (this.readyState === OPEN) this.wire.toClient(typeof data === "string" ? new TextEncoder().encode(data) : Uint8Array.from(data));
    if (done) setTimeout(done, 1);
  }
  close(code = 1005, reason = ""): void { this.wire.end(code, String(reason), "room"); }
  terminate(): void { this.wire.snap(); }
  ping(): void { /* nobody measures this line */ }
}
/** The client's end, with as much of a browser's WebSocket as @colyseus/sdk uses. */
class Wire {
  static readonly CONNECTING = CONNECTING; static readonly OPEN = OPEN; static readonly CLOSED = CLOSED;
  readyState: number = CONNECTING; binaryType = "arraybuffer"; bufferedAmount = 0;
  onopen: ((e: unknown) => void) | null = null; onmessage: ((e: unknown) => void) | null = null; onclose: ((e: unknown) => void) | null = null; onerror: ((e: unknown) => void) | null = null;
  private readonly cable: Cable; private readonly far = new FarEnd(this);
  constructor(url: string) {
    const cable = Cable.of(url);
    if (!cable) throw new Error(`no cable leads to ${url}`);
    this.cable = cable;
    cable.hold(this);
    setTimeout(() => {
      if (this.readyState !== CONNECTING) return;
      if (cable.broken) { this.snap(); return; }
      const { pathname, search } = new URL(url);
      this.readyState = OPEN;
      this.onopen?.({});
      void cable.accept(this.far, { url: pathname + search, headers: {}, socket: { remoteAddress: "127.0.0.1" } });
    }, 2 * cable.delay);
  }
  send(data: Uint8Array | ArrayBuffer): void {
    if (this.readyState !== OPEN) return;
    const copy = Buffer.from(Uint8Array.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data));
    this.cable.up.count(copy.length);
    this.later(() => { if (this.far.readyState === OPEN) this.far.emit("message", copy, true); });
  }
  toClient(data: Uint8Array): void {
    this.cable.down.count(data.length); this.far.bufferedAmount += data.length;
    this.later(() => { this.far.bufferedAmount -= data.length; if (this.readyState === OPEN) this.onmessage?.({ data: data.buffer }); });
  }
  private later(run: () => void): void { setTimeout(run, this.cable.arrives() - performance.now()); }
  close(code = 1005, reason = ""): void { this.end(code, reason, "client"); }
  /** Whoever hangs up knows it at once, the other end when the word gets there, after everything that was sent before. */
  end(code: number, reason: string, by: "room" | "client"): void {
    const client = () => { if (this.readyState === CLOSED) return; this.readyState = CLOSED; this.onclose?.({ code, reason }); };
    const room = () => { if (this.far.readyState === CLOSED) return; this.far.readyState = CLOSED; this.far.emit("close", code, Buffer.from(reason)); };
    this.cable.drop(this);
    if (by === "room") { room(); this.later(client); } else { client(); this.later(room); }
  }
  /** The cable is cut: both ends lose the other without a word. */
  snap(): void {
    this.cable.drop(this);
    const opened = this.readyState === OPEN;
    if (this.far.readyState === OPEN) { this.far.readyState = CLOSED; if (opened) this.far.emit("close", 1006, Buffer.alloc(0)); }
    if (this.readyState !== CLOSED) { this.readyState = CLOSED; if (!opened) this.onerror?.({ message: "offline" }); this.onclose?.({ code: 1006, reason: "" }); }
  }
}
/** Real addresses still get a real connection. */
const Real = globalThis.WebSocket;
globalThis.WebSocket = new Proxy(Real, { construct: (T, args: [string, unknown]) => (Cable.of(args[0]) ? new Wire(args[0]) : Reflect.construct(T, args)) as object });
