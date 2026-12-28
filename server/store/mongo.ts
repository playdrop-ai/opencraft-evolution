/**
 * Shared worlds in MongoDB, one document per 128 x 128 block square, so building in one corner never rewrites the rest.
 *
 * MongoDB changes one document at a time, and PlayDrop does not promise transactions across several. A save touches many,
 * and what somebody owns is in one place only: a pack, a basket, the ground or the land. If the squares of one save met the
 * packs of another, things would be lost or there twice. So a save never writes over anything. It puts every square and
 * maker that changed down as a new document under a new name, and then one single update of the world's own document
 * names them all, together with the day. Before that update the old save is whole, after it the new one is. What is no
 * longer named is deleted afterwards, and what a room left lying when it died is deleted when the world is next opened.
 *
 * The game shares one gigabyte with every player's cloud save, so a full database stops new worlds long before it stops
 * anybody's save, and nothing is ever deleted to make room. A limit never holds back a part of a save either: it is written
 * whole and only answers that there is no room left, and the room then refuses whatever would make the world larger.
 */
import { CONTENT_MARK, NET_VERSION } from "../../src/net/limits";
import { note, reason, worldMark } from "../log";
import type { SavedMember } from "../member";
import { LEASE_MS, WORLDS_EACH, type CreateResult, type OpenResult, type RegionData, type SaveBatch, type SaveResult, type WorldInfo, type WorldState, type WorldStore } from "./types";

type Doc = Record<string, unknown>;
/** The few driver calls this file makes. The real `Db` fits; so does the small fake in the tests. */
export interface Collection {
  findOne(filter: Doc, options?: Doc): Promise<Doc | null>;
  find(filter: Doc, options?: Doc): { toArray(): Promise<Doc[]> };
  insertOne(doc: Doc, options?: Doc): Promise<unknown>;
  insertMany(docs: Doc[], options?: Doc): Promise<unknown>;
  updateOne(filter: Doc, change: Doc, options?: Doc): Promise<{ matchedCount: number }>;
  deleteOne(filter: Doc, options?: Doc): Promise<unknown>;
  deleteMany(filter: Doc, options?: Doc): Promise<unknown>;
  countDocuments(filter: Doc, options?: Doc): Promise<number>;
  createIndex(keys: Doc, options?: Doc): Promise<unknown>;
}
export interface Database { collection(name: string): Collection; command(c: Doc): Promise<Doc> }

export interface Quota {
  /**
   * Bytes in the whole database above which no new world is made, and above which existing ones stop growing. A room hears
   * of the second about a minute late at most, and what is built until then is still written. That is a matter of
   * kilobytes, and never more than the two or three megabytes the limits in tuning.ts allow a world at all; between this
   * number and the end of the gigabyte there are 144 MiB.
   */
  soft: number; hard: number;
  /** Most bytes of changes and baskets in one world. */
  world: number;
}
export const QUOTA: Quota = { soft: 700 * 2 ** 20, hard: 880 * 2 ** 20, world: 6 * 2 ** 20 };
/** The size of the database is asked for this often at most. */
const USAGE_AGE = 60_000;
/** Milliseconds one call may take. A room that is about to end waits for two saves, and has two minutes for everything. */
export const PATIENCE = 10_000;

