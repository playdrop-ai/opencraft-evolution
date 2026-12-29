/**
 * Records one shot: every style it wants from one and the same run of the simulation, frame by frame, each into a
 * file of its own. By default each file is lossless. Next to the pictures it leaves a sidecar (take.json) with a fingerprint of every frame, and a
 * log (log.jsonl) with everything that decided each frame: camera, actors, light and what happened. The land in earshot
 * (land.bin.gz) and the log are all that the sound step needs.
 */
import { createHash } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { openBrowser, openGame, reach, servePrint, twice } from "./browser.mjs";
import { COMPACT, FrameWriter, decodedSha1 } from "./ff.mjs";
import { hiding, tellHiding } from "./foresee.mjs";
import { screenFrame } from "./screen.mjs";
import { FPS } from "./shot.mjs";

const sha1 = (data) => createHash("sha1").update(data).digest("hex");

/** The pictures of a take on their way to disk, one file for each stream ("pixel", "real", "depth", ...). */
export class Take {
  constructor(folder, size, compact = false) {
    this.folder = folder; this.size = size; this.compact = compact; this.streams = new Map();
  }
  open(key) {
    const file = `${key}.mov`;
    // A depth stream packs numbers into RGB. Even a one-bit change can move
    // the edge of a wipe. Only ordinary colour pictures may use compression.
    const compact = this.compact && !/(^|-)depth$/.test(key), path = join(this.folder, file);
    const writer = new FrameWriter({ file: path, size: this.size, fps: FPS, outputs: compact ? [...COMPACT, path] : undefined });
    this.streams.set(key, { file, compact, hashes: [], waiting: [], writer });
  }
  /** Takes one frame. A few may wait for ffmpeg while the game already draws the next one. */
  async put(key, frame, pixels) {
    const s = this.streams.get(key);
    if (!s) throw new Error(`Nobody asked for ${key}`);
    if (frame !== s.hashes.length) throw new Error(`Frame ${frame} of ${key} came when ${s.hashes.length} was next`);
    s.hashes.push(sha1(pixels));
    const before = s.waiting.at(-1) ?? Promise.resolve(), job = before.then(() => s.writer.write(pixels));
    job.catch(() => undefined);
    s.waiting.push(job);
    if (s.waiting.length > 3) await s.waiting.shift();
  }
  async end() {
    const streams = {};
    for (const [key, s] of this.streams) {
      await Promise.all(s.waiting);
      const frames = await s.writer.end();
      // Keep raw hashes for comparing game runs. The editor must check the
      // decoded pictures, which differ from the originals on lossy takes.
      const codec = s.compact ? { encoding: "compact-rgb", decodedSha1: await decodedSha1(join(this.folder, s.file), frames) } : {};
      streams[key] = { file: s.file, frames, sha1: s.hashes, ...codec };
    }
    return streams;
  }
  abort() { for (const s of this.streams.values()) s.writer.child.kill("SIGKILL"); }
}

/**
 * The screen a shot is filmed on. A device names its size as the game sees it, and gets as many pixels for each of its own as the
 * film needs: a phone of 640x360 has a ratio of 1.5 in a draft of 960x540 and of 3 in a film of 1920x1080, with an interface of the same size.
 */
export function screenOf(shot, size, device = shot.device) {
  const full = size.map((n) => n * (shot.super ?? 1));
  if (!device) return { size, ratio: shot.super ?? 1 };
  const { size: own = size, ratio: _, ...more } = device, ratio = full[0] / own[0];
  if (Math.abs(own[1] * ratio - full[1]) > 0.01) throw new Error(`A device of ${own.join("x")} has another shape than a film of ${size.join("x")}`);
  return { ...more, size: own, ratio };
}
/** Every style has to paint as many pixels as the film has. Fewer would be stretched, and nobody would be told. */
export function fullSize({ width, height }, shot, size) {
  const wanted = size.map((n) => n * (shot.super ?? 1));
  if (width !== wanted[0] || height !== wanted[1]) throw new Error(`The game draws ${width}x${height} instead of ${wanted.join("x")}`);
}
/** Reads the body of a request. */
export async function bodyOf(req) { const parts = []; for await (const p of req) parts.push(p); return parts.length === 1 ? parts[0] : Buffer.concat(parts); }

/** Routes of the recorder: pictures of a take, and the land around it. */
export const recorder = (take, folder) => ({
  "/__film/put": async (req, q) => { await take.put(q.get("stream"), Number(q.get("frame")), await bodyOf(req)); },
  "/__film/land": async (req, q) => { await writeFile(join(folder, landFile(q.get("who"))), await promisify(gzip)(await bodyOf(req))); },
});
export const landFile = (who) => (who ? `land-${who}.bin.gz` : "land.bin.gz");

