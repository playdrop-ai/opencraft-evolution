/** Decides what each client needs to hear about: things near it that changed since it last heard. */
import type { Vec3 } from "../src/contract";
import { encodeCreature, encodeMaker, encodeThing } from "../src/net/picture";
import { len2 } from "../src/sim/num";
import type { SharedSim } from "./shared-sim";

/** Distances at which creatures and drops are shown. Friends are always shown. */
const LIFE = 90, THINGS = 56;

interface Thing { bytes: Uint8Array; version: number; at: Vec3; range: number; /** Maker that must not be sent this, because it draws its own. */ own: number }
const same = (a: Uint8Array, b: Uint8Array) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };

export class Pictures {
  private things = new Map<number, Thing>();
  private version = 0;

  /** Encodes everything once. A thing whose bytes did not change keeps its version. */
  refresh(sim: SharedSim): void {
    const next = new Map<number, Thing>();
    const add = (id: number, bytes: Uint8Array, at: Vec3, range: number, own = 0) => {
      const old = this.things.get(id);
      next.set(id, { bytes, at, range, own, version: old && same(old.bytes, bytes) ? old.version : ++this.version });
    };
    for (const m of sim.members) add(m.id, encodeMaker(m.maker, !m.present), m.maker, Infinity, m.id);
    for (const c of sim.creatures) add(c.id, encodeCreature(c, sim.riderOf(c) ?? 0, sim.ownerOf(c), sim.strikeTarget(c)), c, LIFE);
    const born = (age: number) => Math.max(0, Math.round(sim.tick - age * 60));
    // Rounding the age would make a resting drop look new each time, so its first birth tick stays.
    for (const d of sim.drops) add(d.id, encodeThing(d, d.count, this.births.get(d.id) ?? this.note(d.id, born(d.age))), d, THINGS);
    for (const s of sim.shots) add(s.id, encodeThing(s, "flight", this.births.get(s.id) ?? this.note(s.id, born(s.age))), s, LIFE, s.from);
    this.things = next;
    for (const id of this.births.keys()) if (!next.has(id)) this.births.delete(id);
  }
  private readonly births = new Map<number, number>();
  private note(id: number, tick: number): number { this.births.set(id, tick); return tick; }

  /** News for one client, and its memory brought up to date. */
  news(known: Map<number, number>, viewer: number, at: Vec3): { gone: number[]; things: Uint8Array[] } {
    const gone: number[] = [], things: Uint8Array[] = [];
    for (const [id, t] of this.things) {
      if (t.own === viewer) continue;
      // A little slack keeps something at the edge from coming and going.
      if (len2(t.at.x - at.x, t.at.z - at.z) > t.range + (known.has(id) ? 6 : 0)) continue;
      if (known.get(id) !== t.version) { things.push(t.bytes); known.set(id, t.version); }
    }
    for (const id of known.keys()) {
      const t = this.things.get(id);
      if (!t || t.own === viewer || len2(t.at.x - at.x, t.at.z - at.z) > t.range + 6) { gone.push(id); known.delete(id); }
    }
    return { gone, things };
  }
}
