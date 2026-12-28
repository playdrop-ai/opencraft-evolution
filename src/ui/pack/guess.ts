/**
 * What the slots will look like in a moment. A command takes a tick in a world of one's own and longer in a shared one, and a
 * stack must not jump back to where it was meanwhile. Only the simple things are foreseen; for the rest the page waits.
 */
import { SLOT, type Command, type Stack } from "../../contract";
import { most, type At } from "./slots";

/** After this long without an answer the world was of another opinion. */
const PATIENCE = 700;
const same = (a: Stack | null, b: Stack | null): boolean => (a?.item ?? null) === (b?.item ?? null) && (a?.count ?? 0) === (b?.count ?? 0);

export class Guess {
  private readonly over = new Map<number, Stack | null>();
  private until = 0;
  constructor(private readonly base: At) {}

  readonly at: At = (n) => (this.over.has(n) ? this.over.get(n)! : this.base(n));

  push(c: Command, now: number, grid: readonly number[]): void {
    const { at, over } = this;
    if (c.type === "moveStack") {
      const a = at(c.from), b = at(c.to);
      if (!a) return;
      if (b && b.item !== a.item) { over.set(c.from, b); over.set(c.to, a); }
      else {
        const n = Math.min(c.count, a.count, most(a.item) - (b?.count ?? 0));
        over.set(c.from, a.count > n ? { ...a, count: a.count - n } : null); over.set(c.to, { ...a, count: (b?.count ?? 0) + n });
      }
    } else if (c.type === "dropStack") { const a = at(c.slot); if (a) over.set(c.slot, a.count > c.count ? { ...a, count: a.count - c.count } : null); }
    else if (c.type === "take" && c.to !== undefined) over.set(c.to, c.count > 0 ? { item: c.item, count: c.count } : null);
    else if (c.type === "craft" && !c.all && c.to !== undefined) {
      const made = at(SLOT.result), there = at(c.to);
      if (!made) return;
      for (const g of grid) { const s = at(g); if (s) over.set(g, s.count > 1 ? { ...s, count: s.count - 1 } : null); }
      over.set(c.to, { item: made.item, count: made.count + (there?.count ?? 0) });
    } else return;
    this.until = now + PATIENCE;
  }
  /** Once a frame: what has come true is no guess any more, and what did not come in time was wrong. */
  settle(now: number): void {
    if (!this.over.size) return;
    if (now > this.until) this.over.clear();
    else for (const [n, s] of this.over) if (same(s, this.base(n))) this.over.delete(n);
  }
  clear(): void { this.over.clear(); }
}
