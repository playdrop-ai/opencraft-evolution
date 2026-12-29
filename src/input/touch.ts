import type { Action } from "./actions";
import { SmoothLook } from "./feel";
import { LookGesture, shapeStick } from "./gestures";
import type { Buzz } from "./haptics";

/** Elements drawn by the UI. This file owns only what fingers do to them. */
export interface TouchLayer {
  /** Whole-screen area behind the buttons. */
  area: HTMLElement;
  stick: HTMLElement;
  knob: HTMLElement;
  /** Follows the digging finger. `--charge` runs 0..1 while the hold forms. */
  ring: HTMLElement;
  /** End gestures owned by the HUD when the host interrupts play. */
  cancelHud?: () => void;
  /** Held buttons (jump, crouch) and press buttons (pack). */
  buttons: readonly { el: HTMLElement; action: Action }[];
}

export interface TouchSink {
  press(action: Action, down: boolean): void;
  /** `x` and `y` are where the finger was. */
  tap(action: Action, x: number, y: number): void;
  look(dx: number, dy: number): void;
  move(x: number, z: number, sprint: boolean): void;
  active(): boolean;
  used(): void;
  /** A mouse was pressed on the glass. */
  mouse?(): void;
  now(): number;
  /** Which action a quick tap means right now: place, or strike when a creature is in front. */
  tapAction(): Action;
  holdAction(): Action;
  /**
   * A finger has come to rest at this spot of the glass. "now": press at once, for what the marks rest on. "turn": the view
   * is on its way to the block under the finger. "none": there is nothing to press for.
   */
  grasp(x: number, y: number): Grasp;
  /** What has become of that turn. "gone": the block went away meanwhile. */
  turned(): "on" | "there" | "gone";
  letGo(): void;
  /** A finger lies still on the side that walks, at this spot of the glass. Perhaps it wants something else than to walk. */
  waits?(x: number, y: number): void;
  /** Side of the screen that holds the stick. */
  stickOnLeft(): boolean;
  buzz(kind: Buzz): void;
}

export type Grasp = "now" | "turn" | "none";
interface Finger { down: number; stamp: number; gesture: LookGesture; held: Action | null; how: Grasp; rests: number }

const STICK_RADIUS = 54;         // CSS px from rest to full speed
const SPRINT_AT = 1.38;          // pushing this far past full speed sprints until released
const STILL = 10, WAITED = 800;  // a finger on the walking side that slides less than this for so many milliseconds does not walk
const HASTE = 26;                // CSS px a tap may slide when it strikes a creature

/**
 * Every finger is tracked by pointer id, so walking, looking and pressing jump work at the same time.
 * The stick appears where the thumb lands and trails it, which avoids reaching for a fixed spot.
 */
/** Keeps a finger with what it touched. While the mouse is captured the browser refuses that, and the finger has to go on without. */
const hold = (el: HTMLElement, id: number): void => { try { el.setPointerCapture?.(id); } catch { /* the pointer is captured, or gone already */ } };

export class TouchInput {
  private stickId: number | null = null;
  private stickX = 0; private stickY = 0;
  private sprint = false;
  /** The run button can be tapped before moving. Letting go of the stick ends that run. */
  private runButton: HTMLElement | null = null;
  private setRun(el: HTMLElement | null): void {
    if (this.runButton === el) return;
    this.runButton?.setAttribute("aria-pressed", "false");
    this.runButton = el;
    el?.setAttribute("aria-pressed", "true");
    this.sink.press("sprint", !!el);
  }
  /** When the finger on the stick came down. 0 once it has walked, or once it was noticed that it does not. */
  private stickSince = 0;
  private lookers = new Map<number, Finger>();
  /** Fingers on buttons. The thumb that jumps also turns the view when it slides off, so nobody has to let go to steer. */
  private pressed = new Map<number, { action: Action; gesture: LookGesture }>();
  private readonly smooth = new SmoothLook();
  private lastAt = 0;
  private off: (() => void)[] = [];

