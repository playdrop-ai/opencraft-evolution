/** Quality tiers, output caps, frame pacing and dynamic resolution. Pure code: no three.js, no DOM reads except `isMobile`. */
import type { Tier } from "../../contract";
import type { QualityProfile } from "../types";

const DESKTOP = { mobile: false, maxWidth: 1920, maxHeight: 1080, minScale: 0.7, fpsCap: 60 };
const PHONE = { mobile: true, maxWidth: 1280, maxHeight: 720, minScale: 0.7, fpsCap: 30 };

const PROFILES: Record<"desktop" | "phone", Record<Tier, QualityProfile>> = {
  desktop: {
    low: { ...DESKTOP, tier: "low", viewDistance: 96, shadowMapSize: 1024, shadowDistance: 36, msaa: 1, post: false, reliefDistance: 9, maxParticles: 256 },
    medium: { ...DESKTOP, tier: "medium", viewDistance: 128, shadowMapSize: 2048, shadowDistance: 38, msaa: 1, post: true, reliefDistance: 15, maxParticles: 512 },
    high: { ...DESKTOP, tier: "high", viewDistance: 144, shadowMapSize: 2048, shadowDistance: 38, msaa: 1, post: true, reliefDistance: 22, maxParticles: 768 },
  },
  // Measured looking sixteen ways from three places in the spruce woods of Snowy Peaks, creatures included: a phone may draw
  // 350k triangles, and Real, with its grass and needles, reaches that at 66 blocks. The sun map draws the near land once
  // more, so its radius counts as well.
  phone: {
    low: { ...PHONE, tier: "low", viewDistance: 56, shadowMapSize: 0, shadowDistance: 0, msaa: 1, post: false, reliefDistance: 0, maxParticles: 96 },
    medium: { ...PHONE, tier: "medium", viewDistance: 64, shadowMapSize: 1024, shadowDistance: 24, msaa: 1, post: false, reliefDistance: 6, maxParticles: 160 },
    high: { ...PHONE, tier: "high", viewDistance: 65, shadowMapSize: 1024, shadowDistance: 24, msaa: 1, post: true, reliefDistance: 9, maxParticles: 224 },
  },
};

export const profileFor = (tier: Tier, mobile: boolean): QualityProfile => ({ ...PROFILES[mobile ? "phone" : "desktop"][tier] });

/** Dense photo maps only pay for themselves on large desktop canvases. */
export function largeMaps(q: QualityProfile, canvas: { width: number; height: number }): boolean {
  return !q.mobile && q.tier === "high" && Math.max(canvas.width, canvas.height) > 1440;
}

export function isMobile(): boolean {
  return typeof window !== "undefined"
    && (window.matchMedia?.("(pointer: coarse)").matches === true || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent));
}

/**
 * Pixels for the canvas. The cap applies to the long and the short side separately, so a tall phone never exceeds
 * 1280 on its long side. Always computed from the real CSS size: after an app resume some web views report a
 * pixel ratio for a canvas that has no size yet.
 */
export function outputSize(cssWidth: number, cssHeight: number, pixelRatio: number, q: QualityProfile): { width: number; height: number } {
  const w = Math.max(1, cssWidth * pixelRatio), h = Math.max(1, cssHeight * pixelRatio);
  const fit = Math.min(1, q.maxWidth / Math.max(w, h), q.maxHeight / Math.min(w, h));
  return { width: Math.max(1, Math.round(w * fit)), height: Math.max(1, Math.round(h * fit)) };
}

/** Holds the frame cap without drifting against the display's refresh, and measures that refresh on the way. */
export class FramePacer {
  /** Milliseconds between two refreshes of the screen, or of a browser that saves power. 0 until it is known. */
  tick = 0;
  private next = 0; private last = 0; private at = 0;
  private readonly gaps: number[] = [];
  constructor(public fps: number) {}
  /** Call with every animation callback of the page, also those that draw nothing. */
  due(now: number): boolean {
    this.watch(now - this.last); this.last = now;
    const step = 1000 / this.fps;
    if (now < this.next - step * 0.2) return false;
    // After a long stall start again from now, instead of rushing to catch up.
    this.next = now - this.next > step * 2 ? now + step : this.next + step;
    return true;
  }
  /** Busy frames skip refreshes, so the shorter gaps of the last second or two tell how often the screen really comes round. */
  private watch(gap: number): void {
    if (gap < 2 || gap > 60) return;
    this.gaps[this.at++ % 90] = gap;
    if (this.at % 30 === 0) this.tick = [...this.gaps].sort((a, b) => a - b)[Math.floor(this.gaps.length / 10)];
  }
}

/** Mean time between pictures, in slots of the cap. Above the first the device cannot keep up, below the second it does. */
const SLOW = 1.15, STEADY = 1.035;
/** Three full windows with a busy graphics queue justify a half step, never a change of tier. */
const TIGHT = 0.98, LATE = 1.02, WINDOWS = 3;
/** One hitch counts as at most this many slots, so a single stall never looks like a slow scene. */
const HITCH = 2.5;
/** Share of a slot that the picture takes. Under the first a late frame has another cause, and fewer pixels would not help. */
const LOADED = 0.7, ROOM_FOR_PIXELS = 0.85, ROOM_FOR_TIER = 0.55;

/**
 * Steps the render scale down when frames cannot keep up and back up after a calm spell. Coarse steps, so targets are
 * rebuilt rarely. A step up that fails straight away doubles the wait before the next try.
 *
 * It judges the mean gap over a window and never single gaps: on a screen of 90 or 144 Hz the pacer itself has to
 * alternate short and long ones to reach 60. And it asks how long a picture really takes (`spent`), because a screen
 * that comes round only 30 or 48 times a second looks the same as a slow device from the gaps alone.
 */
