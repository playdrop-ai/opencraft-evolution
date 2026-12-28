/** Files that did not come, on a line that broke for a moment. Each is asked for again after a while, and at once when the look they belong to is chosen. */
import type { StyleId } from "../contract";

/** Seconds between one try and the next. Only an essential asset without a stand-in keeps trying. */
export const PAUSES = [2, 5, 15] as const;
interface Missing { look: StyleId; ask: () => void; tries: number; /** Gone while a try is under way. */ waits: boolean; timer?: ReturnType<typeof setTimeout> }

export class Again {
  private readonly missing = new Map<string, Missing>();
  /** `ask` tries it once more, and that try tells here how it went, with `failed` or `came`. Whoever waits for it already waits on. */
  failed(id: string, look: StyleId, ask: () => void, essential = false): void {
    const before = this.missing.get(id), tries = before?.tries ?? 0, wait = PAUSES[tries] ?? (essential ? 45 : undefined);
    if (before?.waits) return;
    const m: Missing = { look, ask, tries: tries + 1, waits: true };
    this.missing.set(id, m);
    if (wait !== undefined) m.timer = setTimeout(() => this.go(m), wait * 1000);
  }
  private go(m: Missing): void { clearTimeout(m.timer); m.waits = false; m.ask(); }
  came(id: string): void { clearTimeout(this.missing.get(id)?.timer); this.missing.delete(id); }
  has(id: string): boolean { return this.missing.has(id); }
  /** Somebody looks at this look from now on: whatever it lacks is asked for at once, and the pauses begin anew. */
  chosen(look: StyleId): void { for (const m of [...this.missing.values()]) if (m.look === look) { m.tries = 0; if (m.waits) this.go(m); } }
  /** This look has gone, and nothing of it is wanted any more. */
  forget(look: StyleId): void { for (const [id, m] of [...this.missing]) if (m.look === look) this.came(id); }
}
