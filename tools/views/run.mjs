#!/usr/bin/env node
/**
 * Finds the standard camera positions for a seed and writes them next to this file.
 *   node tools/views/run.mjs 7
 * With --lamps it keeps the views it finds there and only looks for the two lit ones again, so older frames stay comparable.
 * A view that was picked by hand carries "kept": true in the file and survives every search. --force throws those away too.
 * Shoot one of them with tools/shot.mjs: --seed 7 --pos x,y,z --look yaw,pitch --style pixel,voxel,toon,real
 */
import { build } from "esbuild";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), lamps = process.argv.includes("--lamps"), force = process.argv.includes("--force"), given = process.argv.slice(2).filter((a) => !a.startsWith("--")), seed = Number(given[0] ?? 7), dir = await mkdtemp(join(tmpdir(), "oc-views-"));
try {
  const outfile = join(dir, "scout.mjs");
  await build({ entryPoints: [join(here, "scout.ts")], bundle: true, platform: "node", format: "esm", target: "node22", outfile, logLevel: "warning" });
  const { keepPicked, relight, scout } = await import(pathToFileURL(outfile).href), file = join(here, `seed-${seed}.json`);
  const read = async () => JSON.parse(await readFile(file, "utf8")).views.map(({ kept, ...v }) => (kept && !force ? { ...v, kept } : v));
  // No file yet is fine for a first search. A file that cannot be read is not: writing over it would lose what was picked.
  const before = lamps ? await read() : await read().catch((e) => { if (e.code === "ENOENT") return []; throw e; });
  const views = lamps ? relight(seed, before) : keepPicked(before, scout(seed, Number(given[1] ?? 5)));
  const kept = views.filter((v) => v.kept).map((v) => v.name);
  if (kept.length) console.log(`Picked by hand and left alone: ${kept.join(", ")}. Look for them again with --force.`);
  await writeFile(file, `${JSON.stringify({ seed, views }, null, 1)}\n`);
  for (const v of views) console.log(v.name.padEnd(12), v.region.padEnd(12), "pos", v.pos.join(","), "look", v.look.join(","), v.kept ? "picked by hand" : `score ${v.score}`);
} finally { await rm(dir, { recursive: true, force: true }); }
