/** Everything that crosses the wire, without a wire: formats, limits, checks, block guesses and smooth motion. */
import { CARRIED, CHEST, GRID, MOST, SLOT } from "../src/contract";
import { describe, expect, it, vi } from "vitest";
import { NO_INPUT } from "../src/sim";
import { EditStore, GENERATOR_VERSION, Generator, World, WorldClient, encodeEdits } from "../src/world";
import { keyOf } from "../src/world/chunks";
import { BLOCK, BLOCKS } from "../src/content/blocks";
import { ITEMS } from "../src/content/items";
import { SendBudget } from "../src/net/budget";
import { ByteReader, ByteWriter } from "../src/net/bytes";
import { refusalOf, seatIsGone, codesIn } from "../src/net/connect";
import { decodeChanges, encodeChanges, type CellChange } from "../src/net/edits";
import { decodeInputs, encodeInputs, quantize } from "../src/net/inputs";
import { Ledger } from "../src/net/ledger";
import { MAX_BATCH, SNAP_TICKS } from "../src/net/limits";
import { newCode, readCode, showCode } from "../src/net/messages";
import { decodePicture, encodePicture, itemNumber, type SelfState, type ThingState } from "../src/net/picture";
import { Streamer } from "../src/world/streamer";
import { Playout, Track, blank } from "../src/net/playout";
import { decodeSigns, encodeSigns, type SentCue } from "../src/net/signs";
import { Allowance, Pace, Strikes, checkCommand, checkDoor, checkHello, checkJoin, checkPing, cleanName } from "../server/guard";
import { takeDoor } from "../server/keeping";
import { isBlock, isItem, isRecipe } from "../server/known";
import { Land } from "../server/land";
import { loadMember } from "../server/member";
import { Rng } from "../src/sim/num";

