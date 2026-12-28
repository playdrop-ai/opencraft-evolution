/** Where shared worlds live between rooms. The room only knows this interface, so it runs the same with or without a database. */
import type { Mode } from "../../src/sim";
import type { SavedMember } from "../member";

export interface WorldInfo {
  code: string; owner: string; name: string; seed: number; gen: number; mode: Mode;
}
/** Everything about a world that is neither blocks nor makers. */
export interface WorldState {
  tick: number; dayTick: number; days: number; rng: number; nextId: number; editHash: number;
  waylamps: unknown[]; creatures: unknown[]; drops: unknown[]; wet: [number, number, number][];
  /** Sand about to fall; leaves about to wither, plants that grow and kegs that burn, each with the tick it is due. */
  loose: number[][]; dying: number[][]; grows: number[][]; kegs: number[][];
  door?: Door;
}
/** Who may come in. It is stored with the world, because every room ends within four hours and the door must not open then. */
export interface Door {
  /** Account of whoever locked it, "" while it is open. */
  shut: string;
  /** Accounts that were sent away. */
  out: string[];
  /** Accounts inside at the time, so they can follow a locked world to its next room. */
  inside: string[];
  /** Accounts that went home a moment ago, and when. Rooms before 1.0.1 did not write it. */
  left?: [id: string, at: number][];
}
/** One 128 x 128 block square of the world. */
export interface RegionData {
  /** "rx,rz" */
  key: string;
  /** Same format as a solo save, holding only the cells of this square. */
  edits: Uint8Array;
  /** Chests and furnaces in this square as JSON. */
  boxes: string;
}
export interface StoredWorld extends WorldInfo {
  /** Clients that saw this epoch and revision need not download the world again. */
  epoch: string; rev: number;
  state: WorldState | null;
  regions: RegionData[];
}
export interface SaveBatch {
  epoch: string; rev: number; state: WorldState;
  /** Only squares that changed. One without edits, chests or furnaces is removed. */
  regions: RegionData[];
  members: { userId: string; data: SavedMember }[];
}

/** `full`: this world has no room to grow, see SaveResult. "old": an earlier or a later server wrote it in a way this one cannot read. */
export type OpenResult = { ok: true; world: StoredWorld; full: boolean } | { ok: false; why: "missing" | "busy" | "old" | "version" };
export type CreateResult = "ok" | "taken" | "too_many" | "full";
export interface SaveResult {
  /** Another room took the world over: nothing was written, and this one must stop. */
  lost: boolean;
  /** There is no room for this world to grow. The batch was written all the same; the room must let nothing grow from now on. */
  full: boolean;
}

export interface WorldStore {
  /** False when nothing outlives the process. */
  readonly durable: boolean;
  /** Reads a world and reserves it for `room`, so two rooms never write the same one. */
  open(code: string, room: string): Promise<OpenResult>;
  /** Worlds on land of another shape (`gen`) do not count toward the most one person may own: their gates never open here, so nobody could make room. */
  create(world: WorldInfo, epoch: string, room: string): Promise<CreateResult>;
  /**
   * Writes the whole batch and renews the reservation. Whoever opens the world later finds all of it or nothing of it,
   * because what is missing in one place may be in another. When it throws, the next batch must hold everything this one did.
   */
  save(code: string, room: string, batch: SaveBatch): Promise<SaveResult>;
  release(code: string, room: string): Promise<void>;
  member(code: string, userId: string): Promise<SavedMember | null>;
  /** Codes of the worlds this person made on land of this shape, so somebody at the limit can be told which ones they are. */
  owned(owner: string, gen: number): Promise<string[]>;
  /** Deletes a world for good. Only the room that holds it may. */
  remove(code: string, room: string): Promise<void>;
}

/** Reservations outlive a crashed room by this long at most. */
export const LEASE_MS = 45_000;
/** Worlds one person may own. */
export { WORLDS_EACH } from "../../src/net/limits";
