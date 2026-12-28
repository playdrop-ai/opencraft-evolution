/**
 * Writes third-party-notices.txt into every build: name, version and license of each library that really went in. The list
 * comes from the finished bundle, so it cannot forget one that somebody adds later. A library without a license stops the build.
 * Code of others that lies in a folder of ours counts as a library when a LICENSE lies beside it.
 * No bundle knows whose clothes a body wears, so the whole of docs/CREDITS.md stands behind the libraries, with the licenses it needs in full.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const FILE = "third-party-notices.txt", MARK = "/node_modules/", OURS = "/vendor/";

/** The folder with a LICENSE that a file of ours lies in: something taken over from others, such as PlayDrop's wildlife pack. */
function borrowed(path) {
  for (let dir = dirname(path); dir.includes("/src/"); dir = dirname(dir)) if (existsSync(join(dir, "LICENSE"))) return dir;
  return null;
}

/** The folder of the library a module belongs to, or null for our own code. */
export function libraryOf(id) {
  const path = id.replace(/^\0/, "").replace(/\?.*$/, "").replaceAll("\\", "/"), at = path.lastIndexOf(MARK);
  if (at < 0) {
    const v = path.lastIndexOf(OURS);   // brought along in vendor/, one folder for each
    return v < 0 ? borrowed(path) : path.slice(0, v + OURS.length) + path.slice(v + OURS.length).split("/")[0];
  }
  const parts = path.slice(at + MARK.length).split("/");
  return path.slice(0, at + MARK.length) + parts.slice(0, parts[0].startsWith("@") ? 2 : 1).join("/");
}

/** What a folder says of itself. Borrowed code has no package.json: its LICENSE begins with the name of the license and names the owner. */
function aboutOf(folder) {
  if (existsSync(join(folder, "package.json"))) { const { name, version, license } = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")); return { name: `${name} ${version}`, license }; }
  const text = readFileSync(join(folder, "LICENSE"), "utf8"), owner = /copyright \(c\) [\d-]+ (.+)/i.exec(text)?.[1] ?? "unknown";
  return { name: `${owner}, for src/${folder.split("/src/").pop()}`, license: text.split("\n")[0].replace(/ License$/, "").trim() };
}

export function noticesFor(folders) {
  const found = [...folders].map((folder) => {
    const about = aboutOf(folder);
    const texts = readdirSync(folder).filter((f) => /^(licen[sc]e|copying|notice)/i.test(f)).sort();
    if (!about.license || !texts.length) throw new Error(`${about.name} names no license, so it cannot go into the game`);
    return { title: `${about.name} (${about.license})`, text: texts.map((f) => readFileSync(join(folder, f), "utf8").trim()).join("\n\n") };
  }).sort((a, b) => (a.title < b.title ? -1 : 1));
  const line = "-".repeat(72);
  return ["OpenCraft Evolution contains these libraries. Our thanks to the people who wrote them.", ...found.map((f) => `${line}\n${f.title}\n${line}\n\n${f.text}`)].join("\n\n") + "\n";
}

/** Markdown as plain text: an address stands behind its name, and each row of a table becomes a few lines, "head: cell". */
export function plain(markdown) {
  const cells = (line) => line.split("|").slice(1, -1).map((c) => c.trim()), out = [];
  let heads = null;
  for (const line of markdown.replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, "$1 ($2)").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[`]|\*\*/g, "").split("\n")) {
    if (!line.startsWith("|")) { heads = null; out.push(line.replace(/^#+ (.+)$/, (_, t) => `${t}\n${"-".repeat(t.length)}`)); continue; }
    if (!heads) { heads = cells(line); continue; }
    if (!/^[\s|:-]+$/.test(line)) out.push(...cells(line).map((c, i) => `${i ? "  " : "* "}${heads[i]}: ${c}`));
  }
  return out.join("\n").trim();
}
/** Everything that is no library: bodies, clothes, animals, formulas and what else docs/CREDITS.md names. */
export function creditsText(root = fileURLToPath(new URL("..", import.meta.url))) {
  const line = "=".repeat(72);
  return `\n${line}\nWhat else in the game comes from others, and what became of it\n${line}\n\n${plain(readFileSync(join(root, "docs/CREDITS.md"), "utf8"))}\n\n${line}\nApache License 2.0, for SOMA-X and GNM\n${line}\n\n${readFileSync(join(root, "docs/licenses/Apache-2.0.txt"), "utf8").trim()}\n`;
}

/** For Vite: `main` goes into plugins, `worker` into worker.plugins. Workers are finished first, the main bundle writes the file. */
export function notices() {
  const folders = new Set();
  const collect = (bundle) => {
    for (const part of Object.values(bundle)) for (const id of Object.keys(part.modules ?? {})) {
      const folder = libraryOf(id);
      if (folder) folders.add(folder);
    }
  };
  return {
    worker: () => ({ name: "third-party-notices-worker", generateBundle(_, bundle) { collect(bundle); } }),
    main: { name: "third-party-notices", apply: "build", generateBundle(_, bundle) { collect(bundle); this.emitFile({ type: "asset", fileName: FILE, source: noticesFor(folders) + creditsText() }); } },
  };
}
