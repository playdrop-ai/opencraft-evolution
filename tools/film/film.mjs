#!/usr/bin/env node
/**
 * The film rig of OpenCraft Evolution. It films the running game frame by frame, in every style from one and the same
 * simulation, cuts the pictures and renders the sound. See tools/film/README.md.
 *
 *   node tools/film/film.mjs plan    <film>                      what will be recorded and cut, and what is wrong with it
 *   node tools/film/film.mjs scout   <film> [shot] [--at f,f]    frames of a shot as pictures, without recording it, and what
 *                                                                its place gives it: way of the camera, room, sight, sky
 *   node tools/film/film.mjs scout   <film> [shot] --map [n]     the land around it from above, n blocks each way
 *   node tools/film/film.mjs place   <film> [shot] [--near x,z] [--reach n] [--seed n] [--blind]   looks for places in the
 *                                                                land that a shot can stand at, and measures in pictures of
 *                                                                every look whether the maker is found there (not if --blind)
 *   node tools/film/film.mjs record  <film> [shot ...]           lossless takes of the shots, all when none is named
 *   node tools/film/film.mjs compare <film> [shot] --take a --with b    two takes of one shot, frame by frame
 *   node tools/film/film.mjs beats   <film>                      frames of the chords, and how far each cut is from one
 *   node tools/film/film.mjs stills  <film> [--at f,f] [--lang fr]   frames of the cut as pictures, straight from the takes
 *   node tools/film/film.mjs cut     <film> [--lang en,fr,none] [--jobs 5]   transitions, cuts, devices, words and sound, and for each
 *                                                                language the file for YouTube and the one for the store, see lib/cut.mjs
 *   node tools/film/film.mjs sound   <film>                      only the sound, from src/audio at the times of the pictures
 *   node tools/film/film.mjs final   <film> [film ...] [shot ...]   whole films at full size with one command: looks at every place first,
 *                                                                records what has no take that fits, cuts and packs, and goes on where it
 *                                                                was stopped, see lib/final.mjs. With --size 960x540 it makes a draft
 *                                                                --background, --state, --check, --go, --lanes n, --draft dir
 *
 *   <film>        a file in tools/film/films, with or without .mjs, or a path
 *   --out dir     work folder, default $OC_FILM_DIR or <temp>/opencraft-film. Never inside the project.
 *   --lang en,fr  languages. A shot with the interface on it is recorded once for each, in both if nothing is said, and scout shows it in one
 *   --only a,b    record only these styles, players or "depth"   --take name   keep this take beside the main one
 *                 with sound: only these stems, world, music or cues. Without the world no take is needed
 *   --to n        record only the first n frames                 --renew       film the game as it is now (new print)
 *   --size WxH    another size, for quick drafts, turned for an upright film   --keep        do not record shots that have a take
 *   --source dir  film the game in this folder, for example a clean copy, instead of the project as it is now
 *   --cut name    one of several cuts of a film that offers them (`cuts`); they share its takes. Without it the first one
 *   --here x,y,z,dx,dz[,time[,seed]]   play a film that is told from one anchor at another one, as `place` names it
 *   --as name     work in a folder of your own, so that two people can film the same film at the same time ($OC_FILM_AS)
 *
 *   --trace       with a mistake, also say where in the rig it was noticed
 *
 * It needs macOS, see tools/README.md.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { withLock } from "./lib/lock.mjs";
import { REPO, contentHash, printOf } from "./lib/print.mjs";
import { FPS, readShot } from "./lib/shot.mjs";
import { HOME, LANGUAGES, cardOf, findTake, misfit, readJson, takeName, takesIn, tongues, wanted } from "./lib/takes.mjs";
import { layOut } from "./lib/timeline.mjs";

const OPTIONS = new Set(["out", "only", "take", "to", "renew", "size", "keep", "source", "as", "at", "map", "with", "trace", "cut", "near", "reach", "here", "seed", "blind", "lang", "background", "state", "check", "go", "lanes", "draft", "jobs", "piece"]);
const words = [], options = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith("--")) { words.push(a); continue; }
  if (!OPTIONS.has(a.slice(2))) { console.error(`There is no option ${a}. Known are --${[...OPTIONS].join(", --")}`); process.exit(1); }
  const next = process.argv[i + 1];
  options[a.slice(2)] = next === undefined || next.startsWith("--") || ["renew", "keep", "trace", "blind", "background", "state", "check", "go"].includes(a.slice(2)) ? true : process.argv[++i];
}
const [task, filmName, ...rest] = words;
const usage = async () => { console.log((await readFile(fileURLToPath(import.meta.url), "utf8")).split("*/")[0].split("/**")[1].replace(/^ \* ?/gm, "")); };
if (!task || !filmName) { await usage(); process.exit(task ? 1 : 0); }

const list = (v) => (typeof v === "string" ? v.split(",") : null), numbers = (v) => list(v)?.map(Number) ?? null;
const say = (text) => console.log(text);
/** The languages that were asked for. "none" is the film without words, which shows the takes of the first language. */
const langsOf = (usual = LANGUAGES) => { const all = list(options.lang) ?? usual, odd = all.find((l) => l !== "none" && !LANGUAGES.includes(l)); if (odd !== undefined) throw new Error(`There is no language "${odd}". Known are ${LANGUAGES.join(", ")} and none`); return all; };

