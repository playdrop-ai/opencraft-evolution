/**
 * A "print" is a frozen copy of the game from which a whole film is recorded. The source goes on changing while a film is
 * made; without a print, two takes of one film would show two different games, and pictures of different styles would no
 * longer line up. Its name is a hash of its content, and every take remembers the name.
 *
 * A print is never changed. Every run of the rig works in a session: a private copy of the print with the rig's own pages,
 * the sound and the caches in it. So any number of people can film at the same time, also from different sources.
 */
import { createHash } from "node:crypto";
import { constants, existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { alive, atEnd, forget, withLock } from "./lock.mjs";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
/** What the game needs to run from source. */
const PARTS = ["index.html", "package.json", "tsconfig.json", "vite.config.ts", "public", "src", "server", "vendor"];
/** Sound is rendered in a step of its own, from its own copy: a new melody is no reason to film everything again. */
const SOUND = "src/audio";
const SKIP = /(^|\/)(\.DS_Store|dist|node_modules|\.vite[^/]*)$/;

async function* files(root, at = "", without = null) {
  for (const e of (await readdir(join(root, at), { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = at ? `${at}/${e.name}` : e.name;
    if (SKIP.test(path) || (without && join(root, path) === without)) continue;
    if (e.isDirectory()) yield* files(root, path, without); else if (e.isFile()) yield path;
  }
}
/** Short name for the content of a folder or file. */
export async function contentHash(root, parts, without = null) {
  const hash = createHash("sha1");
  for (const part of parts) {
    const path = join(root, part);
    if (!existsSync(path)) continue;
    const list = (await stat(path)).isDirectory() ? files(path, "", without) : [""];
    for await (const f of list) { hash.update(`${part}/${f}\0`); hash.update(await readFile(f ? join(path, f) : path)); }
  }
  return hash.digest("hex").slice(0, 12);
}

/** Whether the copy fits together. Other people save files one at a time, and a copy can fall between two of them. */
async function flawOf(root, entry) {
  const { build } = await import("esbuild"), silent = join(REPO, "tools/film/page/silent.js");
  // tsconfig.json leads to the types of the kit; the page takes the kit itself, see vite.config.ts.
  const kit = join(root, "vendor/avatar-kit/index.mjs"), alias = existsSync(kit) ? { "@playdrop/avatar-kit": kit } : {};
  const mute = { name: "mute", setup: (b) => { if (entry !== `${SOUND}/index.ts`) b.onLoad({ filter: /src\/audio\/index\.ts$/ }, async () => ({ contents: await readFile(silent, "utf8"), loader: "js" })); } };
  try {
    await build({ absWorkingDir: root, entryPoints: [entry], bundle: true, write: false, format: "esm", splitting: true, outdir: "x", logLevel: "silent", nodePaths: [join(REPO, "node_modules")], external: ["*.woff2", "*?url", "*?inline", "*?raw"], alias, plugins: [mute] });
    return null;
  } catch (error) { return (error.errors ?? []).slice(0, 3).map((e) => `${e.location?.file ?? ""}: ${e.text}`).join("\n") || error.message; }
}

/** Scripts of the project that its build settings load. They are part of the game here, or no page of it would open. */
async function settingsOf(source) {
  if (!existsSync(join(source, "vite.config.ts"))) return [];
  const { build } = await import("esbuild");
  const { metafile } = await build({ absWorkingDir: source, entryPoints: ["vite.config.ts"], bundle: true, write: false, platform: "node", format: "esm", packages: "external", metafile: true, logLevel: "silent" });
  return Object.keys(metafile.inputs).filter((f) => !f.startsWith("..") && !PARTS.some((p) => f === p || f.startsWith(`${p}/`))).sort();
}

/** Copies share their bytes on disk until one of them is written to, where the disk can do that. */
const copy = (from, to) => cp(from, to, { recursive: true, mode: constants.COPYFILE_FICLONE, filter: (path) => !SKIP.test(path) });

/** Tries until a copy fits together. */
async function settled(attempt, tries = 6) {
  for (let left = tries; ; left--) {
    const { name, flaw } = await attempt();
    if (!flaw) return name;
    if (left <= 1) throw new Error(`The game does not build at the moment, so it cannot be filmed:\n${flaw}`);
    console.log(`The source is in the middle of a change; looking again in 8 s.\n${flaw}`);
    await new Promise((done) => setTimeout(done, 8000));
  }
}
/** Where a source has its own programs of others, or else the ones of this project. */
const modulesOf = (source) => realpath(join(existsSync(join(source, "node_modules")) ? source : REPO, "node_modules"));
/** Copies the game in `source` as it is now into `home` and returns the name of the print. An equal one is used again. */
export const makePrint = (home, source = REPO) => withLock(join(home, ".lock"), "the prints", () => settled(() => copyOnce(home, source)));
/** Puts the sound of the source as it is now into a session and returns its hash. */
export const freshSound = (print) => settled(async () => {
  if (!existsSync(join(print.source, SOUND))) throw new Error(`The source ${print.source} of this film is gone, and its sound with it. Name another with --source`);
  await rm(join(print.root, SOUND), { recursive: true, force: true });
  await copy(join(print.source, SOUND), join(print.root, SOUND));
  return { name: await contentHash(print.root, [SOUND]), flaw: await flawOf(print.root, `${SOUND}/index.ts`) };
});
async function copyOnce(home, source) {
  const fresh = join(home, `.fresh-${process.pid}`);
  await rm(fresh, { recursive: true, force: true }); await mkdir(fresh, { recursive: true }); atEnd(fresh);
  try {
    let parts;
    try { parts = [...PARTS, ...(await settingsOf(source))]; } catch (error) { return { name: null, flaw: `vite.config.ts: ${error.errors?.[0]?.text ?? error.message}` }; }
    for (const part of parts) if (existsSync(join(source, part))) await copy(join(source, part), join(fresh, part));
    // The hash is taken from the copy: a file that changes right now cannot make name and content disagree.
    const name = await contentHash(fresh, parts, join(fresh, SOUND)), to = join(home, name);
    if (existsSync(to)) return { name, flaw: null };
    const flaw = await flawOf(fresh, "src/main.ts");
    if (flaw) return { name, flaw };
    await symlink(await modulesOf(source), join(fresh, "node_modules")); await rename(fresh, to);
    return { name, flaw: null };
  } finally { await forget(fresh); }
}
/** Private folders of runs that ended without tidying up. */
async function sweep(home) { for (const name of await readdir(home).catch(() => [])) if (/^\d+-/.test(name) && !alive(Number(name.split("-")[0]))) await rm(join(home, name), { recursive: true, force: true }); }
/**
 * Opens a session on a print: { root, name, source, rig, scratch, close }. The rig's own pages in it are always the newest
 * ones; they are not part of the game and not part of the print's name. It is gone when the program ends.
 */
export async function openPrint(home, name, source = REPO) {
  const from = join(home, name), sessions = join(home, "../sessions");
  if (!existsSync(from)) throw new Error(`There is no print ${name} in ${home}`);
  await mkdir(sessions, { recursive: true }); await sweep(sessions);
  // The Mac's folder for passing things has two names, and the page server lets in only the true one.
  const root = await realpath(await mkdtemp(join(sessions, `${process.pid}-`)));
  atEnd(root);
  for (const e of await readdir(from)) if (!SKIP.test(e)) await copy(join(from, e), join(root, e));
  await symlink(await realpath(join(from, "node_modules")), join(root, "node_modules"));
  await copy(join(REPO, "tools/film"), join(root, "tools/film")); await mkdir(join(root, ".film"));
  return { root, name, source, rig: await contentHash(REPO, ["tools/film/page", "tools/film/lib"]), scratch: join(root, ".film"), close: () => forget(root) };
}
/**
 * Which game a film goes on with when nobody names one: the one that was named for it, or else the project this rig stands in. So another copy of
 * the project that films into the same folder films itself. A note of old that does not say which it was holds until `--renew`.
 */
export const sourceOf = (had, renew = false) => (had.source && (had.told || (had.told === undefined && !renew)) ? had.source : REPO);
/**
 * The print a film uses: the one it began with, until `renew` asks for a new one or it is told to film another source.
 * `source` is a folder with the game in it; without one see `sourceOf`.
 */
export async function printOf(work, { renew = false, source = null } = {}) {
  const home = join(work, "../prints"), note = join(work, "print.json");
  await mkdir(home, { recursive: true });
  if (source && !existsSync(join(source, "src/main.ts"))) throw new Error(`There is no game to film in ${source}: it has no src/main.ts`);
  const chosen = await withLock(join(work, ".print.lock"), "the choice of the print", async () => {
    const had = existsSync(note) ? JSON.parse(await readFile(note, "utf8")) : {}, from = source ? await realpath(source) : sourceOf(had, renew), told = !!source || (from === had.source && !!had.told);
    if (!renew && had.print && (had.source ?? REPO) === from && existsSync(join(home, had.print))) return { print: had.print, source: from };
    const now = { print: await makePrint(home, from), source: from, told };
    await writeFile(note, JSON.stringify(now, null, 2));
    return now;
  });
  return openPrint(home, chosen.print, chosen.source);
}
