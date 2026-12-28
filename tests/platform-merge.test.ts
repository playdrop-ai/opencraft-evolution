/** The save document on its own: regions, joining two versions, names, and the size limit. */
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { CHEST } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import type { SimSnapshot } from "../src/sim";
import { EditStore, GENERATOR_VERSION, decodeEdits, encodeEdits } from "../src/world";
import { keyOf } from "../src/world/chunks";
import { LANES, SAVE_LIMIT, blankDoc, cleanName, contains, covers, docSize, freeName, guestsOf, joinLines, lacks, lineOf, madeOf, metaText, pastOf, readDoc, utf8Size, type SaveDoc, type SavedWorld } from "../src/platform/cloud/doc";
import { fit } from "../src/platform/cloud/fit";
import { inflate } from "../src/platform/cloud/inflate";
import { mergeDocs, mergeWorld } from "../src/platform/cloud/merge";
import { packState, unpackState } from "../src/platform/cloud/pack";
import { Splitter, joinEdits, mergeRegion, splitEdits } from "../src/platform/cloud/regions";
import { joinStates, settle } from "../src/platform/cloud/sim-state";

const SEED = 77;
type Cell = [cx: number, cz: number, index: number, state: number];
const edits = (cells: Cell[], seed = SEED, gen = GENERATOR_VERSION) => {
  const s = new EditStore();
  for (const [cx, cz, index, state] of cells) s.addUnseen(keyOf(cx, cz), index, state);
  return encodeEdits(s, seed, gen);
};
const cells = (regions: Record<string, string>) => {
  const { edits: e, damaged } = joinEdits(regions, SEED, GENERATOR_VERSION);
  return { damaged, list: (e ? decodeEdits(e).cells : []).map((c) => [c.cx, c.cz, c.index, c.state].join()).sort() };
};
let n = 0;
const stamp = () => `s${++n}`;
const world = (c: Cell[], more: Partial<SavedWorld> = {}): SavedWorld => ({
  name: "Home", seed: SEED, gen: GENERATOR_VERSION, mode: "journey", day: 1, ticks: 100, made: 1, at: 1000, stamp: stamp(), regions: splitEdits(edits(c)).regions, state: { t: 1 }, ...more,
});
/** A version somebody made out of `w`. */
const after = (w: SavedWorld, c: Cell[], more: Partial<SavedWorld> = {}): SavedWorld => world(c, { past: pastOf([w]), ...more });
const doc = (worlds: Record<string, SavedWorld>, more: Partial<SaveDoc> = {}): SaveDoc => ({ ...blankDoc(), worlds, ...more });

describe("edits by region", () => {
  const some: Cell[] = [[0, 0, 5, 9], [1, 1, 700, 3], [2, 0, 5, 9], [-1, -1, 32767, 1], [-3, 4, 12, 44]];
  it("splits into 32 by 32 block regions and joins back to the same edits", () => {
    const split = splitEdits(edits(some));
    expect(Object.keys(split.regions).sort()).toEqual(["-1,-1", "-2,2", "0,0", "1,0"]);
    expect(split.seed).toBe(SEED);
    expect(cells(split.regions)).toEqual({ damaged: [], list: some.map((c) => c.join()).sort() });
  });
  it("gives the same text whatever order the blocks were placed in", () => {
    expect(splitEdits(edits([...some].reverse())).regions).toEqual(splitEdits(edits(some)).regions);
  });
  it("packs only the regions that changed when the same world is split again, with the same result", () => {
    const s = new Splitter(), many: Cell[] = Array.from({ length: 200 }, (_, i) => [i % 20, 0, 100 + i, 3]);
    expect(s.split(edits(many)).regions).toEqual(splitEdits(edits(many)).regions); expect(s.packed).toBe(10);
    s.split(edits(many)); expect(s.packed).toBe(10);
    const next: Cell[] = [...many.slice(1), [0, 0, 5000, 4], [40, 40, 1, 1]];
    expect(s.split(edits(next)).regions).toEqual(splitEdits(edits(next)).regions); expect(s.packed).toBe(12);
    const state: Cell[] = next.map(([a, b, c, d], i) => [a, b, c, i === 5 ? 9 : d]);
    expect(s.split(edits(state)).regions).toEqual(splitEdits(edits(state)).regions); expect(s.packed).toBe(13);
    // Another world has nothing in common with this one, even where its blocks are the same.
    expect(s.split(edits(state, 5)).regions).toEqual(splitEdits(edits(state, 5)).regions);
  });
  it("leaves out a damaged region, names it and keeps the rest", () => {
    const { regions } = splitEdits(edits(some));
    const out = cells({ ...regions, "0,0": "not base64 at all", "9,9": splitEdits(edits([[18, 18, 1, 1]], 5)).regions["9,9"] });
    expect(out.damaged.sort()).toEqual(["0,0", "9,9"]);
    expect(out.list).toHaveLength(3);
  });
  it("keeps a region of another land out of this one, and hands it back word for word", () => {
    const mine = splitEdits(edits([[0, 0, 1, 1]])).regions["0,0"], old = splitEdits(edits([[0, 0, 2, 2]], SEED, GENERATOR_VERSION - 1)).regions["0,0"], lost: string[] = [];
    expect(mergeRegion(undefined, mine, old, false, (text) => lost.push(text))).toBe(mine); expect(lost).toEqual([old]);
  });
  it("joins one region cell by cell", () => {
    const r = (c: Cell[]) => splitEdits(edits(c)).regions["0,0"];
    const base = r([[0, 0, 1, 1], [0, 0, 2, 2], [0, 0, 3, 3]]);
    // Mine removes cell 1 and changes 2; theirs changes 2 and 3 and adds 4.
    const mine = r([[0, 0, 2, 20], [0, 0, 3, 3]]), theirs = r([[0, 0, 1, 1], [0, 0, 2, 22], [0, 0, 3, 33], [0, 0, 4, 4]]);
    expect(cells({ a: mergeRegion(base, mine, theirs, true)! }).list).toEqual(["0,0,2,20", "0,0,3,33", "0,0,4,4"]);
    expect(cells({ a: mergeRegion(undefined, mine, theirs, false)! }).list).toEqual(["0,0,1,1", "0,0,2,20", "0,0,3,3", "0,0,4,4"]);
    expect(mergeRegion(base, base, theirs, true)).toBe(theirs);
    expect(mergeRegion(base, mine, base, true)).toBe(mine);
    expect(mergeRegion(undefined, undefined, theirs, false)).toBe(theirs);
    expect(mergeRegion(base, "broken", theirs, true)).toBe(theirs);
  });
});