/** What the page has to know to be on the spot when the shot begins. */
function address(shot, style) {
  const at = shot.maker?.at ?? (shot.camera === "eyes" ? null : shot.camera.path[0]);
  if (!at) throw new Error("A shot through the maker's eyes needs maker.at");
  return {
    play: shot.mode, seed: shot.seed, style, tier: shot.tier, pos: [at[0], (at[1] ?? 90) + 1.58, at[2]].join(","),
    time: typeof shot.time === "number" ? shot.time : shot.time[0][1], ...(shot.ui ? {} : { clean: 1 }),
  };
}

/** Which styles to draw, and which streams to keep. Depth comes from the Voxel style, which is then drawn too. */
export function streamsOf(shot, only) {
  const looks = shot.styles.filter((s) => !only || only.includes(s)), keep = [...looks, ...(shot.depth && (!only || only.includes("depth")) ? ["depth"] : [])];
  const draw = keep.includes("depth") && !looks.includes("voxel") ? [...looks, "voxel"] : looks;
  return { draw, keep };
}

/** Hands the running game to the director of the shot (page/stage.js) and waits until everything is on its mark. */
async function openStage(game, shot, { draw, keep, size }) {
  await reach(game, "play");
  return game.page.evaluate(async ([shot, options]) => {
    const { Stage } = await import("/tools/film/page/stage.js");
    return (window.__stage = new Stage(shot, options)).open();
  }, [shot, { draw, keep, size, depth: keep.includes("depth") }]);
}

/** A game that stands on its mark, or nothing: one that did not get there is closed. */
async function ready(browser, base, shot, { lang, ...stage }) {
  const game = await openGame(browser, base, address(shot, stage.draw[0]), { ...screenOf(shot, stage.size), lang });
  try { return { game, facts: await openStage(game, shot, stage) }; } catch (error) { await game.context.close().catch(() => undefined); throw game.errors.length ? new Error(`${error.message}\n${game.errors.join("\n")}`, { cause: error }) : error; }
}

/** In the page: plays the frames from..to and answers with the last view and the frames in which the maker breaks a block. */
const PLAY = async ([from, to, whole]) => {
  let row = null; const breaks = [];
  for (let f = from; f <= to; f++) {
    window.__stage.show(whole || f > to - 48); row = await window.__stage.step(f);
    if (row?.events?.some((e) => e.type === "blockChanged" && e.by === 1 && (e.edit.state & 1023) === 0)) breaks.push(f);
  }
  return { view: row?.view ?? null, breaks };
};
/**
 * Looks at a shot without recording it: `frames` lists the ones to see, `see(style, frame, pixels)` gets each. The scene is
 * played from its start, but drawn only shortly before those frames, so light that gathers slowly may differ a little, and
 * wings and chips, which move from picture to picture, stand elsewhere. With `whole` all is drawn as in a take, and is the same.
 */
export async function scoutShot(print, shot, { size, only, frames, see, tell = () => undefined, until = 0, map, whole = false, lang, say = () => undefined }) {
  const { draw, keep } = streamsOf({ ...shot, depth: false }, only), server = await servePrint(print), browser = await openBrowser();
  try {
    const { game, facts: { waylamps } } = await twice(() => ready(browser, server.base, shot, { draw, keep, size, lang }), say), { page, errors } = game;
    const lead = Math.round(shot.lead * FPS);
    say(`Waylamps: ${waylamps.map((w) => `${w.index} at ${w.at.join(", ")}${w.raised ? `, braziers ${w.braziers.map((b) => b.join(", ")).join(" | ")}` : ""}`).join("; ")}`);
    if (map) return Buffer.from(await page.evaluate(([reach, zoom]) => window.__stage.map(reach, zoom), map), "base64");
    let f = -Math.max(whole ? shot.preroll : 60, lead);
    const breaks = [], heard = (rows) => breaks.push(...rows);
    for (const goal of [...frames].sort((a, b) => a - b)) {
      const seen = await page.evaluate(PLAY, [f, goal, whole]);
      tell(goal, seen.view); heard(seen.breaks);
      f = goal + 1;
      const title = await page.evaluate(() => window.__stage.sights.at(-1) ?? null);
      if (title) say(`title in frame ${title.frame}: ${Math.round(title.inside * 100)} % of it are in the picture${Object.entries(title.by).map(([who, share]) => `, ${who} ${who === "plants" ? "hide" : "hides"} ${Math.round(share * 100)} % of that`).join("")}`);
      for (const key of keep) see(key, goal, shot.ui ? await screenFrame(page, key, size) : Buffer.from(await page.evaluate(async (key) => { const raw = await window.__stage.picture(key); let text = ""; for (let i = 0; i < raw.length; i += 32768) text += String.fromCharCode(...raw.subarray(i, i + 32768)); return btoa(text); }, key), "base64"));
    }
    // The cut may have a block break after the last picture that is looked at. What happens until then is played, not drawn.
    if (until >= f) heard((await page.evaluate(PLAY, [f, until, false])).breaks);
    if (errors.length) throw new Error(errors.join("\n"));
    // Every frame up to the last still has been played, so whoever came by in between is known too.
    for (const h of hiding(await page.evaluate(() => window.__stage.sights))) say(`Careful: ${tellHiding(h)}`);
    return { breaks };
  } finally { await browser.close(); await server.close(); }
}

