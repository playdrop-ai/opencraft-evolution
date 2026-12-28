/** Picks the store when the first room opens. The host allows the database only while a room is alive, never at load. */
import { MongoClient } from "mongodb";
import { note, reason } from "../log";
import { MemoryStore } from "./memory";
import { MongoStore, PATIENCE, type Database } from "./mongo";
import type { WorldStore } from "./types";

/** One per process: rooms that follow each other in the same process find each other's worlds here. */
const memory = new MemoryStore();
let mongo: Promise<WorldStore> | null = null;

async function connect(url: string): Promise<WorldStore> {
  // Bound queueing, connecting and receiving separately. The store also bounds the entire call.
  const client = new MongoClient(url, {
    maxPoolSize: 5, serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000,
    waitQueueTimeoutMS: 5000, socketTimeoutMS: PATIENCE - 1000,
  });
  // The driver reports lost connections as events; without a listener an "error" event would end the process.
  client.on("error", () => undefined);
  try {
    await client.connect();
    const store = new MongoStore(client.db() as unknown as Database);
    await store.prepare();
    void store.sweep().catch((e: unknown) => note("warn", "not_swept", { why: reason(e) }));
    return store;
  } catch (error) {
    await client.close().catch(() => undefined);
    throw error;
  }
}

/** Rejects when a database is configured but cannot be reached, so the room can say so instead of losing work quietly. */
export async function openStore(): Promise<WorldStore> {
  const url = process.env.PLAYDROP_MONGO_URL;
  if (!url) return memory;
  const pending = mongo ??= connect(url);
  try { return await pending; } catch (e) { if (mongo === pending) mongo = null; throw e; }
}
export const memoryStore = (): WorldStore => memory;