describe("joining two versions of a world", () => {
  const base = world([[0, 0, 1, 1]], { ticks: 100 });
  it("keeps what was built in different places on both sides", () => {
    const mine = after(base, [[0, 0, 1, 1], [0, 0, 2, 2]], { ticks: 300, state: { who: "mine" } });
    const theirs = after(base, [[0, 0, 1, 1], [8, 8, 7, 7]], { ticks: 200, state: { who: "theirs" }, at: 5000 });
    const out = mergeWorld([base], mine, theirs, stamp);
    expect(cells(out.regions).list).toEqual(["0,0,1,1", "0,0,2,2", "8,8,7,7"]);
    expect(out.state).toEqual({ who: "mine" });                       // the longer history leads
    expect(out.stamp).not.toBe(mine.stamp);
    // From the other device's point of view the blocks are the same.
    expect(cells(mergeWorld([base], theirs, mine, stamp).regions).list).toEqual(cells(out.regions).list);
    for (const w of [base, mine, theirs]) expect(contains(out, w)).toBe(true);
    expect(contains(mine, theirs)).toBe(false);
  });
  it("takes the only side that changed as it is", () => {
    const theirs = after(base, [[3, 3, 3, 3]], { ticks: 400 });
    expect(mergeWorld([], base, theirs, stamp)).toBe(theirs);
    expect(mergeWorld([], theirs, base, stamp)).toBe(theirs);
    const later = after(after(theirs, [], { ticks: 1 }), []);           // some versions further on, and on a slower clock
    expect(mergeWorld([], later, base, stamp)).toBe(later);
  });
  it("takes nothing away when nothing proves what both had in common", () => {
    // Theirs has no block 1. Without the version both come from, nobody can say whether it was removed or never there.
    const old = world([[0, 0, 1, 1]]), mine = after(old, [[0, 0, 1, 1], [0, 0, 2, 2]]), theirs = after(old, [[0, 0, 3, 3]]);
    const list = (known: SavedWorld[]) => cells(mergeWorld(known, mine, theirs, stamp).regions).list;
    expect(list([old])).toEqual(["0,0,2,2", "0,0,3,3"]);
    expect(list([])).toEqual(["0,0,1,1", "0,0,2,2", "0,0,3,3"]);
    expect(list([world([[0, 0, 1, 1]]), mine, theirs])).toEqual(["0,0,1,1", "0,0,2,2", "0,0,3,3"]);   // a stranger, and each side's own
  });
  it("does not take an older common version when the two have had a later one", () => {
    const old = world([[0, 0, 1, 1]]), later = after(old, [[0, 0, 2, 2]]), mine = after(later, [[0, 0, 2, 2], [0, 0, 5, 5]]), theirs = after(later, [[0, 0, 6, 6]]);
    // Against `old` block 2 would look like something both have added.
    expect(cells(mergeWorld([old, later], mine, theirs, stamp).regions).list).toEqual(["0,0,5,5", "0,0,6,6"]);
    expect(cells(mergeWorld([old], mine, theirs, stamp).regions).list).toEqual(["0,0,2,2", "0,0,5,5", "0,0,6,6"]);
  });
  it("keeps a short list of what a version contains, always with the one in the cloud", () => {
    let w = world([]);
    const first = w.stamp;
    for (let i = 0; i < 60; i++) w = world([], { past: pastOf([w], first) });
    expect(w.past).toHaveLength(LANES + 1); expect(w.past![LANES]).toBe(first);
    const other = world([], { past: ["p", "q"], guest: ["g"] }), both = pastOf([w, other]);
    expect(both.slice(0, 4)).toEqual([w.stamp, other.stamp, w.past![0], "p"]);
    expect(lineOf(other)).toEqual([other.stamp, "p", "q", "g"]);
  });
  it("lets one stamp speak for all before it in the same lane, and for no other", () => {
    const line = ["a.0:z", "b.0:5", "plain"];
    for (const s of ["a.0:z", "a.0:1", "a.0:a", "b.0:5", "b.0:4", "plain"]) expect(covers(line, s), s).toBe(true);
    for (const s of ["a.0:10", "b.0:6", "a.1:1", "a.0", "c.0:1", "plain:0x", "plai", "a.0:?", ""]) expect(covers(line, s), s).toBe(false);   // base 36: 10 comes after z
    expect(covers(["odd:?"], "odd:?")).toBe(true);                       // whatever a text looks like, it is itself
    expect(joinLines(["a.0:3", "b.0:9"], ["c.0:1", "a.0:12", "b.0:2"])).toEqual(["a.0:12", "c.0:1", "b.0:9"]);
    expect(guestsOf(["a.0:1", "b.0:1", "a.0:2", "c.0:1", "d.0:1", "e.0:1"])).toEqual(["a.0:2", "c.0:1", "d.0:1", "e.0:1"]);
  });
  it("does not grow with the number of saves", () => {
    let w = world([], { stamp: "a.0:1" });
    for (let i = 2; i < 5000; i++) w = world([], { stamp: `a.0:${i.toString(36)}`, past: pastOf([w], "a.0:1") });
    expect(w.past).toEqual([`a.0:${(4998).toString(36)}`]);
    expect(covers(lineOf(w), "a.0:1")).toBe(true);
  });
  it("finds the common version by its place in a lane", () => {
    // Both went on from a.0:5: one page in the same lane, another in its own.
    const five = world([[0, 0, 1, 1]], { stamp: "a.0:5", past: ["a.0:4"] }), four = world([[0, 0, 1, 1], [0, 0, 8, 8]], { stamp: "a.0:4" });
    const mine = world([[0, 0, 2, 2]], { stamp: "a.0:9", past: ["a.0:8"] }), theirs = world([[0, 0, 1, 1], [0, 0, 3, 3]], { stamp: "b.0:2", past: ["b.0:1", "a.0:5"] });
    expect(cells(mergeWorld([four, five], mine, theirs, stamp).regions).list).toEqual(["0,0,2,2", "0,0,3,3"]);
    expect(cells(mergeWorld([four, mine, theirs], mine, theirs, stamp).regions).list).toEqual(["0,0,1,1", "0,0,2,2", "0,0,3,3"]);   // not at hand: take nothing away
  });
  it("never lays the edits of one land over another: the longer history stays whole, the other is kept aside", () => {
    const base = world([[0, 0, 1, 1]]), old = after(base, [[0, 0, 1, 1], [0, 0, 2, 2]], { gen: GENERATOR_VERSION - 1, ticks: 900 }), next = after(base, [[0, 0, 1, 1], [0, 0, 3, 3], [4, 4, 5, 5]], { ticks: 500 });
    for (const [a, b] of [[old, next], [next, old]]) {
      const out = mergeWorld([base], a, b, stamp);
      // Its number stays what it was. With the higher one the next game would take old hills for new ones.
      expect(out).toMatchObject({ gen: GENERATOR_VERSION - 1, ticks: 900, regions: old.regions, state: old.state });
      expect(out.broken).toEqual({ ...next.regions, state: next.state }); expect(contains(out, old) && contains(out, next)).toBe(true);
      // Joining again adds nothing.
      expect(mergeWorld([base], out, b, stamp)).toEqual(out);
    }
    const young = { ...old, ticks: 100 }; expect(mergeWorld([base], young, next, stamp)).toMatchObject({ gen: GENERATOR_VERSION, regions: next.regions });
  });
  it("follows a new name from either side", () => {
    expect(mergeWorld([base], after(base, [], { ticks: 200 }), after(base, [], { name: "Cliff", ticks: 100 }), stamp).name).toBe("Cliff");
    expect(mergeWorld([base], after(base, [], { name: "Shore" }), after(base, [], { ticks: 200 }), stamp).name).toBe("Shore");
  });
});

