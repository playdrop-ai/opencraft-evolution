import type { InputHub } from "../../input/hub";
import type { Nav } from "../../input/actions";
import type { ShowIcon } from "../pictures";
import type { CrewView, HomeView, HudState, LookStatus, MapView, Question, Settings, UiHost } from "../model";
import type { PackPlace } from "../sizes";
import type { StyleId } from "../../contract";

/** What every screen may read. One object owned by GameUI, always current. */
export interface UiContext {
  readonly host: UiHost;
  readonly hub: InputHub;
  /** Puts the picture of an item into an <img>. Pages use it through Pictures, which knows what is in view. */
  showIcon: ShowIcon;
  state: HudState;
  settings: Settings;
  look: StyleId;
  /** Look asked for while it is still warming. */
  queued: StyleId | null;
  looks: Record<StyleId, LookStatus>;
  map: MapView | null;
  /** The player's worlds, their save and the ways to friends. */
  home: HomeView;
  /** Set while the player stands in a shared world. */
  crew: CrewView | null;
  layout: "wide" | "short" | "tall";
  hosted: boolean;
  /** A world is running behind the screen. */
  readonly playing: boolean;
  /** Squares for a pack page with this beside the pack, and the book open or shut. */
  sizeFor(place: PackPlace, book: boolean): void;
  set<K extends keyof Settings>(key: K, value: Settings[K]): void;
  go(screen: ScreenId): void;
  /** Leave screens and play. */
  close(): void;
  /** A second question over the open screen. Resolves to false for Back, and to null when it was taken away unanswered. */
  ask(question: Question): Promise<boolean | null>;
  cue(name: Parameters<NonNullable<UiHost["cue"]>>[0]): void;
}
export type JournalTab = "map" | "almanac" | "looks" | "settings" | "help" | "worlds" | "friends";
export type ScreenId = "" | "title" | "pause" | "faint" | "loading" | "signals" | "pack" | JournalTab;

/** A page inside the journal, or a full screen of its own. Built once, refreshed while visible. */
export interface Page {
  readonly el: HTMLElement;
  /** Called when shown and again after a language change. Build words here. */
  render(): void;
  /** Called every frame while visible. Must be cheap when nothing changed. */
  update?(): void;
  /** Return true when the page used the input itself. */
  nav?(nav: Nav): boolean;
  /** A key that means something only on this page. Return true when it did. */
  key?(e: KeyboardEvent): boolean;
  hide?(): void;
  /** The look has changed. Everything stays where it is, only the item pictures are others. Without it the page is drawn again. */
  repaint?(): void;
}
