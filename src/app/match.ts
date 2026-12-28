/** Look at a block and it comes to hand. Here is decided what that takes; the orders themselves are the ones the pack uses. */
import { BAR, PACK, type BlockState, type Command } from "../contract";
import { blockDef } from "../content/blocks";
import { ITEMS, itemDef } from "../content/items";
import type { GameMode, Slot } from "../ui";

const BY_BLOCK = new Map(ITEMS.flatMap((i) => (i.places ? [[i.places, i.key] as const] : [])));
/** The item that sets this block down, or null for what nobody can carry, such as bedrock. */
export const itemOfBlock = (state: BlockState): string | null => BY_BLOCK.get(blockDef(state).key) ?? null;

export type Match =
  /** It lies in the bar already. */
  | { do: "select"; slot: number }
  /** It comes to the bar with this order, and the hand goes to it as soon as it is there. */
  | { do: "fetch"; item: string; command: Command }
  /** The player has none. `name` is an item or a block key. */
  | { do: "none"; name: string };

export function matchOf(state: BlockState, slots: readonly Slot[], slot: number, mode: GameMode): Match {
  const item = itemOfBlock(state);
  if (!item) return { do: "none", name: blockDef(state).key };
  if (slots[slot]?.item === item) return { do: "select", slot };
  // Neither what is worn nor what lies in the grid comes to hand.
  const at = slots.findIndex((s, i) => i < PACK && s?.item === item);
  if (at >= 0 && at < BAR) return { do: "select", slot: at };
  if (mode === "workshop") return { do: "fetch", item, command: { type: "take", item, count: itemDef(item)!.stack } };
  if (at < 0) return { do: "none", name: item };
  // The hand if it is empty, else a free slot, else what is in hand goes where this came from.
  const free = slots.findIndex((s, i) => !s && i < BAR), to = !slots[slot] ? slot : free >= 0 ? free : slot;
  return { do: "fetch", item, command: { type: "moveStack", from: at, to, count: slots[at]!.count } };
}

/** The hand follows an item that is on its way to the bar. In a room the answer may take a moment, and a tick always does. */
export class Reach {
  private item: string | null = null; private until = 0;
  want(item: string, now: number): void { this.item = item; this.until = now + 1500; }
  drop(): void { this.item = null; }
  /** The slot to take in hand now, or -1. */
  arrived(slots: readonly Slot[], now: number): number {
    if (!this.item) return -1;
    const at = slots.findIndex((s, i) => i < BAR && s?.item === this.item);
    if (at >= 0 || now > this.until) this.item = null;
    return at;
  }
}

/** The last nine things that were set down or taken from the Creative list, newest first. */
export class Recent {
  static readonly MOST = 9;
  list: readonly string[];
  constructor(saved?: unknown) { this.list = Array.isArray(saved) ? [...new Set(saved.filter((k): k is string => typeof k === "string" && !!itemDef(k)))].slice(0, Recent.MOST) : []; }
  use(item: string): boolean {
    if (this.list[0] === item || !itemDef(item)) return false;
    this.list = [item, ...this.list.filter((k) => k !== item)].slice(0, Recent.MOST);
    return true;
  }
}
