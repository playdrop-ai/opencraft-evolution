/**
 * Smooth motion for everyone else. Pictures arrive ten times a second and never quite evenly, so others are drawn a
 * fraction of a second in the past, between two pictures that have already arrived.
 */
import { TICK_HZ, ZOMBIE_WINDUP } from "../contract";
import type { ThingState } from "./picture";
import { SNAP_TICKS } from "./limits";
import { clamp, lerp, wrap } from "../sim/num";

/** Room tick to draw at any moment. It runs at normal speed and drifts gently when the line gets better or worse. */
export class Playout {
  /** Tick shown now. */
  at = 0;
  /** Newest tick that arrived. */
  latest = 0;
  private readonly offsets: { at: number; offset: number }[] = [];
  private started = false;

  /** `ms` is any steady clock. */
  heard(tick: number, ms: number): void {
    if (tick < this.latest) return;
    this.latest = tick;
    this.offsets.push({ at: ms, offset: tick - ms * 0.06 });
    while (this.offsets.length > 1 && this.offsets[0].at < ms - 3000) this.offsets.shift();
    if (!this.started) { this.started = true; this.at = this.goal(ms); }
  }
  /** Ticks behind the room: two pictures plus however unevenly they arrive. */
  get delay(): number {
    let lo = Infinity, hi = -Infinity;
    for (const o of this.offsets) { lo = Math.min(lo, o.offset); hi = Math.max(hi, o.offset); }
    return clamp(SNAP_TICKS + 3 + (hi > lo ? hi - lo : 0), SNAP_TICKS + 3, 36);
  }
  /** Best guess of the room's tick at this moment, as far as this end can know it. */
  now(ms: number): number { return ms * 0.06 + this.offsets.reduce((a, o) => Math.max(a, o.offset), -Infinity); }
  private goal(ms: number): number { return this.now(ms) - this.delay; }
  /** Moves on by `ticks` of game time and leans toward where it should be. */
  advance(ticks: number, ms: number): void {
    if (!this.started) return;
    const off = this.goal(ms) - (this.at + ticks);
    if (Math.abs(off) > 45) { this.at = this.goal(ms); return; }
    this.at += ticks + clamp(off * 0.05, -0.12 * ticks, 0.12 * ticks);
  }
  reset(): void { this.offsets.length = 0; this.started = false; this.latest = 0; }
}

/** Room ticks from the moment a zombie's arms go up to its contact. */
const CONTACT = Math.round(ZOMBIE_WINDUP * TICK_HZ);
/**
 * The blow of one zombie. Whoever it hurts feels it as soon as the room says so, and not a playout later. So a blow at this maker runs on the
 * room's own time, from the first picture that shows it, while the body that deals it moves on smoothly in the recent past.
 */
export class Blow {
  /** Tick at which the newest blow began, and whether it is meant for this maker. */
  since = -1; mine = false;
  /** Beginning of the newest one that was shown ahead. It is not shown again when the past gets there. */
  ahead = -1;
  private at = 0;
  private start = 0;

  begins(since: number, mine: boolean, shown = since, snapshot = since): void {
    // A departing target can pass the same swing to another maker.
    // A change after contact may instead be a consequence of the hit.
    if (since < this.since) return;
    if (since === this.since && (this.mine || !mine || snapshot >= since + CONTACT)) return;
    this.since = this.at = since; this.mine = mine; this.start = shown;
    if (mine) this.ahead = since;
  }
  /** When packets bunch up we may still be seeing the run-up at contact.
   * Catch up through the recorded path at most 1.6x, only as far as the
   * lunge. Wait there for the ordinary clock instead of stepping backward. */
  approach(shown: number, latest: number): number {
    if (!this.mine || this.since - this.start <= SNAP_TICKS + 3) return shown;
    const target = Math.min(latest, this.since + CONTACT / 2);
    return Math.max(shown, Math.min(target, shown + (shown - this.start) * 0.6));
  }

