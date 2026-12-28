#!/usr/bin/env node
/**
 * The longest single step of the simulation, and who spent it. Plays small scenes in Node, without a browser.
 *   node tools/ticks/run.mjs                          every scene
 *   node tools/ticks/run.mjs flock storm --seeds=7,42 some scenes on some worlds
 *   --room        the same scenes in the room's own simulation, where light is worked out inside the step
 *   --top=3       how many of the longest steps are taken apart
 *   --cold=4      new processes that play the scene once each, 0 for none
 * Every scene is played several times from the start. All rounds do the same work, so the shortest time a step ever took is its
 * own: the rest is a busy machine. "cold" is the same for processes that have never run the code, as a page that was just
 * opened: what is more there is the engine getting to know the code. Land is loaded between steps and timed apart.
 */
import { build } from "esbuild";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const here = dirname(fileURLToPath(import.meta.url)), sim = resolve(here, "../../src/sim"), argv = process.argv.slice(2);
const flags = Object.fromEntries(argv.filter((a) => a.startsWith("--")).map((a) => { const [k, v] = a.slice(2).split("="); return [k, v ?? "1"]; }));

/** Puts a clock around every function that src/sim exports, for the round that asks who spent the time. */
const clocks = {
  name: "clocks",
  setup(b) {
    b.onLoad({ filter: /\.ts$/ }, async (a) => {
      if (!a.path.startsWith(sim) || ["num.ts", "variants.ts", "tuning.ts", "clock.ts"].includes(basename(a.path))) return undefined;
      const names = [];
      let text = await readFile(a.path, "utf8");
      text = text.replace(/^export function (\w+)/gm, (_, name) => { names.push(name); return `function ${name}$own`; });
      text += names.map((n) => `\nexport function ${n}(...a: any[]): any { const c = (globalThis as any).tickClock; if (!c) return (${n}$own as any)(...a); c.enter("${n}"); try { return (${n}$own as any)(...a); } finally { c.leave(); } }`).join("");
      return { contents: text, loader: "ts" };
    });
  },
};

if (flags.child) {
  const { alone } = await import(pathToFileURL(flags.child).href), [name, seed] = argv.filter((a) => !a.startsWith("--"));
  await new Promise((done) => process.stdout.write(JSON.stringify(alone(name, Number(seed), !!flags.room)), done));
  process.exit(0);
}
const dir = await mkdtemp(join(tmpdir(), "oc-ticks-"));
try {
  const load = async (name, plugins) => {
    const outfile = join(dir, `${name}.mjs`);
    await build({ entryPoints: [join(here, "cli.ts")], bundle: true, platform: "node", format: "esm", target: "node22", outfile, logLevel: "warning", plugins });
    return import(pathToFileURL(outfile).href);
  };
  const plain = await load("plain", []), clocked = await load("clocked", [clocks]);
  const child = async (name, seed) => JSON.parse((await promisify(execFile)(process.execPath, [fileURLToPath(import.meta.url), `--child=${join(dir, "plain.mjs")}`, ...(flags.room ? ["--room"] : []), name, String(seed)], { maxBuffer: 1 << 26 })).stdout);
  await plain.main(argv.filter((a) => !a.startsWith("--")), flags, clocked, child);
} finally { await rm(dir, { recursive: true, force: true }); }