const fileOf = (name) => [resolve(name), resolve(REPO, "tools/film/films", name.endsWith(".mjs") ? name : `${name}.mjs`)].find((p) => existsSync(p) && p.endsWith(".mjs"));
/** Loads a film and checks every shot in it. */
async function loadFilm(name) {
  const near = fileOf(name);
  if (!near) throw new Error(`No film "${name}" here or in tools/film/films`);
  const { default: film } = await import(pathToFileURL(near).href), wrong = [], shots = {};
  if (options.here) {
    if (!film.at) throw new Error(`${name} is not told from one anchor, so it cannot be put elsewhere`);
    const [x, y, z, dx, dz, time = film.place.time, seed = film.place.seed] = list(options.here)?.map(Number) ?? [];
    if (![x, y, z, time, seed].every(Number.isFinite) || Math.abs(dx) + Math.abs(dz) !== 1) throw new Error("--here takes x,y,z,dx,dz with one of dx and dz 1 or -1 and the other 0, for example --here 58,52,-90,0,1");
    Object.assign(film, { place: { ...film.place, o: [x, y, z], d: [dx, dz], time, seed } }); film.shots = { ...film.shots, ...film.at(film.place) };
  }
  for (const [key, raw] of Object.entries(film.shots)) try { shots[key] = readShot(key, raw); } catch (error) { wrong.push(error.message); }
  if (wrong.length) throw new Error(`The shot list has mistakes:\n${wrong.join("\n")}`);
  const own = film.size ?? [1920, 1080], asked = list(options.size)?.[0].split("x").map(Number), size = !asked ? own : (own[0] < own[1]) === (asked[0] < asked[1]) ? asked : [asked[1], asked[0]];
  // A film with several cuts keeps one folder of takes. What is made from a cut beside the first one carries its name.
  const all = film.cuts ? Object.keys(film.cuts) : [], cut = options.cut ?? all[0];
  if (options.cut && !all.includes(cut)) throw new Error(all.length ? `There is no cut "${cut}" in ${name}. It has ${all.join(", ")}` : `${name} has only one cut`);
  return { ...film, shots, size, file: near, home: film.name, name: film.name + (all.length && cut !== all[0] ? `-${cut}` : ""), cut: all.length ? film.cuts[cut] : film.cut };
}
const film = await loadFilm(filmName).catch((error) => { console.error(options.trace ? error : `\n${error.message}`); process.exit(1); });
const out = resolve(String(options.out ?? process.env.OC_FILM_DIR ?? join(tmpdir(), "opencraft-film"))), inside = relative(REPO, out);
if (!inside || (!inside.startsWith("..") && !isAbsolute(inside))) throw new Error("Films are large and do not belong into the project. Choose another --out.");
const by = options.as ?? process.env.OC_FILM_AS ?? "";
if (by && !/^[A-Za-z0-9_-]{1,24}$/.test(by)) throw new Error("--as takes one short word, for example --as ada");
// A size that was asked for has a folder of its own, and so have the takes of the final shoot beside the ones of the draft.
const workOf = (film, name = film.home, size = options.size || task === "final" ? film.size : null) => join(out, name + (size ? `-${size.join("x")}` : "") + (by ? `~${by}` : ""));
const work = workOf(film);
await mkdir(work, { recursive: true });
/** The film's own source stands in the film as a path from the film's folder. What is asked for here goes before it. */
const source = options.source ? resolve(String(options.source)) : film.source ? resolve(dirname(film.file), film.source) : null;
const openFilm = async (renew = false) => { const print = await printOf(work, { renew, source }); if (print.source !== REPO) say(`filming the game in ${print.source}`); return print; };
/** Only one at a time writes the finished files of a film. */
const alone = (run) => () => withLock(join(work, ".making.lock"), `the film in ${work}`, run);
const takeFolder = (shot, take, lang) => join(work, "takes", takeName(shot, lang) + (take ? `@${take}` : ""));
/** Where the take of a shot lies: a film can borrow it from another one, or have it under another name, see lib/takes.mjs. In every language `folderOf` knows which take is meant. */
const found = new Map(), folderOf = (shot, take, lang = HOME) => { const [own] = tongues(film.shots[shot], [lang]); return take ? takeFolder(shot, take, own) : found.get(takeName(shot, own)) ?? takeFolder(shot, null, own); };
/** Lays the film out and finds a take for every shot in it. One that does not quite fit is used and told, so that a cut can be tried before all is recorded again. */
async function onTheDesk(langs) {
  const line = layOut(film), all = (await Promise.all([film.home, ...(film.borrow ?? [])].map((name) => takesIn(join(workOf(film, name), "takes"))))).flat();
  for (const [name, need] of wanted(film, line)) for (const lang of tongues(film.shots[name], langs)) {
    const { folder, why } = await findTake([takeFolder(name, null, lang), ...all], film.shots[name], { size: film.size, need, lang });
    if (folder) found.set(takeName(name, lang), folder); else say(`Careful: ${takeName(name, lang)}: the take is ${why}`);
  }
  return line;
}
const wantedShots = () => { for (const s of rest) if (!film.shots[s]) throw new Error(`No shot "${s}". Shots: ${Object.keys(film.shots).join(", ")}`); return rest.length ? rest : Object.keys(film.shots); };

