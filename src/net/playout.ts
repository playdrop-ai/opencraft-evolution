/**
 * Smooth motion for everyone else. Pictures arrive ten times a second and never quite evenly, so others are drawn a
 * fraction of a second in the past, between two pictures that have already arrived.
 */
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
    out.state = now;
    out.x = lerp(from.x, to.x, t); out.y = lerp(from.y, to.y, t); out.z = lerp(from.z, to.z, t);
    out.yaw = wrap(from.yaw + wrap(to.yaw - from.yaw) * Math.min(1, t)); out.pitch = lerp(from.pitch, to.pitch, Math.min(1, t));
    out.stride = Math.max(0, lerp(from.stride, to.stride, t)); out.hurt = lerp(from.hurt, to.hurt, Math.min(1, t));
    out.vx = (to.x - from.x) * k; out.vy = (to.y - from.y) * k; out.vz = (to.z - from.z) * k;
    return out;
  }
}
export interface Shown { state: ThingState; x: number; y: number; z: number; yaw: number; pitch: number; stride: number; hurt: number; vx: number; vy: number; vz: number }
export const blank = (s: ThingState): Shown => ({ state: s, x: s.x, y: s.y, z: s.z, yaw: s.yaw, pitch: s.pitch, stride: s.stride, hurt: s.hurt, vx: 0, vy: 0, vz: 0 });
