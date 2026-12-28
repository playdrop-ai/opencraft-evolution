#!/usr/bin/env node
/**
 * Takes repeatable screenshots of the game in the installed Chrome, with WebGPU on, and reports what it saw.
 *
 *   node tools/shot.mjs --url http://127.0.0.1:5199/ --style pixel,voxel --time 0.16,0.8 --pos 14,64,16 --look 40,-10
 *
 * Page options (sent as address parameters, see src/render/core/capture.ts):
 *   --style a,b      styles to shoot, default pixel          --seed n       world seed
 *   --pos x,y,z      camera position                         --look yaw,pitch in degrees
 *   --time a,b       day phases 0..1, one picture each       --clock s      freeze animation at this second
 *   --tier low|medium|high                                   --fov degrees
 *   --clean          no overlays or UI                       --query a=b&c=d  extra parameters
 *   --put "b@x,y,z;b:v@x,y,z"  blocks to set before the picture: key, optional variant bits, place
 *   --world real     bench only: the generated world; without it, a small hand-made test chart
 * Browser options:
 *   --url address    page to open (default: the bench on the dev server this tool starts)
 *   --port n         port for that dev server, default 5247 or the next free one  --out dir      where PNGs go, default ./shots
 *   --size WxH       window size, default 1280x720           --dpr n        device pixel ratio, default 1
 *   --webgl          force the WebGL 2 fallback               --phone        phone profile: touch, 844x390 at 2x
 *   --bench n        also measure n uncapped frames          --switch a,b   time style switches, in order
 *   --wait s         extra seconds before the picture        --timeout s    give up after this long, default 90
 *   --headed         show the window                         --name text    file name prefix
 *   --json           print only the JSON report
 *
 * If it prints its report and then seems to hang, see tools/README.md.
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { QUIET } from "./quiet.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith("--")) continue;
  const eq = a.indexOf("=");
  if (eq > 0) { args[a.slice(2, eq)] = a.slice(eq + 1); continue; }
  const next = process.argv[i + 1];
  // Values such as "-10,64" start with a dash too, so only "--word" counts as a new option.
  args[a.slice(2)] = next === undefined || next.startsWith("--") ? true : process.argv[++i];
}
const KNOWN = "style time seed pos look clock tier fov clean query world put url port out size dpr webgl phone bench switch wait timeout headed name json help".split(" ");
const strange = Object.keys(args).filter((k) => !KNOWN.includes(k));
if (strange.length) { console.error(`Unknown option: ${strange.map((k) => `--${k}`).join(", ")}. Known: ${KNOWN.map((k) => `--${k}`).join(" ")}`); process.exit(2); }
if (args.help) { console.log((await import("node:fs")).readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0]); process.exit(0); }

const list = (v, fallback) => (typeof v === "string" ? v.split(",") : fallback);
const styles = list(args.style, ["pixel"]), times = list(args.time, [null]);
const [width, height] = (args.phone ? "844x390" : String(args.size ?? "1280x720")).split("x").map(Number);
const out = resolve(String(args.out ?? "shots")), timeout = Number(args.timeout ?? 90) * 1000;
await mkdir(out, { recursive: true });

const cache = resolve(root, `node_modules/.vite-shot-${process.pid}`);
let server = null, base = typeof args.url === "string" ? args.url : null;
if (!base) {
  const { createServer } = await import("vite");
  // Its own optimizer cache, so that several runs and dev servers of the same project do not disturb each other.
  server = await createServer({ root, logLevel: "error", cacheDir: cache, server: { host: "127.0.0.1", port: Number(args.port ?? 5247), strictPort: args.port !== undefined, hmr: false, watch: null } });
  await server.listen();
  base = `http://127.0.0.1:${server.httpServer.address().port}/src/render/core/dev/index.html`;
}

const flags = [QUIET, "--enable-unsafe-webgpu", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--hide-scrollbars"];
if (process.platform === "darwin") flags.push("--use-angle=metal");
if (process.platform === "linux") flags.push("--enable-features=Vulkan");
const browser = await chromium.launch({ channel: "chrome", headless: !args.headed, args: flags });
/** Rejects when a page promise takes too long, so a broken page cannot hang the run. */
const within = (promise, what) => {
  let timer;
  return Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(new Error(`Timed out waiting for ${what}`)), timeout); })]).finally(() => clearTimeout(timer));
};
const report = [];
let failed = false;
try {
  for (const style of styles) for (const time of times) {
    const context = await browser.newContext({
      viewport: { width, height }, deviceScaleFactor: Number(args.dpr ?? (args.phone ? 2 : 1)),
      ...(args.phone ? { hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36" } : {}),
    });
    const page = await context.newPage(), errors = [], warnings = [];
    page.on("console", (m) => {
      if (m.location().url.endsWith("/favicon.ico")) return;
      if (m.type() === "error") errors.push(m.text()); else if (m.type() === "warning") warnings.push(m.text());
    });
    page.on("pageerror", (e) => errors.push(e.stack ?? e.message));
    const url = new URL(base);
    const set = (k, v) => { if (v !== undefined && v !== null && v !== true) url.searchParams.set(k, String(v)); };
    set("style", style); set("time", time); set("seed", args.seed); set("pos", args.pos); set("look", args.look); set("clock", args.clock); set("tier", args.tier); set("fov", args.fov);
    if (args.webgl) set("backend", "webgl");
    if (args.clean) set("clean", 1);
    set("world", args.world);
    if (typeof args.query === "string") for (const [k, v] of new URLSearchParams(args.query)) url.searchParams.set(k, v);

    const row = { style, time: time === null ? null : Number(time), url: url.href, file: null, errors, warnings };
    report.push(row);
    try {
      const began = Date.now();
      await page.goto(url.href, { waitUntil: "domcontentloaded", timeout });
      await page.waitForFunction(() => window.__oce !== undefined, null, { timeout });
      await within(page.evaluate(() => window.__oce.ready), "the first finished picture");
      row.readyMs = Date.now() - began;
      if (typeof args.put === "string") {
        const blocks = args.put.split(";").filter(Boolean), done = await page.evaluate((b) => window.__oce.build(b), blocks);
        if (done !== blocks.length) throw new Error(`Only ${done} of ${blocks.length} blocks could be set`);
        // Light and meshes follow from the world thread, lamps a moment later.
        await page.waitForTimeout(2500);
      }
      await page.waitForTimeout(1200 + Number(args.wait ?? 0) * 1000);
      const name = [args.name, style, time === null ? null : `t${time}`, args.webgl ? "webgl" : null, args.phone ? "phone" : null].filter(Boolean).join("-");
      row.file = resolve(out, `${name}.png`);
      await page.screenshot({ path: row.file });
      row.stats = await page.evaluate(() => window.__oce.stats());
      if (args.bench) row.bench = await page.evaluate((n) => window.__oce.benchmark(n), args.bench === true ? 60 : Number(args.bench));
      if (typeof args.switch === "string") {
        const order = args.switch.split(",");
        row.switches = [];
        for (const id of new Set(order)) await within(page.evaluate((s) => window.__oce.warmed(s), id), `${id} to warm up`);
        // Styles that nobody asked for may still be warming in spare time; their pipelines are not the switch's fault.
        await page.waitForTimeout(500);
        for (const id of order) {
          row.switches.push(await page.evaluate(async (id) => {
            const oce = window.__oce, from = oce.stats().style, before = oce.stats().pipelines;
            let worst = 0, last = performance.now(), watching = true;
            const tick = (now) => { worst = Math.max(worst, now - last); last = now; if (watching) requestAnimationFrame(tick); };
            requestAnimationFrame((now) => { last = now; requestAnimationFrame(tick); });
            const ms = await oce.switchTo(id);
            await new Promise((done) => setTimeout(done, 200));
            watching = false;
            return { from, to: id, ms: Math.round(ms), worstFrameMs: Math.round(worst), pipelinesBuilt: oce.stats().pipelines - before };
          }, id));
        }
      }
    } catch (error) {
      row.failure = error instanceof Error ? error.message : String(error);
      failed = true;
      await page.screenshot({ path: resolve(out, `failed-${style}.png`) }).catch(() => undefined);
    }
    if (errors.length) failed = true;
    await context.close();
  }
} finally {
  await browser.close();
  await server?.close();
  await rm(cache, { recursive: true, force: true });
}

await writeFile(resolve(out, "report.json"), JSON.stringify(report, null, 2));
if (args.json) console.log(JSON.stringify(report, null, 2));
else for (const r of report) {
  const s = r.stats;
  console.log(`${r.style}${r.time === null ? "" : ` t=${r.time}`}: ${r.failure ? `FAILED ${r.failure.split("\n")[0]}` : r.file}`);
  if (s) console.log(`  ${s.backend} ${s.tier} ${s.width}x${s.height}@${s.scale}  ${s.fps} fps  cpu ${s.cpuMs} ms${r.bench ? `  uncapped ${r.bench.ms.toFixed(2)} ms (worst ${r.bench.worst.toFixed(2)})` : ""}  ${s.draws} draws  ${s.triangles} tris  ${s.pipelines} pipelines  ready ${r.readyMs} ms`);
  if (s?.extra) console.log(`  ${Object.entries(s.extra).map(([k, v]) => `${k} ${v}`).join("  ")}`);
  for (const w of r.switches ?? []) console.log(`  switch ${w.from} to ${w.to}: ${w.ms} ms, worst frame ${w.worstFrameMs} ms, ${w.pipelinesBuilt} pipelines built`);
  for (const [k, v] of [["error", r.errors], ["warning", r.warnings]]) for (const line of new Set(v)) console.log(`  console ${k}: ${line.slice(0, 600)}`);
}
process.exitCode = failed ? 1 : 0;