/**
 * options: folder (where the take goes), size [width, height], only (styles), from and to (frames to keep; everything
 * before them is still played and drawn, or the pictures would differ), lang (the language of the game's words), say (progress), chrome
 * (a browser that is open already and stays open)
 */
export async function recordShot(print, name, shot, { folder, size, only, compact, from = 0, to = shot.frames, lang, say = () => undefined, chrome = null }) {
  const began = Date.now(), fresh = `${folder}.new`, { draw, keep } = streamsOf(shot, only);
  await rm(fresh, { recursive: true, force: true }); await mkdir(fresh, { recursive: true });
  const take = new Take(fresh, size, compact), log = [];
  const server = await servePrint(print, recorder(take, fresh));
  const browser = chrome ?? await openBrowser();
  let game;
  try {
    const { game: running, facts } = await twice(() => ready(browser, server.base, shot, { draw, keep, size, lang }), say), { page, errors } = (game = running);
    say(`${facts.styles.join(", ")} and ${facts.regions} regions stand after ${((Date.now() - began) / 1000).toFixed(1)} s (${facts.backend}, ${facts.width}x${facts.height})`);
    fullSize(facts, shot, size);
    for (const key of keep) take.open(key);

    const lead = Math.round(shot.lead * FPS), first = -Math.max(shot.preroll, lead);
    await page.evaluate(async (first) => { for (let f = first; f < 0; f++) await window.__stage.step(f); }, first);
    const start = await page.evaluate(() => window.__stage.hashes()), rolling = Date.now();
    say(`rolling after ${((rolling - began) / 1000).toFixed(1)} s`);
    let digest = createHash("sha1"), finish = start;
    for (let f = 0; f < to; f++) {
      const kept = f >= from, row = await page.evaluate(async ([f, kept, ui]) => { const row = await window.__stage.step(f); if (kept && !ui) await window.__stage.send("/__film/put", f - kept.from); return row; }, [f, kept ? { from } : null, shot.ui]);
      if (kept && shot.ui) for (const key of keep) await take.put(key, f - from, key === "depth" ? await screenFrame.depth(page) : await screenFrame(page, key, size));
      const line = JSON.stringify(row); digest.update(line); log.push(line);
      if (errors.length) throw new Error(`The game reported errors at frame ${f}:\n${errors.join("\n")}`);
      if ((f + 1) % (shot.ui ? 30 : 120) === 0) say(`frame ${f + 1} of ${to}, ${((Date.now() - rolling) / (f + 1)).toFixed(0)} ms each`);
    }
    finish = await page.evaluate(() => window.__stage.hashes());
    for (const h of hiding(await page.evaluate(() => window.__stage.sights))) say(`Careful: ${tellHiding(h)}`);
    const streams = await take.end(), cost = await page.evaluate(() => window.__stage.cost), land = await page.evaluate(() => window.__stage.surroundings("/__film/land"));
    await writeFile(join(fresh, "log.jsonl"), `${log.join("\n")}\n`);
    const card = {
      shot: name, print: print.name, rig: print.rig, fps: FPS, size, from, frames: to - from, far: facts.far, ...(shot.ui && lang ? { lang } : {}), spec: shot, streams, land,
      simulation: { start, finish, log: digest.digest("hex") },
      made: { chrome: browser.version(), backend: facts.backend, tier: facts.tier, drawn: `${facts.width}x${facts.height}`, seconds: Math.round((Date.now() - began) / 100) / 10, msPerFrame: Math.round((Date.now() - rolling) / to), cost },
    };
    await writeFile(join(fresh, "take.json"), JSON.stringify(card));
    await rm(folder, { recursive: true, force: true }); await rename(fresh, folder);
    return card;
  } catch (error) {
    take.abort();
    // The browser tells why a moment after the page has noticed that something failed.
    await new Promise((done) => setTimeout(done, 300));
    throw game?.errors.length ? new Error(`${error.message}\n${game.errors.join("\n")}`, { cause: error }) : error;
  } finally { await (chrome ? game?.context.close() : browser.close()); await server.close(); }
}