/** The driver wraps binary data; take the plain bytes out whatever version it is. */
function bytesOf(v: unknown): Uint8Array {
  if (v instanceof Uint8Array) return new Uint8Array(v);
  const inner = (v as { buffer?: unknown; position?: number } | null)?.buffer;
  if (inner instanceof Uint8Array) return new Uint8Array(inner.subarray(0, (v as { position?: number }).position ?? inner.length));
  throw new Error("stored world data is not binary");
}
function inTime<T>(ms: number, work: Promise<T>): Promise<T> {
  return new Promise((done, failed) => {
    const t = setTimeout(() => failed(new Error(`the database did not answer within ${ms} ms`)), ms);
    work.then((v) => { clearTimeout(t); done(v); }, (e: unknown) => { clearTimeout(t); failed(e); });
  });
}
/** Best effort after an error. A silent database must not double the time a join takes. */
async function cleanup(work: Promise<unknown>): Promise<void> {
  await inTime(1000, work).catch(() => undefined);
}
// Reserve part of the room's deadline for transport. A late reply can never replace a newer save.
const deadline = (ms: number) => ({ maxTimeMS: Math.max(1, Math.floor(ms * 0.8)) });
/** Bound server execution as well as the time the player waits, even if a connection is lost. */
const patient = (c: Collection, ms: number): Collection => ({
  findOne: (f, o) => inTime(ms, c.findOne(f, { ...o, ...deadline(ms) })),
  find: (f, o) => ({ toArray: () => inTime(ms, c.find(f, { ...o, ...deadline(ms) }).toArray()) }),
  insertOne: (d) => inTime(ms, c.insertOne(d, deadline(ms))),
  insertMany: (d) => inTime(ms, c.insertMany(d, deadline(ms))),
  updateOne: (f, u) => inTime(ms, c.updateOne(f, u, deadline(ms))),
  deleteOne: (f) => inTime(ms, c.deleteOne(f, deadline(ms))),
  deleteMany: (f) => inTime(ms, c.deleteMany(f, deadline(ms))),
  countDocuments: (f) => inTime(ms, c.countDocuments(f, deadline(ms))),
  createIndex: (k) => inTime(ms, c.createIndex(k, deadline(ms))),
});
const isDuplicate = (e: unknown): boolean => (e as { code?: number } | null)?.code === 11000;

/** The current version of every square and maker. Each is a document called "<world>:<square or account>:<version>". */
interface Index { squares: Map<string, string>; makers: Map<string, string> }
/**
 * Bump EDITION before writing new kinds of things, even if their wire format is unchanged. Servers before this
 * field only accept indexes starting with "squares", so they leave a newer world's packs and chests alone.
 * A network change alone requires matching browsers while a room is running, never a reset of stored worlds.
 */
const EDITION = 2;
const stamp = { edition: EDITION, wire: NET_VERSION, content: CONTENT_MARK };
const leaseBuild = JSON.stringify(stamp);
// A reload can land on a newer server while the old one still reserves the player's seat.
// Give the old room a chance to save and close. readIndex still checks the actual data once released.
function closingLease(build: unknown): boolean {
  if (build == null || build === leaseBuild) return true;
  if (typeof build !== "string") return false;
  try {
    const previous = JSON.parse(build);
    if (previous.edition === EDITION && previous.content === CONTENT_MARK) {
      // The save format is unchanged. Let the previous protocol finish
      // its last save rather than asking an up-to-date client to reload.
      return Number.isInteger(previous.wire) && previous.wire >= 0 && previous.wire < NET_VERSION;
    }
    return Number.isInteger(previous.edition) && previous.edition >= 0 && previous.edition < EDITION;
  } catch { return false; }
}
const packIndex = (i: Index): string => JSON.stringify({ ...stamp, squares: Object.fromEntries(i.squares), makers: Object.fromEntries(i.makers) });
function readIndex(v: unknown): Index | "version" | "old" {
  if (typeof v !== "string") return "old";
  const legacy = v.startsWith('{"squares":');
  if (!legacy && !v.startsWith('{"edition":')) return "old";
  const obj = JSON.parse(v) as Doc;
  if (!legacy) {
    if (!Number.isSafeInteger(obj.edition) || Number(obj.edition) < 1) return "old";
    if (Number(obj.edition) > EDITION || (obj.edition === EDITION && obj.content !== CONTENT_MARK)) return "version";
  }
  // Missing keys do not mean an empty world. A bad index must never send every stored piece to cleanup.
  const parts = (value: unknown): Map<string, string> => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("bad world index");
    const entries = Object.entries(value);
    if (entries.some(([, name]) => typeof name !== "string" || !name)) throw new Error("bad world version");
    return new Map(entries);
  };
  return { squares: parts(obj.squares), makers: parts(obj.makers) };
}
/** Owner of a world that was removed. It cannot be opened and counts for nobody; only its pieces are still to be cleared away. */
const NOBODY = "";
/** Documents and bytes that go into one call. */
const TOGETHER = 100, TOGETHER_BYTES = 4 * 2 ** 20;
/** How many times PATIENCE a whole save may take. Its last call still ends before the reservation it began with. */
const SAVE_PATIENCE = 3;

