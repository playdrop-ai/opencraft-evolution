/**
 * Captures the twelve gameplay screenshots. The illustrated covers stay in place by default.
 *
 *   env -u NODE_USE_SYSTEM_CA node tools/listing/shoot.mjs
 *   ... --draft            half the size, quick. Goes to listing-draft/ in the work folder unless --out says something else
 *   ... --only <names>     some of them, by name and with commas between: pixel-landscape,toon-portrait or hero-landscape
 *   ... --source <folder>  the game in this folder instead of this project
 *   ... --out <folder>     write there instead of listing/ of this project
 *   ... --tries            instead of the pictures, small sheets with each one beside those that lost against it
 *   ... --texts            no pictures: prints what the store page says about the screenshots, as its fields want it
 *
 * hero.mjs holds two alternate in-engine covers. Select those explicitly with --only and --out. All shots use one
 * frozen copy of the game, taken when the command starts, so nobody's work in the project gets into half of them. At the end
 * every file is looked at again: size, format, direction and weight. The command ends with 1 when a file is wrong or missing.
 *
 * What it works with, copies of the game and takes, goes to $OC_FILM_DIR, or to the system's folder for such things.
 */
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { REPO, printOf } from "../film/lib/print.mjs";
import * as hero from "./hero.mjs";
import { faults, lookAt } from "./lib.mjs";
import * as screens from "./screens.mjs";

const { HEROES } = hero, { SCREENS } = screens, SCENES = { ...HEROES, ...SCREENS };

function read(args) {
  const options = {}, FLAGS = ["draft", "tries", "texts"], VALUES = ["only", "source", "out"];
  for (let i = 0; i < args.length; i++) {
    const key = args[i].replace(/^--/, "");
    if (args[i].startsWith("--") && FLAGS.includes(key)) options[key] = true;
    else if (args[i].startsWith("--") && VALUES.includes(key) && args[i + 1] && !args[i + 1].startsWith("--")) options[key] = args[++i];
    else throw new Error(`Cannot read "${args[i]}". Known: ${[...FLAGS.map((f) => `--${f}`), "--only <names>", "--source <folder>", "--out <folder>"].join(", ")}`);
  }
  const known = Object.keys(SCENES), names = options.only ? options.only.split(",").map((n) => basename(n.trim(), ".png")).filter(Boolean) : Object.keys(SCREENS), wrong = names.filter((n) => !known.includes(n));
  if (wrong.length) throw new Error(`There is no picture ${wrong.join(", ")}. Known: ${known.join(", ")}`);
  if (options.source && !existsSync(join(options.source, "src/main.ts"))) throw new Error(`There is no game in ${options.source}`);
  return { ...options, names };
}

/** Lines of cells as a table, the first line is its head. */
const table = (rows) => { const wide = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length))); return rows.map((r) => r.map((c, i) => c.padEnd(wide[i])).join("  ").trimEnd()).toSpliced(1, 0, wide.map((n) => "-".repeat(n)).join("  ")).join("\n"); };

async function run() {
  const { draft = false, source, names, ...options } = read(process.argv.slice(2)), began = Date.now(), say = (text) => console.log(`${String(Math.round((Date.now() - began) / 1000)).padStart(4)} s  ${text}`);
  if (options.texts) { console.log(JSON.stringify(screens.texts(), null, 2)); return true; }
  const work = resolve(process.env.OC_FILM_DIR ?? join(tmpdir(), "opencraft-film"), "listing"), out = resolve(options.out ?? (draft || options.tries ? join(work, "../listing-draft") : join(REPO, "listing")));
  await mkdir(work, { recursive: true }); await mkdir(out, { recursive: true });
  const print = await printOf(work, { renew: true, source: resolve(source ?? REPO) }), rows = [], done = new Map();
  // One kind after the other: together they would open more windows than a machine likes.
  const kinds = [[screens, names.filter((n) => SCREENS[n])], [hero, names.filter((n) => HEROES[n])]].filter(([, only]) => only.length);
  try {
    if (options.tries) { for (const [kind, only] of kinds) for (const file of await kind.tries({ print, work, out, only, say })) say(file); return true; }
    for (const [kind, only] of kinds) {
      try { for (const m of await kind.make({ print, work, out, only, draft, say })) done.set(m.name, m); } catch (error) { for (const name of only) if (!done.has(name)) done.set(name, { error: error.message }); }
    }
    for (const name of names) {
      const { file, size } = SCENES[name], path = join(out, file), made = done.get(name), seen = await lookAt(path), bad = made.error ? [made.error.split("\n")[0]] : await faults(path, size.map((v) => (draft ? v / 2 : v)), name.split("-").at(-1));
      rows.push([file, seen ? `${seen.width}x${seen.height}` : "-", seen ? "PNG" : "-", seen ? `${(seen.bytes / 1024).toFixed(0)} KiB` : "-", made.error ? "-" : made.far ? `within ${made.far}, ${made.psnr.toFixed(1)} dB` : "every bit", bad.length ? `WRONG: ${bad.join(", ")}` : "good"]);
    }
  } finally { await print.close(); }
  console.log(`\n${table([["file", "size", "format", "weight", "colours", "check"], ...rows])}\n\n${out}\nprint ${print.name}, ${((Date.now() - began) / 1000).toFixed(0)} s`);
  return rows.every((r) => r.at(-1) === "good");
}
// Node may stay open for a while after the work is done, see tools/film/film.mjs.
try { process.exit((await run()) ? 0 : 1); } catch (error) { console.error(`\n${error.message}`); process.exit(1); }
