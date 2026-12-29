import type { Action, Nav, PressAction } from "./actions";
import { StickTurn } from "./feel";
import { shapeStick } from "./gestures";
import type { RumbleMotor } from "./haptics";

/** What we need from a controller. Both the browser Gamepad and PlayDrop's `sdk.device.gamepad(0)` fit. */
export interface PadState {
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
  readonly id?: string;
  /** Browser controllers only. */
  readonly vibrationActuator?: RumbleMotor | null;
}
export type PadSource = () => PadState | null | undefined;

/** Standalone default. On PlayDrop, pass a source that reads `sdk.device.gamepad(0)` instead. */
export const browserPads: PadSource = () => {
  if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return null;
  for (const pad of navigator.getGamepads()) if (pad?.connected && pad.mapping === "standard") return pad;
  return null;
};

/** Standard mapping index to action. Button 9 (Menu) belongs to the PlayDrop host, so it is added only when standalone. */
const HELD: readonly (readonly [number, Action])[] = [
  [0, "jump"], [1, "crouch"], [6, "place"], [7, "dig"],
];
/** A tap opens the main action. A long press does only the second action. */
export const PAD_DOUBLE: readonly (readonly [number, PressAction, PressAction])[] = [
  [2, "book", "eat"], [3, "pack", "offhand"], [8, "map", "help"], [11, "camera", "rest"],
];
const PRESS: readonly (readonly [number, Action])[] = [
  [4, "slotPrev"], [5, "slotNext"],
  [14, "match"], [15, "goal"], [12, "looks"], [13, "drop"],
];
/** In play, the prompt and input must use the same button, including tap versus hold. */
export const PLAY_BUTTON: Partial<Record<Action, number>> = Object.fromEntries([
  ...HELD, ...PRESS, ...PAD_DOUBLE, [9, "pause"], [10, "sprint"],
].map(([button, action]) => [action, button]));

const MENU: readonly (readonly [number, Nav])[] = [
  [0, "accept"], [1, "back"], [2, "extra"], [3, "send"], [6, "drop"], [4, "tabPrev"], [5, "tabNext"], [12, "up"], [13, "down"], [14, "left"], [15, "right"],
];
const SPRINT_BUTTON = 10;
const TRIGGER_ON = 0.45, TRIGGER_OFF = 0.3;   // a gap, so a half-pressed trigger never chatters
const LONG = 0.4;                             // seconds that make a press a held one
/** Held bumpers walk along the bar, so the far slot is not eight presses away. */
const BUMPERS = [4, 5] as const, BUMP_WAIT = 0.36, BUMP_AGAIN = 0.13;

export interface PadSink {
  press(action: Action, down: boolean): void;
  nav(nav: Nav): void;
  move(x: number, z: number, sprint: boolean): void;
  /** -1..1 rates; the hub multiplies by time and sensitivity. */
  lookRate(x: number, y: number): void;
  /** The right stick on a page, -1..1 up and down. */
  scroll(y: number): void;
  playing(): boolean;
  used(): void;
}

export class PadInput {
  private down: boolean[] = [];
  private held = new Set<Action>();
  private sprint = false;
  private moving = false;
  private navDir: Nav | null = null;
  private navWait = 0;
  private waitForCenter = false;
  /** An invitation can interrupt a walk. A held stick or D-pad must not select an answer. */
  waitForNeutral(): void { this.waitForCenter = true; this.navDir = null; }
  private wasPlaying = true;
  /** Buttons still held from before a menu opened or closed are ignored until released. */
  private stale = new Set<number>();
  private readonly turn = new StickTurn();
  /** Seconds that a double button has been down. NaN once its held action has happened. */
  private readonly since = new Map<number, number>();
  private bumpWait = 0;
  motor: RumbleMotor | null = null;
  connected = false;
  family: "letters" | "shapes" | "swapped" = "letters";

  constructor(private readonly sink: PadSink, public source: PadSource = browserPads, private readonly standaloneMenu = false) {}

