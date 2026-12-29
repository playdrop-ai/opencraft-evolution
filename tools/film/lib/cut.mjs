/**
 * From the takes to the files that leave the house, in one step for every film, long or short, wide or upright.
 *
 *   film cut <film> [--lang en,fr,none] [--jobs n]
 *
 *   <film>-<language>-youtube.mp4   for a site that packs the film again: H.264 High, 40 Mbit/s, two whole pictures a second,
 *                                   48 kHz AAC with 320 kbit/s
 *   <film>-<language>-store.mp4     for a shop with a limit on the size of a file: the same picture, made from the first file in two passes,
 *                                   so that the hard places get the bits that the calm ones leave over. A film can say what it
 *                                   may weigh with `store: { mib: 24 }`
 *
 * The film is cut into pieces of a few seconds. Each is a program of its own that makes the pictures, lays devices and words over
 * them and packs them, and several work side by side. A piece has the fingerprint of all it depends on in its name, so one that is there is
 * never made again: not after a stop, not when another place of the film was changed, and not for the second language where no
 * word stands. A shot with the words of the game on it comes from the take of that language, see lib/takes.mjs. At the end they are strung together without touching a picture, and the finished files are measured.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Devices } from "./desk.mjs";
import { Desk, takesFor } from "./editor.mjs";
import { FrameWriter, ffmpeg, probe } from "./ff.mjs";
import { REPO, contentHash } from "./print.mjs";
import { DEFAULTS, measure, soundOffset } from "./sound.mjs";
import { FPS } from "./shot.mjs";
import { readJson } from "./takes.mjs";
import { LINES, Words } from "./words.mjs";

const MIB = 1024 * 1024, FULL = 1920 * 1080;
/** At full size, in bits a second. A smaller draft gets its share. */
export const YOUTUBE = { video: 40e6, peak: 50e6, audio: 320e3 };
/** `most` is what a shop takes, `mib` what is asked of the encoder, `video` the rate above which nothing more is seen. */
export const STORE = { most: 45, mib: 43.5, audio: 192e3, video: 16e6 };
const COLOURS = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-video_track_timescale", "15360"];
/** Level 4.2 is what phones decode without effort. In 1920x1080 it allows four pictures to look back at, and with five x264 would write 5.0. */
const H264 = ["-c:v", "libx264", "-profile:v", "high", "-level:v", "4.2", "-refs", "4", "-pix_fmt", "yuv420p"];

/** Bits a second that are left for the picture when `seconds` of film have to fit into `mib`. A hundredth goes to the container. */
export function room(seconds, { mib, audio, video } = STORE) {
  const rate = Math.floor((mib * MIB * 8 * 0.99) / seconds - audio);
  if (rate < 300e3) throw new Error(`${seconds.toFixed(1)} seconds do not fit into ${mib} MiB`);
  return Math.min(video, rate);
}

// ---- the pieces

const LONG = 240, SHORT = 90;
/** Where the film is cut into pieces: where a new shot stands at once, or else after LONG frames. The devices are one piece, for they want a browser. */
export function pieces(line, desk) {
  const on = [0, line.frames], far = (f) => on.every((x) => Math.abs(x - f) >= SHORT), inside = (f) => desk && f > desk.at && f < desk.at + desk.frames;
  if (desk) for (const f of [desk.at, desk.at + desk.frames]) if (!on.includes(f)) on.push(f);
  for (const p of line.pictures) if (!inside(p.at) && far(p.at)) on.push(p.at);
  on.sort((a, b) => a - b);
  return on.slice(0, -1).flatMap((from, i) => { const to = on[i + 1], n = inside(from + 1) ? 1 : Math.ceil((to - from) / LONG); return Array.from({ length: n }, (_, k) => [from + Math.round(((to - from) * k) / n), from + Math.round(((to - from) * (k + 1)) / n)]); });
}
/** What makes the pictures. Whoever changes one of these gets new pieces. */
const RIG = ["bodies", "cut", "desk", "editor", "ff", "impact", "masks", "split", "timeline", "words"].map((n) => `tools/film/lib/${n}.mjs`);
/**
 * All pieces of a film with their files, one for each language, which are the same where neither the film nor the game says a word.
 * `folderOf(shot, take, lang)` is the folder of a take.
 */
