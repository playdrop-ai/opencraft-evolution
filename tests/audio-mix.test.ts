import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeState, type ActionId, type SimEvent } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { AudioDirector, type SoundView } from "../src/audio";
import { Bank, stays } from "../src/audio/bank";
import { playNote } from "../src/audio/director";
import { VoicePool } from "../src/audio/pool";
import { PLANS, compose } from "../src/audio/score";
import { Surroundings, hear, wallsBetween } from "../src/audio/space";
import { dice } from "../src/audio/synth";
import { STUFF, TAKES } from "../src/audio/materials";
import { STORM } from "../src/sim/tuning";
import { allIds, render } from "../src/audio/render";
import { V_DIMMED } from "../src/world/variants";
import { Fake, FakeBuffer, Node, QuickWorker, type Source } from "../tools/listen/fake";
import { SCENES, Scene, familyAt } from "../tools/listen/scene";

beforeEach(() => { vi.stubGlobal("AudioBuffer", FakeBuffer); vi.stubGlobal("Worker", QuickWorker); });
afterEach(() => { vi.unstubAllGlobals(); });
/** These tests count what is done: steps, clips, notes, drops. The machine may be as busy as it likes, so the clock gets no say. */
vi.setConfig({ testTimeout: 600_000 });
const as = <T,>(v: unknown) => v as T;
const ear = { x: 0, y: 0, z: 0, yaw: 0 };

describe("space", () => {
  it("takes level and brightness with distance, and more behind a wall", () => {
    let last = hear(ear, { x: 0, y: 0, z: -1 }, 0, 0);
    for (const d of [4, 8, 16, 30]) { const h = hear(ear, { x: 0, y: 0, z: -d }, 0, 0); expect(h.gain).toBeLessThan(last.gain); expect(h.cutoff).toBeLessThan(last.cutoff); last = h; }
    expect(hear(ear, { x: 0, y: 0, z: -60 }, 0, 0).gain).toBe(0);
    const open = hear(ear, { x: 0, y: 0, z: -8 }, 0, 0), wall = hear(ear, { x: 0, y: 0, z: -8 }, 2, 0); expect(wall.gain).toBeLessThan(open.gain); expect(wall.cutoff).toBeLessThan(open.cutoff * 0.5);
  });
  it("puts things on the side where they are, and turns with the head", () => {
    // Yaw 0 looks along -z, so +x is on the right.
    expect(hear(ear, { x: 8, y: 0, z: 0 }, 0, 0).pan).toBeGreaterThan(0.6); expect(hear(ear, { x: -8, y: 0, z: 0 }, 0, 0).pan).toBeLessThan(-0.6); expect(Math.abs(hear(ear, { x: 0, y: 0, z: -8 }, 0, 0).pan)).toBeLessThan(0.01);
    expect(Math.abs(hear(ear, { x: 0.6, y: -0.5, z: 0 }, 0, 0).pan)).toBeLessThan(0.3); expect(hear(ear, { x: 0, y: 0, z: 9 }, 0, 0).cutoff).toBeLessThan(hear(ear, { x: 0, y: 0, z: -9 }, 0, 0).cutoff);
  });
  it("knows a cave from the open sky, and rock between two places", () => {
    const feel = (y: number) => { const s = new Surroundings(familyAt); for (let i = 0; i < 400; i++) s.feel({ x: 55, y, z: 0 }, 1 / 30); return s.room; };
    expect(feel(66)).toBeLessThan(0.1); expect(feel(31.6)).toBeGreaterThan(0.6);
    expect(wallsBetween(familyAt, { x: 55, y: 31, z: 0 }, { x: 65, y: 31, z: 0 })).toBe(0); expect(wallsBetween(familyAt, { x: 55, y: 31, z: 0 }, { x: 55, y: 66, z: 0 })).toBe(4);
  });
});

