#!/usr/bin/env node
/**
 * Pictures of the pages in tools/ui-sheet.html, at the three sizes that matter, in the installed Chrome.
 *
 *   node tools/ui-shots.mjs --out shots "hud?look=pixel" "pack?look=pixel&pick=furnace" title
 *
 * Every word is a page with its options as the sheet knows them.
 *   --sizes wide,short,tall   1920x1080 with a mouse, 844x390 and 390x844 with a finger; default all three
 *   --size 1280x720           one size of your own, with --device keyboard|touch|pad
 *   --port n                  port of the dev server it starts, default 5463 or the next free one
 */
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { QUIET } from "./quiet.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), ".."), args = {}, pages = [];
for (let i = 2; i < process.argv.length; i++) { const a = process.argv[i]; if (a.startsWith("--")) args[a.slice(2)] = process.argv[++i]; else pages.push(a); }
const SIZES = { wide: [1920, 1080, "keyboard", 1], short: [844, 390, "touch", 2], tall: [390, 844, "touch", 2] };
const own = args.size?.split("x").map(Number), sizes = own ? { [args.size]: [...own, args.device ?? "keyboard", 1] } : Object.fromEntries((args.sizes ?? "wide,short,tall").split(",").map((s) => [s, SIZES[s]]));
const out = resolve(args.out ?? "shots"), cache = await mkdtemp(join(tmpdir(), "oc-ui-shots-"));
await mkdir(out, { recursive: true });
const { createServer } = await import("vite");
const server = await createServer({ root, logLevel: "error", cacheDir: cache, optimizeDeps: { noDiscovery: true }, server: { host: "127.0.0.1", port: Number(args.port ?? 5463), hmr: false, watch: null } });
await server.listen();
const base = `http://127.0.0.1:${server.httpServer.address().port}/tools/ui-sheet.html`, browser = await chromium.launch({ channel: "chrome", args: [QUIET, "--hide-scrollbars"] });
let bad = 0;
try {
  for (const [name, [width, height, device, dpr]] of Object.entries(sizes)) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: Number(args.dpr ?? dpr), hasTouch: device === "touch", isMobile: device === "touch" }), page = await context.newPage();
    page.on("pageerror", (e) => { bad++; console.error(`${name}: ${e.message}`); });
    page.on("console", (m) => { if (m.type() === "error" && !m.location().url.endsWith("favicon.ico")) console.error(`${name}: ${m.text()}`); });
    for (const p of pages) {
      const [screen, more = ""] = p.split("?");
      await page.goto(`${base}?solo&still&device=${args.device ?? device}&screen=${screen}&${more}`);
      await page.waitForTimeout(Number(args.wait ?? 700));
      const file = resolve(out, `${p.replace(/[^a-z0-9]+/gi, "-")}.${name}.png`);
      await page.screenshot({ path: file });
      console.log(file);
    }
    await context.close();
  }
} finally { await browser.close(); await server.close(); await rm(cache, { recursive: true, force: true }); }
process.exitCode = bad ? 1 : 0;
