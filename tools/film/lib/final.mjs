/**
 * THE FINAL SHOOT: whole films at full size with one command, all from one and the same print of the game.
 *
 *   film final <film> [film ...] [shot ...] [--background] [--check | --go] [--state] [--lanes n] [--lang en,fr] [--draft dir] [--size WxH] [--renew]
 *
 *   1. PLACES  The first, the middle and the last frame that the cut takes from each shot are drawn from the game as it is now, small and in the
 *              looks that the cut shows, and laid beside the same frames of the draft, see lib/alike.mjs. A place that merely LOOKS different, in light,
 *              colour or pattern, is told, and the shoot goes on: nobody has to be there. It stops here, before the first take, when something is
 *              WRONG: the lens stands in a block or has no room, somebody has left the picture, a creature is missing or not drawn, or the shot cannot be
 *              played. `check/check.html` shows all pairs, `check/differs.jpg` those that differ, the wrong ones first. `--go` goes on even then, `--check` always
 *              ends here. A shot without a draft, or whose text has changed since, is not compared, and that is told too
 *   2. TAKES   Only the looks and the frames that the cuts need, the longest shots first, in at most two lanes. What two films show of the same
 *              shot is recorded once, and one with the words of the game on it once for every language, see lib/takes.mjs. Every take is a program of its own: one that fails or stops moving is tried once more and does not take the others with it
 *   3. CUT     `film cut` for every film, all of them side by side, see lib/cut.mjs. Each is tried once more too
 *
 * It can be stopped at any time. Started again it keeps every take that is whole and shows the same game, the same shot and the
 * same size, and every piece whose sources have not changed. All takes come from one print; only `--renew` begins with a new one.
 * `--state` tells from another window how far it is. It goes by the clock of this very machine, so a busy Mac moves the end.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, openSync } from "node:fs";
import { mkdir, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { TakeReader } from "./editor.mjs";
import { apart, blind, flaws as faults, limitOf } from "./alike.mjs";
import { alive, withLock } from "./lock.mjs";
import { writePng } from "./png.mjs";
import { REPO } from "./print.mjs";
import { textOf } from "./shot.mjs";
import { cardOf, LATE, misfit, nearest, readJson as read, takeName, tongues, wanted } from "./takes.mjs";

const LANES = 2;
/**
 * Minutes after which a step that says nothing is taken for stuck, stopped and tried once more. A take tells of itself every 120 frames, a minute
 * at most at full size. The files of a cut are written without a word, for a film of two minutes about ten minutes long.
 */
const SILENCE = { record: 5, cut: 30 }, PLACE = 6;
const minutes = (n) => n * 60_000;
/** The answer of `work`, or an error when it takes longer than that. */
const within = (ms, work, what) => { let timer; return Promise.race([work, new Promise((_, no) => { timer = setTimeout(() => no(new Error(`${what} did not move for ${Math.round(ms / 60_000)} minutes`)), ms); })]).finally(() => clearTimeout(timer)); };

