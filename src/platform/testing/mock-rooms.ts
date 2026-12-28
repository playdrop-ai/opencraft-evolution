/** Seats in the rooms of `node server/dev.mjs` for the pretend host. Like the host, it says who somebody is, and the game has no part in that. */
import { Client } from "@colyseus/sdk";
import type { MockRoom, MockRooms } from "./mock-party";

export function localRooms(url: string): MockRooms {
  const client = (kind: "dev" | "party", { id, name }: { id: number; name: string }, seat?: string) => { const c = new Client(url); c.auth.token = `${kind}:${name}@${id}${seat ? `:${seat}` : ""}`; return c; };
  return {
    join: async (who, room, options, roomId) => { const c = client(who.party ? "party" : "dev", who, who.party && roomId ? `${roomId}:${who.leader}` : undefined); return await (roomId ? c.joinById(roomId, options) : c.joinOrCreate(room, options)) as unknown as MockRoom; },
    reconnect: async (who, _room, token) => await client("dev", who).reconnect(token) as unknown as MockRoom,
  };
}
