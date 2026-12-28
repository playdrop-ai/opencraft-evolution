/**
 * Bundles the room into the one ES module the host accepts, and refuses to write anything it would reject.
 *   node server/build.mjs [output file]      default: server/dist/index.mjs, with a note beside it of what it was built from
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { BUNDLE, RECORD, sha } from "./fresh.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** The host supplies these and nothing else. */
const HOSTED = new Set(["colyseus", "@colyseus/core", "@colyseus/schema", "mongodb", "@playdrop/server"]);
const MOST_BYTES = 2 * 1024 * 1024;

const LOADERS = { ".ts": "ts", ".mjs": "js", ".js": "js", ".json": "json" };

/**
 * Stops at the first import that would fail on the host, and names the file that asked for it. Every file that goes in is
 * noted in `sources` with the very bytes that were read, so an edit during the build cannot slip through.
 */
const policy = (sources) => ({
  name: "hosted-imports",
  setup(b) {
    b.onResolve({ filter: /.*/ }, (a) => {
      if (a.kind === "entry-point" || a.path.startsWith(".")) return undefined;
      if (HOSTED.has(a.path)) return { path: a.path, external: true };
      return { errors: [{ text: `"${a.path}" is not available on the game server (imported by ${relative(ROOT, a.importer)})` }] };
    });
    b.onLoad({ filter: /.*/ }, async (a) => {
      const from = relative(ROOT, a.path).replaceAll("\\", "/"), loader = LOADERS[extname(a.path)];
      if (from.startsWith("..") || from.includes("node_modules")) return { errors: [{ text: `${from} lies outside this project` }] };
      if (!loader) return { errors: [{ text: `${from} is no kind of file a server is made of` }] };
      const contents = await readFile(a.path);
      sources[from] = sha(contents);
      return { contents, loader };
    });
  },
});

/** `root` is where the bundle and its note go when no file is named; a test puts them elsewhere. */
export async function buildServer(outfile, root = ROOT) {
  const sources = {}, release = outfile === undefined;
  outfile ??= join(root, BUNDLE);
  const result = await build({
    absWorkingDir: ROOT, entryPoints: ["server/index.ts"], outfile, write: false, bundle: true, format: "esm", platform: "neutral", target: "node22",
    minifySyntax: true, minifyWhitespace: true, legalComments: "none", metafile: true, logLevel: "silent", plugins: [policy(sources)],
  });
  const file = result.outputFiles[0], output = Object.values(result.metafile.outputs)[0];
  const imports = [...new Set(output.imports.filter((i) => i.external).map((i) => i.path))].sort();
  const problems = [];
  if (file.contents.length >= MOST_BYTES) problems.push(`the bundle is ${file.contents.length} bytes, the limit is ${MOST_BYTES}`);
  if (output.exports.join() !== "rooms") problems.push(`the bundle exports ${output.exports.join(", ") || "nothing"} instead of rooms`);
  for (const i of imports) if (!HOSTED.has(i)) problems.push(`the bundle imports ${i}`);
  for (const word of [".listen(", "import(", "node:"]) if (file.text.includes(word)) problems.push(`the bundle contains ${word}`);
  if (problems.length) throw new Error(`Server bundle refused: ${problems.join("; ")}`);
  await mkdir(dirname(outfile), { recursive: true });
  await writeFile(outfile, file.contents);
  // The build script decides about the bundle as much as the sources do.
  for (const own of ["server/build.mjs", "server/fresh.mjs"]) sources[own] = sha(await readFile(join(ROOT, own)));
  if (release) await writeFile(join(root, RECORD), `${JSON.stringify({ bundle: sha(file.contents), sources: Object.fromEntries(Object.entries(sources).sort()) }, null, 1)}\n`);
  return { outfile, bytes: file.contents.length, imports, inputs: Object.keys(result.metafile.inputs) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const r = await buildServer(process.argv[2] ? resolve(process.argv[2]) : undefined);
    console.log(`${relative(process.cwd(), r.outfile)}  ${(r.bytes / 1024).toFixed(0)} KiB  imports ${r.imports.join(", ")}`);
  } catch (e) { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }
}