/** What this process knows about a world one of its rooms holds. */
interface Held extends Index {
  room: string; owner: string;
  /** Bytes in each square. */
  sizes: Map<string, number>;
  /** Saves that were tried, over the whole life of the world. Only a higher one is ever taken, so one that arrives late changes nothing. */
  saves: number;
  /** Begins every version made while this room holds the world, so none is ever used twice. */
  mark: string;
  /** Documents that are no longer named, or never were. They go after the next save that is known to have been taken. */
  loose: { squares: Set<string>; makers: Set<string> };
}

export class MongoStore implements WorldStore {
  readonly durable = true;
  private readonly worlds: Collection; private readonly regions: Collection; private readonly members: Collection;
  private used = 0; private asked = -Infinity;
  private readonly held = new Map<string, Held>();
  /** Worlds whose room here has ended without being able to say so, and that room. The next one need not wait for it. */
  private readonly ended = new Map<string, string>();

  constructor(private readonly db: Database, private readonly quota: Quota = QUOTA, private readonly now: () => number = Date.now, private readonly patience = PATIENCE) {
    const open = (name: string) => patient(db.collection(name), patience);
    this.worlds = open("worlds"); this.regions = open("world_regions"); this.members = open("world_members");
  }
  /** Safe to run every time a room starts. */
  async prepare(): Promise<void> { await this.worlds.createIndex({ owner: 1 }); await this.regions.createIndex({ code: 1 }); await this.members.createIndex({ code: 1 }); }
  /** Worlds this process holds, for the log. */
  get holding(): number { return this.held.size; }

  /** Bytes in use, data and indexes. If the server will not say, assume there is room: the per-world limit still holds. */
  private async usage(): Promise<number> {
    if (this.now() - this.asked < USAGE_AGE) return this.used;
    this.asked = this.now();
    try { const s = await inTime(this.patience, this.db.command({ dbStats: 1, ...deadline(this.patience) })); this.used = Number(s.dataSize ?? 0) + Number(s.indexSize ?? 0); } catch { /* keep the last answer */ }
    return this.used;
  }
  /** Whether this world has to stop growing. */
  private async isFull(h: Held): Promise<boolean> {
    let total = 0;
    for (const n of h.sizes.values()) total += n;
    return total >= this.quota.world || await this.usage() > this.quota.hard;
  }
  private hold(code: string, room: string, owner: string, index: Index, saves: number): Held {
    const h: Held = { ...index, room, owner, sizes: new Map(), saves, mark: Math.random().toString(36).slice(2, 8).padEnd(6, "0"), loose: { squares: new Set(), makers: new Set() } };
    this.held.set(code, h);
    return h;
  }
  private drop(code: string, room: string): void { if (this.held.get(code)?.room === room) this.held.delete(code); }
  private free(code: string, room: string): Doc { return { _id: code, $or: [{ room: "" }, { room }, { room: this.ended.get(code) ?? room }, { until: { $lt: this.now() } }] }; }

