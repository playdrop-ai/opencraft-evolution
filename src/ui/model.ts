/** What the game hands to the interface, and what the interface asks of the game. No DOM here. */
import { CARRIED, SLOT, type Command, type Stack, type StyleId, type Tier, type Vitals, type Worn } from "../contract";
import type { BoostKind } from "../content/items";
import { matchGrid } from "../content/recipes";
import { isLanguage, type Language } from "./text/languages";

/** Survival and Creative. The old words stay in saves and in the room protocol, the player never reads them. */
export type GameMode = "journey" | "workshop";
export type { Stack };
export type Slot = Stack | null;

/** Three optional steps to try the same world in a new look. */
export interface DiscoveryView {
  target: StyleId;
  unlocked: number;
  ready: boolean;
  done: number;
  need: number;
  hint: "break" | "pickup" | "place" | "select" | "collect" | "craft" | "timber" | "build" | "try";
}

export interface GoalView {
  id: string;
  /** Short action and one line of advice. The UI looks the id up in src/content/story.ts and falls back to these. */
  title: string;
  hint?: string;
  done?: number; need?: number;
  /** The first step toward it is made, so its advice folds away. Pressing the goal opens it again. */
  begun?: boolean;
  /** Where it is on screen: see projectGoal(). Null when the goal has no place. */
  marker?: GoalMarker | null;
}
export interface GoalMarker {
  /** -1..1 across the screen, +y up. */
  x: number; y: number;
  behind: boolean;
  distance: number;      // metres
}

/** Things a faint has cost: where they lie, and the minutes until they are gone. 0 for what stays however long it takes. */
export interface LostView { marker: GoalMarker; minutes: number }

/**
 * What the reticle is over. It leans the reticle and decides what touch means:
 * a tap strikes on "creature" and places or uses elsewhere; holding digs, except on "kindle" where it lights.
 */
export type Aim = "none" | "block" | "use" | "kindle" | "creature" | "friend";

/** What the hands learn by doing, in small tags above the bar. */
export type Lesson = "walk" | "look" | "dig" | "place" | "jump" | "fly" | "pack";

/** What stands open beside the pack: a table has only its grid, a chest its 27 slots, a furnace its three and the fire. */
export type OpenStation = "crafting_table" | "furnace" | "chest";
export interface OpenView {
  station: OpenStation;
  /** The slots from SLOT.box on. None for a table. */
  slots: readonly Slot[];
  /** Only a furnace: what is left of the fuel, and how far the thing in it is done. 0..1 */
  burn?: number; cook?: number;
}

/** Refresh this once a frame; the UI compares and touches only what changed. */
export interface HudState extends Vitals {
  mode: GameMode;
  /** Lies in bed and waits for the morning. */
  resting: boolean;
  hush: number;          // 0..1, thick only around the deep lamp
  /** Where the view stands and which way it looks. */
  eye?: { x: number; z: number; yaw: number };
  flying: boolean;
  day: number;           // counts from 1
  dayPhase: number;      // 0 dawn, .25 noon, .5 dusk, .75 midnight
  region: string;
  /** Bar, pack, armor and off hand, by the numbers of SLOT in src/contract.ts. */
  slots: readonly Slot[];
  /** The nine cells of the crafting grid, three to a row. */
  grid: readonly Slot[];
  /** The slot of the bar in hand. */
  slot: number;
  /** Ids of the recipes that the book shows. */
  known: ReadonlySet<string>;
  /** The pack page opens when this appears and closes when it goes. */
  open: OpenView | null;
  /** 0..1 progress of digging, or of kindling a brazier. 0 for none. */
  dig: number;
  aim: Aim;
  /** Attack intent may precede a red reticle when approaching a creature. */
  swing?: boolean;
  /** Normalised screen position of the action ray over the shoulder. First person stays centred. */
  reticle?: { x: number; y: number };
  goal: GoalView | null;
  discovery?: DiscoveryView;
  hideDiscovery?: boolean;
  /** The way back to what the last faint has cost. */
  lost?: LostView | null;
  /** What the game says for a moment, in a line of its own above the bar. "say.<id>" is looked up like a goal. */
  said?: { id: string; text: string } | null;
  /** What the hands have still to find out in this world. */
  lessons?: readonly Lesson[];
  /** Not learned yet and not the hour for it: their tags go without a check. */
  later?: readonly Lesson[];
  boosts: readonly { kind: BoostKind; seconds: number }[];
  /** Of the four in the ring. */
  waylampsLit: number;
  /** The fifth one, far below. */
  deepLit?: boolean;
  /** What the lamps have made of this player by now, as an id of TITLE_TEXT. */
  title?: string | null;
  /** A shared world: it never waits for an open screen. */
  online: boolean;
  /** Friends and their pings, where they stand on screen. */
  tags?: readonly TagView[];
  /** The way to a friend, for the first half minute together. */
  friend?: { name: string; marker: GoalMarker } | null;
}