export async function planPieces({ film, line, work, folderOf, langs }) {
  const rig = await contentHash(REPO, RIG), takes = new Map(), sha = (...x) => createHash("sha1").update(JSON.stringify(x)).digest("hex").slice(0, 20);
  const stamp = async (shot, take, lang) => { const folder = folderOf(shot, take, lang); if (!takes.has(folder)) takes.set(folder, sha(await readFile(join(folder, "take.json"), "utf8"))); return takes.get(folder); };
  return Promise.all(pieces(line, film.desk).map(async ([from, to]) => {
    // The picture before the first one is needed while that one still comes in.
    const seen = line.pictures.filter((p) => p.at < to && p.end > from), desk = film.desk && film.desk.at < to && film.desk.at + film.desk.frames > from ? film.desk : null;
    const pictures = (lang) => Promise.all(seen.map(async ({ clip, at, end, ...p }) => ({ ...p, at: at - from, end: end - from, clip: [clip.shot, clip.from, clip.start - from, clip.blows, await stamp(clip.shot, clip.take, lang)] })));
    const base = async (lang) => [rig, film.size, to - from, await pictures(lang), desk && [{ ...desk, at: desk.at - from }, await Promise.all(Object.values(desk.takes).map(([shot]) => stamp(shot, undefined, lang)))]];
    const files = Object.fromEntries(await Promise.all(langs.map(async (lang) => [lang, join(work, "pieces", `${sha(...(await base(lang)), lang === "none" ? [] : new Words(film.words ?? [], lang, film.size).within(from, to).map((w) => ({ ...w, at: w.at - from, until: w.until - from, text: LINES[w.line][lang] })))}.mp4`)])));
    return { from, to, desk, files, clips: seen.map((p) => p.clip) };
  }));
}
/** Makes one piece in every language it is asked for. Languages that show the same takes share the pictures. */
export async function makePiece(job, piece, say) {
  const shared = new Map(), shots = [...piece.clips.map((c) => [c.shot, c.take]), ...Object.values(piece.desk?.takes ?? {}).map(([shot]) => [shot])];
  for (const [lang, file] of Object.entries(piece.files)) { const key = shots.map(([shot, take]) => job.folderOf(shot, take, lang)).join("\n"); shared.set(key, { ...shared.get(key), [lang]: file }); }
  for (const files of shared.values()) { const [lang] = Object.keys(files); await inOneLook({ ...job, folderOf: (shot, take) => job.folderOf(shot, take, lang) }, { ...piece, files }, say); }
}
async function inOneLook({ film, line, work, folderOf }, { from, to, desk, files, clips }, say) {
  if (Object.values(files).every((f) => existsSync(f))) return;
  const { size } = film, share = (size[0] * size[1]) / FULL, takes = await takesFor({ clips }, folderOf, size, say), edit = new Desk(line, takes, size), devices = desk ? await new Devices(desk, size, folderOf).open() : null, outs = [];
  for (const [lang, file] of Object.entries(files)) if (!existsSync(file) && !outs.some((o) => o.file === file)) outs.push({ file, words: lang === "none" ? null : new Words(film.words ?? [], lang, size, join(work, "words")), writer: new FrameWriter({ size, fps: FPS, outputs: [
    "-vf", "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p", ...H264, "-preset", "slow", "-b:v", String(Math.round(YOUTUBE.video * share)), "-maxrate", String(Math.round(YOUTUBE.peak * share)), "-bufsize", String(Math.round(YOUTUBE.peak * share * 1.5)), "-g", "30", "-bf", "2", "-flags", "+cgop", ...COLOURS, `${file}.new.mp4`] }) });
  try {
    for (let f = from; f < to; f++) {
      const picture = await edit.frame(f), under = devices ? await devices.over(f, Buffer.from(picture)) : picture;
      for (const { words, writer } of outs) await writer.write(words?.within(f, f + 1).length ? await words.over(f, Buffer.from(under)) : Buffer.from(under));
    }
    for (const { file, writer } of outs) { await writer.end(); await rename(`${file}.new.mp4`, file); }
  } finally { await devices?.close(); for (const t of takes.values()) await t.closeAll(); for (const { file, words, writer } of outs) { writer.child.kill("SIGKILL"); await words?.close(); await rm(`${file}.new.mp4`, { force: true }); } }
}

// ---- the files

