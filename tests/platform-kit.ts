/** Shared by the save tests: a pretend game, and pages with and without a pretend PlayDrop. */
import { afterEach, beforeEach, expect, vi } from "vitest";
import { startPlatform, type OpenWorld, type Platform, type WorldDraft, type WorldsNews } from "../src/platform";
import { FAKED } from "../src/platform/testing/clock";
import { MockPage, MockStorage } from "../src/platform/testing/mock-page";
import { MockPlaydrop, type MockCloud, type MockOptions } from "../src/platform/testing/mock-playdrop";
import { EditStore, GENERATOR_VERSION, decodeEdits, encodeEdits } from "../src/world";
import { keyOf } from "../src/world/chunks";

export const HOUR = 3_600_000;
export function fakeTime(): void {
  beforeEach(() => { vi.useFakeTimers({ toFake: [...FAKED], now: 1_800_000_000_000 }); vi.spyOn(console, "warn").mockImplementation(() => undefined); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
}

/** The smallest thing that behaves like a running game: blocks, a clock and a pack. */
export class Game {
  readonly blocks = new Map<string, number>();
  ticks: number; pack: unknown; reads = 0;
  /** More fields for the saved state, such as baskets. */
  more: object = {};
  constructor(readonly open: OpenWorld, readonly p: Platform, readonly name = "maker") {
    if (open.edits) for (const c of decodeEdits(open.edits).cells) this.blocks.set([c.cx, c.cz, c.index].join(), c.state);
    this.ticks = open.record.ticks; this.pack = open.state;
    p.saves.play(open, () => this.draft());
  }
  draft(): WorldDraft {
    this.reads++;
    const s = new EditStore();
    for (const [k, state] of this.blocks) { const [cx, cz, i] = k.split(",").map(Number); s.addUnseen(keyOf(cx, cz), i, state); }
    return { edits: encodeEdits(s, this.open.seed, this.open.gen), mode: "journey", day: 1 + Math.floor(this.ticks / 1000), ticks: this.ticks, state: { by: this.name, ticks: this.ticks, ...structuredClone(this.more) } };
  }
  build(cx: number, cz: number, index: number, state: number): void { this.blocks.set([cx, cz, index].join(), state); this.ticks += 10; this.p.saves.touch(); }
  /** Every block different from its neighbour, over many chunks: the worst case for the format. */
  fill(n: number): void {
    let r = 1;
    for (let i = 0; i < n; i++) { r = (Math.imul(r, 1103515245) + 12345) >>> 0; this.blocks.set([(i >> 14) % 64, 0, (i * 2) & 32767].join(), 1 + ((r >>> 16) % 40) + 1024 * ((r >>> 22) % 16)); }
  }
}
export function device(o: MockOptions = {}, storage: MockStorage | null = new MockStorage()) {
  const sdk = new MockPlaydrop(o), page = new MockPage({ script: sdk, storage }), p = startPlatform({ page }), news: WorldsNews[] = [];
  p.saves.onWorlds.on((n) => news.push(n));
  return { sdk, page, p, news, saves: p.saves, storage };
}
export function alone(storage: MockStorage) { const page = new MockPage({ storage }), p = startPlatform({ page }); return { page, p, saves: p.saves }; }
export const fresh = (p: Platform, name = "Home", seed = 5) => new Game(p.saves.create({ name, seed, gen: GENERATOR_VERSION, mode: "journey" }), p);
export const names = (p: Platform) => p.saves.worlds().map((w) => w.name).sort();
export const blocksOf = async (p: Platform, id: string) => { const e = (await p.saves.load(id)).edits; return e ? decodeEdits(e).cells.map((c) => [c.cx, c.cz, c.index, c.state].join()).sort() : []; };
/** No two writes, accepted or refused, may be closer than 10 seconds. */
export const spaced = (cloud: MockCloud) => { for (let i = 1; i < cloud.writes.length; i++) expect(cloud.writes[i].at - cloud.writes[i - 1].at).toBeGreaterThanOrEqual(10_000); };
