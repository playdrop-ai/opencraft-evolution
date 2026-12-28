/** Worlds of the player as the game handles them: what is said about the save, names, and what earlier versions left on the device. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { NO_INPUT, Sim } from "../src/sim";
import { SNAPSHOT_VERSION } from "../src/sim/snapshot";
import { importLocal } from "../src/app/import-local";
import { landOf, landOfEdits, landOfWorld } from "../src/app/land-version";
import { FIRST_BAR, Session } from "../src/app/session";
import { itemDef } from "../src/content/items";
import { BAR } from "../src/contract";
import { LocalSaves } from "../src/platform/save";
import { MockStorage } from "../src/platform/testing/mock-page";
import { setLanguage, type SaveView } from "../src/ui";
import { en } from "../src/ui/text/en";
import { fr } from "../src/ui/text/fr";
import { ago, saveWords, shareWords, suggestName } from "../src/ui/words";
import { EditStore, GENERATOR_VERSION, World, encodeEdits, toBase64 } from "../src/world";
import { keyOf } from "../src/world/chunks";
import { alone, blocksOf, device, fakeTime, fresh, names } from "./platform-kit";

const save = (o: Partial<SaveView>): SaveView => ({ state: "saved", savedAt: 0, used: 0.1, held: [], unread: false, ...o });
describe("words about the save", () => {
  it("never call a world saved that is not", () => {
    setLanguage("en");
    for (const state of ["loading", "waiting", "saving", "device", "offline", "full", "none", "newer"] as const) {
      const w = saveWords(save({ state, savedAt: null, held: ["Paper Hill"] }), 0);
      expect(w.short, state).not.toMatch(/^saved/i); expect(w.tone, state).not.toBe("good"); expect(w.note.length, state).toBeGreaterThan(5);
    }
    expect(saveWords(save({}), 60_000 * 3)).toMatchObject({ tone: "good" });
    expect(saveWords(save({ state: "full", held: ["Paper Hill"] })).note).toContain("Paper Hill");
    expect(saveWords(save({ unread: true }), 0).tone).toBe("calm");
    expect(saveWords(save({ state: "waiting" }), 60_000 * 3).note).toContain(ago(0, 60_000 * 3));
  });
  it("tell the time in both languages", () => {
    for (const l of ["en", "fr"] as const) { setLanguage(l); expect(new Set([0, 5 * 60e3, 5 * 3600e3, 5 * 86400e3].map((ms) => ago(0, ms))).size).toBe(4); }
    setLanguage("en");
  });
});
describe("sharing a world", () => {
  it("distinguishes invitations from seeds, including zero and negative seeds", () => {
    for (const l of ["en", "fr"] as const) {
      setLanguage(l);
      for (const result of ["copied", "shared", "failed"] as const) {
        expect(shareWords(result, 0)).not.toBe(shareWords(result));
        expect(shareWords(result, 0)).not.toMatch(/^(worlds|friends)\.|\{/);
      }
      expect(shareWords("failed", -123)).toContain("-123");
      expect(shareWords("failed", 0)).toContain("0");
    }
    setLanguage("en");
  });
});

describe("a suggested name", () => {
  it("is free while a free one is left", () => {
    const taken: string[] = [];
    for (let i = 0; i < 8; i++) { const n = suggestName(taken, () => 0); expect(taken).not.toContain(n); taken.push(n); }
    expect(suggestName([], () => 0.9999999)).toBeTruthy();
    // The first world has a name in each language, and it is written nowhere else.
    expect([en["worlds.first"], fr["worlds.first"]]).toEqual(["First World", "Premier monde"]);
    expect(readFileSync(resolve(__dirname, "../src/app/app.ts"), "utf8")).not.toContain('"First World"');
  });
});

describe("the land a world was built on", () => {
  const built = (gen: number) => { const e = new EditStore(); e.addUnseen(keyOf(0, 0), 5, 2); return toBase64(encodeEdits(e, 11, gen)); };
  it("is the one of today, an older or a newer one", () => {
    expect([landOf(GENERATOR_VERSION), landOf(GENERATOR_VERSION - 1), landOf(GENERATOR_VERSION + 1)]).toEqual([null, "older", "newer"]);
  });
  it("is read from the edits, and a world where nothing was built fits any land", () => {
    expect(landOfEdits(built(GENERATOR_VERSION - 1))).toBe(GENERATOR_VERSION - 1); expect(landOfEdits(built(GENERATOR_VERSION))).toBe(GENERATOR_VERSION);
    expect(landOfEdits("")).toBe(GENERATOR_VERSION); expect(landOfEdits(toBase64(encodeEdits(new EditStore(), 11, GENERATOR_VERSION - 1)))).toBe(GENERATOR_VERSION);
  });
});

describe("a session", () => {
  const world = new World(7), options = { world, mode: "workshop" as const };
  it("waits behind a page when alone, and never when shared", () => {
    const solo = new Session(options), sim = new Sim({ world, mode: "workshop", spawn: world.spawn, waylamps: world.waylamps }), shared = new Session({ ...options, sim });
    solo.paused = shared.paused = true;
    const still = (tick: number) => ({ ...NO_INPUT, tick });
    for (let i = 0; i < 10; i++) { solo.advance(0.1, still); shared.advance(0.1, still); }
    expect(solo.sim.tick).toBe(0); expect(sim.tick).toBeGreaterThan(50); expect(shared.sim).toBe(sim);
  });
  it("sends a room no more orders than it takes, and loses none", () => {
    const sim = new Sim({ world, mode: "workshop", spawn: world.spawn, waylamps: world.waylamps }), s = new Session({ ...options, sim }), seen: number[] = [], step = sim.step.bind(sim);
    sim.step = (input, commands = []) => { seen.push(commands.length); step(input, commands); };
    FIRST_BAR.forEach((item, to) => s.command({ type: "take", item, count: 64, to }));
    for (let i = 0; i < 6; i++) s.advance(1 / 60, (tick) => ({ ...NO_INPUT, tick }));
    expect(Math.max(...seen)).toBe(4); expect(seen.reduce((a, b) => a + b, 0)).toBe(FIRST_BAR.length);
    expect(sim.player.slots.slice(0, FIRST_BAR.length).map((x) => x?.item)).toEqual([...FIRST_BAR]);
  });
  it("fills the first bar with things to build with", () => { for (const item of FIRST_BAR) expect(itemDef(item)?.places, item).toBeTruthy(); expect(FIRST_BAR).toHaveLength(BAR); });
});

describe("worlds from before", () => {
  fakeTime();
  /** Two worlds the way the first version of the game stored them, with the number of their land and of their state. */
  const before = async (gen = GENERATOR_VERSION, v = SNAPSHOT_VERSION) => {
    const storage = new MockStorage(), old = new LocalSaves(storage as unknown as Storage), blocks = new EditStore();
    blocks.addUnseen(keyOf(0, 0), 77, 3);
    const edits = toBase64(encodeEdits(blocks, 11, gen)), none = toBase64(encodeEdits(new EditStore(), 12, gen));
    for (const [mode, seed] of [["journey", 11], ["workshop", 12]] as const) {
      const w = old.create({ mode, seed });
      old.play(w, () => ({ edits: seed === 11 ? edits : none, day: 3, state: { tick: 900, v } } as never)); old.touch(); await old.close();
    }
    return { storage };
  };
  it("ask before taking earlier worlds into a signed-in account and respect a change of player", async () => {
    const { storage } = await before(), d = device({ userId: 7, storage: "memory" }, storage);
    await d.saves.ready;
    const move = (claim?: () => Promise<boolean | null>) => importLocal(d.saves, storage, {}, undefined, undefined, claim);
    expect(await move()).toEqual({ worlds: 0, waiting: 0 });
    expect(await move(async () => false)).toEqual({ worlds: 0, waiting: 0 });
    expect(await move(async () => { d.sdk.setPlayer(8); return true; })).toEqual({ worlds: 0, waiting: 0 });
    await d.saves.ready;
    expect(d.saves.worlds()).toHaveLength(0);
    expect(new LocalSaves(storage).worlds()).toHaveLength(2);
    expect(await move(async () => true)).toEqual({ worlds: 2, waiting: 0 });
    expect(new LocalSaves(storage).worlds()).toHaveLength(0);
  });
  it("keep an unreadable or partial index exactly as found and flag it", async () => {
    const { storage } = await before(), d = alone(storage); await d.saves.ready;
    const index = storage.getItem("oce.local.index")!;
    for (const broken of ["{", "null", "{}", JSON.stringify([...JSON.parse(index), { mode: "lost" }])]) {
      storage.setItem("oce.local.index", broken);
      expect(await importLocal(d.saves, storage)).toEqual({ worlds: 0, waiting: 0, unreadable: true });
      expect(storage.getItem("oce.local.index")).toBe(broken);
    }
    storage.setItem("oce.local.index", index);
    expect(await importLocal(d.saves, storage)).toEqual({ worlds: 2, waiting: 0 });
  });
  it("report a damaged world, move the other and keep the damaged one locally", async () => {
    const { storage } = await before(), d = alone(storage); await d.saves.ready;
    const [first] = new LocalSaves(storage).worlds(), key = "oce.local.world." + first.id;
    storage.setItem(key, "{");
    expect(await importLocal(d.saves, storage)).toEqual({ worlds: 1, waiting: 0, unreadable: true });
    expect(new LocalSaves(storage).worlds()).toEqual([first]);
    expect(storage.getItem(key)).toBe("{");
  });
  it("do not resurrect a world deleted while its old copy is still on disk", async () => {
    const { storage } = await before(), d = alone(storage); await d.saves.ready;
    const [first] = new LocalSaves(storage).worlds(), w = fresh(d.p, "Delete me", first.seed);
    await d.saves.close();
    d.saves.setPref("imported", [[first.id + "@" + first.at, w.open.id]]);
    d.saves.remove(w.open.id);
    expect(await importLocal(d.saves, storage)).toEqual({ worlds: 1, waiting: 0 });
    expect(d.saves.worlds().map(w => w.seed)).not.toContain(first.seed);
  });
  it("come along once, with their blocks, and leave their old place only when kept", async () => {
    const { storage } = await before(), d = alone(storage);
    await d.saves.ready;
    expect(await importLocal(d.saves, storage as unknown as Storage, { journey: "The Shelf", workshop: "Workshop" })).toEqual({ worlds: 2, waiting: 0 });
    expect(names(d.p)).toEqual(["The Shelf", "Workshop"]);
    const w = await d.saves.load(d.saves.worlds().find((x) => x.name === "The Shelf")!.id);
    expect(w.seed).toBe(11); expect(w.edits?.length).toBeGreaterThan(10); expect((w.state as { tick: number }).tick).toBe(900);
    expect(await importLocal(d.saves, storage as unknown as Storage)).toEqual({ worlds: 0, waiting: 0 });
    expect(names(d.p).length).toBe(2);
  });
  it("do not move in preview, then recover once with settings in play even without a cloud", async () => {
    const { storage } = await before(), source = new LocalSaves(storage);
    source.setPref("settings", { master: 0.3 });
    const d = device({ phase: "preview", storage: "memory" }, storage);
    await d.saves.ready;
    const values: unknown[] = [];
    const recover = () => importLocal(d.saves, storage, {}, () => true, () => values.push(d.saves.pref("settings")));
    expect(await recover()).toEqual({ worlds: 0, waiting: 0 });
    expect(values).toEqual([]);
    expect(d.saves.worlds()).toHaveLength(0);
    expect(new LocalSaves(storage).worlds()).toHaveLength(2);
    d.sdk.setPhase("play");
    expect(await recover()).toEqual({ worlds: 2, waiting: 0 });
    expect(values).toEqual([{ master: 0.3 }]);
    const again = alone(storage); await again.saves.ready;
    expect(await importLocal(again.saves, storage)).toEqual({ worlds: 0, waiting: 0 });
    expect(new LocalSaves(storage).worlds()).toHaveLength(0);
    expect(again.saves.worlds()).toHaveLength(2);
    expect(await blocksOf(again.p, again.saves.worlds().find((w) => w.seed === 11)!.id)).toEqual(["0,0,77,3"]);
  });
  it("keep an empty build's inventory, old terrain and date without a block file", async () => {
    const storage = new MockStorage(), old = new LocalSaves(storage, () => 1234567);
    const w = old.create({ mode: "journey", seed: 1 });
    old.play(w, () => ({ edits: "", mode: "journey", day: 2, ticks: 88, state: { v: 1, tick: 88, pack: ["axe"] } }));
    old.touch(); await old.close();
    const d = alone(storage); await d.saves.ready;
    await importLocal(d.saves, storage);
    const again = alone(storage); await again.saves.ready;
    expect(await again.saves.load(again.saves.worlds()[0].id)).toMatchObject({
      gen: 3, seed: 1, at: 1234567, day: 2, state: { v: 1, tick: 88, pack: ["axe"] },
    });
  });
  it("leave the source intact through an interrupted read and an out-of-space write, then retry once", async () => {
    const { storage } = await before(), d = alone(storage); await d.saves.ready;
    const original = storage.getItem("oce.local.index");
    const moving = importLocal(d.saves, storage); d.saves.setPlaying(false);
    expect(await moving).toEqual({ worlds: 0, waiting: 0 });
    expect(d.saves.worlds()).toHaveLength(0);
    d.saves.setPlaying(true);
    storage.room = 0;
    await importLocal(d.saves, storage);
    expect(storage.getItem("oce.local.index")).toBe(original);
    expect(new LocalSaves(storage).worlds()).toHaveLength(2);
    storage.room = Infinity;
    await importLocal(d.saves, storage);
    expect(new LocalSaves(storage).worlds()).toHaveLength(0);
    const again = alone(storage); await again.saves.ready;
    expect(again.saves.worlds()).toHaveLength(2);
  });
  it("ignore a receipt for a world that never made it to this device", async () => {
    const { storage } = await before(), d = alone(storage); await d.saves.ready;
    const [first] = new LocalSaves(storage).worlds();
    d.saves.setPref("imported", [[first.id + "@" + first.at, "missing"]]);
    expect(await importLocal(d.saves, storage)).toEqual({ worlds: 2, waiting: 0 });
    expect(d.saves.worlds()).toHaveLength(2);
  });
  it("keep the number of the land they were built on, so none opens on another one", async () => {
    const { storage } = await before(GENERATOR_VERSION - 1, 1), d = alone(storage); await d.saves.ready;
    await importLocal(d.saves, storage as unknown as Storage, { journey: "The Shelf", workshop: "Workshop" });
    const gen = Object.fromEntries(d.saves.worlds().map((w) => [w.name, landOf(w.gen)])); expect(gen).toEqual({ "The Shelf": "older", Workshop: "older" });
    expect((await d.saves.load(d.saves.worlds().find((x) => x.name === "The Shelf")!.id)).edits?.length, "and nothing in it is touched").toBeGreaterThan(10);
  });
  it("of 1.x stay closed also where nobody has built anything, for what their maker carries is of another game", () => {
    const built = (gen: number) => { const s = new EditStore(); s.addUnseen(keyOf(0, 0), 5, 1); return toBase64(encodeEdits(s, 1, gen)); };
    expect([landOf(landOfWorld({ v: 1 }, "")), landOf(landOfWorld({ v: 1 }, built(3))), landOf(landOfWorld({ v: SNAPSHOT_VERSION }, "")), landOf(landOfWorld({ v: SNAPSHOT_VERSION }, built(GENERATOR_VERSION)))]).toEqual(["older", "older", null, null]);
  });
  it("wait while somebody already plays", async () => {
    const { storage } = await before(), d = alone(storage);
    await d.saves.ready;
    const game = fresh(d.p, "Now");
    expect(await importLocal(d.saves, storage as unknown as Storage, {}, () => false)).toEqual({ worlds: 0, waiting: 0 });
    game.build(0, 0, 5, 2); await d.saves.flush();
    expect(names(d.p)).toEqual(["Now"]);
    expect(await importLocal(alone(storage).saves, storage as unknown as Storage)).toBeTruthy();
  });
  it("can be archived intact even when all eight places are in use", async () => {
    const { storage } = await before(GENERATOR_VERSION - 1, 1), d = alone(storage);
    await d.saves.ready;
    for (let i = 0; i < 8; i++) { fresh(d.p, `W${i}`, i); await d.saves.close(); }
    expect(await importLocal(d.saves, storage as unknown as Storage)).toEqual({ worlds: 2, waiting: 0 });
    const reopened = alone(storage);
    await reopened.saves.ready;
    expect(reopened.saves.worlds()).toHaveLength(10);
    const archive = reopened.saves.worlds().find((w) => w.gen < GENERATOR_VERSION && w.seed === 11)!;
    expect(await blocksOf(reopened.p, archive.id)).toEqual(["0,0,77,3"]);
    expect(reopened.saves.canCreate).toBe(false);
  });
  it("stay on the device while the save has no place for them", async () => {
    const { storage } = await before(), d = alone(storage);
    await d.saves.ready;
    for (let i = 0; i < 7; i++) { fresh(d.p, `W${i}`, i); await d.saves.flush(); }
    expect(await importLocal(d.saves, storage as unknown as Storage)).toEqual({ worlds: 1, waiting: 1 });
    d.saves.remove(d.saves.worlds().find((w) => w.name === "W0")!.id);
    expect(await importLocal(d.saves, storage as unknown as Storage)).toEqual({ worlds: 1, waiting: 0 });
  });
});
