/** The door through which a PlayDrop party comes, over real sockets: friends follow into the running world without a code. */
import { expect, it, vi } from "vitest";
import { partySeat } from "../server/party";
import { signIn } from "../server/testing/sign-in.mjs";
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
  const host = await openHost(0, async () => new MemoryStore()), code = Bot.code(), ann = await Bot.join(host.url, "Ann", code, { id: "77", create: { seed: 42, mode: "journey", name: "Party" } }), room = WorldRoom.open.get(code)!;
  try {
    const door = (token: string): Connector => {
      const client = new Client(host.url); client.auth.token = token;
      return { join: async () => await client.joinById(room.roomId, {}) as unknown as RoomLink, reconnect: async (t) => await client.reconnect(t) as unknown as RoomLink };
    };
    const makeWorld = (seed: number, edits: Uint8Array) => { const w = new World(seed); w.importEdits(edits); return w; }, tokens = { read: () => null, write: () => undefined, clear: () => undefined };
    // The platform authenticates this selection. Peers only learn the public skin code.
    Object.assign(room.clients[0].auth, { selectedProfileAssetRef: "asset:playdrop/astro@r8" });
    const bo = await Together.open({ connector: door(`party:Bo@party-bo:${room.roomId}:77`), makeWorld, tokens });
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
    expect(ann.play.sendAway(bo.you)).toBe(true);
    await until("Bo to be out", () => bo.status === "closed" && ann.play.crew.length === 1);
    await expect(Together.open({ connector: door(`party:Bo@party-bo:${room.roomId}:77`), makeWorld, tokens })).rejects.toMatchObject({ why: "kicked" });
    expect(ann.play.lock(true)).toBe(true);
    await until("closed room", () => ann.play.info.locked);
    await expect(Together.open({ connector: door(`party:Cy@cy:${room.roomId}:77`), makeWorld, tokens })).rejects.toMatchObject({ why: "world_locked" });
    // A launch hint, or a real launch in a different room, is insufficient.
    for (const token of ["party:Eve@eve", "party:Eve@eve:another-room:77", `party:Eve@eve:${room.roomId}:345`]) {
      await expect(Together.open({ connector: door(token), makeWorld, tokens })).rejects.toMatchObject({ why: "bad_request" });
    }
    await expect(Together.open({ connector: door("dev:Eve@eve"), makeWorld, tokens })).rejects.toMatchObject({ why: "bad_request" });
  } finally { await ann.leave(); await host.stop(); }
}, 300_000);

it("accepts only this player's live destination, including when the binding arrives a little late", async () => {
  const player = signIn("dev:Jo@98");
  const party = { leaderUserId: 77, members: [{ userId: player.userId }, { userId: 77 }] }, launch = { status: "ready" as const, roomId: "here", revision: 5 };
  expect(await partySeat(player, "here", async () => ({ ...party, launch, members: [{ userId: 77 }] }))).toBe("absent");
  expect(await partySeat(player, "here", async () => party)).toBe("absent");
  expect(await partySeat(player, "here", async () => ({ ...party, launch }))).toEqual({ leader: "77" });
  let calls = 0;
  expect(await partySeat(player, "here", async (who) => {
    expect(who).toBe(player);
    return { ...party, launch: ++calls === 1 ? { ...launch, roomId: undefined } : launch };
  })).toEqual({ leader: "77" });
  expect(calls).toBe(2);
});

it("a missing or unresponsive party service cannot grant access or keep a seat waiting", async () => {
  vi.useFakeTimers();
  try {
    for (const [read, result] of [
      [async () => { throw new Error("unreachable"); }, "unavailable"],
      [async () => new Promise<never>(() => {}), "unavailable"],
      [async () => ({ leaderUserId: 98, members: [{ userId: 98 }], launch: { status: "joining" as const, revision: 2 } }), "waiting"],
    ] as const) {
      const seat = partySeat(signIn("dev:Jo@98"), "here", read);
      await vi.advanceTimersByTimeAsync(3000);
      expect(await seat).toBe(result);
      expect(vi.getTimerCount()).toBe(0);
    }
  } finally { vi.useRealTimers(); }
});
