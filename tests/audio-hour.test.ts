/** What an hour in a room of eight has shown: strokes that doubled, two friends in one instant, takes that came back at once. The hour itself is `node tools/listen/run.mjs hour`. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ActionId, type SimEvent } from "../src/contract";
import { LoopDeck } from "../src/audio/pool";
import { dice } from "../src/audio/synth";
import type { SharedCue } from "../src/net";
import { HOUR } from "../tools/listen/company";
import { Fake, FakeBuffer, Param, QuickWorker, type Source } from "../tools/listen/fake";
import { habits, hour, whose } from "../tools/listen/hour";
import { GROUND, familyAt } from "../tools/listen/scene";
import { Stand, maker, type Said } from "../tools/listen/stand";

beforeEach(() => { vi.stubGlobal("AudioBuffer", FakeBuffer); vi.stubGlobal("Worker", QuickWorker); });
afterEach(() => { vi.unstubAllGlobals(); });
vi.setConfig({ testTimeout: 600_000 });
type Actor = ReturnType<typeof maker>;
const digs = { action: "dig" as ActionId, held: "stone_pickaxe" };
const ready = async (seed: number, actors: Actor[]) => { const s = new Stand(familyAt, dice(seed)); await s.idle(); for (let i = 0; i < 4; i++) s.frame(0.05, actors); await s.idle(); s.said.length = 0; return s; };
const stroke = (x: number, amount: number, by?: number) => ({ type: "digStroke", block: "stone", amount, x: x + 0.5, y: GROUND + 0.5, z: 0.5, ...(by ? { by } : {}) }) as SharedCue;
const crack = (x: number, amount: number) => ({ type: "digProgress", x, y: GROUND, z: 0, amount }) as SimEvent;
const tools = (s: Stand): Said[] => s.said.filter((x) => /^t\./.test(x.id));

describe("your own arm", () => {
  it("strikes once when it goes on to the next block, in the order in which the app tells it", async () => {
    const me = maker(digs), s = await ready(3, [me]);
    for (let k = 0; k < 20; k++) {
      // Four frames on one block, then the next: its stroke is told first, then that the old one is left, then the first crack.
      const x = 1 + (k % 2); s.director.sign(stroke(x, 0.01)); s.director.event(crack(3 - x, 0)); s.director.event(crack(x, 0.01)); for (let i = 0; i < 12; i++) { if (i % 3 === 2) s.director.event(crack(x, 0.01 + i * 0.01)); s.frame(1 / 60, [me]); }
    }
    const at = tools(s).map((x) => x.when); expect(at.length).toBe(20); for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThan(0.12); s.end();
  });
  it("is heard at once on a block that it only just reaches, when no stroke came before", async () => {
    const me = maker(digs), s = await ready(3, [me]); s.director.event(crack(1, 0.02)); expect(tools(s).length).toBe(1); for (let i = 0; i < 20; i++) s.frame(1 / 60, [me]);
    s.director.event(crack(1, 0)); s.director.event(crack(2, 0.02)); expect(tools(s).length).toBe(2); s.end();
  });
});
describe("one recording", () => {
  it("never lies on top of itself when friends do the same in one instant, and yours does not wait", async () => {
    const me = maker(), others = [12, 13, 14].map((id, i) => maker({ id, x: 2.5 + i })), s = await ready(5, [me, ...others]), all = (action: ActionId) => [me, ...others].map((a) => ({ ...a, action, actionTime: 0 }));
    s.frame(1 / 60, all("strike")); const swings = s.said.filter((x) => x.id === "swing.hand"), mine = swings.filter((x) => whose(x) === "own"), at = swings.map((x) => x.when).filter((t) => t !== mine[0].when).sort((a, b) => a - b);
    expect(mine.length).toBe(1); expect(mine[0].when - (s.t - 1 / 60)).toBeLessThan(0.001); expect(at.length).toBeGreaterThanOrEqual(2); for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThan(0.015); expect(at.at(-1)! - at[0]).toBeLessThan(0.2); s.end();
  });
  it("does not come back at once because a friend was in between, and is not that of a friend in the same instant", async () => {
    const me = maker(digs), friend = maker({ id: 12, x: 3.5, ...digs }), s = await ready(9, [me, friend]);
    for (let k = 0; k < 150; k++) { const first = k % 2 ? 0 : 12; for (const by of [first, 12 - first]) s.director.sign(stroke(by ? 4 : 1, 0.3, by || 1)); for (let i = 0; i < 12; i++) s.frame(1 / 60, [me, friend]); }
    const of = (who: string) => s.said.filter((x) => /m\.rock\.dig/.test(x.id) && whose(x) === who), mine = of("own"), theirs = of("friend"); expect(mine.length).toBe(150); expect(theirs.length).toBeGreaterThan(100);
    for (const list of [mine, theirs]) for (let i = 1; i < list.length; i++) expect(list[i].id).not.toBe(list[i - 1].id);
    for (const x of theirs) expect(mine.some((y) => y.id === x.id && Math.abs(y.when - x.when) < 0.015)).toBe(false);
    // Two takes of a tool: neither one long repeat nor left and right like a clock.
    const swings = tools(s).map((x) => x.id), same = swings.slice(1).filter((id, i) => id === swings[i]).length / swings.length; expect(same).toBeGreaterThan(0.1); expect(same).toBeLessThan(0.42); s.end();
  });
  it("of a splash is never twice the same, though everybody who hops into the lake falls as fast", async () => {
    const at = { x: 0.5, y: GROUND + 0.2, z: 42.5, vy: -7, action: "fall" as ActionId }, me = maker(at), cam = { camera: { x: 0.5, y: GROUND + 1.7, z: 42.5, yaw: 0 } }, s = new Stand(familyAt, dice(4)); await s.idle(); for (let i = 0; i < 4; i++) s.frame(0.05, [me], cam); await s.idle(); s.said.length = 0;
    for (let k = 0; k < 12; k++) { s.director.event({ type: "splash", x: 0.5, y: GROUND + 0.8, z: 42.5, strength: 0.5 } as SimEvent); for (let i = 0; i < 20; i++) s.frame(1 / 60, [me], cam); }
    const speeds = s.said.filter((x) => x.id === "splash").map((x) => x.speed); expect(speeds.length).toBe(12); expect(new Set(speeds.map((v) => v.toFixed(3))).size).toBeGreaterThan(8); expect(Math.max(...speeds) / Math.min(...speeds)).toBeLessThan(1.12); s.end();
  });
});
describe("your own plunge", () => {
  it("is heard also while a friend falls past you faster than you did", async () => {
    // The app calls air and water by one name, so the place alone does not tell a lake from warm air.
    const lake = (x: number, y: number, z: number) => (y > GROUND || (z > 40 && y > GROUND - 4) ? "liquid" : familyAt(x, y, z)), me = maker({ x: 0.5, y: GROUND + 0.2, z: 42.5, vy: -10.8, action: "fall" as ActionId }), friend = maker({ id: 12, x: 1.5, y: GROUND + 6, z: 44.5, vy: -28, action: "fall" as ActionId });
    const s = new Stand(lake, dice(4)); await s.idle(); for (let i = 0; i < 4; i++) s.frame(0.05, [me, friend], { camera: { x: 0.5, y: GROUND + 1.8, z: 42.5, yaw: 0 } }); await s.idle(); s.said.length = 0;
    s.director.event({ type: "splash", x: 0.5, y: GROUND + 0.9, z: 42.5, strength: 0.77 } as SimEvent); expect(s.said.map((x) => [x.id, whose(x)])).toEqual([["splash", "own"]]);
    // A friend whom warm air catches there makes no water.
    s.said.length = 0; s.director.event({ type: "splash", x: 1.5, y: GROUND + 6, z: 44.5, strength: 0.2 } as SimEvent); expect(s.names()).toEqual([]); s.end();
  });
});
describe("a creature that calls", () => {
  it("is heard a blink later when its voice is not there, and does not stay silent", async () => {
    for (const kind of ["pig", "horse", "wolf"] as const) {
      const s = await ready(3, [maker()]); s.director.cry(kind, "idle", { x: 3, y: GROUND + 1, z: 0 }); expect(s.said.length).toBe(0); await s.idle(); for (let i = 0; i < 6; i++) { s.frame(1 / 60, [maker()]); await s.idle(); }
      expect(s.said.filter((x) => x.ok).map((x) => x.id.replace(/idle2$/, "idle"))).toEqual([`c.${kind}.idle`]); s.end();
    }
  });
});
describe("the air", () => {
  /** A deck of loops whose loudness can be read at any time, as a browser would follow it. */
  const deck = (fade: number) => {
    const c = new Fake(), moves = new Map<Param, { t: number; to: number; k: number }[]>(), all: { gain: Param; source: Source }[] = [], gains: Param[] = [];
    const real = c.createGain.bind(c); c.createGain = () => { const g = real(), list: { t: number; to: number; k: number }[] = []; gains.push(g.gain); moves.set(g.gain, list); g.gain.setTargetAtTime = (to, t, k) => { list.push({ t, to, k }); return g.gain; }; return g; };
    const source = c.createBufferSource.bind(c); c.createBufferSource = () => { const s = source(); all.push({ gain: gains.at(-1)!, source: s }); return s; };
    const level = (p: Param, t: number) => { let v = 0, at = 0, to = 0, k = 1; for (const m of [...moves.get(p)!, { t, to: 0, k: 1 }]) { if (m.t > t) break; v = to + (v - to) * Math.exp(-(m.t - at) / k); at = m.t; to = m.to; k = m.k; } return v; };
    const d = new LoopDeck(c as unknown as BaseAudioContext, c.destination as unknown as AudioNode, async () => new FakeBuffer({ length: 24000 * 8, numberOfChannels: 1, sampleRate: 24000 }) as unknown as AudioBuffer, () => undefined, fade, dice(2));
    const go = async (secs: number) => { for (let i = 0; i < secs * 50; i++) { await null; c.run(0.02); d.tick(); } }; return { c, d, all, level, go };
  };
  it("never breaks off a loop that can still be heard, however fast somebody runs from land to land", async () => {
    for (const every of [0.1, 0.4, 1, 3]) {
      const { d, all, level, go, c } = deck(5); d.want("bed.a"); await go(8); for (const id of ["b", "c", "d", "a", "e", "b", "c"]) { d.want(`bed.${id}`); await go(every); } await go(12);
      const over = all.filter((x) => x.source.until < Infinity); expect(over.length).toBeGreaterThan(6); for (const x of over) expect(level(x.gain, x.source.until), `a change every ${every} s`).toBeLessThan(0.02);
      // And nothing is left behind but the two of the last one.
      expect(all.filter((x) => x.source.until > c.currentTime).length).toBe(2); expect(d.id).toBe("bed.c"); d.destroy();
    }
  });
  it("comes back where it was for whoever steps over a border and back again", async () => {
    const { d, all, level, go, c } = deck(5); d.want("bed.a"); await go(10); let least = 1;
    for (let i = 0; i < 6; i++) { d.want("bed.b"); await go(0.3); d.want("bed.a"); for (let k = 0; k < 20; k++) { await go(0.02); least = Math.min(least, level(all[0].gain, c.currentTime)); } }
    expect(all.length).toBe(4); expect(least).toBeGreaterThan(0.4); await go(12); expect(level(all[0].gain, c.currentTime)).toBeGreaterThan(0.95); expect(d.id).toBe("bed.a"); expect(all.filter((x) => x.source.until > c.currentTime).length).toBe(2); d.destroy();
  });
  it("does not change with every hop at the border of the deep", async () => {
    const box = (x: number, y: number, z: number) => (Math.abs(x) < 3 && Math.abs(z) < 3 && y >= 44 && y < 48 ? "" : "rock"), s = new Stand(box, dice(3)), beds: string[] = []; await s.idle(); const at = (y: number) => ({ camera: { x: 0.5, y, z: 0.5, yaw: 0 } });
    for (let i = 0; i < 60 * 6; i++) { s.frame(1 / 60, [maker({ y: 44 })], at(45.6)); if (i % 20 === 0) await s.idle(); } expect(s.director.stats().bed).toBe("bed.hollow");
    for (let i = 0; i < 60 * 12; i++) { const hop = 45.6 + 1.2 * Math.abs(Math.sin(i / 16)); s.frame(1 / 60, [maker({ y: hop - 1.6 })], at(hop)); await s.idle(); const { bed } = s.director.stats(); if (bed !== beds.at(-1)) beds.push(bed); }
    expect(beds).toEqual(["bed.hollow"]); s.end();
  });
});
describe("a room of eight, over a line that shakes and stands still", () => {
  it("neither doubles nor swallows what is done in the quarry, at the lake and by night", async () => {
    const h = await hour(HOUR.filter((c) => ["quarry", "lake", "night"].includes(c.name)).map((c) => ({ ...c, seconds: 60 })), 5), pairs = habits(h.said).twins.map((t) => t.map(whose).sort().join("+")), of = (name: string) => h.asked[name] ?? { n: 0, heard: 0 };
    expect(h.parts.length).toBe(3); expect(h.said.length).toBeGreaterThan(1500);
    // Yours beside that of a friend may meet, and yours is louder. Two of yours, or two of friends, may not.
    expect(pairs.filter((p) => p !== "friend+own")).toEqual([]);
    // Everything of your own is heard, blocks above all.
    for (const name of ["own gone", "own set"]) expect(of(name).heard).toBe(of(name).n); expect(of("own gone").n).toBeGreaterThan(20);
    // In friends' company you stay on top.
    for (const p of h.parts) expect(p.levels.friends.all, p.name).toBeLessThan(p.levels.own.all - 3);
    expect(Object.keys(h.refused).filter((k) => k.startsWith("own"))).toEqual([]);
  });
});
