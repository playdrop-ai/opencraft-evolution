/** Development only: a plain Colyseus client for `node server/dev.mjs`. The published game uses the PlayDrop SDK instead. */
import { Client } from "@colyseus/sdk";
import type { Connector, RoomLink } from "./connect";
import { ROOM_NAME } from "./limits";

/** `id` stands for the account, `name` is what others see. */
export function localConnector(url: string, name: string, id: string): Connector {
  const client = new Client(url);
  client.auth.token = `dev:${name}@${id}`;
  return {
    join: async (options) => await client.joinOrCreate(ROOM_NAME, options) as unknown as RoomLink,
    reconnect: async (token) => await client.reconnect(token) as unknown as RoomLink,
    who: () => ({ user: id, build: "local" }),
  };
}
