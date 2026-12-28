import { readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AudioDirector } from "../src/audio";
import { dice } from "../src/audio/synth";
import type { SimEvent } from "../src/contract";
import { Fake, FakeBuffer, SlowWorker } from "../tools/listen/fake";
import { LIFE, PHONE, live, report, type Life } from "../tools/listen/life";
import { GROUND, SCENES, Scene, familyAt } from "../tools/listen/scene";

/** Time is counted here, not waited for, so a busy machine changes nothing. */
vi.setConfig({ testTimeout: 600_000 });
const breathe = () => new Promise<void>((r) => { setImmediate(r); });
/** What a phone may give to sound, bytes, open and packed together and with every voice that still holds a clip. */
const LIMIT = 19e6;

describe("one long session: camp, digging, a cave, dusk, a storm, a Waylamp, the deep storm, home, and busy hands between them", () => {
  const good = (l: Life) => {
    expect(l.silent, report(l)).toEqual([]); expect(l.others, report(l)).toEqual([]); expect(l.notesMissed).toBe(0); expect(l.lost).toBe(0); expect(l.real).toBeLessThanOrEqual(LIMIT);
    // What may come late comes within a blink, and what a storm needs at once does not wait at all.
    for (const w of l.late) if (w.t > 15) { expect(w.wait, `${w.scene} ${w.id}`).toBeLessThan(0.5); expect(w.id).not.toMatch(/^(storm|gust|flame|c\.dimming)/); }
  };
  it("leaves no sound silent on a slow phone, within the limit", async () => {
    const l = await live({ cost: PHONE, pause: breathe }); expect(l.seconds).toBeGreaterThan(19 * 60); expect(l.asked).toBeGreaterThan(3500); expect(l.scenes.length).toBe(16);
    good(l); expect(l.ready).toBeLessThan(8); expect(l.dropped).toBeLessThan(140); expect(l.again).toBeLessThan(80);
  });
  it("whatever the dice say, and with the storms one after another", async () => {
    good(await live({ cost: PHONE, seed: 3, pause: breathe }));
    const by = Object.fromEntries(LIFE) as Record<string, (s: Scene) => number>, order = ["camp", "  hands", "storm", "  hands", "deep", "waking", "deep", "storm", "  hands"]; good(await live({ cost: PHONE, seed: 8, scenes: order.map((n) => [n, by[n]] as const), pause: breathe }));
  });
});

