import type { PlayerInput } from "../contract";
import { HELD_ACTIONS, STYLE_ACTION, type Action, type Device, type HubEvent, type Nav, type OneShot, type PressAction } from "./actions";
import { Bindings, type SavedKeys } from "./bindings";
import { NEAR_MISS, helpAim, landStrike, pickAim, stepAhead, type AimBody, type AimSpot, type HeightAt } from "./feel";
import { toward, type Touched, type Under } from "./finger";
import { browserPads, PadInput, type PadSource } from "./gamepad";
import { fullKeys } from "./fullscreen";
import { haptics } from "./haptics";
import { KeyboardMouse } from "./keyboard-mouse";
import { promptFor } from "./prompts";
import { scrollPage } from "./scroll";
import { TouchInput, type Grasp, type TouchLayer } from "./touch";

export interface HubOptions {
  /** Element that receives mouse play, normally the game canvas. */
  surface: HTMLElement;
  win?: Window;
  /** On PlayDrop pass `() => sdk.device.gamepad(0)`. The SDK forbids reading navigator.getGamepads directly. */
  pads?: PadSource;
  /** True when no host owns Escape and the controller Menu button. */
  standalone?: boolean;
  keys?: SavedKeys | null;
  now?: () => number;
}
export interface LookFeel {
  /** 1 is the default for every device. */
  mouse: number; touch: number; stick: number;
  invertY: boolean;
  leftHanded: boolean;
  /** Press once to keep running, instead of holding. */
  sprintToggle: boolean;
  /** Thumbs and sticks slow down on creatures and lean toward them a little. The mouse is never touched. */
  aimHelp: boolean;
  /** Thumbs and sticks hop up single steps by themselves. */
  autoHop: boolean;
}
/** What the game knows around the player. Without it the hub still works, only with less help. */
export interface Surroundings {
  eye: { x: number; y: number; z: number };
  /** Null while swimming, flying, crouching or in the air. */
  feet: { x: number; y: number; z: number; vx?: number; vz?: number } | null;
  bodies: Iterable<AimBody>;
  /** Direct melee contact can see a shoulder even when the centre is behind cover. */
  foe?: boolean;
  visible?(body: AimBody): boolean;
  reach: number;
  height: HeightAt;
  /** What lies under a spot of the glass, in CSS pixels. Without it a held finger digs where the marks are. */
  under?(x: number, y: number): Under;
  /** What is in hand is meant to be set down, and whether a tap on a block does something there. */
  sets?: boolean; taps?(at: { x: number; y: number; z: number }): boolean;
}
export type HubMode = "play" | "menu";

const PITCH_LIMIT = Math.PI / 2 - 0.01;
const MOUSE_RAD = 0.0023, TOUCH_RAD = 0.0062, STICK_RAD = 2.8, KEY_LOOK_RAD = 1.9;
/** Up and down needs less than round and round, and too much of it makes a thumb lose the horizon. */
const TOUCH_TILT = 0.8, STICK_TILT = 0.68;
/** A tap must outlast the sim tick that reads it, so it stays down for this many samples. */
const TAP_TICKS = 2;
/** A strike waits this long for the arm to be ready again, so a hurried tap is not lost. */
const STRIKE_TICKS = 8;
/** Seconds the view takes to a block under a finger: a short way and a long one. Soft at both ends. */
const TURN_SHORT = 0.16, TURN_LONG = 0.24;
/** A tap is quicker than that. So many wait for their turn when a hurried thumb goes ahead of the view. */
const TAP_TURN = 0.6, WAITING = 3;
/** Two presses within this many milliseconds are one double press: forward runs, jump flies. */
const DOUBLE = 300;
/** While a foe is this near and ahead, a held thumb strikes. Then the view belongs to the player alone. */
const FOE_NEAR = 6;

/**
 * One source of player intent. Devices only write here; the simulation reads one PlayerInput per tick and can
 * never tell which device made it. Angles follow three.js: yaw 0 looks toward -Z and grows to the left.
 */
