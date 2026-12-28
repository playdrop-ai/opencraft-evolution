#!/usr/bin/env node
/**
 * How dangerous a night is. People of four kinds, in three dresses, spend one night on the meadow of many worlds, without a browser.
 *   node tools/nights/run.mjs                                    every kind of person and dress in the open, on twelve worlds
 *   node tools/nights/run.mjs --place=open,fence,house           where the night is spent
 *   --skill=careful,average --dress=bare,iron                    who, and in what
 *   --seeds=1-24 --day=0 --sword=stone_sword --bread=6           which worlds, which night (0 is the first), what is in the bar
 *   --jobs=6                                                     processes side by side
 *   --json                                                       every night on a line of its own
 */
import { build } from "esbuild";
import { fork } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith("--")).map((a) => { const [k, v] = a.slice(2).split("="); return [k, v ?? "1"]; }));
if (process.send) {
  const { night } = await import(pathToFileURL(process.argv[2]).href);
  process.on("message", (o) => { if (!o) process.exit(0); process.send({ ...o, ...night(o) }); });
  process.send("ready");
} else {
  const seeds = (flags.seeds ?? "1-12").split(",").flatMap((s) => { const [a, b = a] = s.split("-").map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); });
  const list = (v, all) => (v ? v.split(",") : all), dir = await mkdtemp(join(tmpdir(), "oc-nights-")), outfile = join(dir, "people.mjs"), orders = [];
  for (const place of list(flags.place, ["open"])) for (const skill of list(flags.skill, ["careless", "average", "careful", "runner"])) for (const dress of list(flags.dress, ["bare", "leather", "iron"])) for (const seed of seeds)
    orders.push({ seed, skill, dress, place, day: Number(flags.day ?? 0), sword: flags.sword ?? "stone_sword", bread: Number(flags.bread ?? 6) });
  try {
    await build({ entryPoints: [join(here, "people.ts")], bundle: true, platform: "node", format: "esm", target: "node22", outfile, logLevel: "warning" });
    const done = [], left = [...orders].sort((a, b) => a.seed - b.seed);
    await Promise.all(Array.from({ length: Math.min(Number(flags.jobs ?? 6), orders.length) }, () => new Promise((end, fail) => {
      const c = fork(fileURLToPath(import.meta.url), [outfile]);
      c.on("message", (m) => { if (m !== "ready") { done.push(m); if (flags.json) console.log(JSON.stringify(m)); } const o = left.shift(); c.send(o ?? null); });
      c.on("exit", (code) => (code ? fail(new Error(`a night broke off with ${code}`)) : end()));
    })));
    const mean = (l, f) => l.reduce((n, o) => n + f(o), 0) / (l.length || 1), mid = (l) => [...l].sort((a, b) => a - b)[l.length >> 1] ?? NaN;
    console.log("place  who       dress    lived   minute it ended (middle)  harm/min  lowest  beaten  monsters within 42: mean, most, after one   harm by");
    for (const place of list(flags.place, ["open"])) for (const skill of list(flags.skill, ["careless", "average", "careful", "runner"])) for (const dress of list(flags.dress, ["bare", "leather", "iron"])) {
      const l = done.filter((o) => o.place === place && o.skill === skill && o.dress === dress), dead = l.filter((o) => !o.lived), by = {};
      for (const o of l) for (const [k, v] of Object.entries(o.by)) by[k] = (by[k] ?? 0) + v;
      const all = Object.values(by).reduce((a, b) => a + b, 0) || 1;
      console.log(`${place.padEnd(6)} ${skill.padEnd(9)} ${dress.padEnd(8)} ${String(l.length - dead.length).padStart(2)}/${String(l.length).padEnd(3)} ${(dead.length ? mid(dead.map((o) => o.minute)).toFixed(1) : "-").padStart(12)} ${(mean(l, (o) => o.harm) / mean(l, (o) => o.minute)).toFixed(1).padStart(20)} ${mean(l, (o) => o.low).toFixed(1).padStart(7)} ${mean(l, (o) => o.beaten).toFixed(1).padStart(7)} ${mean(l, (o) => o.mean).toFixed(1).padStart(14)} ${String(Math.max(...l.map((o) => o.crowd))).padStart(6)} ${mean(l, (o) => o.after).toFixed(1).padStart(8)}      ${Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${Math.round(v / all * 100)}%`).join(", ")}`);
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
}
