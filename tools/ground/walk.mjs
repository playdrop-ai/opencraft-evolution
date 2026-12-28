#!/usr/bin/env node
/**
 * Real in motion: plays the routes of walks.json in the running game, a sixtieth of a second a picture, and keeps every picture. The game's own clock is
 * moved by hand, so a busy machine changes nothing but how long it takes. A player's hands walk, run, dig and turn, through the simulation as in play.
 *   node tools/ground/serve.mjs 5341
 *   node tools/ground/walk.mjs --url http://127.0.0.1:5341/ --out captures/walk [--only forest,dig]  [--phone]  [--webgl]  [--files 512]  [--tier high]  [--tag text]  [--seconds 2]  [--list]
 * Writes for each route <name>.mov (every bit of every picture), <name>.json (where the eye was, how long the page worked, what stood out), <name>-overview.png and,
 * where the route asks for it (`still`), <name>-<frame>-still.png: the same moment drawn again until it has settled, to hold a moving picture against.
 *   node tools/ground/walk.mjs look captures/walk/forest 120 [x,y,w,h] [--by 4] [--rows 3]    three pictures in a row at 100 %, below them how far each is from the one before, times `by`
 *   node tools/ground/walk.mjs over captures/walk/forest [from] [to] [every] [x,y,w,h]        pictures of a stretch side by side, small, or a part of them at 100 %
 * What the numbers mean: `moved` is how much the luma (0 to 255) of a pixel changes from one picture to the next, `back` how much of that is taken back by the
 * next picture, which is what the eye sees as shimmer, `jump` how far a square of 32 pixels changes more than in the pictures before and after, where the head turns evenly: something popped, or the arm went by.
 * They find places to look at. Whether it is a fault is decided by eye.
 * What a worker makes (land, materials) comes in real time and a picture takes about a second here, so it seems to come at once: for halts and late arrivals use hitch.mjs.
 */
import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { FrameWriter, ffmpeg } from "../film/lib/ff.mjs";
import { track } from "../film/lib/path.mjs";
import { QUIET } from "../quiet.mjs";

const here = dirname(fileURLToPath(import.meta.url)), o = {}, words = [];
for (let i = 2; i < process.argv.length; i++) { const a = process.argv[i], n = process.argv[i + 1]; if (!a.startsWith("--")) words.push(a); else o[a.slice(2)] = n === undefined || n.startsWith("--") ? true : process.argv[++i]; }
const strange = Object.keys(o).filter((k) => !["url", "out", "only", "phone", "webgl", "files", "tier", "tag", "list", "by", "rows", "seconds"].includes(k)); if (strange.length) throw new Error(`Unknown option: ${strange.join(", ")}`);
const file = JSON.parse(await readFile(resolve(here, "walks.json"), "utf8")), CELL = 32;
/** One picture of a film as a filter input: seeking to half a picture before it rules out rounding. */
const at = (film, frame, fps) => ["-ss", Math.max(0, (frame - 0.5) / fps).toFixed(5), "-i", `${film}.mov`];

