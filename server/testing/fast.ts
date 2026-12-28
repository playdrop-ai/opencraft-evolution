/** Time that runs as fast as the machine can, and a door to the room that opens in that time. Import this before anything that brings in @colyseus/sdk. */
import { Cable } from "./cable";
import { Client } from "@colyseus/sdk";
import { matchMaker } from "@colyseus/core";
import type { Connector, RoomLink } from "../../src/net/connect";
import { ROOM_NAME } from "../../src/net/limits";

const real = { setTimeout, setInterval, clearTimeout, clearInterval, setImmediate, now: performance.now.bind(performance), date: Date.now };
/** Milliseconds of the real world, for measuring how long work takes. */
export const realNow = (): number => real.now();

interface Job { at: number; order: number; every: number; run: () => void; off: boolean }

/** Only one can be wound up at a time. Between install() and remove() every timer of this process belongs to it. */
export class FastClock {
  private heap: Job[] = []; private order = 0; private ms = 0;
  private readonly began = real.date();
  get now(): number { return this.ms; }
  get waiting(): number { return this.heap.length; }

  install(): this {
    const set = (every: boolean) => (run: (...a: unknown[]) => void, ms = 0, ...a: unknown[]) => {
      const wait = Math.max(1, Number(ms) || 0), job: Job = { at: this.ms + wait, order: this.order++, every: every ? wait : 0, run: () => run(...a), off: false };
      this.push(job);
      const handle = { job, ref: () => handle, unref: () => handle, hasRef: () => true, refresh: () => handle, [Symbol.toPrimitive]: () => job.order };
      return handle;
    };
    // Whatever was started in real time is also stopped there.
    const clear = (h: unknown) => { const job = (h as { job?: Job } | null)?.job; if (job) job.off = true; else real.clearTimeout(h as NodeJS.Timeout); };
    Object.assign(globalThis, { setTimeout: set(false), setInterval: set(true), clearTimeout: clear, clearInterval: clear });
    performance.now = () => this.ms; Date.now = () => this.began + this.ms;
    return this;
  }
  remove(): void {
    Object.assign(globalThis, { setTimeout: real.setTimeout, setInterval: real.setInterval, clearTimeout: real.clearTimeout, clearInterval: real.clearInterval });
    performance.now = real.now; Date.now = real.date; this.heap = [];
  }
  /** Lets so much time go by, or less when `done` says so. Everything that waits for something gets its turn in between. */
  async run(ms: number, done?: () => boolean): Promise<boolean> {
    const end = this.ms + ms;
    for (await settle(); !done?.(); await settle()) {
      while (this.heap.length && this.heap[0].off) this.pop();
      const next = this.heap[0];
      if (!next || next.at > end) { this.ms = end; return !!done?.(); }
      this.ms = next.at;
      while (this.heap.length && this.heap[0].at <= this.ms) {
        const job = this.pop();
        if (job.off) continue;
        if (job.every) { job.at += job.every; job.order = this.order++; this.push(job); }
        job.run();
      }
    }
    return true;
  }
  private before(a: Job, b: Job): boolean { return a.at < b.at || (a.at === b.at && a.order < b.order); }
  private push(j: Job): void {
    const h = this.heap;
    let i = h.push(j) - 1;
    for (let up; i > 0 && this.before(j, h[(up = (i - 1) >> 1)]); i = up) { h[i] = h[up]; h[up] = j; }
  }
  private pop(): Job {
    const h = this.heap, top = h[0], j = h.pop()!;
    if (!h.length) return top;
    h[0] = j;
    for (let i = 0; ;) {
      let c = 2 * i + 1;
      if (c >= h.length) break;
      if (c + 1 < h.length && this.before(h[c + 1], h[c])) c++;
      if (!this.before(h[c], j)) break;
      h[i] = h[c]; h[c] = j; i = c;
    }
    return top;
  }
}
/** Promises and Node's own queue run dry. */
const settle = (): Promise<void> => new Promise((done) => real.setImmediate(done));

/** The way in for one person, over their own cable. */
export function cableConnector(cable: Cable, name: string, id: string): Connector {
  const client = new Client(`ws://${cable.id}:1`), token = `dev:${name}@${id}`;
  client.auth.token = token;
  const seat = async (ask: () => Promise<object>): Promise<RoomLink> => {
    await new Promise((done) => setTimeout(done, 2 * cable.delay));
    if (cable.broken) throw new Error("offline");
    return await client.consumeSeatReservation(await ask() as never) as unknown as RoomLink;
  };
  return {
    join: (options) => seat(() => matchMaker.joinOrCreate(ROOM_NAME, JSON.parse(JSON.stringify(options)) as object, { token, headers: new Headers(), ip: "127.0.0.1" } as never)),
    reconnect: (ticket) => seat(async () => { const [room, reconnectionToken] = ticket.split(":"); return { ...await matchMaker.reconnect(room, { reconnectionToken }), reconnectionToken }; }),
    who: () => ({ user: id, build: "local" }),
  };
}