describe("the first second", () => {
  afterEach(() => { SlowWorker.all.clear(); vi.unstubAllGlobals(); });
  const say = (e: object) => e as unknown as SimEvent;
  /** Hands and feet at work from the start: 40 sounds in eight seconds. */
  const busy = (s: Scene): number => { Object.assign(s.pose, { title: false, day: 0.2, held: "stone_pickaxe" }); s.walk(0.1, 3, "earth", 0, 14); let t = 0.4; for (const k of ["grass_block", "stone", "oak_leaves", "dirt", "sand"]) t = s.dig(t, k, 0.6, 2, GROUND - 1, 1) + 0.1; s.place(0.7, "oak_planks", 3, GROUND, 1); s.place(1.2, "stone", 3, GROUND + 1, 1); s.event(0.9, say({ type: "splash", x: 0, y: GROUND, z: 0, strength: 0.6 })); return 8; };
  /** A world that opens where a storm already hangs over a lamp. */
  const storm = (s: Scene): number => { Object.assign(s.pose, { title: false, day: 0.6, held: "stone_sword" }); s.creature(0, 60, "dimming", 8, GROUND + 5, 0); s.gust(0.6, 60, 1.5, true); return 8; };
  const first = (script: (s: Scene) => number, title: number) => live({ cost: PHONE, settled: -1, title, scenes: [["first", script]], pause: breathe });
  it("misses nothing on a slow phone once the title has stood for four seconds: what a hand and a storm need is made before the first touch", async () => {
    for (const title of [4, 7]) for (const script of [busy, storm]) {
      const l = await first(script, title); expect(l.silent, report(l)).toEqual([]); expect(l.others, report(l)).toEqual([]); expect(l.notesMissed, report(l)).toBe(0); expect(l.late.filter((x) => !x.id.startsWith("l.")), report(l)).toEqual([]);
      // Packed, in the same store: it opens what it plays and stays far below the limit.
      expect(l.before).toBeGreaterThan(3e6); expect(l.before).toBeLessThan(8e6); expect(l.real).toBeLessThan(LIMIT);
    }
  });
  it("misses little even when the page is touched at once", async () => { const l = await first(busy, 0); expect(l.silent.length, report(l)).toBeLessThanOrEqual(4); expect(l.silent.every((x) => x.t < 1), report(l)).toBe(true); });
  it("strikes when the storm strikes, although the clip came late: it begins in the middle", async () => {
    vi.stubGlobal("AudioBuffer", FakeBuffer); vi.stubGlobal("Worker", SlowWorker); SlowWorker.now = 0; SlowWorker.cost = PHONE;
    const c = new Fake(), d = new AudioDirector(familyAt, { context: c as unknown as BaseAudioContext, random: dice(5) }), s = new Scene(storm), found = new Map<string, { from: number; skipped: number; speed: number; length: number }>(), get = () => (d as unknown as { bank: { get(id: string): AudioBuffer | null; has(id: string): boolean } }).bank; d.unlock();
    for (let i = 0; i < 100; i++) { const t = i / 20; SlowWorker.run(t); s.play(d, t, 1 / 20); c.run(1 / 20); for (let k = 0; k < 4; k++) await null; for (const id of ["storm", "gust.draw"]) if (!found.has(id) && get().has(id)) { const b = get().get(id) as unknown; for (const x of c.sources) if ((x.buffer as unknown) === b) found.set(id, { from: x.from, skipped: x.skipped, speed: x.playbackRate.value, length: x.buffer!.duration }); } }
    d.destroy(); const big = found.get("storm")!, breath = found.get("gust.draw")!; expect(big.from).toBeGreaterThan(0.2); expect(big.skipped).toBeGreaterThan(0.2);
    // The storm was seen in the first frame, and its breath began at 0.6 s. Where the clip would have begun is where they began.
    expect(Math.abs(big.from - big.skipped / big.speed)).toBeLessThan(0.06); expect(Math.abs(breath.from - breath.skipped / breath.speed - 0.6)).toBeLessThan(0.11);
  });
  it("makes nothing while the host forbids sound, and only what the first press needs where no worker may run", async () => {
    const wait = async (d: AudioDirector, n: number) => { for (let i = 0; i < n; i++) { SlowWorker.run((SlowWorker.now += 0.05)); d.update({ time: 0, dt: 0.05, dayPhase: 0.2, region: "plains", hush: 0, underwater: false, camera: { x: 0, y: GROUND + 2, z: 0, yaw: 0 }, actors: [] }); await null; } };
    vi.stubGlobal("AudioBuffer", FakeBuffer); vi.stubGlobal("Worker", SlowWorker); SlowWorker.now = 0; SlowWorker.cost = () => 0.01; const d = new AudioDirector(familyAt); d.setAllowed(false); await wait(d, 80); expect([d.stats().made, d.stats().waiting]).toEqual([0, 0]);
    d.setAllowed(true); await wait(d, 200); expect(d.stats().made).toBeGreaterThan(240); expect(d.stats().state).toBe("none"); d.destroy();
    vi.stubGlobal("Worker", undefined); const alone = new AudioDirector(familyAt); await wait(alone, 80); expect(alone.stats().made + alone.stats().waiting).toBeLessThan(20); expect(alone.stats().made + alone.stats().waiting).toBeGreaterThan(10); alone.destroy();
  });
});

