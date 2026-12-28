/**
 * Many small accidents in random order: several devices and tabs, lost networks, ended sessions, full storage, pages that
 * close at any moment. Whatever happens, a world nobody deleted is still there at the end with every block, and every
 * thing that was put into its chest or its furnace exactly once. A deleted world is gone at the end if whoever deleted it had seen all
 * of it, and back if anybody had built something else there. Set STORM=2000 to try that many different histories, or
 * STORM_SEED=7 for one. STORM_FROM=5000 begins at that number.
 */
import { describe, expect, it, vi } from "vitest";
import type { SaveDoc } from "../src/platform/cloud/doc";
import { joinEdits } from "../src/platform/cloud/regions";
import { settle } from "../src/platform/cloud/sim-state";
import { pass } from "../src/platform/testing/clock";
import { MockStorage, type MockPage } from "../src/platform/testing/mock-page";
import { MockCloud, type MockPlaydrop } from "../src/platform/testing/mock-playdrop";
import type { Platform } from "../src/platform";
import { CHEST } from "../src/contract";
import { decodeEdits } from "../src/world";
import { Game, device, fakeTime, fresh } from "./platform-kit";

fakeTime();
type Thing = { item: string; count: number; wear?: number };
interface Place { v: 2; seed: number; nextId: number; containers: [string, (Thing | null)[]][]; furnaces: [string, { slots: (Thing | null)[] }][]; grows: never[]; dying: never[]; loose: never[]; wet: never[]; lamps: never[]; seen: never[]; cards: never[]; waylamps: never[]; drops: Thing[]; player: { x: number; y: number; z: number } }
const KEY = "1,1,1", OVEN = "2,1,1";
const empty = (): Place => ({ v: 2, seed: 5, nextId: 1, containers: [[KEY, Array<null>(CHEST).fill(null)]], furnaces: [[OVEN, { slots: [null, null, null] }]], grows: [], dying: [], loose: [], wet: [], lamps: [], seen: [], cards: [], waylamps: [], drops: [], player: { x: 0, y: 0, z: 0 } });
const name = (t: Thing) => (t.wear ? `${t.item} worn ${t.wear}` : t.item);
const things = (s: Place) => [...s.containers.flatMap(([, slots]) => slots), ...s.furnaces.flatMap(([, f]) => f.slots), ...s.drops].flatMap((t) => (t ? Array<string>(t.count).fill(name(t)) : [])).sort();

interface Tab { p: Platform; page: MockPage; sdk: MockPlaydrop; game: Game | null; user: number | null }
interface Want { blocks: Set<string>; things: string[] }
/**
 * A deleted world. For each time it was deleted, the blocks that whoever did it could see. `whole` are those of the account
 * alone: a guest who deletes a world empties the guest's save, and the account may have taken it over before that.
 */
interface Buried extends Want { seen: Set<string>[]; whole: Set<string>[] }
const tally = { gone: 0, back: 0 };

