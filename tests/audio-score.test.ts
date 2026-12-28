import { describe, expect, it, vi } from "vitest";
import { DOOR, GREETING, MOODS, MOTIFS, PLANS, Programme, chord, compose, lead, pitch, type Note, type Piece } from "../src/audio/score";
import { evening } from "../tools/listen/session";

/** These tests count what is done: steps, clips, notes, drops. The machine may be as busy as it likes, so the clock gets no say. */
vi.setConfig({ testTimeout: 600_000 });
const SHARED = new Set([9, 11, 1, 2, 4, 6, 8]);        // A B C# D E F# G#
const total = (n: Note) => n.at + (n.hold ?? 1.2);

describe("harmony", () => {
  it("uses the same seven notes in every mood, and G for G# only in the storm", () => {
    for (const p of PLANS) for (const seed of [1, 2, 3]) {
      const kinds = new Set(compose(p, 0, seed).notes.filter((n) => n.inst !== "drum").map((n) => n.note % 12));
      if (p.bare) { expect(kinds.has(8), p.name).toBe(false); expect(kinds.has(7), p.name).toBe(true); kinds.delete(7); }
      for (const k of kinds) expect(SHARED.has(k), `${p.name} ${k}`).toBe(true);
    }
  });
  it("gives each mood its own home", () => {
    const home = (mood: string) => [...new Set(PLANS.filter((p) => p.mood === mood).map((p) => p.end))].join();
    expect(new Set(["title", "dusk", "night", "underground", "waylamp"].map(home)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(PLANS.filter((p) => p.mood === "day").map((p) => p.end)).size).toBe(5);
  });
  it("moves the upper voices as little as it can", () => {
    for (const p of PLANS) {
      const { chords } = compose(p, 0, 7); let moved = 0, leaps = 0, steps = 0;
      for (let i = 1; i < chords.length; i++) chords[i].upper.forEach((n, x) => { const d = Math.abs(n - chords[i - 1].upper[x]); moved += d; steps++; if (d > 7) leaps++; });
      expect(moved / steps, p.name).toBeLessThan(2.6); expect(leaps, p.name).toBeLessThanOrEqual(1);
      for (const c of chords) { expect(new Set(c.upper).size).toBe(3); for (const n of c.upper) expect(chord(c.name).tones.map((t) => pitch(t, p.bare) % 12), `${p.name} ${c.name}`).toContain(n % 12); }
    }
    expect(lead([57, 61, 64], chord("A"), 61)).toEqual([57, 61, 64]);
  });
});

describe("form", () => {
  it("states, varies and returns to its motif, with a breath in between", () => {
    for (const p of PLANS.filter((x) => !x.bare && !x.cue && x.mood !== "waylamp")) {
      const piece = compose(p, 0, 4), names = piece.sections.map((s) => s.name).join(""); expect(names, p.name).toContain(".");
      expect(new Set(names).size, p.name).toBeGreaterThan(4);
      // Where the breath is, nothing starts for at least four seconds.
      for (const [i, s] of piece.sections.entries()) if (s.name === ".") { const end = piece.sections[i + 1].at; expect(end - s.at).toBeGreaterThan(4); expect(piece.notes.filter((n) => n.at > s.at + 0.8 && n.at < end - 0.2 && !p.echo).length, p.name).toBe(0); }
    }
    expect(Object.keys(MOTIFS).length).toBeGreaterThan(6);
  });
  it("never keeps time like a machine", () => {
    for (const p of PLANS.filter((x) => !x.bare)) {
      const starts = compose(p, 0, 2).notes.filter((n) => n.inst === p.weave && !n.hold).map((n) => n.at), gaps = new Set(starts.slice(1).map((t, i) => Math.round((t - starts[i]) * 1000)));
      if (starts.length > 30) expect(gaps.size / (starts.length - 1), p.name).toBeGreaterThan(0.6);
    }
  });
  it("writes the same piece from the same seed and another one from another", () => { const a = compose(PLANS[1], 0, 3); expect(compose(PLANS[1], 0, 3)).toEqual(a); expect(compose(PLANS[1], 0, 4).notes).not.toEqual(a.notes); });
  it("keeps the number of notes that sound together small", () => {
    for (const p of PLANS) { const { notes, ends } = compose(p, 0, 5); let most = 0; for (let t = 0; t < ends; t += 0.5) most = Math.max(most, notes.filter((n) => n.at <= t && total(n) > t).length); expect(most, p.name).toBeLessThan(20); }
  });
});

describe("a storm", () => {
  const storms = PLANS.filter((p) => p.mood === "storm"), seeds = [1, 2, 3, 4, 5, 6], tune = (n: Note) => n.inst !== "pad" && n.inst !== "hum", low = (n: Note) => n.inst === "drum" && n.note === 0;
  const within = (p: Piece, kind: string) => { const i = p.sections.findIndex((s) => s.name === kind), from = p.sections[i].at, to = p.sections[i + 1]?.at ?? p.ends; return { from, to, notes: p.notes.filter((n) => n.at >= from - 0.02 && n.at < to - 0.02), chords: p.chords.filter((c) => c.at >= from - 0.02 && c.at < to - 0.02) }; };
  const alike = <T,>(a: Set<T>, b: Set<T>) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n / Math.min(a.size, b.size); }, mean = (v: number[]) => v.reduce((a, x) => a + x, 0) / v.length;
  it("puts a low stroke on the first and sixth of ten beats, whatever else happens", () => {
    for (const p of storms) for (const seed of seeds) { const piece = compose(p, 0, seed), at = piece.notes.filter(low).map((n) => n.at); expect(at.length).toBe(piece.chords.length * 2); at.forEach((t, i) => expect(Math.abs(t - i * 5 * p.beat), `${p.name} ${seed}`).toBeLessThan(0.02)); }
  });
  it("walks in the bass instead of standing on one note", () => {
    for (const p of storms) for (const seed of seeds) { const bass = compose(p, 0, seed).notes.filter((n) => n.inst === "pad" && n.note < 57 && (n.release ?? 0) < 1.5).map((n) => n.note); expect(new Set(bass).size, p.name).toBeGreaterThan(5); expect(bass.slice(1).filter((n, i) => n !== bass[i]).length / (bass.length - 1), p.name).toBeGreaterThan(0.6); }
  });
  it("clears in the middle: a tune, long notes and hardly a drum", () => {
    for (const p of storms) for (const seed of seeds) {
      const piece = compose(p, 0, seed), m = within(piece, "m"), t = within(piece, "t"), rate = (w: typeof m, f: (n: Note) => boolean) => w.notes.filter(f).length / (w.to - w.from);
      expect(m.from, p.name).toBeGreaterThan(20); expect(m.from).toBeLessThan(75); expect(rate(m, (n) => n.inst === "thread"), p.name).toBeLessThan(rate(t, (n) => n.inst === "thread") * 0.4); expect(rate(m, tune)).toBeLessThan(rate(t, tune) * 0.7);
      expect(m.notes.filter((n) => n.inst === "pipe" && n.hold).length, p.name).toBeGreaterThan(3); expect(Math.max(...m.notes.filter(low).map((n) => n.loud))).toBeLessThan(Math.max(...t.notes.filter(low).map((n) => n.loud)) * 0.6);
    }
  });
  it("climbs at the end: bass, line and strokes", () => {
    for (const p of storms) for (const seed of seeds) {
      const piece = compose(p, 0, seed), a = within(piece, "r"), b = within(piece, "R"), notes = [...a.notes, ...b.notes], line = notes.filter((n) => n.inst === "pipe").map((n) => n.note), bass = [...a.chords, ...b.chords].map((c) => notes.find((n) => n.inst === "pad" && Math.abs(n.at - c.at - 0.01) < 0.005 && n.note < 57)!.note);
      expect(piece.sections.at(-1)!.name).toBe("R"); expect(line.length).toBe(16); for (let i = 1; i < line.length; i++) expect(line[i], `${p.name} ${seed}`).toBeGreaterThan(line[i - 1]); for (let i = 1; i < bass.length; i++) expect(bass[i], `${p.name} ${seed} bass ${bass}`).toBeGreaterThan(bass[i - 1]);
      expect(b.notes.filter((n) => n.inst === "drum").length).toBeGreaterThan(a.notes.filter((n) => n.inst === "drum").length);
    }
  });
  it("does not say the same four bars later, nor from another seed", () => {
    for (const p of storms) {
      const pieces = seeds.map((s) => compose(p, 0, s)), later: number[] = [], other: number[] = [];
      for (const x of pieces) { const bars = x.chords.map((c, i) => { const end = x.chords[i + 1]?.at ?? x.ends; return new Set(x.notes.filter((n) => tune(n) && n.at >= c.at - 0.03 && n.at < end - 0.03).map((n) => `${n.note} ${Math.round(((n.at - c.at) / (end - c.at)) * 16)}`)); }); for (let i = 0; i + 4 < bars.length; i++) if (bars[i].size > 4 && bars[i + 4].size > 4) later.push(alike(bars[i], bars[i + 4])); }
      const all = pieces.map((x) => new Set(x.notes.filter((n) => tune(n) && n.inst !== "drum").map((n) => { let k = 0; while (x.chords[k + 1]?.at <= n.at + 0.03) k++; return `${n.note} ${k} ${Math.round(2 * (n.at - x.chords[k].at))}`; }))); for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) other.push(alike(all[i], all[j]));
      expect(mean(later), p.name).toBeLessThan(0.45); expect(mean(other), p.name).toBeLessThan(0.45);
    }
  });
  it("goes over to the climb at the next chord when one flame is missing, once, and loses no note that was promised", () => {
    const p = new Programme(4), out: Note[] = []; let t = 0; const run = (until: number, climb: boolean) => { for (; t < until; t += 0.1) out.push(...p.next(t, t + 0.35, "storm", "plains", { climb }).notes); };
    run(20, false); const before = p.piece!, sections = before.sections.length; run(21, true); const now = p.piece!; expect(now).not.toBe(before); const turn = now.sections.find((s) => s.name === "r")!.at; expect(turn).toBeGreaterThan(20.3); expect(turn).toBeLessThan(26.5); expect(now.sections.map((s) => s.name).join("").endsWith("rR")).toBe(true); expect(sections).toBeGreaterThan(5);
    const kept = before.notes.filter((n) => n.at < turn - 0.06); expect(now.notes.slice(0, kept.length)).toEqual(kept); run(turn + 6, true); expect(p.piece).toBe(now); expect(p.section).toMatch(/ r$/);
    run(now.ends + 8, true); expect(p.piece).not.toBe(now); for (let i = 1; i < out.length; i++) expect(out[i].at).toBeGreaterThanOrEqual(out[i - 1].at - 0.4);
  });
});