/**
 * Plays a shot without a picture and says what its place gives it and what is missing, see lib/needs.mjs. Before a take only
 * what is missing is told, and only when the shot has said what it needs.
 */
async function tellPlace(print, name, only = false) {
  const { openLand, rehearsable, rehearse } = await import("./lib/rehearse.mjs"), { tellNeed } = await import("./lib/needs.mjs"), shot = film.shots[name];
  if (!rehearsable(shot) || (only && !shot.needs)) return null;
  tellPlace.land ??= await openLand(print);
  const place = rehearse(tellPlace.land, shot);
  for (const n of place.report()) if (!only || !n.ok) say(only ? `${name}: Careful: ${n.text}` : `${name}: ${tellNeed(n)}`);
  return place;
}

/** What lib/cut.mjs works on. */
const cutting = async () => { const langs = langsOf(); return { film, line: await onTheDesk(langs), work, folderOf, langs }; };

const TASKS = {
  async record() {
    const { recordShot } = await import("./lib/record.mjs"), { recordTogether } = await import("./lib/together.mjs"), print = await openFilm(!!options.renew);
    const compact = process.env.OC_FILM_COMPACT === "1";
    say(`print ${print.name}`);
    for (const own of wantedShots()) for (const lang of tongues(film.shots[own], langsOf())) {
      const shot = film.shots[own], name = takeName(own, lang), folder = takeFolder(own, options.take, lang);
      if (options.keep && !misfit(await cardOf(folder), shot, { print: print.name, size: film.size, lang })) { say(`${name}: kept`); continue; }
      await tellPlace(print, own, true);
      const card = await withLock(`${folder}.lock`, `the take ${folder}`, () => (shot.players ? recordTogether : recordShot)(print, own, shot, { folder, size: film.size, lang, compact, only: list(options.only), to: options.to ? Number(options.to) : shot.frames, say: (t) => say(`${name}: ${t}`) }), { wait: false, hint: "Record into a folder of your own with --as, or keep both with --take." });
      say(`${name}: ${card.frames} frames in ${Object.keys(card.streams).join(", ")}, ${card.made.seconds} s in all, ${card.made.msPerFrame} ms a frame\n  ${folder}`);
    }
  },
  async plan() {
    const { cameraMove } = await import("./lib/path.mjs"), { streamsOf } = await import("./lib/record.mjs"), { chipsOf, coverOf, hiding, tellHiding } = await import("./lib/foresee.mjs"), line = film.cut ? layOut(film) : null;
    for (const [name, shot] of Object.entries(film.shots)) {
      const flaws = await Promise.all(tongues(shot, langsOf()).map(async (lang) => { const why = misfit(await cardOf(takeFolder(name, null, lang)), shot, { size: film.size, lang }); return why && `${shot.ui ? `in ${lang} ` : ""}${why}`; })), why = flaws.filter(Boolean).join(", "), cameras = shot.players ?? [shot], ways = cameras.map((c) => (c.camera === "eyes" ? "through the maker's eyes" : describe(cameraMove({ fov: shot.fov, ...c.camera }, shot.frames / FPS), shot.frames)));
      say(`${name}  ${shot.frames} frames, ${(shot.frames / FPS).toFixed(2)} s, seed ${shot.seed}, ${shot.players ? shot.players.map((p) => `${p.name} in ${p.styles.join(" and ")}`).join(", ") : streamsOf(shot).keep.join(", ")}${why ? `   THE TAKE: ${why}` : ""}`);
      if (shot.about) say(`    ${shot.about}`);
      for (const w of ways) say(`    ${w}`);
      // Frames of the shot as frames of the film, for whoever looks for them there.
      const inFilm = (f) => { const clip = line?.clips.find((c) => c.shot === name && f >= c.from && f < c.from + c.frames); return clip ? clip.start + f - clip.from : null; };
      for (const news of [...hiding(coverOf(shot)).map((h) => `${tellHiding(h, inFilm)}. Give it another way, or let the title come later`), ...chipsOf(name, shot, line)]) say(`    Careful: ${news}.`);
    }
    if (!line) return;
    say(`\ncut  ${line.frames} frames, ${(line.frames / FPS).toFixed(3)} s`);
    for (const p of line.pictures) say(`  ${String(p.at).padStart(6)}  ${(p.at / FPS).toFixed(3).padStart(8)} s  ${p.clip.shot}: ${p.split ? `${p.split.layout ?? "quarters"} of ${p.keys.join(", ")}` : p.keys[0]}${p.by === "cut" ? "" : `, ${p.by} over ${p.over} frames`}`);
  },
  /** Stills of planned shots, the wanted styles together on one sheet, or with --map [blocks] the land from above. */
  async scout() {
    const { scoutShot } = await import("./lib/record.mjs"), { sheet } = await import("./lib/sheet.mjs"), { writePng } = await import("./lib/png.mjs"), print = await openFilm(!!options.renew), folder = join(work, "scout");
    await mkdir(folder, { recursive: true });
    for (const name of wantedShots()) {
      const shot = film.shots[name], only = list(options.only);
      if (shot.players) { say(`${name}: a shared world is seen by recording it, for example with --to 1`); continue; }
      if (options.map) { const file = join(folder, `${name}-map.png`), reach = Number(options.map) || 72; await writeFile(file, await scoutShot(print, { ...shot, preroll: 0 }, { size: film.size, only: [shot.styles[0]], say: (t) => say(`${name}: ${t}`), map: [reach, Math.max(2, Math.floor(700 / reach))] })); say(file); continue; }
      const place = await tellPlace(print, name), { tellNeed } = await import("./lib/needs.mjs"), [lang] = tongues(shot, langsOf([HOME]));
      const seen = new Map(), frames = [...new Set((numbers(options.at) ?? [0, 0.25, 0.5, 0.75, 1].map((k) => k * (shot.frames - 1))).map((f) => Math.max(0, Math.min(shot.frames - 1, Math.round(f)))))];
      await scoutShot(print, shot, { size: film.size, only, frames, lang, say: (t) => say(`${name}: ${t}`), see: (style, f, pixels) => seen.set(f, [...(seen.get(f) ?? []), [style, pixels]]) });
      for (const [f, sheets] of seen) {
        // The name says which styles are on the sheet, from left to right. All four need no name.
        const file = join(folder, `${takeName(name, lang)}-${String(f).padStart(5, "0")}${sheets.length === 4 ? "" : `-${sheets.map((x) => x[0]).join("-")}`}.png`);
        const made = sheet(sheets.map((x) => x[1]), film.size);
        await writeFile(file, writePng(made.data, made.size)); say(file);
        for (const [style, pixels] of sheets) place?.paint(style, f, pixels, film.size);
      }
      const colours = place?.report().filter((n) => n.what === "apart") ?? [];
      for (const n of colours) say(`${name}: ${tellNeed(n)}`);
      for (const n of place?.needs ?? []) if (n.what === "apart" && !place.colours.some((c) => c.need === n)) say(`${name}: not measured  ${n.who ? `${n.who} apart from what is around them` : "apart from what is around it"}: none of these pictures lies in frames ${n.from} to ${n.to}${n.who ? " with them in sight" : ""}, choose one with --at`);
    }
  },
  /** Places at which a shot has all it needs, best first. Only for a film that is told from one anchor, see lib/places.mjs. */
  async place() {
    if (!film.at) throw new Error(`${film.home} is not told from one anchor: it needs \`place\` and \`at(place)\`, see lib/places.mjs`);
    const { openLand } = await import("./lib/rehearse.mjs"), { asHere, findPlaces, inPictures, verdict, writePlace } = await import("./lib/places.mjs"), { tellNeed } = await import("./lib/needs.mjs"), print = await openFilm(!!options.renew), land = await openLand(print), name = rest[0] ?? Object.keys(film.at(film.place))[0];
    const { scoutShot } = await import("./lib/record.mjs"), { sheet } = await import("./lib/sheet.mjs"), { writePng } = await import("./lib/png.mjs"), size = options.size ? film.size : [640, 360], folder = join(work, "places");
    const shots = (place) => { const raw = film.at(place)[name]; if (!raw) throw new Error(`No shot "${name}" that can be put elsewhere`); return readShot(name, raw); };
    const found = findPlaces(land, film.place, shots, { say, ...(options.near ? { near: numbers(options.near) } : {}), ...(options.reach ? { reach: Number(options.reach) } : {}), ...(options.seed ? { seed: Number(options.seed) } : {}) });
    if (!found.length) say("There is no room for it here. Try another --near, a larger --reach or another --seed.");
    // What the rehearsal cannot tell: whether the maker is found before the colours of this land, in every look.
    if (!options.blind) for (const x of found) {
      const seen = new Map(), began = Date.now();
      await inPictures(x, shots, size, (shot, frames, see) => scoutShot(print, shot, { size, frames, see: (style, f, pixels) => { see(style, f, pixels); seen.set(f, [...(seen.get(f) ?? []), pixels]); } }));
      if (seen.size) await mkdir(folder, { recursive: true });
      x.files = [];
      for (const [f, own] of seen) { const file = join(folder, `${name}-${asHere(x.place).replaceAll(",", "_")}-${String(f).padStart(5, "0")}.png`), made = sheet(own, size); await writeFile(file, writePng(made.data, made.size)); x.files.push(file); }
      say(`     ${writePlace(x.place)} seen in ${seen.size} pictures of each look, ${((Date.now() - began) / 1000).toFixed(0)} s`);
    }
    found.sort((a, b) => a.miss - b.miss);
    for (const x of found) {
      say(`\n${verdict(x)}   ${writePlace(x.place)}   ${x.lands.join(", then ")}\n    film scout ${film.home} ${name} --here ${asHere(x.place)}`); for (const r of x.report) say(`    ${tellNeed(r)}`);
      if (x.files?.length) say(`    pictures: ${x.files[0]} and ${x.files.length - 1} more of frames ${x.frames.join(", ")}`);
    }
  },
  /** Compares two takes of a shot by their fingerprints: compare <film> <shot> --take a --with b */
  async compare() {
    for (const name of wantedShots()) {
      const [a, b] = await Promise.all([options.take, options.with].map(async (t) => JSON.parse(await readFile(join(takeFolder(name, t ?? ""), "take.json"), "utf8")))), n = Math.min(a.frames, b.frames);
      say(`${name}: ${a.frames} and ${b.frames} frames, prints ${a.print} and ${b.print}`);
      for (const [key, x] of Object.entries(a.streams)) {
        const y = b.streams[key];
        if (!y) { say(`  ${key}: only in the first`); continue; }
        const other = x.sha1.slice(0, n).map((h, f) => (h === y.sha1[f] ? -1 : f)).filter((f) => f >= 0);
        say(`  ${key}: ${other.length ? `${other.length} of ${n} frames differ, the first is ${other[0]}` : `all ${n} frames identical`}`);
      }
      const folders = [options.take, options.with].map((t) => takeFolder(name, t ?? ""));
      for (const who of a.players?.map((p) => `log-${p.name}.jsonl`) ?? ["log.jsonl"]) {
        const [x, y] = await Promise.all(folders.map(async (d) => (await readFile(join(d, who), "utf8")).split("\n").slice(0, n))), first = x.findIndex((row, f) => row !== y[f]);
        say(`  ${who}, what happened in the scene: ${first < 0 ? "identical" : `different from frame ${first} on`}`);
      }
    }
  },
  /** Where the chords of the music fall, so that cuts can be laid on them. The score is written here as the game writes it. */
  async beats() {
    const { openSound, placeMusic } = await import("./lib/sound.mjs"), line = layOut(film), music = placeMusic(film, line, await openSound(await openFilm())), chords = music.flatMap((m) => m.chords.filter((c) => c.frame >= m.from && c.frame < m.until));
    for (const m of music) {
      say(`"${m.plan}", seed ${m.seed ?? 1}: heard from frame ${m.from} to ${m.until}, ends by itself at ${Math.round(m.ends * FPS)}`);
      for (const c of m.chords) say(`  chord ${String(c.k).padStart(3)}  frame ${String(c.frame).padStart(6)}  ${(c.frame / FPS).toFixed(2).padStart(7)} s  ${c.section.padEnd(2)} ${c.name}${c.frame < m.from || c.frame >= m.until ? "   not heard" : ""}`);
    }
    for (const p of chords.length ? line.pictures : []) { const near = chords.reduce((a, c) => (Math.abs(c.frame - p.at) < Math.abs(a.frame - p.at) ? c : a)); say(`picture at ${p.at} (${p.keys.join(", ")}): ${near.frame === p.at ? "on" : `${Math.abs(near.frame - p.at)} frames ${near.frame < p.at ? "after" : "before"}`} chord ${near.k}`); }
  },
  async sound() {
    const { soundFilm } = await import("./lib/sound.mjs"), [lang] = langsOf([HOME]), line = await onTheDesk([lang]);
    // What happens in a shot sounds the same in every language, so one of them is enough.
    const { mix, card, seconds, files } = await soundFilm(film, line, { print: await openFilm(), folder: work, folderOf: (shot, take) => folderOf(shot, take, lang), say, only: list(options.only) }), tell = (m) => (Number.isFinite(m.peak) ? `${m.lufs} LUFS, peak ${m.peak} dBTP` : "silent");
    if (files) { say(`${Object.values(files).join("\n")}\nin ${seconds.toFixed(0)} s. No mix: that needs all three stems`); return; }
    for (const [k, m] of Object.entries(card.stems)) say(`${k}: ${tell(m)}`);
    const { most, overOne, fastestRelease } = card.limiter;
    say(`limiter: the peaks would have been at ${card.peakBefore} dBTP; it takes at most ${most} dB off, more than 1 dB in ${(overOne * 100).toFixed(1)} % of the time, and lets go by at most ${fastestRelease} dB in a tenth of a second`);
    say(`mix: ${tell(card.measured)} after ${card.gain} dB (held by its ${card.limitedBy}), ${card.samples} samples, rendered in ${seconds.toFixed(0)} s\n  ${mix}`);
  },
  /** The finished files of a film from its takes. With --piece only one piece of it, which is how it starts itself. */
  async cut() {
    const { cutFilm } = await import("./lib/cut.mjs"), job = await cutting();
    // What the sound is made of: where it lies, the takes with their logs, and the sound of the game as it is now.
    const sounds = await contentHash(source ?? (await readJson(join(work, "print.json")))?.source ?? REPO, ["src/audio"]), rig = await contentHash(REPO, ["tools/film/lib/sound.mjs", "tools/film/lib/limiter.mjs", "tools/film/page/sound.js"]);
    const logs = await Promise.all([...new Set(film.cut.map((c) => c.shot))].map(async (s) => { const c = await cardOf(folderOf(s, null, job.langs[0])); return [s, c.print, c.simulation?.log ?? c.players.map((p) => p.log)]; }));
    const soundKey = createHash("sha1").update(JSON.stringify([film.cut, film.sound, sounds, rig, logs])).digest("hex"), passed = ["out", "size", "source", "as", "cut"].flatMap((k) => (options[k] ? [`--${k}`, String(options[k])] : []));
    await alone(() => cutFilm(job, { soundKey, say, ...(options.jobs ? { jobs: Number(options.jobs) } : {}), run: async (task, args) => {
      const child = spawn(process.execPath, [fileURLToPath(import.meta.url), task, filmName, ...args, ...passed], { stdio: ["ignore", "ignore", "pipe"] }); let errors = "";
      child.stderr.on("data", (d) => { errors += d; }); const [code] = await once(child, "close"); if (code !== 0) throw new Error(`"film ${task} ${args.join(" ")}": ${errors.trim() || `it ended with ${code}`}`);
    } }))();
  },
  async piece() {
    const { makePiece, planPieces } = await import("./lib/cut.mjs"), job = await cutting(); await makePiece(job, (await planPieces(job))[Number(options.piece)], say);
  },
  /** Whole films at full size: places, takes, cut and the files that leave the house. */
  async final() {
    const { finalShoot, inBackground, tellState } = await import("./lib/final.mjs"), names = rest.filter((n) => !fileOf(n)), films = [film, ...(await Promise.all(rest.filter(fileOf).map(loadFilm)))], home = join(out, `final-${film.size.join("x")}${by ? `~${by}` : ""}`);
    if (options.state) { await tellState(home, say); return; }
    for (const n of names) if (!films.some((f) => f.shots[n])) throw new Error(`No film and no shot "${n}"`);
    if (options.background) {
      const { pid, log } = await inBackground(home, process.argv.slice(1).filter((a) => a !== "--background"));
      say(`the final shoot is at work as program ${pid}\n  what it says: ${log}\n  how far it is: the same command with --state\n  stop it: kill ${pid}. The same command goes on from there`);
      return;
    }
    const { rehearsable, rehearse, openLand } = await import("./lib/rehearse.mjs"), lands = new Map(), parts = films.map((f) => {
      const work = workOf(f), drafts = options.draft ? [join(resolve(String(options.draft)), f.home)] : [workOf(f, f.home, f.size[0] < f.size[1] ? [540, 960] : [960, 540]), workOf(f, f.home, null)];
      return { film: f, line: layOut(f), file: f.file, work, draft: drafts.find((d) => d !== work && existsSync(join(d, "takes"))) ?? null };
    });
    for (const p of parts) await mkdir(p.work, { recursive: true });
    await finalShoot({
      parts, home, names, langs: langsOf(), pass: by ? ["--as", by] : [], lanes: options.lanes ? Number(options.lanes) : 2, check: !!options.check, go: !!options.go, renew: !!options.renew, say: (t) => say(`${new Date().toTimeString().slice(0, 8)}  ${t}`),
      // All films show the same state of the game: the print of the first one.
      openFilm: async (renew) => { const print = await openFilm(renew); for (const p of parts.slice(1)) await copyFile(join(work, "print.json"), join(p.work, "print.json")); return print; },
      tellPlace: async (print, film, name) => {
        if (!rehearsable(film.shots[name])) return [];
        if (!lands.has(print)) lands.set(print, openLand(print));
        return rehearse(await lands.get(print), film.shots[name]).report().filter((n) => !n.ok).map((n) => n.text);
      },
    });
  },
  /** Any frames of the cut as pictures, straight from the takes and without making the film first. */
  async stills() {
    const { Desk, takesFor } = await import("./lib/editor.mjs"), { writePng } = await import("./lib/png.mjs");
    const [lang] = langsOf([HOME]), line = await onTheDesk([lang]), takes = await takesFor(line, (shot, take) => folderOf(shot, take, lang), film.size, say), desk = new Desk(line, takes, film.size), folder = join(work, "stills");
    await mkdir(folder, { recursive: true });
    for (const f of numbers(options.at) ?? line.pictures.map((p) => p.at + Math.floor(p.over / 2))) { const file = join(folder, `${film.name}-${[HOME, "none"].includes(lang) ? "" : `${lang}-`}${String(f).padStart(5, "0")}.png`); await writeFile(file, writePng(await desk.frame(f), film.size)); say(file); }
    for (const t of takes.values()) await t.closeAll();
  },
};
/** Length and speed of a camera's way, with the hardest turn: numbers that tell a calm move from a wild one. */
function describe(move, frames) {
  let speed = 0, turn = 0, last = move(0);
  for (let f = 1; f < frames; f++) { const now = move(f / FPS); speed = Math.max(speed, Math.hypot(now.x - last.x, now.y - last.y, now.z - last.z) * FPS); turn = Math.max(turn, (Math.hypot(now.yaw - last.yaw, now.pitch - last.pitch) * FPS * 180) / Math.PI); last = now; }
  return `camera flies ${move.distance.toFixed(1)} blocks, at most ${speed.toFixed(1)} a second, turning at most ${turn.toFixed(0)} degrees a second`;
}
if (!TASKS[task]) { await usage(); process.exit(1); }
// What is wrong is in the message. Where it was noticed only helps whoever changes the rig.
try { await TASKS[task](); } catch (error) { console.error(options.trace ? error : `\n${error.message}`); process.exit(1); }
