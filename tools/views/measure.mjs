#!/usr/bin/env node
/**
 * Measures how bright the frames of a folder are, and how far the four styles lie apart in each view.
 *   node tools/views/measure.mjs captures/hush
 * Luma is 0 to 255 (0.2126 R + 0.7152 G + 0.0722 B of the picture as shown): median, 5th and 95th percentile. Spread is
 * (brightest median - darkest median) / brightest median. A line that misses a target of docs/ARCHITECTURE.md ends
 * with what is wrong. The set is read from the file name and the report beside it: noon 110 to 165, and up to 180 where
 * snow lies, for snow in the sun is white and must not be greyed to please a number; a Hush night 25 to 45; a clear
 * night with a lit Waylamp in it 45 to 58; the caves 28 to 60; spread at most 30 percent, whatever the hour.
 * What a view shows comes from the lists of views in this folder (seed-*.json): its region, and the blocks put into it.
 * Options: --json   --set noon|dusk|hush|night (when the names do not tell)   --strict (exit code 1 on a miss)
 */
import { readFile, readdir } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";

const flags = ["json", "strict", "help"], o = { dirs: [] }, argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (!a.startsWith("--")) o.dirs.push(a);
  else if (flags.includes(a.slice(2))) o[a.slice(2)] = true;
  else if (a === "--set" && ["noon", "dusk", "hush", "night"].includes(argv[i + 1])) o.set = argv[++i];
  else { console.error(`Unknown option: ${a}. Known: --json --strict --set noon|dusk|hush|night`); process.exit(2); }
}
if (o.help || !o.dirs.length) { console.log("measure.mjs folder... [--json] [--strict] [--set noon|dusk|hush|night]"); process.exit(o.help ? 0 : 2); }

/** Luma of every pixel of an 8 bit PNG, as a histogram. */
function histogram(png) {
  let at = 8, width = 0, height = 0, channels = 0;
  const parts = [];
  while (at < png.length) {
    const size = png.readUInt32BE(at), type = png.toString("latin1", at + 4, at + 8), body = png.subarray(at + 8, at + 8 + size);
    if (type === "IHDR") {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4); channels = { 2: 3, 6: 4 }[body[9]];
      if (body[8] !== 8 || !channels || body[12]) throw new Error("not a plain 8 bit colour PNG");
    } else if (type === "IDAT") parts.push(body);
    at += size + 12;
  }
  const raw = inflateSync(Buffer.concat(parts)), line = width * channels, bins = new Uint32Array(256);
  let above = new Uint8Array(line), row = new Uint8Array(line);
  for (let y = 0, p = 0; y < height; y++) {
    const filter = raw[p++];
    for (let x = 0; x < line; x++) {
      const a = x < channels ? 0 : row[x - channels], b = above[x], c = x < channels ? 0 : above[x - channels];
      let add = 0;
      if (filter === 1) add = a; else if (filter === 2) add = b; else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) { const q = a + b - c, da = Math.abs(q - a), db = Math.abs(q - b), dc = Math.abs(q - c); add = da <= db && da <= dc ? a : db <= dc ? b : c; }
      row[x] = raw[p++] + add;
    }
    for (let x = 0; x < line; x += channels) bins[Math.round(row[x] * 0.2126 + row[x + 1] * 0.7152 + row[x + 2] * 0.0722)]++;
    [above, row] = [row, above];
  }
  return { bins, count: width * height };
}
const share = ({ bins, count }, q) => { let sum = 0; for (let i = 0; i < 256; i++) { sum += bins[i]; if (sum >= count * q) return i; } return 255; };