describe("cues", () => {
  it("opens a film: strokes on five half seconds, wide at two, a bright chord at four that leads into D", () => {
    const p = PLANS.find((x) => x.name === "first light")!;
    for (const seed of [1, 2, 9]) {
      const x = compose(p, 0, seed), starts = (t: number) => x.notes.filter((n) => Math.abs(n.at - t) < 0.2);
      expect(x.chords.map((c) => c.at)).toEqual([0, 2, 4]); expect(x.ends).toBe(5); expect(x.notes.filter((n) => n.inst === "drum" && n.note === 0).map((n) => n.at)).toEqual([0, 0.5, 1, 1.5, 2]);
      const strokes = x.notes.filter((n) => n.inst === "drum" && n.note === 0).map((n) => n.loud); for (let i = 1; i < 5; i++) expect(strokes[i]).toBeGreaterThan(strokes[i - 1]);
      const span = (t: number) => { const v = starts(t).filter((n) => n.inst !== "drum").map((n) => n.note); return Math.max(...v) - Math.min(...v); }; expect(span(2)).toBeGreaterThan(24); expect(x.chords[2].name).toBe("A9"); expect(Math.max(...starts(4).map((n) => n.note))).toBeGreaterThan(88);
      // What it leads to is a fifth below, and nothing it plays is foreign to that.
      expect(compose(PLANS.find((q) => q.name === "terraces")!, 0, 3).chords[0].name).toBe("D7"); for (const n of x.notes) if (n.inst !== "drum") expect(SHARED.has(n.note % 12)).toBe(true);
    }
  });
  it("is placed by hand only", () => { for (const seed of [1, 2, 3]) for (const name of evening(3, seed).pieces) expect(PLANS.find((p) => p.name === name)!.name).not.toBe("first light"); for (const m of MOODS) expect(PLANS.some((p) => p.mood === m && !p.cue), m).toBe(true); });
  it("greets a cave with a short phrase, then rests, and not again for ten minutes", () => {
    const p = new Programme(3); let t = 0; const phrases: { at: number; place: number }[] = []; let last: unknown = null;
    const run = (until: number, mood: Parameters<Programme["next"]>[2], x: number) => { const out: Note[] = []; for (; t < until; t += 0.1) { out.push(...p.next(t, t + 0.35, mood, "plains", { place: { x, z: 0 } }).notes); if (p.piece !== last) { last = p.piece; if (p.piece?.plan === DOOR) phrases.push({ at: t, place: x }); } } return out; };
    run(40, "day", 0); const enter = t, first = run(t + 14, "underground", 0); expect(phrases.length).toBe(1);
    const begins = Math.min(...first.filter((n) => n.at > enter + 2).map((n) => n.at)); expect(begins - enter).toBeLessThan(6); const end = Math.max(...first.map((n) => n.at)); expect(end - begins).toBeLessThan(11);
    // The usual rest of 25 to 65 s, then a real piece.
    const rest = run(t + 80, "underground", 0).filter((n) => n.at > end + 0.5); expect(rest[0].at - end).toBeGreaterThan(20); expect(rest[0].at - end).toBeLessThan(72);
    // Out and in again, also by a back door eighty blocks on: the same cave.
    for (let x = 0; x <= 80; x += 10) run(t + 3, "underground", x); run(t + 40, "day", 80); run(t + 40, "underground", 84); run(t + 40, "day", 0); run(t + 40, "underground", 4); expect(phrases.length).toBe(1);
    // Another cave greets at once. The first greets again when its ten minutes are over.
    run(t + 40, "day", 300); run(t + 30, "underground", 300); expect(phrases.map((x) => x.place)).toEqual([0, 300]); run(enter + GREETING.again + 60, "day", 0); run(t + 30, "underground", 0); expect(phrases.map((x) => x.place)).toEqual([0, 300, 0]);
  });
});