describe("formats", () => {
  it("bring whole numbers, fractions and words back unchanged", () => {
    const w = new ByteWriter(4).uint(0).uint(127).uint(128).uint(0xffffffff).int(-1).int(-70000).int(70000).f64(Math.PI).f32(0.5).u16(65535).text("Zoé"), r = new ByteReader(w.done());
    expect([r.uint(), r.uint(), r.uint(), r.uint(), r.int(), r.int(), r.int(), r.f64(), r.f32(), r.u16(), r.text(10)]).toEqual([0, 127, 128, 0xffffffff, -1, -70000, 70000, Math.PI, 0.5, 65535, "Zoé"]);
    r.end();
    expect(() => new ByteReader(new Uint8Array([128, 128])).uint()).toThrow();
    expect(() => new ByteReader(new Uint8Array([200, 1, 65])).text(20)).toThrow();
  });

  it("carry every small sign, and refuse what is none", () => {
    const at = { x: 12.5, y: 20.25, z: -300.5 }, signs: SentCue[] = [
      { ...at, type: "flameHolds", lamp: 4, secs: 3 }, { ...at, type: "stormTires", lamp: 2, id: 104, tired: 3, pace: 1 }, { ...at, type: "flameGold", lamp: 4, gold: 2 }, { ...at, type: "stormBreath", lamp: 4, id: 104, secs: 1.5 },
      { ...at, type: "woken", id: 105, kind: "emberwisp" }, { ...at, type: "befriended", id: 106, kind: "horse", by: 12 }, { ...at, type: "warmAir", speed: 17.5, by: 13 }, { ...at, type: "waycampLit", lamp: 1 },
    ], bytes = encodeSigns({ tick: 123456, signs });
    expect(decodeSigns(bytes)).toEqual({ tick: 123456, signs });
    expect(bytes.length).toBeLessThan(signs.length * 14);
    for (let n = 0; n < bytes.length; n++) expect(() => decodeSigns(bytes.slice(0, n)), String(n)).toThrow();
    expect(() => decodeSigns(new Uint8Array([1, 1, 99, 0, 0, 0, 0]))).toThrow();
  });

  it("carry inputs so exactly that both ends compute with the same numbers", () => {
    const r = new Rng(5), ticks = Array.from({ length: MAX_BATCH }, (_, i) => ({
      input: { ...NO_INPUT, tick: 0, moveX: i < 10 ? 0 : r.range(-1, 1), moveZ: r.range(-1, 1), yaw: r.range(-9, 9), pitch: r.range(-2, 2), jump: r.chance(0.5), primary: i > 20, slot: r.int(0, 8) },
      commands: i === 7 ? [{ type: "craft" as const, all: true, to: 3 }, { type: "rest" as const }] : [],
    }));
    const back = decodeInputs(encodeInputs({ first: 900, seen: 1234, ticks }));
    expect(back.first).toBe(900); expect(back.seen).toBe(1234);
    back.ticks.forEach((t, i) => expect(t.input).toEqual(quantize(ticks[i].input, 900 + i)));
    expect(back.ticks[7].commands).toEqual(ticks[7].commands);
    const once = quantize(ticks[30].input, 1);
    expect(quantize(once, 1)).toEqual(once);
    // Standing still for a while costs next to nothing.
    expect(encodeInputs({ first: 1, seen: 1, ticks: Array.from({ length: 48 }, () => ({ input: NO_INPUT, commands: [] })) }).length).toBeLessThan(8);
  });

  it("refuse every kind of broken input batch without hanging or crashing", () => {
    const r = new Rng(77), good = encodeInputs({ first: 5, seen: 9, ticks: Array.from({ length: 12 }, (_, i) => ({ input: { ...NO_INPUT, yaw: i * 0.1 }, commands: i ? [] : [{ type: "rest" as const }] })) });
    let refused = 0;
    for (let i = 0; i < 4000; i++) {
      const b = i % 2 ? good.slice(0, r.int(0, good.length)) : Uint8Array.from({ length: r.int(0, 60) }, () => r.int(0, 255));
      if (i % 4 === 3 && b.length) b[r.int(0, b.length - 1)] ^= 1 << r.int(0, 7);
      try { const d = decodeInputs(b); expect(d.ticks.length).toBeLessThanOrEqual(MAX_BATCH); for (const t of d.ticks) expect(Math.abs(t.input.moveX) <= 1 && t.input.slot <= 8 && Number.isFinite(t.input.yaw)).toBe(true); } catch { refused++; }
    }
    expect(refused).toBeGreaterThan(3000);
  });

  it("carry edits and pictures", () => {
    const cells: CellChange[] = [{ x: -5, y: 0, z: 300, state: 0, gone: true }, { x: -500000, y: 127, z: 499999, state: 65000, gone: false }];
    expect(decodeChanges(encodeChanges({ rev: 77, cells }))).toEqual({ rev: 77, cells });
    // Whose work it is costs two or three bytes for a run of neighbours, and nothing where nobody did it.
    const work = cells.map((c, i): CellChange => (i % 7 < 3 ? c : { ...c, by: i % 7 < 5 ? 12 : 4711 })), plain = encodeChanges({ rev: 77, cells }).length;
    expect(decodeChanges(encodeChanges({ rev: 77, cells: work }))).toEqual({ rev: 77, cells: work });
    expect(encodeChanges({ rev: 77, cells: cells.map((c) => ({ ...c, by: 12 })) }).length - plain).toBeLessThan(5);
    expect(() => decodeChanges(new Uint8Array([...encodeChanges({ rev: 1, cells: cells.slice(0, 2) }), 12, 9]))).toThrow();
    const self: SelfState = {
      ack: 9, x: 1.23456789, y: 60, z: -3, vx: 0.1, vy: -2, vz: 0, peak: 61, bits: 5, footed: 9, aloft: 3, coyote: 6, jumpBuffer: 0, health: 7.5, food: 13, lasting: 4.25, effort: 1.5, air: 0.5, fire: 40, shield: 0, calm: 700, hurt: 0,
      rest: 0, ride: 120, moved: 2, fishing: { x: -3.5, y: 59.9, z: 11.5, age: 138, wait: 127 }, grapple: { x: 1, y: 2, z: 3 }, boosts: [{ kind: "mend", left: 500 }], mount: { vx: 1, vy: 2, vz: 3, yaw: 0.5, ground: true },
    };
    const p = decodePicture(encodePicture({ tick: 30, dayTick: 600, days: 2, self, gone: [101, 90000], things: [] }));
    expect(p.self).toEqual(self); expect(p.gone).toEqual([101, 90000]);
    expect(itemNumber("nothing like it")).toBe(0);
  });

  it("read codes the way people type them", () => {
    const code = newCode();
    expect(readCode(` ${showCode(code).toLowerCase()} `)).toBe(code);
    for (const bad of ["", "ABC", "ABCD-EFG0", "ABCDEFGHJ", 5, null, "A".repeat(500)]) expect(readCode(bad)).toBeNull();
  });

  it("find the reason behind a closed door", () => {
    expect(refusalOf({ code: 403, message: "world_locked" })).toBe("world_locked");
    expect(refusalOf(new Error("authentication_required"))).toBe("signed_out");
    expect(refusalOf(new TypeError("fetch failed"))).toBe("unreachable");
    expect(seatIsGone({ code: "multiplayer_reconnect_expired", message: "" })).toBe(true);
    expect(seatIsGone(new TypeError("fetch failed"))).toBe(false);
    const a = newCode(), b = newCode();
    expect(codesIn({ message: `too_many_worlds ${a} ${b}` })).toEqual([a, b]);
  });
});