  constructor(private readonly layer: TouchLayer, private readonly sink: TouchSink) {
    const on = (el: EventTarget, type: string, fn: (e: any) => void) => {
      el.addEventListener(type, fn, { passive: false });
      this.off.push(() => el.removeEventListener(type, fn));
    };
    on(layer.area, "pointerdown", (e: PointerEvent) => this.areaDown(e));
    on(layer.area, "pointermove", (e: PointerEvent) => this.areaMove(e));
    on(layer.area, "pointerup", (e: PointerEvent) => this.areaUp(e, true));
    on(layer.area, "pointercancel", (e: PointerEvent) => this.areaUp(e, false));
    on(layer.area, "lostpointercapture", (e: PointerEvent) => this.areaUp(e, false));
    on(layer.area, "contextmenu", (e: Event) => e.preventDefault());
    for (const { el, action } of layer.buttons) {
      on(el, "pointerdown", (e: PointerEvent) => {
        if (!sink.active()) return;
        e.preventDefault(); e.stopPropagation();
        hold(el, e.pointerId);
        if (action === "sprint") {
          sink.used(); sink.buzz("press");
          this.setRun(this.runButton ? null : el);
          return;
        }
        el.classList.add("is-down");
        this.pressed.set(e.pointerId, { action, gesture: new LookGesture(e.clientX, e.clientY, sink.now(), false) });
        if (e.pointerType === "touch") sink.used();
        sink.buzz("press");
        sink.press(action, true);
      });
      on(el, "pointermove", (e: PointerEvent) => { const p = this.pressed.get(e.pointerId); if (p?.action === action) p.gesture.move(e.clientX, e.clientY); });
      const up = (e: PointerEvent) => {
        if (this.pressed.get(e.pointerId)?.action !== action) return;
        this.pressed.delete(e.pointerId);
        el.classList.remove("is-down");
        sink.press(action, false);
      };
      on(el, "pointerup", up); on(el, "pointercancel", up); on(el, "lostpointercapture", up);
      on(el, "contextmenu", (e: Event) => e.preventDefault());
    }
  }

  /** Returns the digging ring's charge, 0..1. */
  update(now: number): number {
    let shown: LookGesture | null = null, best = 0, turnX = 0, turnY = 0;
    if (this.stickId !== null && this.stickSince && now - this.stickSince > WAITED) { this.stickSince = 0; this.sink.waits?.(this.stickX, this.stickY); }
    const dt = this.lastAt ? (now - this.lastAt) / 1000 : 1 / 60;
    this.lastAt = now;
    for (const finger of this.lookers.values()) {
      const charge = finger.gesture.charge(now);
      if (charge >= 1 && !finger.held) this.rest(finger);
      if (charge > best && (charge < 1 || finger.how !== "none")) { best = charge; shown = finger.gesture; }
      const [dx, dy] = finger.gesture.takeLook();
      turnX += dx; turnY += dy;
    }
    for (const { gesture } of this.pressed.values()) { const [dx, dy] = gesture.takeLook(); turnX += dx; turnY += dy; }
    const [lx, ly] = this.smooth.take(turnX, turnY, dt);
    if (lx || ly) this.sink.look(lx, ly);
    const ring = this.layer.ring;
    // Skip the first third, so ordinary taps never flash a ring.
    const visible = shown !== null && best > 0.34;
    ring.classList.toggle("is-on", visible);
    if (visible && shown) {
      ring.style.transform = `translate(${shown.x}px, ${shown.y}px)`;
      ring.style.setProperty("--charge", String(Math.min(1, (best - 0.34) / 0.66)));
    }
    return best;
  }

  /** The ring is closed. What the finger lies on comes before the marks first, and only then the hand begins. */
  private rest(f: Finger): void {
    const { gesture } = f, { sink } = this;
    if (f.rests !== gesture.rests) { f.rests = gesture.rests; f.how = sink.grasp(gesture.x, gesture.y); if (f.how !== "none") sink.buzz("hold"); }
    if (f.how === "turn") {
      const turned = sink.turned();
      // A finger that moves on wants to look, and digs along the way as it always did.
      if (gesture.sweeping) { sink.letGo(); f.how = "now"; } else if (turned !== "on") f.how = turned === "there" ? "now" : "none";
    }
    if (f.how === "now") { f.held = sink.holdAction(); sink.press(f.held, true); }
  }

  release(): void {
    this.layer.cancelHud?.();
    this.setRun(null);
    if (this.stickId !== null) this.dropStick();
    for (const f of this.lookers.values()) if (f.held) this.sink.press(f.held, false);
    this.lookers.clear();
    for (const { action } of this.pressed.values()) this.sink.press(action, false);
    this.pressed.clear(); this.smooth.clear();
    for (const { el } of this.layer.buttons) el.classList.remove("is-down");
    this.layer.ring.classList.remove("is-on");
  }

