import type { StyleId } from "../contract";

/** Everything a player can do, whatever the device. Held actions feed PlayerInput; the rest fire once. */
export type HeldAction =
  | "forward" | "back" | "left" | "right"
  | "lookUp" | "lookDown" | "lookLeft" | "lookRight"
  | "jump" | "sprint" | "crouch" | "dig" | "place";
export type PressAction =
  | "fly" | "pack" | "book" | "map" | "looks" | "pause" | "help" | "rest" | "eat" | "drop" | "camera"
  /** What is in hand and what is in the off hand change places. */
  | "offhand"
  /** Brings the block in front to hand; and folds the goal's advice open or shut. */
  | "match" | "goal"
  | "slotNext" | "slotPrev"
  | "slot1" | "slot2" | "slot3" | "slot4" | "slot5" | "slot6" | "slot7" | "slot8" | "slot9"
  | "stylePixel" | "styleVoxel" | "styleToon" | "styleReal";
export type Action = HeldAction | PressAction;

export const HELD_ACTIONS: ReadonlySet<Action> = new Set<Action>([
  "forward", "back", "left", "right", "lookUp", "lookDown", "lookLeft", "lookRight",
  "jump", "sprint", "crouch", "dig", "place",
]);
export const STYLE_ACTION: Partial<Record<Action, StyleId>> = {
  stylePixel: "pixel", styleVoxel: "voxel", styleToon: "toon", styleReal: "real",
};

export type Device = "keyboard" | "touch" | "pad";

export type OneShot = Exclude<PressAction, "slotNext" | "slotPrev">;
/** One-shot intents that are not part of PlayerInput. The game and the UI decide what they mean. */
export type HubEvent =
  | { type: "action"; action: OneShot; device: Device; code?: string }
  | { type: "style"; style: StyleId }
  | { type: "slot"; slot: number }
  | { type: "device"; device: Device }
  /** A finger was held on the glass where nothing is within reach. */
  | { type: "beyond" }
  /** Control was held to run, in a tab, where it cannot. */
  | { type: "noRun" }
  /** A finger waits on a block within reach, but on the side of the glass that walks. */
  | { type: "walkSide" }
  /** Menu movement from the arrow keys or a controller. Sent only while the hub is in menu mode. */
  | { type: "nav"; nav: Nav }
  /** True while the mouse is captured. Losing capture during play usually means the player pressed Escape. */
  | { type: "capture"; captured: boolean };
/** The last three are for the pack: split or set one, send across, throw away. */
export type Nav = "up" | "down" | "left" | "right" | "accept" | "back" | "tabPrev" | "tabNext" | "extra" | "send" | "drop";

/** Order used by the settings screen. */
export const REBINDABLE: readonly Action[] = [
  "forward", "back", "left", "right", "jump", "sprint", "crouch", "fly", "dig", "place", "match",
  "pack", "book", "drop", "offhand", "eat", "rest", "map", "looks", "goal", "camera", "help", "pause",
  "lookUp", "lookDown", "lookLeft", "lookRight",
  "stylePixel", "styleVoxel", "styleToon", "styleReal",
];