describe("limits", () => {
  it("never let more than 18 messages out in any second", () => {
    let now = 0;
    const b = new SendBudget(() => now), sent: number[] = [], r = new Rng(3);
    for (let i = 0; i < 5000; i++) { now += r.range(0, 30); if (b.take(r.int(0, 3))) sent.push(now); }
    for (let i = 18; i < sent.length; i++) expect(sent[i] - sent[i - 18]).toBeGreaterThanOrEqual(1000);
  });

  it("let through only what an honest client can say", () => {
    const [solid, made] = [{ type: "take", item: "sandstone", count: 5 }, { type: "layRecipe", recipe: "stick", all: false }];
    expect(checkCommand(solid, "journey")).toBeNull(); expect(checkCommand(solid, "workshop")).toEqual(solid); expect(checkCommand(made, "journey")).toEqual(made);
    for (const item of ["__proto__", "constructor", "toString", "", 7, null]) expect(checkCommand({ ...solid, item }, "workshop")).toBeNull();
    for (const recipe of ["__proto__", "constructor", "toString", "take:stick", "", 7]) expect(checkCommand({ ...made, recipe }, "workshop")).toBeNull();
    for (const all of [1, "true", null, undefined]) for (const v of [{ ...made, all }, { type: "craft", all }]) expect(checkCommand(v, "journey")).toBeNull();
    for (const count of [0, -1, 1.5, 1000, NaN, Infinity, "2"]) for (const v of [{ ...solid, count }, { type: "moveStack", from: 0, to: 1, count }, { type: "dropStack", slot: 0, count }]) expect(checkCommand(v, "workshop")).toBeNull();
    // Nothing comes along that the rules do not ask for, and of a chest only its slots are named: which one it is, the room knows.
    expect(checkCommand({ type: "moveStack", from: 0, to: SLOT.box + 3, count: 5, container: "1,2,3", extra: 1 }, "journey")).toEqual({ type: "moveStack", from: 0, to: SLOT.box + 3, count: 5 });
    for (const v of [null, 5, "rest", [], {}, { type: "fly" }]) expect(checkCommand(v, "workshop")).toBeNull();
    expect(checkPing({ kind: "look", x: 1, y: 500, z: 1 })).toBeNull();
    expect(checkDoor({ kick: 3 })).toBeNull();
    expect(checkHello({ v: 1, mark: 2, gen: 1, epoch: "x".repeat(99), rev: 0 })).toBeNull();
    expect(checkJoin({ key: "nope" }, 10)).toBeNull();
    expect(checkJoin({ key: newCode(), create: { seed: 1, mode: "journey", name: "a", bring: 11 } }, 10)).toBeNull();
    expect(cleanName("\u202eevil\n", "x")).toBe("evil");
    expect(cleanName("  ", "Maker 1")).toBe("Maker 1");
  });

  it("know every slot by its number, and what may be done with it", () => {
    const wrong = [-1, 0.5, SLOT.result + 1, SLOT.box - 1, SLOT.box + CHEST, 1e9, NaN, "3", null, undefined, {}];
    for (const at of wrong) for (const v of [{ type: "moveStack", from: at, to: 0, count: 1 }, { type: "moveStack", from: 0, to: at, count: 1 }, { type: "sendStack", from: at }, { type: "dropStack", slot: at, count: 1 }, { type: "eat", slot: at }]) expect(checkCommand(v, "journey"), JSON.stringify(v)).toBeNull();
    // What the grid makes is taken out, and nothing is ever laid in there; and nobody eats out of the grid or a chest.
    expect(checkCommand({ type: "moveStack", from: SLOT.result, to: 0, count: 1 }, "journey")).not.toBeNull(); expect(checkCommand({ type: "sendStack", from: SLOT.result }, "journey")).not.toBeNull();
    expect(checkCommand({ type: "moveStack", from: 0, to: SLOT.result, count: 1 }, "journey")).toBeNull(); expect(checkCommand({ type: "dropStack", slot: SLOT.result, count: 1 }, "journey")).toBeNull();
    for (const slot of [SLOT.grid, SLOT.box]) { expect(checkCommand({ type: "eat", slot }, "journey")).toBeNull(); expect(checkCommand({ type: "craft", all: false, to: slot }, "journey")).toBeNull(); }
    expect(checkCommand({ type: "craft", all: true, to: SLOT.offhand }, "journey")).toEqual({ type: "craft", all: true, to: SLOT.offhand });
  });

  it("clean whatever an uploaded or stored maker claims to own", () => {
    const m = loadMember(0, "u", "Ann", { x: 0, y: 60, z: 0 }, {
      maker: { x: NaN, y: 1e9, health: -5, food: 1e9, air: "x", slot: 77, slots: [{ item: "__proto__", count: 1 }, { item: "umbrite", count: 1e9 }, { item: "umbrite", count: "9" }, 5, null, { item: "iron_pickaxe", count: 9, wear: 7 }, { item: "iron_pickaxe", count: 1, wear: 1e9 }, { item: "umbrite", count: 2, wear: 5 }], ride: 7, flying: true },
      seen: ["umbrite", "constructor", 4], cards: ["toString", "stick"], stats: { faints: Infinity, made: { __proto__: 5, stick: 3 } }, goal: "x",
    });
    expect([m.maker.x, m.maker.y, m.maker.health, m.maker.food, m.maker.air, m.maker.slot, m.maker.ride]).toEqual([0, 126, 1, MOST.food, 1, 8, 0]);
    expect(m.maker.slots[0]).toBeNull(); expect(m.maker.slots[1]!.count).toBeLessThanOrEqual(99); expect(m.maker.slots[2]!.count).toBe(1); expect(m.maker.slots.length).toBe(CARRIED + GRID);
    // A tool comes one at a time and with its wear. One that is worn out is gone, and nothing else has any.
    expect(m.maker.slots.slice(5, 8)).toEqual([{ item: "iron_pickaxe", count: 1, wear: 7 }, null, { item: "umbrite", count: 2 }]);
    expect([...m.seen]).toEqual(["umbrite"]); expect([...m.cards].includes("toString")).toBe(false);
    expect([m.stats.faints, m.stats.made.stick, m.goal]).toEqual([0, 3, 0]);
  });

  it("let nobody wear a chestplate on the head, and give back what lay in the grid", () => {
    const at = { x: 0, y: 60, z: 0 }, slots = Array.from({ length: CARRIED + GRID }, () => null as unknown), load = () => loadMember(0, "u", "Ann", at, { maker: { slots } }).maker.slots;
    Object.assign(slots, { [SLOT.armor]: { item: "iron_chestplate", count: 1, wear: 3 }, [SLOT.armor + 3]: { item: "iron_boots", count: 1 }, [SLOT.offhand]: { item: "shield", count: 1 }, [SLOT.grid + 4]: { item: "umbrite", count: 5 } });
    let now = load();
    expect(now.slice(SLOT.armor, SLOT.grid).map((s) => s?.item ?? null)).toEqual([null, null, null, "iron_boots", "shield"]);
    expect(now.slice(0, SLOT.armor).filter(Boolean)).toEqual([{ item: "iron_chestplate", count: 1, wear: 3 }, { item: "umbrite", count: 5 }]); expect(now.slice(SLOT.grid).some(Boolean)).toBe(false);
    // In a full pack it stays in the grid, from where the room lays it at their feet.
    for (let i = 0; i < SLOT.armor; i++) slots[i] = { item: "dirt", count: 64 };
    now = load();
    expect(now.slice(SLOT.grid).filter(Boolean)).toEqual([{ item: "iron_chestplate", count: 1, wear: 3 }, { item: "umbrite", count: 5 }]);
  });

  it("take none of the names every object is born with for an item, a recipe or a count", () => {
    const born = Object.getOwnPropertyNames(Object.prototype);
    expect(born).toContain("constructor");
    for (const name of born) {
      for (const v of [{ type: "take", item: name, count: 1 }, { type: "layRecipe", recipe: name, all: false }]) expect(checkCommand(v, "workshop")).toBeNull();
      expect([isItem(name), isRecipe(name), isBlock(name)]).toEqual([false, false, false]);
    }
    const claimed = { ...Object.fromEntries(born.filter((n) => n !== "__proto__").map((n) => [n, 9])), stick: 2, made_up: 5, [ITEMS[0].key]: 4, [BLOCKS[5].key]: 3 };
    const m = loadMember(0, "1", "Ann", { x: 0, y: 60, z: 0 }, { maker: { slots: born.map((item) => ({ item, count: 1 })) }, seen: born, cards: born, stats: { made: claimed, found: claimed, placedOf: claimed } });
    for (const list of [m.stats.made, m.stats.found, m.stats.placedOf]) expect(list).toEqual({ stick: 2, [ITEMS[0].key]: 4, [BLOCKS[5].key]: 3 });
    expect([m.seen.size, m.cards.size, m.maker.slots.some(Boolean)]).toEqual([0, 0, false]);
    expect(checkDoor({ forgive: true })).toEqual({ forgive: true });
    expect(checkDoor({ forgive: 1 })).toBeNull();
  });

  it("read a stored door without trusting it", () => {
    expect(takeDoor(undefined)).toEqual({ shut: "", out: [], inside: [], left: [] });
    expect(takeDoor({ shut: 5, out: "12", inside: [{}, "x", "7", null] })).toEqual({ shut: "", out: [], inside: ["7"], left: [] });
    const many = Array.from({ length: 500 }, (_, i) => String(i + 1));
    expect(takeDoor({ shut: "12", out: many, inside: [] })).toEqual({ shut: "12", out: many.slice(-200), inside: [], left: [] });
  });

  it("allow a steady rate and end a stream of nonsense", () => {
    const a = new Allowance(3, 10); let n = 0;
    for (let s = 0; s < 100; s++) { while (a.take()) n++; a.step(); }
    expect(n).toBe(10 + 99 * 3);
    const s = new Strikes();
    expect(Array.from({ length: 10 }, () => s.add()).indexOf(true)).toBe(9);
  });

  it("tell ticks that come late from ticks that are too many", () => {
    let now = 5000; const clock = vi.spyOn(performance, "now").mockImplementation(() => now), late = new Pace();
    /** Seconds until a client that plays so many ticks a second is found out, or null after ten minutes. */
    const found = (perSecond: number, p = new Pace()): number | null => { for (let s = 1; s <= 600; s++) { now += 1000; if (p.over(perSecond)) return s; } return null; };
    try {
      // Whatever stood still, for a second or for a minute, and handed over everything at once afterwards, again and again.
      for (const s of [1, 3, 10, 40, 60, 60, 1, 40]) { now += s * 1000; for (let i = 0; i < s; i++) expect(late.over(60), `${s} seconds at once`).toBe(false); }
      expect([found(60), found(63)]).toEqual([null, null]);
      expect(found(180)).toBeLessThan(8);
      // Being quiet for an hour does not buy more than a minute.
      now += 3600_000; expect(found(48 * 30, late)).toBeLessThan(5);
    } finally { clock.mockRestore(); }
  });
});