if (words[0] === "look") {
  const [, film, frame, part] = words, { fps, width, height } = JSON.parse(await readFile(`${film}.json`, "utf8")), n = Number(o.rows ?? 3), f = Number(frame), [x, y, w, h] = part ? part.split(",").map(Number) : [Math.floor(width / 2) - 320, Math.floor(height / 2) - 270, 640, 540];
  const cut = Array.from({ length: n + 1 }, (_, i) => `[${i}:v]trim=end_frame=1,setpts=0,crop=${w}:${h}:${x}:${y},format=gbrp,split=3[a${i}][b${i}][c${i}]`), apart = Array.from({ length: n }, (_, i) => `[b${i}][c${i + 1}]blend=all_mode=difference,lutrgb=r='min(val*${o.by ?? 4},255)':g='min(val*${o.by ?? 4},255)':b='min(val*${o.by ?? 4},255)'[d${i}]`);
  const row = (name, from) => `${Array.from({ length: n }, (_, i) => `[${name}${i + from}]`).join("")}hstack=${n}`, out = `${film}-${frame}-look.png`;
  await ffmpeg([...Array.from({ length: n + 1 }, (_, i) => at(film, f - 1 + i, fps)).flat(), "-filter_complex", [...cut, ...apart, "[b" + n + "]nullsink", "[c0]nullsink", "[a0]nullsink", `${row("a", 1)}[top]`, `${row("d", 0)}[low]`, "[top][low]vstack"].join(";"), "-frames:v", "1", out]);
  console.log(`${out}  frames ${f}..${f + n - 1} at ${x},${y}, below: change since the picture before, times ${o.by ?? 4}`); process.exit(0);
}
if (words[0] === "over") {
  const [, film, a = "0", b = "1e9", every = "30", part] = words, { fps, width, height, frames } = JSON.parse(await readFile(`${film}.json`, "utf8")), end = Math.min(frames.length - 1, Number(b)), n = Math.floor((end - Number(a)) / Number(every)) + 1, [x, y, w, h] = part ? part.split(",").map(Number) : [0, 0, width, height], wide = part ? w : 480, across = Math.max(1, Math.min(n, Math.floor(1920 / wide))), out = `${film}-over-${a}.png`;
  await ffmpeg([...at(film, Number(a), fps), "-vf", `select='lte(n,${end - Number(a)})*not(mod(n,${every}))',crop=${w}:${h}:${x}:${y}${part ? "" : ",scale=480:-2:flags=area"},tile=${across}x${Math.ceil(n / across)}`, "-frames:v", "1", out]);
  console.log(`${out}  frames ${a}..${end}, every ${every}`); process.exit(0);
}
const walks = file.walks.filter((w) => !o.only || String(o.only).split(",").includes(w.name));
if (o.list) { for (const w of file.walks) console.log(w.name.padEnd(8), `${w.seconds} s`.padEnd(6), w.says); process.exit(0); }
if (typeof o.url !== "string") throw new Error("Say which server: --url http://127.0.0.1:<port>/");
if (!walks.length) throw new Error("No such route");
const out = resolve(o.out ?? "captures/walk"), tail = `${o.webgl ? "-webgl" : ""}${o.phone ? "-phone" : ""}${o.files ? `-${o.files}` : ""}${o.tag ? `-${o.tag}` : ""}`; await mkdir(out, { recursive: true });

// ---- What comes in ---------------------------------------------------------------------------------------------------
let take = null;
const hall = createServer(async (q, r) => { const parts = []; for await (const p of q) parts.push(p); const body = Buffer.concat(parts), ask = new URL(q.url, "http://walk").searchParams; try { await take?.(body, ask); r.statusCode = 200; } catch (e) { console.error(e.message); r.statusCode = 500; } r.end(); });
await new Promise((done) => hall.listen(0, "127.0.0.1", done)); const post = `http://127.0.0.1:${hall.address().port}/`;

/** Looks at the pictures as they come: three of them at a time tell what moved, what flickered and what popped. */
class Watch {
  constructor(w, h) { Object.assign(this, { w, h, cw: Math.ceil(w / CELL), ch: Math.ceil(h / CELL), old: null, older: null, rows: [], cells: [], flicker: new Float32Array((w >> 2) * (h >> 2)), n: 0 }); }
  see(px) {
    const { w, h, cw, old, older } = this, now = new Uint8Array(w * h), cells = new Float32Array(cw * this.ch), row = { mean: 0, moved: 0, back: 0 };
    let sum = 0, moved = 0, back = 0; const fw = w >> 2;
    for (let y = 0, i = 0; y < h; y++) { const cy = Math.floor(y / CELL) * cw, fy = y >> 2 < h >> 2 ? (y >> 2) * fw : -1; for (let x = 0; x < w; x++, i++) {
      const l = (54 * px[i * 4] + 183 * px[i * 4 + 1] + 19 * px[i * 4 + 2]) >> 8; now[i] = l; sum += l; if (!old) continue;
      const d = l - old[i], s = d < 0 ? -d : d; moved += s; cells[cy + (x >> 5)] += s; if (!older) continue;
      const e = old[i] - older[i]; if (d * e < 0) { const b = Math.min(s, e < 0 ? -e : e); back += b; if (fy >= 0 && x >> 2 < fw) this.flicker[fy + (x >> 2)] += b; } } }
    const all = w * h; Object.assign(row, { mean: +(sum / all).toFixed(2), moved: +(moved / all).toFixed(3) }); if (this.rows.length) this.rows.at(-1).back = +(back / all).toFixed(3);
    for (let i = 0; i < cells.length; i++) cells[i] /= CELL * CELL; this.rows.push(row); this.cells.push(cells); this.older = old; this.old = now; this.n++; return row;
  }
  /** Squares that change more in one picture than in those before and after, while the head turns evenly: `turns` holds the degrees of each picture. */
  jumps(turns, most = 12) {
    const { cells, cw } = this, found = [];
    for (let t = 2; t < cells.length - 1; t++) {
      if (Math.max(Math.abs(turns[t] - turns[t - 1]), Math.abs(turns[t] - turns[t + 1])) > 0.04) continue;
      let worst = 0, where = 0, many = 0; for (let i = 0; i < cells[t].length; i++) { const v = cells[t][i] - 1.3 * Math.max(cells[t - 1][i], cells[t + 1][i], 0.5); if (v > 2.5) many++; if (v > worst) { worst = v; where = i; } } if (worst > 2.5) found.push({ frame: t, by: +worst.toFixed(1), at: [(where % cw) * CELL, Math.floor(where / cw) * CELL], squares: many }); }
    return found.sort((a, b) => b.by * Math.sqrt(b.squares) - a.by * Math.sqrt(a.squares)).slice(0, most);
  }
}
const still = (px, w, h, name) => { const f = new FrameWriter({ size: [w, h], fps: 1, outputs: ["-frames:v", "1", "-pix_fmt", "rgb24", name] }); return f.write(px).then(() => f.end()); };

