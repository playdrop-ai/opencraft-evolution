#!/usr/bin/env node
/**
 * Plays dusk and dawn at one place, one style after the other, and says how much the picture changes from one frame to
 * the next. The clock is exact: nothing moves but the hour, so whatever jumps, the light did it.
 *   node tools/views/evening.mjs                    all four styles, about a minute
 *   node tools/views/evening.mjs --style real --webgl --strict
 * For a second before and after the moment in which the moon takes over from the sun it takes every sixtieth of a second,
 * around that a step of `--step` seconds. The coarse step that stands out most is then played again in sixtieths, so a
 * jolt at any other time is found as well.
 * The picture is laid out in cells of 8 x 8 pixels. `light` is how much their luma (0 to 255) changes, `colour` how much
 * the two other axes of YCbCr do, both as the mean over all cells, so a shadow that jumps to the other side counts even
 * when the picture stays as bright as it was. `sky` is the same over the cells in which no block stands.
 * Options:
 *   --url address   a page of the built game (default: a dev server of its own)      --out dir   keep pictures there
 *   --style a,b     --webgl     --seed 7     --pos x,y,z     --look yaw,pitch     --put "lantern@x,y,z"
 *   --step 0.5      seconds between coarse frames        --hush 0..1    how thick the Hush lies, default none
 *   --at dusk|dawn  one of the two only                  --json
 *   --strict        exit code 1 when a frame differs from the one before it by more than 1.5 in light or colour
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { QUIET } from "../quiet.mjs";

const VALUES = ["url", "out", "style", "seed", "pos", "look", "put", "step", "hush", "at"], SWITCHES = ["webgl", "json", "strict", "help"], o = {}, argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const key = argv[i].slice(2);
  if (SWITCHES.includes(key)) o[key] = true;
  else if (VALUES.includes(key) && argv[i + 1] !== undefined) o[key] = argv[++i];
  else { console.error(`Unknown option or no value: ${argv[i]}. Known: ${[...VALUES, ...SWITCHES].map((k) => `--${k}`).join(" ")}`); process.exit(2); }
}
if (o.help) { console.log((await readFile(fileURLToPath(import.meta.url), "utf8")).split("*/")[0]); process.exit(0); }

const DAY = 20 * 60, LIMIT = 1.5, root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
/** The hours to play, and in them the moment of the handover: the sun 0.02 below the horizon, see src/sim/clock.ts. */
const under = Math.asin(0.02) / (Math.PI * 2);
const parts = [{ name: "dusk", from: 0.44, to: 0.56, swap: 0.5 + under }, { name: "dawn", from: 0.94, to: 1.06, swap: 1 - under }].filter((p) => !o.at || p.name === o.at);