describe("block guesses", () => {
  const pair = () => { const room = new Land(42), world = new World(42), s = room.spawn; room.load(s.x, s.z, 1); world.load(s.x, s.z, 1); return { room, world, ledger: new Ledger(world), x: Math.floor(s.x), y: Math.floor(s.y), z: Math.floor(s.z) }; };

  it("become true when the room agrees and vanish when it does not", () => {
    const { room, world, ledger, x, y, z } = pair(), refused: number[] = [];
    ledger.onRefused = (bx) => refused.push(bx);
    // Deep enough that there is something to take away, however the land lies.
    ledger.seq = 5; ledger.setBlock(x, y - 6, z, 0); ledger.seq = 6; ledger.setBlock(x + 1, y - 6, z, 0);
    room.setBlock(x, y - 6, z, 0);
    ledger.apply(room.take()); ledger.settle(5);
    expect(refused).toEqual([]); expect(ledger.guessing).toBe(1);
    ledger.settle(6);
    expect(refused).toEqual([x + 1]);
    expect(world.hash()).toBe(room.hash());
  });

  it("give way when somebody else changed the same block first", () => {
    const { room, world, ledger, x, y, z } = pair();
    ledger.seq = 3; ledger.setBlock(x, y, z, BLOCK.dirt);
    room.setBlock(x, y, z, BLOCK.stone_bricks);
    ledger.apply(room.take());
    expect(world.get(x, y, z)).toBe(BLOCK.dirt);                             // your own guess stays until your tick was played
    ledger.settle(3);
    expect(world.get(x, y, z)).toBe(BLOCK.stone_bricks);
    expect(world.hash()).toBe(room.hash());
  });

  it("agree after thousands of random changes, near, far and back to how the land was", () => {
    const { room, world, ledger, x, z } = pair(), r = new Rng(11), states = [0, BLOCK.dirt, BLOCK.stone_bricks, BLOCK.sandstone];
    room.load(0, 0, 4);
    const first = new Map<string, number>();
    for (let round = 0; round < 60; round++) {
      for (let i = 0; i < 60; i++) {
        // Half of these lie in chunks this client has not loaded.
        const bx = x + r.int(-60, 60), by = r.int(30, 70), bz = z + r.int(-60, 60), key = `${bx},${by},${bz}`;
        if (!first.has(key)) first.set(key, room.get(bx, by, bz));
        room.setBlock(bx, by, bz, r.chance(0.35) ? first.get(key)! : states[r.int(0, 3)]);
        if (r.chance(0.2)) { ledger.seq = round; ledger.setBlock(bx + r.int(-1, 1), by, bz, states[r.int(0, 3)]); }
      }
      ledger.apply(room.take()); ledger.settle(round - 2);
      if (round === 30) world.load(x + 40, z, 1);
    }
    ledger.settle(100);
    expect(world.hash()).toBe(room.hash());
    // Somebody who lost touch takes the whole list instead, over whatever is there.
    const other = pair(), o = other.ledger;
    o.setBlock(x, 50, z, BLOCK.dirt); other.world.setBlock(x + 3, 51, z, BLOCK.dirt);
    o.replace(room.exportEdits());
    expect(other.world.hash()).toBe(room.hash());
  });
  it("takes a whole list that is almost its own without making the land it has never seen", () => {
    const list = (skip = -1, more: [number, number, number][] = []) => { const s = new EditStore(); for (let c = 0; c < 40; c++) for (let i = 0; i < 20; i++) if (c * 20 + i !== skip) s.addUnseen(keyOf(100 + c, 90), 9000 + i * 7, BLOCK.dirt); for (const [cx, i, state] of more) s.addUnseen(keyOf(cx, 90), i, state); return encodeEdits(s, 42, GENERATOR_VERSION); };
    const chunk = vi.spyOn(Generator.prototype, "chunk");
    try {
      const { world, ledger } = pair();
      world.importEdits(list()); chunk.mockClear();
      ledger.replace(list(-1, [[100, 12, BLOCK.dirt], [300, 5, BLOCK.dirt]]));
      expect(chunk).toHaveBeenCalledTimes(0);
      const same = pair().world; same.importEdits(list(-1, [[100, 12, BLOCK.dirt], [300, 5, BLOCK.dirt]]));
      expect(world.hash()).toBe(same.hash());
      // Three cells that went back to how they were made: only their own chunks have to be made to find that out.
      chunk.mockClear(); ledger.replace(list(45));
      expect(chunk.mock.calls.filter(([cx, cz]) => cz === 90 && cx >= 100)).toHaveLength(3);
      const without = pair().world; without.importEdits(list(45));
      expect(world.hash()).toBe(without.hash());
    } finally { chunk.mockRestore(); }
  });
  it("mends a loaded chunk whose blocks do not match its list", () => {
    const { room, world, ledger, x, y, z } = pair();
    room.setBlock(x, y + 3, z, BLOCK.dirt); ledger.apply(room.take());
    const loaded = Object.values(world).find((v): v is { map: Map<number, { blocks: Uint16Array }> } => v?.map instanceof Map)!;
    expect(world.get(x, y + 3, z)).toBe(BLOCK.dirt);
    loaded.map.get(keyOf(x >> 4, z >> 4))!.blocks[((y + 3) << 8) | ((z & 15) << 4) | (x & 15)] = 0;
    expect(world.get(x, y + 3, z)).toBe(0);
    ledger.replace(room.exportEdits());
    expect(world.get(x, y + 3, z)).toBe(BLOCK.dirt);
  });
});