// ---- The page --------------------------------------------------------------------------------------------------------
/**
 * Runs before the game. Until hold() everything goes as always. After it, time stands: step() lets so many milliseconds pass and calls everybody who asked for the next
 * picture. Within a step the clock runs on by the real time spent, 15 ms at the most, or whoever works "for two milliseconds" would never find an end.
 */
const STEPS = () => {
  const real = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window); let held = false, now = 0, began = 0, off = 0, ids = 1e6, asked = new Map();
  performance.now = () => (held ? now + Math.min(15, real() - began) : real() + off);
  const plan = (id) => raf(() => { const f = asked.get(id); if (!held && f && asked.delete(id)) f(performance.now()); });
  // On WebGL 2 three asks for the next picture to see whether one that it reads back has come: `free` lets such questions through while time stands.
  let free = false;
  window.requestAnimationFrame = (f) => { const id = ++ids; if (held && free) { raf(() => f(now)); return id; } asked.set(id, f); if (!held) plan(id); return id; };
  window.cancelAnimationFrame = (id) => { asked.delete(id); };
  // Colours above white would be cut off in a film.
  const media = window.matchMedia.bind(window); window.matchMedia = (q) => (/dynamic-range/.test(q) ? media("not all") : media(q));
  window.__steps = {
    hold() { if (held) return; now = performance.now(); began = real(); held = true; }, release() { if (!held) return; now += 15; held = false; off = now - real(); for (const id of asked.keys()) plan(id); },
    async meanwhile(work) { free = true; try { return await work(); } finally { free = false; } },
    step(ms) { now += ms; began = real(); const due = [...asked.values()]; asked = new Map(); for (const f of due) f(now); return real() - began; },
  };
  // The other looks would warm up behind the walk and take its time.
  let hook; Object.defineProperty(window, "__oce", { configurable: true, get: () => hook, set: (v) => { hook = v; v.core.warmOthers = () => Promise.resolve(); } });
};
const [width, height] = o.phone ? [844, 390] : [1920, 1080];
const browser = await chromium.launch({ channel: "chrome", headless: true, args: [QUIET, "--enable-unsafe-webgpu", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--hide-scrollbars", "--mute-audio", "--force-color-profile=srgb", "--js-flags=--expose-gc", ...(process.platform === "darwin" ? ["--use-angle=metal"] : [])] });
let bad = false;
try {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: o.phone ? 2 : 1, ...(o.phone ? { hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36" } : {}) });
  const page = await context.newPage(), said = new Set(); page.setDefaultTimeout(600_000); await page.addInitScript(STEPS);
  page.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !m.location().url.endsWith("favicon.ico")) { const t = `${m.type()}: ${m.text().slice(0, 900)}`; if (!said.has(t)) { said.add(t); console.log(t); } if (m.type() === "error") bad = true; } });
  page.on("pageerror", (e) => { console.log(`thrown: ${(e.stack ?? e.message).slice(0, 1500)}`); bad = true; });
  const url = new URL(o.url), first = walks[0], [x, z] = first.at.length === 3 ? [first.at[0], first.at[2]] : first.at;
  for (const [k, v] of Object.entries({ play: "workshop", style: "real", seed: String(file.seed), debug: "1", pos: `${x},${first.at.length === 3 ? first.at[1] + 1.62 : 60},${z}`, time: String(first.time ?? 0.2), ...(o.phone ? {} : { tier: o.tier ?? "high" }), ...(o.files ? { stuff: String(o.files) } : {}), ...(o.webgl ? { backend: "webgl" } : {}) })) url.searchParams.set(k, v);
  const t0 = Date.now(); await page.goto(url.href, { waitUntil: "domcontentloaded" }); await page.waitForFunction(() => window.__oce !== undefined && window.__game?.stage === "play" && window.__game.core.running);
  const facts = await page.evaluate(async () => { window.__walk = await import("/tools/ground/walk-page.js"); return window.__walk.open(); }); console.log(`ready after ${Date.now() - t0} ms  ${JSON.stringify(facts)}`);
  const places = JSON.parse(await readFile(resolve(here, "places.json"), "utf8")).places, size = [facts.width, facts.height];
  for (const w of walks) {
    const name = `${w.name}${tail}`, film = resolve(out, name), t = Date.now();
    if (!w.early) { await page.evaluate(() => window.__game.core.styles.get("real").ground.stuff.load()); }
    const blocks = [...(places.find((p) => p.name === w.also)?.put ?? []), ...(w.put ?? [])].flatMap(fill), start = await page.evaluate(([q, b]) => window.__walk.prepare(q, b), [w, blocks]);
    const fps = facts.cap > 30 ? 60 : 30, writer = new FrameWriter({ file: `${film}.mov`, size, fps }), watch = new Watch(...size), hours = w.hours && track(w.hours, "linear"), frames = [], pictures = [];
    take = async (px, ask) => { if (ask.get("still")) { await still(px, ...size, `${film}-${pictures.length - 1}-still.png`); return; } await writer.write(px); pictures.push(watch.see(px)); };
    // What the first half second shows is the way into the scene, not the scene.
    for (let i = 0, n = Math.round((o.seconds ? Number(o.seconds) : w.seconds) * 60); i < n; i++) { const f = await page.evaluate(([u, k, how]) => window.__walk.play(u, k, how), [post, i, { hour: hours?.(i / 60), still: !!w.still?.includes(i) }]); if (f) frames.push(f); }
    take = null; await page.evaluate(() => window.__walk.finish()); await writer.end();
    const turns = frames.map(({ look: [a, b] }, i) => (i ? Math.hypot(((a - frames[i - 1].look[0] + 540) % 360) - 180, b - frames[i - 1].look[1]) : 0)), jumps = watch.jumps(turns), list = frames.map((f, i) => ({ ...f, ...pictures[i] })), cpu = list.map((f) => f.cpu).sort((a, b) => a - b), mean = (k) => list.reduce((s, f) => s + (f[k] ?? 0), 0) / list.length;
    await writeFile(`${film}.json`, JSON.stringify({ route: w.name, says: w.says, ...facts, fps, start, moved: +mean("moved").toFixed(3), back: +mean("back").toFixed(3), jumps, frames: list }));
    const most = watch.flicker.reduce((a, b) => Math.max(a, b), 1), grey = Buffer.alloc((size[0] >> 2) * (size[1] >> 2) * 4, 255); watch.flicker.forEach((v, i) => { grey[i * 4] = grey[i * 4 + 1] = grey[i * 4 + 2] = Math.min(255, (v / 16 / watch.n) * 25); }); await still(grey, size[0] >> 2, size[1] >> 2, `${film}-flicker.png`);
    await ffmpeg(["-i", `${film}.mov`, "-vf", `select='not(mod(n,${Math.max(1, Math.floor(list.length / 12))}))',scale=640:-2:flags=area,tile=3x4`, "-frames:v", "1", `${film}-overview.png`]);
    console.log(`${name.padEnd(14)} ${list.length} pictures in ${((Date.now() - t) / 1000).toFixed(0)} s  from ${start.feet.join(",")} to ${list.at(-1).eye.join(",")}  moved ${mean("moved").toFixed(2)}  back ${mean("back").toFixed(2)} (most in one place ${(most / 16 / watch.n).toFixed(1)})  page ${cpu[cpu.length >> 1]} ms, longest ${cpu.slice(-4).reverse().join(" ")}`);
    for (const j of jumps.slice(0, 6)) console.log(`    jump in picture ${j.frame}: ${j.by} at ${j.at.join(",")}, ${j.squares} squares`);
    const news = list.flatMap((f, i) => (i && f.pipelines !== list[i - 1].pipelines ? [`${i} (+${f.pipelines - list[i - 1].pipelines})`] : [])); if (news.length) console.log(`    new pipelines in picture ${news.join(" ")}`);
    for (const f of list.filter((q) => q.said)) console.log(`    picture ${f.frame}: ${f.said.join("; ")}`);
  }
  await context.close();
} finally { await browser.close(); hall.close(); }
process.exitCode = bad ? 1 : 0;

/** "block@x,y,z" or "block:variant@x..x2,y..y2,z..z2", every cell of the box, as in places.mjs. */
function fill(text) {
  const [what, where] = text.split("@"), ranges = where.split(",").map((r) => r.split("..").map(Number)), all = [], run = ([a, b = a]) => Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => Math.min(a, b) + i);
  for (const x of run(ranges[0])) for (const y of run(ranges[1])) for (const z of run(ranges[2])) all.push(`${what}@${x},${y},${z}`);
  return all;
}
