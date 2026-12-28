/**
 * One long session in one life of the bank: eight scenes in a row, and between them the sounds a hand makes all day. Scenes
 * played alone never fill the memory, so only this one shows what is dropped and what is then missing. It needs no browser: the
 * context is a fake, the worker is as slow as we say, and time is counted, not waited for.
 */
import { AudioDirector } from "../../src/audio";
import { BLOCKS } from "../../src/content/blocks";
import { stateId, type SimEvent } from "../../src/contract";
import { allIds, render } from "../../src/audio/render";
import { dice } from "../../src/audio/synth";
import { weight } from "../../src/audio/pack";
import { Fake, FakeBuffer, SlowWorker, answer, type Source } from "./fake";
import { GROUND, SCENES, Scene, familyAt } from "./scene";

/** What hands, feet and buttons do in any quarter of an hour. None of it may be silent, whatever happens around it. */
const EVERYDAY = /^(m|t|ui)\.|^(pickup|hit|hurt|splash|swim|thump|eat|flap|card|swing\.\w+|lamp\.\w+|door\.\w+)$/;
/** And what a storm does before anybody could make it. */
const AT_ONCE = /^(storm|storm\.tire|storm\.reel|gust\.\w+|flame\.hold)$|^c\.dimming\./;
const say = (e: object) => e as unknown as SimEvent;
/** One block of every material that can be dug, a few steps on each, and every button, door, lamp and blow. About half a minute. */
function round(s: Scene, from: number, y = GROUND): number {
  const x = Math.round(s.pose.x) + 2; let t = from;
  s.cue(t, "open", "move", "slot", "pick", "drop", "deny", "close"); t += 3.4;
  for (const [i, family] of ["earth", "wood", "rock", "sand", "leaf", "plant", "cloth", "metal", "glass", "seam", "liquid", "earth"].entries()) for (const k of [0, 1]) s.at(t + (i * 2 + k) * 0.36, (d) => d.event(say({ type: "step", family, x: s.pose.x, y: y - 0.02, z: s.pose.z }))); t += 8.8;
  for (const [i, k] of ["dirt", "stone", "oak_planks", "sand", "glass", "thatch", "sugar_cane", "oak_leaves", "iron_ore", "lantern", "snowy_grass"].entries()) { s.place(t, k, x, y, i % 3); t = s.dig(t + 0.3, k, 0.9, x, y, i % 3) + 0.15; }
  s.door(t, true, x, y, 1); s.door(t + 0.5, false, x, y, 1); s.dim(t + 0.9, x, y, 2, true, 1); s.dim(t + 1.3, x, y, 2, false); s.event(t + 1.6, say({ type: "cardFound", card: "sheep" }));
  s.at(t + 2, (d) => d.event(say({ type: "splash", x: s.pose.x, y, z: s.pose.z, strength: 0.6 }))); s.at(t + 2.4, (d) => d.event(say({ type: "hit", target: 1, amount: 1, x: s.pose.x, y, z: s.pose.z })));
  s.set(t + 2.9, { action: "eat" }); s.set(t + 3.8, { action: "strike" }); s.set(t + 4.2, { action: "idle" }); s.event(t + 4.4, say({ type: "crafted", recipe: "stone_pickaxe", item: "stone_pickaxe", count: 1 }));
  return t + 5;
}
/** What lies between two scenes. */
function between(s: Scene): number { Object.assign(s.pose, { title: false, day: 0.3, held: "stone_pickaxe" }); const t = round(s, 0.5); s.set(t, { region: "snowy_peaks" }); return round(s, t + 0.5); }
const start = (s: Scene, p: Partial<Scene["pose"]>) => { Object.assign(s.pose, { title: false, ...p }); return 1; };
/** Title, then a morning at the camp: a wall, a roof, a chest. */
function camp(s: Scene): number {
  s.cue(1, "move", "move", "look"); s.cue(5, "start"); s.set(5.6, { title: false }); s.creature(6, 11, "sheep", 9, GROUND, 6); s.creature(6, 12, "chicken", -6, GROUND + 5, -8);
  let t = 14; s.set(t, { held: "oak_planks" });
  for (let k = 0; k < 4; k++) { s.walk(t, t + 4, k % 2 ? "wood" : "earth", k * 6, k * 6 + 8); t += 4.2; for (let i = 0; i < 12; i++) s.place(t + i * 0.45, ["oak_planks", "stone_bricks", "thatch", "glass", "white_wool"][(i + k) % 5], 8 + k * 6 + (i % 4), GROUND + (i >> 2), 2); t += 6; s.cue(t, "open", "slot", "pick", "drop", "close"); t += 3; }
  s.does(t, 11, "special"); return t + 12;
}
/** Rock, ore and crystal under the hill, with company. The second half lies in Caves. */
function cave(s: Scene): number {
  let t = start(s, { x: 44, y: 30, day: 0.25, held: "stone_pickaxe" });
  for (let k = 0; k < 4; k++) {
    if (k === 2) s.set(t, { region: "caves" });
    s.walk(t, t + 4, "rock", 44 + k * 4, 48 + k * 4, 30); t += 4.2; for (let i = 0; i < 6; i++) t = s.dig(t, ["stone", "coal_ore", "iron_ore", "stone", "glow_crystal", "glass"][i], 1, 50 + k * 4, 30 + (i % 3), 1); s.place(t, "lantern", 50 + k * 4, 30, -1);
    s.creature(t + 1, 20 + k, k < 2 ? "spider" : "emberwisp", 54 + k * 4, 30, 2); s.fight(t + 5, 20 + k, 4, 2); t += 11;
  }
  return t + 6;
}
/** Five warnings, the Hush, and what comes with it. */
function dusk(s: Scene): number {
  let t = start(s, { region: "forest", day: 0.4 }); s.slide(t, t + 45, "day", 0.42, 0.56); for (let i = 0; i < 5; i++) s.event(t + i * 7, say({ type: "dusk", step: i + 1 })); s.slide(t + 14, t + 40, "hush", 0, 0.6);
  for (let k = 0; k < 5; k++) { s.walk(t, t + 4, "earth", k * 5, k * 5 + 5); for (let i = 0; i < 4; i++) s.place(t + 5 + i * 0.6, i ? "stone_bricks" : "lantern", k * 5 + 7, GROUND + i, 2); s.creature(t + 8, 30 + k, "hushling", k * 5 + 12, GROUND, 6); s.come(t + 8, t + 12, 30 + k, k * 5 + 7, 1); s.set(t + 12, { held: "wood_sword" }); s.fight(t + 12, 30 + k, 4, 2); t += 19; }
  s.slide(t, t + 6, "hush", 0.6, 0.2); return t + 10;
}
/** Home of another lamp: a storm that is soon over, the lamp wakes, a new day, and a flight over the snow. */
function waking(s: Scene): number {
  let t = start(s, { region: "swamp", day: 0.7, hush: 0.4, held: "stone_sword", x: 6 }); const D = 60; s.creature(t, D, "dimming", 8, GROUND + 5, 0); s.gust(t + 5, D, 1.5, true); s.dim(t + 8, 9, GROUND, 6, false); s.does(t + 9, D, "special"); s.dim(t + 13, 9, GROUND, 6, true, D); s.does(t + 13.1, D, "idle"); s.gust(t + 17, D, 1.6);
  for (let i = 0; i < 4; i++) s.dim(t + 20 + i * 3, 9 + (i % 2) * 4, GROUND, 6 + i, false); t += 32; s.at(t, (d) => d.event(say({ type: "defeated", target: D, kind: "dimming", x: 8, y: GROUND, z: 0 }))); s.leave(t + 0.1, D); s.event(t + 0.2, say({ type: "waylampLit", index: 1, x: 8, y: GROUND + 1, z: 0 })); s.slide(t, t + 4, "hush", 0.4, 0);
  t += 14; s.walk(t, t + 8, "earth", 6, 30); t += 12; s.slide(t, t + 8, "day", 0.7, 0.99); s.event(t + 8, say({ type: "dawn", day: 2 })); s.at(t + 8.1, () => { s.pose.day = 0.02; }); t += 16;
  s.set(t, { action: "glide", vx: 11, vy: -3, y: GROUND + 26, region: "snowy_peaks" }); s.slide(t, t + 12, "y", GROUND + 26, GROUND + 3); s.set(t + 12, { action: "fall", vx: 4, vy: -10 }); s.set(t + 12.9, { action: "idle", vx: 0, vy: 0, y: GROUND }); t += 14;
  s.creature(t, 15, "wolf", 34, GROUND, 4); s.walk(t, t + 12, "earth", 30, 60); return t + 14;
}
/** The way back: sand, a swim, an animal, the door. */
function home(s: Scene): number {
  let t = start(s, { region: "desert", day: 0.15, x: 20, z: 30 }); s.walk(t, t + 8, "sand", 20, 40); s.creature(t, 16, "horse", 34, GROUND + 6, 34); s.creature(t, 17, "zombie", 44, GROUND, 30); s.fight(t + 9, 17, 5, 2); t += 18;
  s.set(t, { region: "plains", z: 44, action: "swim", vx: 3, y: GROUND - 1 }); s.at(t, (d) => d.event(say({ type: "splash", x: s.pose.x, y: GROUND, z: s.pose.z, strength: 0.7 }))); s.creature(t, 18, "pig", 42, GROUND, 40); s.set(t + 5, { under: true, y: GROUND - 5 }); s.set(t + 10, { under: false, y: GROUND - 1 }); s.set(t + 14, { action: "idle", vx: 0, y: GROUND, z: 30 }); t += 16;
  s.creature(t, 19, "sheep", 44, GROUND, 28); s.does(t + 4, 19, "special"); for (let k = 0; k < 4; k++) { s.walk(t, t + 4, k % 2 ? "wood" : "earth", 40 + k * 3, 43 + k * 3); t += 4.3; for (let i = 0; i < 4; i++) t = s.dig(t, ["oak_log", "grass_block", "stone", "oak_leaves"][i], 0.8, 46 + k * 3, GROUND, 31); for (let i = 0; i < 6; i++) s.place(t + 0.3 + i * 0.45, ["oak_planks", "sandstone"][i % 2], 45 + k * 3, GROUND + (i >> 1), 29); t += 4; }
  return t + 4;
}
/** Name and script, in the order of an evening. */
const SCRIPTS: readonly (readonly [string, (s: Scene) => number])[] = [["camp", camp], ["digging", SCENES.daywork], ["cave", cave], ["dusk", dusk], ["storm", SCENES.storm], ["waking", waking], ["deep", SCENES.deep], ["home", home]];
export const LIFE: typeof SCRIPTS = SCRIPTS.flatMap((s) => [s, ["  hands", between] as const]);

