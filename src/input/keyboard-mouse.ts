import type { Action } from "./actions";
import type { Bindings } from "./bindings";
import { LookGesture } from "./gestures";

export interface PointerSink {
  press(action: Action, down: boolean, code?: string): void;
  look(dx: number, dy: number): void;
  wheel(steps: number): void;
  tap(action: Action): void;
  captured(on: boolean): void;
  /** A key pressed while a menu is open, before play sees it. Return true when used. */
  menuKey(code: string, repeat: boolean): boolean;
  active(): boolean;
  used(): void;
  /** A finger came down where the mouse plays. */
  finger?(): void;
  now(): number;
  /** Somebody walks and holds Control to run, in a tab, where it cannot. */
  noRun?(): void;
}
/** What goes on while Control is held in a tab: the ways of moving, and nothing that a browser has a meaning of its own for. */
const MOVES: ReadonlySet<Action> = new Set<Action>(["forward", "back", "left", "right", "jump", "crouch", "lookUp", "lookDown", "lookLeft", "lookRight"]);
const isControl = (code: string): boolean => code === "ControlLeft" || code === "ControlRight";

const WHEEL_STEP = 60;           // px of trackpad scroll per slot of the bar
const MAX_JUMP = 350;            // px; some browsers report a spike when capture begins

/**
 * Keyboard plus mouse. The pointer is captured when the browser allows it. Embedded frames may refuse, so
 * dragging also looks, holding still digs, and right-click places.
 */
export class KeyboardMouse {
  private down = new Set<string>();
  private drag: LookGesture | null = null;
  private dragHeld = false;
  private wheelLeft = 0;
  private lastWheel = 0;
  private wantsCapture = false;
  private refusals = 0;
  /** False once the browser has refused capture; from then on we stop asking and use dragging. */
  captureAllowed = true;
  /** The browser gives the page every key, so Control runs. */
  private runs = false;
  get controlRuns(): boolean { return this.runs; }
  set controlRuns(on: boolean) { if (on !== this.runs) { this.release(); this.runs = on; } }
  private off: (() => void)[] = [];

  constructor(private surface: HTMLElement, private readonly win: Window, private readonly keys: Bindings, private readonly sink: PointerSink) {
    this.listen();
  }

  /** A canvas that has acquired a WebGPU context cannot host the WebGL retry. */
  replaceSurface(surface: HTMLElement): void {
    this.destroy();
    this.surface = surface;
    this.listen();
  }

  private listen(): void {
    const { surface, win } = this;
    const doc = surface.ownerDocument ?? win.document;
    const on = (target: EventTarget, type: string, fn: (e: any) => void, opts?: AddEventListenerOptions) => {
      target.addEventListener(type, fn, opts);
      this.off.push(() => target.removeEventListener(type, fn, opts));
    };
    on(win, "keydown", (e: KeyboardEvent) => this.keyDown(e));
    on(win, "keyup", (e: KeyboardEvent) => this.keyUp(e));
    on(win, "blur", () => this.release());
    // A step forward with Control held closes the tab. Then, and only then, the browser asks first.
    on(win, "beforeunload", (e: BeforeUnloadEvent) => { if (this.sink.active() && [...this.down].some(isControl)) { e.preventDefault(); e.returnValue = ""; } });
    on(doc, "visibilitychange", () => { if (doc.hidden) this.release(); });
    on(surface, "pointerdown", (e: PointerEvent) => this.pointerDown(e));
    on(win, "pointermove", (e: PointerEvent) => this.pointerMove(e));
    on(win, "pointerup", (e: PointerEvent) => this.pointerUp(e));
    on(win, "pointercancel", (e: PointerEvent) => this.pointerUp(e));
    on(surface, "contextmenu", (e: Event) => e.preventDefault());
    // The pressed wheel belongs to the game. Left alone, Windows would begin to scroll with it.
    on(surface, "mousedown", (e: MouseEvent) => { if (e.button === 1) e.preventDefault(); });
    on(surface, "wheel", (e: WheelEvent) => this.wheel(e), { passive: false });
    on(doc, "pointerlockchange", () => {
      const locked = this.isCaptured;
      // Older browsers finish the request with this event alone, after a menu may have opened.
      if (locked && !this.wantsCapture) { this.freePointer(); return; }
      if (locked) this.refusals = 0;
      else { this.wantsCapture = false; this.releaseMouse(); }
      this.sink.captured(locked);
    });
  }

