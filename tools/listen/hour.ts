/** Plays the hour of company.ts through one director without sound, and writes down what every sign and event became: what stayed silent, what was turned away, what piles up, what repeats like a machine, and how loud others are against you. */
import type { SimEvent } from "../../src/contract";
import { allIds } from "../../src/audio/render";
import { dice, loudness } from "../../src/audio/synth";
import type { SharedCue } from "../../src/net";
import { Company, HOUR, type Chapter } from "./company";
import { Stand, bare, type Said } from "./stand";

/** Pictures a second in each chapter, as they are on eight phones and computers. */
export const FPS = [60, 60, 30, 60, 50, 60, 30, 60, 60, 45, 24, 60];
export interface Asked { n: number; heard: number }
export interface Part { name: string; from: number; to: number; /** Sounds of yours and of friends, a second. */ own: number; friends: number; /** LUFS over the chapter, and the loudest 0.4 s. */ levels: Record<"own" | "friends", { all: number; moment: number }>; /** Most voices at once. */ busy: number; frames: number; slowest: number }
export interface Hour { parts: Part[]; /** What the game told, and how much of it was heard. */ asked: Record<string, Asked>; refused: Record<string, number>; said: Said[]; never: string[]; stand: Stand }

/** A name for what happened and whose it is: "own footfall", "friend set", "world gone". */
export const nameOf = (e: SimEvent | SharedCue, own: boolean): string => {
  const by = (e as { by?: number }).by; if (e.type !== "blockChanged") return own ? `${by ? "friend" : "own"} ${e.type}` : e.type;
  const { state, before } = e.edit; return `${by === 1 ? "own" : by ? "friend" : "world"} ${state ? (before ? "swap" : "set") : "gone"}`;
};
export async function hour(chapters: readonly Chapter[] = HOUR, seed = 5, each: (p: Part) => void = () => undefined): Promise<Hour> {
  let company: Company | null = null; const r = dice(seed + 1), stand = new Stand((x, y, z) => company?.family(x, y, z) ?? "", dice(seed)), parts: Part[] = [], asked: Record<string, Asked> = {}, pairs: [name: string, tag: string][] = []; await stand.idle(); let n = 0;
  const tell = (name: string, run: () => void) => { stand.tag = `${name}#${++n}`; pairs.push([name, stand.tag]); run(); stand.tag = ""; };
  for (const [i, chapter] of chapters.entries()) {
    company = new Company(chapter, seed); const from = stand.t, fps = FPS[HOUR.indexOf(chapter)] ?? FPS[i % FPS.length]; let busy = 0, frames = 0, slowest = 0;
    while (stand.t - from < chapter.seconds) {
      const dt = (0.75 + r() * 0.5) / fps, { cues, events, view } = company.frame(dt), a = performance.now(); frames++;
      for (const c of cues) tell(nameOf(c, true), () => stand.director.sign(c)); for (const e of events) tell(nameOf(e, false), () => stand.director.event(e));
      const v = view(); stand.frame(dt, v.actors, { ...v, time: stand.t }); slowest = Math.max(slowest, performance.now() - a); const s = stand.director.stats(); busy = Math.max(busy, s.busy); if (s.waiting) await stand.idle();
    }
    const to = stand.t, mine = (s: Said) => whose(s) === "own", theirs = (s: Said) => whose(s) === "friend", inside = stand.said.filter((s) => s.ok && s.when >= from && s.when < to), level = (w: (s: Said) => boolean) => { const x = stand.mix(w, from, to); return { all: loudness(x, 24000, true), moment: loudness(x, 24000) }; };
    const part = { name: chapter.name, from, to, own: inside.filter(mine).length / (to - from), friends: inside.filter(theirs).length / (to - from), levels: { own: level(mine), friends: level(theirs) }, busy, frames, slowest }; parts.push(part); each(part);
  }
  const heard = new Set(stand.said.filter((s) => s.ok).map((s) => s.tag)), refused: Record<string, number> = {};
  for (const [name, tag] of pairs) { const a = (asked[name] ??= { n: 0, heard: 0 }); a.n++; if (heard.has(tag)) a.heard++; }
  for (const s of stand.said) if (!s.ok) { const k = `${s.at ? "far" : "own"} ${bare(s.id)}`; refused[k] = (refused[k] ?? 0) + 1; }
  const ids = new Set(stand.said.filter((s) => s.ok).map((s) => bare(s.id))), never = [...new Set(allIds().map(bare))].filter((id) => !ids.has(id));
  return { parts, asked, refused, said: stand.said, never, stand };
}
/** Yours, of a friend, of a creature, or of the world by itself. */
export const whose = (s: Said): "own" | "friend" | "creature" | "world" => (/^c\./.test(s.id) ? "creature" : s.weight === 0 ? "friend" : /^(bed|l|hall|i)\./.test(s.id) || /^(world|dusk|dawn)/.test(s.tag) ? "world" : "own");