/** Half an hour as most people play it: hands at work, long walks, quiet, one cave, one night and one storm. For the ear, see hearing.ts. */
export const HALF_HOUR: typeof SCRIPTS = [["camp", camp], ["digging", SCENES.daywork], ["stroll", SCENES.stroll], ["cave", cave], ["home", home], ["still", SCENES.still], ["building", between], ["dusk", dusk], ["night", SCENES.night], ["storm", SCENES.storm], ["waking", waking], ["stroll 2", SCENES.stroll], ["still 2", SCENES.still]];

export interface Miss { t: number; scene: string; id: string }
export interface Life {
  seconds: number; asked: number;
  /** Everyday sounds that were asked for and could not be heard because the clip was missing, after the first seconds; and all other sounds and notes. */
  silent: Miss[]; others: Miss[]; notes: number; notesMissed: number;
  /** Sounds that were waited for, and for how long. */
  late: (Miss & { wait: number })[];
  /** Seconds until every everyday sound, and all that a storm needs at once, was there. */
  ready: number;
  lost: number; dropped: number; again: number; made: number;
  /** Most bytes the store counted, and most that were really there: with what still sounds and what the hall holds. By scene, too. */
  most: number; real: number; scenes: { name: string; seconds: number; silent: number; lost: number; dropped: number; again: number; most: number; real: number; waited: number }[];
  /** Seconds the worker was at work; clips opened to play, and packed to make room. */
  work: number; opened: number; packed: number;
  /** Bytes in the store at the first touch. */
  before: number;
}
/** What a clip costs to make on the machine we pretend to have, in seconds. */
export type Cost = (id: string) => number;
/** A phone six times slower than the computer this was measured on, rounded up: 40 ms there for each MB of sound, three times that for the great moments. */
export const PHONE: Cost = (id) => (6 * (/^(m|t|ui|c|i|l|bed|hall)\./.test(id) ? 40 : 120) * 2 * weight(answer(id)!)) / 1e9;
interface Inner { play(id: string, o?: { late?: boolean }, ...rest: unknown[]): boolean; bank: { get(id: string): unknown; has(id: string): boolean; bytes: number; owns(b: unknown): boolean } }

