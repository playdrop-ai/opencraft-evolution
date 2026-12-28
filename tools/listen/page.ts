/** Runs in Chrome: the real AudioDirector on an offline context, stepped frame by frame, and the live start on a real one. */
import { AudioDirector, type Levels, type SoundView } from "../../src/audio";
import { noteFor } from "../../src/audio/instruments";
import { PLANS, compose } from "../../src/audio/score";
import { close, open, pack } from "../../src/audio/pack";
import { allIds, render } from "../../src/audio/render";
import { dice } from "../../src/audio/synth";
import { Company, HOUR } from "./company";
import { FPS } from "./hour";
import { HALF_HOUR } from "./life";
import { SCENES, Scene, familyAt } from "./scene";

const RATE = 48000, FRAME = 1 / 30;
const USUAL: Levels = { master: 0.8, music: 0.6, effects: 0.8, ambience: 0.7 };
type Stats = ReturnType<AudioDirector["stats"]>;
interface Take { seconds: number; took: number; stats: Stats; most: { busy: number; bytes: number }; log: string[]; slow: number }

async function idle(d: AudioDirector): Promise<void> { while (d.stats().waiting) await new Promise((r) => setTimeout(r, 4)); }
async function send(name: string, b: AudioBuffer): Promise<void> {
  const l = b.getChannelData(0), r = b.numberOfChannels > 1 ? b.getChannelData(1) : l, both = new Float32Array(l.length + r.length); both.set(l); both.set(r, l.length);
  // In pieces: the browser driver copies every request body, and refuses long ones.
  const part = 1 << 20; for (let i = 0; i < both.length; i += part) await fetch(`/put?name=${encodeURIComponent(name)}&rate=${b.sampleRate}&total=${both.length}&at=${i}`, { method: "POST", body: both.slice(i, i + part) });
}
/** Runs a director for `seconds` and sends the sound to the tool. `each` is called every frame before the sound of that frame is rendered. */
async function take(name: string, seconds: number, levels: Partial<Levels>, seed: number, each: (d: AudioDirector, t: number, dt: number) => void): Promise<Take> {
  const c = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE), d = new AudioDirector(familyAt, { context: c, random: dice(seed) }), log: string[] = [], most = { busy: 0, bytes: 0 };
  d.setLevels({ ...USUAL, ...levels }); d.unlock(); await idle(d);
  let slow = 0, last = "", from = performance.now(), t = 0;
  const step = async () => {
    const a = performance.now(); each(d, t, FRAME); slow = Math.max(slow, performance.now() - a); if (d.stats().waiting) await idle(d);
    const s = d.stats(); most.busy = Math.max(most.busy, s.busy); most.bytes = Math.max(most.bytes, s.bytes);
    const now = `${s.mood} | ${s.section} | ${s.bed} ${s.threat}`; if (now !== last) { log.push(`${t.toFixed(1).padStart(6)}  ${now}`); last = now; }
  };
  const next = () => { t += FRAME; if (t < seconds - 0.02) void c.suspend(t).then(async () => { await step(); next(); void c.resume(); }); };
  await step(); next(); from = performance.now();
  const out = await c.startRendering(), took = performance.now() - from, stats = d.stats();
  d.destroy(); await send(name, out);
  return { seconds, took, stats, most, log, slow };
}
const api = {
  /** The whole mix of one chapter of the hour in company.ts, with frames as uneven as they are on a phone, and what began when. */
  async company(which: number, name: string, seed: number, seconds: number, levels: Partial<Levels> = {}): Promise<{ took: number; log: [t: number, id: string, gain: number][]; most: number; refused: number }> {
    const co = new Company(HOUR[which], seed), r = dice(seed + 1), c = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE), d = new AudioDirector((x, y, z) => co.family(x, y, z), { context: c, random: dice(seed) }), log: [number, string, number][] = []; let t = 0, most = 0;
    const inner = d as unknown as { play(id: string, o?: { db?: number }, pool?: unknown): boolean }, play = inner.play.bind(d); inner.play = (id, o, pool) => { const ok = pool ? play(id, o, pool) : play(id, o); if (ok) log.push([c.currentTime, id, o?.db ?? 0]); return ok; };
    d.setLevels({ ...USUAL, ...levels }); d.unlock(); await idle(d);
    const step = async (dt: number) => { const { cues, events, view } = co.frame(dt); for (const q of cues) d.sign(q); for (const e of events) d.event(e); d.update({ ...view(), time: t, dt }); const s = d.stats(); most = Math.max(most, s.busy); if (s.waiting) await idle(d); };
    const next = () => { const dt = (0.75 + r() * 0.5) / FPS[which]; t += dt; if (t < seconds - 0.02) void c.suspend(t).then(async () => { await step(dt); next(); void c.resume(); }); };
    await step(1 / 60); next(); const from = performance.now(), out = await c.startRendering(), took = performance.now() - from, { refused } = d.stats(); d.destroy(); await send(name, out); return { took, log, most, refused };
  },
  scene(which: string, name: string, levels: Partial<Levels> = {}, seed = 5): Promise<Take> { const s = new Scene(SCENES[which]); return take(name, s.seconds, levels, seed, (d, t, dt) => s.play(d, t, dt)); },
  /**
   * One part of the half hour, and in it only what one of four makes: "hands" and creatures ("voices") share a bus, so what is not wanted is
   * played without any sound. Every part takes the same decisions, so the four can be laid over each other. All clips end below 12 kHz: half the usual rate is enough.
   */
  async stem(which: number, stem: "hands" | "voices" | "ambience" | "music" | "all", name: string, seed: number): Promise<{ seconds: number; log: [t: number, id: string, gain: number][] }> {
    const RATE = 24000, s = new Scene(HALF_HOUR[which][1]), c = new OfflineAudioContext(2, Math.ceil(s.seconds * RATE), RATE), d = new AudioDirector(familyAt, { context: c, random: dice(seed) }), log: [number, string, number][] = [];
    const on: Partial<Levels> = stem === "all" ? {} : stem === "music" ? { effects: 0, ambience: 0 } : stem === "ambience" ? { effects: 0, music: 0 } : { music: 0, ambience: 0 };
    interface Pool { play(b: AudioBuffer, o: { gain?: number; heard?: { gain: number }; when?: number }): boolean }
    const inner = d as unknown as { effects: Pool; life: Pool; bank: { get(id: string): AudioBuffer | null; load(id: string, rank?: number): Promise<AudioBuffer | null> } }, ids = new WeakMap<AudioBuffer, string>();
    d.setLevels({ ...USUAL, ...on }); d.unlock(); await idle(d); const { bank } = inner, get = bank.get.bind(bank), load = bank.load.bind(bank);
    bank.get = (id) => { const b = get(id); if (b) ids.set(b, id); return b; }; bank.load = async (id, rank) => { const b = await load(id, rank); if (b) ids.set(b, id); return b; };
    for (const pool of [inner.effects, inner.life]) {
      const real = pool.play.bind(pool);
      pool.play = (b, o) => { const id = ids.get(b) ?? "?", voice = id.startsWith("c."), mute = (stem === "hands" && voice) || (stem === "voices" && !voice), ok = real(b, mute ? { ...o, gain: 0 } : o); if (ok) log.push([Math.max(c.currentTime, o.when ?? 0), id, (o.gain ?? 1) * (o.heard?.gain ?? 1)]); return ok; };
    }
    let t = 0; const next = () => { t += FRAME; if (t < s.seconds - 0.02) void c.suspend(t).then(async () => { s.play(d, t, FRAME); if (d.stats().waiting) await idle(d); next(); void c.resume(); }); };
    s.play(d, 0, FRAME); await idle(d); next(); const out = await c.startRendering(); d.destroy(); await send(name, out); return { seconds: s.seconds, log };
  },
  /** One piece of music alone, through the same instruments, panning and hall as in the game, without any ambience or ducking. */
  async piece(plan: string, name: string, seed = 3): Promise<{ seconds: number; notes: number; took: number }> {
    const p = PLANS.find((x) => x.name === plan)!, piece = compose(p, 0.3, seed), c = new OfflineAudioContext(2, Math.ceil((piece.ends + 5) * RATE), RATE), hall = c.createConvolver(), kept = new Map<string, AudioBuffer>();
    const buffer = (id: string) => { let b = kept.get(id); if (!b) { const k = render(id)!; b = new AudioBuffer({ length: k.data.length, numberOfChannels: k.right ? 2 : 1, sampleRate: k.rate }); b.copyToChannel(k.data as Float32Array<ArrayBuffer>, 0); if (k.right) b.copyToChannel(k.right as Float32Array<ArrayBuffer>, 1); kept.set(id, b); } return b; };
    hall.normalize = false; hall.buffer = buffer(`hall.${RATE}`); hall.connect(c.destination); const from = performance.now();
    const { VoicePool } = await import("../../src/audio/pool"), { playNote } = await import("../../src/audio/director"), pool = new VoicePool(c, 20, c.destination, hall); let i = 0;
    const next = (t: number) => { while (i < piece.notes.length && piece.notes[i].at < t + 0.35) { const n = piece.notes[i++]; playNote(pool, buffer(noteFor(n.inst, n.note).id), n, 1); } if (t + 0.1 < piece.ends + 4.9) void c.suspend(t + 0.1).then(() => { next(t + 0.1); void c.resume(); }); };
    next(0); const out = await c.startRendering(); await send(name, out);
    return { seconds: piece.ends, notes: piece.notes.length, took: performance.now() - from };
  },
  /** What it costs to have a clip back: to open it, to pack it, and to make it again. In milliseconds, on this processor. */
  async back(): Promise<{ id: string; kind: string; open: number; pack: number; make: number }[]> {
    const out: Awaited<ReturnType<typeof this.back>> = [], kinds: Record<string, string> = { m: "material", t: "swing", ui: "button", c: "creature", i: "band", bed: "loop", l: "life", hall: "hall" };
    // Several times each, and the middle one counts: the clock of a page is coarse and the machine is shared.
    const time = (f: () => unknown) => { const v = Array.from({ length: 5 }, () => { const a = performance.now(); f(); return performance.now() - a; }).sort((a, b) => a - b); return v[2]; };
    for (const id of allIds()) {
      const from = performance.now(), clip = render(id)!, make = performance.now() - from, p = pack(clip); let b!: AudioBuffer;
      out.push({ id, kind: kinds[id.split(".")[0]] ?? "moment", make, open: time(() => { b = open(p); }), pack: time(() => close(b)) }); await new Promise((r) => setTimeout(r, 0));
    }
    return out;
  },
  /** A real context, started by a real press after `title` milliseconds: how long the page stood still for it, and how long until something is heard. */
  async live(threads: boolean, title = 2500): Promise<Record<string, unknown>> {
    const long: number[] = [], watch = new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(Math.round(e.duration)); }); watch.observe({ entryTypes: ["longtask"] });
    const d = new AudioDirector(familyAt, { threads }), s = new Scene(SCENES.daywork), marks: Record<string, number> = {}; let gap = 0, last = performance.now(), run = true, clock = 0, worst = 0;
    // The browser's own share of the first press, which no code of ours can shorten.
    const Real = window.AudioContext; window.AudioContext = class extends Real { constructor(o?: AudioContextOptions) { const a = performance.now(); super(o); marks.browserContext = performance.now() - a; } };
    const begin = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function (...a: [number?, number?, number?]) { marks.firstSound ??= performance.now() - start; begin.apply(this, a); };
    const frame = () => { const n = performance.now(); gap = Math.max(gap, n - last); const dt = Math.min(0.1, (n - last) / 1000); last = n; clock += dt; const a = performance.now(); s.play(d, clock, dt); worst = Math.max(worst, performance.now() - a); if (run) requestAnimationFrame(frame); };
    requestAnimationFrame(frame); await new Promise((r) => setTimeout(r, title)); marks.madeBeforeTouch = d.stats().made; gap = 0; long.length = 0;
    let start = 0; await new Promise<void>((r) => { document.getElementById("go")!.addEventListener("click", () => { start = performance.now(); const a = performance.now(); d.unlock(); marks.unlock = performance.now() - a; d.cue("start"); marks.press = performance.now() - a; r(); }, { once: true }); (window as unknown as { waiting: boolean }).waiting = true; });
    const had = () => d.stats().made;
    while (d.stats().state !== "running" && performance.now() - start < 8000) await new Promise((r) => setTimeout(r, 5)); marks.running = performance.now() - start;
    while (d.stats().waiting > 0 && performance.now() - start < 40000) { await new Promise((r) => setTimeout(r, 10)); if (!marks.first40 && had() >= 40) marks.first40 = performance.now() - start; if (!marks.first100 && had() >= 100) marks.first100 = performance.now() - start; }
    marks.all = performance.now() - start; await new Promise((r) => setTimeout(r, 3000)); run = false; window.AudioContext = Real; AudioBufferSourceNode.prototype.start = begin; watch.disconnect(); const stats = d.stats(); d.destroy();
    return { ...Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, Math.round(v * 10) / 10])), longTasks: long, longestFrameGap: Math.round(gap), longestUpdate: Math.round(worst * 10) / 10, bytes: stats.bytes, made: stats.made, started: stats.started };
  },
};
export type ListenPage = typeof api;
(window as unknown as { listen: ListenPage }).listen = api;
export type { SoundView };