  update(dt: number): void {
    const pad = this.source(), was = this.connected;
    this.connected = !!pad;
    this.motor = pad?.vibrationActuator ?? null;
    // Whatever was pushed when it went away counts as let go, the stick that turns the view as well.
    if (!pad) { this.waitForCenter = false; if (was) this.release(); return; }
    this.family = familyOf(pad.id ?? "");
    const playing = this.sink.playing();
    if (playing !== this.wasPlaying) {
      this.wasPlaying = playing;
      this.release();
      this.down.forEach((on, i) => { if (on) this.stale.add(i); });
    }
    const edges: number[] = [];
    // The browser reports physical positions. On Nintendo layouts the printed
    // A/B and X/Y pairs are reversed. Normalize both play and menu navigation.
    pad.buttons.forEach((b, physical) => {
      const i = this.family === "swapped" && physical < 4 ? physical ^ 1 : physical;
      const was = this.down[i] ?? false;
      const analog = i === 6 || i === 7;
      const on = analog ? (b.value > (was ? TRIGGER_OFF : TRIGGER_ON) || (b.pressed && b.value === 0)) : b.pressed;
      if (!on) this.stale.delete(i);
      if (on && !was) { edges.push(i); this.sink.used(); }
      this.down[i] = on;
    });
    const on = (i: number) => (this.down[i] ?? false) && !this.stale.has(i);
    const [lx, ly] = shapeStick(pad.axes[0] ?? 0, pad.axes[1] ?? 0, 0.17);
    const [rx, ry] = shapeStick(pad.axes[2] ?? 0, pad.axes[3] ?? 0, 0.13, 1.7);
    if (lx || ly || rx || ry) this.sink.used();

    if (playing) {
      this.waitForCenter = false;
      for (const [i, action] of HELD) this.hold(action, on(i));
      for (const [i, action] of PRESS) if (edges.includes(i)) this.tap(action);
      for (const [i, short, long] of PAD_DOUBLE) this.double(i, on(i), edges.includes(i), short, long, dt);
      const bump = BUMPERS.find((i) => on(i));
      if (bump === undefined || edges.includes(bump)) this.bumpWait = BUMP_WAIT;
      else if ((this.bumpWait -= dt) <= 0) { this.bumpWait = BUMP_AGAIN; this.tap(bump === 4 ? "slotPrev" : "slotNext"); }
      if (this.standaloneMenu && edges.includes(9)) this.tap("pause");
      // Click once to run, and keep running until the stick returns to rest.
      if (edges.includes(SPRINT_BUTTON)) this.sprint = !this.sprint;
      if (Math.hypot(lx, ly) < 0.4) this.sprint = false;
      this.moving = !!(lx || ly);
      this.sink.move(lx, -ly, this.sprint && ly < -0.3);
      this.sink.lookRate(...this.turn.update(rx, ry, dt));
      return;
    }
    if (ry) this.sink.scroll(ry);
    for (const [i, nav] of MENU) if (edges.includes(i) && i < 12) this.sink.nav(nav);
    if (this.standaloneMenu && edges.includes(9)) this.sink.nav("back");
    if (this.waitForCenter) {
      if (Math.hypot(lx, ly) < 0.3 && !this.down.slice(12, 16).some(Boolean)) this.waitForCenter = false;
      return;
    }
    this.repeatNav(on, lx, ly, dt);
  }

  release(): void {
    for (const a of this.held) this.sink.press(a, false);
    this.held.clear();
    this.sprint = false;
    if (this.moving) this.sink.move(0, 0, false);
    this.moving = false;
    this.turn.clear(); this.since.clear();
    this.sink.lookRate(0, 0);
  }

  private double(i: number, down: boolean, edge: boolean, short: Action, long: Action, dt: number): void {
    if (edge && down) { this.since.set(i, 0); return; }
    const t = this.since.get(i);
    if (t === undefined) return;
    if (!down) { this.since.delete(i); if (t < LONG) this.tap(short); return; }
    if (Number.isNaN(t)) return;
    if (t + dt < LONG) { this.since.set(i, t + dt); return; }
    this.since.set(i, NaN); this.tap(long);
  }

  private hold(action: Action, on: boolean): void {
    if (on === this.held.has(action)) return;
    if (on) this.held.add(action); else this.held.delete(action);
    this.sink.press(action, on);
  }
  private tap(action: Action): void { this.sink.press(action, true); this.sink.press(action, false); }

  /** D-pad or stick, with a pause before it repeats, like holding an arrow key. */
  private repeatNav(on: (i: number) => boolean, lx: number, ly: number, dt: number): void {
    let dir: Nav | null = on(12) ? "up" : on(13) ? "down" : on(14) ? "left" : on(15) ? "right" : null;
    if (!dir && Math.hypot(lx, ly) > 0.55) dir = Math.abs(lx) > Math.abs(ly) ? (lx > 0 ? "right" : "left") : (ly > 0 ? "down" : "up");
    if (dir !== this.navDir) {
      this.navDir = dir; this.navWait = 0.38;
      if (dir) this.sink.nav(dir);
    } else if (dir && (this.navWait -= dt) <= 0) {
      this.navWait = 0.11;
      this.sink.nav(dir);
    }
  }
}

function familyOf(id: string): PadInput["family"] {
  if (/054c|dualshock|dualsense|playstation/i.test(id)) return "shapes";
  if (/057e|nintendo|pro controller/i.test(id)) return "swapped";
  return "letters";
}
