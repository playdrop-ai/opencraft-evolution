/** What a hand hears when it draws blocks in a row, and when a block has no place. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeState, type SimEvent } from "../src/contract";
import type { SharedCue } from "../src/net";
import { dice, loudness } from "../src/audio/synth";
import { BLOCK } from "../src/content/blocks";
import { FakeBuffer, QuickWorker, SlowWorker } from "../tools/listen/fake";
import { GROUND, familyAt } from "../tools/listen/scene";
import { Stand, bare } from "../tools/listen/stand";
import { FakeWorld, aimAt, newSim, press } from "./sim-fake-world";

beforeEach(() => { vi.stubGlobal("AudioBuffer", FakeBuffer); vi.stubGlobal("Worker", QuickWorker); });
afterEach(() => { SlowWorker.all.clear(); vi.unstubAllGlobals(); });
vi.setConfig({ testTimeout: 600_000 });
const ready = async (seed = 7) => { const s = new Stand(familyAt, dice(seed)); await s.idle(); s.frame(0.05); await s.idle(); s.said.length = 0; return s; };
const put = (s: Stand, block: string, x = 1, by = 1, y = GROUND) => { s.director.event({ type: "blockChanged", edit: { x, y, z: 2, state: makeState(BLOCK[block]), before: 0 }, by } as SimEvent); };
const cant = (s: Stand, by?: number, why: Extract<SharedCue, { type: "cantPlace" }>["why"] = "room") => { s.director.sign({ type: "cantPlace", why, block: "stone", x: 2.5, y: GROUND, z: 1.5, ...(by === undefined ? {} : { by }) }); };
/** `n` blocks, one every `every` seconds, seen at `fps` pictures a second. */
const lay = (s: Stand, block: string, every: number, n: number, fps: number) => { let next = s.t + 0.1, k = 0; for (const end = next + every * n + 0.4; s.t < end; ) { if (k < n && s.t >= next - 1e-9) { next += every; put(s, block, (k++ % 8) - 3); } s.frame(1 / fps); } };
const DRAWN = 1 / 12, BLOCKS = ["stone_bricks", "oak_planks", "glass", "white_wool", "dirt", "sand"];

describe("blocks drawn in a row", () => {
  it("begin with the whole sound and go on with a light one: every block is heard, and none like the one before it", async () => {
    for (const block of BLOCKS) {
      const s = await ready(); lay(s, block, DRAWN, 36, 60); expect(s.said.length, block).toBe(36); expect(s.said.every((x) => x.ok), block).toBe(true);
      const [first, ...rest] = s.names(); expect(first).toMatch(/\.place$/); expect(rest.every((x) => /\.row$/.test(x)), `${block}: ${[...new Set(rest)].join(" ")}`).toBe(true);
      // Steps of a scale, never the same note twice, and never far.
      const notes = s.said.slice(1).map((x) => 12 * Math.log2(x.speed)); for (let i = 1; i < notes.length; i++) { const step = Math.abs(notes[i] - notes[i - 1]); expect(step, `${block} ${i}`).toBeGreaterThan(0.9); expect(step).toBeLessThan(5.1); } s.end();
    }
  });
  it("lie under blocks that are set down one by one, and grow no louder however long the row is", async () => {
    for (const block of BLOCKS) {
      const one = await ready(), row = await ready(); lay(one, block, 0.22, 14, 60); lay(row, block, DRAWN, 36, 60); const loud = (s: Stand, from = 0, to = 1e9) => loudness(s.mix((x) => x.t >= from && x.t < to), 24000, true);
      expect(one.names().every((x) => /\.place$/.test(x)), block).toBe(true); expect(loud(row), block).toBeLessThan(loud(one) - 3); const half = row.said[18].t; expect(loud(row, half), block).toBeLessThan(loud(row, row.said[1].t, half) + 0.5); one.end(); row.end();
    }
  });
  it("run evenly, however uneven the pictures are", async () => {
    for (const fps of [60, 47, 30, 20]) { const s = await ready(); lay(s, "stone_bricks", DRAWN, 30, fps); const gaps = s.said.slice(1).map((x, i) => x.when - s.said[i].when); expect(gaps.length).toBe(29); for (const g of gaps) { expect(g, `${fps}`).toBeGreaterThan(DRAWN - 0.021); expect(g, `${fps}`).toBeLessThan(DRAWN + 0.051); } s.end(); }
  });
  it("end when the hand rests: the next block has the whole sound again, and friends have rows of their own", async () => {
    const s = await ready(); lay(s, "stone_bricks", DRAWN, 6, 60); expect(s.names().filter((x) => /\.place$/.test(x)).length).toBe(1); s.said.length = 0; put(s, "stone_bricks"); expect(s.names()).toEqual(["m.rock.place"]); for (let i = 0; i < 30; i++) s.frame(0.02); s.said.length = 0;
    // A friend draws beside you while you set down one block now and then: yours stay whole.
    for (let i = 0; i < 60; i++) { if (i % 5 === 0) { s.tag = "friend"; put(s, "stone_bricks", 4, 7); } if (i % 18 === 0) { s.tag = "me"; put(s, "stone_bricks", 1, 1); } s.frame(1 / 60); } const me = s.said.filter((x) => x.tag === "me"); expect(me.length).toBe(4); expect(me.every((x) => bare(x.id) === "m.rock.place")).toBe(true); 
    // Of a friend's row every second one is enough, evenly.
    const theirs = s.said.filter((x) => x.tag === "friend"); expect(theirs.length).toBe(6); expect(theirs.slice(1).every((x) => bare(x.id) === "m.rock.row")).toBe(true); for (let i = 1; i < 6; i++) expect(theirs[i].t - theirs[i - 1].t).toBeCloseTo(DRAWN * 2, 2); s.end();
  });
  it("are not silent on a phone that has not made the light ones yet", async () => {
    vi.stubGlobal("Worker", SlowWorker); SlowWorker.now = 0; SlowWorker.cost = (id) => (/\.row\./.test(id) ? 1e9 : 0.0001); const s = new Stand(familyAt, dice(3)), wait = async () => { SlowWorker.run(SlowWorker.now + 0.05); for (let i = 0; i < 6; i++) await null; };
    for (let i = 0; i < 200; i++) { s.frame(0.02); await wait(); } s.said.length = 0; let next = s.t; for (let k = 0; k < 12; ) { if (s.t >= next - 1e-9) { next += DRAWN; k++; put(s, "stone_bricks", k); } s.frame(1 / 60); }
    expect(s.names()).toEqual(Array.from({ length: 12 }, () => "m.rock.place")); for (const x of s.said.slice(1)) expect(x.gain).toBeLessThan(s.said[0].gain * 0.5); s.end();
  });
});

