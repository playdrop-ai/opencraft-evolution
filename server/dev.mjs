/**
 * Runs the real bundle on this machine under the same limits the host applies, for development and tests.
 *   node server/dev.mjs [port] [bundle]      default: 2577, 0 takes any free one; only reachable from this machine
 * A bundle that is named runs as it is, such as the one inside a finished package. Otherwise a fresh one is built.
 * Prints one JSON line with the port when it is ready. Sign in with a token "dev:<name>@<id>".
 * OC_TUNING may hold JSON that replaces room timings; the bundle itself never reads it.
 */
import { copyFile, mkdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { defineServer } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { buildServer } from "./build.mjs";
import { signIn } from "./testing/sign-in.mjs";

const port = Number(process.argv[2] ?? 2577);
// The bundle finds its bare imports from where it lies, so it has to lie inside the project for a moment.
const file = resolve(import.meta.dirname, "dist", `dev-${process.pid}.mjs`);
if (process.argv[3]) { await mkdir(dirname(file), { recursive: true }); await copyFile(resolve(process.argv[3]), file); } else await buildServer(file);
const { rooms } = await import(pathToFileURL(file).href);
await rm(file, { force: true });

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
