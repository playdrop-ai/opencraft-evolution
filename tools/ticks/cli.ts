/** Plays the scenes of scenes.ts and tells which step was the longest. run.mjs bundles it twice: plain, and with a clock in every rule. */
import { SCENES, type Stage } from "./scenes";

/** Everything a rule can ask the land. One question is one unit of work, whatever the machine. */
const ASKS = ["get", "light", "isLoaded", "top", "boxesAt", "raycast", "setBlock"] as const;
interface Part { ms: number; asks: number; calls: number }
interface Round { ms: Float64Array; asks: Int32Array; load: number; parts: Map<number, Map<string, Part>>; notes: string[] }

export function round(name: string, seed: number, room: boolean, watch: ReadonlySet<number> | null): Round {
  const scene = SCENES[name], t0 = performance.now(), stage: Stage = scene.open(seed, room), ms: number[] = [], asks: number[] = [], notes: string[] = [];
  let load = performance.now() - t0, asked = 0;
  const parts: Round["parts"] = new Map(), clock = globalThis as { tickClock?: { enter(n: string): void; leave(): void } | null };
  if (watch) for (const k of ASKS) {
    const world = stage.sim.world as unknown as Record<string, (...a: number[]) => unknown>, own = world[k].bind(world);
    world[k] = (...a: number[]) => { asked++; return own(...a); };
  }
  for (let i = 0; i < scene.ticks; i++) {
    const t1 = performance.now();
    stage.before?.(i);
    load += performance.now() - t1;
    if (watch?.has(i)) {
      const mine = new Map<string, Part>(), open: { n: string; at: number; from: number }[] = [];
      parts.set(i, mine);
      clock.tickClock = {
        enter: (n) => { open.push({ n, at: performance.now(), from: asked }); },
        leave: () => {
          const o = open.pop()!, p = mine.get(o.n) ?? { ms: 0, asks: 0, calls: 0 };
          p.calls++; if (!open.some((k) => k.n === o.n)) { p.ms += performance.now() - o.at; p.asks += asked - o.from; }
          mine.set(o.n, p);
        },
      };
    }
    asked = 0;
    const t2 = performance.now();
    stage.step(i);
    ms.push(performance.now() - t2); asks.push(asked);
    clock.tickClock = null;
    stage.sim.drain(); stage.sim.drainCues();
  }
  if (stage.note) notes.push(stage.note());
  return { ms: Float64Array.from(ms), asks: Int32Array.from(asks), load, parts, notes };
}

type Clocked = { round: typeof round };
const worst = (list: ArrayLike<number>, n: number): number[] => Array.from(list, (_, i) => i).sort((a, b) => list[b] - list[a]).slice(0, n);
const num = (v: number, d = 2) => v.toFixed(d).padStart(8);

/** One round in a process that has never played: the times of its steps. */
export const alone = (name: string, seed: number, room: boolean): number[] => Array.from(round(name, seed, room, null).ms, (v) => Math.round(v * 1000) / 1000);
const least = (rounds: readonly ArrayLike<number>[]): number[] => Array.from(rounds[0] ?? [], (_, i) => Math.min(...rounds.map((r) => r[i])));

export async function main(names: string[], flags: Record<string, string>, clocked: Clocked, child: (name: string, seed: number) => Promise<number[]>): Promise<void> {
  const seeds = (flags.seeds ?? "42,7").split(",").map(Number), rounds = Number(flags.rounds ?? 4), top = Number(flags.top ?? 1), room = !!flags.room, cold = Number(flags.cold ?? 4);
  for (const n of names) if (!SCENES[n]) throw new Error(`no scene "${n}". There are: ${Object.keys(SCENES).join(", ")}`);
  console.log("scene        seed   longest ms   median       cold   questions   land ms");
  for (const name of names.length ? names : Object.keys(SCENES)) for (const seed of seeds) {
    const all = Array.from({ length: rounds }, () => round(name, seed, room, null)), best = least(all.map((r) => r.ms));
    const peaks = worst(best, top), sorted = [...best].sort((a, b) => a - b);
    const lone: number[][] = [];
    for (let i = 0; i < cold; i++) lone.push(await child(name, seed));
    const colds = least(lone), slow = worst(colds, 1)[0];
    const quiet = round(name, seed, room, new Set()), most = worst(quiet.asks, 1)[0], told = clocked.round(name, seed, room, new Set([...peaks, most, ...(cold ? [slow] : [])]));
    console.log(`${name.padEnd(12)} ${String(seed).padEnd(4)} ${num(best[peaks[0]])} ${num(sorted[sorted.length >> 1], 3)}   ${cold ? num(colds[slow]) : "       -"}   ${String(quiet.asks[most]).padStart(8)}  ${num(all[1]?.load ?? all[0].load, 0)}   ${told.notes.join(" ")}`);
    for (const i of new Set([...peaks, ...(flags.top ? [most, ...(cold ? [slow] : [])] : [])])) {
      const p = [...told.parts.get(i)!].sort((a, b) => b[1].ms - a[1].ms || b[1].asks - a[1].asks).slice(0, 7);
      console.log(`   step ${i}: ${best[i].toFixed(2)} ms${cold ? ` (cold ${colds[i].toFixed(2)})` : ""}, ${quiet.asks[i]} questions. ${p.map(([n, v]) => `${n} ${v.ms.toFixed(2)}/${v.asks}${v.calls > 1 ? ` x${v.calls}` : ""}`).join(", ")}`);
    }
  }
}
