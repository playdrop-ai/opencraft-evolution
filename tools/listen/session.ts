/** Runs the programme of the score through hours of ordinary days, without sound: how much music, how much quiet, how much repeats. */
import { DOOR, Programme, pickMood, type Mood, type Note } from "../../src/audio/score";
import { dice } from "../../src/audio/synth";
import { DAY_TICKS, TICK_HZ } from "../../src/contract";

const DAY = DAY_TICKS / TICK_HZ;
export interface Evening { hours: number; share: number; byMood: Record<string, { seconds: number; music: number }>; pieces: string[]; changes: number; longestQuiet: number; longestMusic: number; repeats: number; busiest: number; caves: number; greetings: number }
export function evening(hours: number, seed: number): Evening {
  const p = new Programme(seed), r = dice(seed + 99), end = hours * 3600, dt = 0.1, byMood: Evening["byMood"] = {}, pieces: string[] = []; let changes = 0, mood = "", sounding = 0, quiet = 0, music = 0, longestQuiet = 0, longestMusic = 0, share = 0, lamp = -1e9, region = "plains", below = false, until = 200, storm = -1e9, last: unknown = null, holds: number[] = [], busiest = 0, caves = 0, greetings = 0;
  // Eight caves around a home, and a walk of their own dice, so the weather and the days stay the same as without them.
  const walk = dice(seed + 7), place = { x: 0, z: 0 };
  const homes = ["plains", "forest", "desert", "swamp", "snowy_peaks"];
  for (let t = 0; t < end; t += dt) {
    // Every few minutes somewhere else; a third of the time below ground; a storm and a lamp about every forty minutes.
    if (t > until) { until = t + 120 + r() * 300; region = homes[Math.floor(r() * 5)]; below = r() < 0.33; const n = Math.floor(walk() * 8); if (below) caves++; place.x = below ? (n + 1) * 200 : 0; }
    place.z = below ? 25 * Math.sin(t / 40) : 0;
    if (r() < dt / 2400) storm = t; const inStorm = t - storm < 110 && t > 60; if (inStorm && t + dt - storm >= 110) lamp = t;
    const want = pickMood({ dayPhase: (t / DAY + 0.05) % 1, region, hush: 0, title: t < 8, storm: inStorm, below }, t - lamp), { notes, fade } = p.next(t, t + 0.35, want, region, { place });
    if (fade) { holds = holds.map((h) => Math.min(h, t + fade)); sounding = Math.min(sounding, t + fade); }
    for (const n of notes as Note[]) { const over = n.at + (n.hold ?? 1.5) + (n.release ?? 0.4); holds.push(over); sounding = Math.max(sounding, over); }
    holds = holds.filter((h) => h > t); busiest = Math.max(busiest, holds.length);
    if (p.mood !== mood) { mood = p.mood!; changes++; } if (p.piece && p.piece !== last) { last = p.piece; if (p.piece.plan === DOOR) greetings++; else pieces.push(p.piece.plan.name); }
    const m = (byMood[mood as Mood] ??= { seconds: 0, music: 0 }); m.seconds += dt;
    // The short breaths inside a piece belong to the piece.
    if (sounding > t) { share += dt; m.music += dt; music += dt; if (quiet > 12) music = dt; quiet = 0; longestMusic = Math.max(longestMusic, music); } else { quiet += dt; music += quiet > 12 ? 0 : dt; longestQuiet = Math.max(longestQuiet, quiet); }
  }
  let repeats = 0; for (let i = 1; i < pieces.length; i++) if (pieces[i] === pieces[i - 1]) repeats++;
  return { hours, share: share / end, byMood, pieces, changes, longestQuiet, longestMusic, repeats, busiest, caves, greetings };
}
export function session(hours: number, seed: number): string {
  const e = evening(hours, seed);
  return [`${hours} hours: music sounds ${(e.share * 100).toFixed(0)} % of the time, ${e.pieces.length} pieces, ${e.changes} changes of mood, the same piece twice in a row ${e.repeats} times`,
    `longest quiet ${e.longestQuiet.toFixed(0)} s, longest music without 12 s of quiet ${e.longestMusic.toFixed(0)} s, most notes at once ${e.busiest}, ${e.greetings} greetings on ${e.caves} ways underground`,
    ...Object.entries(e.byMood).map(([m, v]) => `  ${m.padEnd(12)} ${(v.seconds / 60).toFixed(1).padStart(5)} min, music ${((v.music / v.seconds) * 100).toFixed(0).padStart(3)} %`), e.pieces.join(", ")].join("\n");
}