export class InputHub {
  readonly keys: Bindings;
  readonly pad: PadInput;
  readonly mouse: KeyboardMouse;
  touch: TouchInput | null = null;
  feel: LookFeel = { mouse: 1, touch: 1, stick: 1, invertY: false, leftHanded: false, sprintToggle: false, aimHelp: true, autoHop: true };
  yaw = 0; pitch = 0; slot = 0;
  device: Device;
  /** Set to "dig" while a creature is in front, so a quick tap strikes instead of placing. */
  tapAction: "place" | "dig" = "place";
  /** What holding still does on touch. "place" lets a thumb kindle a brazier, which needs a steady hold. */
  holdAction: "place" | "dig" = "dig";
  /** The switch beside jump is on and a block that can be laid is in hand: holding still draws a row instead of digging. */
  laying = false;
  /** 0..1 while a hold is turning into digging. */
  charge = 0;

  /** The creature nearest to the aim, from guide(). */
  private aim: AimSpot | null = null;
  private hop = false;
  private around: Surroundings | null = null;
  /** The view on its way to the block under a finger. `at` and `eased` run from 0 to 1. */
  private turn: { to: Touched; at: number; eased: number; long: number; state: "on" | "there" | "gone"; tap?: boolean } | null = null;
  /** Quick taps the view has not come to yet, by what each lay on when it came. */
  private taps: Touched[] = [];
  /** Where the pages live, so that a controller can scroll them. */
  private pages: HTMLElement | null = null;
  private mode: HubMode = "menu";
  private readonly held = new Set<Action>();
  /** Actions pressed since the last tick. A press shorter than a tick still counts once. */
  private readonly latched = new Map<Action, number>();
  private flyPending = false;
  private sprintLatch = false;
  /** When forward and jump were last pressed. */
  private readonly pressed = new Map<Action, number>();
  private stick = { x: 0, z: 0, sprint: false, from: "touch" as Device };
  private rateX = 0; private rateY = 0; private scrollRate = 0;
  private readonly listeners = new Set<(e: HubEvent) => void>();
  private readonly now: () => number;
  private readonly standalone: boolean;

  constructor(options: HubOptions) {
    this.standalone = options.standalone ?? false;
    const win = options.win ?? window;
    this.now = options.now ?? (() => performance.now());
    this.keys = new Bindings(options.keys);
    this.device = win.matchMedia?.("(pointer: coarse)").matches ? "touch" : "keyboard";
    const active = () => this.mode === "play";
    this.mouse = new KeyboardMouse(options.surface, win, this.keys, {
      press: (a, d, code) => this.press(a, d, "keyboard", code),
      tap: (a) => this.tap(a),
      look: (dx, dy) => this.look(dx * MOUSE_RAD * this.feel.mouse, dy * MOUSE_RAD * this.feel.mouse),
      wheel: (steps) => this.selectSlot(this.slot + steps),
      // A finger that takes over frees the pointer. That is no wish to stop.
      captured: (on) => { if (on || this.device !== "touch") this.emit({ type: "capture", captured: on }); },
      menuKey: (code, repeat) => this.menuKey(code, repeat),
      active, used: () => this.use("keyboard"), finger: () => this.use("touch"), now: this.now, noRun: () => this.emit({ type: "noRun" }),
    });
    const last = (e: Event) => { this.byFinger = e.type === "pointerdown" && (e as PointerEvent).pointerType === "touch"; };
    for (const type of ["pointerdown", "keydown"]) win.addEventListener?.(type, last, true);
    this.offs.push(() => { for (const type of ["pointerdown", "keydown"]) win.removeEventListener?.(type, last, true); }, fullKeys(win, this.keys, this.standalone, (on) => { this.mouse.controlRuns = on; }));
    this.pad = new PadInput({
      press: (a, d) => this.press(a, d, "pad"),
      nav: (nav) => this.emit({ type: "nav", nav }),
      move: (x, z, sprint) => this.setStick(x, z, sprint, "pad"),
      lookRate: (x, y) => { this.rateX = x; this.rateY = y; },
      scroll: (y) => { this.scrollRate = y; },
      playing: active, used: () => this.use("pad"),
    }, options.pads ?? browserPads, this.standalone);
    haptics.device = this.device;
    haptics.rumble(() => this.pad.motor);
  }