  async open(code: string, room: string): Promise<OpenResult> {
    try {
      const got = await this.worlds.updateOne(this.free(code, room), { $set: { room, leaseBuild, until: this.now() + LEASE_MS, touched: this.now() } });
      this.ended.delete(code);
      const w = await this.worlds.findOne({ _id: code });
      if (!w) return { ok: false, why: "missing" };
      if (w.owner === NOBODY) { if (got.matchedCount) await this.clear(code); return { ok: false, why: "missing" }; }
      if (!got.matchedCount || w.room !== room) {
        return { ok: false, why: w.room && !closingLease(w.leaseBuild) ? "version" : "busy" };
      }
      const index = readIndex(w.parts);
      if (typeof index === "string") {
        await cleanup(this.release(code, room));
        return { ok: false, why: index };
      }
      const [docs, makers] = await Promise.all([this.regions.find({ code }).toArray(), this.members.find({ code }, { projection: { _id: 1 } }).toArray(), this.usage()]);
      const h = this.hold(code, room, String(w.owner), index, Number(w.saves ?? 0)), regions: RegionData[] = [];
      for (const d of docs) {
        const key = String(d.key);
        if (d._id !== `${code}:${key}:${index.squares.get(key)}`) { h.loose.squares.add(String(d._id)); continue; }
        const r = { key, edits: bytesOf(d.edits), boxes: String(d.boxes ?? "") };
        regions.push(r); h.sizes.set(key, r.edits.length + r.boxes.length);
      }
      // Land with holes in it would be saved with holes in it. It stays closed, and what is there stays as it is.
      if (regions.length !== index.squares.size) throw new Error(`${index.squares.size - regions.length} of ${index.squares.size} squares are missing`);
      const named = new Set([...index.makers].map(([id, v]) => `${code}:${id}:${v}`));
      for (const { _id } of makers) if (!named.delete(String(_id))) h.loose.makers.add(String(_id));
      if (named.size) note("error", "makers_missing", { world: worldMark(code), missing: named.size, of: index.makers.size });
      await this.tidy(h);
      return {
        ok: true, full: await this.isFull(h),
        world: {
          code, owner: String(w.owner), name: String(w.name), seed: Number(w.seed), gen: Number(w.gen), mode: w.mode === "workshop" ? "workshop" : "journey",
          epoch: String(w.epoch), rev: Number(w.rev), state: typeof w.state === "string" ? JSON.parse(w.state) as WorldState : null, regions,
        },
      };
    } catch (e) {
      // Nobody has it now, so whoever knocks next need not wait for the reservation to run out.
      await cleanup(this.release(code, room));
      throw e;
    }
  }
  async create(world: WorldInfo, epoch: string, room: string): Promise<CreateResult> {
    if (await this.worlds.findOne({ _id: world.code }, { projection: { _id: 1 } })) return "taken";
    if (await this.worlds.countDocuments({ owner: world.owner, gen: world.gen }) >= WORLDS_EACH) return "too_many";
    if (await this.usage() > this.quota.soft) return "full";
    const { code, ...rest } = world, index: Index = { squares: new Map(), makers: new Map() }, made = this.now();
    // Only the unplayed reservation of this exact attempt may be undone after a lost reply.
    const reservation = { _id: code, owner: world.owner, epoch, room, made, saves: 0 };
    try {
      await this.worlds.insertOne({ ...rest, ...reservation, rev: 0, state: null, parts: packIndex(index), leaseBuild, until: made + LEASE_MS, touched: made });
      // Several simultaneous requests can pass the initial count. Everyone keeps the same oldest worlds.
      const theirs = (await this.worlds.find({ owner: world.owner, gen: world.gen }, { projection: { _id: 1, made: 1 } }).toArray())
        .sort((a, b) => Number(a.made) - Number(b.made) || (String(a._id) < String(b._id) ? -1 : 1));
      const rank = theirs.findIndex((d) => d._id === code);
      if (rank < 0) throw new Error("the reservation is gone");
      if (rank >= WORLDS_EACH) { await this.worlds.deleteOne(reservation); return "too_many"; }
    } catch (e) {
      if (isDuplicate(e)) return "taken";
      await cleanup(this.worlds.deleteOne(reservation));
      throw e;
    }
    this.hold(code, room, world.owner, index, 0);
    return "ok";
  }