/** Two starts of one recording so close together that they are one hollow sound, how many begin at once, and how alike and how even sounds follow each other. */
export interface Habit { twins: Said[][]; /** Most starts within 30 ms that can be told apart from silence, and when. */ pile: { n: number; at: number; of: string[] }; /** Of all sounds with several takes, the share that repeats the take before it, and that is the same to a half percent of speed as well. */ again: number; parrot: number; /** Rows of eight and more in which every pause is as long as the one before it to three thousandths of a second. */ even: { what: string; from: number; n: number; pause: number }[] }
/** Quieter than this under a full sound of your own, two copies are not told apart. */
const TOLD = 0.05;
export function habits(said: readonly Said[]): Habit {
  const list = said.filter((s) => s.ok && !/^(i|bed|hall)\./.test(s.id)).sort((a, b) => a.when - b.when), twins: Said[][] = []; let pile = { n: 0, at: 0, of: [] as string[] }, again = 0, parrot = 0, taken = 0;
  const last = new Map<string, Said>(), flows = new Map<string, { t: number; pause: number; n: number; from: number }>(), even: Habit["even"] = [];
  list.forEach((s, i) => {
    const near: Said[] = []; for (let k = i; k >= 0 && s.when - list[k].when < 0.03; k--) if (list[k].gain > TOLD) near.push(list[k]);
    if (near.length > pile.n) pile = { n: near.length, at: s.when, of: near.map((x) => `${whose(x)} ${x.id}`) };
    for (const x of near) if (x !== s && x.id === s.id && s.when - x.when < 0.015 && s.gain > TOLD) twins.push([x, s]);
    const what = `${whose(s)} ${bare(s.id)}`, before = last.get(what); last.set(what, s);
    if (before && bare(s.id) !== s.id) { taken++; if (before.id === s.id) { again++; if (Math.abs(before.speed / s.speed - 1) < 0.005) parrot++; } }
    const f = flows.get(what); if (!f) { flows.set(what, { t: s.when, pause: 0, n: 0, from: s.when }); return; }
    const pause = s.when - f.t, same = pause < 2 && Math.abs(pause - f.pause) < 0.003; if (!same && f.n >= 8) even.push({ what, from: f.from, n: f.n, pause: f.pause });
    f.n = same ? f.n + 1 : 1; if (!same) f.from = f.t; f.pause = pause; f.t = s.when;
  });
  return { twins, pile, again: again / Math.max(1, taken), parrot: parrot / Math.max(1, taken), even };
}
/** Stretches of a chapter without a single sound that is louder than a whisper, longer than `least` seconds. */
export function hushes(said: readonly Said[], from: number, to: number, least = 6): { from: number; secs: number }[] {
  const at = [from, ...said.filter((s) => s.ok && s.when >= from && s.when < to && s.gain > TOLD).map((s) => s.when).sort((a, b) => a - b), to]; return at.slice(1).map((t, i) => ({ from: at[i], secs: t - at[i] })).filter((g) => g.secs > least);
}
/** The hour as a table to read. */
export async function report(names: readonly string[], seed: number): Promise<string> {
  const chapters = HOUR.filter((c) => !names.length || names.includes(c.name)); if (!chapters.length) throw new Error(`no such chapter, there are: ${HOUR.map((c) => c.name).join(", ")}`);
  const h = await fake(() => hour(chapters, seed)), out: string[] = [`${"".padEnd(18)} sounds a second   LUFS, loudest 0.4 s      most   most at  twins of   take comes  longest`, `${"".padEnd(18)} you   friends     you      friends        voices  once     one kind   back at once  stillness`];
  for (const p of h.parts) {
    const b = habits(h.said.filter((s) => s.when >= p.from && s.when < p.to)), same = b.twins.filter(([x, y]) => whose(x) === whose(y)).length, still = Math.max(0, ...hushes(h.said, p.from, p.to, 0).map((g) => g.secs)), l = p.levels, two = (v: { all: number; moment: number }) => `${v.all.toFixed(1)} ${v.moment.toFixed(1)}`.padStart(12);
    out.push(`${p.name.padEnd(18)} ${p.own.toFixed(1).padStart(4)} ${p.friends.toFixed(1).padStart(8)}  ${two(l.own)} ${two(l.friends)} ${String(p.busy).padStart(6)} ${String(b.pile.n).padStart(6)} ${String(same).padStart(9)} ${(b.again * 100).toFixed(1).padStart(10)} % ${still.toFixed(1).padStart(9)} s`);
    for (const e of b.even) out.push(`    like a machine: ${e.what}, ${e.n} times every ${e.pause.toFixed(2)} s from ${(e.from - p.from).toFixed(1)} s`);
  }
  out.push("", "told, and heard of it:"); for (const [k, a] of Object.entries(h.asked).sort()) out.push(`  ${k.padEnd(20)} ${String(a.n).padStart(7)} ${String(a.heard).padStart(7)}  ${((a.heard / a.n) * 100).toFixed(0).padStart(3)} %`);
  out.push("", `turned away: ${Object.entries(h.refused).map(([k, n]) => `${k} ${n}`).join(", ") || "nothing"}`, `never heard in it: ${h.never.join(" ")}`); return out.join("\n");
}
/** Without a browser the clips are plain numbers. */
async function fake<T>(run: () => Promise<T>): Promise<T> {
  const { FakeBuffer, QuickWorker } = await import("./fake"), g = globalThis as Record<string, unknown>, was = { AudioBuffer: g.AudioBuffer, Worker: g.Worker }; Object.assign(g, { AudioBuffer: FakeBuffer, Worker: QuickWorker });
  try { return await run(); } finally { Object.assign(g, was); }
}
