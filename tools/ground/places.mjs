#!/usr/bin/env node
/**
 * The fixed places of the Real look, shot in the running game: the same seed, spots, hours, people and blocks in every round, from places.json.
 *   node tools/ground/serve.mjs 5341
 *   node tools/ground/places.mjs --url http://127.0.0.1:5341/ --out captures/places --only meadow,cave
 *   --look real  --size 1920x1080  --tier high  --webgl  --phone (the small files, a phone's screen)  --files 512 (the small files on a large screen)
 *   --at x,y,z,yaw,pitch (a camera of its own)  --time 0.3  --put "block@x,y,z;..."  --bench 60  --tag text  --list  --places another.json  --ask "script whose answer is printed"
 * `eye` is the place of the camera itself, not of the feet. `floor` sets blocks on the ground below the eye, `also` builds what another place builds,
 * `dig` breaks the block in the middle by so much. Hours: 0 is dawn, .25 noon, .458 five in the afternoon, .5 dusk, .75 midnight.
 */
import { mkdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { QUIET } from "../quiet.mjs";
const here = dirname(fileURLToPath(import.meta.url)), o = {};
for (let i = 2; i < process.argv.length; i++) if (process.argv[i].startsWith("--")) { const n = process.argv[i + 1]; o[process.argv[i].slice(2)] = n === undefined || n.startsWith("--") ? true : process.argv[++i]; }
const file = JSON.parse(await readFile(typeof o.places === "string" ? resolve(o.places) : resolve(here, "places.json"), "utf8")), look = o.look ?? "real", out = resolve(o.out ?? "captures/places");
const own = o.at ? [{ name: o.name ?? "at", eye: o.at.split(",").slice(0, 3).map(Number), look: o.at.split(",").slice(3).map(Number), time: 0.2 }] : null;
const chosen = (own ?? file.places.filter((p) => !o.only || String(o.only).split(",").includes(p.name))).map((p) => ({ ...p, time: Number(o.time ?? p.time) }));
if (o.list) { for (const p of file.places) console.log(p.name, p.eye.join(","), p.look.join(","), p.time); process.exit(0); }
if (typeof o.url !== "string") throw new Error("Say which server: --url http://127.0.0.1:<port>/");
if (!chosen.length) throw new Error("No such place");
const [width, height] = (o.phone ? "844x390" : o.size ?? "1920x1080").split("x").map(Number);
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true, args: [QUIET, "--enable-unsafe-webgpu", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--hide-scrollbars", ...(process.platform === "darwin" ? ["--use-angle=metal"] : [])] });
let bad = false;
try {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: o.phone ? 2 : 1, ...(o.phone ? { hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36" } : {}) });
  const page = await context.newPage(), said = new Set();
  page.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !m.location().url.endsWith("favicon.ico")) { const t = `${m.type()}: ${m.text().slice(0, 1200)}`; if (!said.has(t)) { said.add(t); console.log(t); } if (m.type() === "error") bad = true; } });
  page.on("pageerror", (e) => { console.log(`thrown: ${(e.stack ?? e.message).slice(0, 1500)}`); bad = true; });
  const first = chosen[0], url = new URL(o.url);
  for (const [k, v] of Object.entries({ play: "workshop", style: look, seed: String(file.seed), clean: "1", debug: "1", clock: String(file.clock), pos: first.eye.join(","), time: String(first.time), ...(o.phone ? {} : { tier: o.tier ?? "high" }), ...(o.files ? { stuff: String(o.files) } : {}), ...(o.webgl ? { backend: "webgl" } : {}) })) url.searchParams.set(k, v);
  const t0 = Date.now(); await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => window.__oce !== undefined, null, { timeout: 60000 }); await page.evaluate(() => window.__oce.ready);
  await page.waitForFunction(() => window.__game?.stage === "play", null, { timeout: 60000 });
  // The game goes on as always; only the eye, the hour and who stands about are taken from the list. Pictures are judged at full size.
  await page.evaluate(async () => {
    const g = window.__game, c = window.__oce.core, r = c.resolution, { skyAt } = await import("/src/render/core/sky-clock.ts"), frame = g.playFrame.bind(g);
    const keep = () => { if (!r.enabled && r.scale === 1) return; r.enabled = false; r.scale = 1; c.styles.resize(c.size.width, c.size.height, 1); };
    g.playFrame = (session, dt) => {
      const f = frame(session, dt), p = window.__place;
      if (!p) return f;
      const pl = session.sim.player, [x, y, z] = p.eye; Object.assign(pl, { x, y: y - 1.62, z, px: x, py: y - 1.62, pz: z, vx: 0, vy: 0, vz: 0, peak: y, flying: true, health: 20, air: 300 });
      const me = f.actors.filter((a) => a.id === pl.id).map((a) => ({ ...a, ...(p.own ?? {}) }));
      return { ...f, ...skyAt(p.time), dayPhase: p.time, hush: p.hush ?? 0, camera: { x, y, z, yaw: (p.look[0] * Math.PI) / 180, pitch: (p.look[1] * Math.PI) / 180, fov: p.fov ?? 70 }, underwater: false, actors: [...(p.hand ? me : []), ...(p.actors ?? [])], drops: [], target: p.target ?? null, held: p.held ?? null, firstPerson: p.hand ?? false };
    };
    window.__keep = setInterval(keep, 100);
  });
  console.log(`ready after ${Date.now() - t0} ms, files ${await page.evaluate(() => window.__oce.stats().extra.stuff ?? "?")}`);
  const strange = Object.keys(o).filter((k) => !["url", "out", "only", "look", "size", "tier", "webgl", "phone", "files", "at", "name", "time", "put", "bench", "tag", "wait", "list", "places", "ask"].includes(k)); if (strange.length) throw new Error(`Unknown option: ${strange.join(", ")}`);
  const NONE = [null, null, null, null];
  for (const p of chosen) {
    const actors = (p.actors ?? []).map((a, i) => ({ id: 900 + i, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, action: "idle", actionTime: 1.3, stride: 0.4, held: null, hurt: 0, tint: (i * 0.37) % 1, worn: NONE, ...a, yaw: ((a.yaw ?? 0) * Math.PI) / 180 }));
    await page.evaluate((q) => { window.__place = q; window.__oce.hold({ time: q.time }); }, { ...p, actors });
    await page.waitForTimeout(500);
    await page.waitForFunction(() => { const s = window.__game.land.world.progress; return s.total > 0 && s.done >= s.total; }, null, { timeout: 60000 });
    const put = [...[...(file.places.find((q) => q.name === p.also)?.put ?? []), ...(p.put ?? [])].flatMap(fill), ...(await page.evaluate((list) => (list ?? []).map(([b, x, z]) => { const w = window.__game.land.world; let y = Math.floor(window.__place.eye[1]); while (y > 1 && !(w.get(x, y - 1, z) & 1023)) y--; return `${b}@${x},${y},${z}`; }), p.floor)), ...(typeof o.put === "string" ? o.put.split(";").flatMap(fill) : [])];
    if (put.length) { const n = await page.evaluate((b) => window.__oce.build(b), put); if (n < put.length) console.log(`${p.name}: ${n} of ${put.length} blocks set`); }
    await page.waitForTimeout((put.length ? 2600 : 1400) + Number(o.wait ?? p.wait ?? 0) * 1000);
    // Light that is traced a little each frame needs pictures to settle, not seconds: on a busy machine few of them fit into a second.
    // Blocks put down far from the eye are found by a sweep over the land that takes 512 pictures (occupancy.ts).
    await page.evaluate((n) => new Promise((done) => { const step = () => (n-- > 0 ? requestAnimationFrame(step) : done()); step(); }), put.length ? 700 : 400);
    if (p.dig !== undefined) await page.evaluate(() => {
      // The block in the middle of the picture, and the side of it that the eye meets.
      const p = window.__place, w = window.__game.land.world, a = (p.look[0] * Math.PI) / 180, b = (p.look[1] * Math.PI) / 180, d = [-Math.sin(a) * Math.cos(b), Math.sin(b), -Math.cos(a) * Math.cos(b)]; let was = p.eye.map(Math.floor);
      for (let t = 0; t < 6; t += 0.01) { const c = p.eye.map((v, i) => Math.floor(v + d[i] * t)); if (w.get(...c) & 1023) { const i = [0, 1, 2].find((k) => c[k] !== was[k]) ?? 1; p.target = { x: c[0], y: c[1], z: c[2], face: i * 2 + (was[i] > c[i] ? 0 : 1), dig: p.dig }; return; } was = c; }
    }).then(() => page.waitForTimeout(500));
    const name = `${p.name}${look === "real" ? "" : `-${look}`}${o.webgl ? "-webgl" : ""}${o.phone ? "-phone" : ""}${o.files ? `-${o.files}` : ""}${o.tag ? `-${o.tag}` : ""}.png`;
    await page.screenshot({ path: resolve(out, name), timeout: 120000 });
    const s = await page.evaluate(() => window.__oce.stats()), b = o.bench ? await page.evaluate((n) => window.__oce.benchmark(n), o.bench === true ? 60 : Number(o.bench)) : null;
    console.log(`${name}  ${s.backend} ${s.width}x${s.height} draws ${s.draws} tris ${s.triangles} cpu ${s.cpuMs}${b ? ` uncapped ${b.ms.toFixed(2)} ms` : ""}`);
    if (o.ask) console.log(JSON.stringify(await page.evaluate(String(o.ask))));
  }
  await context.close();
} finally { await browser.close(); }
process.exitCode = bad ? 1 : 0;

/** "block@x,y,z" or "block:variant@x..x2,y..y2,z..z2", every cell of the box. */
function fill(text) {
  const [what, where] = text.split("@"), ranges = where.split(",").map((r) => r.split("..").map(Number)), all = [];
  const run = ([a, b = a]) => Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => Math.min(a, b) + i);
  for (const x of run(ranges[0])) for (const y of run(ranges[1])) for (const z of run(ranges[2])) all.push(`${what}@${x},${y},${z}`);
  return all;
}