  /** See the top of this file. When it throws, nobody knows whether the save counts; the next one, which holds everything this one did, settles it. */
  async save(code: string, room: string, batch: SaveBatch): Promise<SaveResult> {
    const h = this.held.get(code), lost: SaveResult = { lost: true, full: false }, end = performance.now() + this.patience * SAVE_PATIENCE;
    if (h?.room !== room) return lost;
    // A removal whose reply was lost leaves the same room id on a tombstone. Never save into it.
    const lease = { _id: code, room, owner: h.owner };
    const mine = await this.worlds.updateOne(lease, { $set: { until: this.now() + LEASE_MS } });
    if (!mine.matchedCount) { this.drop(code, room); return lost; }

    const n = ++h.saves, version = `${h.mark}${n.toString(36)}`;
    const squares = new Map(h.squares), makers = new Map(h.makers), sizes = new Map(h.sizes), fresh = { squares: [] as Doc[], makers: [] as Doc[] }, old = { squares: [] as string[], makers: [] as string[] };
    for (const r of batch.regions) {
      const size = r.edits.length + r.boxes.length, before = squares.get(r.key);
      if (before) old.squares.push(`${code}:${r.key}:${before}`);
      if (size) { fresh.squares.push({ _id: `${code}:${r.key}:${version}`, code, key: r.key, edits: r.edits, boxes: r.boxes }); squares.set(r.key, version); sizes.set(r.key, size); } else { squares.delete(r.key); sizes.delete(r.key); }
    }
    for (const m of batch.members) {
      const before = makers.get(m.userId);
      if (before) old.makers.push(`${code}:${m.userId}:${before}`);
      fresh.makers.push({ _id: `${code}:${m.userId}:${version}`, code, userId: m.userId, data: JSON.stringify(m.data), touched: this.now() });
      makers.set(m.userId, version);
    }
    // Until this save is known to count, its documents are nobody's.
    const ids = { squares: fresh.squares.map((d) => String(d._id)), makers: fresh.makers.map((d) => String(d._id)) };
    for (const id of ids.squares) h.loose.squares.add(id);
    for (const id of ids.makers) h.loose.makers.add(id);
    await this.put(this.regions, fresh.squares, end); await this.put(this.members, fresh.makers, end);
    if (performance.now() > end) throw new Error("the save took too long");

    const done = await this.worlds.updateOne({ ...lease, saves: { $lt: n } }, { $set: { epoch: batch.epoch, rev: batch.rev, state: JSON.stringify(batch.state), parts: packIndex({ squares, makers }), saves: n, until: this.now() + LEASE_MS, touched: this.now() } });
    if (!done.matchedCount) {
      // Either another room has the world, or the driver sent this twice and the first time was enough.
      const w = await this.worlds.findOne(lease, { projection: { saves: 1 } });
      if (w && w.saves !== n) throw new Error("the save was not taken");
      if (!w) {
        this.drop(code, room);
        for (const [c, list] of [[this.regions, ids.squares], [this.members, ids.makers]] as const) try { if (list.length) await c.deleteMany({ _id: { $in: list } }); } catch { /* whoever has the world now clears them away when it is next opened */ }
        return lost;
      }
    }
    h.squares = squares; h.makers = makers; h.sizes = sizes;
    for (const id of ids.squares) h.loose.squares.delete(id);
    for (const id of ids.makers) h.loose.makers.delete(id);
    for (const id of old.squares) h.loose.squares.add(id);
    for (const id of old.makers) h.loose.makers.add(id);
    await this.tidy(h);
    return { lost: false, full: await this.isFull(h) };
  }
  private async put(to: Collection, docs: Doc[], end: number): Promise<void> {
    for (let i = 0; i < docs.length;) {
      if (performance.now() > end) throw new Error("the save took too long");
      const some: Doc[] = [];
      for (let bytes = 0; i < docs.length && some.length < TOGETHER && bytes < TOGETHER_BYTES; i++) { some.push(docs[i]); bytes += ((docs[i].edits as Uint8Array | undefined)?.length ?? 0) + String(docs[i].boxes ?? docs[i].data ?? "").length; }
      await to.insertMany(some);
    }
  }
  /** Deletes what is no longer named. A save is just as good without it, so whatever goes wrong here waits for the next one. */
  private async tidy(h: Held): Promise<void> {
    for (const [c, loose] of [[this.regions, h.loose.squares], [this.members, h.loose.makers]] as const) {
      const ids = [...loose].slice(0, 1000);
      if (!ids.length) continue;
      try { await c.deleteMany({ _id: { $in: ids } }); for (const id of ids) loose.delete(id); } catch (e) { note("warn", "not_tidied", { left: loose.size, why: reason(e) }); return; }
    }
  }
  async release(code: string, room: string): Promise<void> {
    this.drop(code, room);
    this.ended.set(code, room);
    await this.worlds.updateOne({ _id: code, room }, { $set: { room: "", until: 0 }, $unset: { leaseBuild: "" } });
    if (this.ended.get(code) === room) this.ended.delete(code);
  }
  async owned(owner: string, gen: number): Promise<string[]> { return (await this.worlds.find({ owner, gen }, { projection: { _id: 1 } }).toArray()).map((d) => String(d._id)); }