  destroy(): void { this.release(); for (const f of this.off) f(); this.off = []; }

  private areaDown(e: PointerEvent): void {
    if (!this.sink.active()) return;
    e.preventDefault();
    // A pen does what a finger does. A mouse has its own way to play, and this layer lies over it.
    if (e.pointerType === "mouse") { this.sink.mouse?.(); return; }
    this.sink.used();
    hold(this.layer.area, e.pointerId);
    const box = this.layer.area.getBoundingClientRect();
    const onStickSide = this.sink.stickOnLeft() ? e.clientX < box.left + box.width * 0.42 : e.clientX > box.right - box.width * 0.42;
    // The upper third is left for looking, even on the stick side.
    if (this.stickId === null && onStickSide && e.clientY > box.top + box.height * 0.34) {
      this.stickId = e.pointerId; this.stickX = e.clientX; this.stickY = e.clientY; this.sprint = false; this.stickSince = this.sink.now();
      this.drawStick(0, 0);
      return;
    }
    const down = this.sink.now();
    this.lookers.set(e.pointerId, { down, stamp: e.timeStamp, gesture: new LookGesture(e.clientX, e.clientY, down), held: null, how: "none", rests: 0 });
  }

  private areaMove(e: PointerEvent): void {
    if (e.pointerId === this.stickId) {
      let dx = e.clientX - this.stickX, dy = e.clientY - this.stickY;
      const len = Math.hypot(dx, dy);
      if (len > STILL) this.stickSince = 0;
      if (len > STICK_RADIUS * SPRINT_AT) {
        if (!this.sprint && dy < 0) this.sink.buzz("tick");
        this.sprint = true;
        // Drag the base along so turning back responds at once.
        const over = (len - STICK_RADIUS * SPRINT_AT) / len;
        this.stickX += dx * over; this.stickY += dy * over;
        dx -= dx * over; dy -= dy * over;
      }
      const nx = dx / STICK_RADIUS, ny = dy / STICK_RADIUS;
      const [sx, sy] = shapeStick(nx, ny, 0.14);
      this.sink.move(sx, -sy, this.sprint && sy < -0.3);
      this.drawStick(nx, ny);
      return;
    }
    this.lookers.get(e.pointerId)?.gesture.move(e.clientX, e.clientY);
  }

  private areaUp(e: PointerEvent, clean: boolean): void {
    if (e.pointerId === this.stickId) { this.dropStick(); return; }
    const finger = this.lookers.get(e.pointerId);
    if (!finger) return;
    this.lookers.delete(e.pointerId);
    // Use the duration on the glass. An expensive frame can delay delivery of the release.
    // Only trust a monotonic pair, independent of which epoch the browser uses for events.
    const duration = e.timeStamp - finger.stamp;
    const end = finger.stamp > 0 && duration > 0 && Number.isFinite(duration) ? finger.down + duration : this.sink.now();
    const act = this.sink.tapAction(), [dx, dy] = finger.gesture.takeLook(), tapped = finger.gesture.end(end, act === "dig" ? HASTE : 0);
    if (dx || dy) this.smooth.add(dx, dy);           // the last bit of a flick arrives together with the lift
    if (finger.how === "turn") this.sink.letGo();
    if (finger.held) this.sink.press(finger.held, false);
    else if (tapped && clean) this.sink.tap(act, finger.gesture.x, finger.gesture.y);
  }

  private dropStick(): void {
    this.setRun(null);
    this.stickId = null; this.sprint = false;
    this.sink.move(0, 0, false);
    this.layer.stick.classList.remove("is-on", "is-sprint");
  }

  private drawStick(nx: number, ny: number): void {
    const len = Math.max(1, Math.hypot(nx, ny));
    this.layer.stick.classList.add("is-on");
    this.layer.stick.classList.toggle("is-sprint", this.sprint);
    this.layer.stick.style.transform = `translate(${this.stickX}px, ${this.stickY}px)`;
    this.layer.knob.style.transform = `translate(${(nx / len) * STICK_RADIUS * 0.62}px, ${(ny / len) * STICK_RADIUS * 0.62}px)`;
  }
}