describe("joining two documents", () => {
  it("never drops a world that exists on one side only", () => {
    const out = mergeDocs(null, doc({ a: world([]) }), doc({ b: world([], { name: "Other" }) }), stamp);
    expect(Object.keys(out.doc.worlds).sort()).toEqual(["a", "b"]);
    expect(out.added).toEqual(["b"]);
  });
  it("numbers a guest's world when the account already uses its name", () => {
    const out = mergeDocs(null, doc({ g: world([]) }), doc({ a: world([]) }), stamp).doc.worlds;
    expect([out.a.name, out.g.name]).toEqual(["Home", "Home 2"]);
  });
  it("lets a deletion through, unless the world was changed since, whatever the clocks say", () => {
    const w = world([], { at: 1000 }), base = doc({ a: w });
    const deleted = doc({}, { gone: { a: { at: 2000, was: lineOf(w) } } });
    expect(mergeDocs(base, deleted, base, stamp).doc.worlds).toEqual({});
    expect(mergeDocs(base, base, deleted, stamp).doc).toMatchObject({ worlds: {}, gone: { a: { at: 2000 } } });
    for (const at of [3000, 1500, 10]) {                               // after, before, and on a clock far behind
      const played = doc({ a: { ...after(w, []), stamp: "later", at } });
      expect(mergeDocs(base, played, deleted, stamp).doc).toMatchObject({ worlds: { a: { stamp: "later" } }, gone: {} });
      const back = mergeDocs(base, deleted, played, stamp);
      expect(back.doc.worlds.a.stamp).toBe("later"); expect(back.added).toEqual(["a"]);   // and that side hears of it
    }
    expect(mergeDocs(null, doc({ a: w }), deleted, stamp).doc.worlds).toEqual({});   // the stamp proves it, whoever asks
    expect(Object.keys(mergeDocs(null, doc({ a: w }), doc({}, { gone: { a: { at: 9000, was: ["another"] } } }), stamp).doc.worlds)).toEqual(["a"]);   // nobody knows: keep it
    // The cloud held this very version before, so whoever deleted it there had it. Only a merge with the cloud may say so.
    const long = doc({}, { gone: { a: { at: 9000, was: ["another"] } } }), before = () => w.stamp;
    expect(mergeDocs(base, base, long, stamp).doc.worlds).toEqual({ a: w });
    expect(mergeDocs(base, base, long, stamp, undefined, before).doc).toMatchObject({ worlds: {}, gone: { a: { at: 9000 } } });
    expect(Object.keys(mergeDocs(base, doc({ a: after(w, []) }), long, stamp, undefined, before).doc.worlds)).toEqual(["a"]);   // but not a later one
    expect(mergeDocs(base, base, doc({}), stamp, undefined, before).doc.worlds).toEqual({ a: w });   // and an empty save says nothing
    // Both deleted it, each a different version of it.
    const twice = mergeDocs(null, deleted, doc({}, { gone: { a: { at: 3000, was: ["later"] } } }), stamp).doc.gone.a;
    expect({ ...twice, was: [...twice.was].sort() }).toEqual({ at: 3000, was: ["later", w.stamp] });
  });
  it("lets a deletion through to a version that only joins or numbers what was deleted", () => {
    const w = world([]), a = after(w, [[0, 0, 1, 1]]), b = after(w, [[0, 0, 2, 2]]), more = after(b, [[0, 0, 3, 3]]);
    const mine = mergeWorld([w], a, b, stamp), theirs = mergeWorld([w], b, a, stamp), again = mergeWorld([w], mine, more, stamp);
    expect(mine.stamp).not.toBe(theirs.stamp); expect([...mine.of!].sort()).toEqual([a.stamp, b.stamp].sort());
    const left = (was: string[], v: SavedWorld) => Object.keys(mergeDocs(null, doc({ a: v }), doc({}, { gone: { a: { at: 1, was } } }), stamp).doc.worlds).length;
    expect(left(lineOf(theirs), mine)).toBe(0);                         // the same two, joined by another page
    expect(left([a.stamp, b.stamp], again)).toBe(1); expect(left([a.stamp, b.stamp, more.stamp], again)).toBe(0);
    expect(left(lineOf(a), mine)).toBe(1); expect(left(lineOf(theirs), after(mine, [[0, 0, 9, 9]]))).toBe(1);   // somebody built since
    const named = mergeDocs(null, doc({ g: w }), doc({ a: world([]) }), stamp).doc.worlds.g;
    expect(named).toMatchObject({ name: "Home 2", of: [w.stamp] }); expect(left(lineOf(w), named)).toBe(0);
    expect(left(["x"], { ...w, of: [] })).toBe(1);                      // a list that says nothing proves nothing
    const many = Array.from({ length: LANES + 1 }, () => world([]));
    expect(madeOf(...many)).toEqual({}); expect(madeOf(...many.slice(1)).of).toHaveLength(LANES);
  });
  it("keeps the best of every goal, the changed preferences and the one review request", () => {
    const base = doc({}, { prefs: { volume: 5, look: "a" } });
    const out = mergeDocs(base, doc({}, { goals: { x: 3, y: 1 }, prefs: { volume: 9, look: "a" } }), doc({}, { goals: { x: 2, z: 4 }, prefs: { volume: 5, look: "b" }, asked: true }), stamp).doc;
    expect(out.goals).toEqual({ x: 3, y: 1, z: 4 });
    expect(out.prefs).toEqual({ volume: 9, look: "b" });
    expect(out.asked).toBe(true);
  });
  it("carries a world it cannot read word for word", () => {
    const odd = { worlds: { ok: world([]), odd: { shape: "from another age" } } };
    const d = readDoc(odd);
    expect(Object.keys(d.worlds)).toEqual(["ok"]);
    expect(mergeDocs(null, blankDoc(), d, stamp).doc.unread).toEqual({ odd: { shape: "from another age" } });
    expect(readDoc(JSON.parse(JSON.stringify(d)))).toEqual(d);
  });
  it("drops such a world only when that very text was deleted, and keeps both of two", () => {
    const a = doc({}, { unread: { odd: { x: 1, y: 2 } } }), other = doc({}, { unread: { odd: { x: 9 } } }), gone = doc({}, { gone: { odd: { at: 5, was: [] } } });
    expect(mergeDocs(a, gone, doc({}, { unread: { odd: { y: 2, x: 1 } } }), stamp).doc).toMatchObject({ unread: {}, gone: { odd: { at: 5 } } });
    expect(mergeDocs(a, gone, other, stamp).doc).toMatchObject({ unread: { odd: { x: 9 } }, gone: {} });
    const both = mergeDocs(null, a, other, stamp).doc;
    expect(both.unread).toEqual({ odd: { x: 9 }, "odd+": { x: 1, y: 2 } });
    for (const again of [a, other, both]) expect(Object.keys(mergeDocs(null, both, again, stamp).doc.unread)).toHaveLength(2);   // no third one
  });
  it("refuses to touch a save from a newer game", () => { expect(() => readDoc({ saveVersion: 99 })).toThrow("save_from_newer_game"); });
  it("reads anything else as an empty save", () => { for (const v of [null, 5, "x", [], {}, { worlds: 4 }]) expect(readDoc(v)).toEqual(blankDoc()); });
  it("does not care in which order a database returns the fields", () => {
    expect(metaText(doc({}, { goals: { a: 1, b: 2 } }))).toBe(metaText(doc({}, { goals: { b: 2, a: 1 } })));
  });
});