/** Snowy views, and views that a lit Waylamp stands in, by name. */
const here = dirname(fileURLToPath(import.meta.url)), snowy = new Set(["snowy_peaks"]), lamplit = new Set();
for (const f of await readdir(here)) if (/^seed-\d+\.json$/.test(f)) for (const v of JSON.parse(await readFile(join(here, f), "utf8")).views) {
  if (v.region === "snowy_peaks") snowy.add(v.name);
  if (v.put?.some((b) => b.startsWith("waylamp_lit@"))) lamplit.add(v.name);
}
/** Lowest and highest median a view may have, or null where no target is agreed. */
const targetOf = (view, set) => {
  if (view === "caves") return [28, 60];
  if (set === "noon") return [110, snowy.has(view) ? 180 : 165];
  if (set === "night") return lamplit.has(view) ? [45, 58] : null;
  return set === "hush" ? [25, 45] : null;
};

const files = [];
for (const dir of o.dirs) for (const e of await readdir(resolve(dir), { recursive: true })) if (/(pixel|voxel|toon|real)[^/]*\.png$/.test(e) && !basename(e).startsWith("failed")) files.push([dir, join(resolve(dir), e)]);
/** Under the Hush or not: tools/shot.mjs writes the address of every picture into the report beside it. */
const reports = new Map();
const hushed = async (file) => {
  const at = join(dirname(file), "report.json");
  if (!reports.has(at)) reports.set(at, await readFile(at, "utf8").then(JSON.parse, () => []));
  const row = reports.get(at).find((r) => r.file && basename(r.file) === basename(file));
  return row ? /[?&]play=journey/.test(row.url) && row.time > 0.5 : /hush/.test(file);
};
const groups = new Map();
for (const [dir, file] of files.sort((a, b) => (a[1] < b[1] ? -1 : 1))) {
  const name = basename(file, ".png"), [, before, style, after] = /^(.*?)(pixel|voxel|toon|real)(.*)$/.exec(name), folder = relative(resolve(dir), dirname(file)) || basename(dirname(file));
  const key = `${o.dirs.length > 1 ? `${basename(resolve(dir))}/` : ""}${folder} ${`${before}${after}`.replace(/^-/, "")}`.trim(), h = histogram(await readFile(file));
  if (!groups.has(key)) groups.set(key, { view: folder.split("/").at(-1), time: Number(/t([\d.]+?)(?:-|$)/.exec(after)?.[1] ?? NaN), hush: await hushed(file), rows: [] });
  groups.get(key).rows.push({ style, median: share(h, 0.5), low: share(h, 0.05), high: share(h, 0.95) });
}

const ORDER = ["pixel", "voxel", "toon", "real"], report = [];
let missed = 0;
for (const [key, g] of groups) {
  const set = o.set ?? (g.hush ? "hush" : g.time === 0.25 ? "noon" : g.time === 0.48 ? "dusk" : g.time > 0.52 && g.time < 0.96 ? "night" : "other");
  const target = targetOf(g.view, set);
  g.rows.sort((a, b) => ORDER.indexOf(a.style) - ORDER.indexOf(b.style));
  const medians = g.rows.map((r) => r.median), top = Math.max(...medians), spread = top ? (top - Math.min(...medians)) / top : 0;
  const wrong = target ? g.rows.filter((r) => r.median < target[0] || r.median > target[1]).map((r) => `${r.style} ${r.median < target[0] ? "too dark" : "too bright"}`) : [];
  if (g.rows.length > 1 && spread > 0.3) wrong.push("styles too far apart");
  if (wrong.length) missed++;
  report.push({ view: key, set, target, spread: Math.round(spread * 100), styles: g.rows, wrong });
}
if (o.json) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`${"view".padEnd(34)}${"set".padEnd(6)}${ORDER.map((s) => s.padEnd(15)).join("")}spread   median (5th-95th)`);
  for (const r of report) {
    const cell = (s) => { const v = r.styles.find((x) => x.style === s); return (v ? `${v.median} (${v.low}-${v.high})` : "-").padEnd(15); };
    console.log(`${r.view.padEnd(34)}${r.set.padEnd(6)}${ORDER.map(cell).join("")}${`${r.spread}%`.padEnd(9)}${r.wrong.join(", ")}`);
  }
  console.log(`${report.length} views, ${missed} miss a target`);
}
if (o.strict && missed) process.exitCode = 1;
