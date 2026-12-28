/**
 * How the first version of the game kept worlds and settings, on this device only. Today the game saves through
 * `src/platform/cloud`. This is only here for `src/app/import-local.ts`, which brings worlds from that time along.
 *
 * A save is the seed, the edits and the state of the simulation. Chunks are never saved.
 */
export type SaveMode = "journey" | "workshop";

/** What the running game hands over when asked. Plain data; the game may keep changing its own objects afterwards. */
export interface WorldDraft {
  /** From `world.exportEdits()` or `exportEditsText()`. */
  edits: Uint8Array | string;
  mode: SaveMode;
  day: number;
  ticks: number;
  /** From `sim.snapshot()`. The app may add small fields of its own. */
  state: object;
}
export interface WorldSummary { id: string; mode: SaveMode; day: number; seed: number; at: number }
export interface SavedWorld extends WorldSummary {
  /** For `sim.restore()`. Null for a world that was never played. */
  state: unknown;
  edits: Uint8Array | string | null;
}
/** "none" means that this visit leaves nothing behind; "full" that the newest state did not fit. */
export type SaveHealth = "ok" | "full" | "none";

export interface SaveStore {
  /** The list is complete. Until then it may still grow. */
  readonly ready: Promise<void>;
  /** Most recently played first. */
  worlds(): WorldSummary[];
  /** Null when there is no such world. Throws when it exists and cannot be read. */
  open(id: string): Promise<SavedWorld | null>;
  /** A new world. The title offers one world per mode, so this replaces the older one of the same mode. */
  create(world: { mode: SaveMode; seed: number }): SavedWorld;
  /** The game now runs this world. `source` is asked for its state only when a save is due. */
  play(world: SavedWorld, source: () => WorldDraft): void;
  /** Something happened. "later" is for changes nobody would miss for a minute, such as walking. */
  touch(how?: "soon" | "later"): void;
  /** Writes what is due now. Everything up to the copy on this device happens before this returns. */
  flush(): Promise<void>;
  /** Saves and leaves the running world. */
  close(): Promise<void>;
  /** Settings and other small things. */
  pref<T>(key: string): T | undefined;
  setPref(key: string, value: unknown): void;
  onHealth(fn: (health: SaveHealth) => void): () => void;
}

type Shelf = Pick<Storage, "getItem" | "setItem" | "removeItem">;
interface Entry extends WorldSummary { state: unknown; edits: string | null }

const WORLD = "oce.local.world.", PREFS = "oce.local.prefs", INDEX = "oce.local.index";
const SOON = 3_000, LATER = 30_000;

/** Reading the property alone can throw when the browser blocks storage in a frame. */
function deviceShelf(): Shelf | null {
  try { const s = window.localStorage; s.getItem(PREFS); return s; } catch { return null; }
}
function toText(bytes: Uint8Array | string): string {
  if (typeof bytes === "string") return bytes;
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

/** Saves on this device. Writing is synchronous, so the last moment of a closing page still counts. */
export class LocalSaves implements SaveStore {
  readonly ready = Promise.resolve();
  health: SaveHealth;
  private index: WorldSummary[] = [];
  private prefs: Record<string, unknown> = {};
  private running: { world: WorldSummary; source: () => WorldDraft } | null = null;
  private due: ReturnType<typeof setTimeout> | null = null;
  private dueAt = Infinity;
  /** Worlds of a visit without storage. They last until the page closes. */
  private readonly memory = new Map<string, string>();
  private readonly listeners = new Set<(h: SaveHealth) => void>();

  constructor(private readonly shelf: Shelf | null = deviceShelf(), private readonly now: () => number = Date.now) {
    this.health = shelf ? "ok" : "none";
    const index = this.read(INDEX);
    if (Array.isArray(index)) this.index = (index as WorldSummary[]).filter((w) => w && typeof w.id === "string" && (w.mode === "journey" || w.mode === "workshop") && Number.isFinite(w.seed));
    const prefs = this.read(PREFS);
    if (prefs && typeof prefs === "object") this.prefs = prefs as Record<string, unknown>;
  }

  worlds(): WorldSummary[] { return [...this.index].sort((a, b) => b.at - a.at); }

  async open(id: string): Promise<SavedWorld | null> {
    const about = this.index.find((w) => w.id === id);
    if (!about) return null;
    const text = this.memory.get(id) ?? this.shelf?.getItem(WORLD + id);
    // A world that was made and left before its first save starts over from its seed.
    if (!text) return { ...about, state: null, edits: null };
    const entry = JSON.parse(text) as Entry;
    if (entry.seed !== about.seed) throw new Error("The saved world does not match its entry.");
    return { ...about, state: entry.state ?? null, edits: entry.edits ?? null };
  }

  create({ mode, seed }: { mode: SaveMode; seed: number }): SavedWorld {
    for (const old of this.index.filter((w) => w.mode === mode)) this.drop(old.id);
    const at = this.now(), about: WorldSummary = { id: `${mode}-${at.toString(36)}`, mode, day: 1, seed, at };
    this.index = [...this.index.filter((w) => w.mode !== mode), about];
    this.put(INDEX, this.index);
    return { ...about, state: null, edits: null };
  }

  play(world: SavedWorld, source: () => WorldDraft): void { this.running = { world: { id: world.id, mode: world.mode, day: world.day, seed: world.seed, at: world.at }, source }; }

  touch(how: "soon" | "later" = "soon"): void {
    if (!this.running) return;
    const at = this.now() + (how === "soon" ? SOON : LATER);
    if (at >= this.dueAt) return;                        // an earlier save is already on its way
    this.dueAt = at;
    if (this.due !== null) clearTimeout(this.due);
    this.due = setTimeout(() => this.write(), at - this.now());
  }
  async flush(): Promise<void> { this.write(); }
  async close(): Promise<void> { this.write(); this.running = null; }

  pref<T>(key: string): T | undefined { return this.prefs[key] as T | undefined; }
  setPref(key: string, value: unknown): void { this.prefs = { ...this.prefs, [key]: value }; this.put(PREFS, this.prefs); }
  onHealth(fn: (health: SaveHealth) => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  private write(): void {
    if (this.due !== null) clearTimeout(this.due);
    this.due = null; this.dueAt = Infinity;
    if (!this.running) return;
    const { world, source } = this.running, draft = source();
    Object.assign(world, { day: draft.day, at: this.now() });
    const entry: Entry = { ...world, state: draft.state, edits: toText(draft.edits) };
    // The world first: an index that names a missing world would be worse than one that is a moment old.
    if (!this.put(WORLD + world.id, entry)) this.memory.set(world.id, JSON.stringify(entry)); else this.memory.delete(world.id);
    this.index = [...this.index.filter((w) => w.id !== world.id), { ...world }];
    this.put(INDEX, this.index);
  }
  private drop(id: string): void { this.memory.delete(id); try { this.shelf?.removeItem(WORLD + id); } catch { /* nothing to free */ } }
  private read(key: string): unknown { try { return JSON.parse(this.shelf?.getItem(key) ?? "null"); } catch { return null; } }
  private put(key: string, value: unknown): boolean {
    if (!this.shelf) return false;
    try { this.shelf.setItem(key, JSON.stringify(value)); if (key.startsWith(WORLD)) this.report("ok"); return true; } catch { this.report("full"); return false; }
  }
  private report(health: SaveHealth): void { if (health === this.health) return; this.health = health; for (const fn of this.listeners) fn(health); }
}