const NOTHING: readonly Slot[] = [];
/** What lies in a slot, whichever part of the page it is on. What the grid makes is worked out here, with the matcher that the rules use too. */
export function slotAt(s: Pick<HudState, "slots" | "grid" | "open">, n: number): Slot {
  if (n < CARRIED) return s.slots[n] ?? null;
  if (n < SLOT.result) return s.grid[n - SLOT.grid] ?? null;
  if (n === SLOT.result) return matchGrid(s.grid.map((c) => c?.item ?? null), 3)?.gives ?? null;
  return (s.open?.slots ?? NOTHING)[n - SLOT.box] ?? null;
}
export const wornBy = (s: Pick<HudState, "slots">): Worn => [0, 1, 2, 3].map((i) => s.slots[SLOT.armor + i]?.item ?? null) as unknown as Worn;

/** Made in the small grid, so the pack is all it takes, and what has to be carried for it. */
const BY_HAND: Readonly<Record<string, readonly [made: string, ...needs: RegExp[]]>> = { table: ["crafting_table", /_(log|planks)$/], torches: ["torch", /^(coal|charcoal)$/, /^stick$|_(log|planks)$/] };
/** The next step lies in the pack: a goal that needs nothing more than its small grid, or the lesson of the pack itself. */
export function packCalls(s: Pick<HudState, "goal" | "slots" | "lessons">): boolean {
  if (s.lessons?.includes("pack")) return true;
  const [made, ...needs] = BY_HAND[s.goal?.id ?? ""] ?? [], has = (r: RegExp) => s.slots.some((c) => !!c && r.test(c.item));
  return !!made && !s.slots.some((c) => c?.item === made) && needs.every(has);
}

/** A name over a friend, or a ping they set. `marker` comes from projectGoal(). */
export interface TagView {
  id: string;
  kind: "friend" | "ping";
  text: string;
  /** Line icon and ground of a ping. */
  icon?: string; color?: string;
  marker: GoalMarker;
  /** What this friend is saying right now. */
  emote?: { icon: string; text: string } | null;
  away?: boolean;
}

export type LookState = "waiting" | "warming" | "ready" | "failed";
export interface LookStatus { state: LookState; progress: number }

export interface MapMark { kind: "waylampLit" | "waylampDark" | "camp" | "start" | "flag" | "friend" | "ping" | "lost"; x: number; z: number; name?: string; color?: string; icon?: string }
export interface MapView {
  /** Blocks along one side of a patch. */
  cell: number;
  /** Region of a patch, or null while undiscovered. Coordinates are in patches. */
  region(cx: number, cz: number): string | null;
  /** One RGBA pixel per surface block, null if unavailable, undefined to retry next frame. */
  surface?(cx: number, cz: number): Uint8ClampedArray<ArrayBuffer> | null | undefined;
  found: number;
  player: { x: number; z: number; yaw: number };
  marks: readonly MapMark[];
}

