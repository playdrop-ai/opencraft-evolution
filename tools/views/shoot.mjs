#!/usr/bin/env node
/**
 * Shoots the standard viewpoints in every style, a few browsers at a time.
 *   node tools/views/shoot.mjs --url http://127.0.0.1:5301/ --out captures/hush --hush --lanes 2
 *
 * The usual sets (one hour, one device; they can be joined):
 *   --noon     day phase 0.25, the default          --phone    phone profile, 844x390 at 2x
 *   --dusk     day phase 0.48                       --webgl    the WebGL 2 fallback
 *   --hush     day phase 0.75 under a full Hush, with the lit camp 45 m away
 *   --lamps    the two views of lit lamps only: the lit Waylamp on a clear night, the lit camp in the Hush
 * Options:
 *   --url address   --out dir    --seed 7    --style pixel,voxel,toon,real    --view plains,water
 *   --time 0.25     --lanes 4    --size 1280x720    --wait s (default 3 under the Hush, 10 in the caves, so exposure can settle)
 * Views that bring their own hour (waylamp_lit, camp_lit) are left out of --noon and --dusk unless --view names them.
 * Anything after -- goes to tools/shot.mjs as it is, for example: -- --bench 60
 * Measure a folder with tools/views/measure.mjs.
 */
import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const VALUES = ["url", "out", "seed", "style", "view", "time", "lanes", "size", "wait"], SWITCHES = ["noon", "dusk", "hush", "lamps", "phone", "webgl", "help"];
const here = dirname(fileURLToPath(import.meta.url)), argv = process.argv.slice(2), cut = argv.indexOf("--");
const own = cut < 0 ? argv : argv.slice(0, cut), rest = cut < 0 ? [] : argv.slice(cut + 1), o = {};
const stop = (why) => { console.error(`${why}\nKnown: ${[...SWITCHES.map((k) => `--${k}`), ...VALUES.map((k) => `--${k} value`)].join("  ")}\nWhat follows -- goes to tools/shot.mjs.`); process.exit(2); };
for (let i = 0; i < own.length; i++) {
  const [key, given] = own[i].startsWith("--") ? own[i].slice(2).split(/=(.*)/s) : [""];
  if (SWITCHES.includes(key) && given === undefined) o[key] = true;
  else if (VALUES.includes(key)) {
    const value = given ?? own[++i];
    if (value === undefined || value.startsWith("--")) stop(`--${key} needs a value`);
    o[key] = value;
  } else stop(`Unknown option: ${own[i]}`);
}
if (o.help) { console.log((await readFile(fileURLToPath(import.meta.url), "utf8")).split("*/")[0]); process.exit(0); }
const hours = ["noon", "dusk", "hush", "lamps"].filter((k) => o[k]);
if (hours.length > 1 || (hours.length && o.time)) stop(`Pick one hour: ${[...hours.map((k) => `--${k}`), ...(o.time ? ["--time"] : [])].join(" and ")}`);

const { seed, views } = JSON.parse(await readFile(join(here, `seed-${o.seed ?? 7}.json`), "utf8")), wanted = o.view?.split(",");
const missing = wanted?.filter((w) => !views.some((v) => v.name === w)) ?? [];
if (missing.length) stop(`No view called ${missing.join(", ")}. Views: ${views.map((v) => v.name).join(", ")}`);
const queue = views.filter((v) => (wanted ? wanted.includes(v.name) : o.lamps ? v.time !== undefined : v.time === undefined || (o.hush && v.hush))), out = resolve(o.out ?? "captures/views");
const time = o.time ?? (o.dusk ? "0.48" : o.hush ? "0.75" : "0.25");
await mkdir(out, { recursive: true });

const shoot = (v) => new Promise((done) => {
  // A view with an hour of its own keeps it, and says itself whether the Hush lies on it.
  const hush = v.time === undefined ? Boolean(o.hush) : Boolean(v.hush), wait = o.wait ?? (v.region === "caves" ? "10" : hush || v.put ? "3" : null);
  const args = [join(here, "..", "shot.mjs"), "--seed", String(seed), "--pos", v.pos.join(","), "--look", v.look.join(","), "--style", o.style ?? "pixel,voxel,toon,real",
    "--time", String(v.time ?? time), "--clock", "12", "--size", o.size ?? "1280x720", "--clean", "--out", join(out, v.name), ...(o.url ? ["--url", o.url] : []),
    ...(hush ? ["--query", "play=journey"] : []), ...(wait ? ["--wait", wait] : []), ...(v.put ? ["--put", v.put.join(";")] : []), ...(o.phone ? ["--phone"] : []), ...(o.webgl ? ["--webgl"] : []), ...rest];
  const child = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"] });
  let text = "";
  for (const s of [child.stdout, child.stderr]) s.on("data", (d) => { text += d; });
  child.on("close", (code) => { console.log(`${v.name}: ${code === 0 ? "ok" : `exit ${code}\n${text.slice(-600)}`}`); if (code) process.exitCode = 1; done(); });
});
await Promise.all(Array.from({ length: Number(o.lanes ?? 4) }, async () => { while (queue.length) await shoot(queue.shift()); }));
