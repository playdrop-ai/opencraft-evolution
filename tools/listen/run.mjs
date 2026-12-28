#!/usr/bin/env node
/**
 * Listens to the game without ears: renders sound offline, measures it and draws it. Nothing here says that something
 * sounds good, only what was measured.
 *
 *   node tools/listen/run.mjs clips [filter] [--keep]   every clip whose id matches: table, sheets of spectrograms; --keep also writes one WAV and picture each
 *   node tools/listen/run.mjs moods [plan ...]          pieces of music through the game's own voices and hall, in Chrome
 *   node tools/listen/run.mjs scene [evening]           a scripted scene through the real director: whole mix, and effects, ambience, music alone
 *                                                       scenes: evening (5 min), daywork (2 min), storm (a fight around a lamp), deep (the last one, with the
 *                                                       ending), worst (30 s, all sliders at the top); --only skips the stems, --log says what happened when
 *   node tools/listen/run.mjs live [--wait ms]          a real press on a real context after a title of so many ms (2500): what the page waits for, and when it is
 *                                                       heard. Each case in a browser of its own, because only the first context of a browser is slow; also with a CPU six times slower
 *   node tools/listen/run.mjs game [seconds]            the real game in Chrome with real keys: which events arrive, what the director answers, errors
 *   node tools/listen/run.mjs life                      eight scenes in a row in one life of the store, without a browser: what is dropped, what is silent, how much
 *                                                       memory. --slow 6 is the processor of the worker, six times slower than this machine (the default)
 *   node tools/listen/run.mjs back                      the way back, in Chrome with a CPU six times slower: opening a packed clip against making it again
 *   node tools/listen/run.mjs session [hours]           what the score does over an evening: music and quiet by mood, pieces, longest stretches
 *   node tools/listen/run.mjs hear [part ...]            half an hour of ordinary play through a model of the ear, in Chrome: how loud hands, creatures, air and music
 *                                                       are against each other, what is covered, what stands out, what is sharp; on a phone and on headphones.
 *                                                       Each part leaves a small file in --out and is not heard again unless it is named
 *   node tools/listen/run.mjs hour [chapter ...]        an hour of ordinary play in a room of eight, through the real rules, messages and director: what was told and not
 *                                                       heard, what begins at once, comes back at once or runs like a clock. --mix also renders each chapter in
 *                                                       Chrome, whole mix, and looks for clicks; --keep keeps the sound; --secs n is less than five minutes of each,
 *                                                       --only music (or effects, ambience) is that part alone
 *   node tools/listen/run.mjs check [file.wav ...]      our meter against ffmpeg's
 *
 *   --out dir   default captures/listen                 --seed n    another evening
 */
import { build } from "esbuild";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { QUIET } from "../quiet.mjs";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, "../.."), argv = process.argv.slice(2);
const flags = {}, words = [];
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith("--")) { const k = argv[i].slice(2); flags[k] = k === "out" || k === "seed" || k === "slow" || k === "wait" || k === "secs" || (k === "only" && /^(music|effects|ambience)$/.test(argv[i + 1] ?? "")) ? argv[++i] : true; } else words.push(argv[i]);
const mode = words.shift() ?? "help", out = resolve(root, flags.out ?? "captures/listen"), seed = Number(flags.seed ?? 5);
if (mode === "help") { console.log((await readFile(fileURLToPath(import.meta.url), "utf8")).split("*/")[0].replace(/^.*\n\/\*\*\n/, "").replace(/^ \* ?/gm, "")); process.exit(0); }
const dir = await mkdtemp(join(tmpdir(), "oc-listen-"));
const n1 = (v) => (v < -99 ? "  -inf" : v.toFixed(1).padStart(6));
let browser = null, server = null;
// A time limit from outside (perl -e 'alarm ...') would leave Chrome behind without anybody who closes it.
process.once("SIGALRM", async () => { console.error("out of time"); await browser?.close().catch(() => {}); await rm(dir, { recursive: true, force: true }); process.exit(142); });