describe("the browser's streamed world", () => {
  /** Runs the world thread's work a little at a time, so chunks are always under way while changes arrive. */
  const breathe = async (n = 1) => { for (let i = 0; i < n; i++) await new Promise((done) => setTimeout(done, 0)); };

  /** The world thread at the far end of a slow queue, so a chunk can be out of date by the time it arrives. */
  function lateWorker(): Worker {
    const w = { onmessage: null, onerror: null } as unknown as Worker, late = (f: () => void) => setTimeout(f, 6);
    let open = true;
    const streamer = new Streamer((m) => { const copy = structuredClone(m); late(() => { if (open) w.onmessage?.({ data: copy } as MessageEvent); }); });
    const work = setInterval(() => { for (let i = 0; i < 6 && streamer.step(); i++); }, 1);
    w.postMessage = (m: unknown) => { const copy = structuredClone(m) as Parameters<typeof streamer.handle>[0]; late(() => streamer.handle(copy)); };
    w.terminate = () => { open = false; clearInterval(work); };
    return w;
  }

  it("stays equal to the room while it streams, whatever changes and changes back meanwhile", async () => {
    const room = new Land(42), s = room.spawn, x = Math.floor(s.x), z = Math.floor(s.z), client = new WorldClient(42, { worker: lateWorker }), ledger = new Ledger(client), r = new Rng(4);
    room.load(x, z, 6);
    client.stream(x, z, 32); await client.ready(x, z, 16);
    const first = new Map<string, number>(), touched: [number, number, number][] = [];
    for (let round = 0; round < 80; round++) {
      if (round % 20 === 10) client.stream(x + (round % 40 === 10 ? 45 : -20), z, 32);
      for (let i = 0; i < 12; i++) {
        const old = touched.length && r.chance(0.5) ? touched[r.int(0, touched.length - 1)] : null, c: [number, number, number] = old ?? [x + r.int(-80, 80), r.int(30, 70), z + r.int(-80, 80)], key = c.join();
        if (!first.has(key)) { first.set(key, room.get(...c)); touched.push(c); }
        room.setBlock(...c, r.chance(0.5) ? first.get(key)! : BLOCK.stone_bricks);
      }
      ledger.apply(room.take()); ledger.settle(round);
      await breathe(3);
    }
    await client.ready(x - 20, z, 24);
    for (let i = 0; i < 61; i++) { ledger.settle(200 + i); await breathe(2); }
    expect(client.hash()).toBe(room.hash());
    let looked = 0;
    for (const [cx, cy, cz] of touched) if (client.isLoaded(cx, cz)) { looked++; expect(client.get(cx, cy, cz)).toBe(room.get(cx, cy, cz)); }
    expect(looked).toBeGreaterThan(50);
    client.dispose();
  }, 300_000);

  it("forgets a change that came while its chunk was on the way, once it is taken back", async () => {
    for (const mine of [false, true]) {
      const room = new Land(42), s = room.spawn, x = Math.floor(s.x), z = Math.floor(s.z), y = 90, held: (() => void)[] = [];
      let hold = true;
      const w = { onmessage: null, onerror: null, terminate() {} } as unknown as Worker;
      const streamer = new Streamer((m) => { const copy = structuredClone(m), give = () => w.onmessage?.({ data: copy } as MessageEvent); if (hold) held.push(give); else give(); });
      w.postMessage = (m: unknown) => streamer.handle(structuredClone(m) as Parameters<typeof streamer.handle>[0]);
      const client = new WorldClient(42, { worker: () => w }), ledger = new Ledger(client);
      room.load(x, z, 1); client.stream(x, z, 32);
      while (streamer.step());
      expect(client.isLoaded(x, z)).toBe(false);
      const made = room.get(x, y, z);
      room.setBlock(x, y, z, BLOCK.stone_bricks); ledger.apply(room.take());
      hold = false; for (const give of held.splice(0)) give();
      expect([client.isLoaded(x, z), client.get(x, y, z)]).toEqual([true, BLOCK.stone_bricks]);
      // Taken back by a friend, or by the guest's own hands a moment before the room says so.
      if (mine) { ledger.seq = 5; ledger.setBlock(x, y, z, made); }
      room.setBlock(x, y, z, made); ledger.apply(room.take()); ledger.settle(5);
      expect([client.get(x, y, z), client.editCount, room.edits.size]).toEqual([made, 0, 0]);
      expect(client.hash()).toBe(room.hash());
      client.dispose();
    }
  });

  it("holds nothing of a block that was taken back while its chunk was on the way, whoever is at work there when it arrives", () => {
    const thread = (o: Streamer) => (o as unknown as { world: World }).world;
    // Nobody; the guest, who digs at it at once; or a friend, who lays another block there and takes that one back as well.
    for (const hand of ["nobody", "mine", "a friend's"]) for (const late of [0, 100]) {
      const room = new Land(42), s = room.spawn, x = Math.floor(s.x), z = Math.floor(s.z), y = 90, box: unknown[] = [], w = { onmessage: null, onerror: null, terminate() {} } as unknown as Worker;
      const streamer = new Streamer((m) => { box.push(structuredClone(m)); }), arrive = () => { while (streamer.step()); for (const data of box.splice(0)) w.onmessage?.({ data } as MessageEvent); };
      w.postMessage = (m: unknown) => streamer.handle(structuredClone(m) as Parameters<typeof streamer.handle>[0]);
      const client = new WorldClient(42, { worker: () => w }), ledger = new Ledger(client), told = (state: number) => { room.setBlock(x, y, z, state); ledger.apply(room.take()); };
      room.load(x, z, 1); const made = room.get(x, y, z);
      told(BLOCK.stone_bricks); client.stream(x, z, 32); while (streamer.step());
      // The chunk has left the world thread with the brick in it, and now the brick goes.
      told(made);
      for (let i = 0; i < late; i++) ledger.settle(i);
      expect(client.isLoaded(x, z)).toBe(false);
      arrive();
      if (hand === "mine") { ledger.seq = 200; ledger.setBlock(x, y, z, made); }
      if (hand === "a friend's") { told(BLOCK.dirt); told(made); }
      for (let i = 0; i < 70; i++) { ledger.settle(200 + i); arrive(); }
      expect([client.get(x, y, z), thread(streamer).get(x, y, z), client.editCount, ledger.guessing], `${hand}, ${late}`).toEqual([made, made, 0, 0]);
      expect(client.hash()).toBe(room.hash());
      client.dispose();
    }
  });

  it("builds no mesh again for a friend's work beyond the horizon", async () => {
    const room = new Land(42), s = room.spawn, client = new WorldClient(42, { worker: false }), ledger = new Ledger(client);
    client.stream(s.x, s.z, 32);
    while (!client.progress.total || client.progress.done < client.progress.total) await breathe();
    await breathe(10);
    let meshes = 0; client.onRegion(() => { meshes++; });
    room.load(400, 400, 1);
    for (let i = 0; i < 50; i++) { room.setBlock(400 + i % 10, 60 + Math.floor(i / 10), 400, BLOCK.dirt); ledger.apply(room.take()); }
    await breathe(20);
    expect(meshes).toBe(0);
    expect(client.hash()).toBe(room.hash());
    client.dispose();
  }, 300_000);
});

