/**
 * Achievements. The game only shows us its running totals; what counts is decided here, and catalogue.json lists the same
 * goals (a test compares them). Keys are permanent once a version is published.
 */
import { TIERED_KINDS, TIERS } from "../content/items";
import type { CloudSaves } from "./cloud/store";
import type { Host } from "./host";
import type { PlaydropSdk } from "./sdk";
import { within } from "./signal";

/** The part of the simulation we read. `Sim` fits as it is. */
export interface Progress {
  readonly mode: "journey" | "workshop";
  readonly stats: {
    readonly placed: number; readonly rekindled: number; readonly dawns: number;
    readonly made: Readonly<Record<string, number>>; readonly found: Readonly<Record<string, number>>; readonly placedOf: Readonly<Record<string, number>>;
    readonly smelted: Readonly<Record<string, number>>;
  };
  /** The four of the ring have the indexes 0 to 3. The one far below comes after them and is not part of "all four". */
  readonly waylamps: readonly { readonly state: string; readonly index?: number }[];
  readonly cards: { readonly size: number };
}
export interface Goal {
  key: string; name: string; text: string;
  /** 1 is a plain achievement, more shows a progress bar. */
  total: number;
  have(p: Progress): number;
  /** Also counts in Creative, where every block is free. */
  anyMode?: boolean;
  /** Everybody in a shared world sees the same lamps, so they count for those who were there when one was lit. */
  common?: boolean;
}
const sum = (from: Readonly<Record<string, number>>, ...keys: string[]) => keys.reduce((n, k) => n + (from[k] ?? 0), 0);
const RING = 4;
const lit = (p: Progress) => p.waylamps.filter((w) => w.state === "lit" && (w.index ?? 0) < RING).length;
const tools = (kind: string, ...tiers: readonly string[]) => tiers.map((t) => `${t}_${kind}`);

/** The keys have been the same since the first version, and some of them still speak of the things of that time. Players never see a key. */
export const GOALS: readonly Goal[] = [
  { key: "first_pick", name: "Something to Dig With", text: "Make your first pickaxe.", total: 1, have: (p) => sum(p.stats.made, ...tools("pickaxe", ...TIERS)) },
  { key: "camp_light", name: "A Light Left On", text: "Set your first torch or lantern.", total: 1, have: (p) => sum(p.stats.placedOf, "torch", "lantern") },
  { key: "first_dawn", name: "Still Here at Dawn", text: "Get through your first night.", total: 1, have: (p) => p.stats.dawns },
  { key: "clay_kiln", name: "Fired Up", text: "Build a furnace.", total: 1, have: (p) => sum(p.stats.placedOf, "furnace") },
  { key: "pond_resin", name: "Red Hot", text: "Smelt your first iron ingot.", total: 1, have: (p) => sum(p.stats.smelted, "iron_ingot") },
  { key: "lamps_woken_10", name: "Not on My Watch", text: "Light 10 dimmed torches or lanterns again in one world.", total: 10, have: (p) => p.stats.rekindled },
  { key: "cards_40", name: "Well Read", text: "Know 40 recipes in one world.", total: 40, have: (p) => p.cards.size },
  { key: "wayspark", name: "Morning in a Bottle", text: "Make a Wayspark.", total: 1, have: (p) => sum(p.stats.made, "wayspark") },
  { key: "first_waylamp", name: "One Against the Dark", text: "Light a Waylamp.", total: 1, have: lit, common: true },
  { key: "all_waylamps", name: "Four Fires", text: "Light all four Waylamps in one world.", total: 4, have: lit, common: true },
  { key: "skysteel_tool", name: "The Hard Way", text: "Make any diamond tool.", total: 1, have: (p) => sum(p.stats.made, ...TIERED_KINDS.map((k) => `diamond_${k}`)) },
  { key: "blocks_1000", name: "Block by Block", text: "Place 1,000 blocks in one world.", total: 1000, have: (p) => p.stats.placed, anyMode: true },
  { key: "dawns_10", name: "Ten Good Mornings", text: "See 10 dawns in one world.", total: 10, have: (p) => p.stats.dawns },
  // The end of the story, so the catalogue keeps it hidden until somebody has done it.
  { key: "deep_lamp", name: "Nobody Wrote It Down", text: "Wake the fifth lamp, deep under your camp.", total: 1, have: (p) => p.waylamps.filter((w) => w.state === "lit" && w.index === RING).length, common: true },
];