describe("voices", () => {
  const clip = () => as<AudioBuffer>(new FakeBuffer({ length: 24000, numberOfChannels: 1, sampleRate: 24000 }));
  const clip3 = () => as<AudioBuffer>(new FakeBuffer({ length: 72000, numberOfChannels: 1, sampleRate: 24000 }));
  it("never plays more than it has, and gives way only to what matters as much", () => {
    const c = new Fake(), p = new VoicePool(as(c), 4, as(c.destination), as(new Node(c))), nodes = c.nodes;
    for (let i = 0; i < 4; i++) expect(p.play(clip(), { weight: 2 })).toBe(true);
    expect(p.play(clip(), { weight: 1 })).toBe(false); expect(p.play(clip(), { weight: 5 })).toBe(true); expect(p.busy).toBe(4); expect(p.refused).toBe(1); expect(c.nodes).toBe(nodes);
    c.run(0.02); expect(c.sources.size).toBe(4); c.run(1.2); expect(p.busy).toBe(0); expect(c.sources.size).toBe(0);
  });
  it("takes a voice from what has sounded, not from a stroke that is written but has not begun", () => {
    const c = new Fake(), p = new VoicePool(as(c), 3, as(c.destination), as(new Node(c))), short = as<AudioBuffer>(new FakeBuffer({ length: 4800, numberOfChannels: 1, sampleRate: 24000 })), starts = () => [...c.sources].map((s) => as<{ from: number }>(s).from);
    p.play(clip()); c.run(0.6); p.play(clip()); p.play(short, { when: 0.9 }); expect(starts()).toContain(0.9);
    // The stroke is short and would be over first. The oldest sound goes instead.
    p.play(clip(), { when: 0.9 }); c.run(0.02); expect(starts()).toEqual([0.6, 0.9, 0.9]);
  });
  it("lets no low stroke of a storm or of the opening go unheard, however many notes there are", () => {
    for (const name of ["first light", "pulled thread", "frayed edge"]) for (const seed of [1, 2, 3]) {
      const c = new Fake(), p = new VoicePool(as(c), 20, as(c.destination), as(new Node(c))), notes = compose(PLANS.find((x) => x.name === name)!, 0.5, seed).notes, long = clip3(); let i = 0, low = 0; const begun = new Set<object>();
      for (let t = 0; t < 40; t += 0.05) { for (; i < notes.length && notes[i].at < t + 0.35; i++) { const before = new Set(c.sources), n = notes[i]; expect(playNote(p, n.inst === "drum" ? as<AudioBuffer>(new FakeBuffer({ length: 12000, numberOfChannels: 1, sampleRate: 24000 })) : long, n, 1)).toBe(true); if (n.inst === "drum" && !n.note) { low++; for (const s of c.sources) if (!before.has(s)) begun.add(s); } } for (const s of [...begun]) if (as<{ from: number }>(s).from <= c.currentTime) begun.delete(s); for (const s of begun) expect(c.sources.has(as<Source>(s)), `${name} ${seed}`).toBe(true); c.run(0.05); }
      expect(low, name).toBeGreaterThan(4);
    }
  });
  it("ends held notes, fades and frees everything", () => {
    const c = new Fake(), p = new VoicePool(as(c), 4, as(c.destination), as(new Node(c)));
    p.play(clip(), { hold: 3, attack: 0.5, release: 1 }); c.run(3.5); expect(p.busy).toBe(1); c.run(1.5); expect(p.busy).toBe(0);
    p.play(clip(), { hold: 30, release: 1 }); p.play(clip(), { hold: 30, release: 1, when: 20 }); p.fade(2); c.run(3); expect(c.sources.size).toBe(0); expect(p.busy).toBe(0); p.destroy(); expect(p.size).toBe(0);
  });
});