  get isCaptured(): boolean { return this.surface.ownerDocument?.pointerLockElement === this.surface; }

  /** Must run inside a click or key press. Resolves to false when dragging will be used instead. */
  async capture(): Promise<boolean> {
    if (!this.captureAllowed || this.isCaptured || typeof this.surface.requestPointerLock !== "function") return this.isCaptured;
    this.wantsCapture = true;
    try {
      // Raw movement feels better, but some systems reject the option, so try the plain form next.
      try { await this.surface.requestPointerLock({ unadjustedMovement: true }); }
      catch (error) {
        if ((error as DOMException)?.name !== "NotSupportedError") throw error;
        await this.surface.requestPointerLock();
      }
      // The menu may have opened while the browser was thinking.
      if (!this.wantsCapture) this.freePointer();
      return true;
    } catch (error) {
      // "Too soon after Escape" is temporary, so one refusal is forgiven. A policy refusal is final.
      const name = (error as DOMException)?.name;
      if (name === "SecurityError" || name === "NotSupportedError" || ++this.refusals >= 2) this.captureAllowed = false;
      this.wantsCapture = false;
      return false;
    }
  }

  freePointer(): void {
    this.wantsCapture = false;
    if (this.isCaptured) this.surface.ownerDocument.exitPointerLock();
  }

  /** Hold progress for the ring while using the drag fallback. */
  update(now: number): number {
    if (!this.drag) return 0;
    const charge = this.drag.charge(now);
    if (charge >= 1 && !this.dragHeld) { this.dragHeld = true; this.sink.press("dig", true); }
    const [dx, dy] = this.drag.takeLook();
    if (dx || dy) this.sink.look(dx, dy);
    return charge;
  }

  release(): void {
    for (const code of [...this.down]) this.setCode(code, false);
    this.releaseMouse();
  }

  destroy(): void { this.release(); this.freePointer(); for (const f of this.off) f(); this.off = []; }

  private releaseMouse(): void {
    for (const code of [...this.down]) if (code.startsWith("Mouse")) this.setCode(code, false);
    if (this.dragHeld) this.sink.press("dig", false);
    this.drag = null; this.dragHeld = false;
  }

  private doing(code: string): Action | undefined { return isControl(code) ? (this.runs ? "sprint" : undefined) : this.keys.actionFor(code); }
  private setCode(code: string, down: boolean): void {
    if (down === this.down.has(code)) return;
    if (down) this.down.add(code); else this.down.delete(code);
    const action = this.doing(code);
    if (!action) return;
    // Two keys may share an action: only the last one released ends it.
    if (!down && [...this.down].some((c) => this.doing(c) === action)) return;
    this.sink.press(action, down, code);
  }