/** Chrome with the harness page. What the page renders comes back as raw samples. */
async function open(tool) {
  await build({ entryPoints: { page: join(here, "page.ts"), worker: join(root, "src/audio/worker.ts") }, bundle: true, format: "esm", target: "es2022", outdir: dir, logLevel: "warning" });
  const takes = new Map(), type = { "content-type": "text/javascript" };
  server = createServer(async (q, a) => {
    const url = new URL(q.url, "http://x");
    if (url.pathname === "/put") { 
      const parts = [], ask = (k) => url.searchParams.get(k), total = Number(ask("total")); for await (const p of q) parts.push(p); const all = Buffer.concat(parts);
      if (ask("at") === "0") { const f = new Float32Array(total); takes.set(ask("name"), { rate: Number(ask("rate")), channels: [f.subarray(0, total / 2), f.subarray(total / 2)], f }); }
      takes.get(ask("name")).f.set(new Float32Array(all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength)), Number(ask("at"))); a.end("ok"); return;
    }
    if (url.pathname === "/page.js") a.writeHead(200, type).end(await readFile(join(dir, "page.js"))); else if (url.pathname === "/worker.ts") a.writeHead(200, type).end(await readFile(join(dir, "worker.js")));
    else if (url.pathname === "/") a.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><title>listen</title><button id=go style='position:fixed;left:20px;top:20px;width:200px;height:80px'>go</button><script type=module src=/page.js></script>"); else a.writeHead(404).end();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { chromium } = await import("playwright-core");
  /** Also with the rule for sound that a visitor meets: none before a press. */
  const fresh = async (more = []) => {
    await browser?.close(); browser = await chromium.launch({ channel: "chrome", headless: true, args: [QUIET, "--mute-audio", ...more] });
    const page = await browser.newPage(); page.on("pageerror", (e) => console.log("page error:", e.message)); page.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) console.log("page:", m.text()); });
    await page.goto(`http://127.0.0.1:${server.address().port}/`); await page.waitForFunction(() => !!window.listen); return page;
  };
  return { page: await fresh(), takes, tool, fresh };
}
const save = async (tool, name, sound, notes) => { await writeFile(join(out, `${name}.wav`), tool.wav(sound)); await writeFile(join(out, `${name}.png`), tool.spectrogram(sound, `${name}  ${notes}`, 1500, 420).png()); };
const row = (name, r) => `${name.padEnd(26)} ${n1(r.integrated)} ${n1(r.shortTerm)} ${n1(r.momentary)} ${n1(r.truePeak)} ${n1(r.dc)} | ${["sub", "low", "mid", "high", "air"].map((k) => r.bands[k].toFixed(0).padStart(4)).join(" ")} | mono ${r.monoLoss.toFixed(1)}  phone ${r.phoneLoss.toFixed(1)}`;
const HEAD = `${"".padEnd(26)}      I      S      M     TP     DC |  sub  low  mid high  air`;

