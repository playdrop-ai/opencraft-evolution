/** Turns uneven frames into even ticks. What is left over becomes the blend between the last tick and the next one. */
import { TICK_HZ } from "../contract";

/** After a stall the world runs on at most this many ticks at once, so one slow frame cannot cause the next. */
const MOST = 6;

export class FixedStep {
  private left = 0;
  constructor(private readonly step = 1 / TICK_HZ) {}
  /** Ticks to run for a frame of `dt` seconds. */
  advance(dt: number): number {
    this.left += Math.min(Math.max(0, dt), MOST * this.step);
    const n = Math.floor(this.left / this.step + 1e-9);
    this.left = Math.max(0, this.left - n * this.step);
    return n;
  }
  /** 0..1, how far the picture is past the last tick. */
  get alpha(): number { return Math.min(1, this.left / this.step); }
}