  /**
   * Room tick its hands have come to. They wait in the contact until the room has told of that tick, for the line may be late, and stop where
   * they are when their owner is gone. They never go back.
   */
  hands(now: number, latest: number, goneAt: number): number {
    const contact = this.since + CONTACT;
    this.at = Math.max(this.at, Math.min(now, goneAt, latest < contact ? contact : Infinity));
    return this.at;
  }
}

interface Sample { tick: number; s: ThingState }
/** What one thing looked like at each picture that mentioned it. */
export class Track {
  private readonly samples: Sample[] = [];
  /** Room tick after which it is no longer there. */
  goneAt = Infinity;
  get last(): ThingState { return this.samples[this.samples.length - 1].s; }
  get from(): number { return this.samples[0].tick; }

  constructor(tick: number, s: ThingState) { this.samples.push({ tick, s }); }

  add(tick: number, s: ThingState): void {
    const last = this.samples[this.samples.length - 1];
    if (tick <= last.tick) return;
    // Pictures leave out what did not change. A long silence means it stood still until just before this one.
    if (tick - last.tick > SNAP_TICKS + 1) this.samples.push({ tick: tick - SNAP_TICKS, s: last.s });
    this.samples.push({ tick, s });
    if (this.samples.length > 24) this.samples.splice(0, this.samples.length - 24);
    this.goneAt = Infinity;
  }

  /**
   * State at a tick. Past the newest picture it keeps going for a tenth of a second at most, then waits. `latest` is the tick of the newest
   * picture there is. One that does not mention this thing says that it stands still, so then nothing is guessed: whoever comes down from a
   * jump would stay sunk in the ground for as long as they stand there.
   */
  sample(tick: number, out: Shown, latest: number): Shown {
    const list = this.samples;
    let i = list.length - 1;
    while (i > 0 && list[i].tick > tick) i--;
    const a = list[i], b = list[i + 1];
    let from = a.s, to = a.s, t = 0, span = 1;
    if (b) { from = a.s; to = b.s; span = b.tick - a.tick; t = clamp((tick - a.tick) / span, 0, 1); }
    else if (i > 0 && tick > a.tick && latest <= a.tick && a.tick - list[i - 1].tick <= SNAP_TICKS + 1) { from = list[i - 1].s; to = a.s; span = a.tick - list[i - 1].tick; t = 1 + Math.min(6, tick - a.tick) / span; }
    const jump = Math.abs(to.x - from.x) + Math.abs(to.z - from.z) > 6 || Math.abs(to.y - from.y) > 8;
    if (jump) { from = to; t = Math.min(t, 1); }
    const k = 60 / span, now = t >= 1 ? to : from;
    // The room timestamps each swing. Waiting for the next 10 Hz picture
    // can otherwise skip the whole wind-up of a five-tick strike.
    out.state = to.kind === "maker" && to.action === "strike" && to.since <= tick ? to : now;
    out.x = lerp(from.x, to.x, t); out.y = lerp(from.y, to.y, t); out.z = lerp(from.z, to.z, t);
    out.yaw = wrap(from.yaw + wrap(to.yaw - from.yaw) * Math.min(1, t)); out.pitch = lerp(from.pitch, to.pitch, Math.min(1, t));
    out.stride = Math.max(0, lerp(from.stride, to.stride, t)); out.hurt = lerp(from.hurt, to.hurt, Math.min(1, t));
    out.vx = (to.x - from.x) * k; out.vy = (to.y - from.y) * k; out.vz = (to.z - from.z) * k;
    return out;
  }
}
export interface Shown { state: ThingState; x: number; y: number; z: number; yaw: number; pitch: number; stride: number; hurt: number; vx: number; vy: number; vz: number }
export const blank = (s: ThingState): Shown => ({ state: s, x: s.x, y: s.y, z: s.z, yaw: s.yaw, pitch: s.pitch, stride: s.stride, hurt: s.hurt, vx: 0, vy: 0, vz: 0 });
