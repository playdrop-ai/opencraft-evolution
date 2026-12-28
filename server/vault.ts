/** Saves one world bit by bit while it is being played, and never lets a storage problem reach the game. */
import type { SharedSim } from "./shared-sim";
import { note, reason, worldMark } from "./log";
import { boxesBySquare, regionsToSave, squareOf, stateOf } from "./keeping";
import { saveMember, type Member, type SavedMember } from "./member";
import type { Door, SaveResult, WorldStore } from "./store/types";
import type { CellChange } from "../src/net/edits";

/** "failing": nothing is kept at the moment. "lost": another room has this world. */
export type Health = "ok" | "failing" | "lost";
/** What only the room knows about the moment a save is taken. */
export interface Moment { epoch: string; rev: number; members: readonly Member[]; door: Door }

export class Vault {
  health: Health = "ok";
  private readonly dirty = new Set<string>();
  private boxes = new Map<string, string>();
  /** Makers who left since the last save, newest state of each. */
  private readonly left = new Map<string, SavedMember>();
  private running: Promise<void> | null = null;
  private waiting: Promise<void> | null = null;
  /** For the log: saves since the room began, and how long the slowest took. */
  readonly saves = { done: 0, failed: 0, slowest: 0 };
  private failing: { since: number; tries: number } | null = null;

  constructor(readonly store: WorldStore, private readonly code: string, private readonly room: string, private readonly sim: SharedSim, private readonly look: () => Moment) { this.boxes = boxesBySquare(sim); }

  touched(cells: readonly CellChange[]): void { for (const c of cells) this.dirty.add(squareOf(c.x, c.z)); }
  /** Marks everything for the next save, for a world that has just been brought in. */
  touchedAll(): void { for (const e of this.sim.land.edits.list()) this.dirty.add(squareOf(e.cx * 16, e.cz * 16)); this.boxes.clear(); }
  leaves(m: Member): void { this.left.set(m.userId, saveMember(m)); }

  /** State a maker left behind, from this room if it was here a moment ago, otherwise from the store. */
  async recall(userId: string): Promise<SavedMember | null> { return this.left.get(userId) ?? this.store.member(this.code, userId); }

  /**
   * Resolves once the world as it is now, or as it was a little later, has been written or could not be. Never rejects.
   * One save is under way and one waits at most; the waiting one is taken when its turn comes, so however long the
   * database hangs, only a single copy of the world is held for it.
   */
  save(): Promise<void> {
    if (this.health === "lost") return this.idle();
    if (!this.running) return (this.running = this.write().finally(() => { this.running = null; }));
    return (this.waiting ??= this.running.then(() => { this.waiting = null; return this.save(); }));
  }
  /** The last save of a room. A database that stumbles gets `ms` to come back, because nobody will try again later. */
  async saveForGood(ms: number): Promise<void> {
    for (const end = performance.now() + ms; ;) {
      await this.save();
      if (this.health !== "failing") return;
      if (performance.now() >= end) break;
      await new Promise((done) => setTimeout(done, Math.min(1000, ms / 4)));
    }
    note("error", "ended_unsaved", { ...this.names(), lost: this.failing ? `${Math.round((performance.now() - this.failing.since) / 1000)}s` : undefined });
  }
  /** Resolves when nothing is being written and nothing waits. */
  private async idle(): Promise<void> { for (let p; (p = this.waiting ?? this.running);) await p; }

  private async write(): Promise<void> {
    const { epoch, rev, members, door } = this.look(), boxes = boxesBySquare(this.sim), from = performance.now();
    for (const key of new Set([...boxes.keys(), ...this.boxes.keys()])) if (boxes.get(key) !== this.boxes.get(key)) this.dirty.add(key);
    this.boxes = boxes;
    const keys = [...this.dirty], left = [...this.left], again = () => { for (const k of keys) this.dirty.add(k); };
    this.dirty.clear();
    let r: SaveResult;
    try {
      r = await this.store.save(this.code, this.room, {
        epoch, rev, state: { ...stateOf(this.sim), door }, regions: regionsToSave(this.sim, keys, boxes),
        members: [...left.filter(([id]) => !members.some((m) => m.userId === id)).map(([userId, data]) => ({ userId, data })), ...members.map((m) => ({ userId: m.userId, data: saveMember(m) }))],
      });
    } catch (e) {
      // Nobody knows whether it counts. The next save holds all of this again, so it does not matter.
      this.health = "failing"; again();
      this.saves.failed++; this.failing ??= { since: from, tries: 0 }; this.failing.tries++;
      note("error", "save_failed", { ...this.names(), tries: this.failing.tries, for: `${Math.round((performance.now() - this.failing.since) / 1000)}s`, why: reason(e) });
      return;
    }
    if (r.lost) { this.health = "lost"; again(); note("error", "world_lost", this.names()); return; }
    if (this.failing) note("info", "saving_again", { ...this.names(), tries: this.failing.tries, after: `${Math.round((performance.now() - this.failing.since) / 1000)}s` });
    this.failing = null; this.saves.done++; this.saves.slowest = Math.max(this.saves.slowest, Math.round(performance.now() - from));
    this.health = "ok"; this.sim.land.tight = r.full;
    for (const [id, data] of left) if (this.left.get(id) === data) this.left.delete(id);
  }
  private names(): { room: string; world: string } { return { room: this.room, world: worldMark(this.code) }; }

  /** A confirmed deletion ends the world. If the reply is lost, the next save verifies that this room still owns it. */
  async remove(): Promise<void> {
    while (this.running || this.waiting) await this.idle();
    if (this.health === "lost") throw new Error("another room has this world");
    // It takes its turn like a save. One that is wanted meanwhile comes after it, and finds either no world or everything as it was.
    let failed: { e: unknown } | null = null;
    await (this.running = this.store.remove(this.code, this.room).then(() => { this.health = "lost"; }, (e: unknown) => { failed = { e }; }).finally(() => { this.running = null; }));
    if (failed) throw (failed as { e: unknown }).e;
  }
  async release(): Promise<void> {
    await this.idle();
    if (this.health !== "lost") try { await this.store.release(this.code, this.room); } catch (e) { note("warn", "not_released", { ...this.names(), why: reason(e) }); }
  }
}
