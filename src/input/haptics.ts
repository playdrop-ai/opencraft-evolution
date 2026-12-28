import type { Device } from "./actions";

/** Small answers for the thumb: a tick from slot to slot, a knock when a hold takes, a thud when a block gives way. */
export type Buzz = "tick" | "press" | "hold" | "place" | "break" | "hurt" | "deny" | Moment;
/** The great moments, each with a pulse of its own: a lamp wakes, the storm takes a flame, a hard landing, a wayspark made. */
export type Moment = "wake" | "lost" | "land" | "spark";

/** The part of PlayDrop's `sdk.haptics` that is used. It also works on iPhone, where browsers have no vibration. */
export interface HostHaptics {
  readonly supported: boolean;
  selection(): void;
  impact(style?: "light" | "medium" | "heavy"): void;
  notification(type: "success" | "warning" | "error"): void;
}
export interface RumbleMotor { playEffect?(type: string, options: { duration: number; strongMagnitude: number; weakMagnitude: number }): Promise<unknown> }

/** `grand` ones cut through whatever is being felt. They are rare, and a tick just before must not swallow them. */
interface Shape { ms: number | number[]; host: (h: HostHaptics) => void; strong: number; weak: number; long: number; gap: number; grand?: boolean }
const SHAPES: Record<Buzz, Shape> = {
  tick: { ms: 6, host: (h) => h.selection(), strong: 0, weak: 0.18, long: 18, gap: 30 },
  press: { ms: 9, host: (h) => h.impact("light"), strong: 0, weak: 0.22, long: 24, gap: 40 },
  hold: { ms: 14, host: (h) => h.impact("light"), strong: 0, weak: 0.25, long: 30, gap: 60 },
  place: { ms: 11, host: (h) => h.impact("light"), strong: 0.12, weak: 0.3, long: 34, gap: 60 },
  break: { ms: 20, host: (h) => h.impact("medium"), strong: 0.35, weak: 0.4, long: 60, gap: 90 },
  hurt: { ms: [34, 40, 46], host: (h) => h.impact("heavy"), strong: 0.8, weak: 0.5, long: 170, gap: 180, grand: true },
  deny: { ms: [10, 40, 10], host: (h) => h.impact("light"), strong: 0, weak: 0.3, long: 45, gap: 250 },
  // Swelling, like the flame that climbs.
  wake: { ms: [18, 70, 30, 60, 70], host: (h) => h.notification("success"), strong: 0.55, weak: 0.75, long: 340, gap: 420, grand: true },
  // Two falling knocks.
  lost: { ms: [55, 90, 25], host: (h) => h.notification("warning"), strong: 0.6, weak: 0.25, long: 240, gap: 320, grand: true },
  land: { ms: 38, host: (h) => h.impact("heavy"), strong: 0.7, weak: 0.2, long: 100, gap: 140, grand: true },
  spark: { ms: [12, 45, 12, 45, 34], host: (h) => h.notification("success"), strong: 0.15, weak: 0.8, long: 260, gap: 320, grand: true },
};

export class Haptics {
  /** The player's choice. */
  on = true;
  /** Less motion was asked for, here or in the system. Then nothing shakes at all. */
  still = false;
  /** Only the thing in the player's hands may shake. A mouse never does. */
  device: Device = "keyboard";
  private host: HostHaptics | null = null;
  private motor: () => RumbleMotor | null = () => null;
  private last = -1e9; private lastGap = 0;

  constructor(private readonly nav: { vibrate?(p: number | number[]): boolean; readonly userActivation?: { readonly hasBeenActive: boolean } } | null = typeof navigator === "undefined" ? null : navigator, private readonly now: () => number = () => performance.now()) {}

  /** On PlayDrop pass `sdk.haptics`. Without a host the browser's own vibration is used where it has one. */
  use(host: HostHaptics | null | undefined): void { this.host = host ?? null; }
  /** The controller that is being read. Only a browser controller has a motor; PlayDrop's snapshot has none. */
  rumble(motor: () => RumbleMotor | null): void { this.motor = motor; }

  play(kind: Buzz): void {
    if (!this.on || this.still || this.device === "keyboard") return;
    const shape = SHAPES[kind], now = this.now();
    // One at a time: a weak tick must not cut off a knock, and digging fast must not turn into one long hum.
    if (now - this.last < (shape.grand ? 0 : Math.max(this.lastGap, shape.gap))) return;
    this.last = now; this.lastGap = shape.gap;
    try {
      if (this.device === "pad") { void this.motor()?.playEffect?.("dual-rumble", { duration: shape.long, strongMagnitude: shape.strong, weakMagnitude: shape.weak })?.catch(() => {}); return; }
      if (this.host?.supported) shape.host(this.host); else if (this.nav?.userActivation?.hasBeenActive !== false) this.nav?.vibrate?.(shape.ms);   // before the first touch a browser only complains
    } catch { /* a shake that fails is no reason to stop playing */ }
  }
}
/** One pair of hands, one motor. The hub names the device; the HUD and the fingers ask for the answers. */
export const haptics = new Haptics();
