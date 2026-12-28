/**
 * Rooms, lines and players on a clock of their own, for tests in which the outcome hangs on time: each run is the same run, on any machine and beside
 * any other work. Import this before anything that brings in @colyseus/sdk.
 */
import { Cable } from "./cable";
import { FastClock, cableConnector } from "./fast";
import { MemoryStore } from "../store/memory";
import type { WorldStore } from "../store/types";
import type { Tuning } from "../tuning";
import { Bot } from "./bots";
import { openHost, type Host } from "./host";

export class FastRooms {
  private people = 0;
  readonly bots: Bot[] = []; readonly cables: Cable[] = [];
  private constructor(readonly clock: FastClock, readonly host: Host) {}
  /** From here to close() every timer of this process belongs to the clock. */
  static async open(store: () => Promise<WorldStore> = async () => new MemoryStore(), tuning: Partial<Tuning> = {}): Promise<FastRooms> {
    const host = await openHost(0, store, tuning);
    return new FastRooms(new FastClock().install(), host);
  }
  readonly sleep = async (ms: number): Promise<void> => { await this.clock.run(ms); };
  readonly until = async (what: string, test: () => boolean, ms = 8000): Promise<void> => { if (!await this.clock.run(ms, test)) throw new Error(`waited too long: ${what}`); };
  /** Lets time go by until a promise is done. */
  async wait<T>(p: Promise<T>): Promise<T> {
    let done = false; void p.catch(() => undefined).finally(() => { done = true; });
    await this.until("a promise", () => done, 60_000);
    return p;
  }
  /** Somebody comes in over a line of their own with so much delay each way. Each is a new person, so that nobody runs into the number of worlds one may have. */
  async join(name: string, code: string, delay: number, more: Parameters<typeof Bot.join>[3] = {}): Promise<Bot> {
    const line = new Cable((raw, request) => this.host.accept(raw, request), delay); this.cables.push(line);
    const b = await this.wait(Bot.join("", name, code, { connector: cableConnector(line, name, `${name.toLowerCase()}-${++this.people}`), ...more })); this.bots.push(b);
    return b;
  }
  /** Everybody goes home. For after each test. */
  async clear(): Promise<void> {
    for (const b of this.bots.splice(0)) await this.wait(b.leave());
    await this.clock.run(1000);
    for (const c of this.cables.splice(0)) c.close();
  }
  /** Gives the timers back. Returns whatever the rooms could not handle, which should be nothing. */
  async close(): Promise<string[]> {
    this.clock.remove(); await this.host.stop();
    return this.host.log.filter((l) => /\[world\] (warn|error)|exception|rejection/i.test(l));
  }
}