describe("a page that comes back", () => {
  interface Inner { play(id: string, o?: object): boolean; bank: { get(id: string): AudioBuffer | null; has(id: string): boolean } }
  /** The director on a context of the page, which can be hidden, refused and interrupted. */
  const page = () => {
    let c!: Fake; const heard = new Set<() => void>(), doc = { hidden: false, addEventListener: (_: string, f: () => void) => { heard.add(f); }, removeEventListener: (_: string, f: () => void) => { heard.delete(f); } };
    vi.stubGlobal("AudioBuffer", FakeBuffer); vi.stubGlobal("Worker", SlowWorker); vi.stubGlobal("document", doc); vi.stubGlobal("AudioContext", class extends Fake { constructor() { super(); this.state = "suspended"; c = this; } });
    SlowWorker.now = 0; SlowWorker.cost = PHONE; const d = new AudioDirector(familyAt, { random: dice(5) }), s = new Scene(SCENES.daywork); let t = 0, at = 0; d.unlock();
    const flush = async () => { for (let i = 0; i < 6; i++) await null; };
    /** The world goes on for some seconds, as it does with friends in it. Hidden, a page gets no frames. */
    const live = async (seconds: number) => { for (const to = t + seconds; t < to - 1e-9; ) { t += 0.05; SlowWorker.run(t); await flush(); if (!doc.hidden) s.play(d, (at += 0.05), 0.05); await flush(); c.run(0.05); } };
    return { d, get c() { return c; }, inner: d as unknown as Inner, live, flush, hide: async (on: boolean) => { doc.hidden = on; for (const f of heard) f(); await flush(); }, at: () => ({ x: s.pose.x, y: GROUND, z: 0 }) };
  };
  /** Seconds of every clip that is sounding or about to, without loops and held notes; and how many begin at this very moment. */
  const lengths = (c: Fake) => [...c.sources].filter((s) => !s.loop && s.until > c.currentTime).map((s) => Math.round(s.buffer!.duration * 10) / 10), heap = (c: Fake) => [...c.sources].filter((s) => !s.loop && s.from === c.currentTime && s.until > c.currentTime).length;
  afterEach(() => { SlowWorker.all.clear(); vi.unstubAllGlobals(); });

  it("goes on where it was: nothing is missing, and nothing comes late", async () => {
    const p = page(); await p.flush(); await p.live(20); expect(p.d.stats().state).toBe("running"); const had = p.d.stats();
    // Something has just begun to sound for three seconds, and another sound is still being made.
    p.d.event({ type: "fainted" } as unknown as SimEvent); expect(lengths(p.c)).toContain(3); expect(p.inner.bank.has("storm.split")).toBe(false); p.inner.play("storm.split", { late: true }); await p.hide(true); expect(p.c.state).toBe("suspended"); const frozen = p.c.currentTime;
    for (let i = 0; i < 40; i++) p.d.event({ type: "pickup", item: "dirt", count: 1 } as unknown as SimEvent); await p.live(600); expect(p.c.currentTime).toBe(frozen); expect(p.d.stats().started).toBe(had.started + 1);
    await p.hide(false); expect(p.c.state).toBe("running"); await p.live(0.1); expect(lengths(p.c)).not.toContain(3); expect(lengths(p.c)).not.toContain(2.8); expect(heap(p.c)).toBeLessThan(4);
    await p.live(30); const now = p.d.stats(); expect(now.started - had.started).toBeGreaterThan(40); expect(now.silent).toBe(had.silent); expect(now.lost).toBe(0); expect(now.bed).toBe("bed.meadow"); p.d.destroy();
  });
  it("does not pile up what happens while the phone still refuses the sound, and answers the press that wakes it", async () => {
    const p = page(); await p.flush(); await p.live(20); await p.hide(true); p.c.willing = false; await p.hide(false); expect(p.c.state).toBe("suspended"); await p.live(1); const before = p.d.stats().started, waiting = p.c.sources.size;
    await p.live(40); expect(p.d.stats().started).toBe(before); expect(p.c.sources.size).toBe(waiting); for (let i = 0; i < 9; i++) { p.d.unlock(); p.d.cue("move"); await p.live(0.2); } expect(p.d.stats().started).toBe(before + 9); expect(heap(p.c)).toBeLessThanOrEqual(1);
    p.c.willing = true; p.d.unlock(); p.d.cue("open"); await p.flush(); expect(p.c.state).toBe("running"); expect(heap(p.c)).toBe(1); const from = p.d.stats().started; await p.live(5); expect(p.d.stats().started - from).toBeGreaterThan(5); p.d.destroy();
  });
  it("asks for the sound again when a call has taken it away", async () => {
    const p = page(); await p.flush(); await p.live(20); p.d.event({ type: "fainted" } as unknown as SimEvent); p.c.willing = false; p.c.become("interrupted"); const { started } = p.d.stats(); await p.live(30); expect(p.d.stats().started).toBe(started);
    p.c.willing = true; await p.live(1.5); expect(p.c.state).toBe("running"); expect(lengths(p.c)).not.toContain(3); await p.live(5); expect(p.d.stats().started - started).toBeGreaterThan(5); p.d.destroy();
  });
  it("leaves a context from outside alone: one that is rendered step by step stops all the time, and must not lose what sounds", async () => {
    vi.stubGlobal("AudioBuffer", FakeBuffer); vi.stubGlobal("Worker", SlowWorker); SlowWorker.now = 0; SlowWorker.cost = () => 0; const c = new Fake(), d = new AudioDirector(familyAt, { context: c as unknown as BaseAudioContext, random: dice(5) }), s = new Scene(SCENES.daywork); d.unlock();
    const live = async (from: number, to: number) => { for (let t = from; t < to; t += 0.05) { SlowWorker.run(t); await breathe(); s.play(d, t, 0.05); c.become("suspended"); c.become("running"); await breathe(); c.run(0.05); } }; await live(0, 5);
    d.event({ type: "fainted" } as unknown as SimEvent); await live(5, 6.5); expect(lengths(c)).toContain(3); d.destroy();
  });
  it("does not catch up when the host has covered the game, and the sound ran on without a picture", async () => {
    const p = page(); await p.flush(); await p.live(40); for (let i = 0; i < 2400; i++) p.c.run(0.05); const { started, silent } = p.d.stats();
    await p.live(0.1); expect(heap(p.c)).toBeLessThan(4); await p.live(0.9); expect(p.d.stats().started - started).toBeLessThan(16); await p.live(30); expect(p.d.stats().started - started).toBeGreaterThan(40); expect(p.d.stats().silent).toBe(silent); p.d.destroy();
  });
  it("hears the first press, although the context is only starting", async () => { const p = page(); p.d.cue("open"); await p.live(0.05); p.d.unlock(); p.d.cue("open"); await p.live(0.4); p.d.cue("open"); expect(p.d.stats().started).toBeGreaterThan(0); p.d.destroy(); });
});

describe("the four graphics styles", () => {
  it("cannot reach the sound: nothing that draws is behind it, in the page or in the worker", () => {
    const root = resolve(__dirname, ".."), seen = new Set<string>(), walk = (file: string) => {
      if (seen.has(file)) return; seen.add(file);
      for (const [, what, from] of readFileSync(file, "utf8").matchAll(/^(?:import|export)\s+(type\s)?[^;"]*?from\s+"(\.[^"]+)"/gm)) if (!what) { const to = resolve(dirname(file), from); for (const end of [".ts", "/index.ts"]) { let there = true; try { readFileSync(to + end); } catch { there = false; } if (there) { walk(to + end); break; } } }
    };
    walk(resolve(root, "src/audio/index.ts")); walk(resolve(root, "src/audio/worker.ts")); const files = [...seen].map((f) => relative(root, f)); expect(files.length).toBeGreaterThan(14);
    expect(files.filter((f) => /^src\/(render|art|actors|ui|app|input)\b/.test(f))).toEqual([]);
  });
});
