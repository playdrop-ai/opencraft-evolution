/** The room inside the test's own process, with a store the test can look into, break and refill. */
import "./quiet";
import type { AddressInfo } from "node:net";
import { defineServer } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { rooms } from "../index";
import { out } from "../log";
import { WorldRoom } from "../room";
import type { WorldStore } from "../store/types";
import { TUNING, type Tuning } from "../tuning";
import { signIn } from "./sign-in.mjs";

/** `log` holds every line the rooms wrote. Warnings and errors are shown as well. */
export interface Host { url: string; log: string[]; /** Takes in a connection that came over no network. */ accept(raw: unknown, request: unknown): unknown; stop(): Promise<void> }
/** `port` 0 takes one that is free, so any number of people can run the tests on one machine; `url` names the one it became. */
export async function openHost(port: number, store: () => Promise<WorldStore>, tuning: Partial<Tuning> = {}): Promise<Host> {
  WorldRoom.openStore = store;
  // Nobody wants to wait twenty seconds for a database that a test broke on purpose.
  WorldRoom.tuning = { ...TUNING, lastTryMs: 400, ...tuning };
  const log: string[] = [];
  out.write = (level, line) => { log.push(line); if (level !== "info") console.error(line); };
  Object.defineProperty(WorldRoom, "onAuth", { configurable: true, value: async (token: unknown) => signIn(token) });
  const transport = new WebSocketTransport({ maxPayload: 512 * 1024 }), server = defineServer({ rooms, greet: false, gracefullyShutdown: false, transport });
  await server.listen(port, "127.0.0.1");
  return { url: `ws://127.0.0.1:${(transport.server!.address() as AddressInfo).port}`, log, accept: (raw, request) => (transport as unknown as { onConnection(a: unknown, b: unknown): unknown }).onConnection(raw, request), stop: () => server.gracefullyShutdown(false) };
}
