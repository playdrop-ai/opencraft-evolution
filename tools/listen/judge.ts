/** Half an hour of play through the ear of hearing.ts, in tables. What is asked: does everything that matters come through, and does nothing jump out? */
import { at, margin, moment, phon, sum, type Heard, type Speaker } from "./hearing";

const STEMS = ["hands", "voices", "ambience", "music"] as const, ON = ["phone", "headphones"] as const;
type Stem = (typeof STEMS)[number];
export interface Part { name: string; seconds: number; log: [t: number, id: string, gain: number][]; rows: Record<Speaker, Record<Stem, Heard>> }
/** One sound that was played: how far it stood out of the rest, dB, how many sone it added, and how sharp it was. */
export interface Said { t: number; id: string; gain: number; out: number; adds: number; sharp: number }
/** What is kept of a part: small enough for a file, so the half hour can be heard in pieces. */
export interface Digest { name: string; seconds: number; on: Record<Speaker, { /** Loudness of each alone, sone */ alone: Record<Stem, number[]>; all: number[]; sharp: number[]; /** How far music and air stand out of the rest, dB, while they play */ music: number[]; air: number[]; said: Said[] }> }

export const stemOf = (id: string): Stem => (id.startsWith("c.") ? "voices" : id.startsWith("l.") ? "ambience" : "hands");
const group = (id: string) => id.replace(/\.\d+$/, "").replace(/idle2$/, "idle"), r2 = (v: number) => Math.round(v * 100) / 100, n1 = (v: number, w = 6) => v.toFixed(1).padStart(w);
/** Seconds in which a sound shows what it is. Voices swell, and what swells is loudest near its end. */
const span = (id: string) => (/^(waylamp|storm|dawn|ring|well|gust|c\.dimming)/.test(id) ? 3 : id.startsWith("c.") ? 1.9 : 0.5);

/** What each sound did while it was at its loudest. */
function said(p: Part, on: Speaker): Said[] {
  const r = p.rows[on], { hop } = r.hands, n = r.hands.rows.length;
  return p.log.map(([t, id, gain]) => {
    const mine = stemOf(id), rest = STEMS.filter((s) => s !== mine), from = Math.max(0, Math.floor(t / hop)); let out = -99, adds = 0, sharp = 0;
    // A sound of the land shares its stem with the wind, so only the moment before it can tell what it adds.
    const before = mine === "ambience" ? [r.ambience.rows[Math.max(0, from - 2)]] : [];
    for (let i = from; i < Math.min(n, from + span(id) / hop); i++) {
      const own = r[mine].rows[i], others = [...rest.map((s) => r[s].rows[i]), ...before], more = moment(sum([own, ...others.slice(0, 3)])).loud - moment(sum(others)).loud;
      out = Math.max(out, margin(own, others, on)); if (more > adds) { adds = more; sharp = moment(own).sharp; }
    }
    return { t: r2(t), id, gain: r2(gain), out: r2(out), adds: r2(adds), sharp: r2(sharp) };
  });
}
export function digest(p: Part): Digest {
  const one = (on: Speaker) => {
    const r = p.rows[on], alone = Object.fromEntries(STEMS.map((s) => [s, r[s].rows.map((x) => r2(moment(x).loud))])) as Record<Stem, number[]>, all: number[] = [], sharp: number[] = [], music: number[] = [], air: number[] = [];
    for (let i = 0; i < r.hands.rows.length; i++) {
      const rows = STEMS.map((s) => r[s].rows[i]), m = moment(sum(rows)); all.push(r2(m.loud)); if (m.loud > 0.5) sharp.push(r2(m.sharp));
      if (alone.music[i] > 0.1) music.push(r2(margin(rows[3], rows.slice(0, 3), on))); if (alone.ambience[i] > 0.1) air.push(r2(margin(rows[2], [rows[0], rows[1], rows[3]], on)));
    }
    return { alone, all, sharp, music, air, said: said(p, on) };
  };
  return { name: p.name, seconds: p.seconds, on: { phone: one("phone"), headphones: one("headphones") } };
}
const sorted = (v: readonly number[]) => [...v].sort((a, b) => a - b), mid = (v: readonly number[], share = 0.5) => (v.length ? at(sorted(v), share) : 0), under = (v: readonly number[]) => `${Math.round((100 * v.filter((x) => x < 0).length) / Math.max(1, v.length))}%`.padStart(4);
export function judge(parts: readonly Digest[]): string {
  const lines: string[] = [];
  for (const on of ON) {
    const row = (name: string, seconds: number, d: readonly Digest["on"][Speaker][]) => {
      const cat = (f: (x: Digest["on"][Speaker]) => number[]) => d.flatMap(f), all = cat((x) => x.all), sharp = cat((x) => x.sharp), music = cat((x) => x.music), air = cat((x) => x.air);
      lines.push(`${name.padEnd(11)} ${n1(seconds, 6)} ${STEMS.map((s) => { const v = cat((x) => x.alone[s]); return `${n1(phon(mid(v)))} /${n1(phon(mid(v, 0.95)))}`; }).join("  ")}  ${[0.05, 0.5, 0.95, 0.999].map((q) => n1(mid(all, q), 5)).join(" ")}  ${n1(mid(music))} ${under(music)}  ${n1(mid(air))} ${under(air)}  ${mid(sharp).toFixed(2)} ${mid(sharp, 0.95).toFixed(2)}`);
    };
    lines.push("", `== ${on} ==`, "Each alone, phon: half of the time / one second in twenty. All together, sone: quietest twentieth, middle, loudest twentieth, loudest thousandth.", "Music and air: how far they stand out of all the rest, dB, and how often they are covered. Sharpness, acum: middle, highest twentieth.",
      `${"part".padEnd(11)}    sec          hands          voices        ambience           music       all together, sone       music          air      sharp`);
    for (const p of parts) row(p.name, p.seconds, [p.on[on]]);
    row("all", parts.reduce((a, p) => a + p.seconds, 0), parts.map((p) => p.on[on]));
    const groups = new Map<string, Said[]>(); for (const s of parts.flatMap((p) => p.on[on].said)) groups.set(group(s.id), [...(groups.get(group(s.id)) ?? []), s]);
    lines.push("", `${"sound".padEnd(22)} times  gain  stands out: middle, least  covered  adds sone: middle, most  sharp`, ...[...groups].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([g, v]) => `${g.padEnd(22)} ${String(v.length).padStart(5)}  ${mid(v.map((x) => x.gain)).toFixed(2)}         ${n1(mid(v.map((x) => x.out)))} ${n1(Math.min(...v.map((x) => x.out)))}     ${under(v.map((x) => x.out))}          ${n1(mid(v.map((x) => x.adds)))} ${n1(Math.max(...v.map((x) => x.adds)))}      ${mid(v.map((x) => x.sharp)).toFixed(2)}`));
  }
  return lines.join("\n");
}
