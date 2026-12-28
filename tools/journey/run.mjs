#!/usr/bin/env node
/**
 * How many minutes the first evening takes, played by a bot with a person's inputs, without a browser.
 *   node tools/journey/run.mjs 7 40-52       the worlds of these seeds
 */
import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const dir = await mkdtemp(join(tmpdir(), "oc-journey-")), out = join(dir, "cli.mjs");
try {
  await build({ entryPoints: [join(dirname(fileURLToPath(import.meta.url)), "cli.ts")], bundle: true, platform: "node", format: "esm", target: "node22", outfile: out, logLevel: "warning" });
  await import(pathToFileURL(out).href);
} finally { await rm(dir, { recursive: true, force: true }); }