describe("smooth motion", () => {
  const at = (x: number): ThingState => ({ id: 12, kind: "maker", x, y: 0, z: 0, yaw: 0, pitch: 0, action: "walk", since: 0, stride: x, hurt: 0, tint: 0.5, item: null, count: 1, friend: false, away: false, burning: false, shorn: false, offhand: null, worn: [null, null, null, null], draw: 0, rider: 0, owner: 0, hurting: false, young: false, fond: false, rests: false });

  it("moves others evenly although their pictures arrive unevenly", () => {
    const p = new Playout(), r = new Rng(8), track = new Track(0, at(0)), out = blank(at(0)), steps: number[] = [];
    let ms = 0, last: number | null = null, next = SNAP_TICKS;
    const due: { ms: number; tick: number }[] = [];
    for (let i = 0; i < 1800; i++) {
      ms += 1000 / 60;
      if (i === next) { due.push({ ms: ms + 60 + r.range(0, 45), tick: i }); next += SNAP_TICKS; }
      while (due.length && due[0].ms <= ms) { const d = due.shift()!; p.heard(d.tick, ms); track.add(d.tick, at(d.tick * 0.07)); }
      p.advance(1, ms);
      track.sample(p.at, out, p.latest);
      if (i > 300) { if (last !== null) steps.push(out.x - last); last = out.x; }
    }
    // Walking pace is 0.07 blocks a tick. No frame stands still and none leaps.
    expect(Math.min(...steps)).toBeGreaterThan(0.05); expect(Math.max(...steps)).toBeLessThan(0.09);
    expect(p.latest - p.at).toBeLessThan(24);
  });

  it("stands still through silence and does not slide across a jump", () => {
    const t = new Track(0, at(0)), out = blank(at(0));
    t.add(6, at(1)); t.add(66, at(2));
    expect(t.sample(50, out, 66).x).toBe(1);
    expect(t.sample(63, out, 66).x).toBeCloseTo(1.5);
    t.add(72, at(80));
    expect(t.sample(69, out, 72).x).toBe(80);
  });

  it("guesses a little further while pictures are late, and not at all about something that a later picture leaves out", () => {
    const t = new Track(0, at(0)), out = blank(at(0));
    t.add(6, at(1));
    expect(t.sample(9, out, 6).x).toBeCloseTo(1.5);
    expect(t.sample(60, out, 6).x).toBe(2);
    for (const tick of [9, 60, 6000]) expect([t.sample(tick, out, 12).x, out.vx]).toEqual([1, 0]);
  });
});
