/** The door through which a PlayDrop party comes, over real sockets: friends follow into the running world without a code. */
import { expect, it } from "vitest";
import "../server/testing/quiet";
import { Client } from "@colyseus/sdk";
import { Together, type Connector, type RoomLink } from "../src/net";
import { NO_INPUT } from "../src/sim";
import { World } from "../src/world";
import { MemoryStore } from "../server/store/memory";
import { WorldRoom } from "../server/room";
import { Bot, until } from "../server/testing/bots";
import { openHost } from "../server/testing/host";

it("a party brings friends into the running world without a code, and nobody else gets in that way", async () => {
  const host = await openHost(0, async () => new MemoryStore()), code = Bot.code(), ann = await Bot.join(host.url, "Ann", code, { create: { seed: 42, mode: "journey", name: "Party" } }), room = WorldRoom.open.get(code)!;
  try {
    const door = (token: string): Connector => {
      const client = new Client(host.url); client.auth.token = token;
      return { join: async () => await client.joinById(room.roomId, {}) as unknown as RoomLink, reconnect: async (t) => await client.reconnect(t) as unknown as RoomLink };
    };
    const makeWorld = (seed: number, edits: Uint8Array) => { const w = new World(seed); w.importEdits(edits); return w; }, tokens = { read: () => null, write: () => undefined, clear: () => undefined };
    // The platform authenticates this selection. Peers only learn the public skin code.
    Object.assign(room.clients[0].auth, { selectedProfileAssetRef: "asset:playdrop/astro@r8" });
    const bo = await Together.open({ connector: door("party:Bo@party-bo"), makeWorld, tokens });
    expect(bo.code).toBe(ann.play.code);
    await until("Ann to see Bo", () => ann.play.crew.some((c) => c.name === "Bo"));
    expect(bo.crew.find((m) => m.name === "Ann")?.skin).toBe("astro");
    expect(JSON.stringify(bo.crew)).not.toContain("asset:");
    await until("the host in both views", () => {
      bo.sim!.step(NO_INPUT, []);
      return bo.sim!.view(1).actors.some((a) => a.name === "Ann");
    });
    expect(ann.sim.view(0).actors[0].avatar?.playdrop).toBe("astro");
    expect(bo.sim!.others().find((a) => a.name === "Ann")?.avatar?.playdrop).toBe("astro");
    await bo.leave();
    await expect(Together.open({ connector: door("dev:Eve@eve"), makeWorld, tokens })).rejects.toMatchObject({ why: "bad_request" });
  } finally { await ann.leave(); await host.stop(); }
}, 300_000);