export class DynamicResolution {
  scale = 1;
  enabled = true;
  /** Slow windows in a row while already at the lowest scale. A few of them call for a lower tier. */
  starved = 0;
  /** Seconds in a row at full scale with more than a third of every slot left over. */
  room = 0;
  private severe = 0; private tight = 0;
  private sum = 0; private frames = 0; private calm = 0; private wait = 8; private sinceUp = Infinity;
  private work: number[] = [];
  constructor(private min: number, private targetMs: number) {}

  configure(min: number, targetMs: number): void { this.min = min; this.targetMs = targetMs; this.scale = Math.max(this.scale, min); this.fresh(); }
  /** Forget the running window, for example after a loading hitch. */
  settle(): void { this.severe = this.sum = this.frames = this.tight = 0; }
  /** Another scene is on screen: what a picture took before says nothing any more. */
  fresh(): void { this.settle(); this.work.length = 0; this.room = this.starved = 0; }

  /** Feed milliseconds from the start of a picture until the graphics card is done with it, now and then. */
  spent(ms: number): void { this.work.push(ms); if (this.work.length > 5) this.work.shift(); }
  /** Middle of the last few of them, or null while too few are known. */
  get busy(): number | null { return this.work.length < 3 ? null : [...this.work].sort((a, b) => a - b)[this.work.length >> 1]; }

  /** Feed the time between two presented frames and the refresh of the screen, if known. Returns true when `scale` changed. */
  sample(ms: number, tick = 0): boolean {
    if (!this.enabled || !Number.isFinite(ms) || ms <= 0) { this.settle(); return false; }
    // One long pause says little. Five consecutive frames below 10 fps call for a quick
    // step down, even when GPU timers are unavailable or the main thread is the bottleneck.
    this.severe = ms >= Math.max(100, this.targetMs * 3) ? this.severe + 1 : 0;
    const struggling = this.severe >= 5;
    if (ms > 250 && !struggling) { this.sum = this.frames = this.tight = 0; return false; }
    this.sinceUp += Math.min(ms, 250) / 1000;
    const { targetMs, busy } = this;
    // The screen is the slow one when a picture would fit well inside one of its refreshes.
    const slot = tick > targetMs * 1.05 && busy !== null && busy < tick * 0.75 ? tick : targetMs;
    this.sum += Math.min(HITCH, ms / slot);
    if (++this.frames < 45 && !struggling) return false;
    const pace = this.sum / this.frames, seconds = (this.sum * slot) / 1000, slow = struggling || (pace > SLOW && (busy === null || busy > targetMs * LOADED));
    this.frames = this.sum = this.severe = 0;
    this.tight = !slow && pace >= LATE && busy !== null && busy >= slot * TIGHT && this.scale > this.min ? this.tight + 1 : 0;
    this.starved = slow && this.scale <= this.min ? this.starved + 1 : 0;
    this.room = pace < STEADY && this.scale >= 1 && busy !== null && busy < slot * ROOM_FOR_TIER ? this.room + seconds : 0;
    if ((slow || this.tight >= WINDOWS) && this.scale > this.min) {
      this.tight = 0;
      if (this.sinceUp < 4) this.wait = Math.min(64, this.wait * 2);
      this.scale = Math.max(this.min, Math.round(this.scale * 100 - (slow ? 10 : 5)) / 100);
      this.calm = 0;
      return true;
    }
    this.calm = !this.tight && pace < STEADY ? this.calm + seconds : 0;
    if (this.calm >= this.wait && this.scale < 1 && (busy === null || busy < slot * ROOM_FOR_PIXELS)) {
      this.scale = Math.min(1, Math.round((this.scale + 0.1) * 100) / 100);
      this.calm = 0; this.sinceUp = 0;
      return true;
    }
    return false;
  }
}

const TIERS: readonly Tier[] = ["low", "medium", "high"];
/** Seconds of spare time before a better tier is tried, and how long it has to hold to count as the right one. */
const PATIENCE = 30, LASTS = 120;

/**
 * Picks the tier for "auto". Down when even the lowest resolution is too slow. Up again only when the device has shown
 * spare time at full resolution for half a minute, one step at a time, and never above the tier it started with. A step
 * up is on trial at first: if the picture then falls behind, it is taken back at once and the next try waits longer.
 * Only such a try costs patience. A slow spell that comes by itself says nothing about the time after it, and used to
 * hold quality back for minutes: two steps down in a row had already made it two minutes for every step up.
 */
export class TierKeeper {
  private patience = PATIENCE; private trial = 0; private held = Infinity;
  reset(): void { this.patience = PATIENCE; this.trial = 0; this.held = Infinity; }

  /** Call after every `sample`, with the milliseconds since the last picture. Returns the tier to change to, or null. */
  next(tier: Tier, top: Tier, r: DynamicResolution, ms: number): Tier | null {
    const at = TIERS.indexOf(tier), failed = this.trial > 0 && (r.scale < 1 || r.starved > 0);
    this.trial = Math.max(0, this.trial - ms / 1000); this.held += ms / 1000;
    if (at > 0 && (failed || r.starved >= 4)) {
      // A better tier that did not last was too much as well, only more slowly: a device that gets warm, for example.
      this.patience = this.held < LASTS ? Math.min(900, this.patience * 3) : PATIENCE;
      this.trial = 0; this.held = Infinity;
      if (failed) r.scale = 1;             // the tier below ran at full scale a moment ago
      r.fresh();
      return TIERS[at - 1];
    }
    if (at < TIERS.indexOf(top) && r.room >= this.patience) { this.trial = 15; this.held = 0; r.fresh(); return TIERS[at + 1]; }
    return null;
  }
}