describe("the bank", () => {
  /** Clips of a known size and no sound, so these tests count clips and bytes and cost nothing. `sizes` in thousands of bytes when open, by the head of the id. Packed they take half. */
  const store = (limit: number, sizes: Record<string, number>) => {
    vi.stubGlobal("Worker", class { onmessage: ((e: { data: unknown }) => void) | null = null; postMessage(id: string): void { queueMicrotask(() => this.onmessage?.({ data: { id, clip: { rate: 24000, step: 1, channels: [new Int16Array(sizes[id.split(".")[0]] * 250)] } } })); } terminate(): void { this.onmessage = null; } });
    return new Bank(limit * 1000);
  };
  const all = (b: Bank, ids: string[]) => Promise.all(ids.map((id) => b.load(id))), there = (b: Bank, ids: string[]) => ids.map((id) => b.has(id));
  it("stays under its limit, keeps what is in use and makes the rest again", async () => {
    const b = store(2000, { bed: 800, call: 500 }); await b.hold("bed.a"); for (let i = 0; i < 9; i++) { await b.load(`call.${i}`); expect(b.bytes).toBeLessThanOrEqual(2000e3); }
    // The loop and the last call are open, two more lie packed.
    expect(there(b, ["bed.a", "call.0", "call.8"])).toEqual([true, false, true]); expect([b.made, b.again, b.lost]).toEqual([10, 0, 0]); expect(b.dropped).toBeGreaterThan(4); expect(await b.load("call.0")).not.toBeNull(); expect([b.made, b.again]).toEqual([11, 1]); b.free("bed.a"); b.destroy();
  });
  it("fetches ahead packed, opens in the same call, and packs before it drops", async () => {
    const b = store(1000, { call: 400 }), ids = ["call.0", "call.1", "call.2"]; for (const id of ids) b.make(id); await vi.waitFor(() => expect(b.waiting).toBe(0)); expect([b.bytes, b.opened]).toEqual([600e3, 0]);
    expect(b.get("call.0")!.length).toBe(100000); expect(b.bytes).toBe(800e3); b.get("call.1"); expect(b.bytes).toBe(1000e3); b.get("call.2"); expect([b.bytes, b.packed, b.dropped]).toEqual([1000e3, 1, 0]); expect(b.get("call.0")).not.toBeNull(); expect([b.made, b.dropped]).toEqual([3, 0]); b.destroy();
  });
  it("never drops an everyday sound, nor what a storm needs at once, nor the notes that are due", async () => {
    const b = store(3000, { m: 40, ui: 10, call: 600, i: 200, gust: 100, storm: 300 }), small = ["ui.move", "storm", "gust.draw", ...["rock", "earth", "wood"].flatMap((s) => [0, 1, 2, 3, 4].map((t) => `m.${s}.step.${t}`))], notes = ["i.thread.1", "i.thread.2", "i.pad.0"];
    await all(b, small); b.keep(notes); await all(b, notes); for (let i = 0; i < 400; i++) { await b.load(`call.${i}`); expect(b.bytes).toBeLessThanOrEqual(3000e3); }
    expect([...small, ...notes].filter((s) => !b.has(s))).toEqual([]); expect([...small, ...notes].filter((s) => !b.get(s))).toEqual([]); expect(b.lost).toBe(0); expect(b.dropped).toBeGreaterThan(390); b.destroy();
  });
  it("knows every everyday clip and everything a storm says", () => { const ids = allIds().filter(stays); expect(ids.length).toBe(232 + 2 + 5 + 6 + STUFF.length * TAKES.row + 2 + 1); for (const id of ["ui.open", "ui.cant.0", "m.glass.row.1", "storm.first", "door.open", "card", "splash", "eat", "flap", "m.frost.dig.3", "storm", "gust.blow", "c.dimming.hurt"]) expect(ids).toContain(id); expect(ids).not.toContain("storm.split"); });
  it("gives up a long call before a short one of the same age, and what nobody asks for before what just sounded", async () => {
    const b = store(500, { call: 400, chirp: 50, moment: 500 }); for (const id of ["chirp.0", "call.0", "call.1"]) b.make(id); await vi.waitFor(() => expect(b.waiting).toBe(0)); for (let i = 0; i < 5; i++) b.make("call.1");
    b.make("moment.0"); await vi.waitFor(() => expect(b.waiting).toBe(0)); expect(there(b, ["chirp.0", "call.0", "call.1", "moment.0"])).toEqual([true, false, true, true]); b.destroy();
  });
  it("does not pack what sounds, and lets a great moment go once it is over", async () => {
    const b = store(1500, { great: 900, call: 200 }), g = (await b.load("great"))!, on = new Set([g]); b.sounding = () => on; await all(b, ["call.0", "call.1", "call.2", "call.3"]); expect(b.owns(g)).toBe(true);
    on.clear(); await b.load("call.4"); expect([b.has("great"), b.owns(g)]).toEqual([false, false]); b.destroy();
  });
  it("makes room ahead of time, one clip at a call", async () => {
    const b = store(4000, { call: 500 }); await all(b, [0, 1, 2, 3, 4, 5, 6, 7].map((i) => `call.${i}`)); expect([b.bytes, b.packed]).toEqual([4000e3, 0]); b.tidy(); expect([b.bytes, b.packed]).toEqual([3750e3, 1]); for (let i = 0; i < 20; i++) b.tidy(); expect(b.bytes).toBeLessThanOrEqual(2500e3); expect(b.dropped).toBe(0); b.destroy();
  });
  it("works without workers", async () => { vi.stubGlobal("Worker", undefined); const b = new Bank(9e6); expect((await b.load("ui.open"))!.length).toBeGreaterThan(100); expect(await b.load("nothing")).toBeNull(); b.destroy(); });
});

