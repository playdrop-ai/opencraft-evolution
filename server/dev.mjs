/**
 * Runs the real bundle on this machine under the same limits the host applies, for development and tests.
 *   node server/dev.mjs [port] [bundle]      default: 2577, 0 takes any free one; only reachable from this machine
 * A bundle that is named runs as it is, such as the one inside a finished package. Otherwise a fresh one is built.
 * Prints one JSON line with the port when it is ready. Sign in with a token "dev:<name>@<id>".
 * OC_TUNING may hold JSON that replaces room timings; the bundle itself never reads it.
 */
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { defineServer } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { buildServer } from "./build.mjs";
import { signIn } from "./testing/sign-in.mjs";

const port = Number(process.argv[2] ?? 2577);
// The bundle resolves its hosted SDK through a private, temporary package self-reference.
async function loadRooms(bundle) {
  const dist = resolve(import.meta.dirname, "dist");
  await mkdir(dist, { recursive: true });
  const dir = await mkdtemp(resolve(dist, "dev-"));
  try {
    const file = resolve(dir, "index.mjs");
    await writeFile(resolve(dir, "package.json"), JSON.stringify({ name: "@playdrop/server", exports: "./social.mjs" }));
    await copyFile(new URL("./testing/social.mjs", import.meta.url), resolve(dir, "social.mjs"));
    if (bundle) await copyFile(resolve(bundle), file); else await buildServer(file);
    return (await import(pathToFileURL(file).href)).rooms;
  } finally { await rm(dir, { recursive: true, force: true }); }
}
const rooms = await loadRooms(process.argv[3]);

for (const handler of Object.values(rooms)) {
  const Klass = handler.klass;
  if (process.env.OC_TUNING) Object.assign(Klass.tuning, JSON.parse(process.env.OC_TUNING));
  // The host checks who somebody is before a room hears of them, and rooms cannot replace that check.
  Object.defineProperty(Klass, "onAuth", { writable: false, value: async (token) => signIn(token) });
  handler.on("create", (room) => {
    room.maxClients = Math.min(room.maxClients, 8);
    room.maxMessagesPerSecond = 30;
    room.clock.setTimeout(() => void room.disconnect(), 4 * 3600_000);
  });
}

const stop = (why) => (e) => { console.error(`${why}:`, e); process.exit(1); };
process.on("uncaughtException", stop("uncaught exception"));
process.on("unhandledRejection", stop("unhandled rejection"));

const transport = new WebSocketTransport({ maxPayload: 512 * 1024, pingInterval: 6000, pingMaxRetries: 3 });
const server = defineServer({ rooms, greet: false, gracefullyShutdown: false, transport });
await server.listen(port, "127.0.0.1");
const end = async () => { try { await server.gracefullyShutdown(false); } finally { process.exit(0); } };
process.on("SIGTERM", end); process.on("SIGINT", end);
console.log(JSON.stringify({ ready: true, port: transport.server.address().port, pid: process.pid }));
