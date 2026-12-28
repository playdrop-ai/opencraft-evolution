/**
 * Everything the game has, asked for its sound: each block, each creature, each region, each look round the clock. A name that is missing in a table
 * of the sounds falls back to something harmless without a word, so nobody would notice by ear. This walks the tables and does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REGIONS, makeState, type CreatureKind, type SimEvent } from "../src/contract";
import { BLOCK, BLOCKS } from "../src/content/blocks";
import { CREATURES } from "../src/content/creatures";
import { ITEMS } from "../src/content/items";
import { AIRS, BED_IDS, LIFE_TAKES, lifeAt, lifeIds, lifeKey, regionOf, renderLife } from "../src/audio/ambience";
import { CRIES, saysOf } from "../src/audio/effects";
import { FAMILIES, STUFF, TAKES, TOUCHES, feltAs, materialKey } from "../src/audio/materials";
import { allIds, render } from "../src/audio/render";
import { MOODS, PLANS, pickMood } from "../src/audio/score";
import { dice, loudness } from "../src/audio/synth";
import { FakeBuffer, QuickWorker, SlowWorker } from "../tools/listen/fake";
import { GROUND } from "../tools/listen/scene";
import { Stand, bare, maker } from "../tools/listen/stand";

beforeEach(() => { vi.stubGlobal("AudioBuffer", FakeBuffer); vi.stubGlobal("Worker", QuickWorker); });
afterEach(() => { SlowWorker.all.clear(); vi.unstubAllGlobals(); });
vi.setConfig({ testTimeout: 600_000 });

/** The block under the feet and under the pick, one at a time. */
let lies = "";
const stand = async () => { const s = new Stand(() => lies, dice(7)); await s.idle(); s.frame(0.05); await s.idle(); s.said.length = 0; return s; };
/** What was said since the last time, once the last sound of the same kind is long over. */
const after = async (s: Stand, act: () => void) => { for (let i = 0; i < 24; i++) s.frame(0.05); await s.idle(); s.said.length = 0; act(); s.frame(0.05); await s.idle(); return s.said.filter((x) => x.ok).map((x) => bare(x.id)); };
const audible = (id: string): boolean => { const c = render(id); return !!c && loudness(c.data, c.rate, true) > -60; };
/** Air is nothing to touch, and what flows is neither dug nor walked on. */
const THINGS = BLOCKS.filter((b) => b.id !== 0 && b.family !== "liquid");

describe("every block", () => {
  it("is made of something that has a sound for every touch", () => {
    for (const b of BLOCKS) if (b.id) expect(FAMILIES, b.key).toContain(feltAs(b));
    for (const stuff of STUFF) for (const touch of TOUCHES) for (let i = 0; i < TAKES[touch]; i++) expect(audible(materialKey(stuff, touch, i)), `${stuff} ${touch} ${i}`).toBe(true);
  });
  it("is heard when it is set down, dug, broken and walked on, as what it is made of", async () => {
    const s = await stand(), at = { x: 1, y: GROUND, z: 2 };
    for (const b of THINGS) {
      const state = makeState(b.id); lies = feltAs(b);
      const change = (to: number, before: number) => () => { s.director.event({ type: "blockChanged", edit: { ...at, state: to, before }, by: 1 } as SimEvent); };
      const set = await after(s, change(state, 0)), broken = await after(s, change(0, state)), dug = await after(s, () => { s.director.event({ type: "digProgress", ...at, amount: 0.4 } as SimEvent); });
      // The Waylamps are lit and put out by the story, which has voices of its own for them.
      if (!/^waylamp/.test(b.key)) expect(set.some((x) => /^m\..*\.place$/.test(x)), `${b.key} set down: ${set.join(" ")}`).toBe(true);
      if (Number.isFinite(b.toughness)) { expect(broken.some((x) => /^m\..*\.break$/.test(x)), `${b.key} broken: ${broken.join(" ")}`).toBe(true); expect(dug.some((x) => /^m\..*\.dig$/.test(x)), `${b.key} dug: ${dug.join(" ")}`).toBe(true); }
      if (b.solid) { const feet = await after(s, () => { s.director.event({ type: "step", family: b.family, x: 0.5, y: GROUND, z: 0.5 } as SimEvent); }); expect(feet.some((x) => /^m\..*\.step$/.test(x)), `${b.key} walked on: ${feet.join(" ")}`).toBe(true); }
    }
    s.end();
  });
  it("turf, snow and the soft leaf of a pond sound like themselves and not like their family", async () => {
    const s = await stand();
    for (const [key, want] of [["grass_block", "turf"], ["forest_floor", "turf"], ["snow_block", "frost"], ["snowy_grass", "frost"], ["snow_layer", "frost"], ["dirt", "earth"], ["cactus", "wood"], ["pumpkin", "wood"], ["lily_pad", "leaf"]] as const)
      expect(await after(s, () => { s.director.event({ type: "blockChanged", edit: { x: 1, y: GROUND, z: 2, state: 0, before: makeState(BLOCK[key]) }, by: 1 } as SimEvent); }), key).toEqual([`m.${want}.break`]);
    s.end();
  });
});