  private keyDown(e: KeyboardEvent): void {
    if (isTyping(e.target)) {
      // Letters belong to the field. Escape only leaves it, so a second press closes the screen; down goes to the results.
      if (e.isComposing) return;
      if (e.code === "Escape") (e.target as HTMLElement).blur();
      else if ((e.code === "ArrowDown" || e.code === "Enter") && this.sink.menuKey("ArrowDown", e.repeat)) e.preventDefault();
      return;
    }
    if (!this.sink.active()) {
      if (!e.ctrlKey && !e.metaKey && !e.altKey && this.sink.menuKey(e.code, e.repeat)) e.preventDefault();
      return;
    }
    if (e.metaKey || e.altKey) return;                      // leave browser shortcuts alone
    // A plain F5 changes perspective while playing. Leave modified reloads alone.
    if (e.code === "F5" && (e.ctrlKey || e.shiftKey)) return;
    const action = this.doing(e.code), control = isControl(e.code);
    // Hands that know Control as the key for running hold it while they walk. They must not stop for it.
    if (e.ctrlKey && !control && !this.runs && !(action && MOVES.has(action))) return;
    if (control && !this.runs) { if (!e.repeat) { this.setCode(e.code, true); if (this.keys.codesFor("forward").some((c) => this.down.has(c))) this.sink.noRun?.(); } return; }
    if (!action) return;
    if (e.ctrlKey && !this.runs && action === "forward" && !e.repeat) this.sink.noRun?.();
    e.preventDefault();                                     // F1 help, F3 find, Space scroll
    if (e.repeat) return;
    this.sink.used();
    this.setCode(e.code, true);
  }

  private keyUp(e: KeyboardEvent): void {
    // While Command is down, browsers on a Mac say nothing about other keys that are let go. So with it everything ends.
    if (e.code === "MetaLeft" || e.code === "MetaRight") this.release(); else this.setCode(e.code, false);
  }

  private pointerDown(e: PointerEvent): void {
    if (!this.sink.active()) return;
    if (e.pointerType === "touch") { this.sink.finger?.(); return; }
    e.preventDefault();
    this.sink.used();
    if (this.isCaptured) { this.setCode(`Mouse${e.button}`, true); return; }
    if (this.captureAllowed && !this.wantsCapture) {
      // The capturing click must not also break the block in front of the player.
      void this.capture();
      return;
    }
    if (e.button === 0) { this.drag = new LookGesture(e.clientX, e.clientY, this.sink.now()); this.dragHeld = false; }
    else this.setCode(`Mouse${e.button}`, true);
  }

  private pointerMove(e: PointerEvent): void {
    if (e.pointerType === "touch" || !this.sink.active()) return;
    if (this.isCaptured) {
      if (Math.abs(e.movementX) > MAX_JUMP || Math.abs(e.movementY) > MAX_JUMP) return;
      if (e.movementX || e.movementY) this.sink.look(e.movementX, e.movementY);
      // A second button pressed while the first is held arrives as a move, not as pointerdown.
      if (e.button >= 0) for (const [bit, b] of [[1, 0], [2, 2], [4, 1]] as const) this.setCode(`Mouse${b}`, (e.buttons & bit) !== 0);
    } else this.drag?.move(e.clientX, e.clientY);
  }

  private pointerUp(e: PointerEvent): void {
    if (e.pointerType === "touch") return;
    if (this.drag && e.button === 0) {
      const tapped = this.drag.end(this.sink.now());
      if (this.dragHeld) this.sink.press("dig", false);
      else if (tapped) this.sink.tap("dig");
      this.drag = null; this.dragHeld = false;
    }
    this.setCode(`Mouse${e.button}`, false);
  }

  private wheel(e: WheelEvent): void {
    if (!this.sink.active()) return;
    e.preventDefault();
    const now = this.sink.now();
    if (now - this.lastWheel > 220) this.wheelLeft = 0;     // leftovers from an old swipe must not count
    this.lastWheel = now;
    const px = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaMode === 2 ? e.deltaY * 200 : e.deltaY;
    this.wheelLeft += px;
    const steps = Math.trunc(this.wheelLeft / WHEEL_STEP);
    if (!steps) return;
    this.wheelLeft -= steps * WHEEL_STEP;
    this.sink.used();
    this.sink.wheel(Math.max(-2, Math.min(2, steps)));      // one notch may report 100+ px; never skip far
  }
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" && (el as HTMLInputElement).type !== "range" && (el as HTMLInputElement).type !== "checkbox"
    || el.tagName === "TEXTAREA" || el.isContentEditable === true);
}