  /** With the first write the world is gone for everybody. The rest is clearing up, which can be done at any time and by anybody. */
  async remove(code: string, room: string): Promise<void> {
    // If the reply is lost, the next save checks ownership before proceeding.
    const gone = await this.worlds.updateOne({ _id: code, room }, { $set: { owner: NOBODY, name: "", state: null, parts: null, until: this.now() + LEASE_MS } });
    this.drop(code, room);
    this.asked = -Infinity;
    if (gone.matchedCount) try { await this.clear(code); } catch (e) { note("warn", "removal_unfinished", { world: worldMark(code), why: reason(e) }); }
  }
  /** Takes away what is left of a removed world. Its own document goes last, so that a removal cut short is found again. */
  private async clear(code: string): Promise<void> {
    await this.regions.deleteMany({ code });
    await this.members.deleteMany({ code });
    await this.worlds.deleteOne({ _id: code, owner: NOBODY });
  }
  /** Finishes removals that a process did not live to finish. */
  async sweep(): Promise<void> {
    for (const { _id } of await this.worlds.find({ owner: NOBODY }, { projection: { _id: 1 } }).toArray()) {
      // Only one process at a time, and never one that is still at it.
      const mine = await this.worlds.updateOne({ _id, owner: NOBODY, until: { $lt: this.now() } }, { $set: { until: this.now() + LEASE_MS } });
      if (mine.matchedCount) await this.clear(String(_id));
    }
  }

  /** Null only for somebody who has never been here. A maker that should be there and is not is an error, or its owner would start again with nothing. */
  async member(code: string, userId: string): Promise<SavedMember | null> {
    const h = this.held.get(code);
    const current = async () => {
      if (h) return h.makers.get(userId);
      const world = await this.worlds.findOne({ _id: code }, { projection: { parts: 1 } });
      if (!world) return undefined;
      const index = readIndex(world.parts);
      if (typeof index === "string") throw new Error("unreadable maker index");
      return index.makers.get(userId);
    };
    for (let version = await current(); version;) {
      const d = await this.members.findOne({ _id: `${code}:${userId}:${version}` });
      if (typeof d?.data === "string") return JSON.parse(d.data) as SavedMember;
      // A save may have put a newer one in its place while we were asking.
      const now = await current();
      if (now === version) throw new Error("a stored maker is missing");
      version = now;
    }
    return null;
  }
}
