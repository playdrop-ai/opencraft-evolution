/** One connection's side of the room: what it has sent, what it has already been told, and how much it may still do. */
import type { Client } from "@colyseus/core";
import type { Command, PlayerInput } from "../src/contract";
import { LONGEST_HOLE } from "../src/net/limits";
import type { Hello } from "../src/net/messages";
import { Allowance, Pace, Strikes } from "./guard";
import type { Member } from "./member";

export interface Queued { seq: number; input: PlayerInput; commands: Command[]; seen: number }

/**
 * Ticks a seat may have waiting. After a hole in the line all of them come at once, and with every tick that is thrown away here a block may go that stands on
 * the page. More comes only from a room that is far too short of time, or from a client that sends too much.
 */
export const MOST_WAITING = LONGEST_HOLE;

export class Seat {
  hello: Hello | null = null;
  /** Has its answer to the hello. */
  welcomed = false;
  /** Holds the whole world and takes part. */
  live = false;
  connected = true;
  /** This connection is being ended on purpose, so its place is not held. */
  closing = false;
  hold: { reject(reason: unknown): void } | null = null;
  readonly queue: Queued[] = [];
  /** Highest input tick that arrived, and the last one played. */
  heard = 0; ack = 0;
  silent = 0;
  /** Has played a tick since its hello. */
  begun = false;
  /** Slices of the world still to send, and the revision they stand for. */
  parts: Uint8Array[] = [];
  partRev = 0;
  /** Things this client knows, and which version of each. */
  known = new Map<number, number>();
  packSent = ""; boxSent = ""; profileSent = "";
  /** Three ticks a step is real time; the little extra lets an honest client catch up after a hiccup. After a longer one the clock has the say, see take(). */
  readonly ticks = new Allowance(3.15, 40);
  readonly emotes = new Allowance(1 / 20, 3);
  readonly pings = new Allowance(1 / 30, 3);
  /** Locking, unlocking and sending away: once a second, six at once. */
  readonly doors = new Allowance(1 / 20, 6);
  /** Small signs of what goes on around: six a second, and a handful at once. A storm needs about one. */
  readonly signs = new Allowance(6 / 20, 12);
  readonly strikes = new Strikes();
  /** Goes on over a cut line and into the next page. Otherwise whoever plays too many ticks would only have to cut their own line to begin anew. */
  readonly pace = new Pace();
  /** The same for the ticks that were played: what time has given and the room has not played yet, see take() and rest(). */
  private readonly played = new Pace(MOST_WAITING);
  readonly arrived: number;
  /** When this connection opened, for those that never say hello. */
  opened: number;

  constructor(public client: Client, readonly member: Member, now: number) { this.arrived = this.opened = now; }

  step(): void { this.ticks.step(); this.emotes.step(); this.pings.step(); this.doors.step(); this.signs.step(); this.strikes.step(); }

  /**
   * The client has been told where its maker stands and has not played a tick yet: its page still builds the land, or the line is slow. Its first
   * tick starts from exactly that place, so until then nothing may move the body here, or the two ends begin apart.
   */
  get waits(): boolean { return this.connected && this.welcomed && !this.begun; }

  /** A new connection knows nothing until it says hello. */
  reset(client: Client, now: number): void {
    this.client = client; this.opened = now; this.hello = null; this.welcomed = this.live = this.closing = this.begun = false; this.connected = true; this.hold = null;
    this.parts = []; this.known.clear(); this.packSent = this.boxSent = this.profileSent = "";
    this.queue.length = 0; this.ack = this.heard; this.silent = 0;
  }

  /** Puts a batch in line. Ticks that already came are skipped, ticks beyond the limit are lost, and the client is put right about them. */
  push(first: number, seen: number, ticks: readonly { input: PlayerInput; commands: Command[] }[]): void {
    ticks.forEach((t, i) => {
      const seq = first + i;
      if (seq <= this.heard) return;
      this.heard = seq;
      if (this.queue.length < MOST_WAITING) this.queue.push({ seq, input: t.input, commands: t.commands, seen });
    });
  }
  /**
   * Inputs to play in this step: three, or a few more while catching up. If time went by in which the line or this process stood still, the ticks of that time
   * are made up for at twice the pace. Otherwise the maker would stay seconds behind its page.
   */
  take(): Queued[] {
    const n = this.queue.length, want = n > 12 ? 6 : n > 8 ? 4 : 3, out: Queued[] = [], { left } = this.played;
    while (out.length < want && this.queue.length && (this.ticks.take() || out.length < left)) out.push(this.queue.shift()!);
    this.played.over(out.length);
    if (out.length) { this.ack = out[out.length - 1].seq; this.begun = true; }
    // Lost ticks count as played once nothing older is waiting, or the client would wait for them for ever.
    if (!this.queue.length) this.ack = Math.max(this.ack, this.heard);
    return out;
  }
  /**
   * Everything that still waits, for somebody who goes. It is no more than time gives: what an honest page has sent took it as long to play. Whoever sends
   * a second of ticks in one go and then cuts the line, again and again, gets nothing for it.
   */
  rest(): Queued[] {
    const out = this.queue.splice(0).slice(0, this.played.left);
    this.played.over(out.length); this.ack = this.heard;
    return out;
  }
}