describe("the size limit", () => {
  const big = (kb: number, at: number, name = `W${at}`) => world([], { name, at, regions: { "0,0": "A".repeat(kb * 1024) } });
  it("prioritizes playable progress before adding a newer archive, without removing an archive already online", () => {
    const old = { ...big(520, 900), gen: GENERATOR_VERSION - 1 }, latest = big(530, 120);
    const stored = doc({ current: big(120, 100) }), wanted = doc({ old, current: latest });
    const out = fit(wanted, stored, SAVE_LIMIT, null);
    expect(out.held).toEqual(["old"]);
    expect(out.doc.worlds.current).toBe(latest);
    const both = fit(wanted, doc({ old, ...stored.worlds }), SAVE_LIMIT, "current");
    expect(both.held).toEqual(["current"]);
    expect(both.doc.worlds.old).toBe(old);
    expect(both.doc.worlds.current).toBe(stored.worlds.current);
  });
  it("measures the document as the server will", () => {
    const d = doc({ a: big(3, 1), "é": world([], { name: "Île 世界 🌿" }) }, { prefs: { a: "ü" } });
    expect(docSize(d)).toBeGreaterThanOrEqual(new TextEncoder().encode(JSON.stringify(d)).length - 2);
    expect(docSize(d) - new TextEncoder().encode(JSON.stringify(d)).length).toBeLessThan(4);
    expect(utf8Size("aé世🌿")).toBe(new TextEncoder().encode("aé世🌿").length);
  });
  it("keeps the last good version of a world that grew too large and saves the others", () => {
    const stored = doc({ a: big(300, 1), b: big(300, 2) });
    const wanted = doc({ a: big(900, 3), b: big(350, 2), c: big(10, 1) });
    const out = fit(wanted, stored, SAVE_LIMIT, "a");
    expect(out.held).toEqual(["a"]);
    expect(out.doc.worlds.a).toBe(stored.worlds.a);
    expect(out.doc.worlds.b).toBe(wanted.worlds.b);
    expect(out.doc.worlds.c).toBe(wanted.worlds.c);
    expect(out.bytes).toBe(docSize(out.doc));
    expect(out.bytes).toBeLessThanOrEqual(SAVE_LIMIT);
  });
  it("leaves out what nobody can read before it gives up a world", () => {
    const w = { ...big(500, 1), broken: { "0,0": "B".repeat(600 * 1024) } };
    const out = fit(doc({ a: w }), null, SAVE_LIMIT, null);
    expect(out.held).toEqual([]);
    expect(out.doc.worlds.a.broken).toBeUndefined();
    expect(out.bytes).toBe(docSize(out.doc));
    expect(lacks(out.doc.worlds.a, w)).toBe(true);                     // so this device knows that it has to keep it
    expect(fit(doc({ a: { ...w, regions: {} } }), null, SAVE_LIMIT, null).doc.worlds.a.broken).toEqual(w.broken);
  });
  it("lets unreadable worlds in last, and never pushes out one that is stored", () => {
    const odd = { x: "C".repeat(700 * 1024) }, a = big(400, 1);
    expect(fit(doc({ a }, { unread: { odd } }), null, SAVE_LIMIT, null)).toMatchObject({ held: ["odd"], doc: { unread: {}, worlds: { a } } });
    const out = fit(doc({ a }, { unread: { odd } }), doc({}, { unread: { odd } }), SAVE_LIMIT, null);
    expect(out).toMatchObject({ held: ["a"], doc: { unread: { odd }, worlds: {} } });
    const some = fit(doc({}, { unread: { odd, b: 1 } }), null, SAVE_LIMIT, null);
    expect(some.bytes - docSize(some.doc)).toBeLessThan(3); expect(some.bytes).toBeGreaterThanOrEqual(docSize(some.doc));
  });
});