/** PlayDrop limits how fast these calls may come. */
const SPACING = 250;
/** A goal that was refused waits this long, and twice as long each time, up to eight minutes. */
const PAUSE = 30_000, LONGEST = PAUSE * 16;
/** A call without an answer counts as refused after this long, or it would hold up all the others for good. */
const PATIENCE = 20_000;

export class Goals {
  private sent = new Map<string, number>();
  private sdk: PlaydropSdk | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** When the timer rings, when the last call was made, and whether one is under way. */
  private due = 0; private lastAt = -Infinity; private busy = false;
  /** Goals that were refused: how often, and when each is worth another try. One key that never works must not hold up the others. */
  private refused = new Map<string, { times: number; until: number }>();
  /** Goals refused since the last call that worked. With two of them it is the network or the rate limit, not the goal. */
  private row = new Set<string>();
  private player = 0;

  constructor(private readonly saves: CloudSaves, private readonly host: Host) {
    host.onPhase.on(() => this.kick());
  }
  /**
   * Cheap enough for once a second. Progress never goes down, so a new world cannot undo an old one. `present`: this
   * player had a part in what the world as a whole has reached. Always so in a solo world.
   */
  look(p: Progress, present = true): void {
    for (const g of GOALS) {
      if ((p.mode !== "journey" && !g.anyMode) || (g.common && !present)) continue;
      const have = Math.min(g.total, g.have(p));
      if (have > this.saves.goal(g.key)) this.saves.raiseGoal(g.key, have);
    }
    this.kick();
  }
  /** Another player, or the first contact with the host: everything reached so far is sent again. Repeats are harmless. */
  start(sdk: PlaydropSdk): void {
    this.sdk = sdk; this.player++;
    this.sent.clear(); this.refused.clear(); this.row.clear();
    this.kick();
  }

  /** The goal to send next: one that was never refused, or else the one whose turn comes first. */
  private next(): Goal | undefined {
    const wait = (g: Goal) => this.refused.get(g.key)?.until ?? 0;
    return GOALS.filter((g) => this.saves.goal(g.key) > (this.sent.get(g.key) ?? 0)).sort((a, b) => wait(a) - wait(b))[0];
  }
  kick(): void {
    const g = this.busy || !this.sdk || this.host.phase !== "play" ? undefined : this.next();
    if (!g) return;
    const due = Math.max(Date.now() + SPACING, this.lastAt + (this.row.size > 1 ? PAUSE : SPACING), this.refused.get(g.key)?.until ?? 0);
    if (this.timer) { if (this.due <= due) return; clearTimeout(this.timer); }
    this.due = due;
    this.timer = setTimeout(() => { this.timer = null; void this.send(); }, due - Date.now());
  }
  private async send(): Promise<void> {
    const g = this.next(), player = this.player;
    if (!g || this.host.phase !== "play") return;                             // the next phase or the next look starts it again
    const n = this.saves.goal(g.key);
    this.busy = true;
    try {
      const { achievements } = this.sdk!;
      await within<unknown>(g.total === 1 ? achievements.unlock(g.key) : achievements.setProgressAtLeast(g.key, n), PATIENCE, "achievement_timeout");
      if (player === this.player) { this.sent.set(g.key, n); this.refused.delete(g.key); this.row.clear(); }
    } catch {
      // Rate limit, no network or an unpublished key: the total is in the save, so nothing is lost by waiting.
      if (player === this.player) {
        const times = (this.refused.get(g.key)?.times ?? 0) + 1;
        this.refused.set(g.key, { times, until: Date.now() + Math.min(LONGEST, PAUSE * 2 ** (times - 1)) }); this.row.add(g.key);
      }
    }
    this.busy = false; this.lastAt = Date.now(); this.kick();
  }
}
