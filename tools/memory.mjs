#!/usr/bin/env node
/**
 * Estimate device allocations for each look once all four are warm. Fail when a settled view
 * exceeds its budget (docs/ARCHITECTURE.md). Report the high water mark separately because
 * two looks can render during a transition. A tour takes about two minutes.
 *
 *   node tools/memory.mjs [--webgl] [--size 1920x1080] [--limit 300] [--real 320] [--tour] [--full-scale]
 *
 * --full-scale measures the entire canvas even on a busy machine. This is a capacity test.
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
  const full = process.argv.includes("--full-scale"), expected = process.argv.includes("--webgl") ? "webgl2" : "webgpu";
  if (full) await page.evaluate(() => {
    __game.core.resolution.configure(1, 1000 / 60);
    __game.core.resized = true;
  });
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
    const { style, backend, scale, width: w, height: h, memory: m } = await page.evaluate(() => __oce.stats()), most = limit(style), bad = style !== look || m.totalMB > most;
    if (backend !== expected) errors.add(`Requested ${expected}, got ${backend}`);
    if (full && (scale !== 1 || w !== width || h !== height)) errors.add(`Requested ${width}x${height} at full scale, got ${w}x${h} at ${scale} for ${style}`);
    if (bad) over++;
    if (!step) console.log(`Canvas ${w}x${h}`);
    console.log(`${bad ? "TOO MUCH" : "fine    "} ${style.padEnd(5)} ${backend} ${m.totalMB} MB of ${most}: pictures ${m.texturesMB}, shapes and numbers ${m.buffersMB}; most so far ${m.peakMB}${scale < 1 ? `; drawn at ${scale} of the size, which takes less` : ""}`);
  }
  if (errors.size) throw new Error([...errors].slice(0, 6).join("\n"));
} finally { await browser.close(); await server.close(); await rm(cacheDir, { recursive: true, force: true }); }
process.exitCode = over ? 1 : 0;