describe("names", () => {
  it("cleans and shortens", () => {
    expect(cleanName("  Two\n\tlines  ", "x")).toBe("Two lines");
    expect(cleanName(" \u0007 ", "The Shelf")).toBe("The Shelf");
    expect([...cleanName("🌿".repeat(60), "x")]).toHaveLength(32);
  });
  it("counts up when a name is taken", () => {
    expect(freeName("Home", ["home", "Home 2"])).toBe("Home 3");
    expect(freeName("N".repeat(32), ["N".repeat(32)])).toBe(`${"N".repeat(30)} 2`);
  });
});

describe("world state", () => {
  it("packs a large state to text and back", async () => {
    const state = { slots: Array.from({ length: 400 }, (_, i) => ({ item: "stone", count: i })) };
    const packed = await packState(state);
    expect(typeof packed).toBe("string");
    expect((packed as string).length).toBeLessThan(JSON.stringify(state).length / 2);
    expect(unpackState(packed)).toEqual(state);
    expect(unpackState(await packState({ small: 1 }))).toEqual({ small: 1 });
    expect(() => unpackState("??")).toThrow();
  });
  it("unpacks whatever a browser may pack, and notices damage", () => {
    let r = 7;
    const next = () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) >>> 16;
    const samples = [new Uint8Array(0), new Uint8Array([5]), new Uint8Array(70_000), Uint8Array.from({ length: 90_000 }, next),
      new TextEncoder().encode(JSON.stringify(Array.from({ length: 3000 }, (_, i) => ({ item: ["dirt", "apple", "世界"][next() % 3], count: next() % 64, i }))))];
    for (const bytes of samples) for (const level of [0, 1, 6, 9]) for (const strategy of [0, 2, 4]) expect(Buffer.from(inflate(deflateSync(bytes, { level, strategy }))).equals(Buffer.from(bytes))).toBe(true);
    const good = deflateSync(samples[4]);
    let caught = 0;
    for (let i = 0; i < 400; i++) { const bad = Uint8Array.from(good); bad[next() % bad.length] ^= 1 << (next() % 8); try { inflate(bad); } catch { caught++; } }
    expect(caught).toBe(400);
    for (const n of [0, 1, 5, 6, good.length >> 1, good.length - 1]) expect(() => inflate(good.subarray(0, n))).toThrow();
    expect(() => inflate(deflateSync(new Uint8Array(40 * 1024 * 1024)))).toThrow();   // small to send, huge to open
  });
  type Held = [item: string, count: number] | null;
  const slots = (...held: Held[]) => Array.from({ length: CHEST }, (_, i) => (held[i] ? { item: held[i]![0], count: held[i]![1] } : null));
  const snap = (containers: Record<string, ReturnType<typeof slots>>, more: object = {}) => (
    { v: 2, seed: 3, nextId: 50, containers: Object.entries(containers), furnaces: [], grows: [], dying: [], loose: [], wet: [], lamps: [], seen: [], cards: [], waylamps: [{ state: "dark" }, { state: "dark" }], drops: [], player: { x: 1, y: 60, z: 2 }, ...more });
  const inside = (state: unknown, key: string) => new Map((state as { containers: [string, ReturnType<typeof slots>][] }).containers).get(key)?.filter((x) => x).map((x) => `${x!.item} ${x!.count}`);
  const fallen = (state: unknown) => (settle(state) as { drops: { item: string; count: number; id: number; x: number }[] }).drops;
  it("keeps chests, lamps, cards and lit Waylamps of both histories", () => {
    const a = snap({ "1,1,1": slots(["dirt", 3]) }, { lamps: [[1, 2, 3]], cards: ["x"], waylamps: [{ state: "lit" }, { state: "dark" }], player: "a" });
    const b = snap({ "2,2,2": slots(["apple", 1]) }, { lamps: [[1, 2, 3], [4, 5, 6]], cards: ["y"], waylamps: [{ state: "awake" }, { state: "lit" }], player: "b" });
    const out = joinStates(a, b);
    expect(out).toMatchObject({ player: "a", cards: ["x", "y"], waylamps: [{ state: "lit" }, { state: "lit" }] });
    expect(inside(out, "1,1,1")).toEqual(["dirt 3"]); expect(inside(out, "2,2,2")).toEqual(["apple 1"]);
    expect((out as { lamps: unknown[] }).lamps).toHaveLength(2);
    expect(joinStates(a, { v: 1 })).toBe(a);
    expect(joinStates(a, null)).toBe(a);
  });
  const K = "1,1,1";
  it.each<[string, Held[], Held[], Held[], string[]]>([
    ["only the shorter history put something in", [], [], [["iron_ingot", 40]], ["iron_ingot 40"]],
    ["only the leading one did", [], [["dirt", 5]], [], ["dirt 5"]],
    ["both did", [["dirt", 10]], [["dirt", 15]], [["dirt", 13], ["apple", 2]], ["dirt 18", "apple 2"]],
    ["the leading one took it out", [["dirt", 10]], [], [["dirt", 10]], []],
    ["it took it out while the other put more in", [["dirt", 10]], [], [["dirt", 14]], ["dirt 4"]],
    ["the shorter one took it out, into a pack that is not kept", [["dirt", 10]], [["dirt", 10]], [], ["dirt 10"]],
    ["one only moved things around", [["dirt", 10], ["apple", 2]], [["apple", 2], ["dirt", 10]], [["dirt", 4], ["dirt", 6], ["apple", 2]], ["apple 2", "dirt 10"]],
  ])("joins a chest both know: %s", (_name, base, lead, other, want) => {
    expect(inside(joinStates(snap({ [K]: slots(...lead) }), snap({ [K]: slots(...other) }), snap({ [K]: slots(...base) })), K)).toEqual(want);
  });
  it("adds only what is missing when the shared version is not known", () => {
    expect(inside(joinStates(snap({ [K]: slots(["dirt", 10]) }), snap({ [K]: slots(["dirt", 12], ["apple", 1]) })), K)).toEqual(["dirt 12", "apple 1"]);
    // Both opened the same old camp chest for the first time.
    expect(inside(joinStates(snap({ [K]: slots(["paper", 2]) }), snap({ [K]: slots(["paper", 2]) }), snap({})), K)).toEqual(["paper 2"]);
  });
  it("lays things whose chest is full or gone at the maker's feet, once", () => {
    const full = slots(...Array.from({ length: CHEST }, (): Held => ["wood_pickaxe", 1]));
    const base = snap({ [K]: slots(), b: slots(["dirt", 7]), c: slots() });
    const lead = snap({ [K]: full, b: slots(["dirt", 9]) }), other = snap({ [K]: slots(["apple", 40]), c: slots(["dirt", 1]) });
    let out = joinStates(lead, other, base);
    expect(inside(out, K)).toHaveLength(CHEST); expect(inside(out, "b")).toBeUndefined(); expect(inside(out, "c")).toBeUndefined();
    expect(fallen(out).map((d) => `${d.id} ${d.item} ${d.count} ${d.x}`).sort()).toEqual(["50 apple 40 1", "51 dirt 10 1"]);
    // The game has not loaded it yet and saves again, and again: nothing piles up and nothing gets lost.
    for (let i = 0; i < 3; i++) out = joinStates(lead, out, lead);
    expect(fallen(out).map((d) => `${d.item} ${d.count}`).sort()).toEqual(["apple 40", "dirt 10"]);
    expect(settle(out)).not.toHaveProperty("spill");
    // Once it was loaded and played on, a device that still has the old version does not bring it back.
    expect(settle(joinStates(snap({ [K]: full }), out, out))).toMatchObject({ drops: [] });
    expect(settle(null)).toBeNull(); expect(settle(lead)).toBe(lead);
  });
  it("keeps the wear of a tool, and does not make two of one that was used and put back", () => {
    const worn = (item: string, ...wear: number[]) => slots(...wear.map((): Held => [item, 1])).map((s, i) => (s ? { ...s, wear: wear[i] } : s)), all = (state: unknown) => new Map((state as SimSnapshot).containers).get(K)!.filter(Boolean).map((s) => s!.wear ?? 0);
    const join = (base: number[], lead: number[], other: number[]) => all(joinStates(snap({ [K]: worn("iron_pickaxe", ...lead) }), snap({ [K]: worn("iron_pickaxe", ...other) }), snap({ [K]: worn("iron_pickaxe", ...base) })));
    expect(join([], [], [77])).toEqual([77]); expect(join([5], [5], [30])).toEqual([5]); expect(join([5], [5], [5, 30])).toEqual([5, 30]); expect(join([5], [], [5])).toEqual([]);
    const gone = joinStates(snap({}), snap({ [K]: worn("iron_pickaxe", 77, 0) }), snap({ [K]: slots() })); expect(fallen(gone).map((d) => (d as { wear?: number }).wear ?? 0)).toEqual([77, 0]);
  });
  it("joins furnaces: what one put in and what one made, and iron is not ore as well", () => {
    type F = [raw: Held, fuel: Held, done: Held];
    const oven = (f: F | null, at = 0) => (f ? { furnaces: [[K, { slots: f.map((s) => (s ? { item: s[0], count: s[1] } : null)), burn: 0, full: 0, cook: 0, at }]] } : {});
    const join = (base: F | null | undefined, lead: F | null, other: F | null) => { const out = joinStates(snap({}, oven(lead)), snap({}, oven(other)), base === undefined ? null : snap({}, oven(base))) as SimSnapshot; return [new Map(out.furnaces).get(K)?.slots.map((s) => (s ? `${s.item} ${s.count}` : "")), fallen(out).map((d) => `${d.item} ${d.count}`).sort()]; };
    const raw = (n: number): Held => ["raw_iron", n], iron = (n: number): Held => ["iron_ingot", n], coal = (n: number): Held => ["coal", n];
    expect(join([raw(3), coal(1), null], [raw(3), coal(1), null], [null, null, iron(3)])).toEqual([["raw_iron 3", "coal 1", ""], []]);
    expect(join([raw(3), null, null], [raw(3), null, null], [raw(4), coal(2), iron(4)])).toEqual([["raw_iron 4", "coal 2", "iron_ingot 4"], []]);       // five more came, and four of all were done
    expect(join([null, null, null], [["sand", 2], null, null], [raw(5), null, null])).toEqual([["sand 2", "", ""], ["raw_iron 5"]]);
    expect(join(undefined, [null, null, iron(3)], [raw(3), null, null])).toEqual([["", "", "iron_ingot 3"], []]);
    expect(join(undefined, null, [raw(3), coal(1), null])).toEqual([["raw_iron 3", "coal 1", ""], []]); expect(join([raw(3), null, null], null, [raw(5), null, null])).toEqual([undefined, ["raw_iron 2"]]);
    // A chest on the one device where a furnace stands on the other.
    const mixed = joinStates(snap({ [K]: slots(["dirt", 1]) }), snap({}, oven([raw(2), null, null]))) as SimSnapshot; expect([mixed.furnaces, inside(mixed, K), fallen(mixed).map((d) => d.item)]).toEqual([[], ["dirt 1"], ["raw_iron"]]);
  });
  it("gives a box to the block that won its cell, and to no other", () => {
    // One cell of the land, changed on both devices since they were last the same. The device that joins keeps its block, the longer history its state.
    const y = 60, at = "3,60,5", index = (y << 8) | (5 << 4) | 3, chest = (...held: Held[]) => ({ containers: [[at, slots(...held)]] as [string, ReturnType<typeof slots>][] });
    const oven = (done: Held) => ({ furnaces: [[at, { slots: [null, null, done && { item: done[0], count: done[1] }], burn: 0, full: 0, cook: 0, at: 9 }]] });
    const join = (base: [block: number, state: object] | null, mine: [block: number, state: object], theirs: [block: number, state: object]) => {
      const made = (from: SavedWorld | null, [block, state]: [number, object], ticks: number) => (from ? after(from, block ? [[0, 0, index, block]] : [], { ticks, state: snap({}, state) }) : world(block ? [[0, 0, index, block]] : [], { ticks, state: snap({}, state) }));
      const first = made(null, base ?? [0, {}], 100);
      return [[200, 300], [300, 200]].map(([a, b]) => {
        const out = mergeWorld([first], made(first, mine, a), made(first, theirs, b), stamp), state = out.state as unknown as SimSnapshot;
        const left = fallen(state).map((d) => `${d.item} ${d.count}`).sort(), again = joinStates(state, state, state) as SimSnapshot;
        expect([again.containers, again.furnaces, fallen(again).length]).toEqual([state.containers, state.furnaces, left.length]);
        return [cells(out.regions).list.map((c) => Number(c.split(",")[3])).join(), inside(state, at), new Map(state.furnaces).get(at)?.slots.filter((s) => s).map((s) => `${s!.item} ${s!.count}`), left];
      });
    };
    const both = (want: unknown) => [want, want], { stone, furnace } = BLOCK, box = BLOCK.chest;
    // A wall here and a chest there, whose things would lie behind the wall for ever.
    expect(join(null, [stone, {}], [box, chest(["diamond", 30])])).toEqual(both([`${stone}`, undefined, undefined, ["diamond 30"]]));
    // A chest here and a wall there: it is a chest somebody set down, with what is in it, and not one that nobody has opened yet.
    expect(join(null, [box, chest(["diamond", 30])], [stone, {}])).toEqual(both([`${box}`, ["diamond 30"], undefined, []]));
    expect(join(null, [box, {}], [stone, {}])).toEqual(both([`${box}`, [], undefined, []]));
    // A chest here and a furnace there, and the other way round.
    expect(join(null, [box, chest(["diamond", 30])], [furnace, oven(["iron_ingot", 20])])).toEqual(both([`${box}`, ["diamond 30"], undefined, ["iron_ingot 20"]]));
    expect(join(null, [furnace, oven(["iron_ingot", 20])], [box, chest(["diamond", 30])])).toEqual(both([`${furnace}`, undefined, ["iron_ingot 20"], ["diamond 30"]]));
    // Known to both: walled over here, filled there.
    const [short, long] = join([box, chest(["gold_ingot", 5])], [stone, {}], [box, chest(["gold_ingot", 5], ["diamond", 30])]);
    expect(short).toEqual([`${stone}`, undefined, undefined, ["diamond 30", "gold_ingot 5"]]); expect(long).toEqual([`${stone}`, undefined, undefined, ["diamond 30"]]);
  });
  it("lets the fields of both go on growing", () => {
    const out = joinStates(snap({}, { grows: [[1, 60, 1, 900]], loose: [[5, 5, 5]] }), snap({}, { grows: [[1, 60, 1, 400], [2, 60, 1, 500]], dying: [[9, 9, 9, 7]] })) as SimSnapshot;
    expect([...out.grows].sort((a, b) => a[0] - b[0])).toEqual([[1, 60, 1, 900], [2, 60, 1, 500]]); expect([out.loose, out.dying]).toEqual([[[5, 5, 5]], [[9, 9, 9, 7]]]);
  });
  it("joins packed states at once, and keeps one that cannot be read", async () => {
    const pad = { cards: Array.from({ length: 300 }, (_, i) => `card_${i}`) };
    const pack = async (c: ReturnType<typeof slots>, ticks: number, past: string[] = []) => world([], { ticks, past, state: await packState(snap({ [K]: c }, pad)) });
    const base = await pack(slots(), 100), a = await pack(slots(["dirt", 1]), 300, lineOf(base)), b = await pack(slots(["apple", 2]), 200, lineOf(base));
    expect(typeof base.state).toBe("string");
    for (const out of [mergeWorld([base], a, b, stamp), mergeWorld([base], b, a, stamp)]) expect(inside(out.state, K)).toEqual(["dirt 1", "apple 2"]);
    const hurt = { ...a, state: "z1:AAAA" };
    for (const out of [mergeWorld([base], hurt, b, stamp), mergeWorld([base], b, hurt, stamp)]) { expect(out.state).toBe(b.state); expect(out.broken).toEqual({ state: "z1:AAAA" }); }
  });
  it("carries broken parts along, whichever version wins", () => {
    const base = world([[0, 0, 1, 1]]), mine = { ...base, broken: { "0,0": "junk" } }, theirs = after(base, [[0, 0, 2, 2]]);
    expect(mergeWorld([base], mine, theirs, stamp)).toEqual({ ...theirs, broken: { "0,0": "junk" } });
    expect(mergeWorld([base], theirs, mine, stamp)).toEqual({ ...theirs, broken: { "0,0": "junk" } });
    const hurt = after(base, [], { regions: { "0,0": "also junk" } });
    for (const out of [mergeWorld([base], hurt, theirs, stamp), mergeWorld([base], theirs, hurt, stamp)]) {
      expect(cells(out.regions)).toEqual({ damaged: [], list: ["0,0,2,2"] }); expect(out.broken).toEqual({ "0,0": "also junk" });
    }
  });
});
