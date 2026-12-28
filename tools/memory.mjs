#!/usr/bin/env node
/**
 * Says how much of the graphics card's memory the game holds with each look on screen, once all four are warm, and fails above
 * the budget of docs/ARCHITECTURE.md. Part of the checks before a release: a picture that stays whole on the card is not seen
 * anywhere else. Takes about two minutes.
 *
 *   node tools/memory.mjs [--webgl] [--size 1920x1080] [--limit 300] [--real 320] [--tour]
 *
 * --tour walks forward and repeats the switches. This catches buffers that leak only on the second visit.
 * The number is that of the game itself (src/render/core/ledger.ts), so the browser's own share is not in it.
 */
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { QUIET } from "./quiet.mjs";

const at = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const root = resolve(dirname(fileURLToPath(import.meta.url)), ".."), cacheDir = join(tmpdir(), `oce-memory-${process.pid}`), [width, height] = at("--size", "1280x720").split("x").map(Number);
const limit = (look) => Number(look === "real" ? at("--real", 320) : at("--limit", 300)), pause = (ms) => new Promise((done) => setTimeout(done, ms));
const server = await createServer({ root, logLevel: "error", cacheDir, server: { host: "127.0.0.1", port: Number(at("--port", 5254)), hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ channel: "chrome", args: [QUIET, "--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--disable-renderer-backgrounding", "--disable-background-timer-throttling"] });
let over = 0;
try {
  const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
  const errors = new Set();
  page.on("pageerror", (error) => errors.add(error.message));
  page.on("console", (message) => {
    if (/GPUValidation|WebGL: INVALID|Invalid (?:Bind|Buffer)|destroyed.*[tT]exture|out of memory/i.test(message.text())) errors.add(message.text());
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?debug=1&play=journey&seed=7&time=0.3&tier=high&style=pixel${process.argv.includes("--webgl") ? "&backend=webgl" : ""}`, { timeout: 120_000 });
  await page.waitForFunction(() => window.__game?.stage === "play", null, { timeout: 120_000 });
  for (const look of ["voxel", "toon", "real"]) await page.evaluate((id) => __oce.warmed(id), look);
  const tour = process.argv.includes("--tour"), cycle = ["voxel", "toon", "real", "pixel"];
  for (const [step, look] of ["pixel", ...cycle, ...(tour ? cycle : [])].entries()) {
    if (tour && step === cycle.length + 1) {
      const position = () => page.evaluate(() => { const { x, z } = __game.session.sim.player; return { x, z }; });
      const before = await position();
      await page.keyboard.down("KeyW"); await pause(1800); await page.keyboard.up("KeyW");
      const after = await position(), walked = Math.hypot(after.x - before.x, after.z - before.z);
      console.log(`Walked ${walked.toFixed(1)} blocks before the second visit.`);
      if (walked < 0.5) errors.add("The walk did not move the camera.");
    }
    await page.evaluate((look) => __game.looks.pick(look), look);
    // What only the look before needed is let go a few seconds after the wipe.
    await pause(12_000);
    const { style, backend, scale, memory: m } = await page.evaluate(() => __oce.stats()), most = limit(style), bad = style !== look || m.totalMB > most;
    if (bad) over++;
    console.log(`${bad ? "TOO MUCH" : "fine    "} ${style.padEnd(5)} ${backend} ${m.totalMB} MB of ${most}: pictures ${m.texturesMB}, shapes and numbers ${m.buffersMB}; most so far ${m.peakMB}${scale < 1 ? `; drawn at ${scale} of the size, which takes less` : ""}`);
  }
  if (errors.size) throw new Error([...errors].slice(0, 6).join("\n"));
} finally { await browser.close(); await server.close(); await rm(cacheDir, { recursive: true, force: true }); }
process.exitCode = over ? 1 : 0;