describe("an evening", () => {
  it("is quiet about half of the time and never repeats a piece at once", () => {
    for (const seed of [5, 9, 12]) {
      const e = evening(2, seed); expect(e.share).toBeGreaterThan(0.4); expect(e.share).toBeLessThan(0.68); expect(e.repeats).toBe(0); expect(e.longestQuiet).toBeGreaterThan(120); expect(e.longestQuiet).toBeLessThan(420); expect(e.longestMusic).toBeLessThan(600);
      expect(new Set(e.pieces).size).toBeGreaterThan(8);
      for (const m of ["day", "night", "underground"]) if (e.byMood[m] && e.byMood[m].seconds > 1200) expect(e.byMood[m].music / e.byMood[m].seconds, `${m} ${seed}`).toBeLessThan(0.65);
    }
  });
  it("fades from one mood to the next, waits, and does not flip at a cave mouth", () => {
    const p = new Programme(3); let fades = 0, t = 0; const run = (until: number, mood: Parameters<Programme["next"]>[2]) => { const out: Note[] = []; for (; t < until; t += 0.1) { const r = p.next(t, t + 0.35, mood, "plains"); if (r.fade) fades++; out.push(...r.notes); } return out; };
    expect(run(60, "day").length).toBeGreaterThan(10); for (let i = 0; i < 10; i++) { run(t + 2, "underground"); run(t + 2, "day"); } expect(fades).toBe(0); expect(p.mood).toBe("day");
    const at = t, after = run(t + 120, "underground"); expect(fades).toBe(1); expect(p.mood).toBe("underground"); expect(after.filter((n) => n.at > at + 6 && n.at < at + 28).length).toBe(0); expect(after.length).toBeGreaterThan(5);
    const storm = t; expect(run(t + 6, "storm").some((n) => n.at < storm + 3)).toBe(true); expect(p.mood).toBe("storm");
  });
});
