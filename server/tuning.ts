/** Limits and timings of a room. Tests shorten the clocks here; nothing in a client's message can. */
export const TUNING = {
  /** The host ends every room after four hours. We hand over a little earlier, on our own terms. */
  lifetimeMs: 4 * 3600_000 - 120_000,
  /** Warnings before that, in milliseconds left. */
  warnAt: [10 * 60_000, 60_000] as readonly number[],
  /** Time clients get to leave after the hand-over message. */
  farewellMs: 2500,
  saveEveryMs: 8000,
  /** Somebody leaving or locking the door is stored soon, but this far apart however often it happens. */
  hurryMs: 1000,
  /** How long a room that ends goes on trying to save when the database fails. Nobody will try again later. */
  lastTryMs: 20_000,
  holdSeconds: 60,
  helloMs: 10_000,
  /** How long a room waits for the next slice of the world its founder brings, and for all of it. */
  bringMs: 40_000,
  bringMostMs: 5 * 60_000,
  /** How long others wait at a new world for the one whose request has opened it. */
  founderMs: 6000,
  /** How long whoever knocks at a deleted world is told that it was deleted. */
  goneMs: 10 * 60_000,
  /** Largest solo world a founder may bring along. */
  bringBytes: 3 * 2 ** 20,
  /** Cells that may differ from the generated land. Past it, only what was already changed can change again. */
  cells: 150_000,
  /** Chests and furnaces that may stand in one world. Full chests are the largest thing a world stores, some 1000 bytes each. */
  boxes: 2000,
  /** Tame creatures that may live in one world, some 150 bytes each. */
  tame: 400,
  /** How long whoever was inside a locked world may still follow it to its next room: from the opening of that room when the last one ended with them in it, otherwise from when they left. */
  followMs: 3 * 60_000,
  /** Steps in a row that may go wrong before the world is handed to a fresh room, about ten seconds. */
  wrongSteps: 200,
  /** Milliseconds of land generation allowed in one 50 ms step. */
  landMs: 5,
  /** Bytes that may wait for a client that does not read. A whole world is far below it. */
  unreadBytes: 4 * 2 ** 20,
};
export type Tuning = typeof TUNING;