describe("the director", () => {
  const play = async (which: string, limit = Infinity) => {
    const c = new Fake(), d = new AudioDirector(familyAt, { context: as(c), random: dice(5) }), heard: { t: number; id: string; speed: number }[] = [], inner = as<{ play(id: string, o?: { speed?: number }, ...rest: unknown[]): boolean; bank: { has(id: string): boolean } }>(d), real = inner.play.bind(d);
    // What was asked for, once for each thing that happened: a clip that comes late counts, a repeat inside its gap does not.
    let now = 0; const asked = new Map<string, number>(); inner.play = (id, o, ...rest) => { const had = inner.bank.has(id), ok = real(id, o, ...rest); if (ok || (!had && now - (asked.get(id) ?? -9) > 0.3)) heard.push({ t: now, id, speed: o?.speed ?? 1 }); asked.set(id, now); return ok; };
    const s = new Scene(SCENES[which]), idle = async () => { while (d.stats().waiting) await new Promise((r) => setTimeout(r, 0)); }, moods = new Set<string | null>(), beds = new Set<string>(), sections = new Set<string>();
    d.unlock(); await idle(); const nodes = c.nodes; let bytes = 0, busy = 0;
    for (let t = 0; t < Math.min(limit, s.seconds); t += 1 / 20) { now = t; s.play(d, t, 1 / 20); c.run(1 / 20); if (d.stats().waiting) await idle(); if (Math.round(t * 20) % 200 === 0) await new Promise((r) => setImmediate(r)); const n = d.stats(); bytes = Math.max(bytes, n.bytes); busy = Math.max(busy, n.busy); moods.add(n.mood); sections.add(n.section); beds.add(n.bed); beds.add(n.threat); }
    const stats = d.stats(); d.destroy(); return { c, d, stats, bytes, busy, moods, beds, nodes, heard, sections };
  };
  it("plays five minutes with few voices, in little memory, through every mood", async () => {
    const { c, stats, bytes, busy, moods, beds, nodes } = await play("evening");
    expect(stats.started).toBeGreaterThan(700); expect(busy).toBeLessThanOrEqual(40); expect(bytes).toBeLessThanOrEqual(19e6); expect(c.most).toBeLessThan(55);
    // Only the loops bring nodes of their own: three each time a bed starts.
    expect(c.nodes - nodes).toBeLessThan(90); expect([...moods]).toEqual(expect.arrayContaining(["title", "day", "underground", "dusk", "storm", "waylamp"])); expect([...beds]).toEqual(expect.arrayContaining(["bed.meadow", "bed.hollow", "bed.water", "bed.hush", "bed.storm"]));
    // Everyday sounds are made once and stay. What comes and goes is long and rare. Many scenes in one life: tests/audio-life.
    expect(stats.lost).toBe(0); expect(stats.silent).toBe(0); expect(stats.dropped).toBeLessThan(60); expect(stats.again).toBeLessThan(15);
  });
  it("says every turn of a storm: breath and blow, a flame that holds, a flame lost, a storm torn loose, one flame missing", async () => {
    const { heard, stats, busy, sections } = await play("storm"), of = (id: string) => heard.filter((h) => h.id === id);
    expect(of("gust.draw").map((h) => Math.round(h.t))).toEqual([9, 20, 48]); expect(of("gust.blow").length).toBe(3); of("gust.blow").forEach((h, i) => expect(h.t - of("gust.draw")[i].t).toBeGreaterThan(1.3));
    // Six flames caught, each as high as the number that burn; the storm took two of them and sank a little every time.
    expect(of("flame.hold").length).toBe(6); expect(of("lamp.on").filter((h) => h.t < 62).map((h) => Math.round(12 * Math.log2(h.speed)))).toEqual([0, 0, 2, 4, 4, 7]); const tire = of("storm.tire"); expect(tire.length).toBe(2); expect(tire[1].speed).toBeLessThan(tire[0].speed); expect(of("storm.reel").length).toBe(2);
    expect([...sections].some((s) => s.endsWith(" r"))).toBe(true); expect(of("waylamp").length).toBe(1); expect(of("ring.whole").length).toBe(1);
    // The lamps of the trail run upward.
    const road = of("lamp.on").filter((h) => h.t > 80).map((h) => h.speed); expect(road.length).toBe(7); expect(road.slice(1, 5).every((v, i) => v > road[i])).toBe(true); expect(stats.lost).toBe(0); expect(busy).toBeLessThanOrEqual(40);
  });
  it("says every turn of the last storm: the lid, gold, the split, the fifth lamp and the open shaft", async () => {
    const { heard, stats, moods } = await play("deep"), of = (id: string) => heard.filter((h) => h.id === id);
    expect(of("well.door").length).toBe(1); expect(of("gold").map((h) => Math.round(12 * Math.log2(h.speed)))).toEqual([0, 2, 4, 7]); expect(of("storm.split").length).toBe(1); expect(of("storm.split")[0].t).toBeCloseTo(57, 0); expect(of("storm.tire").length).toBe(1);
    expect(of("waylamp.deep").length).toBe(1); expect(of("well").length).toBe(1); expect(of("waylamp").length).toBe(0); expect(moods.has("deep")).toBe(true); expect(stats.lost).toBe(0);
  });
  it("believes the signs of the simulation, and says nothing twice when blocks and creatures tell the same", async () => {
    const c = new Fake(), d = new AudioDirector(() => "rock", { context: as(c), random: dice(5) }), heard: { id: string; speed: number }[] = [], inner = as<{ play(id: string, o?: { speed?: number }): boolean; fetch(ids: readonly string[], rank: number): void }>(d), real = inner.play.bind(d);
    inner.play = (id, o) => { const ok = real(id, o); if (ok) heard.push({ id, speed: o?.speed ?? 1 }); return ok; }; const of = (id: string) => heard.filter((h) => h.id === id), wait = async () => { for (let i = 0; i < 4000 && d.stats().waiting; i++) await new Promise((r) => setImmediate(r)); };
    d.unlock(); inner.fetch(["flame.hold", "gold", "storm.tire", "gust.draw", "gust.blow", "updraft", "waycamp", "friend", "c.zombie.special"], 0); await wait();
    const at = { x: 3.5, y: 60.5, z: 0.5 }, storm = (action: ActionId, actionTime: number) => ({ id: 9, kind: "dimming" as const, x: 3.5, y: 63, z: 0.5, action, actionTime }), me = { id: 1, kind: "maker" as const, x: 0, y: 60, z: 0, action: "idle" as const, actionTime: 1 };
    const frame = (...actors: SoundView["actors"][number][]) => { d.update({ time: 0, dt: 0.05, dayPhase: 0.2, region: "plains", hush: 0, underwater: false, camera: { x: 0, y: 61, z: 0, yaw: 0 }, actors }); c.run(0.05); };
    const run = (n: number, ...actors: SoundView["actors"][number][]) => { for (let i = 0; i < n; i++) frame(...actors); }; run(40, me, storm("idle", 1)); heard.length = 0;
    // The block is named, so ore under your feet is ore. The event of the same step adds nothing.
    d.sign({ type: "footfall", block: "umbrite_ore", ...at }); d.event({ type: "step", family: "rock", ...at }); expect(heard.map((h) => h.id.slice(0, 11))).toEqual(["m.seam.step"]); run(10, me, storm("idle", 1)); d.event({ type: "step", family: "rock", ...at }); expect(heard.at(-1)!.id).toMatch(/^m\.rock\.step/);
    for (let i = 0; i < 5; i++) { d.sign({ type: "digStroke", block: "umbrite_ore", amount: (i + 0.2) / 5, ...at }); for (let k = 0; k < 4; k++) { d.event({ type: "digProgress", x: 3, y: 60, z: 0, amount: (i + 0.2 + k / 4) / 5 }); frame(me, storm("idle", 1)); } } expect(heard.filter((h) => /^m\..*\.dig/.test(h.id)).length).toBe(5); expect(heard.some((h) => h.id.startsWith("m.rock.dig"))).toBe(false);
    // A flame: held for as long as the sign says. The block that changes in the same frame is the same flame.
    const dark = makeState(BLOCK.brazier, V_DIMMED), lit = makeState(BLOCK.brazier), edit = (state: number, before: number) => d.event({ type: "blockChanged", edit: { x: 3, y: 60, z: 0, state, before }, by: 1 });
    d.sign({ type: "flameHolds", lamp: 0, secs: 2, ...at }); edit(lit, dark); expect(of("flame.hold").map((h) => h.speed)).toEqual([1.5]);
    // The breath: as long as this storm really takes, before anybody has seen it breathe once.
    d.sign({ type: "stormBreath", lamp: 0, id: 9, secs: 1.8, ...at }); run(36, me, storm("strike", 0.1)); expect(of("gust.draw").map((h) => h.speed)).toEqual([0.75]); run(4, me, storm("idle", 0)); expect(of("gust.blow").length).toBe(1);
    run(20, me, storm("special", 0.2)); d.sign({ type: "stormTires", lamp: 0, id: 9, tired: 3, pace: 0.8, ...at }); edit(dark, lit); expect(of("storm.tire").map((h) => h.speed)).toEqual([0.94 ** 2]);
    d.sign({ type: "flameGold", lamp: 4, gold: 3, ...at }); d.event({ type: "blockChanged", edit: { x: 3, y: 60, z: 0, state: makeState(BLOCK.waylamp_lit), before: lit }, by: 1 }); expect(of("gold").map((h) => Math.round(12 * Math.log2(h.speed)))).toEqual([4]);
    // Warm air sends a splash along, for want of a better event. There is no water in it.
    run(10, me); d.sign({ type: "warmAir", speed: 20, ...at }); d.event({ type: "splash", ...at, strength: 0.2 }); expect(of("updraft").length).toBe(1); expect(of("splash").length).toBe(0);
    d.sign({ type: "waycampLit", lamp: 1, ...at }); d.sign({ type: "befriended", id: 4, kind: "sheep", ...at }); d.sign({ type: "woken", id: 5, kind: "zombie", ...at }); expect([of("waycamp").length, of("friend").length, of("c.zombie.special").length]).toEqual([1, 1, 1]); d.destroy();
  });
  it("lets a flame tremble for as long as the simulation lets it hold", () => {
    // The needle that ends it is the last thing louder than a whisper.
    const c = render("flame.hold")!, loud = (t: number) => { let e = 0; const from = Math.floor(t * c.rate), n = Math.floor(0.02 * c.rate); for (let i = from; i < from + n; i++) e += c.data[i] ** 2; return Math.sqrt(e / n); };
    expect(loud(STORM.hold)).toBeGreaterThan(4 * loud(STORM.hold - 0.04)); expect(loud(STORM.hold + 0.3)).toBeLessThan(loud(STORM.hold) * 0.2);
  });
  it("holds under a flood of events", async () => { const { stats, c } = await play("worst"); expect(stats.busy).toBeLessThanOrEqual(40); expect(c.most).toBeLessThan(55); });
  it("is silent and calm before the first touch, when forbidden, and after the end", () => {
    const d = new AudioDirector(), v = as<SoundView>({ time: 0, dt: 0.02, dayPhase: 0.2, region: "plains", hush: 0, underwater: false, camera: { x: 0, y: 70, z: 0, yaw: 0 }, actors: [] });
    d.cue("move"); d.event({ type: "dusk", step: 1 } as unknown as SimEvent); d.update(v); expect(d.stats().state).toBe("none"); expect(d.stats().started).toBe(0); d.setAllowed(false); d.setLevels({ master: 0, music: 0, effects: 0, ambience: 0 }); d.destroy(); d.update(v); d.cue("move"); d.destroy();
  });
  it("answers every kind of event without an error, near and far, known or not", async () => {
    const c = new Fake(), d = new AudioDirector(familyAt, { context: as(c), random: dice(2) }), s = new Scene(SCENES.daywork); d.unlock(); while (d.stats().waiting) await new Promise((r) => setTimeout(r, 0)); s.play(d, 0, 0.05);
    const at = { x: 1, y: 64, z: 1 }, door = makeState(BLOCK.oak_door), far = { x: 900, y: 0, z: 900 };
    const events = [{ type: "step", family: "nothing", ...at }, { type: "hit", target: 77, amount: 1, ...far }, { type: "defeated", id: 5, kind: "horse", ...at }, { type: "crafted", recipe: "x", item: "unknown", count: 1 }, { type: "waylampLit", index: 4, ...at }, { type: "waylampLit", index: 9, ...at }, { type: "openStation", station: "crafting_table", ...at }, { type: "fainted" }, { type: "dawn", day: 1 }, { type: "splash", strength: 0, ...at }, { type: "digProgress", ...far, amount: 0.5 }, { type: "blockChanged", edit: { ...at, state: door, before: 0 }, by: 0 }, { type: "blockChanged", edit: { ...at, state: 1023, before: 1022 }, by: 1 }] as unknown as SimEvent[];
    for (const e of events) { expect(() => d.event(e), e.type).not.toThrow(); s.play(d, 0.1, 0.05); c.run(0.05); } d.destroy();
  });
});
