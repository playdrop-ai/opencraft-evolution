/**
 * The sound of a film, made from src/audio at the times of the pictures. Three stems are rendered in Chrome:
 *
 *   world   what is heard in the scene of each clip, from the log of its take, blended at the cuts
 *   music   pieces of the game's score, placed so that a chosen chord falls on a chosen frame
 *   cues    single sounds of the game, such as a stroke on a change of style
 *
 * They are added up here, brought to one loudness with a gentle limiter on the peaks (lib/limiter.mjs), and written with
 * exactly as many samples as the pictures last. A film asks for sound like this; everything has a default, and `at`,
 * `from` and `until` are frames of the film:
 *
 *   sound: {
 *     loudness: -14, peak: -1, seed: 5,                        LUFS and dBTP of the finished film
 *     limiter: { most: 6 },                                    decibels it may take off a peak; 0 turns it off
 *     levels: { master: 0.8, music: 0.6, effects: 0.8, ambience: 0.7 },   the player's sliders
 *     music: [{ plan: "terraces", seed: 3, chord: 4, at: 900, from: 0, until: 1260, in: 0, out: 1.5, gain: -2 }],
 *     cues: [{ at: 200, id: "ui.look", gain: 0 }],
 *           `strike: [2349]` adds a struck note on a frame where the pictures cut and the piece holds its breath, from the chord that sounds there
 *           `ring: 1.6` lets what was struck before `until` die away for so many seconds behind it, instead of a fade before it
 *           `skip: 1.2` leaves out the first seconds of a sound, such as the swell before a stroke that has to fall on the frame
 *           `wide: 0.4` with a `skip` makes its sides that much quieter and puts what lies below 300 Hz into the middle: a telephone plays both sides as one
 *     loop: 0.6,                                             for a film that begins again at once: what still rings at its end is heard over these first seconds
 *     blend: 0.25, in: 0, out: 0.6,                            seconds: at cuts, at the start, at the end
 *   }
 *
 * Without an `in` nothing that begins with its frame is faded: a stroke of the music or a cue on frame 0 comes from
 * silence by itself and has its whole force in its first milliseconds. Only the scene, which is already sounding when the
 * film begins, is let in over 5 ms, or it would click. Whoever writes an `in` gets that fade on everything.
 *
 * Bars can be taken out of a piece: end it with `ring` on the frame of a cut, and let the same piece go on from that very frame
 * with a later chord. `film sound <film> --only music,cues` renders these two stems alone, without a take, to listen to a join.
 *
 * A gain is a number of decibels, or a line of them: [[0, -6], [300, 0]]. A clip of the cut may say `ears: "Mira"` in a
 * shared shot (without it the player of its first picture), `sound: false` or `gain`.
 */
import { spawnSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { openBrowser } from "./browser.mjs";
import { ffmpeg } from "./ff.mjs";
import { master } from "./limiter.mjs";
import { REPO, freshSound } from "./print.mjs";
import { bodyOf, landFile } from "./record.mjs";
import { FPS } from "./shot.mjs";

const RATE = 48000, PER_FRAME = RATE / FPS;
export const DEFAULTS = { loudness: -14, peak: -1, seed: 5, limiter: {}, levels: {}, music: [], cues: [], blend: 0.25, out: 0.6, lead: 6, tail: 1 };
/** Seconds over which the scene is let in at the start of a film that asks for no fade. */
const SOFT = 0.005;
/** Packing sound for the finished file moves peaks a little, so the mix stays this much below the limit of the film. */
const MARGIN = 0.6;
/** The sliders as a new player finds them, see NORMAL in src/audio/director.ts. */
const LEVELS = { master: 0.8, music: 0.6, effects: 0.8, ambience: 0.7 };

const bundle = async (print, entry, file, platform) => {
  const { build } = await import("esbuild");
  await build({ absWorkingDir: print.root, ...(entry.endsWith(".js") ? { entryPoints: [entry] } : { stdin: { contents: entry, resolveDir: print.root, loader: "ts" } }), bundle: true, format: "esm", target: "es2022", platform, outfile: file, logLevel: "error", nodePaths: [join(REPO, "node_modules")] });
};
/** The score and the list of clips, for use in Node. Takes the sound of today into the print. */
export async function openSound(print) {
  const hash = await freshSound(print), file = join(print.scratch, `score-${hash}.mjs`);
  await bundle(print, 'export { compose, PLANS } from "./src/audio/score"; export { allIds } from "./src/audio/render";', file, "node");
  return { hash, ...(await import(pathToFileURL(file).href)) };
}

/** Decibels at a frame, from a number or a line of [frame, decibels]. */
const gainAt = (gain, frame) => {
  if (!Array.isArray(gain)) return gain ?? 0;
  const i = gain.findIndex(([f]) => f > frame);
  if (i <= 0) return i ? gain.at(-1)[1] : gain[0][1];
  const [a, x] = gain[i - 1], [b, y] = gain[i];
  return x + ((y - x) * (frame - a)) / (b - a);
};
/** Seconds by which a hand may strike before its chord, see `jitter` in src/audio/score.ts. Such a note belongs to the chord that follows it. */
const EARLY = 0.045;
/** What `strike` strikes: [instrument, which of the three upper voices, how much higher, loud, pan, soft]. */
const STROKE = [["thread", 0, 0, 0.8, -0.12, 0.2], ["thread", 2, 0, 0.7, 0.12, 0.2], ["glass", 1, 12, 0.5, 0, 0.3]];
/** Music as the film wants it: notes and chords of every piece on the clock of the film. Needs no browser. */
export function placeMusic(film, line, { compose, PLANS }) {
  return (film.sound?.music ?? []).map((m, i) => {
    const plan = PLANS.find((p) => p.name === m.plan);
    if (!plan) throw new Error(`Music ${i + 1}: there is no piece "${m.plan}". Pieces: ${PLANS.map((p) => p.name).join(", ")}`);
    const piece = compose(plan, 0, m.seed ?? 1), anchor = piece.chords[m.chord ?? 0];
    if (!anchor) throw new Error(`Music ${i + 1}: "${m.plan}" has ${piece.chords.length} chords, not number ${m.chord}`);
    const shift = (m.at ?? 0) / FPS - anchor.at, from = m.from ?? 0, until = m.until ?? line.frames, start = from / FPS, end = until / FPS, ring = m.ring ?? 0, fades = { in: m.in ?? 0, out: ring || (m.out ?? 1.5) }, notes = [];
    for (const n of piece.notes) {
      const at = n.at + shift, rest = n.hold === undefined ? 0 : at + n.hold - start;
      if (at >= (ring ? end - EARLY : end)) break;
      // Whatever is still held when the piece is left is let go there, so that two harmonies never stand on each other.
      if (at >= start - EARLY) notes.push({ ...n, at: Math.max(0, at - start), ...(ring && n.hold !== undefined ? { hold: Math.min(n.hold, Math.max(0.1, end - at)) } : {}) });
      // A held note that has begun before the music is let in goes on from there.
      else if (rest > 0.4) notes.push({ ...n, at: 0, hold: rest, attack: 0.2 });
    }
    // A thread and the glass an octave above it, on notes of the chord that sounds, so that no cut stands between two beats.
    for (const f of m.strike ?? []) {
      if (f < from || f >= until) throw new Error(`Music ${i + 1}: "${m.plan}" is asked for a stroke on ${f}, but it is heard from ${from} to ${until}`);
      const t = f / FPS - shift, { upper } = piece.chords.filter((c) => c.at <= t + EARLY).at(-1) ?? piece.chords[0], at = f / FPS - start, [low, middle, high] = upper;
      notes.push(...STROKE.map(([inst, voice, up, loud, pan, soft]) => ({ at, inst, note: [low, middle, high][voice] + up, loud, pan, soft })));
    }
    notes.sort((a, b) => a.at - b.at);
    const sectionAt = (t) => piece.sections.filter((s) => s.at <= t + 1e-6).at(-1)?.name;
    return { ...m, i, from, until, ring: Math.min(ring, Math.max(line.frames / FPS - end, film.sound?.loop ?? 0)), fades, notes, ends: piece.ends + shift, chords: piece.chords.map((c, k) => ({ k, name: c.name, frame: Math.round((c.at + shift) * FPS), section: sectionAt(c.at) })) };
  });
}

/** Loudness, 0 to 1, `t` seconds after a beginning and `left` seconds before an end. No fade means none, not a short one. */
export const fade = (t, left, { in: up = 0, out: down = 0 }) => Math.max(0, Math.min(1, up > 0 ? t / up : 1, down > 0 ? left / down : 1));
/** The fades at both ends of the film for one stem. */
export const edgesOf = (stem, { in: up, out }) => ({ in: up ?? (stem === "world" ? SOFT : 0), out });
/** What a fade at the start takes from a stroke: decibels in the first 10 ms, the part that says "now". */
export const swallowed = (seconds) => (seconds > 0 ? Math.min(0, 20 * Math.log10(Math.min(1, 0.01 / seconds) / Math.sqrt(3))) : 0);
/** Strokes that a fade in would swallow: music with a note, and cues, in the first 10 ms of a fade that somebody asked for. */
export function faded(film, music) {
  const up = film.sound?.in ?? 0, out = [];
  for (const m of music) for (const seconds of [m.fades.in, m.from === 0 ? up : 0]) if (seconds > 0.01 && m.notes[0]?.at < 0.01) out.push(`the first stroke of "${m.plan}" at frame ${m.from} loses ${-Math.round(swallowed(seconds))} dB to a fade of ${seconds} s`);
  for (const c of film.sound?.cues ?? []) if (up > 0.01 && c.at === 0) out.push(`the cue ${c.id} at frame 0 loses ${-Math.round(swallowed(up))} dB to a fade of ${up} s`);
  return out;
}

/** 32-bit float WAV from two channels. */
const wav = ([left, right]) => {
  const n = left.length, out = Buffer.alloc(44 + n * 8), data = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { data[i * 2] = left[i]; data[i * 2 + 1] = right[i]; }
  out.write("RIFF", 0); out.writeUInt32LE(36 + n * 8, 4); out.write("WAVEfmt ", 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(3, 20); out.writeUInt16LE(2, 22);
  out.writeUInt32LE(RATE, 24); out.writeUInt32LE(RATE * 8, 28); out.writeUInt16LE(8, 32); out.writeUInt16LE(32, 34); out.write("data", 36); out.writeUInt32LE(n * 8, 40);
  Buffer.from(data.buffer).copy(out, 44);
  return out;
};
/** Loudness and peak as ffmpeg measures them (EBU R 128). */
export function measure(args) {
  const { stderr } = spawnSync("nice", ["-n", "10", "ffmpeg", "-hide_banner", "-nostats", "-nostdin", ...args, "-f", "null", "-"], { encoding: "utf8", maxBuffer: 1 << 28 }), end = stderr.slice(stderr.lastIndexOf("Summary:")), read = (r) => Number(r.exec(end)?.[1] ?? NaN);
  return { lufs: read(/I:\s+(-?[\d.]+|-inf|nan) LUFS/), range: read(/LRA:\s+(-?[\d.]+) LU/), peak: read(/Peak:\s+(-?[\d.]+|-inf) dBFS/) };
}

/** Renders the stems and the mix. */
export async function soundFilm(film, line, { print, folder, folderOf, say, only = null }) {
  const began = Date.now(), want = { ...DEFAULTS, ...film.sound }, levels = { ...LEVELS, ...want.levels }, tool = await openSound(print), total = line.frames * PER_FRAME, ids = new Set(tool.allIds());
  for (const c of want.cues) { if (!ids.has(c.id)) throw new Error(`There is no sound "${c.id}" in the game`); if (c.at < 0 || c.at >= line.frames) throw new Error(`The cue ${c.id} at ${c.at} is outside the film`); }
  const music = placeMusic(film, line, tool), clips = [];
  for (const loss of faded(film, music)) say(`Careful: ${loss}. Leave \`in\` out and it is whole.`);
  for (const clip of line.clips) {
    if (clip.sound === false || (only && !only.includes("world"))) continue;
    const card = JSON.parse(await readFile(join(folderOf(clip.shot, clip.take), "take.json"), "utf8")), ears = card.players ? clip.ears ?? line.pictures.find((p) => p.clip === clip).player : null, land = ears ? card.players.find((p) => p.name === ears)?.land : card.land;
    if (!land) throw new Error(`The take of ${clip.shot} has no land${ears ? ` for ${ears}` : ""}. Record it again with this version of the rig.`);
    clips.push({ ...clip, land, have: card.from + card.frames, base: folderOf(clip.shot, clip.take), ears });
  }
  await bundle(print, "tools/film/page/sound.js", join(print.scratch, "page.js"), "browser");

  const parts = new Map(), routes = {
    "/": async () => ["text/html", "<!doctype html><title>sound</title><script type=module src=/page.js></script>"],
    "/page.js": async () => ["text/javascript", await readFile(join(print.scratch, "page.js"))],
    "/rows": async (_, q) => {
      const clip = clips[q.get("clip")], first = Number(q.get("from")), last = clip.from + clip.frames + want.tail * FPS, rows = [];
      let n = 0;
      for await (const row of createInterface({ input: createReadStream(join(clip.base, clip.ears ? `log-${clip.ears}.jsonl` : "log.jsonl")) })) { if (n >= first && n < last) rows.push(row); n++; }
      return ["text/plain", rows.join("\n")];
    },
    "/land": async (_, q) => { const clip = clips[q.get("clip")]; return ["application/octet-stream", await promisify(gunzip)(await readFile(join(clip.base, landFile(clip.ears))))]; },
    "/put": async (req, q) => { const b = await bodyOf(req), f = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); parts.set(q.get("name"), [f.subarray(0, f.length / 2), f.subarray(f.length / 2)]); return ["text/plain", "ok"]; },
  };
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://film"), route = routes[url.pathname];
    if (!route) { res.writeHead(404).end(); return; }
    route(req, url.searchParams).then(([type, body]) => res.writeHead(200, { "content-type": type }).end(body), (error) => res.writeHead(500).end(String(error.message)));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const browser = await openBrowser(), stems = Object.fromEntries(["world", "music", "cues"].map((k) => [k, [new Float32Array(total), new Float32Array(total)]])), heard = [];
  /** Adds a rendering to a stem. `shape(second of the film)` is its loudness there, 0 to 1. */
  const add = (stem, name, at, shape, gain) => {
    const part = parts.get(name), offset = at * PER_FRAME;
    parts.delete(name);
    const around = Math.round((want.loop ?? 0) * RATE);
    for (let i = Math.max(0, -offset); i < part[0].length && offset + i < total + around; i++) { const k = shape((offset + i) / RATE) * 10 ** (gainAt(gain, (offset + i) / PER_FRAME) / 20); if (k) for (const c of [0, 1]) stems[stem][c][(offset + i) % total] += part[c][i] * k; }
  };
  try {
    const page = await browser.newPage(), errors = [];
    page.setDefaultTimeout(300_000);
    page.on("pageerror", (e) => errors.push(e.stack ?? e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => !!window.film);
    const run = async (kind, job) => { const answer = await page.evaluate(([kind, job]) => window.film[kind](job), [kind, job]); if (errors.length) throw new Error(errors.join("\n")); return answer; };

    for (const [n, c] of clips.entries()) {
      const lead = want.lead * FPS, tail = want.tail * FPS, { log } = await run("world", { n, from: c.from, frames: c.frames, lead, tail, have: c.have, land: c.land, levels, seed: want.seed + n * 101 });
      const a = c.start / FPS, b = (c.start + c.frames) / FPS, half = want.blend / 2, open = c.start === 0, shut = c.start + c.frames === line.frames;
      // Neighbours cross at the cut with equal power: the squares of both add up to one.
      const up = (t) => (open ? 1 : Math.sin((Math.PI / 2) * clamp((t - a + half) / want.blend))), down = (t) => (shut ? 1 : Math.cos((Math.PI / 2) * clamp((t - b + half) / want.blend)));
      add("world", `world${n}`, c.start - lead, (t) => (t < a - half || t > b + half ? 0 : up(t) * down(t)), c.gain);
      const inside = log.filter(([t, , played]) => played && t < c.frames / FPS);
      heard.push({ shot: c.shot, start: c.start, ears: c.ears, sounds: inside.map(([t, id]) => [Math.round(t * RATE) / RATE, id]) });
      say(`${c.shot}: ${inside.length} sounds in ${(c.frames / FPS).toFixed(2)} s`);
    }
    for (const m of only && !only.includes("music") ? [] : music) {
      const seconds = (m.until - m.from) / FPS + m.ring, { lost } = await run("music", { name: `music${m.i}`, notes: m.notes, seconds, levels, seed: want.seed });
      add("music", `music${m.i}`, m.from, (t) => fade(t - m.from / FPS, m.until / FPS + m.ring - t, m.fades), m.gain);
      say(`"${m.plan}": ${m.notes.length} notes from ${(m.from / FPS).toFixed(2)} to ${(m.until / FPS).toFixed(2)} s${lost ? `, ${lost} found no free voice` : ""}`);
    }
    const cues = only && !only.includes("cues") ? [] : want.cues, whole = cues.filter((c) => !c.skip), inside = cues.filter((c) => c.skip);
    if (whole.length) { await run("cues", { list: whole, seconds: line.frames / FPS, levels, seed: want.seed }); add("cues", "cues", 0, () => 1); }
    // One that begins inside itself is rendered alone, from its true beginning, and let in where it is wanted within 8 ms.
    for (const c of inside) {
      const early = Math.round(c.skip * FPS), seconds = Math.min(line.frames - c.at + early, 12 * FPS) / FPS;
      await run("cues", { list: [{ ...c, at: 0 }], seconds, levels, seed: want.seed }); if (c.wide !== undefined) narrow(parts.get("cues"), c.wide); add("cues", "cues", c.at - early, (t) => clamp((t - c.at / FPS) / 0.008));
    }
  } finally { await browser.close(); server.close(); }

  const files = {};
  for (const [k, stem] of Object.entries(stems)) {
    if (only && !only.includes(k)) continue;
    const edges = edgesOf(k, want);
    for (let i = 0; i < total; i++) { const e = fade(i / RATE, (total - i) / RATE, edges); if (e < 1) for (const c of [0, 1]) stem[c][i] *= e; }
    await writeFile((files[k] = join(folder, `${film.name}-${k}.wav`)), wav(stem));
  }
  if (only) return { files, seconds: (Date.now() - began) / 1000 };
  const both = [0, 1].map((c) => { const sum = new Float32Array(total); for (const stem of Object.values(stems)) for (let i = 0; i < total; i++) sum[i] += stem[c][i]; return sum; });
  const { shape, ...done } = master(both, { lufs: want.loudness, peak: want.peak - MARGIN, rate: RATE, limiter: want.limiter }), whole = join(folder, `${film.name}-mix.wav`), mix = join(folder, `${film.name}-sound.wav`);
  await writeFile(whole, wav(both)); await ffmpeg(["-i", whole, "-c:a", "pcm_s24le", mix]); await rm(whole);
  const card = {
    film: film.name, sound: tool.hash, print: print.name, samples: total, rate: RATE, seconds: total / RATE, ...done, limitedBy: done.heldBy ?? "loudness", measured: measure(["-i", mix, "-af", "ebur128=peak=true"]),
    stems: Object.fromEntries(Object.entries(files).map(([k, f]) => [k, measure(["-i", f, "-af", "ebur128=peak=true"])])), clips: heard, music: music.map(({ plan, seed, chords, from, until }) => ({ plan, seed, from, until, chords })), cues: want.cues,
  };
  await writeFile(join(folder, `${film.name}-sound.json`), JSON.stringify(card, null, 1));
  return { mix, card, seconds: (Date.now() - began) / 1000 };
}
/** Takes the sides of a sound back to `wide` of what they were, and those below 300 Hz altogether. Changes the samples in place. */
export function narrow([left, right], wide) {
  const k = 1 - Math.exp((-2 * Math.PI * 300) / RATE);
  let a = 0, b = 0;
  for (let i = 0; i < left.length; i++) { const middle = (left[i] + right[i]) / 2, side = (left[i] - right[i]) / 2; a += (side - a) * k; const once = side - a; b += (once - b) * k; const high = (once - b) * wide; left[i] = middle + high; right[i] = middle - high; }
}
const clamp = (v) => Math.min(1, Math.max(0, v));

/** Samples by which the sound in a finished file is late (or early, below zero) against the mix it was made from. */
export function soundOffset(mix, file) {
  const read = (f) => { const { stdout } = spawnSync("nice", ["-n", "10", "ffmpeg", "-v", "error", "-nostdin", "-i", f, "-map", "0:a:0", "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-"], { maxBuffer: 1 << 30 }); return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.length & ~3))); };
  const a = read(mix), b = read(file), reach = 3000, length = Math.min(RATE, a.length - reach * 2);
  // The loudest second says most.
  let at = reach, most = -1;
  for (let s = reach; s + length + reach < a.length; s += RATE / 4) { let e = 0; for (let i = 0; i < length; i += 7) e += a[s + i] ** 2; if (e > most) { most = e; at = s; } }
  let best = 0, high = -Infinity, ea = 0;
  for (let i = 0; i < length; i++) ea += a[at + i] ** 2;
  for (let lag = -reach; lag <= reach; lag++) { let sum = 0; for (let i = 0; i < length; i += 3) sum += a[at + i] * (b[at + i + lag] ?? 0); if (sum > high) { high = sum; best = lag; } }
  let eb = 0, ab = 0;
  for (let i = 0; i < length; i++) { const v = b[at + i + best] ?? 0; eb += v * v; ab += v * a[at + i]; }
  return { late: best, alike: ab / Math.sqrt(ea * eb), samples: b.length };
}
