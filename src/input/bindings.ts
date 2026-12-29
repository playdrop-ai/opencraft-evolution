import { REBINDABLE, type Action } from "./actions";

/**
 * Key codes are physical positions (KeyboardEvent.code), so the movement cluster stays under the same
 * fingers on AZERTY and QWERTZ. "Mouse0" and friends name mouse buttons.
 *
 * They are the ones that everybody knows from games of this kind: E opens the pack, Q throws, Shift sneaks, F fills the off
 * hand. Only running has a key of its own, because Control with W would close the tab; W pressed twice runs as well. Where the browser
 * gives the page all keys, Control runs too: see fullscreen.ts.
 */
export const DEFAULT_KEYS: Readonly<Record<string, readonly string[]>> = {
  forward: ["KeyW"], back: ["KeyS"], left: ["KeyA"], right: ["KeyD"],
  lookUp: ["ArrowUp"], lookDown: ["ArrowDown"], lookLeft: ["ArrowLeft"], lookRight: ["ArrowRight"],
  // Jump pressed twice flies, so the key for it is only for those who cannot do that.
  jump: ["Space"], sprint: ["KeyR"], crouch: ["ShiftLeft", "KeyC"], fly: ["KeyU"],
  // The keys beside the arrows stand in for the two mouse buttons, so that somebody who looks with the arrows can still build.
  dig: ["Mouse0", "Enter"], place: ["Mouse2", "ShiftRight"],
  // The wheel is where a hand looks for it first; the key is for trackpads.
  match: ["Mouse1", "KeyZ"],
  pack: ["KeyE"], book: ["KeyB"], drop: ["KeyQ"], offhand: ["KeyF"], eat: ["KeyG"], rest: ["KeyT"], map: ["KeyM"], looks: ["KeyV"],
  goal: ["KeyO"], camera: ["KeyN", "F5"], help: ["KeyH"], pause: ["KeyP"],
  slot1: ["Digit1"], slot2: ["Digit2"], slot3: ["Digit3"], slot4: ["Digit4"], slot5: ["Digit5"],
  slot6: ["Digit6"], slot7: ["Digit7"], slot8: ["Digit8"], slot9: ["Digit9"],
  stylePixel: ["F1"], styleVoxel: ["F2"], styleToon: ["F3"], styleReal: ["F4"],
};

/** Keys the browser or the host needs. Binding them would trap or surprise the player. */
const FORBIDDEN = new Set(["Escape", "MetaLeft", "MetaRight", "ControlLeft", "ControlRight", "Tab", "F5", "F11", "F12"]);

export type BindResult = { ok: true; displaced: Action | null } | { ok: false; reason: "reserved" | "fixed" };
export type SavedKeys = Record<string, string[]>;

export class Bindings {
  private byAction = new Map<Action, string[]>();
  private byCode = new Map<string, Action>();

  constructor(saved?: SavedKeys | null) {
    this.reset();
    if (saved) this.load(saved);
  }

  reset(): void {
    this.byAction.clear();
    for (const [action, codes] of Object.entries(DEFAULT_KEYS)) this.byAction.set(action as Action, [...codes]);
    this.index();
  }

  actionFor(code: string): Action | undefined { return this.byCode.get(code); }
  /** Every key that does something here, without the buttons of the mouse. */
  get codes(): string[] { return [...this.byCode.keys()].filter((c) => !c.startsWith("Mouse")); }
  codesFor(action: Action): readonly string[] { return this.byAction.get(action) ?? []; }

  /** Put a new key first for an action. A key that was taken moves over, and the caller is told who lost it. */
  bind(action: Action, code: string): BindResult {
    if (FORBIDDEN.has(code)) return { ok: false, reason: "reserved" };
    if (!REBINDABLE.includes(action)) return { ok: false, reason: "fixed" };
    const owner = this.byCode.get(code);
    if (owner === action) return { ok: true, displaced: null };
    if (owner && !REBINDABLE.includes(owner)) return { ok: false, reason: "fixed" };
    const mine = this.byAction.get(action) ?? [];
    // Keep the mouse button (or other alternate) and replace only the key the player sees first.
    const isMouse = code.startsWith("Mouse");
    const kept = mine.filter((c) => c.startsWith("Mouse") !== isMouse);
    const replaced = mine.find((c) => c.startsWith("Mouse") === isMouse);
    if (owner) {
      const rest = (this.byAction.get(owner) ?? []).filter((c) => c !== code);
      // Swap, so the other action is never left without a key.
      if (rest.length === 0 && replaced) rest.push(replaced);
      this.byAction.set(owner, rest);
    }
    this.byAction.set(action, isMouse ? [code, ...kept] : [...kept, code]);
    this.index();
    return { ok: true, displaced: owner ?? null };
  }

  /** Only the differences from the defaults, so later default changes still reach players. */
  save(): SavedKeys {
    const out: SavedKeys = {};
    for (const [action, codes] of this.byAction) {
      if (codes.join() !== (DEFAULT_KEYS[action] ?? []).join()) out[action] = [...codes];
    }
    return out;
  }

  load(saved: SavedKeys): void {
    this.reset();
    for (const [action, codes] of Object.entries(saved)) {
      if (!(action in DEFAULT_KEYS) || !Array.isArray(codes)) continue;
      this.byAction.set(action as Action, codes.filter((c) => typeof c === "string" && (!FORBIDDEN.has(c) || (action === "camera" && c === "F5"))).slice(0, 3));
    }
    this.index();
  }

  private index(): void {
    this.byCode.clear();
    for (const [action, codes] of this.byAction) for (const c of codes) if (!this.byCode.has(c)) this.byCode.set(c, action);
  }
}
