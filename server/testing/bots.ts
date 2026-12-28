/** Real clients without a screen, and the local server they play on. Used by the tests and by hand. */
import { spawn, type ChildProcess } from "node:child_process";
import { connect, createServer, type Server, type Socket } from "node:net";
import { fileURLToPath } from "node:url";
import { NO_INPUT } from "../../src/sim";
import type { Command, PlayerInput } from "../../src/contract";
import { World, WorldClient } from "../../src/world";
import { Together, newCode, type TogetherOptions, type TokenBox } from "../../src/net";
import { localConnector } from "../../src/net/local";
import type { Connector, RoomLink } from "../../src/net/connect";

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
/** Milliseconds one look may count for. On a machine that keeps up a look comes every fifteen or so. */
const LOOK = 30;
/**
 * Lets so much time go by, and counts it like until(): what the machine was late does not count. So whatever runs in this process, a bot or a room, has really
 * had these milliseconds, and "nothing has happened by then" means something on a crowded machine too. On a quiet one it is the time of the clock.
 */
export async function sleep(ms: number): Promise<void> {
  let had = 0, last = performance.now();
  do { await pause(Math.min(15, ms - had)); const now = performance.now(); had += Math.min(now - last, LOOK); last = now; } while (had < ms);
}
/**
 * Looks again and again until it is so. The limit is in time this process really had: on a crowded machine a look comes late, and it is
 * the machine that was late and not the game. On a quiet one these are the milliseconds of the clock.
 */
export async function until(what: string, test: () => boolean, ms = 8000): Promise<void> {
  let had = 0, last = performance.now();
  while (!test()) {
    if (had > ms) throw new Error(`waited too long: ${what}`);
    await pause(15);
    const now = performance.now(); had += Math.min(now - last, LOOK); last = now;
  }
}

/** Milliseconds that went by from now on, counted in the same way: what the machine was late does not count. */
export function stopwatch(): { ms: number; stop(): number } {
  let last = performance.now();
  const timer = setInterval(() => look(), 15), look = () => { const now = performance.now(); watch.ms += Math.min(now - last, LOOK); last = now; };
  const watch = { ms: 0, stop: () => { look(); clearInterval(timer); return watch.ms; } };
  return watch;
}

export interface LocalServer { url: string; pid: number; log: string[]; stop(): Promise<void> }
/** Starts server/dev.mjs, with `port` 0 on any free one, and stops exactly that process again. `flags` go to Node itself. */
export async function startServer(port: number, tuning: Record<string, unknown> = {}, flags: readonly string[] = []): Promise<LocalServer> {
  const child: ChildProcess = spawn(process.execPath, [...flags, fileURLToPath(new URL("../dev.mjs", import.meta.url)), String(port)], { env: { ...process.env, OC_TUNING: JSON.stringify(tuning) }, stdio: ["ignore", "pipe", "pipe"] });
  let ready: string | undefined;
  const log: string[] = [], ended = new Promise<void>((done) => child.once("exit", () => done()));
  child.stdout!.on("data", (d: Buffer) => log.push(...d.toString().split("\n").filter(Boolean)));
  child.stderr!.on("data", (d: Buffer) => log.push(...d.toString().split("\n").filter(Boolean)));
  try { await until("the server to start", () => { if (child.exitCode !== null) throw new Error(`server ended:\n${log.join("\n")}`); return (ready = log.find((l) => l.includes("\"ready\":true"))) !== undefined; }, 40000); } catch (e) { child.kill("SIGTERM"); throw e; }
  return { url: `ws://127.0.0.1:${(JSON.parse(ready!) as { port: number }).port}`, pid: child.pid!, log, stop: async () => { if (child.exitCode === null) { child.kill("SIGTERM"); await Promise.race([ended, pause(4000)]); if (child.exitCode === null) child.kill("SIGKILL"); } } };
}

