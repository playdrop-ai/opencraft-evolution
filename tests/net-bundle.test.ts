/** What gets uploaded: one server file the host accepts, and a browser part without anything meant for the server. */
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import { MAX_MAKERS, ROOM_NAME } from "../src/net/limits";
// The build script is plain JavaScript so it runs without a build step of its own.
// @ts-expect-error it has no type declarations
import { buildServer } from "../server/build.mjs";
// @ts-expect-error neither has this
import * as fresh from "../server/fresh.mjs";
const { staleServer, BUNDLE, RECORD } = fresh as { staleServer(root: string): string | null; BUNDLE: string; RECORD: string };

let dir = "";
beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), "opencraft-net-")); });
afterAll(async () => { await rm(dir, { recursive: true, force: true }); });

it("the server is one small module with nothing but hosted imports", async () => {
  const r = await (buildServer as (out: string) => Promise<{ bytes: number; imports: string[]; inputs: string[] }>)(join(dir, "index.mjs"));
  expect(r.bytes).toBeLessThan(1024 * 1024);
  expect(r.imports).toEqual(["@colyseus/core", "@playdrop/server", "mongodb"]);
  // No drawing, sound, interface or test code gets in.
  expect(r.inputs.filter((f) => /^src\/(render|actors|ui|art|audio|app|platform)\/|server\/testing\//.test(f))).toEqual([]);
  const text = await readFile(join(dir, "index.mjs"), "utf8");
  expect(text).not.toMatch(/\bnode:|\brequire\(|\bfetch\(|\.listen\(|onAuth/);
});

it("the listing offers exactly what the room can do", async () => {
  const app = JSON.parse(await readFile("catalogue.json", "utf8")).apps[0];
  expect(app.server).toEqual({ entry: "server/index.mjs", rooms: [ROOM_NAME] });
  expect(app.types).toEqual(["solo", "online", "party"]);
  // Sizes in which a party may arrive. PlayDrop allows four at most; the room has places for eight.
  expect(app.party).toEqual({ online: [2, 3, 4] });
  expect(Math.max(...app.party.online)).toBeLessThanOrEqual(MAX_MAKERS);
  expect(app.roomVoice).toBe(true);
});

it("the browser part brings no Colyseus client and no server code", async () => {
  const r = await build({ entryPoints: ["src/net/index.ts"], bundle: true, write: false, format: "esm", platform: "browser", minify: true, metafile: true, logLevel: "silent" });
  const inputs = Object.keys(r.metafile.inputs);
  expect(inputs.filter((f) => f.includes("node_modules") || f.startsWith("server/"))).toEqual([]);
});

it("a bundle that is older than any of its sources is recognised, whatever the dates of the files say", async () => {
  // A copy of the project as far as the server needs it, so that nobody's work is touched.
  const root = join(dir, "project"), at = (path: string) => join(root, path);
  expect(staleServer(root)).toMatch(/^server\/dist\/index\.mjs: missing, run node server\/build\.mjs$/);
  await (buildServer as (out: undefined, root: string) => Promise<unknown>)(undefined, root);
  const { sources } = JSON.parse(await readFile(at(RECORD), "utf8")) as { sources: Record<string, string> }, paths = Object.keys(sources);
  await Promise.all(paths.map((p) => cp(p, at(p), { recursive: true })));
  expect(staleServer(root)).toBeNull();
  // One file of every folder the bundle is made of: the server, the rules, the land, the tables and the wire.
  for (const folder of ["server", "server/store", "src/sim", "src/world", "src/content", "src/net"]) {
    const path = paths.find((p) => dirname(p) === folder && p.endsWith(".ts"))!, was = await readFile(at(path));
    await writeFile(at(path), `${was.toString()}\n`);
    expect(staleServer(root), folder).toBe(`${BUNDLE}: older than its sources (${path}), run node server/build.mjs`);
    await rm(at(path));
    expect(staleServer(root), folder).toContain(path);
    await writeFile(at(path), was);
  }
  expect(staleServer(root)).toBeNull();
  await writeFile(at(BUNDLE), "export const rooms = {};");
  expect(staleServer(root)).toContain("changed after it was built");
  await rm(at(RECORD));
  expect(staleServer(root)).toContain("nobody wrote down");
});
