/**
 * Every face always has its 512 map. The few 1K maps that make a difference up close
 * are streamed in pairs. A slot changes owners only after both uploads are complete.
 */
import type { WebGPURenderer } from "three/webgpu";
import { CARD_NAMES, TILE_NAMES, PhotoLayers, PhotoUploadError, type StuffOptions } from "./photo-layers";
import { CARDS, TILES, type TileName, type CardName } from "./stuff-table";
import { texture, uniformArray, type N } from "./tsl";

export const DETAIL = { tiles: 7, cards: 3 };
const EMPTY = { tiles: 1, cards: 1 };
const offline = () => typeof navigator !== "undefined" && navigator.onLine === false;
const MAPS = ["colour", "surface", "cardColour", "cardSurface"] as const;
export type MapKey = typeof MAPS[number];
export type Name = TileName | CardName;
const id = (name: Name) => name in TILES ? TILES[name as TileName].layer : TILE_NAMES.length + CARDS[name as CardName].layer;

/** Return the next free or cold slot without evicting a material that is still wanted. */
export function nextUpload(wanted: readonly Name[], held: readonly (Name | undefined)[], failed: ReadonlySet<Name>,
  keepUntil: readonly number[] = [], now = 0) {
  for (const name of wanted) {
    if (failed.has(name) || held.includes(name)) continue;
    const start = name in TILES ? 0 : DETAIL.tiles, end = start + (start ? DETAIL.cards : DETAIL.tiles);
    let best = -1;
    for (let i = start; i < end; i++) {
      if (!held[i]) { best = i; break; }
      if ((keepUntil[i] ?? 0) > now || wanted.includes(held[i]!)) continue;
      if (best < 0 || keepUntil[i] < keepUntil[best]) best = i;
    }
    if (best >= 0) return { index: best, layer: best - start, name };
  }
  return null;
}

export class NearPhotos {
  readonly maps = {} as Record<MapKey, N>;
  private readonly slots = Array<number>(TILE_NAMES.length + CARD_NAMES.length).fill(-1);
  readonly lookup = uniformArray(this.slots, "float");
  private readonly held = Array<Name | undefined>(DETAIL.tiles + DETAIL.cards);
  // Crossing the same edge a few times should not start a new download on every step.
  private readonly keepUntil = Array<number>(this.held.length).fill(0);
  private readonly failed = new Set<Name>();
  private bank: PhotoLayers;
  private busy = false;
  private active = false;
  private closed = false;
  private changedAt: number | null = null;
  private retryAt = 0;
  private idleAt = 0;

  constructor(private readonly renderer: WebGPURenderer, private readonly options: StuffOptions) {
    this.bank = this.open(false);
    for (const k of MAPS) this.maps[k] = texture(this.bank[k]);
  }

  get bytes(): number { return this.bank.bytes; }
  get full(): boolean { return this.active; }
  private open(full: boolean): PhotoLayers {
    return new PhotoLayers(this.renderer, { ...this.options, size: full ? 1024 : 512 }, undefined, full ? DETAIL : EMPTY);
  }

  fit(large: boolean, now: number): void {
    if (this.closed) return;
    if (large === this.active || (large && (offline() || typeof Worker !== "function" || typeof OffscreenCanvas !== "function"))) { this.changedAt = null; return; }
    this.changedAt ??= now;
    if (now - this.changedAt >= 1800) this.switchTo(large);
  }

  private switchTo(large: boolean): void {
    const old = this.bank;
    this.bank = this.open(large);
    for (const k of MAPS) this.maps[k].value = this.bank[k];
    this.slots.fill(-1); this.held.fill(undefined); this.keepUntil.fill(0); this.failed.clear();
    this.active = large; this.busy = false; this.changedAt = null;
    this.retryAt = this.idleAt = 0;
    old.dispose();
  }

  /** At most one decode or upload in flight, including rapid travel or a teleport. */
  tend(wanted: readonly Name[], now = performance.now()): void {
    if (!this.active || this.closed || this.busy) return;
    if (this.idleAt && now >= this.idleAt) { this.bank.idle(); this.idleAt = 0; }
    if (offline()) return;
    if (this.retryAt && now >= this.retryAt) { this.failed.clear(); this.retryAt = 0; }
    for (let i = 0; i < this.held.length; i++) {
      if (this.held[i] && wanted.includes(this.held[i]!)) this.keepUntil[i] = now + 950;
    }
    const upload = nextUpload(wanted, this.held, this.failed, this.keepUntil, now);
    if (!upload) return;
    const { index, layer, name } = upload, bank = this.bank;
    this.busy = true;
    void bank.fill(name, layer).then(() => {
      if (this.closed || this.bank !== bank) return;
      const was = this.held[index];
      if (was) this.slots[id(was)] = -1;
      this.held[index] = name;
      this.slots[id(name)] = layer;
    }, (error: unknown) => {
      if (this.closed || this.bank !== bank) return;
      // Fetch and decode failures leave the previous pair available without another download.
      if (error instanceof PhotoUploadError) {
        const was = this.held[index];
        if (was) this.slots[id(was)] = -1;
        this.held[index] = undefined;
      }
      this.failed.add(name);
      if (!this.retryAt) this.retryAt = now + 30000;
    }).finally(() => {
      if (this.bank !== bank) return;
      this.busy = false; this.idleAt = performance.now() + 3000;
    });
  }
  trim(): void { this.changedAt = null; if (!this.closed && this.active) this.switchTo(false); }
  dispose(): void { this.closed = true; this.bank.dispose(); }
}
