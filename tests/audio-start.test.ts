/** The first moments: a press that no page has to stand still for, a graph that is put together piece by piece, and a storm that is there from the start. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioDirector } from "../src/audio";
import { render } from "../src/audio/render";
import { dice } from "../src/audio/synth";
import type { SimEvent } from "../src/contract";
import { Fake, FakeBuffer, QuickWorker, SlowWorker } from "../tools/listen/fake";
import { PHONE } from "../tools/listen/life";
import { GROUND, Scene, familyAt } from "../tools/listen/scene";

vi.setConfig({ testTimeout: 600_000 });
beforeEach(() => { vi.stubGlobal("AudioBuffer", FakeBuffer); vi.stubGlobal("Worker", QuickWorker); });
afterEach(() => { SlowWorker.all.clear(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const flush = async () => { for (let i = 0; i < 12; i++) await null; };

describe("the press that wakes the sound", () => {
  /** A page in a browser whose sound takes a while to start. `end` is what comes of the silent element: it played, it was refused, or nobody ever answers. */
  const page = (chromium = true) => {
    const opened: Fake[] = [], silent: { muted: boolean; src: string }[] = []; let end: { played(): void; refused(): void } = null!;
    vi.useFakeTimers(); vi.stubGlobal("AudioContext", class extends Fake { constructor() { super(); this.state = "suspended"; opened.push(this); } }); vi.stubGlobal("navigator", chromium ? { userAgentData: {} } : {});
    vi.stubGlobal("Audio", class { muted = false; constructor(readonly src: string) { silent.push(this); } play() { return new Promise<void>((played, no) => { end = { played, refused: () => { no(new Error("NotAllowedError")); } }; }); } });
    const d = new AudioDirector(familyAt, { random: dice(5) }); let t = 0;
    const frames = async (n: number) => { for (let i = 0; i < n; i++) { d.update({ time: t, dt: 0.02, dayPhase: 0.2, region: "plains", hush: 0, underwater: false, camera: { x: 0, y: GROUND + 2, z: 0, yaw: 0 }, actors: [] }); vi.advanceTimersByTime(20); t += 0.02; for (const c of opened) c.run(0.02); await flush(); } };
    return { d, opened, silent, frames, get end() { return end; } };
  };
  it("never wakes the sound bank again after a fatal graphics failure", async () => {
    const p = page();
    p.d.destroy(); p.d.unlock(); await p.frames(85);
    expect([p.opened.length, p.silent.length]).toEqual([0, 0]);
  });
  it("never opens a context while the browser is still starting its sound, and is answered as soon as it has", async () => {
    for (const how of ["played", "refused", "silence"] as const) {
      const p = page(); await p.frames(3); expect(p.silent.length).toBe(1); expect(p.silent[0].muted).toBe(true); expect(p.silent[0].src).toMatch(/^data:audio/); expect(p.opened.length).toBe(0);
      p.d.unlock(); p.d.cue("start"); await p.frames(5); expect(p.opened.length, how).toBe(0); expect(p.d.stats().started).toBe(0);
      if (how === "silence") { await p.frames(60); expect(p.opened.length).toBe(0); await p.frames(15); } else { p.end[how](); await flush(); }
      expect(p.opened.length, how).toBe(1); await p.frames(4); expect(p.opened[0].state).toBe("running"); if (how !== "silence") expect(p.d.stats().started, how).toBe(1);
      // And only once, whatever still comes in.
      p.end.played(); p.d.unlock(); await p.frames(100); expect([p.opened.length, p.silent.length]).toEqual([1, 1]); p.d.destroy(); vi.useRealTimers();
    }
  });
  it("opens it at once when the browser is awake, and where no browser needs waking", async () => {
    const p = page(); await p.frames(3); p.end.played(); await p.frames(2); expect(p.opened.length).toBe(0); p.d.unlock(); expect(p.opened.length).toBe(1); p.d.cue("start"); await p.frames(2); expect(p.d.stats().started).toBe(1); p.d.destroy(); vi.useRealTimers();
    const q = page(false); await q.frames(3); expect(q.silent.length).toBe(0); q.d.unlock(); expect(q.opened.length).toBe(1); q.d.destroy();
  });
  it("wakes nothing while the host forbids sound, and opens nothing after the game is gone", async () => {
    const p = page(); p.d.setAllowed(false); await p.frames(20); expect(p.silent.length).toBe(0); p.d.setAllowed(true); await p.frames(1); expect(p.silent.length).toBe(1); p.d.unlock(); p.d.destroy(); p.end.played(); await flush(); vi.advanceTimersByTime(5000); await flush(); expect(p.opened.length).toBe(0);
  });
  it("puts the graph together over several pictures, and may be left at any of them", async () => {
    const steps = async (frames: number) => { const p = page(false); await p.frames(3); p.d.unlock(); const c = p.opened[0], out = [c.nodes]; for (let i = 0; i < frames; i++) { const had = c.nodes; await p.frames(1); out.push(c.nodes - had); } p.d.event({ type: "pickup", item: "dirt", count: 1 } as unknown as SimEvent); p.d.cue("open"); p.d.setLevels({ master: 0.5, music: 0.5, effects: 0.5, ambience: 0.5 }); p.d.stats(); p.d.destroy(); expect(c.state).toBe("closed"); await flush(); vi.useRealTimers(); return out; };
    const all = await steps(8), sum = all.reduce((a, b) => a + b, 0); expect(sum).toBeGreaterThan(150); expect(Math.max(...all)).toBeLessThan(sum * 0.6); expect(all.filter((n) => n > 0).length).toBeGreaterThan(2); for (let n = 0; n < 5; n++) await steps(n);
  });
  it("hands the hall over in halves, one after the other, and together they are the whole hall", async () => {
    const hall = render("hall.48000")!, halves = [0, 1].map((i) => render(`hall.48000.${i}`)!); for (const ear of ["data", "right"] as const) { const [a, b] = halves.map((h) => h[ear]!); expect(a.length + b.length).toBe(hall[ear]!.length); expect(a.every((v, i) => v === hall[ear]![i]) && b.every((v, i) => v === hall[ear]![a.length + i])).toBe(true); }
    // The second begins exactly where the first ends, and none is as long as the hall.
    const rooms: { buffer: FakeBuffer | null }[] = [], waits: number[] = []; const c = new Fake(), conv = c.createConvolver.bind(c), delay = c.createDelay.bind(c); c.createConvolver = () => { const n = conv(); rooms.push(n as never); return n; }; c.createDelay = () => { const n = delay(); queueMicrotask(() => waits.push(n.delayTime.value)); return n; };
    const d = new AudioDirector(familyAt, { context: c as unknown as BaseAudioContext, random: dice(5) }); d.unlock(); for (let i = 0; i < 400 && rooms.length < 2; i++) await new Promise((r) => setTimeout(r, 0)); expect(rooms.length).toBe(2); expect(rooms[0].buffer!.duration).toBeCloseTo(waits[0], 6); expect(rooms.every((r) => r.buffer!.duration < 1)).toBe(true); d.destroy();
  });
});

