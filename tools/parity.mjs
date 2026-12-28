#!/usr/bin/env node
/**
 * Plays the scripted minute of tests/parity-script.ts in the real game, once per style and once while the styles keep
 * switching, and compares the world and state hashes. Takes about five minutes. It starts a dev server of its own that
 * ignores file changes, so an edit cannot reload the page in the middle of a run.
 *
 *   node tools/parity.mjs [--webgl] [--port 5253]
 */
import { rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { QUIET } from "./quiet.mjs";
import { createServer } from "vite";

const at = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const root = resolve(dirname(fileURLToPath(import.meta.url)), ".."), cacheDir = resolve(root, `node_modules/.vite-parity-${process.pid}`);
const server = await createServer({ root, logLevel: "error", cacheDir, server: { host: "127.0.0.1", port: Number(at("--port", 5253)), hmr: false, watch: null } });
await server.listen();
const url = `http://127.0.0.1:${server.httpServer.address().port}/`, extra = process.argv.includes("--webgl") ? "&backend=webgl" : "";
const browser = await chromium.launch({ channel: "chrome", args: [QUIET, "--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--use-angle=metal", "--disable-renderer-backgrounding", "--disable-background-timer-throttling"] });
const results = [];
for (const [first, switching] of [["pixel", false], ["voxel", false], ["toon", false], ["real", false], ["toon", true]]) {
  const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  const trouble = [];
  page.on("pageerror", (e) => trouble.push(e.message));
  await page.goto(`${url}?debug=1&play=journey&seed=7&style=${first}${extra}`);
  // Every chunk near the start is in place before the script begins, so slow streaming cannot be mistaken for a style.
  await page.waitForFunction(() => window.__game?.stage === "play" && __game.land.settled && __oce.stats().style, null, { timeout: 120_000 });
  const end = await page.evaluate(async (switching) => {
    const { PARITY_TICKS, pack, play } = await import("/tests/parity-script.ts"), { Session } = await import("/src/app/session.ts");
    const old = __game.session, world = __game.land.world;
    // A fresh simulation on the same land: the one that greeted us has already run for an unknown number of ticks.
    const session = new Session({ world, mode: "journey" });
    pack(session);
    Object.assign(old, { sim: session.sim, queue: [] });
    old.command = (c) => old.queue.push(c);
    let left = 0;
    const timer = switching ? setInterval(() => { const all = ["pixel", "voxel", "toon", "real"]; __game.looks.pick(all[(all.indexOf(__game.looks.now) + 1) % 4]); left++; }, 1500) : 0;
    const seen = new Set();
    return new Promise((done) => {
      __game.hub.sample = (tick) => {
        seen.add(__oce.stats().style);
        if (tick > PARITY_TICKS) { clearInterval(timer); done({ world: world.hash(), sim: old.sim.hash(), edits: world.editCount, styles: [...seen].join(" "), asked: left }); }
        return play(old, tick);
      };
    });
  }, switching);
  results.push(end);
  console.log(switching ? "switching" : first, JSON.stringify(end), trouble.join(" | "));
  await page.context().close();
}
await browser.close();
await server.close();
await rm(cacheDir, { recursive: true, force: true });
const same = results.every((r) => r.world === results[0].world && r.sim === results[0].sim);
console.log(same ? "PARITY OK" : "PARITY BROKEN");
process.exit(same ? 0 : 1);
