#!/usr/bin/env node
/**
 * Pictures of the Real look from fixed places, one Chrome, one page: node tools/ground/shoot.mjs --url http://127.0.0.1:5341/ --view meadow,bank --form a,b --time 0.2 --out captures/ground
 *   --size 1920x1080  --tier high  --webgl  --phone  --query a=b&c=d  --put "block@x,y,z;..."  --at x,y,z,yaw,pitch (instead of --view)  --aim (the marks of the aimed block)  --bench 60  --parts (what each part costs: the frame with it and without it)  --wait 2
 */
import { mkdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { QUIET } from "../quiet.mjs";
const here = dirname(fileURLToPath(import.meta.url)), o = {};
for (let i = 2; i < process.argv.length; i++) if (process.argv[i].startsWith("--")) { const n = process.argv[i + 1]; o[process.argv[i].slice(2)] = n === undefined || n.startsWith("--") ? true : process.argv[++i]; }
const { views } = JSON.parse(await readFile(resolve(here, "views.json"), "utf8")), out = resolve(o.out ?? "captures/ground"), base = o.url ?? "http://127.0.0.1:5341/";
const chosen = o.at ? [{ name: o.name ?? "at", pos: o.at.split(",").slice(0, 3).map(Number), look: o.at.split(",").slice(3).map(Number) }] : views.filter((v) => !o.view || o.view.split(",").includes(v.name));
const [width, height] = (o.phone ? "844x390" : o.size ?? "1920x1080").split("x").map(Number), forms = String(o.form ?? "b").split(","), times = String(o.time ?? "0.2").split(",");
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true, args: [QUIET, "--enable-unsafe-webgpu", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--hide-scrollbars", ...(process.platform === "darwin" ? ["--use-angle=metal"] : [])] });
let bad = false;
try {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: o.phone ? 2 : 1, ...(o.phone ? { hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36" } : {}) });
  const page = await context.newPage(), said = new Set();
  page.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !m.location().url.endsWith("favicon.ico")) { const t = `${m.type()}: ${m.text().slice(0, 1500)}`; if (!said.has(t)) { said.add(t); console.log(t); } if (m.type() === "error") bad = true; } });
  page.on("pageerror", (e) => { console.log(`thrown: ${(e.stack ?? e.message).slice(0, 1500)}`); bad = true; });
  const v0 = chosen[0], url = new URL("src/render/core/dev/index.html", base);
  for (const [k, v] of Object.entries({ style: o.style ?? "real", world: "real", warm: "0", clean: o.aim ? "0" : "1", tier: o.tier ?? "high", seed: "7", pos: v0.pos.join(","), look: v0.look.join(","), time: times[0], clock: o.clock ?? "12", ground: forms[0], ...(o.webgl ? { backend: "webgl" } : {}), ...Object.fromEntries(new URLSearchParams(o.query === true ? "" : o.query ?? "")) })) url.searchParams.set(k, v);
  const t0 = Date.now(); await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 100000 });
  await page.waitForFunction(() => window.__oce !== undefined, null, { timeout: 100000 }); await page.evaluate(() => window.__oce.ready);
  // A busy machine makes the game draw fewer pixels. Pictures are judged at full size.
  await page.evaluate(() => { const c = window.__oce.core, r = c.resolution; r.enabled = false; r.scale = 1; c.styles.resize(c.size.width, c.size.height, 1); }); console.log(`ready after ${Date.now() - t0} ms`);
  for (const v of chosen) {
    await page.evaluate(([p, l]) => { const c = window.bench.cam; Object.assign(c, { x: p[0], y: p[1], z: p[2], yaw: (l[0] * Math.PI) / 180, pitch: (l[1] * Math.PI) / 180, fov: 70 }); }, [v.pos, v.look]);
    if (v.fov ?? o.fov) await page.evaluate((f) => { window.bench.cam.fov = f; }, Number(v.fov ?? o.fov));
    await page.waitForTimeout(400); await page.waitForFunction(() => { const p = window.bench.world.progress; return !p || (p.total > 0 && p.done >= p.total); }, null, { timeout: 100000 });
    const put = [...(v.put ?? []), ...(typeof o.put === "string" ? o.put.split(";") : [])];
    if (put.length) { await page.evaluate((b) => window.__oce.build(b), put); await page.waitForTimeout(1500); }
    for (const time of times) for (const form of forms) {
      await page.evaluate(([t, f]) => { window.bench.setPhase(t); window.__oce.hold({ clock: 12, time: t }); window.__ground?.(f); }, [Number(time), form]);
      await page.waitForTimeout(1600 + Number(o.wait ?? 0) * 1000);
      const file = resolve(out, `${v.name}-${o.style ?? "real"}-${form}-t${time}${o.webgl ? "-webgl" : ""}${o.phone ? "-phone" : ""}${o.tag ? `-${o.tag}` : ""}.png`);
      await page.screenshot({ path: file });
      const s = await page.evaluate(() => window.__oce.stats());
      const b = o.bench ? await page.evaluate((n) => window.__oce.benchmark(n), o.bench === true ? 60 : Number(o.bench)) : null;
      console.log(`${file}\n  draws ${s.draws} tris ${s.triangles} regions ${s.regions} cpu ${s.cpuMs}${b ? ` uncapped ${b.ms.toFixed(2)} ms` : ""} | ${Object.entries(s.extra).map(([k, x]) => `${k} ${x}`).join(" ")}`);
      if (o.parts) {
        // Turned on and off by turns, so that other programs on the machine weigh on both alike.
        const parts = { ground: "^(ground|real-ground)", blades: "^real-meadow", crowns: "^real-crowns", plants: "^real-plants" }, line = [];
        for (const [name, find] of Object.entries(parts)) {
          const gain = await page.evaluate(async ([re]) => {
            const scene = window.__oce.core.styles.get("real").scene, hit = [], test = new RegExp(re); scene.traverse((x) => { if (test.test(x.name) && x.parent && !test.test(x.parent.name)) hit.push(x); });
            const was = hit.map((x) => x.visible), diffs = [];
            for (let i = 0; i < 7; i++) { const a = await window.__oce.benchmark(24); hit.forEach((x) => { x.visible = false; }); const b = await window.__oce.benchmark(24); hit.forEach((x, k) => { x.visible = was[k]; }); diffs.push(a.ms - b.ms); }
            diffs.sort((a, b) => a - b); return [hit.length, diffs[3]];
          }, [find]);
          line.push(`${name} ${gain[1].toFixed(2)} ms (${gain[0]})`);
        }
        console.log(`  parts: ${line.join("  ")}`);
      }
    }
  }
  await context.close();
} finally { await browser.close(); }
process.exitCode = bad ? 1 : 0;