try {
  await mkdir(out, { recursive: true });
  await build({ entryPoints: [join(here, "cli.ts")], bundle: true, platform: "node", format: "esm", target: "node22", outfile: join(dir, "cli.mjs"), logLevel: "warning" });
  const tool = await import(pathToFileURL(join(dir, "cli.mjs")).href);
  if (mode === "clips") tool.clips(new RegExp(words[0] ?? "."), out, !!flags.keep);
  else if (mode === "moods") {
    const { page, takes } = await open(tool), names = words.length ? words : tool.PLANS.map((p) => p.name); console.log(HEAD);
    for (const name of names) {
      const file = `music-${name.replace(/ /g, "-")}`, info = await page.evaluate(([p, f, s]) => window.listen.piece(p, f, s), [name, file, seed]), sound = takes.get(file), r = tool.measure(sound);
      await save(tool, file, sound, `${r.integrated.toFixed(1)} lufs`); console.log(`${row(name, r)} | ${info.seconds.toFixed(0)} s, ${info.notes} notes, rendered in ${(info.took / 1000).toFixed(1)} s`);
    }
  } else if (mode === "scene") {
    const { page, takes } = await open(tool), which = words[0] ?? "evening", top = { master: 1, music: 1, effects: 1, ambience: 1 };
    const stems = which === "worst" ? { full: top } : flags.only ? { full: {} } : { full: {}, effects: { music: 0, ambience: 0 }, ambience: { music: 0, effects: 0 }, music: { effects: 0, ambience: 0 } };
    console.log(HEAD); let log = null;
    for (const [stem, levels] of Object.entries(stems)) {
      const name = `scene-${which}-${stem}`, t = await page.evaluate(([w, n, l, s]) => window.listen.scene(w, n, l, s), [which, name, levels, seed]), sound = takes.get(name), r = tool.measure(sound); log ??= t.log;
      await save(tool, name, sound, `${r.integrated.toFixed(1)} lufs ${r.truePeak.toFixed(1)} dbtp`); console.log(`${row(name, r)} | rendered in ${(t.took / 1000).toFixed(1)} s, most voices ${t.most.busy}, most memory ${(t.most.bytes / 1e6).toFixed(1)} MB, started ${t.stats.started}, refused ${t.stats.refused}, clips made ${t.stats.made}, dropped ${t.stats.dropped}, made again ${t.stats.again ?? "?"}, slowest frame ${t.slow.toFixed(1)} ms`);
      if (stem !== "worst") { const c = tool.curve(sound), per = 30, parts = []; for (let i = 0; i < sound.channels[0].length / sound.rate / per; i++) parts.push(tool.integrated({ ...sound, channels: sound.channels.map((x) => x.subarray(i * per * sound.rate, (i + 1) * per * sound.rate)) }).toFixed(1)); console.log(`${"".padEnd(26)}  each ${per} s: ${parts.join(" ")}`); void c; }
    }
    if (flags.log) console.log(log.join("\n"));
  } else if (mode === "live") {
    const { fresh } = await open(tool);
    for (const [what, slow, threads] of [["worker", 1, true], ["worker, CPU 6 times slower", 6, true], ["no worker, CPU 6 times slower", 6, false]]) {
      const page = await fresh(["--autoplay-policy=document-user-activation-required"]), cdp = await page.context().newCDPSession(page); await cdp.send("Emulation.setCPUThrottlingRate", { rate: slow });
      const done = page.evaluate(([t, w]) => window.listen.live(t, w), [threads, Number(flags.wait ?? 2500)]); await page.waitForFunction(() => window.waiting === true); await page.click("#go"); console.log(what, JSON.stringify(await done));
    }
  } else if (mode === "game") {
    const { createServer: vite } = await import("vite"), cacheDir = resolve(root, `node_modules/.vite-listen-${process.pid}`), v = await vite({ root, logLevel: "error", cacheDir, server: { host: "127.0.0.1", port: 5397, hmr: false, watch: null } });
    try {
      await v.listen(); const { chromium } = await import("playwright-core"); browser = await chromium.launch({ channel: "chrome", headless: true, args: [QUIET, "--mute-audio", "--enable-unsafe-webgpu", "--ignore-gpu-blocklist"] });
      const page = await browser.newPage({ viewport: { width: 960, height: 540 } }), errors = []; page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(() => { const s = document.createElement("style"); s.textContent = "vite-error-overlay{display:none}"; document.documentElement?.append(s); });
      await page.goto(`${v.resolvedUrls.local[0]}?play=workshop&debug=1`); await page.waitForFunction(() => window.__game?.stage === "play", null, { timeout: 60000 }); await page.waitForTimeout(1500);
      await page.evaluate(() => {
        const a = window.__game.audio, seen = (window.heard = {}), cost = (window.cost = { sum: 0, max: 0, n: 0 }), event = a.event.bind(a), update = a.update.bind(a), play = a.play.bind(a);
        a.event = (e) => { seen[e.type] = (seen[e.type] ?? 0) + 1; event(e); }; a.update = (view) => { const t = performance.now(); update(view); const d = performance.now() - t; cost.sum += d; cost.n++; cost.max = Math.max(cost.max, d); };
        window.sounds = {}; a.play = (id, ...rest) => { const ok = play(id, ...rest); if (ok) window.sounds[id] = (window.sounds[id] ?? 0) + 1; return ok; };
      });
      await page.mouse.click(480, 270); const end = Date.now() + Number(words[0] ?? 25) * 1000; let i = 0;
      while (Date.now() < end) { const key = ["w", "w", "d", "a"][i++ % 4]; await page.keyboard.down(key); if (i % 3 === 0) await page.keyboard.press("Space"); await page.waitForTimeout(1200); await page.keyboard.up(key); await page.mouse.move(480 + (i % 5) * 20, 420); await page.mouse.down(); await page.waitForTimeout(1500); await page.mouse.up(); await page.mouse.click(480, 300, { button: "right" }); }
      console.log(JSON.stringify(await page.evaluate(() => ({ stats: window.__game.audio.stats(), events: window.heard, sounds: window.sounds, updateMs: { mean: +(window.cost.sum / window.cost.n).toFixed(3), max: +window.cost.max.toFixed(1), frames: window.cost.n } })), null, 1)); console.log("page errors:", errors.length ? [...new Set(errors)].join("\n") : "none");
    } finally { await browser?.close(); browser = null; await v.close(); await rm(cacheDir, { recursive: true, force: true }); }
  } else if (mode === "life") {
    console.log(await tool.lived(Number(flags.slow ?? 6), seed));
  } else if (mode === "back") {
    const { page } = await open(tool), cdp = await page.context().newCDPSession(page); await page.evaluate(() => window.listen.back()); await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    const rows = await page.evaluate(() => window.listen.back()), max = (r, k) => r.reduce((a, b) => (b[k] > a[k] ? b : a)), kinds = [...new Set(rows.map((r) => r.kind))]; console.log("milliseconds, slowest clip of each kind   open it   pack it   make it again");
    for (const k of kinds) { const r = rows.filter((x) => x.kind === k), a = max(r, "open"), b = max(r, "pack"), c = max(r, "make"); console.log(`${k.padEnd(10)} ${String(r.length).padStart(4)} clips ${" ".repeat(20)} ${a.open.toFixed(2).padStart(9)} ${b.pack.toFixed(2).padStart(9)} ${c.make.toFixed(1).padStart(9)}  (${a.id}, ${b.id}, ${c.id})`); }
  } else if (mode === "session") {
    console.log(tool.session(Number(words[0] ?? 2), seed));
  } else if (mode === "hear") {
    // Every part leaves a small file in --out, so half an hour can be heard in pieces: "hear camp still", later "hear", which hears what is missing.
    const names = tool.HALF_HOUR.map(([name]) => name), file = (name) => join(out, `heard-${name.replace(" ", "-")}.json`), have = new Set(await readdir(out).catch(() => []));
    const todo = names.map((name, i) => [name, i]).filter(([name]) => (words.length ? words.includes(name) : !have.has(`heard-${name.replace(" ", "-")}.json`)));
    if (todo.length) {
      const { page, takes } = await open(tool); await mkdir(out, { recursive: true });
      for (const [name, i] of todo) {
        const part = { name, seconds: 0, log: [], rows: { phone: {}, headphones: {} } };
        for (const stem of ["hands", "voices", "ambience", "music"]) {
          const take = `half-${i}-${stem}`, r = await page.evaluate(([n, s, f, seed]) => window.listen.stem(n, s, f, seed), [i, stem, take, seed + i]), sound = takes.get(take); takes.delete(take);
          part.seconds = r.seconds; if (stem === "hands") part.log = r.log; for (const on of ["phone", "headphones"]) part.rows[on][stem] = tool.ear(sound, on); if (flags.keep) await save(tool, take, sound, name);
        }
        await writeFile(file(name), JSON.stringify(tool.digest(part))); console.error(`${name}: ${part.seconds.toFixed(0)} s, ${part.log.length} sounds`);
      }
    }
    const parts = []; for (const name of names) if (!words.length || words.includes(name)) parts.push(JSON.parse(await readFile(file(name), "utf8").catch(() => "null")));
    console.log(tool.judge(parts.filter(Boolean)));
  } else if (mode === "hour") {
    if (!flags.mix) console.log(await tool.hourReport(words, seed));
    else {
      const { page, takes } = await open(tool); console.log(`${HEAD}   clicks`);
      for (const [i, c] of tool.HOUR.entries()) {
        if (words.length && !words.includes(c.name)) continue;
        const name = `hour-${c.name.replace(/ /g, "-")}`, secs = Math.min(c.seconds, Number(flags.secs ?? 1e9)), only = flags.only ? Object.fromEntries(["music", "effects", "ambience"].filter((k) => k !== flags.only).map((k) => [k, 0])) : {}, r = await page.evaluate(([w, n, s, l, v]) => window.listen.company(w, n, s, l, v), [i, name, seed, secs, only]), sound = takes.get(name), m = tool.measure(sound), found = tool.clicks(sound), low = Math.min(...tool.curve(sound, 3).slice(80)); takes.delete(name);
        console.log(`${row(c.name, m)} | ${String(found.length).padStart(4)}  ${secs} s in ${(r.took / 1000).toFixed(0)} s, quietest 3 s ${low.toFixed(1)}, most voices ${r.most}, turned away ${r.refused}`);
        for (const k of found.slice(0, 12)) console.log(`    ${k.t.toFixed(4)} s  jumps ${k.jump.toFixed(4)}, ${k.over.toFixed(0)} times what is around it, after ${r.log.filter(([t]) => t <= k.t + 0.003 && k.t - t < 0.12).slice(-6).map(([t, id]) => `${id} ${((k.t - t) * 1000).toFixed(0)} ms`).join(", ") || "nothing"}`);
        if (flags.keep) await save(tool, name, sound, `${m.integrated.toFixed(1)} lufs`);
      }
    }
  } else if (mode === "check") {
    const files = words.length ? words : (await readdir(out)).filter((f) => f.endsWith(".wav")).map((f) => join(out, f)); let ffmpeg = "ffmpeg"; try { execFileSync(ffmpeg, ["-version"], { stdio: "ignore" }); } catch { throw new Error("ffmpeg is not installed: there is nothing to compare with"); }
    console.log(`${"".padEnd(40)}  ours: I     TP    ffmpeg: I     TP`);
    for (const f of files) {
      const r = tool.measure(tool.unwav(await readFile(f))), e = spawnSync(ffmpeg, ["-nostats", "-hide_banner", "-i", f, "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8" }).stderr, end = e.slice(e.lastIndexOf("Summary"));
      console.log(`${f.split("/").pop().padEnd(40)} ${n1(r.integrated)} ${n1(r.truePeak)}          ${n1(Number(/I:\s+(-?[\d.]+)/.exec(end)?.[1]))} ${n1(Number(/Peak:\s+(-?[\d.]+)/.exec(end)?.[1]))}`);
    }
  } else throw new Error(`unknown mode ${mode}, try: node tools/listen/run.mjs help`);
} finally { await browser?.close(); server?.close(); await rm(dir, { recursive: true, force: true }); }