describe("every thing one can make or hold", () => {
  it("is heard when it is made, and a tool with a voice of its own", async () => {
    const s = await stand();
    for (const item of ITEMS) {
      const said = await after(s, () => { s.director.event({ type: "crafted", recipe: item.key, item: item.key, count: 1 } as SimEvent); });
      expect(said[0], item.key).toBe("ui.make"); if (item.places || item.tool) expect(said.length, `${item.key}: ${said.join(" ")}`).toBeGreaterThan(1);
    }
    s.end();
  });
});

describe("every creature", () => {
  it("calls, cries out and ends in its own voice", async () => {
    const seen = new Set<string>();
    for (const kind of Object.keys(CREATURES) as CreatureKind[]) {
      for (const id of saysOf(kind)) { expect(audible(id), id).toBe(true); expect(seen.has(id), id).toBe(false); seen.add(id); }
      const s = await stand(), there = [maker(), { id: 9, kind, x: 4, y: GROUND, z: 4, action: "idle" as const, actionTime: 1 }];
      // Its voice is made when it comes near, so it stands there for a moment first.
      for (let i = 0; i < 20; i++) s.frame(0.05, there); await s.idle();
      for (const cry of CRIES) { const said = await after(s, () => { s.director.cry(kind, cry, { x: 2, y: GROUND, z: 2 }); }); expect(said.length, `${kind} ${cry}`).toBeGreaterThan(0); expect(said.every((x) => x.startsWith(`c.${kind}.`)), `${kind} ${cry}: ${said.join(" ")}`).toBe(true); }
      s.end();
    }
  });
});

describe("every region", () => {
  it("has its own air, its own small sounds by day and by night, and music at every hour", () => {
    const known = new Set(lifeIds()), used = new Set<string>();
    // Told by its key. A region that is not in the table would sound like a meadow, and nobody would be told.
    expect(Object.keys(AIRS).sort()).toEqual([...REGIONS].sort());
    for (const region of REGIONS) {
      const air = regionOf(region); expect(BED_IDS, region).toContain(air); expect(audible(`bed.${air}`), region).toBe(true);
      for (const night of [false, true]) { const names = lifeAt(air, night); expect(names.length, region).toBeGreaterThan(2); for (const name of names) { used.add(name); for (let i = 0; i < LIFE_TAKES; i++) { expect(known.has(lifeKey(name, i)), `${region} ${name}`).toBe(true); expect(renderLife(name, i), name).not.toBeNull(); } } }
      for (let phase = 0; phase < 1; phase += 0.05) { const mood = pickMood({ dayPhase: phase, region, hush: 0 }, 1e9); expect(PLANS.some((p) => p.mood === mood), `${region} at ${phase.toFixed(2)}: ${mood}`).toBe(true); }
    }
    // And nothing is drawn for a place that is no longer there.
    expect([...used].sort()).toEqual([...new Set([...known].map((id) => id.split(".")[1]))].sort());
  });
  it("has a piece of its own by day, and every mood has something to play", () => {
    for (const region of REGIONS) if (region !== "caves") expect(PLANS.some((p) => p.mood === "day" && p.home === regionOf(region)), region).toBe(true);
    for (const mood of MOODS) expect(PLANS.some((p) => p.mood === mood), mood).toBe(true);
  });
});

it("every sound there is can be made and heard", () => { for (const id of allIds()) expect(audible(id), id).toBe(true); });
