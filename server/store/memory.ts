/** Worlds kept in this process only. Used when the game has no database, and by tests. */
import type { SavedMember } from "../member";
import { LEASE_MS, WORLDS_EACH, type CreateResult, type OpenResult, type RegionData, type SaveBatch, type SaveResult, type StoredWorld, type WorldInfo, type WorldStore } from "./types";

interface Kept { world: Omit<StoredWorld, "regions">; regions: Map<string, RegionData>; members: Map<string, SavedMember>; room: string; until: number; touched: number }

export class MemoryStore implements WorldStore {
  readonly durable: boolean = false;
  private readonly worlds = new Map<string, Kept>();
  /** `most` worlds are kept; the ones nobody used for longest go first, because memory is all there is. */
  constructor(private readonly most = 24, private readonly now: () => number = Date.now) {}

  private held(k: Kept, room: string): boolean { return k.room !== "" && k.room !== room && k.until > this.now(); }

  async open(code: string, room: string): Promise<OpenResult> {
    const k = this.worlds.get(code);
    if (!k) return { ok: false, why: "missing" };
    if (this.held(k, room)) return { ok: false, why: "busy" };
    k.room = room; k.until = this.now() + LEASE_MS; k.touched = this.now();
    return { ok: true, world: structuredClone({ ...k.world, regions: [...k.regions.values()] }), full: false };
  }
  async create(world: WorldInfo, epoch: string, room: string): Promise<CreateResult> {
    if (this.worlds.has(world.code)) return "taken";
    // Without a pause between counting and adding, or several asked for in the same moment would all pass.
    if ([...this.worlds.values()].filter((k) => k.world.owner === world.owner && k.world.gen === world.gen).length >= WORLDS_EACH) return "too_many";
    if (this.worlds.size >= this.most) {
      const idle = [...this.worlds].filter(([, k]) => !this.held(k, "")).sort((a, b) => a[1].touched - b[1].touched)[0];
      if (!idle) return "full";
      this.worlds.delete(idle[0]);
    }
    this.worlds.set(world.code, { world: { ...world, epoch, rev: 0, state: null }, regions: new Map(), members: new Map(), room, until: this.now() + LEASE_MS, touched: this.now() });
    return "ok";
  }
  async save(code: string, room: string, batch: SaveBatch): Promise<SaveResult> {
    const k = this.worlds.get(code);
    if (!k || k.room !== room) return { lost: true, full: false };
    const b = structuredClone(batch);
    for (const r of b.regions) if (r.edits.length || r.boxes) k.regions.set(r.key, r); else k.regions.delete(r.key);
    for (const m of b.members) k.members.set(m.userId, m.data);
    k.world.epoch = b.epoch; k.world.rev = b.rev; k.world.state = b.state;
    k.until = this.now() + LEASE_MS; k.touched = this.now();
    return { lost: false, full: false };
  }
  async release(code: string, room: string): Promise<void> { const k = this.worlds.get(code); if (k?.room === room) { k.room = ""; k.until = 0; } }
  async owned(owner: string, gen: number): Promise<string[]> { return [...this.worlds].filter(([, k]) => k.world.owner === owner && k.world.gen === gen).map(([code]) => code); }
  async remove(code: string, room: string): Promise<void> { if (this.worlds.get(code)?.room === room) this.worlds.delete(code); }
  async member(code: string, userId: string): Promise<SavedMember | null> { return structuredClone(this.worlds.get(code)?.members.get(userId) ?? null); }
}