/** `wild` adds long hours of play, more deletions, and people who go on building in a world that somebody has deleted. */
async function storm(seed: number, wild = false): Promise<void> {
  let r = seed * 7919 + 1;
  const dice = (n: number) => { r = (Math.imul(r, 1103515245) + 12345) >>> 0; return (r >>> 8) % n; };
  const cloud = new MockCloud(), stores = [new MockStorage(), new MockStorage()], tabs: Tab[] = [], want = new Map<string, Want>(), buried = new Map<string, Buried>(), story: string[] = [];
  let block = 0;
  const open = (store: number, user: number | null = 7) => {
    const d = device({ cloud, userId: user, latency: [0, 300, 4000][dice(3)] }, stores[store]), tab: Tab = { p: d.p, page: d.page, sdk: d.sdk, game: null, user };
    d.saves.onWorlds.on((n) => { if (n.reload && dice(2)) void play(tab, n.reload); });
    tabs.push(tab);
    return tab;
  };
  const play = async (tab: Tab, id: string) => {
    const world = await tab.p.saves.load(id).catch(() => null);
    if (!world || !tabs.includes(tab)) return;
    tab.game = new Game(world, tab.p, `t${seed}`);
    tab.game.more = (world.state as Place | null)?.containers ? structuredClone(world.state as Place) : empty();
  };
  const shut = (tab: Tab) => { stores.forEach((s) => { s.room = Infinity; }); tab.page.leave(); tab.p.saves.setPlaying(false); tabs.splice(tabs.indexOf(tab), 1); };
  const bury = (tab: Tab, id: string): string => {
    const w = (tab.p.saves as unknown as { doc: SaveDoc }).doc.worlds[id], { edits } = joinEdits(w.regions, w.seed, w.gen), g = tab.game?.open.id === id ? tab.game : null;
    const seen = new Set([...(edits ? decodeEdits(edits).cells : []).map((c) => [c.cx, c.cz, c.index, c.state].join()), ...[...(g?.blocks ?? [])].map(([k, s]) => `${k},${s}`)]);
    const old = want.get(id) ?? buried.get(id)!;
    const { seen: others = [], whole = [] } = buried.get(id) ?? {};
    buried.set(id, { ...old, seen: [...others, seen], whole: tab.user === null ? whole : [...whole, seen] });
    tab.p.saves.remove(id); want.delete(id); if (g) tab.game = null;
    return `delete ${id} with ${seen.size} of ${old.blocks.size}`;
  };
  const wilder = async (tab: Tab, g: Game | null): Promise<string> => {
    const w = g && (want.get(g.open.id) ?? buried.get(g.open.id)), ids = tab.p.saves.worlds().map((c) => c.id);
    if (dice(3) && w) {
      const many = dice(3) ? 1 : 26 + dice(20);
      for (let i = 0; i < many; i++) { const at = block++; g.build(at % 3, 0, at, 1 + (at % 9)); w.blocks.add([at % 3, 0, at, 1 + (at % 9)].join()); if (many > 1) tab.p.saves.park(); }
      return `${many} saves up to ${block - 1} in ${g.open.id}`;
    }
    return ids.length && !dice(3) ? bury(tab, ids[dice(ids.length)]) : "nothing wild";
  };
  const act = async (): Promise<string> => {
    const tab = tabs[dice(tabs.length)], g = tab.game, what = dice(wild ? 26 : 20);
    if (what >= 20) return wilder(tab, g);
    if (what < 8 && g && want.has(g.open.id)) {
      const w = want.get(g.open.id)!, at = block++;
      g.build(at % 3, 0, at, 1 + (at % 9)); w.blocks.add([at % 3, 0, at, 1 + (at % 9)].join());
      if (dice(2)) {
        // Every fourth one goes into the furnace while there is room, and every fifth one is worn.
        const { containers, furnaces } = g.more as Place, oven = furnaces[0]?.[1].slots, slots = at % 4 === 0 && oven?.includes(null) ? oven : containers[0]?.[1], thing: Thing = { item: `thing_${at}`, count: 1, ...(at % 5 === 0 && at ? { wear: at } : {}) };
        const free = slots?.findIndex((s) => !s) ?? -1;
        if (free >= 0) { slots![free] = thing; w.things.push(name(thing)); g.ticks++; }
      }
      return `build ${at} in ${g.open.id}`;
    }
    if (what < 10) {
      const ids = tab.p.saves.worlds().map((w) => w.id);
      if (ids.length < 3 && !dice(3)) {
        const made = fresh(tab.p, `World ${want.size}`);
        made.more = empty(); tab.game = made; want.set(made.open.id, { blocks: new Set(), things: [] });
        return `create ${made.open.id}`;
      }
      if (ids.length) { const id = ids[dice(ids.length)]; await play(tab, id); return `play ${id}`; }
      return "nothing to play";
    }
    switch (what) {
      case 10: { shut(tab); const store = dice(2); open(store, tab.user); return `close, open on ${store}`; }
      case 11: if (tabs.length < 4) { open(dice(2)); return "one more tab"; } return "enough tabs";
      case 12: cloud.offline = true; return "offline";
      case 13: case 14: cloud.offline = false; for (const t of tabs) { if (dice(3)) t.sdk.reread(); t.page.online(); } return "online";
      case 15: tab.sdk.failNext("runtime_app_data_session_changed"); return "session ends";
      case 16: tab.sdk.setPlayer(tab.user); return "session renewed";
      case 17: stores[dice(2)].room = dice(2) ? 50 : Infinity; return "storage";
      case 18: tab.sdk.failNext(dice(2) ? "custom_save_rate_limited" : "network_error", 429); return "refused";
      default: {
        const id = [...want.keys()][dice(Math.max(1, want.size))];
        if (dice(4) || !id || !tab.p.saves.worlds().some((w) => w.id === id)) return "keep all";
        return bury(tab, id);
      }
    }
  };
  const wait = (ms: number) => pass(vi, ms, 1000);

  open(0, dice(4) ? 7 : null); open(1);
  await wait(1000);
  for (let i = 0; i < 40; i++) { story.push(await act()); if (dice(2)) await wait([100, 2000, 12_000, 30_000][dice(4)]); }
  // Calm weather. Every device comes back once more, then somebody opens the save on a new one.
  cloud.offline = false;
  for (const t of [...tabs]) {
    t.sdk.reread();
    if (t.user === null) { t.sdk.setPlayer(7); await wait(5000); }
    shut(t);
  }
  for (const store of [0, 1, 0]) { const t = open(store); await wait(10_000); t.p.saves.adoptStrays(); await wait(30_000); shut(t); }
  const last = device({ cloud, userId: 7 });
  await wait(1000);
  const why = `STORM_SEED=${seed}: ${story.join("; ")}`;
  for (const [id, w] of want) {
    if (!w.blocks.size) continue;                          // never played, so possibly never saved
    const world = await last.saves.load(id).catch(() => null);
    expect(world, `${id} is lost. ${why}`).not.toBeNull();
    const g = new Game(world!, last.p), have = new Set([...g.blocks].map(([k, s]) => `${k},${s}`));
    expect([...w.blocks].filter((b) => !have.has(b)), `blocks lost in ${id}. ${why}`).toEqual([]);
    expect(things(settle(world!.state) as Place), `things in ${id}. ${why}`).toEqual(w.things.sort());   // each of them, and once
  }
  for (const [id, w] of buried) {
    const world = await last.saves.load(id).catch(() => null), unseen = [...w.blocks].filter((b) => !w.seen.some((s) => s.has(b)));
    if (unseen.length) {
      expect(world, `${id} is lost, with ${unseen}. ${why}`).not.toBeNull();
      const have = new Set([...new Game(world!, last.p).blocks].map(([k, s]) => `${k},${s}`));
      expect(unseen.filter((b) => !have.has(b)), `blocks lost in ${id}. ${why}`).toEqual([]);
      tally.back++;
    } else if (w.blocks.size && w.whole.some((s) => [...w.blocks].every((b) => s.has(b)))) { expect(world, `${id} came back. ${why}`).toBeNull(); tally.gone++; }
  }
  for (const t of [...tabs, last]) t.p.saves.setPlaying(false);
  vi.clearAllTimers();
}

describe("many accidents in a row", () => {
  const one = Number(process.env.STORM_SEED ?? 0), many = Number(process.env.STORM ?? 40), from = Number(process.env.STORM_FROM ?? 1);
  it.each([["", false], [" with long hours and many deletions", true]])(`lose nothing in ${one ? 1 : many} different histories%s`, async (_name, wild) => {
    if (one) return storm(one, wild);
    tally.gone = 0; tally.back = 0;
    const wrong: string[] = [];
    for (let seed = from; seed < from + many; seed++) await storm(seed, wild).catch((e: Error) => { wrong.push(e.message); });
    if (process.env.STORM) console.info(`${many} histories${_name}: ${tally.gone} worlds stayed deleted, ${tally.back} came back with something new, ${wrong.length} went wrong`);
    expect(wrong).toEqual([]);
    if (wild && many >= 40) { expect(tally.gone).toBeGreaterThan(0); expect(tally.back).toBeGreaterThan(0); }
  }, 600_000);
  it.each([128, 710, 1459, 2023])("lose nothing in history %i, which once did", (seed) => storm(seed));
  it.each([50221, 50537])("bring no deleted world back in history %i, which once did", (seed) => storm(seed, true));
});