  on(fn: (e: HubEvent) => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  attachTouch(layer: TouchLayer): void {
    this.touch?.destroy();
    this.pages = layer.area.closest?.<HTMLElement>(".oc-ui") ?? null;
    this.touch = new TouchInput(layer, {
      press: (a, d) => this.press(a, d, "touch"),
      tap: (a, x, y) => this.tapped(a, x, y),
      look: (dx, dy) => this.guided(dx * TOUCH_RAD * this.feel.touch, dy * TOUCH_RAD * TOUCH_TILT * this.feel.touch),
      move: (x, z, sprint) => this.setStick(x, z, sprint, "touch"),
      active: () => this.mode === "play", used: () => this.use("touch"), mouse: () => { this.use("keyboard"); this.capturePointer(); }, now: this.now,
      tapAction: () => (this.strikeTurn() ? "dig" : this.tapAction), holdAction: () => (this.laying ? "place" : this.holdAction), stickOnLeft: () => !this.feel.leftHanded,
      buzz: (kind) => haptics.play(kind),
      grasp: (x, y) => this.grasp(x, y), turned: () => this.turn?.state ?? "gone", letGo: () => { if (!this.turn?.tap) this.turn = null; }, waits: (x, y) => this.waits(x, y),
    });
  }

  getMode(): HubMode { return this.mode; }
  /** "menu" frees the pointer and drops everything held, so the player never walks on behind a screen. */
  setMode(mode: HubMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.releaseAll();
    if (mode === "menu") this.mouse.freePointer();
  }

  /** Call from the click that starts or resumes play. Harmless on touch. */
  capturePointer(): void { if (this.byFinger) this.use("touch"); else if (this.device !== "touch") void this.mouse.capture(); }
  /** The last press was that of a finger, on a page or on the glass. Whoever goes on with it needs no captured mouse. */
  private byFinger = false;
  private readonly offs: (() => void)[] = [];

  selectSlot(slot: number): void {
    const next = ((Math.trunc(slot) % 9) + 9) % 9;
    if (next === this.slot) return;
    this.slot = next;
    haptics.play("tick");
    this.emit({ type: "slot", slot: next });
  }

  /** The player's own finger is on it now, or was since the last tick. The hop that thumbs get for free does not count. */
  asks(action: Action): boolean { return this.mode === "play" && (this.held.has(action) || (this.latched.get(action) ?? 0) > 0); }

  prompt(action: Action): string { return promptFor(action, this.device, this.keys, this.pad.family); }

  /** Once a frame, with what is around the player. Call it after the ticks, so the next frame's input knows about it. */
  guide(around: Surroundings | null): void {
    const { stick } = this, glass = this.device !== "keyboard";
    this.around = around;
    this.aim = around && glass && this.feel.aimHelp ? pickAim(around.eye, this.yaw, this.pitch, around.bodies, around.reach, around.visible) : null;
    this.hop = !!around?.feet && glass && this.feel.autoHop && stepAhead(around.height, around.feet, this.yaw, stick.x, stick.z);
  }

  /** The view turns by itself at this moment. */
  get turning(): boolean { return this.turn?.state === "on"; }
  /** A finger has come to rest. The block it lies on is brought before the marks, unless they are busy with something of their own. */
  private grasp(x: number, y: number): Grasp {
    const { around } = this;
    if (this.turn?.tap) this.arrive();
    this.turn = null; this.taps.length = 0;
    if (!around?.under || this.laying || this.holdAction === "place" || this.strikeTurn() || this.foeAhead(around)) return "now";
    const to = around.under(x, y);
    if (to === "body") return this.tapAction === "dig" ? "now" : "none";
    if (!to) { this.emit({ type: "beyond" }); return "none"; }
    if (to.aimed) return this.tapAction === "dig" ? "none" : "now";
    this.turn = { to, at: 0, eased: 0, long: this.turnTime(around, to), state: "on" };
    return "turn";
  }
  private turnTime({ eye }: Surroundings, to: Touched): number { const { yaw, pitch } = toward(eye, to), far = Math.hypot(wrap(yaw - this.yaw), pitch - this.pitch); return TURN_SHORT + (TURN_LONG - TURN_SHORT) * Math.min(1, far / 0.8); }
  /**
   * A quick tap. What goes down goes where the finger was, and what opens is what it lay on: the view turns there first, as it does for
   * a finger that digs. What is used in the air, such as bread or a bow, needs no place, and a creature in front is struck as it stands.
   */
  private tapped(action: Action, x: number, y: number): void {
    const { around } = this;
    // Outside a fight a finger can still open a gate beside livestock, even
    // with a blade in hand. A near miss during combat keeps the strike.
    const checkBlock = action === "place" || (action === "dig" && around?.taps && !this.strikeTurn() && !this.foeAhead(around));
    const to = checkBlock && this.mode === "play" ? around?.under?.(x, y) : "body";
    if (to && to !== "body" && (around!.taps?.(to.cell) ?? true)) {
      action = "place";
      if ((!to.aimed || !to.side || this.turn?.tap) && this.taps.length < WAITING) { this.taps.push(to); return; }
    } else if (to === null && around?.sets) { this.emit({ type: "beyond" }); return; }
    this.tap(action, action === "dig" && this.land() ? STRIKE_TICKS : TAP_TICKS);
  }
  /** The view has come to where a tap was, or is put there at once. */
  private arrive(): void {
    const { turn: t, around } = this;
    this.turn = null;
    if (!t || !around || !t.to.there()) return;
    const { yaw, pitch } = toward(around.eye, t.to);
    this.yaw = yaw; this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch)); this.tap("place");
  }
  /** Whoever holds a thumb still on a block within reach, but on the side that walks, may be waiting for it to break. */
  private waits(x: number, y: number): void {
    const to = this.mode === "play" && !this.laying ? this.around?.under?.(x, y) : null;
    if (to && to !== "body") this.emit({ type: "walkSide" });
  }
  private foeAhead({ bodies, eye, visible, foe }: Surroundings): boolean {
    if (foe) return true;
    for (const b of bodies) {
      const x = b.x - eye.x, z = b.z - eye.z;
      if (b.foe && Math.hypot(x, b.y - eye.y, z) < FOE_NEAR && -x * Math.sin(this.yaw) - z * Math.cos(this.yaw) > 0 && (!visible || visible(b))) return true;
    }
    return false;
  }
  /** One step of that turn. The way is measured anew each time, because the maker may be walking. */
  private bring(dt: number): void {
    const { around } = this;
    // One tap after the other, and the next only once the hand has done what the last one asked for.
    if (!this.turn && this.taps.length && around && !this.latched.has("place")) { const to = this.taps.shift()!; this.turn = { to, at: 0, eased: 0, long: this.turnTime(around, to) * TAP_TURN, state: "on", tap: true }; }
    const { turn: t } = this;
    if (!t || t.state !== "on" || !around) return;
    t.at = Math.min(1, t.at + dt / t.long);
    const eased = t.at * t.at * (3 - 2 * t.at), part = t.at >= 1 ? 1 : (eased - t.eased) / (1 - t.eased), { yaw, pitch } = toward(around.eye, t.to);
    t.eased = eased;
    this.yaw = wrap(this.yaw + wrap(yaw - this.yaw) * part);
    this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch + (pitch - this.pitch) * part));
    if (t.at >= 1) { if (t.tap) this.arrive(); else t.state = t.to.there() ? "there" : "gone"; }
  }

  /** Once per rendered frame, before the ticks of that frame. */
  update(dt: number): void {
    this.scrollRate = 0;
    this.pad.update(dt);
    const now = this.now();
    this.charge = Math.max(this.touch?.update(now) ?? 0, this.mouse.update(now));
    if (this.mode !== "play") { if (this.scrollRate && this.pages) scrollPage(this.pages, this.scrollRate, dt); return; }
    const kx = this.axis("lookRight", "lookLeft"), ky = this.axis("lookDown", "lookUp");
    const step = Math.min(dt, 0.1);                  // no wild spin after a stall
    this.bring(step);
    if (this.rateX || this.rateY) this.guided(this.rateX * STICK_RAD * this.feel.stick * step, this.rateY * STICK_RAD * STICK_TILT * this.feel.stick * step);
    if (kx || ky) this.look(kx * KEY_LOOK_RAD * step, ky * KEY_LOOK_RAD * 0.7 * step);
  }

  /** Once per simulation tick. */
  sample(tick: number): PlayerInput {
    const play = this.mode === "play";
    const on = (a: Action) => play && (this.held.has(a) || (this.latched.get(a) ?? 0) > 0);
    let x = this.axis("right", "left") + this.stick.x, z = this.axis("forward", "back") + this.stick.z;
    const len = Math.hypot(x, z);
    if (len > 1) { x /= len; z /= len; }             // diagonals are not faster
    const running = on("sprint") || this.sprintLatch || this.stick.sprint;
    if (z <= 0.1) this.sprintLatch = false;
    const input: PlayerInput = {
      tick, moveX: play ? x : 0, moveZ: play ? z : 0, yaw: this.yaw, pitch: this.pitch,
      jump: on("jump") || (play && this.hop && z > -0.5), sprint: play && running && z > 0.1, crouch: on("crouch"),
      primary: on("dig"), secondary: on("place"), slot: this.slot, flyToggle: play && this.flyPending,
    };
    this.flyPending = false;
    for (const [a, n] of this.latched) if (n <= 1) this.latched.delete(a); else this.latched.set(a, n - 1);
    return input;
  }

  releaseAll(): void {
    this.mouse.release(); this.touch?.release(); this.pad.release();
    this.held.clear(); this.latched.clear();
    this.flyPending = this.sprintLatch = false;
    this.stick.x = this.stick.z = 0; this.stick.sprint = false;
    this.rateX = this.rateY = 0; this.hop = false; this.aim = null;
    this.turn = null; this.taps.length = 0; this.around = null;
  }

  destroy(): void { for (const off of this.offs) off(); this.mouse.destroy(); this.touch?.destroy(); this.pad.release(); this.listeners.clear(); }

  private axis(plus: Action, minus: Action): number { return (this.held.has(plus) ? 1 : 0) - (this.held.has(minus) ? 1 : 0); }

  private setStick(x: number, z: number, sprint: boolean, from: Device): void {
    // An idle controller reports zero every frame and must not cancel a thumb on the glass.
    if (!x && !z && this.stick.from !== from) return;
    this.stick = { x, z, sprint, from };
  }

  /** A strike by thumb or trigger that would only just miss is turned onto the foe. */
  private strikeTurn(): [number, number] | null { return this.feel.aimHelp ? landStrike(this.yaw, this.pitch, this.aim, this.device === "touch" ? NEAR_MISS.thumb : NEAR_MISS.pad) : null; }
  private land(): boolean {
    const turn = this.strikeTurn();
    if (turn) { this.yaw += turn[0]; this.pitch += turn[1]; }
    return !!turn;
  }
  /** Thumbs and sticks: the aim holds on to a creature for a moment. */
  private guided(dx: number, dy: number): void {
    const up = this.feel.invertY ? -1 : 1;
    if (!this.feel.aimHelp) { this.look(dx, dy); return; }
    if (this.aim) { const [x, y] = helpAim(dx, dy * up, this.yaw, this.pitch, this.aim); this.look(x, y * up); }
    else if (this.tapAction === "dig") this.look(dx * 0.62, dy * 0.62);
    else this.look(dx, dy);
  }
  private look(dx: number, dy: number): void {
    this.yaw = wrap(this.yaw - dx);
    this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch - dy * (this.feel.invertY ? -1 : 1)));
  }

  private tap(action: Action, ticks = TAP_TICKS): void { if (this.mode === "play") this.latched.set(action, ticks); }

  private press(action: Action, down: boolean, device: Device, code?: string): void {
    if (HELD_ACTIONS.has(action)) {
      if (!down) { this.held.delete(action); return; }
      if (this.mode !== "play") return;
      if (action === "sprint" && device !== "touch" && this.feel.sprintToggle) { this.sprintLatch = !this.sprintLatch; return; }
      if (action === "dig" && device !== "keyboard" && !this.held.has(action)) this.land();
      if (action === "forward" && this.twice(action)) this.sprintLatch = true;
      // The rules know who may fly. For everybody else a double press of jump is two jumps.
      if (action === "jump" && this.twice(action)) this.flyPending = true;
      this.held.add(action);
      if (!this.latched.has(action)) this.latched.set(action, 1);
      return;
    }
    if (!down) return;
    this.fire(action as PressAction, device, code);
  }

  /** The second press of two quick ones. A third one begins anew. */
  private twice(action: Action): boolean {
    const now = this.now(), last = this.pressed.get(action) ?? -Infinity, second = now - last < DOUBLE;
    this.pressed.set(action, second ? -Infinity : now);
    return second;
  }

  private fire(action: PressAction, device: Device, code?: string): void {
    const style = STYLE_ACTION[action];
    if (style) this.emit({ type: "style", style });
    else if (action === "slotNext") this.selectSlot(this.slot + 1);
    else if (action === "slotPrev") this.selectSlot(this.slot - 1);
    else if (action.startsWith("slot")) this.selectSlot(Number(action.slice(4)) - 1);
    else {
      if (action === "fly") this.flyPending = true;
      this.emit({ type: "action", action: action as OneShot, device, code });
    }
  }

  /** Styles keep working inside menus, and the key that opened a screen also closes it. */
  private menuKey(code: string, repeat: boolean): boolean {
    // Escape belongs to the host when there is one.
    const nav = code === "Escape" ? (this.standalone ? "back" : undefined) : MENU_KEYS[code];
    if (nav) { this.use("keyboard"); this.emit({ type: "nav", nav }); return true; }
    const action = this.keys.actionFor(code);
    if (!action || HELD_ACTIONS.has(action)) return false;
    if (!STYLE_ACTION[action] && !MENU_ACTIONS.has(action)) return false;
    // The key that opened a screen is often still down; its repeats must not close it again.
    if (repeat) return true;
    this.use("keyboard");
    this.fire(action as PressAction, "keyboard");
    return true;
  }

  /** A page has used a key by itself, so the hands are on the keyboard. */
  keyed(): void { this.use("keyboard"); }

  private use(device: Device): void {
    if (device === this.device) return;
    this.device = haptics.device = device;
    if (device === "touch") this.mouse.freePointer();
    this.emit({ type: "device", device });
  }
  private emit(e: HubEvent): void { for (const fn of this.listeners) fn(e); }
}

/** An angle within half a turn either way. */
const wrap = (a: number): number => (a > Math.PI ? a - Math.PI * 2 : a < -Math.PI ? a + Math.PI * 2 : a);
/** Enter and Space are left to the browser, which already clicks the focused button. */
const MENU_KEYS: Record<string, Nav> = {
  ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
  PageUp: "tabPrev", PageDown: "tabNext", Backspace: "back",
};
const MENU_ACTIONS = new Set<Action>(["pack", "book", "map", "looks", "help", "pause"]);