const cache = join(root, `node_modules/.vite-evening-${process.pid}`);
let server = null, base = o.url;
if (!base) {
  server = await (await import("vite")).createServer({ root, logLevel: "error", cacheDir: cache, server: { host: "127.0.0.1", port: 5257, hmr: false, watch: null } });
  await server.listen(); base = `http://127.0.0.1:${server.httpServer.address().port}/`;
}
const flags = [QUIET, "--enable-unsafe-webgpu", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"];
if (process.platform === "darwin") flags.push("--use-angle=metal");
const browser = await chromium.launch({ channel: "chrome", headless: true, args: flags }), report = [];
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } }), url = new URL(base);
  page.on("pageerror", (e) => console.error(e.message));
  for (const [k, v] of Object.entries({ style: "pixel", seed: o.seed ?? 7, pos: o.pos ?? "336.5,52.62,96.5", look: o.look ?? "75,8", time: 0.44, clock: 12, clean: 1, tier: "high", ...(o.webgl ? { backend: "webgl" } : {}) })) url.searchParams.set(k, v);
  await page.goto(url.href); await page.waitForFunction(() => window.__oce); await page.evaluate(() => window.__oce.ready);
  if (o.put) { await page.evaluate((b) => window.__oce.build(b), o.put.split(";")); await page.waitForTimeout(2500); }
  await page.evaluate(({ hush, DAY }) => {
    const oce = window.__oce, { core } = oce, draw = core.render.bind(core), run = (window.evening = {});
    // The picture keeps its size, however busy the machine is.
    core.resolution.sample = () => false; core.autoTier = false; core.resolution.scale = 1; core.resized = true;
    let base = null, own = false;
    core.render = (f) => { base = f; if (!own) draw(f); };
    run.switchTo = async (style) => { own = false; await oce.switchTo(style); while (!base) await new Promise((r) => setTimeout(r, 20)); own = true; };
    const shot = () => core.readPicture();
    // three draws a shadow map once in a frame of the page, and here many pictures fit into one: each counts as a frame of its own.
    const frame = (phase, dt) => { core.device.renderer._nodes.nodeFrame.update(); oce.hold({ clock: 12, time: phase % 1 }); draw({ ...base, dt }); };
    /** Cells in which the ray through their middle meets no block. */
    run.open = (w, h) => {
      const c = base.camera, out = [], tall = Math.tan((c.fov * Math.PI) / 360), ahead = [-Math.sin(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), -Math.cos(c.yaw) * Math.cos(c.pitch)];
      const right = [Math.cos(c.yaw), 0, -Math.sin(c.yaw)], up = [Math.sin(c.yaw) * Math.sin(c.pitch), Math.cos(c.pitch), Math.cos(c.yaw) * Math.sin(c.pitch)];
      for (let y = 4; y < h; y += 8) for (let x = 4; x < w; x += 8) {
        const nx = ((x / w) * 2 - 1) * tall * (w / h), ny = (1 - (y / h) * 2) * tall, d = ahead.map((a, i) => a + right[i] * nx + up[i] * ny), l = Math.hypot(...d);
        let free = d[1] / l > 0.08;
        for (let t = 1; free && t < 170; t += 0.7) if (core.land.get(Math.floor(c.x + (d[0] / l) * t), Math.floor(c.y + (d[1] / l) * t), Math.floor(c.z + (d[2] / l) * t))) free = false;
        out.push(free);
      }
      return out;
    };
    const cells = ({ width: w, height: h, data }) => {
      const across = w >> 3, down = h >> 3, row = data.length / h, out = new Float32Array(across * down * 3);
      for (let y = 0; y < down * 8; y++) for (let x = 0; x < across * 8; x++) {
        const i = y * row + x * 4, r = data[i], g = data[i + 1], b = data[i + 2], l = 0.2126 * r + 0.7152 * g + 0.0722 * b, c = ((y >> 3) * across + (x >> 3)) * 3;
        out[c] += l / 64; out[c + 1] += (b - l) / 1.8556 / 64; out[c + 2] += (r - l) / 1.5748 / 64;
      }
      return out;
    };
    let sky = null;
    const apart = (a, b) => {
      const s = [0, 0, 0, 0]; let n = 0, m = 0;
      for (let i = 0; i < a.length; i += 3) {
        const light = Math.abs(a[i] - b[i]), colour = Math.hypot(a[i + 1] - b[i + 1], a[i + 2] - b[i + 2]);
        s[0] += light; s[1] += colour; n++; if (sky[i / 3]) { s[2] += light; s[3] += colour; m++; }
      }
      return [s[0] / n, s[1] / n, s[2] / Math.max(1, m), s[3] / Math.max(1, m)];
    };
    // A style that steadies its edges moves them by a hair in a cycle of eight frames, also when nothing happens. What a standing
    // clock shows at the same place of the cycle is taken off, so that only the evening is left.
    const cycle = 8;
    const mean = (a) => { let l = 0; for (let i = 0; i < a.length; i += 3) l += a[i]; return l / (a.length / 3); };
    /** Plays the phases one after the other, `dt` seconds of the style's own time each. The first is held until all has settled. */
    run.play = async (phases, dt) => {
      if (hush !== null) oce.stage({ hush });
      for (let i = 0; i < 80; i++) frame(phases[0], 0.1);
      const rest = [];
      for (let i = 0; i < cycle; i++) { frame(phases[0], 0); rest.push(cells(await shot())); }
      let last = null, count = 0; const out = [];
      for (const phase of phases) {
        // Between coarse steps the picture plays on unseen: what a style works out over several frames gets them here as well.
        const from = out.length ? out.at(-1).phase : phase, parts = Math.max(1, Math.round((phase - from) * DAY * 30));
        for (let i = 1; i < parts; i++) frame(from + ((phase - from) * i) / parts, 1 / 30);
        frame(phase, dt);
        count += parts; const p = await shot(); sky ??= run.open(p.width, p.height);
        const now = cells(p), still = rest[(count - 1) % cycle]; for (let i = 0; i < now.length; i++) now[i] += rest[0][i] - still[i];
        out.push({ phase, mean: mean(now), change: last ? apart(now, last) : [0, 0, 0, 0] }); last = now;
      }
      return { rows: out, sky: sky.filter(Boolean).length / sky.length };
    };
    run.look = async (phase) => {
      frame(phase, 1 / 60); const { width, height, data } = await shot(), c = Object.assign(document.createElement("canvas"), { width, height }), row = data.length / height, flat = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) flat.set(data.subarray(y * row, y * row + width * 4), y * width * 4);
      for (let i = 3; i < flat.length; i += 4) flat[i] = 255;
      c.getContext("2d").putImageData(new ImageData(flat, width, height), 0, 0); return c.toDataURL("image/png").split(",")[1];
    };
  }, { hush: o.hush === undefined ? null : Number(o.hush), DAY });

  const FRAME = 1 / 60 / DAY, step = Number(o.step ?? 0.5), KINDS = ["light", "colour", "sky light", "sky colour"];
  for (const style of (o.style ?? "pixel,voxel,toon,real").split(",")) {
    await page.evaluate((s) => window.evening.switchTo(s), style);
    for (const part of parts) {
      const play = (list, dt) => page.evaluate(([l, d]) => window.evening.play(l, d), [list, dt]);
      const line = (from, to, by) => Array.from({ length: Math.round((to - from) / by) + 1 }, (_, i) => from + i * by);
      const coarse = await play(line(part.from, part.to, step / DAY), 1 / 30), fine = (await play(line(part.swap - 60 * FRAME, part.swap + 60 * FRAME, FRAME), 1 / 60)).rows;
      // How much a step stands out from the ones beside it. The handover itself has been played already.
      const c = coarse.rows, out = c.map((r, i) => (i < 2 || i > c.length - 2 || Math.abs(r.phase - part.swap) * DAY < 1 + step ? 0 : Math.max(...r.change.map((v, k) => v - Math.max(c[i - 1].change[k], c[i + 1].change[k])))));
      const odd = c[out.indexOf(Math.max(...out))], again = (await play(line(odd.phase - (step + 0.2) / DAY, odd.phase + 0.2 / DAY, FRAME), 1 / 60)).rows, frames = [...fine, ...again];
      const most = (rows, k) => rows.reduce((a, b) => (b.change[k] > a.change[k] ? b : a));
      const told = (rows) => KINDS.map((name, k) => { const r = most(rows, k); return { name, change: r.change[k], phase: r.phase % 1 }; });
      report.push({ style, part: part.name, frames: told(frames), coarse: told(c), mean: c.filter((_, i) => i % Math.max(1, Math.round(6 / step)) === 0).map((r) => Math.round(r.mean)), sky: coarse.sky, rows: c });
      if (o.out) {
        await mkdir(resolve(o.out), { recursive: true });
        for (const at of [part.from, part.swap - 12 / DAY, part.swap - 3 / DAY, part.swap - FRAME, part.swap + FRAME, part.swap + 3 / DAY, part.swap + 12 / DAY, part.to]) {
          await play([at], 1 / 60); await writeFile(join(resolve(o.out), `${style}-${part.name}-${(at % 1).toFixed(5)}${o.webgl ? "-webgl" : ""}.png`), Buffer.from(await page.evaluate((p) => window.evening.look(p), at), "base64"));
        }
      }
    }
  }
} finally {
  await browser.close(); await server?.close();
  if (server) await rm(cache, { recursive: true, force: true });
}
let missed = false;
if (o.json) console.log(JSON.stringify(report, null, 1));
else {
  const cell = ({ change, phase }) => `${change.toFixed(2)} at ${phase.toFixed(5)}`.padEnd(18);
  console.log(`${o.webgl ? "WebGL 2" : "WebGPU"}, sky ${Math.round(report[0].sky * 100)} % of the picture. Largest change, and the day phase it falls on\n${"".padEnd(30)}${["light", "colour", "sky light", "sky colour"].map((t) => t.padEnd(18)).join("")}`);
  for (const r of report) {
    console.log(`${`${r.style} ${r.part}`.padEnd(12)}${"one frame".padEnd(18)}${r.frames.map(cell).join("")}`);
    console.log(`${"".padEnd(12)}${`${Number(o.step ?? 0.5)} s`.padEnd(18)}${r.coarse.map(cell).join("")}`);
    console.log(`${"".padEnd(12)}mean luma every 6 s: ${r.mean.join(" ")}`);
  }
}
for (const r of report) if (r.frames.some((f) => f.change > LIMIT)) missed = true;
if (o.strict && missed) process.exitCode = 1;
