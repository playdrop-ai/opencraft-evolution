#!/usr/bin/env node
/**
 * Whether anything halts while the photo materials come in: plays one look, changes to Real, and lists the longest gaps between two pictures.
 *   node tools/ground/serve.mjs 5341
 *   node tools/ground/hitch.mjs --url http://127.0.0.1:5341/ [--from voxel] [--phone] [--webgl] [--seconds 20]
 * `from` real begins in Real: then only what comes after the first picture counts.
 */
import { chromium } from "playwright-core";
import { QUIET } from "../quiet.mjs";
const o = {}; for (let i = 2; i < process.argv.length; i++) if (process.argv[i].startsWith("--")) { const n = process.argv[i + 1]; o[process.argv[i].slice(2)] = n === undefined || n.startsWith("--") ? true : process.argv[++i]; }
if (typeof o.url !== "string") throw new Error("Say which server: --url http://127.0.0.1:<port>/");
const from = o.from ?? "voxel", seconds = Number(o.seconds ?? 20), [width, height] = o.phone ? [844, 390] : [1920, 1080];
const browser = await chromium.launch({ channel: "chrome", headless: true, args: [QUIET, "--enable-unsafe-webgpu", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"] });
try {
  const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: o.phone ? 2 : 1, ...(o.phone ? { hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36" } : {}) })).newPage();
  const url = new URL(o.url); for (const [k, v] of Object.entries({ play: "workshop", style: from, seed: "7", clean: "1", debug: "1", ...(o.webgl ? { backend: "webgl" } : {}) })) url.searchParams.set(k, v);
  await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 60000 }); await page.waitForFunction(() => window.__oce !== undefined, null, { timeout: 60000 }); await page.evaluate(() => window.__oce.ready);
  await page.waitForFunction(() => window.__game?.stage === "play", null, { timeout: 60000 });
  const say = (name, list) => { const s = [...list].sort((a, b) => b - a); console.log(name.padEnd(26), `pictures ${String(s.length).padStart(5)}  middle ${s[s.length >> 1]?.toFixed(1)} ms  one in a hundred ${s[Math.floor(s.length / 100)]?.toFixed(1)}  longest ${s.slice(0, 6).map((v) => v.toFixed(0)).join(" ")}`); };
  await page.evaluate(() => { window.__gaps = []; let last = performance.now(); const step = (t) => { window.__gaps.push(t - last); last = t; requestAnimationFrame(step); }; requestAnimationFrame(step); });
  const take = () => page.evaluate(() => window.__gaps.splice(0).slice(1));
  await page.waitForTimeout(4000); if (from !== "real") { say(`${from} before`, await take()); const took = await page.evaluate(() => window.__oce.switchTo("real")); say(`change to real (${(took / 1000).toFixed(1)} s)`, await take()); }
  await page.waitForTimeout(seconds * 1000); say("real, pictures arriving", await take()); await page.waitForTimeout(8000); say("real, after that", await take());
  console.log(JSON.stringify(await page.evaluate(() => { const s = window.__oce.stats(); return { backend: s.backend, tier: s.tier, draws: s.draws, extra: s.extra }; })));
} finally { await browser.close(); }
