import type { Action, Device } from "./actions";
import type { Bindings } from "./bindings";
import { PAD_DOUBLE, type PadInput } from "./gamepad";

/** Text for a key cap. `Keyboard.getLayoutMap` gives the printed letter on AZERTY and others where it exists. */
let layout: ReadonlyMap<string, string> | null = null;
export async function loadKeyLayout(): Promise<void> {
  try { layout = await (navigator as any).keyboard?.getLayoutMap?.() ?? null; } catch { layout = null; }
}

const NAMED: Record<string, string> = {
  Space: "Space", ShiftLeft: "Shift", ShiftRight: "Right Shift", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→",
  Enter: "Enter", Backspace: "Back", CapsLock: "Caps", AltLeft: "Alt", AltRight: "Right Alt",
  Mouse0: "Click", Mouse1: "Wheel click", Mouse2: "Right click", Mouse3: "Mouse 4", Mouse4: "Mouse 5",
};
/** Translated names for keys that carry a word, by code. The interface sets these when the language changes. */
let words: Record<string, string> = {};
export function setKeyWords(next: Record<string, string>): void { words = next; }

export function keyLabel(code: string): string {
  if (words[code]) return words[code];
  if (NAMED[code]) return NAMED[code];
  const printed = layout?.get(code);
  if (printed) return printed.toUpperCase();
  return code.replace(/^Key|^Digit/, "").replace(/^Numpad/, "Num ").replace(/^Bracket(Left|Right)$/, (_, s) => (s === "Left" ? "[" : "]"));
}

const PAD_BUTTON: Partial<Record<Action, number>> = {
  jump: 0, crouch: 1, pack: 2, offhand: 3, slotPrev: 4, slotNext: 5, place: 6, dig: 7, map: 8, pause: 9, sprint: 10, camera: 11,
  looks: 12, match: 14, goal: 15,
};
const FACES = { letters: ["A", "B", "X", "Y"], shapes: ["✕", "○", "□", "△"], swapped: ["B", "A", "Y", "X"] } as const;
const SHOULDERS = { letters: ["LB", "RB", "LT", "RT"], shapes: ["L1", "R1", "L2", "R2"], swapped: ["L", "R", "ZL", "ZR"] } as const;
const REST: Record<number, string> = { 8: "View", 9: "Menu", 10: "L3", 11: "R3", 12: "D-pad ↑", 13: "D-pad ↓", 14: "D-pad ←", 15: "D-pad →" };

export function padLabel(button: number, family: PadInput["family"]): string {
  return FACES[family][button] ?? SHOULDERS[family][button - 4] ?? REST[button] ?? "";
}

/** Second jobs of a button, done by holding it. */
const PAD_LONG: Partial<Record<Action, number>> = Object.fromEntries(PAD_DOUBLE.map(([button, , long]) => [long, button]));
/** "Hold {key}" in the player's language. The interface sets it together with the key names. */
let holdWords = "Hold {key}";
export function setHoldWords(next: string): void { holdWords = next; }

/** What to print beside an action for the device in the player's hands. Empty on touch: the button is on screen. */
export function promptFor(action: Action, device: Device, keys: Bindings, family: PadInput["family"]): string {
  if (device === "touch") return "";
  if (device === "pad") {
    const b = PAD_BUTTON[action], long = PAD_LONG[action];
    return b !== undefined ? padLabel(b, family) : long !== undefined ? holdWords.replace("{key}", padLabel(long, family)) : "";
  }
  const codes = keys.codesFor(action);
  return codes.length ? keyLabel(codes[0]) : "";
}