/** The title before the first touch, on a phone: frames of a twentieth of a second, nobody there. */
const waits = (d: AudioDirector, seconds: number, dt: number) => { for (let i = 0; i < seconds / dt; i++) { SlowWorker.run(i * dt); d.update({ time: i * dt, dt, dayPhase: 0.2, region: "plains", hush: 0, underwater: false, camera: { x: 0, y: GROUND + 2, z: 0, yaw: 0 }, actors: [] }); } };
/** `settled` is where the first seconds end, `title` how long the title stands before the first touch. `pause` lets a test runner speak. */
export async function live({ cost, settled = 15, title = 0, seed = 5, scenes = LIFE, pause }: { cost: Cost; settled?: number; title?: number; seed?: number; scenes?: typeof LIFE; pause?: () => Promise<void> }): Promise<Life> {
  const g = globalThis as unknown as Record<string, unknown>, was = { Worker: g.Worker, AudioBuffer: g.AudioBuffer }; g.Worker = SlowWorker; g.AudioBuffer = FakeBuffer; SlowWorker.now = 0; SlowWorker.busy = 0; SlowWorker.cost = cost;
  // What was set down is there until it is dug, so a stroke at a pane sounds of glass.
  const laid = new Map<string, string>(), key = (x: number, y: number, z: number) => `${Math.floor(x)} ${Math.floor(y)} ${Math.floor(z)}`, around = (x: number, y: number, z: number) => laid.get(key(x, y, z)) ?? familyAt(x, y, z);
  const c = new Fake(), d = new AudioDirector(around, { context: c as unknown as BaseAudioContext, random: dice(seed) }), inner = d as unknown as Inner, dt = 1 / 20;
  const out: Life = { seconds: 0, asked: 0, silent: [], others: [], notes: 0, notesMissed: 0, late: [], ready: Infinity, lost: 0, dropped: 0, again: 0, made: 0, most: 0, real: 0, scenes: [], work: 0, opened: 0, packed: 0, before: 0 };
  let t = 0, scene = "", playing: { id: string; had: boolean }[] | null = null; const waiting: { id: string; from: number; scene: string }[] = [];
  const needed = allIds().filter((id) => EVERYDAY.test(id) || AT_ONCE.test(id));
  try {
    waits(d, title, dt); SlowWorker.run(title); out.before = d.stats().bytes; d.unlock();
    const get = inner.bank.get.bind(inner.bank), play = inner.play.bind(d);
    inner.bank.get = (id) => { const b = get(id); if (playing) playing.push({ id, had: !!b }); else { out.notes++; if (!b) out.notesMissed++; } return b; };
    inner.play = (id, o, ...rest) => {
      playing = []; const ok = play(id, o, ...rest), gets = playing; playing = null;
      if (gets.length) out.asked++;
      if (gets.length && !gets.some((x) => x.had)) { if (o?.late) waiting.push({ id, from: t, scene }); else if (t > settled) (EVERYDAY.test(id) ? out.silent : out.others).push({ t, scene, id }); }
      return ok;
    };
    const event = d.event.bind(d); d.event = (e) => { if (e.type === "blockChanged") { const { x, y, z, state } = e.edit; if (stateId(state)) laid.set(key(x, y, z), BLOCKS[stateId(state)].family); else laid.delete(key(x, y, z)); } event(e); };
    for (const [name, script] of scenes) {
      const s = new Scene(script), from = t, was = d.stats(), at = { name, seconds: s.seconds, silent: -out.silent.length, lost: 0, dropped: 0, again: 0, most: 0, real: 0, waited: 0 }; scene = name;
      for (let i = 0; i < s.seconds / dt; i++) {
        t = from + i * dt; SlowWorker.run(title + t); s.play(d, i * dt, dt); c.run(dt); await null; await null;
        for (let k = waiting.length - 1; k >= 0; k--) if (inner.bank.has(waiting[k].id)) { const w = waiting.splice(k, 1)[0]; out.late.push({ t: w.from, scene: w.scene, id: w.id, wait: t - w.from }); at.waited = Math.max(at.waited, t - w.from); }
        if (out.ready === Infinity && needed.every((id) => inner.bank.has(id))) out.ready = t;
        // What sounds was let go by the store but not by the voice, and the hall keeps its answer.
        const apart = new Set<FakeBuffer>(); for (const x of c.sources as Set<Source>) if (x.buffer && !inner.bank.owns(x.buffer)) apart.add(x.buffer);
        const bytes = inner.bank.bytes, real = bytes + [...apart].reduce((a, b) => a + b.length * b.numberOfChannels * 4, 0);
        at.most = Math.max(at.most, bytes); at.real = Math.max(at.real, real); if (pause && i % 400 === 0) await pause();
      }
      const now = d.stats(); at.silent += out.silent.length; at.lost = now.lost - was.lost; at.dropped = now.dropped - was.dropped; at.again = now.again - was.again; out.scenes.push(at); t = from + s.seconds;
      out.most = Math.max(out.most, at.most); out.real = Math.max(out.real, at.real);
    }
    const s = d.stats(); Object.assign(out, { seconds: t, lost: s.lost, dropped: s.dropped, again: s.again, made: s.made, work: SlowWorker.busy, opened: s.opened, packed: s.packed }); return out;
  } finally { d.destroy(); Object.assign(g, was); }
}
/** The whole session on a processor `slow` times slower than this one, in words. */
export async function lived(slow: number, seed: number): Promise<string> {
  // Twice: the first time warms the compiler up.
  const took = new Map<string, number>(); for (const _ of [0, 1]) for (const id of allIds()) { const from = performance.now(); render(id); took.set(id, performance.now() - from); }
  return report(await live({ cost: (id) => ((took.get(id) ?? 5) * slow) / 1000, seed }));
}
export function report(l: Life): string {
  const mb = (n: number) => (n / 1e6).toFixed(1).padStart(5), count = (m: readonly Miss[]) => { const n = new Map<string, number>(); for (const x of m) n.set(x.id, (n.get(x.id) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1]).map(([k, v]) => (v > 1 ? `${k} x${v}` : k)).join(", "); };
  return [`${(l.seconds / 60).toFixed(1)} minutes, ${(l.before / 1e6).toFixed(1)} MB made before the first touch, ${l.asked} sounds and ${l.notes} notes asked for`,
    `everyday sounds that were silent: ${l.silent.length}${l.silent.length ? ` (${count(l.silent)})` : ""}`, `other sounds that were silent: ${l.others.length}${l.others.length ? ` (${count(l.others)})` : ""}`, `notes that were silent: ${l.notesMissed}`, `every everyday sound was there after ${l.ready.toFixed(1)} s`,
    `waited for: ${l.late.length}, longest ${Math.max(0, ...l.late.map((x) => x.wait)).toFixed(2)} s${l.late.length ? ` (${l.late.filter((x) => x.wait > 0.1).sort((a, b) => b.wait - a.wait).slice(0, 8).map((x) => `${x.scene} ${x.id} ${x.wait.toFixed(2)}`).join(", ")})` : ""}`,
    `everyday clips dropped: ${l.lost}, all clips dropped: ${l.dropped}, made again: ${l.again}, made: ${l.made}, worker busy ${l.work.toFixed(1)} s, opened ${l.opened} times, packed ${l.packed} times`, `most memory: ${mb(l.most)} MB counted, ${mb(l.real)} MB with what still sounded`,
    "scene        sec  silent   lost  dropped  again   MB  real  longest wait", ...l.scenes.map((s) => `${s.name.padEnd(10)} ${s.seconds.toFixed(0).padStart(5)} ${String(s.silent).padStart(7)} ${String(s.lost).padStart(6)} ${String(s.dropped).padStart(8)} ${String(s.again).padStart(6)} ${mb(s.most)} ${mb(s.real)} ${s.waited.toFixed(2).padStart(10)}`)].join("\n");
}
