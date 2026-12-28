import { isSkin, type Skin } from "../../../content/avatars";
import { importAvatar } from "../../../retry-module";
import type { Moves } from "../kit";
import { modelOf, type PersonModel } from "../model";
import type { HostedKit, KitLibrary } from "./kit";

interface Entry { skin: Skin; level: number; model?: PersonModel; seen: number; retry?: number }

/** Optional, on-demand host integration. The bundled builders stay on screen through every wait or failure. */
export class Profiles {
  library?: KitLibrary;
  private kit: Promise<HostedKit> | null = null;
  private readonly entries = new Map<string, Entry>();
  private readonly waiting: Entry[] = [];
  private loading = 0;

  constructor(private readonly small: () => boolean, private readonly whole: boolean) {}

  /** Only visible profiles request a kit or a model. Share work across guests using the same skin. */
  show(skin: unknown, level: number, moves: Moves | null): Skin | null {
    if (!this.library || !moves || !isSkin(skin)) return null;
    const key = skin + level, seen = performance.now();
    let entry = this.entries.get(key);
    if (!entry || (entry.retry && seen >= entry.retry)) {
      this.entries.set(key, (entry = { skin, level, seen }));
      this.waiting.push(entry);
      this.advance(moves);
    }
    entry.seen = seen;
    return entry.model ? skin : null;
  }

  /** A quick turn shouldn't unload a nearby friend. Only renew skins already on hand. */
  keep(skin: unknown, level: number): void {
    if (!isSkin(skin)) return;
    const entry = this.entries.get(skin + level);
    if (entry) entry.seen = performance.now();
  }

  get(skin: Skin, level: number): PersonModel | null { return this.entries.get(skin + level)?.model ?? null; }
  *all(): Iterable<[Skin, PersonModel]> {
    for (const entry of this.entries.values()) if (entry.model) yield [entry.skin, entry.model];
  }

  private advance(moves: Moves): void {
    while (this.loading < (this.small() ? 1 : 2) && this.waiting.length) {
      const entry = this.waiting.shift()!;
      if (this.entries.get(entry.skin + entry.level) !== entry) continue;
      this.loading++;
      void this.load(entry, moves).catch(() => {
        entry.retry = performance.now() + 60_000;
      }).finally(() => { this.loading--; this.advance(moves); });
    }
  }

  private async load(entry: Entry, moves: Moves): Promise<void> {
    const { skin, level } = entry;
    const current = () => this.entries.get(skin + level) === entry;
    const ready = this.kit ??= this.library!.load().then((lib) => lib.createAvatarKit({ renderer: "webgl" }));
    const kit = await ready.catch((error) => { if (this.kit === ready) this.kit = null; throw error; });
    const { fitProfile } = await importAvatar("fit", () => import("./fit"));
    if (!current()) return;
    const avatar = await kit.createCharacter({ kind: "skin", skin, level, fallback: false, remoteTimeoutMs: 20_000 });
    try {
      if (!current()) return;
      if (avatar.level !== level) throw new Error("profile_level_mismatch");
      const body = await fitProfile(avatar, moves, this.small());
      if (!current()) return;
      const model = await modelOf(body, moves, this.small(), this.whole);
      if (!current()) model.dispose();
      else entry.model = model;
    } finally { avatar.dispose(); }
  }

  /** A departed friend or an unused graphics setting needn't keep several megabytes of texture and skin buffers alive. */
  trim(drop: (skin: Skin, model: PersonModel) => void): void {
    const old = performance.now() - (this.small() ? 15_000 : 60_000);
    for (const [key, entry] of this.entries) if (entry.seen < old) {
      this.entries.delete(key);
      if (entry.model) { drop(entry.skin, entry.model); entry.model.dispose(); }
    }
  }

  dispose(): void {
    for (const entry of this.entries.values()) entry.model?.dispose();
    this.entries.clear(); this.waiting.length = 0;
    void this.kit?.then((kit) => kit.dispose(), () => undefined);
    this.kit = null;
  }
}