export const clock = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${String(Math.round((s % 3600) / 60)).padStart(2, "0")} min` : s >= 90 ? `${Math.round(s / 60)} min` : `${Math.round(s)} s`);
const time = (ms) => new Date(ms).toTimeString().slice(0, 5);

/**
 * What a shot will take, from what the draft took, in seconds. Measured with five shots at 1920x1080, two at a time on a busy Mac: loading takes
 * half as long again as alone, and each look costs 55 ms a frame more than at 960x540, one with the interface 120. Most of that is the way of the pictures
 * out of the browser. `cut` is for each frame of all films together at 1920x1080, `sound` for the longest film.
 */
const PACE = { load: 25, busy: 1.2, frame: 0.05, look: 0.013, larger: 0.03, page: 0.08, cut: 0.11, sound: 90 };
export function guess(card, need, size, ui = false) {
  const drawn = card ? Object.keys(card.streams).length : 1, from = card?.size ?? [960, 540], more = Math.max(0, (size[0] * size[1] - from[0] * from[1]) / 1555200) * need.keys.length * (ui ? PACE.page : PACE.larger);
  const load = card ? Math.max(8, card.made.seconds - (card.made.msPerFrame * card.frames) / 1000) : PACE.load, frame = card ? (card.made.msPerFrame / 1000) * (0.5 + (0.5 * Math.min(drawn, need.keys.length)) / drawn) : PACE.frame + PACE.look * need.keys.length;
  return load * PACE.busy + need.to * (frame + more);
}

export async function tellState(work, say) {
  const s = await read(join(work, "final.json"));
  if (!s) { say(`No final shoot has begun in ${work}`); return; }
  const on = s.pid && alive(s.pid), shots = Object.entries(s.shots ?? {}), done = shots.filter(([, x]) => x.state === "done").length;
  say(`${on ? "at work" : s.phase === "done" ? "finished" : "NOT AT WORK, start it again and it goes on"}: ${s.phase}, print ${s.print}`);
  if (shots.length) say(`takes: ${done} of ${shots.length} are done${shots.filter(([, x]) => x.state === "failed").map(([n]) => `, ${n} FAILED`).join("")}`);
  for (const [name, x] of shots) if (x.state === "rolling" && on) say(`  ${name}: ${x.frame ? `frame ${x.frame} of ${x.to}` : "loading"}`);
  if (s.note) say(s.note);
  if (on && s.ready) say(`about ${clock(Math.max(0, (s.ready - Date.now()) / 1000))} to go, ready at ${time(s.ready)}`);
}

/**
 * What has to be recorded for all these films: { id, film, name, lang, take, shot, keys, to, looks, blows, work, draft, size }. A shot that a later film
 * borrows from an earlier one, told in the same words and in the same size, is one job with the looks and the frames of both. A shot with the
 * interface on it is a job for every language, and `take` is the name of its folder.
 */
export function jobsOf(parts, names = [], langs) {
  const jobs = [];
  for (const { film, line, work, draft } of parts) for (const [name, need] of wanted(film, line)) for (const lang of tongues(film.shots[name], langs)) {
    if (names.length && !names.includes(name)) continue;
    const shot = film.shots[name], twin = jobs.find((j) => film.borrow?.includes(j.film.home) && j.lang === lang && j.size.join() === film.size.join() && textOf(j.shot) === textOf(shot));
    if (twin) { twin.keys = [...new Set([...twin.keys, ...need.keys])]; twin.to = Math.max(twin.to, need.to); twin.blows = [...new Set([...twin.blows, ...need.blows])]; }
    else jobs.push({ id: takeName(parts.length > 1 ? `${film.home}/${name}` : name, lang), film, name, lang, take: takeName(name, lang), shot, ...need, work, draft, size: film.size });
  }
  return jobs;
}

/**
 * options: parts, one { film, line, work, draft, file } for each film (`work` the folder of its final takes, `draft` the one of its draft or null, `file` the
 * film's file), home (where the state of the shoot is kept), langs, lanes, openFilm(renew), tellPlace(print, film, name), names (only these
 * shots, and no cut), check, go, renew, say
 */
export async function finalShoot(options) {
  await mkdir(options.home, { recursive: true });
  return withLock(join(options.home, ".final.lock"), `the final shoot in ${options.home}`, () => shoot(options), { wait: false, hint: "--state tells how far it is." });
}

async function shoot({ parts, home, langs, lanes = LANES, openFilm, pass = [], tellPlace, names = [], check, go, renew, say }) {
  const began = Date.now(), note = join(home, "final.json"), jobs = jobsOf(parts, names, langs), children = new Set(), frames = parts.reduce((n, p) => n + p.line.frames, 0);
  lanes = Math.max(1, Math.min(LANES, lanes));
  const state = { ...(renew ? {} : await read(note)), pid: process.pid, films: parts.map((p) => p.film.name), began, phase: "places", note: null, ready: null, shots: {} };
  let saving = Promise.resolve();
  const save = () => (saving = saving.then(async () => { await writeFile(`${note}.new`, JSON.stringify(state, null, 1)); await rename(`${note}.new`, note); }));
  process.on("exit", () => { for (const c of children) c.kill("SIGTERM"); });

  const print = await openFilm(renew), second = lanes > 1 ? await openFilm(false) : print, sessions = [print, second];
  state.print = print.name; await save();
  say(`final shoot of ${parts.map((p) => `${p.film.name} at ${p.film.size.join("x")}`).join(", ")}: ${jobs.length} takes, print ${print.name}, ${lanes} lane${lanes > 1 ? "s" : ""}\n  ${home}`);
  // A draft in another language shows the same place just as well.
  for (const j of jobs) j.old = j.draft && ([j.take, j.name].map((n) => join(j.draft, "takes", n)).find((f) => existsSync(join(f, "take.json"))) ?? null);
  const drafts = new Map(await Promise.all(jobs.map(async (j) => [j.id, j.old && (await cardOf(j.old))])));

  /** Runs jobs side by side. A job gets the number of its lane. */
  const pool = async (jobs, run) => { const left = [...jobs]; await Promise.all(Array.from({ length: lanes }, async (_, lane) => { while (left.length) await run(left.shift(), lane); })); };

  // ---- 1. places
  const looked = names.length && go ? [] : await places();
  const bad = looked.filter((x) => x.wrong.length);
  if (check) { state.phase = "checked"; await save(); return { looked, bad }; }
  if (bad.length && !go) { state.phase = "stopped"; state.note = `${bad.length} places are wrong: ${bad.map((x) => `${x.id} (${x.wrong[0]})`).join(", ")}. See ${join(home, "check/differs.jpg")}, then --go`; await save(); throw new Error(state.note); }

  // ---- 2. takes
  const have = async (j) => { const card = await cardOf(join(j.work, "takes", j.take)); return misfit(card, j.shot, { print: print.name, size: j.size, need: j, lang: j.lang }) ? null : card; };
  const cost = new Map(jobs.map((j) => [j, guess(drafts.get(j.id), j, j.size, j.shot.ui)])), todo = [];
  for (const j of jobs) { const kept = await have(j); state.shots[j.id] = { state: kept ? "done" : "waits", to: j.to }; if (!kept) todo.push(j); }
  todo.sort((a, b) => Number(!!a.shot.players) - Number(!!b.shot.players) || cost.get(b) - cost.get(a));
  const { bavail, bsize } = await statfs(home), bytes = await todo.reduce(async (sum, j) => (await sum) + j.to * j.keys.length * (await weight(j)), Promise.resolve(0));
  if (bavail * bsize < bytes * 1.15 + 5e9) throw new Error(`There is room for ${gb(bavail * bsize)}, and the shoot needs about ${gb(bytes + 5e9)}. Make room or name another folder with --out`);
  say(`takes: ${jobs.length - todo.length} are there already, ${todo.length} to record, about ${gb(bytes)} on the disk`);
  state.phase = "takes";
  const after = names.length ? 0 : parts.reduce((n, { film, line }) => n + (line.frames * PACE.cut * film.size[0] * film.size[1]) / 2073600, 0) + PACE.sound;
  let spent = 0, planned = 0;
  const pace = () => (planned > 40 ? spent / planned : 1), failed = [];
  /** When all will be ready, from what the shots so far took against what they should have taken. */
  const foresee = () => {
    const rest = todo.filter((j) => ["waits", "rolling"].includes(state.shots[j.id].state)).map((j) => { const x = state.shots[j.id]; return cost.get(j) * (x.frame ? 0.85 * (1 - x.frame / x.to) : 1); }), sum = rest.reduce((a, b) => a + b, 0), long = Math.max(0, ...rest);
    state.ready = Date.now() + (Math.max(long, sum / lanes) * pace() + after) * 1000; void save();
    return `about ${clock((state.ready - Date.now()) / 1000)} to go, ready at ${time(state.ready)}`;
  };
  if (todo.length) say(foresee());
  await pool(todo, async (j) => {
    const { id } = j, row = state.shots[id];
    for (let tries = 1; ; tries++) {
      const start = Date.now(); Object.assign(row, { state: "rolling", frame: 0 }); void save();
      const flaw = await run(["record", fileOf(j.film), j.name, "--lang", j.lang, "--only", j.keys.join(","), "--to", String(j.to)], j.size, `takes-${id}`, (text) => { const m = /frame (\d+) of \d+/.exec(text); if (m) { row.frame = Number(m[1]); foresee(); } });
      const seconds = (Date.now() - start) / 1000, card = await have(j);
      if (card) { spent += seconds; planned += cost.get(j); Object.assign(row, { state: "done", seconds: Math.round(seconds) }); say(`${id}: ${j.to} frames of ${j.keys.join(", ")} in ${clock(seconds)}. ${Object.values(state.shots).filter((s) => s.state === "done").length} of ${jobs.length} are done, ${foresee()}`); return; }
      const why = flaw ?? "its take does not fit the film: the film's text has been changed while it was shot";
      if (tries > 1) { row.state = "failed"; row.why = why; failed.push(id); say(`${id}: FAILED twice, going on without it: ${why}`); void save(); return; }
      say(`${id}: ${why}\n${id}: once more${j.shot.players ? ", which begins a new room" : ""}`);
      await new Promise((done) => setTimeout(done, 5000));
    }
  });
  if (failed.length) { state.phase = "stopped"; state.note = `These takes failed: ${failed.join(", ")}. Start it again and only they are recorded; the reasons are in ${join(home, "final-logs")}`; await save(); throw new Error(state.note); }
  if (names.length) { state.phase = "takes are done"; state.ready = null; await save(); return { looked, bad }; }

  // ---- 3. the cut
  Object.assign(state, { phase: "cut", ready: Date.now() + after * 1000 }); await save();
  say(`cut: ${frames} frames of ${parts.length} film${parts.length > 1 ? "s" : ""}, all is ready at about ${time(state.ready)}`);
  const told = {}, flaws = (await Promise.all(parts.map(async ({ film }) => {
    const cut = () => run(["cut", fileOf(film), "--lang", langs.join(",")], film.size, `cut-${film.name}`, (row) => { if (/^(piece|sound|\w\w:|\/|  \d+ frames|  WRONG)/.test(row)) { told[film.name] = row.trim(); state.note = Object.entries(told).map((x) => x.join(": ")).join("\n"); void save(); if (!/^piece/.test(row)) say(`${film.name}: ${row.trim()}`); } });
    let flaw = await cut();
    // Pieces that are whole stay, so a second try costs little.
    if (flaw) { say(`${film.name}: ${flaw}\n${film.name}: once more`); flaw = await cut(); }
    return flaw && `${film.name}: ${flaw}`;
  }))).filter(Boolean);
  Object.assign(state, { phase: flaws.length ? "stopped" : "done", ready: null, note: flaws.join("\n") || null }); await save(); await saving;
  if (flaws.length) throw new Error(flaws.join("\n"));
  say(`all is done after ${clock((Date.now() - began) / 1000)}`);
  return { looked, bad };

  function fileOf(film) { return parts.find((p) => p.film === film).file; }
  /** Bytes of one lossless picture of a shot: what the draft took for one, times the share of a larger picture. */
  async function weight({ id, size, old }) {
    const card = drafts.get(id);
    if (!card) return size[0] * size[1] * 0.9;
    let sum = 0, count = 0;
    for (const s of Object.values(card.streams)) { sum += (await stat(join(old, s.file))).size; count += s.frames; }
    return ((sum / count) * size[0] * size[1]) / (card.size[0] * card.size[1]);
  }
  /** One step of the rig as a program of its own. Everything it says goes into a file; answers with what went wrong, or null. */
  async function run([task, ...args], size, log, hear) {
    const to = join(home, "final-logs", `${log.replaceAll("/", "-")}.log`);
    await mkdir(join(home, "final-logs"), { recursive: true });
    const { NODE_USE_SYSTEM_CA: _, ...env } = process.env, child = spawn(process.execPath, [join(REPO, "tools/film/film.mjs"), task, ...args, "--size", size.join("x"), "--out", join(home, ".."), ...pass], { stdio: ["ignore", "pipe", "pipe"], env });
    children.add(child);
    let text = "", errors = "", stuck = false, timer;
    // Nobody sits beside this. A step that has stopped moving must not hold up the whole night.
    const wake = () => { clearTimeout(timer); timer = setTimeout(() => { stuck = true; child.kill("SIGTERM"); setTimeout(() => child.kill("SIGKILL"), 5000).unref(); }, minutes(SILENCE[task])); };
    wake();
    child.stdout.on("data", (d) => { wake(); text += d; for (const row of String(d).split("\n")) hear(row); }); child.stderr.on("data", (d) => { errors += d; });
    const code = await new Promise((done) => child.on("close", done));
    children.delete(child); clearTimeout(timer);
    if (stuck) errors = `it said nothing for ${SILENCE[task]} minutes and was stopped\n${errors}`;
    await writeFile(to, `${text}\n${errors}`);
    return code === 0 ? null : errors.trim().split("\n").slice(0, 3).join(" ") || `it ended with ${code}`;
  }

  async function places() {
    const { scoutShot } = await import("./record.mjs"), { recordTogether } = await import("./together.mjs"), folder = join(home, "check"), kept = state.places?.print === print.name ? state.places.shots : {}, result = [];
    await mkdir(folder, { recursive: true });
    state.places = { print: print.name, shots: kept };
    // The place is the same in every language, so it is looked at once.
    const todo = jobs.filter((j) => j.draft && j.lang === tongues(j.shot, langs)[0]).map((j) => ({ ...j, key: createHash("sha1").update("shape 3" + textOf(j.shot) + JSON.stringify([j.keys, j.to, j.looks, j.blows]) + JSON.stringify(drafts.get(j.id)?.simulation ?? drafts.get(j.id)?.players?.map((p) => p.log) ?? null)).digest("hex") })).sort((a, b) => Number(!!b.shot.players) - Number(!!a.shot.players));
    let n = 0;
    await pool(todo, async (job, lane) => {
      const { id, name, lang, looks, blows, shot } = job, card = drafts.get(id);
      if (kept[id]?.key === job.key) { result.push(kept[id]); n++; return; }
      const size = card?.size ?? job.size.map((v) => v / 2), now = new Map(), views = new Map(), pairs = [], wrong = [], put = (key, f, pixels) => now.set(`${key}@${f}`, Buffer.from(pixels)), keys = [...new Set(looks.flatMap((l) => l.keys))], start = Date.now();
      /** Things that are told and stop nobody. */
      const news = [], until = blows.length ? Math.min(job.to - 1, Math.max(...blows) + LATE) : 0;
      let breaks = null;
      for (let tries = 1; tries < 3; tries++) try {
        if (shot.players) {
          const place = join(folder, "takes", id), to = Math.max(until, ...looks.map((l) => l.frame)) + 1;
          await within(minutes(PLACE), recordTogether(sessions[lane], name, shot, { folder: place, size, only: keys, to, lang }), "the shared shot");
          const take = await TakeReader.load(place);
          for (const { frame, keys } of looks) for (const k of keys) { put(k, frame, await take.frame(k, frame)); views.set(`${k}@${frame}`, take.viewOf(k, frame)); }
          breaks = [...take.views.keys()].flatMap((p) => take.blowsOf(p));
          await take.closeAll(); await rm(place, { recursive: true, force: true });
        } else ({ breaks } = await within(minutes(PLACE), scoutShot(sessions[lane], shot, { size, only: job.keys.filter((k) => k !== "depth"), frames: looks.map((l) => l.frame), whole: true, until, lang, see: put, tell: (f, view) => { for (const k of keys) views.set(`${k}@${f}`, view); } }), "the shot"));
        break;
      } catch (error) { if (tries > 1) wrong.push(`it cannot be played: ${error.message.split("\n")[0]}`); }
      const old = card ? await TakeReader.load(job.old).catch(() => null) : null;
      if (!old) news.push("there is no draft to compare it with");
      // With another text another picture is no wonder. Then only the rehearsal and the picture itself can say what is wrong.
      const same = !!old && textOf(old.card.spec) === textOf(shot);
      if (old && !same) news.push("the draft was recorded from an older text, so it is not compared");
      for (const { frame, keys } of now.size ? looks : []) for (const k of keys) {
        const mine = now.get(`${k}@${frame}`), was = old?.card.streams[k]?.frames > frame ? await old.frame(k, frame) : null, pair = { look: k, frame, ...(was ? apart(was, mine, size) : { all: null, worst: null }) }, base = `${id.replace("/", "-")}-${String(frame).padStart(4, "0")}-${k}`;
        await writeFile(join(folder, `${base}-now.png`), writePng(mine, size)); if (was) await writeFile(join(folder, `${base}-draft.png`), writePng(was, size));
        pair.base = base; pairs.push(pair);
        if (blind(mine, size)) wrong.push(`${k} in frame ${frame} is all of one colour, the lens may stand in a block`);
        if (pair.worst > limitOf(shot)) news.push(`${k} in frame ${frame} looks different by ${pair.worst}`);
        const view = views.get(`${k}@${frame}`);
        if (was && same && view) wrong.push(...faults({ pixels: was, ...old.viewOf(k, frame) }, { pixels: mine, ...view }, size).map((t) => `${k} in frame ${frame}: ${t}`));
      }
      await old?.closeAll();
      // The rules of the game may have changed since the film was cut. A block that breaks a little early only moves its spark.
      for (const goal of breaks ? blows : []) {
        const at = nearest(breaks, goal), by = at === null ? 0 : at - goal;
        if (at === null) wrong.push(`the cut has a block break in frame ${goal}, and none breaks near it`); else if (Math.abs(by) > 3) news.push(`the block of frame ${goal} breaks ${Math.abs(by)} frames ${by < 0 ? "earlier" : "later"} now`);
      }
      try { const missing = (await tellPlace(sessions[lane], job.film, name)) ?? []; wrong.push(...missing); } catch (error) { wrong.push(`the rehearsal failed: ${error.message.split("\n")[0]}`); }
      const row = { id, key: job.key, size, pairs, wrong, news, seconds: Math.round((Date.now() - start) / 1000) };
      state.places.shots[id] = row; result.push(row); void save();
      say(`place ${++n} of ${todo.length}  ${id}: ${pairs.length ? `at most ${Math.max(0, ...pairs.map((p) => p.worst ?? 0))} apart` : "no picture"}${wrong.length ? `   WRONG: ${wrong.join("; ")}` : ""}${news.length ? `   told: ${news.join("; ")}` : wrong.length ? "" : ", fits"}`);
    });
    if (!result.length) return result;
    result.sort((a, b) => jobs.findIndex((j) => j.id === a.id) - jobs.findIndex((j) => j.id === b.id));
    await album(folder, result);
    const bad = result.filter((r) => r.wrong.length), odd = result.filter((r) => !r.wrong.length && r.news.length), ids = (list) => list.map((r) => r.id).join(", ");
    say(`places: ${result.length - odd.length - bad.length} of ${result.length} look as in the draft${odd.length ? `, ${odd.length} look different and nothing is wrong with them: ${ids(odd)}` : ""}${bad.length ? `, WRONG: ${ids(bad)}` : ""}. ${odd.length + bad.length ? `See\n  ${join(folder, "differs.jpg")}\n` : ""}All of them are in\n  ${join(folder, "check.html")}\n  ${clock((Date.now() - began) / 1000)} for this`);
    return result;
  }
}
const gb = (n) => `${(n / 1e9).toFixed(0)} GB`;

/** All pairs as a page to open, and those that differ as one picture. */
async function album(folder, result) {
  const { openBrowser } = await import("./browser.mjs"), esc = (t) => String(t).replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`), wide = 480;
  const page = (rows, only) => `<!doctype html><meta charset="utf-8"><title>Places</title><style>body{margin:16px;background:#101820;color:#f4e6c6;font:15px system-ui;width:${wide * 2 + 8}px}h2{margin:18px 0 4px;font-size:17px}p{margin:2px 0;color:#ff7a5a;font-weight:700}p.n{color:#a9b8c4;font-weight:400}div{display:flex;gap:8px;margin:4px 0}img,i{width:${wide}px;background:#223;display:block}i{aspect-ratio:16/9}</style><p>left: the draft, right: the game as it is now</p>${rows.map((r) => `<h2>${esc(r.id)}</h2>${r.wrong.map((w) => `<p>${esc(w)}</p>`).join("")}${r.news.map((w) => `<p class="n">${esc(w)}</p>`).join("")}${(only ? [...r.pairs].sort((a, b) => (b.worst ?? 99) - (a.worst ?? 99)).slice(0, 2) : r.pairs).map((p) => `${esc(p.look)}, frame ${p.frame}: ${p.worst ?? "?"} at worst, ${p.all ?? "?"} on the whole<div>${p.worst === null ? "<i></i>" : `<img src="${p.base}-draft.png">`}<img src="${p.base}-now.png"></div>`).join("")}`).join("")}`;
  await writeFile(join(folder, "check.html"), page(result, false));
  const odd = result.filter((r) => r.wrong.length || r.news.length).sort((a, b) => Number(!!b.wrong.length) - Number(!!a.wrong.length)), sheet = join(folder, "differs.jpg");
  await rm(sheet, { force: true });
  if (!odd.length) return;
  const { pathToFileURL } = await import("node:url"), html = join(folder, "differs.html");
  await writeFile(html, page(odd, true));
  const browser = await openBrowser();
  try { const tab = await browser.newPage({ viewport: { width: wide * 2 + 40, height: 800 } }); await tab.goto(pathToFileURL(html).href); await tab.screenshot({ path: sheet, type: "jpeg", quality: 85, fullPage: true }); } finally { await browser.close(); }
}

/** Starts the same command again as a program that goes on when the window is closed, and keeps the Mac awake for it. */
export async function inBackground(work, args) {
  await mkdir(work, { recursive: true });
  const log = join(work, "final.log"), out = openSync(log, "a"), { NODE_USE_SYSTEM_CA: _, ...env } = process.env;
  const child = spawn("nice", ["-n", "10", process.execPath, ...args], { detached: true, stdio: ["ignore", out, out], env });
  child.unref();
  if (process.platform === "darwin") spawn("caffeinate", ["-i", "-w", String(child.pid)], { detached: true, stdio: "ignore" }).unref();
  return { pid: child.pid, log };
}
