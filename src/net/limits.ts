/** Numbers both ends of the wire must agree on. Raise NET_VERSION whenever a message changes shape. */
import { BLOCKS } from "../content/blocks";
import { CREATURE_KINDS } from "../content/creatures";
import { ITEMS } from "../content/items";
import { RECIPES } from "../content/recipes";

// Rooms send the intended target of a melee strike so guests can time contact.
export const NET_VERSION = 7;
export const ROOM_NAME = "world";
export const MAX_MAKERS = 8;
/** Saved shared worlds per owner on the current terrain generation. */
export const WORLDS_EACH = 5;

/** The host drops a client above 30 messages a second; we stay well under it whatever happens. */
export const CLIENT_RATE = 18;
/** Input ticks per message: 60 / 4 = 15 messages a second, which leaves three for everything else. */
export const BATCH_TICKS = 4;
/** Most input ticks one message may carry, so a stalled tab cannot replay a whole minute at once. */
export const MAX_BATCH = 48;
/** Most orders one message may carry: moves of stacks, crafting and the like. */
export const MAX_ORDERS = 16;
/**
 * Longest hole in a line that is made good, in ticks: ten seconds. The page plays on meanwhile and keeps what it cannot send, and the room keeps what then comes
 * at once. After as long without a word from the room the page takes the line for a dead one.
 */
export const LONGEST_HOLE = 600;
/** Largest frame a client may send. The host allows 512 KiB; ours never come close outside a world upload. */
export const MAX_CLIENT_FRAME = 400 * 1024;
/** World data travels in slices of this size, one per server step. */
export const PART_BYTES = 48 * 1024;

/** The server steps the world every 3 ticks (20 Hz) and sends a picture of it every second step (10 Hz). */
export const STEP_TICKS = 3;
export const SNAP_STEPS = 2;
export const SNAP_TICKS = STEP_TICKS * SNAP_STEPS;

/** Seconds a dropped maker's place is held. */
export const SEAT_HOLD = 60;
/** Farthest a ping can be set from the maker who sets it. */
export const PING_RANGE = 64;
/** Makers use ids 11 to 18; creatures and drops start at 100. On a client its own maker is always 1. */
export const FIRST_MAKER = 11;
export const FIRST_OTHER = 100;

/**
 * Reasons a room closes one connection for good. They sit clear of the codes Colyseus uses itself. `kicked` is a decision of the keeper and nothing
 * else: it takes the world off the player's list. `nonsense` says that the room could not follow this client.
 */
export const CLOSE = { replaced: 4100, version: 4101, kicked: 4102, silent: 4103, moved: 4104, upload: 4105, removed: 4106, nonsense: 4107 } as const;

/**
 * Items, recipes and creatures cross the wire as positions in their tables, so both ends must have the same tables. A
 * browser holding an older build than the room is told to reload instead of seeing the wrong items.
 */
export const CONTENT_MARK: number = (() => {
  let h = 0x811c9dc5;
  const add = (s: string) => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); h = Math.imul(h ^ 0xff, 0x01000193); };
  for (const b of BLOCKS) add(b.key);
  for (const i of ITEMS) add(i.key);
  for (const r of RECIPES) add(r.id);
  for (const k of CREATURE_KINDS) add(k);
  return h >>> 0;
})();
