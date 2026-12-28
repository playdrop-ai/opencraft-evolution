/**
 * Tells whether server/dist/index.mjs was made from the sources as they are now. An old bundle still starts and still
 * passes every check of the host, but it plays by other rules than the browser part it is published with.
 * The release script asks staleServer(); server/build.mjs writes down what it built from. File dates are not used, because
 * copying or checking out a project changes them.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const BUNDLE = "server/dist/index.mjs", RECORD = "server/dist/built-from.json";
export const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Why the server bundle of the project in `root` must not be published, or null when it may be. */
export function staleServer(root) {
  const at = (path) => join(root, path), again = "run node server/build.mjs";
  if (!existsSync(at(BUNDLE))) return `${BUNDLE}: missing, ${again}`;
  let record;
  try { record = JSON.parse(readFileSync(at(RECORD), "utf8")); } catch { return `${BUNDLE}: nobody wrote down what it was built from, ${again}`; }
  if (typeof record?.bundle !== "string" || !record.sources || !Object.keys(record.sources).length) return `${RECORD}: not readable, ${again}`;
  if (sha(readFileSync(at(BUNDLE))) !== record.bundle) return `${BUNDLE}: changed after it was built, ${again}`;
  const other = Object.entries(record.sources).filter(([path, was]) => !existsSync(at(path)) || sha(readFileSync(at(path))) !== was).map(([path]) => path).sort();
  if (!other.length) return null;
  return `${BUNDLE}: older than its sources (${other.slice(0, 3).join(", ")}${other.length > 3 ? ` and ${other.length - 3} more` : ""}), ${again}`;
}
