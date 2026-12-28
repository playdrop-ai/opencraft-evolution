/** Entry of the hosted bundle. The host reads `rooms` and does everything else: listening, sign-in, limits. */
import { defineRoom } from "@colyseus/core";
import { WorldRoom } from "./room";

export const rooms = { world: defineRoom(WorldRoom).filterBy(["key"]) };