describe("a block that has no place", () => {
  it("answers with one soft tap, the same for every reason, far softer than a block and without its brightness", async () => {
    const s = await ready(), said = []; for (const why of ["room", "ground", "self", "height"] as const) { for (let i = 0; i < 100; i++) s.frame(0.05); s.said.length = 0; cant(s, 1, why); await s.idle(); expect(s.names(), why).toEqual(["ui.cant"]); said.push(s.said[0]); }
    const tap = s.mix((x) => x === s.said[0]); s.said.length = 0; put(s, "stone"); expect(s.names()).toEqual(["m.rock.place"]); expect(loudness(tap, 24000, true)).toBeLessThan(loudness(s.mix(() => true), 24000, true) - 6); for (const x of said) expect(Math.abs(x.speed - 1)).toBeLessThan(0.031); s.end();
  });
  it("grows softer and rarer while a hand goes on trying, and is fresh again after a rest", async () => {
    const s = await ready(); for (let i = 0; i < 600; i++) { if (i % 5 === 0) cant(s); s.frame(1 / 60); } await s.idle(); const held = [...s.said]; expect(held.length).toBeGreaterThan(5); expect(held.length).toBeLessThan(13); expect(held.at(-1)!.gain).toBeLessThan(held[0].gain * 0.55); expect(held.at(-1)!.t - held.at(-2)!.t).toBeGreaterThan(1);
    for (let i = 1; i < held.length; i++) expect(held[i].id).not.toBe(held[i - 1].id); for (let i = 0; i < 40; i++) s.frame(0.05); s.said.length = 0; cant(s); await s.idle(); expect(s.said[0].gain).toBeCloseTo(held[0].gain, 6); s.end();
  });
  it("is heard when the simulation itself says so: one press, one tap", async () => {
    const s = await ready(), sim = newSim(new FakeWorld(), "workshop"); sim.player.slots[0] = { item: "bricks", count: 9 }; sim.creatures = []; sim.drainCues();
    // At your own feet, held for a second. No sign is made up here: this is the one the game gives.
    const at = aimAt(sim, 0.5, Math.floor(sim.player.y), 0.45); sim.step(press(at)); for (let i = 0; i < 60; i++) { sim.step(press({ ...at, secondary: true })); for (const c of sim.drainCues()) s.director.sign(c); for (const e of sim.drain()) s.director.event(e); s.frame(1 / 60); }
    await s.idle(); expect(sim.stats.placed).toBe(0); expect(s.names()).toEqual(["ui.cant"]); s.end();
  });
  it("says nothing for a friend, and nothing at the end of a row, where the hand has simply come to a wall", async () => {
    const s = await ready(); cant(s, 7); await s.idle(); expect(s.said).toEqual([]); lay(s, "stone_bricks", DRAWN, 5, 60); for (let i = 0; i < 40; i++) s.frame(0.05); s.said.length = 0; for (let k = 0; k < 6; k++) { put(s, "stone_bricks", k); cant(s); for (let i = 0; i < 5; i++) s.frame(1 / 60); } await s.idle(); expect(s.names().filter((x) => x === "ui.cant")).toEqual([]); s.end();
  });
});