/** One solo world in the player's list. */
export interface WorldEntry {
  swap?: string; copies?: number;
  id: string; name: string; mode: GameMode; day: number; seed: number;
  /** When it was last played, as Unix milliseconds. */
  at: number;
  /** Its newest version is only on this device, because the cloud save is full. */
  held: boolean;
  /** Its land was shaped by another version of the game, so it cannot be opened in this one. "older": an earlier test version. */
  land?: "older" | "newer" | null;
}
/** One line of the almanac. The words are looked up as "almanac.<id>"; `title` and `hint` are the English ones. */
export interface AlmanacView { id: string; title: string; hint: string; have: number; need: number; done: boolean }
export type SaveWord = "loading" | "saved" | "waiting" | "saving" | "offline" | "full" | "device" | "none" | "newer";
export interface SaveView {
  state: SaveWord; savedAt: number | null;
  /** 0..1 of the room there is. */
  used: number;
  /** Names of the worlds that are only on this device. */
  held: readonly string[];
  /** This device also holds worlds that only a newer version can read. */
  unread: boolean;
}
export interface SharedEntry {
  /** `name` is empty for a world the room has named only by its code. */
  code: string; name: string; mode: GameMode;
  /** The player owns it, so it counts as one of theirs until they delete it. */
  mine?: boolean;
}
/** Everything the title, the world list and the friends page show about what the player owns. */
export interface HomeView {
  worlds: readonly WorldEntry[]; max: number; canCreate: boolean;
  /** Worlds of a version this one cannot read. They take room until the player deletes them. */
  broken: readonly { id: string; bytes: number }[];
  save: SaveView;
  /** Name on PlayDrop, or null for a guest. */
  player: string | null; canSignIn: boolean;
  /** The solo world that is running. */
  running: string | null;
  shared: {
    /** "none": this copy has no room server, so shared worlds are closed. "looking": the host has not answered yet. */
    door: "open" | "none" | "looking"; party: boolean; busy: boolean; worlds: readonly SharedEntry[];
    /** Code of the world a friend is waiting in, when the player has put the invite off. */
    waiting?: string | null;
    /** The leader has a friend waiting and may explicitly start, even after the host prompt timed out. */
    startParty?: boolean;
    /** Who has been asked into the party and is not here yet, in one line. */
    coming?: string | null;
  };
}
export const EMPTY_HOME: HomeView = {
  worlds: [], max: 8, canCreate: true, broken: [], save: { state: "loading", savedAt: null, used: 0, held: [], unread: false }, player: null, canSignIn: false, running: null,
  shared: { door: "none", party: false, busy: false, worlds: [] },
};
/** The shared world the player stands in. */
export interface CrewView {
  name: string; code: string; mode: GameMode; locked: boolean;
  /** False while nothing keeps this world longer than its room. */
  saved: boolean;
  keeper: boolean; owner: boolean; ownerLock?: boolean;
  members: readonly { id: number; name: string; you: boolean; keeper: boolean; owner: boolean; away: boolean }[];
}
/** A strip across the top that stays while something is going on, such as a dropped line. With `short`, only those words stay after a while. */
export interface BannerView { icon: string; text: string; busy?: boolean; short?: string }
export interface Question {
  title: string; text: string; yes: string; no?: string | null; danger?: boolean;
  /** A prompt that can interrupt gameplay must not mistake a jump for consent. */
  focusDialog?: boolean;
}
export interface NewWorldChoice { name: string; seed: string | null; mode: GameMode }

export interface Settings {
  language: Language | "auto";
  mouse: number; touch: number; stick: number;       // 0.3..2.5, 1 is normal
  invertY: boolean; leftHanded: boolean; sprintToggle: boolean;
  hudScale: number;                                   // 0.85..1.25
  motion: "auto" | "less";
  quality: "auto" | Tier;
  fov: number;                                        // degrees
  thirdPerson: boolean;
  hints: boolean;
  /** Small pulses in the hand, from a phone or a controller. A mouse has none. */
  haptics: boolean;
  master: number; music: number; effects: number; ambience: number;   // 0..1
  look: StyleId | null;
  keys: Record<string, string[]>;
}
export const DEFAULT_SETTINGS: Settings = {
  language: "auto", mouse: 1, touch: 1, stick: 1, invertY: false, leftHanded: false, sprintToggle: false,
  hudScale: 1, motion: "auto", quality: "auto", fov: 72, thirdPerson: false, hints: true, haptics: true,
  master: 0.8, music: 0.6, effects: 0.8, ambience: 0.7, look: null, keys: {},
};
/** Merge saved settings of any age: unknown fields are dropped and wrong types fall back. */
export function readSettings(saved: unknown): Settings {
  const out = structuredClone(DEFAULT_SETTINGS) as unknown as Record<string, unknown>;
  if (saved && typeof saved === "object") {
    for (const key of Object.keys(out)) {
      const v = (saved as Record<string, unknown>)[key];
      if (v !== undefined && (typeof v === typeof out[key] || key === "look")) out[key] = v;
    }
  }
  if (!isLanguage(out.language)) out.language = "auto";
  return out as unknown as Settings;
}