describe("a world that opens in a storm", () => {
  /** Seconds into the storm at which it strikes hardest. */
  const strike = (id: string) => { const { data, rate } = render(id)!, w = Math.round(rate * 0.05); let best = 0, at = 0; for (let i = 0; i + w < data.length; i += w >> 1) { let e = 0; for (let k = 0; k < w; k++) e += data[i + k] ** 2; if (e > best) { best = e; at = i / rate; } } return at; };
  const scene = (s: Scene): number => { Object.assign(s.pose, { title: false, day: 0.7, hush: 0.4, held: "stone_sword" }); s.creature(0, 60, "dimming", 8, GROUND + 5, 0); s.gust(1, 60, 1.4, true); s.walk(0.2, 3, "earth", 0, 8); for (let i = 0; i < 6; i++) s.place(3 + i * 0.3, ["dirt", "stone", "thatch"][i % 3], 10 + i, GROUND, 2); return 6; };
  /** What spoke for the storm, and when it struck, on a phone whose worker is `slow` times slower than a desk computer. */
  const open = async (slow: number, title: number, fps: number) => {
    vi.stubGlobal("Worker", SlowWorker); SlowWorker.all.clear(); SlowWorker.now = 0; SlowWorker.cost = (id) => (PHONE(id) * slow) / 6; let wall = 0; const clock = vi.spyOn(performance, "now").mockImplementation(() => wall * 1000);
    try {
      const c = new Fake(), d = new AudioDirector(familyAt, { context: c as unknown as BaseAudioContext, random: dice(slow + title) }); const dt = 1 / fps, spoke = new Map<unknown, { id: string; begins: number; first: number }>(), named = ["storm", "storm.first", "gust.draw"].map((id) => [id, render(id)!] as const), whose = (b: FakeBuffer) => named.find(([, k]) => k.data.length === b.length && k.rate === b.sampleRate)?.[0];
      for (let i = 0; i < title * fps; i++) { wall = i * dt; SlowWorker.run(wall); d.update({ time: wall, dt, dayPhase: 0.2, region: "plains", hush: 0, underwater: false, camera: { x: 0, y: GROUND + 2, z: 0, yaw: 0 }, actors: [] }); await flush(); }
      wall = title; SlowWorker.run(title); d.unlock(); const s = new Scene(scene);
      for (let i = 0; i < s.seconds * fps; i++) { const t = i * dt; wall = title + t; SlowWorker.run(wall); s.play(d, t, dt); await flush(); for (const x of c.sources) { const id = whose(x.buffer!); if (id && !spoke.has(x)) spoke.set(x, { id, begins: x.from - x.skipped / x.playbackRate.value, first: x.from }); } c.run(dt); }
      d.destroy(); return [...spoke.values()];
    } finally { clock.mockRestore(); }
  };
  it("is heard on every phone, once, and strikes when it strikes: slow ones hear a simple storm in its place", async () => {
    const at = strike("storm"), simple = strike("storm.first"); expect(Math.abs(at - simple)).toBeLessThan(0.12); expect(render("storm.first")!.data.length).toBeLessThan(render("storm")!.data.length / 3);
    let stood = 0;
    for (const slow of [6, 12, 20]) for (const title of [0, 1.5, 3, 8]) for (const fps of slow === 20 ? [30, 12] : [30]) {
      const said = await open(slow, title, fps), storm = said.filter((x) => /^storm/.test(x.id)), what = `${slow} times slower, title ${title} s, ${fps} pictures`; expect(storm.length, what).toBe(1); expect(storm[0].first, what).toBeLessThan(1.2); expect(Math.abs(storm[0].begins), what).toBeLessThan(0.1); if (storm[0].id === "storm.first") stood++;
      // Its first breath warns of the gust at one second.
      const breath = said.find((x) => x.id === "gust.draw"); expect(breath, what).toBeDefined(); expect(breath!.first, what).toBeLessThan(1.4); if (slow === 6 || title === 8) expect(storm[0].id, what).toBe("storm");
    }
    expect(stood).toBeGreaterThan(3);
  });
});
