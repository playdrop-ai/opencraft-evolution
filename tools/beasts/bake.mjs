/**
 * Bakes the animals: node tools/beasts/bake.mjs [kinds, comma separated]. Needs Blender for one step and python3 with Pillow for the pictures.
 * For only the voxel models of selected animals, run node tools/beasts/bake.mjs sheep,shorn --voxel-only. No Blender or Python needed.
 * The three dangers are sculpted by Blender itself (dangers/sculpt.py), cloth and all. Casts four at a time into a work folder, then binds all that lies there into src/actors/beasts/data. Only needed when an animal changes.
 */
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync, gunzipSync } from "node:zlib";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, "../.."), work = resolve(root, "captures/beasts"), data = resolve(root, "src/actors/beasts/data");
const blender = process.env.BLENDER ?? "/Applications/Blender.app/Contents/MacOS/Blender";
mkdirSync(work, { recursive: true }); mkdirSync(data, { recursive: true });
await build({ entryPoints: [resolve(here, "bake/cast.ts"), resolve(here, "bake/bind.ts")], bundle: true, platform: "node", format: "esm", target: "node22", outdir: resolve(here, "bake/.out"), outExtension: { ".js": ".mjs" }, external: ["three", "meshoptimizer"], logLevel: "error" });
await build({ entryPoints: [resolve(here, "dangers/cast.ts")], bundle: true, platform: "node", format: "esm", target: "node22", outfile: resolve(here, "bake/.out/danger.mjs"), external: ["three", "meshoptimizer"], logLevel: "error" });
execFileSync("cp", [resolve(here, "bake/unwrap.py"), resolve(here, "bake/.out/unwrap.py")]);
const all = ["cow", "horse", "wolf", "pig", "sheep", "shorn", "chicken", "spider", "fish"], ours = ["emberwisp", "hushling", "dimming"], asked = process.argv[2] === "none" ? [] : process.argv[2]?.split(",") ?? [...all, ...ours], queue = asked.filter((k) => all.includes(k));
const voxelOnly = process.argv.includes("--voxel-only");
if (voxelOnly && (!queue.length || queue.length !== asked.length)) throw new Error("Choose farm, wild or aquatic animals only");
let failed = false;
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let kind = queue.shift(); kind; kind = queue.shift()) await new Promise((done) => {
    const p = spawn(process.execPath, [resolve(here, "bake/.out/cast.mjs"), kind, work, blender, ...(voxelOnly ? ["--voxel-only"] : [])], { stdio: "inherit", cwd: root });
    p.on("exit", (code) => { if (code) { failed = true; console.error(kind, "failed"); } done(); });
  });
}));
if (failed) process.exit(1);
if (voxelOnly) {
  // Preserve the other entries byte for byte. No texture or skeleton changes in this pass.
  const target = resolve(data, "herd-voxel.bin"), old = gunzipSync(readFileSync(target));
  const start = old.readUInt32LE(0) + 4, table = JSON.parse(old.subarray(4, start).toString());
  if (asked.some((k) => !Object.hasOwn(table, k))) throw new Error("New animals need a full bake");
  const parts = []; let offset = 0;
  for (const [name, [at, size]] of Object.entries(table)) {
    const part = asked.includes(name) ? readFileSync(resolve(work, name + ".voxel.bin")) : old.subarray(start + at, start + at + size);
    parts.push(part); table[name] = [offset, part.length]; offset += part.length;
  }
  const head = Buffer.from(JSON.stringify(table)), size = Buffer.alloc(4);
  size.writeUInt32LE(head.length);
  writeFileSync(target, gzipSync(Buffer.concat([size, head, ...parts]), { level: 9 }));
  process.exit(0);
}
// Our own dangers: cloth that falls in Blender first, unless its result lies there and only the cast is asked for ("--cast").
const dangers = asked.filter((k) => ours.includes(k)), fall = dangers.filter((k) => !process.argv.includes("--cast") || !existsSync(resolve(work, `${k}.sculpt.json`)));
if (fall.length) execFileSync(blender, ["-b", "--factory-startup", "-P", resolve(here, "dangers/sculpt.py"), "--", work, ...fall], { stdio: ["ignore", "ignore", "inherit"], cwd: root });
for (const kind of dangers) execFileSync(process.execPath, [resolve(here, "bake/.out/danger.mjs"), kind, work], { stdio: "inherit", cwd: root });
if (failed) process.exit(1);
const have = all.filter((k) => existsSync(resolve(work, `${k}.real.bin`)));
execFileSync(process.execPath, [resolve(here, "bake/.out/bind.mjs"), work, have.join()], { stdio: "inherit", cwd: root });
for (const look of ["voxel", "toon", "real"]) {
  // One file per look: a table of contents, then the meshes of every animal.
  const parts = [], table = {}; let at = 0;
  for (const kind of [...have, ...ours.filter((k) => existsSync(resolve(work, `${k}.real.bin`)))]) { const b = readFileSync(resolve(work, `${kind}.${look}.bin`)); table[kind] = [at, b.length]; parts.push(b); at += b.length; }
  const head = Buffer.from(JSON.stringify(table)), size = Buffer.alloc(4); size.writeUInt32LE(head.length);
  const packed = gzipSync(Buffer.concat([size, head, ...parts]), { level: 9 });
  writeFileSync(resolve(data, `herd-${look}.bin`), packed); console.log(`herd-${look}.bin`, Math.round(packed.length / 1024), "KB");
}
writeFileSync(resolve(data, "herd.json"), JSON.stringify(Object.fromEntries(have.map((k) => [k, JSON.parse(readFileSync(resolve(work, `${k}.json`), "utf8"))]))));
console.log(readdirSync(data).join(" "));