export interface FigureView { worn: Worn; held: string | null; offhand: string | null; /** Where it looks, -1..1 to the side and up. */ lookX: number; lookY: number }

/** Small interface sounds, voiced by src/audio. */
export type UiCue = "move" | "open" | "close" | "pick" | "drop" | "make" | "deny" | "look" | "slot" | "start";

export interface UiHost {
  command(command: Command): void;
  worlds: WorldsHost;
  friends: FriendsHost;
  signIn(reason: "save" | "multiplayer"): void;
  pickLook(style: StyleId): void;
  freeLooks?(): void;
  /** Solo postcards can include the seed. A shared world includes only a game link. */
  postcard?: {
    capture(style: StyleId, signal: AbortSignal): Promise<ImageBitmap | null>;
    share(image: Blob): Promise<void>;
    finish?(temporary: readonly StyleId[]): void;
  };
  /** Called after every change with the full settings; `changed` names the field. */
  settings(settings: Settings, changed: keyof Settings): void;
  /** The player left every screen and wants to play. Runs inside a click when there was one. */
  resume(): void;
  leave(): void;
  wake(): void;
  /** The block in front comes to hand. */
  match?(): void;
  /** The last things used, newest first, for the top of the Creative list. */
  recent?(): readonly string[];
  /** Paints the player with what they wear into a canvas of the pack page, once a frame while it is open. Without it a flat figure stands there. */
  figure?(canvas: HTMLCanvasElement, look: FigureView): void;
  /** What the almanac remembers of this player. Null where nobody counts, such as in Creative. */
  almanac?(): readonly AlmanacView[] | null;
  cue?(cue: UiCue): void;
  /** The platform holds the game, under its own menu for instance. The keys stay still until it lets go. */
  paused?(): boolean;
}

/** The interface has already asked the second question before `remove`. */
export interface WorldsHost {
  open(id: string): void;
  create(choice: NewWorldChoice): void;
  rename(id: string, name: string): void;
  swap?(id: string, expected: string): void;
  remove(id: string): void;
  /** Shares the seed, not the buildings. Runs inside the click. */
  share(id: string): void;
}
export interface FriendsHost {
  /** A new shared world, or a copy of a solo one. */
  open(choice: NewWorldChoice | { bring: string }): void;
  join(code: string): void;
  forget(code: string): void;
  party(): void;
  /** Runs inside the click. */
  invite(): void;
  lock(on: boolean): void;
  sendAway(id: number): void;
  forgive(): void;
  remove(): void;
  emote(id: string): void;
  ping(kind: string): void;
}

/**
 * Where a world point lands on screen. Uses the same angles as InputHub: yaw 0 looks toward -Z and grows to the left.
 */
export function projectGoal(
  target: { x: number; y: number; z: number },
  camera: { x: number; y: number; z: number; yaw: number; pitch: number; fov: number },
  aspect: number,
): GoalMarker {
  const dx = target.x - camera.x, dy = target.y - camera.y, dz = target.z - camera.z;
  const cy = Math.cos(camera.yaw), sy = Math.sin(camera.yaw), cp = Math.cos(camera.pitch), sp = Math.sin(camera.pitch);
  const right = dx * cy - dz * sy;
  const flat = -dx * sy - dz * cy;
  const forward = flat * cp + dy * sp;
  const up = dy * cp - flat * sp;
  // fov may be given in degrees or radians; no game camera is narrower than 7 degrees.
  const f = 1 / Math.tan((camera.fov > 7 ? camera.fov * Math.PI / 180 : camera.fov) / 2);
  const depth = Math.max(0.01, Math.abs(forward));
  return { x: (right / depth) * f / aspect, y: (up / depth) * f, behind: forward <= 0.05, distance: Math.hypot(dx, dy, dz) };
}