/** Strings `pieces`, [file, frames], together and puts the sound under them. A file knows its length in whole milliseconds only, so the length is told. */
export async function strung(pieces, sound, to) {
  const list = `${to}.txt`, fresh = `${to}.new.mp4`;
  await writeFile(list, pieces.map(([f, frames]) => `file '${f.replaceAll("'", "'\\''")}'\nduration ${(frames / FPS).toFixed(6)}`).join("\n"));
  try { await ffmpeg(["-f", "concat", "-safe", "0", "-i", list, "-i", sound, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", String(YOUTUBE.audio), "-ar", "48000", ...COLOURS.slice(-2), "-movflags", "+faststart", fresh]); await rename(fresh, to); } finally { await rm(list, { force: true }); await rm(fresh, { force: true }); }
}
/** Packs a finished film into a small file. A film that is too large for all that is packed once more with less. */
export async function forStore(from, to, own = {}) {
  const how = { ...STORE, ...own }, { seconds, width, height } = await probe(from, false), fresh = `${to}.new.mp4`, log = `${to}.pass`;
  let video = Math.min(room(seconds, how), how.video * Math.max(0.5, (width * height) / FULL));
  try {
    for (let tries = 3; ; tries--) {
      const pass = (n, more) => ffmpeg(["-i", from, "-map", "0:v:0", ...(n === 2 ? ["-map", "0:a:0"] : []), ...H264, "-preset", "slower", "-b:v", String(Math.round(video)), "-maxrate", String(Math.round(Math.min(50e6, video * 3))), "-bufsize", String(Math.round(Math.min(62.5e6, video * 6))), "-g", "240", "-pass", String(n), "-passlogfile", log, ...more]);
      await pass(1, ["-an", "-f", "null", "/dev/null"]);
      await pass(2, ["-c:a", "aac", "-b:a", String(how.audio), "-ar", "48000", ...COLOURS, "-movflags", "+faststart", fresh]);
      const mib = (await stat(fresh)).size / MIB;
      if (mib < Math.min(how.most, how.mib * 1.03)) { await rename(fresh, to); return { mib, video }; }
      if (tries <= 1) throw new Error(`${to} has ${mib.toFixed(1)} MiB and does not get down to ${how.mib}`);
      video = (video * how.mib * 0.98) / mib;
    }
  } finally { for (const f of [`${log}-0.log`, `${log}-0.log.mbtree`, fresh]) await rm(f, { force: true }); }
}

/** The boxes at the top of an mp4, in their order: a page can begin to play at once when `moov` comes before `mdat`. */
export async function boxesOf(file) {
  const f = await open(file), { size } = await f.stat(), head = Buffer.alloc(16), found = [];
  try {
    for (let at = 0; at + 8 <= size;) {
      await f.read(head, 0, 16, at);
      const short = head.readUInt32BE(0), long = short === 1 ? Number(head.readBigUInt64BE(8)) : short || size - at;
      found.push(head.toString("latin1", 4, 8)); if (long < 8) break; at += long;
    }
  } finally { await f.close(); }
  return found;
}
/** What is wrong with a finished file. `p` is what `probe` says of it, `loud` what `measure` says; an empty list is a good file. */
export function wrongWith(p, loud, boxes, { frames, size, loudness, peak, most = Infinity }) {
  const wrong = [], last = frames / FPS;
  if (p.frames !== frames || p.fps !== FPS) wrong.push(`it holds ${p.frames} frames at ${p.fps} instead of ${frames} at ${FPS}`);
  if (p.width !== size[0] || p.height !== size[1]) wrong.push(`it is ${p.width}x${p.height} instead of ${size.join("x")}`);
  if (p.worstTimeError > 5e-5 || p.firstTime !== 0) wrong.push("its times are not exact");
  if (p.codec !== "h264" || p.profile !== "High" || p.pixels !== "yuv420p" || p.level > 42) wrong.push(`it is ${p.codec} ${p.profile} ${p.level / 10} ${p.pixels}, not every phone plays that`);
  if (!(boxes.indexOf("moov") >= 0 && boxes.indexOf("moov") < boxes.indexOf("mdat"))) wrong.push("its index is not at the front");
  if (!p.sound) wrong.push("it has no sound"); else if (Math.abs(p.sound.start + p.sound.seconds - last) > 0.1) wrong.push(`its sound ends ${Math.abs(p.sound.start + p.sound.seconds - last).toFixed(2)} s away from the picture`);
  if (Math.abs(loud.lufs - loudness) > 0.5) wrong.push(`it is ${loud.lufs} LUFS loud instead of ${loudness}`);
  if (loud.peak > peak) wrong.push(`its true peak is ${loud.peak} dBTP, above ${peak}`);
  if (p.megabytes >= most) wrong.push(`it has ${p.megabytes} MiB, the limit is ${most}`);
  return wrong;
}
/** Decodes a finished file and measures all of it. */
async function examine(file, mix, want) {
  const p = await probe(file), loud = measure(["-i", file, "-map", "0:a:0", "-af", "ebur128=peak=true"]), { late } = soundOffset(mix, file), wrong = wrongWith(p, loud, await boxesOf(file), want);
  if (Math.abs(late) > 48) wrong.push(`sound and picture are ${(late / 48).toFixed(1)} ms apart`);
  return { file, frames: p.frames, seconds: p.seconds, mib: p.megabytes, mbit: Math.round((p.megabytes * MIB * 8) / p.seconds / 1e4) / 100, ...loud, late, wrong };
}

/**
 * Cuts a film. `run(task, args, hear)` starts a task of the rig as a program of its own, `film piece` for a piece and `film sound` for the
 * sound. Gives back what is known of every finished file.
 */
export async function cutFilm(job, { jobs = 5, run, soundKey, say }) {
  const { film, line, work, langs } = job, began = Date.now(), since = () => `${((Date.now() - began) / 1000).toFixed(0)} s`, base = join(work, film.name), mix = `${base}-sound.wav`, want = { frames: line.frames, size: film.size, ...DEFAULTS, ...film.sound }, note = `${base}-cut.json`, had = (await readJson(note)) ?? {};
  await mkdir(join(work, "pieces"), { recursive: true });
  const plan = await planPieces(job), left = plan.map((p, i) => ({ ...p, i })).filter((p) => Object.values(p.files).some((f) => !existsSync(f))).sort((a, b) => b.to - b.from - (a.to - a.from));
  say(`${line.frames} frames in ${plan.length} pieces, ${left.length} to make`);
  for (const lang of langs) if (lang !== "none" && left.length) await new Words(film.words ?? [], lang, film.size, join(work, "words")).draw();
  let done = 0;
  const lanes = Array.from({ length: jobs }, async () => { for (let p; (p = left.shift());) { await run("piece", ["--piece", String(p.i), "--lang", langs.join(",")]); say(`piece ${++done}, ${left.length} wait, ${since()}`); } });
  const sound = had.sound === soundKey && existsSync(mix) ? null : run("sound", ["--lang", langs[0]]).then(() => say(`sound after ${since()}`));
  await Promise.all([...lanes, sound]);
  const files = await Promise.all(langs.map(async (lang) => {
    const large = `${base}-${lang}-youtube.mp4`, small = `${base}-${lang}-store.mp4`;
    const key = createHash("sha1").update(JSON.stringify([plan.map((p) => p.files[lang]), soundKey, film.store ?? null, STORE])).digest("hex");
    // Some films have a separate edit for the store. Don't transcode the longer master into a second, unused trailer.
    const store = film.store !== false;
    if (had[lang] !== key || !existsSync(large) || (store && !existsSync(small))) {
      await strung(plan.map((p) => [p.files[lang], p.to - p.from]), mix, large);
      if (store) await forStore(large, small, film.store);
      say(`${lang}: ${store ? "both files" : "master"} after ${since()}`);
    }
    const facts = [await examine(large, mix, want)];
    if (store) facts.push(await examine(small, mix, { ...want, most: film.store?.most ?? STORE.most }));
    return { key, lang, facts };
  }));
  await writeFile(note, JSON.stringify({ sound: soundKey, ...Object.fromEntries(files.map((f) => [f.lang, f.key])) }));
  // Pieces of older cuts are of no use any more, except the ones of a language that was left out this time.
  const used = new Set(plan.flatMap((p) => Object.values(p.files))), old = (await Promise.all((await readdir(join(work, "pieces"))).map(async (n) => ({ f: join(work, "pieces", n), t: (await stat(join(work, "pieces", n))).mtimeMs })))).filter((x) => !used.has(x.f)).sort((a, b) => b.t - a.t).slice(plan.length * 3);
  for (const { f } of old) await rm(f, { force: true });
  const facts = files.flatMap((f) => f.facts);
  for (const r of facts) say(`${r.file}\n  ${r.frames} frames, ${r.mib} MiB, ${r.mbit} Mbit/s, ${r.lufs} LUFS, true peak ${r.peak} dBTP, sound ${r.late} samples late${r.wrong.length ? `\n  WRONG: ${r.wrong.join("; ")}` : ""}`);
  const wrong = facts.flatMap((r) => r.wrong.map((w) => `${r.file}: ${w}`));
  if (wrong.length) throw new Error(wrong.join("\n"));
  say(`${film.name}: finished after ${since()}`);
  return facts;
}