/** A stretch of network between a client and the server, with delay, that can be cut like a cable. */
export class Line {
  private readonly pairs = new Set<[Socket, Socket]>();
  /** Bytes carried toward the server and back. */
  readonly carried = { up: 0, down: 0 };
  private down = false;
  /** Set to have the line break in the middle of something: once so many bytes went up it stands still, and `after` ms later it is cut for `ms`. */
  breakAt: { up: number; after: number; ms: number } | null = null;
  /** Bytes a second that fit up this line. What still waits for its turn is lost when the line is cut, as it is on a phone. */
  pace = Infinity;
  /** What waits while the line stands still, in the order it came. */
  private held: (() => void)[] | null = null;
  private constructor(private readonly server: Server, readonly url: string) {}
  static async open(to: string, delay = 0): Promise<Line> {
    const port = Number(new URL(to).port);
    let line: Line;
    const server = createServer((a) => {
      if (line.down) { a.destroy(); return; }
      const b = connect(port, "127.0.0.1"), pair: [Socket, Socket] = [a, b];
      line.pairs.add(pair);
      for (const [from, into] of [[a, b], [b, a]]) {
        from.setNoDelay(true);
        if (from === a && line.pace < Infinity) { line.drip(a, b); continue; }
        from.on("data", (d: Uint8Array) => { line.carried[from === a ? "up" : "down"] += d.length; line.snap(); const pass = () => { if (!into.destroyed) into.write(d); }; if (line.held) line.held.push(pass); else if (delay) setTimeout(pass, delay); else pass(); });
        from.on("error", () => undefined);
        from.on("close", () => { line.pairs.delete(pair); setTimeout(() => into.destroy(), delay); });
      }
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    return (line = new Line(server, `ws://127.0.0.1:${(server.address() as { port: number }).port}`));
  }
  /** Passes on no more than fits, fifty times a second or, when the machine is late, all that would have fitted since. Reads no more than that either. */
  private drip(from: Socket, into: Socket): void {
    let owed = 0, last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now(), more = this.pace * (now - last) / 1000;
      last = now; owed = Math.min(owed + more, Math.max(more, this.pace / 10));
      const d = owed >= 1 && !this.held ? from.read(Math.min(Math.floor(owed), from.readableLength)) as Uint8Array | null : null;
      if (!d) return;
      owed -= d.length; this.carried.up += d.length; this.snap();
      if (!into.destroyed) into.write(d);
    }, 20);
    from.on("readable", () => undefined); from.on("error", () => undefined);
    from.on("close", () => { clearInterval(timer); into.destroy(); for (const p of this.pairs) if (p[0] === from) this.pairs.delete(p); });
  }
  private snap(): void {
    const b = this.breakAt;
    if (!b || this.carried.up < b.up) return;
    this.breakAt = null; this.held = [];
    setTimeout(() => { this.held = null; this.cut(b.ms); }, b.after);
  }
  /** No goodbye, and nothing gets through for `ms`. */
  cut(ms: number): void { this.down = true; for (const [a, b] of this.pairs) { a.destroy(); b.destroy(); } setTimeout(() => { this.down = false; }, ms); }
  /** Nothing gets through for `ms`, but nobody hangs up: afterwards everything arrives at once, as after a hole in a mobile network. */
  stall(ms: number): void { const held: (() => void)[] = this.held = []; setTimeout(() => { this.held = null; for (const pass of held) pass(); }, ms); }
  close(): void { for (const [a, b] of this.pairs) { a.destroy(); b.destroy(); } this.server.close(); }
}

/** Counts what a client really puts on the wire. */
export interface Traffic { times: number[]; largest: number }
export const memoryTokens = (): TokenBox => { let v: string | null = null; return { read: () => v, write: (s) => { v = s; }, clear: () => { v = null; } }; };

export class Bot {
  input: PlayerInput = { ...NO_INPUT };
  commands: Command[] = [];
  /** Runs before every tick, for scripted play. */
  plan: ((bot: Bot) => void) | null = null;
  link: RoomLink | null = null;
  readonly statuses: string[] = [];
  /** Milliseconds between two looks at the clock. */
  static every = 8;
  private timer: ReturnType<typeof setInterval> | null = null;
  private last = performance.now();
  private constructor(readonly name: string, readonly play: Together, readonly traffic: Traffic) {
    play.on("status", (s) => this.statuses.push(s));
    this.timer = setInterval(() => this.turn(), Bot.every);
  }
  get sim() { return this.play.sim; }
  get world() { return this.play.world as World; }

  /** With a `connector` of its own a bot takes that way in, and `url` counts for nothing. */
  static async join(url: string, name: string, code: string, more: Partial<TogetherOptions> & { id?: string } = {}): Promise<Bot> {
    const traffic: Traffic = { times: [], largest: 0 }, door = more.connector ?? localConnector(url, name, more.id ?? `${name}-${code}`);
    let bot: Bot | null = null, link: RoomLink | null = null;
    const watch = (l: RoomLink): RoomLink => {
      link = l; if (bot) bot.link = l;
      const count = (bytes: number) => { traffic.times.push(performance.now()); traffic.largest = Math.max(traffic.largest, bytes); };
      const send = l.send.bind(l), sendBytes = l.sendBytes.bind(l);
      l.send = (type, m) => { count(type.length + JSON.stringify(m ?? null).length); send(type, m); };
      l.sendBytes = (type, b) => { count(type.length + b.length); sendBytes(type, b); };
      return l;
    };
    const connector: Connector = { ...door, join: async (o) => watch(await door.join(o)), reconnect: async (t) => watch(await door.reconnect(t)) };
    const play = await Together.open({ code, tokens: memoryTokens(), makeWorld: (seed, edits) => { const w = new World(seed); w.importEdits(edits); return w; }, ...more, connector });
    bot = new Bot(name, play, traffic); bot.link = link;
    return bot;
  }
  static code(): string { return newCode(); }

  /** Real time, as the browser's loop does it: whole ticks for the time that passed, a few at most. */
  private turn(): void {
    const now = performance.now();
    let n = Math.min(8, Math.floor((now - this.last) * 0.06));
    this.last = n === 8 ? now : this.last + n / 0.06;
    const p = this.sim.player;
    const land = this.play.world;
    if (land instanceof WorldClient) land.stream(p.x, p.z, 48); else land.load(p.x, p.z, 2);
    while (n-- > 0) { this.plan?.(this); this.sim.step(this.input, this.commands.splice(0)); this.sim.view(1); }
  }
  hold(change: Partial<PlayerInput>): void { this.input = { ...this.input, ...change }; }
  /** Plays on the world the browser uses, with its streaming, instead of the headless one. */
  static readonly browserWorld = (seed: number, edits: Uint8Array) => new WorldClient(seed, { edits, worker: false });
  /** Most messages sent within any one second. */
  get busiest(): number { const t = this.traffic.times; let most = 0, from = 0; for (let i = 0; i < t.length; i++) { while (t[i] - t[from] >= 1000) from++; most = Math.max(most, i - from + 1); } return most; }
  async leave(): Promise<void> { if (this.timer) clearInterval(this.timer); this.timer = null; await this.play.leave(); }
}
