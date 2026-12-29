/**
 * Records friends in one shared world. Every player is a page of its own with its own style, camera and hands, joined to
 * the game's own server. Pages and room move in lockstep, one film frame at a time:
 *
 *   1. every page plays one tick, draws it, and sends what its maker did
 *   2. the room waits until all of that has arrived, and on every third frame takes one of its steps (20 a second)
 *   3. before their next frame the pages wait until everything the room has said is there
 *
 * So nothing depends on how slow anything is, and two recordings of a shot can be compared bit by bit. Only faster than
 * life it must not go: the server takes a player who talks too fast for a flood and closes the line.
 */
import { createHash } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openBrowser, openGame, reach, servePrint } from "./browser.mjs";
import { Take, fullSize, recorder, screenOf } from "./record.mjs";
import { openServer } from "./rooms.mjs";
import { screenFrame } from "./screen.mjs";
import { FPS, playerPictures } from "./shot.mjs";

/** Every shared shot begins at this tick of the room. It has to divide by 6, the ticks between two pictures of the room. */
const FIRST_TICK = 1_200_000;
const DAY_TICKS = 57_600;

export async function recordTogether(print, name, shot, { folder, size, only, compact, from = 0, to = shot.frames, lang, say = () => undefined }) {
  const began = Date.now(), fresh = `${folder}.new`, since = () => `${((Date.now() - began) / 1000).toFixed(1)} s`;
  await rm(fresh, { recursive: true, force: true }); await mkdir(fresh, { recursive: true });
  const take = new Take(fresh, size, compact), logs = shot.players.map(() => []), digests = shot.players.map(() => createHash("sha1"));
  const web = await servePrint(print, recorder(take, fresh));
  // If a renderer stops responding mid-capture, close our browser so the caller can retry.
  let rooms, browser, alarm, stalled;
  function watch(step) {
    clearTimeout(alarm);
    alarm = setTimeout(() => {
      stalled = step;
      take.abort();
      void rooms.close().catch(() => undefined);
      void browser.close().catch(() => undefined);
    }, 90_000);
  }
  const pages = [];
  try {
    rooms = await openServer(print); browser = await openBrowser();
    // One after the other: the order decides who gets which place in the room.
    for (const [i, player] of shot.players.entries()) {
      const pictures = playerPictures(player).filter((p) => !only || only.includes(p.key) || only.includes(player.name)), draw = [...new Set(pictures.map((p) => (p.style === "depth" ? "voxel" : p.style)))];
      // Players who do not supply a picture still run a real client. Avoid allocating
      // a full supersampled render target for all the unseen views.
      let viewport = size;
      while (!draw.length && Math.max(...viewport) > 1280 && viewport.every((v) => v % 2 === 0)) viewport = viewport.map((v) => v / 2);
      watch(`joining as ${player.name}`);
      const game = await openGame(browser, web.base, { style: draw[0] ?? player.styles[0], tier: shot.tier, room: `ws://127.0.0.1:${rooms.port}`, as: `${player.name}@${player.name.toLowerCase()}` }, { ...screenOf(shot, viewport, player.device), lang });
      pages.push({ ...game, player, pictures, draw, viewport });
      watch(`loading the title for ${player.name}`);
      await reach(game, "title");
      watch(`entering the world as ${player.name}`);
      await game.page.evaluate(async ([first, seed, mode, words]) => {
        const { codeFrom } = await import("/src/net/messages.ts"), code = codeFrom(words);
        window.__game.course.enter(first ? { code, fresh: { seed: String(seed), mode, name: "Film" } } : { code });
      }, [i === 0, shot.seed, shot.mode, `film ${name}`]);
      await reach(game, "play");
      watch(`checking the room for ${player.name}`);
      const here = await rooms.ask("who");
      if (here.lines !== i + 1 || here.names.length !== i + 1) throw new Error(`${player.name} came in with ${here.lines} lines and ${here.names.length} makers`);
      say(`${player.name} is in the world after ${since()}`);
    }
    watch("synchronising the shared room");
    const marks = shot.players.map(({ name, at, look, fly, belt, count, worn }) => ({ name, at, look, fly, belt, count, worn })), blocks = shot.blocks ?? [];
    await rooms.ask("place", { players: marks, blocks });
    // The move has reached every page, and with it the blocks that stand from the start.
    await Promise.all(pages.map(({ page, player }) => page.waitForFunction(([x, z]) => { const p = window.__game.session.sim.player; return Math.hypot(p.x - x, p.z - z) < 1; }, [player.at[0], player.at[2]], { polling: 100 })));
    // Lockstep begins. Both sides hear each other out, then everything that counts time starts from the same number. That
    // comes before the first picture is drawn: some styles remember a little of every picture, even of the day it showed.
    await rooms.ask("hold");
    let told = await rooms.ask("frame", { expect: await sentBy(pages) });
    await Promise.all(pages.map((p, i) => p.page.waitForFunction((n) => window.__clock.net.got >= n, told[i], { polling: 5, timeout: 20_000 })));
    // All clocks stop now. Whoever is still waiting for the others to get dressed would think the silent room is gone.
    for (const { page } of pages) await page.evaluate((seed) => window.__clock.hold(seed), shot.seedOfChance ?? 1);
    const start = { tick: FIRST_TICK, dayTick: Math.round((((shot.time % 1) + 1) % 1) * DAY_TICKS) }, facts = [];
    await rooms.ask("begin", { ...start, chance: shot.seedOfChance ?? 1, players: marks, creatures: shot.creatures ?? [] });
    for (const p of pages) {
      watch(`preparing ${p.player.name}'s view`);
      facts.push(await p.page.evaluate(async ([shot, options]) => {
        const { Stage } = await import("/tools/film/page/stage.js");
        return (window.__stage = new Stage(shot, options)).open();
      }, [stageShot(shot, p.player, start), { draw: p.draw, keep: p.pictures.map((x) => x.style), keys: Object.fromEntries(p.pictures.map((x) => [x.style, x.key])), size: p.viewport, depth: p.pictures.some((x) => x.style === "depth") }]));
      if (p.draw.length) fullSize(facts.at(-1), shot, size);
    }
    const shown = facts[pages.findIndex((p) => p.draw.length)] ?? facts[0];
    say(`${pages.map((p) => `${p.player.name} in ${p.draw.join(", ") || "no style"}`).join(" and ")} stand after ${since()} (${facts[0].backend}, ${shown.width}x${shown.height})`);
    // What the pages sent between hearing out and holding their clocks was for a moment that is over.
    told = await rooms.ask("frame", { expect: await sentBy(pages) });
    await rooms.ask("begin", { ...start, chance: shot.seedOfChance ?? 1, players: marks, creatures: shot.creatures ?? [] });

    for (const p of pages) for (const x of p.pictures) take.open(x.key);
    const first = -Math.ceil(Math.max(shot.preroll, 60) / 6) * 6, rolling = { at: 0 };
    for (let f = first; f < to; f++) {
      watch(`drawing frame ${f}`);
      if (f === 0) { rolling.at = Date.now(); say(`rolling after ${since()}`); }
      const kept = f >= from ? f - from : null, soonest = Date.now() + 1000 / FPS + 1;
      const rows = await Promise.all(pages.map((p, i) => p.page.evaluate(async ([f, told, kept, ui]) => {
        const stage = window.__stage;
        await stage.heard(told);
        const row = await stage.step(f);
        if (kept !== null && !ui) await stage.send("/__film/put", kept);
        return { row: f < 0 ? null : row, sent: window.__clock.net.sent };
      }, [f, told[i], kept, shot.ui])));
      if (kept !== null && shot.ui) for (const p of pages) for (const x of p.pictures) await take.put(x.key, kept, x.style === "depth" ? await screenFrame.depth(p.page) : await screenFrame(p.page, x.style, size));
      if (f >= 0) rows.forEach(({ row }, i) => { const line = JSON.stringify(row); digests[i].update(line); logs[i].push(line); });
      for (const p of pages) if (p.errors.length) throw new Error(`${p.player.name}'s game reported errors at frame ${f}:\n${p.errors.join("\n")}`);
      told = await rooms.ask("frame", { expect: rows.map((r) => r.sent), step: (f - first) % 3 === 2, scene: f / FPS });
      if (Date.now() < soonest) await new Promise((done) => setTimeout(done, soonest - Date.now()));
      if (f > 0 && (f + 1) % 60 === 0) say(`frame ${f + 1} of ${to}, ${((Date.now() - rolling.at) / (f + 1)).toFixed(0)} ms each`);
    }
    watch("closing the recording");
    const streams = await take.end(), room = await rooms.ask("facts"), ends = await Promise.all(pages.map((p) => p.page.evaluate(() => window.__stage.ending()))), lands = await Promise.all(pages.map((p) => p.page.evaluate((who) => window.__stage.surroundings("/__film/land", who), p.player.name)));
    for (const [i, p] of pages.entries()) await writeFile(join(fresh, `log-${p.player.name}.jsonl`), `${logs[i].join("\n")}\n`);
    const card = {
      shot: name, print: print.name, rig: print.rig, fps: FPS, size, from, frames: to - from, far: facts[0].far, ...(shot.ui && lang ? { lang } : {}), spec: shot, streams,
      players: pages.map((p, i) => ({ name: p.player.name, styles: p.draw, log: digests[i].digest("hex"), land: lands[i], end: ends[i] })), room,
      made: { chrome: browser.version(), backend: facts[0].backend, tier: facts[0].tier, drawn: `${shown.width}x${shown.height}`, seconds: Math.round((Date.now() - began) / 100) / 10, msPerFrame: Math.round((Date.now() - rolling.at) / to) },
    };
    await writeFile(join(fresh, "take.json"), JSON.stringify(card));
    await rm(folder, { recursive: true, force: true }); await rename(fresh, folder);
    return card;
  } catch (error) {
    clearTimeout(alarm);
    take.abort();
    if (stalled) throw new Error(`Shared recording stopped for 90 seconds while ${stalled}`, { cause: error });
    await new Promise((done) => setTimeout(done, 300));
    // A player who has lost the room is back at the title, and what the game says there is the best explanation.
    const seen = pages.flatMap((p) => p.errors.map((e) => `${p.player.name}: ${e}`));
    for (const p of pages) { const where = await p.page.evaluate(() => { const { stage, ui } = window.__game; return stage === "play" ? null : `is at "${stage}": ${ui.el.innerText.replace(/\s+/g, " ").slice(0, 200)}`; }).catch(() => "has no page any more"); if (where) seen.push(`${p.player.name} ${where}`); }
    throw seen.length ? new Error(`${error.message}\n${seen.join("\n")}`, { cause: error }) : error;
  } finally { clearTimeout(alarm); await browser?.close(); await rooms?.close(); await web.close(); }
}

const sentBy = (pages) => Promise.all(pages.map((p) => p.page.evaluate(() => window.__clock.net.sent)));
/** What one player's page has to know of the shot. */
function stageShot(shot, player, start) {
  const { players, blocks, creatures, ...rest } = shot, hidden = players.filter((p) => p.unseen).map((p) => p.name);
  return { ...rest, camera: player.camera, fov: player.fov ?? shot.fov, styles: player.styles, maker: player, hidden, start };
}
