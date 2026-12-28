/** The database may have changed even though the room never got its answer. */
import { describe, expect, it, vi } from "vitest";
import { FakeDatabase } from "../server/testing/fake-mongo";
import { MongoStore } from "../server/store/mongo";
import type { SaveBatch } from "../server/store/types";

const world = { code: "CAMP", owner: "1", name: "Camp", seed: 42, gen: 1, mode: "journey" as const };
const { code } = world;
const batch: SaveBatch = {
  epoch: "first", rev: 1, members: [], regions: [{ key: "0,0", edits: Uint8Array.of(1), boxes: "" }],
  state: { tick: 1, dayTick: 1, days: 0, rng: 1, nextId: 1, editHash: 0, waylamps: [], creatures: [], drops: [], wet: [], loose: [], dying: [], grows: [], kegs: [] },
};

function setup() {
  const db = new FakeDatabase(), worlds = db.collection("worlds");
  const store = new MongoStore({ collection: (name) => name === "worlds" ? worlds : db.collection(name), command: (q) => db.command(q) });
  return { db, worlds, store };
}

describe("one missing reply", () => {
  it("frees a claim if the first read following it fails", async () => {
    const { db, worlds, store } = setup();
    await store.create(world, "first", "one"); await store.release(code, "one");
    vi.spyOn(worlds, "findOne").mockRejectedValueOnce(Error("disconnected"));
    await expect(store.open(code, "two")).rejects.toThrow("disconnected");
    expect((await new MongoStore(db).open(code, "three")).ok).toBe(true);
  });

  it.each(["reply", "quota"])("returns the owner's slot when creation fails at %s", async (failure) => {
    const { db, worlds, store } = setup();
    if (failure === "reply") {
      const insert = worlds.insertOne;
      vi.spyOn(worlds, "insertOne").mockImplementationOnce(async (doc) => { await insert(doc); throw Error("disconnected"); });
    } else {
      vi.spyOn(worlds, "find").mockReturnValueOnce({ toArray: async () => { throw Error("disconnected"); } });
    }
    await expect(store.create(world, "first", "one")).rejects.toThrow("disconnected");
    expect(await new MongoStore(db).owned("1", 1)).toEqual([]);
    expect(await store.create(world, "retry", "two")).toBe("ok");
  });

  it("never cleans up somebody else's reservation", async () => {
    const { db, worlds, store } = setup(), insert = worlds.insertOne;
    vi.spyOn(worlds, "insertOne").mockImplementationOnce(async (doc) => {
      await insert({ ...doc, room: "another", owner: "2" }); throw Error("disconnected");
    });
    await expect(store.create(world, "first", "one")).rejects.toThrow("disconnected");
    expect(await new MongoStore(db).owned("2", 1)).toEqual([code]);
  });

  it("cannot claim a successful save after a removal whose reply was lost", async () => {
    const { db, store } = setup();
    await store.create(world, "first", "one");
    db.cut = { after: 0, unheard: true };
    await expect(store.remove(code, "one")).rejects.toThrow();
    db.mend();
    expect(await store.save(code, "one", batch)).toEqual({ lost: true, full: false });
    expect(db.table("world_regions").size).toBe(0);
    expect(store.holding).toBe(0);
  });

  it("also checks ownership if a delayed removal lands during a save", async () => {
    const { db, worlds, store } = setup();
    await store.create(world, "first", "one");
    const update = worlds.updateOne;
    vi.spyOn(worlds, "updateOne").mockImplementationOnce(async (filter, change) => {
      const result = await update(filter, change);
      await update({ _id: code }, { $set: { owner: "", state: null, parts: null } });
      return result;
    });
    expect(await store.save(code, "one", batch)).toEqual({ lost: true, full: false });
    expect(db.table("worlds").get(code)?.state).toBeNull();
    expect(db.table("world_regions").size).toBe(0);
  });
});
