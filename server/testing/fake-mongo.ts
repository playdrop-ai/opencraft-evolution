/**
 * Stands in for MongoDB where none is installed. Documents really pass through the driver's BSON, so binary fields come
 * back wrapped as they would from a database; filters and updates cover only what the store uses and reject the rest.
 * Like the real one it writes one document at a time: a call that touches several can be cut between any two of them.
 */
import { BSON } from "mongodb";
import type { Collection, Database } from "../store/mongo";

type Doc = Record<string, unknown>;
const through = (d: Doc): Doc => BSON.deserialize(BSON.serialize(d)) as Doc;

function fits(d: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([k, want]) => {
    if (k === "$or") return (want as Doc[]).some((f) => fits(d, f));
    if (k.startsWith("$")) throw new Error(`fake database does not know ${k}`);
    if (want && typeof want === "object") {
      const [op, v] = Object.entries(want)[0];
      if (op === "$in") return (v as unknown[]).includes(d[k]);
      if (op !== "$lt") throw new Error(`fake database does not know ${op}`);
      return typeof d[k] === "number" && (d[k] as number) < (v as number);
    }
    return d[k] === want;
  });
}

export class FakeDatabase implements Database {
  readonly rows = new Map<string, Map<string, Doc>>();
  /** While set, every call fails with this message, like a database that went away. */
  broken: string | null = null;
  /** While set, no call is ever answered, like a database behind a line that swallows everything. */
  silent = false;
  /**
   * Lets `after` more documents be written; at the next one the line goes dead for every call until mend(). That last one is
   * either never written, or written without anybody hearing of it when `unheard` is set.
   */
  cut: { after: number; unheard?: boolean } | null = null;
  private dead = false;
  mend(): void { this.cut = null; this.dead = false; }
  /** Bytes reported on top of what is really here. */
  ballast = 0;
  writes = 0;

  table(name: string): Map<string, Doc> { let t = this.rows.get(name); if (!t) this.rows.set(name, (t = new Map())); return t; }
  get bytes(): number { let n = this.ballast; for (const t of this.rows.values()) for (const d of t.values()) n += BSON.calculateObjectSize(d); return n; }
  private async check(): Promise<void> {
    if (this.silent) await new Promise<never>(() => undefined);
    if (this.broken) throw new Error(this.broken);
    if (this.dead) throw new Error("the line is dead");
  }
  /** Every single document that is written, replaced or deleted goes through here. */
  private async write(apply: () => void): Promise<void> {
    await this.check();
    if (this.cut && this.cut.after-- <= 0) {
      this.dead = true;
      if (this.cut.unheard) { apply(); this.writes++; }
      throw new Error("the line went dead");
    }
    apply(); this.writes++;
  }
  async command(c: Doc): Promise<Doc> { await this.check(); if (!c.dbStats) throw new Error("fake database knows only dbStats"); return { dataSize: this.bytes, indexSize: 0 }; }

  collection(name: string): Collection {
    const t = this.table(name), check = () => this.check();
    const all = (f: Doc) => [...t.values()].filter((d) => fits(d, f));
    const insert = async (d: Doc) => {
      await check();
      if (t.has(String(d._id))) throw Object.assign(new Error(`E11000 duplicate key error collection: game.${name} index: _id_ dup key: { _id: "${String(d._id)}" }`), { code: 11000 });
      await this.write(() => t.set(String(d._id), through(d)));
    };
    return {
      findOne: async (f) => { await check(); const d = all(f)[0]; return d ? through(d) : null; },
      find: (f) => ({ toArray: async () => { await check(); return all(f).map(through); } }),
      insertOne: async (d) => { await insert(d); return {}; },
      insertMany: async (list) => { for (const d of list) await insert(d); return {}; },
      updateOne: async (f, change) => {
        await check();
        if (Object.keys(change).some((k) => k !== "$set" && k !== "$unset")) throw new Error("unknown update");
        const d = all(f)[0];
        if (!d) return { matchedCount: 0 };
        await this.write(() => {
          const next = { ...d, ...(change.$set as Doc) };
          for (const k of Object.keys(change.$unset ?? {})) delete next[k];
          t.set(String(d._id), through(next));
        });
        return { matchedCount: 1 };
      },
      deleteOne: async (f) => { await check(); const d = all(f)[0]; if (d) await this.write(() => t.delete(String(d._id))); return {}; },
      deleteMany: async (f) => { await check(); for (const d of all(f)) await this.write(() => t.delete(String(d._id))); return {}; },
      countDocuments: async (f) => { await check(); return all(f).length; },
      createIndex: async () => { await check(); return ""; },
    } as Collection;
  }
}
