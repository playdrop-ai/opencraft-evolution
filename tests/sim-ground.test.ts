/** Things on the ground: they wait for their land, come out of what is built over them, and nothing the story needs is ever lost. */
import { describe, expect, it } from "vitest";
import { FIST, ITEMS, isStory, itemDef } from "../src/content/items";
import { makeState } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import { BODY, DROP } from "../src/sim/tuning";
import { trimDrops, type Drop } from "../src/sim/drops";
import { addItem, countOf, emptySlots } from "../src/sim/inventory";
import { guarded, harm } from "../src/sim/vitals";
import { blocked } from "../src/sim/body";
import { NO_INPUT, Sim } from "../src/sim";
import { restoreWorld, stateOf } from "../server/keeping";
import { Land } from "../server/land";
import { loadMember } from "../server/member";
import { SharedSim } from "../server/shared-sim";
import { FLOOR, FakeWorld, newSim, press, run } from "./sim-fake-world";

/** Lays a thing down well out of the maker's reach. */
const lay = (sim: Sim, item: string, count = 1, x = 40.5, z = 0.5, y = FLOOR + 1.2) => sim.toss(item, count, x, y, z, false);

describe("things on the ground", () => {
  it("wait where they lie while the land under them is not there, and only their age goes on", () => {
    const world = new FakeWorld(), sim = newSim(world), d = lay(sim, "raw_iron", 5);
    run(sim, 60);
    const y = d.y;
    world.loaded = (x) => x < 32;
    run(sim, 1200);
    expect(sim.drops).toContain(d);
    expect([d.x, d.y, d.z]).toEqual([40.5, y, 0.5]);
    expect(d.age).toBeGreaterThan(20);
    world.loaded = () => true;
    run(sim, 60);
    expect(sim.drops).toContain(d);
    expect(d.y).toBeCloseTo(y, 3);
  });

  it("wait in the air too, and fall on once the land is back", () => {
    const world = new FakeWorld(), sim = newSim(world), d = lay(sim, "stick", 1, 40.5, 0.5, FLOOR + 9);
    run(sim, 12);
    world.loaded = (x) => x < 32;
    run(sim, 600);
    expect(d.y).toBeGreaterThan(FLOOR + 5);
    world.loaded = () => true;
    run(sim, 120);
    expect(d.y).toBeCloseTo(FLOOR + 1, 2);
  });

  it("wear away after five minutes, but not what the story needs", () => {
    const sim = newSim();
    lay(sim, "raw_iron"); lay(sim, "wayspark", 1, 44.5); lay(sim, "umbrite", 3, 48.5); lay(sim, "storm_veil", 1, 56.5);
    for (const d of sim.drops) d.age = DROP.life - 1;
    run(sim, 180);
    expect(sim.drops.map((d) => [d.item, d.count])).toEqual([["wayspark", 1], ["umbrite", 3], ["storm_veil", 1]]);
  });

  it("know what the story needs", () => {
    expect(ITEMS.filter((i) => isStory(i.key)).map((i) => i.key).sort()).toEqual(["storm_veil", "umbrite", "wayspark"]);
    // Every keepsake is one of them, so a new one is not forgotten here.
    for (const i of ITEMS) if (i.group === "keepsake") expect(isStory(i.key), i.key).toBe(true);
  });

  it("come out on top of a block that is set where they lie", () => {
    const world = new FakeWorld(), sim = newSim(world), d = lay(sim, "wayspark");
    run(sim, 60);
    world.put(40, FLOOR + 1, 0, "sandstone");
    run(sim, 60);
    expect(d.y).toBeCloseTo(FLOOR + 2, 2);
    // Under a low roof they come out beside it.
    for (const x of [39, 40, 41]) world.put(x, FLOOR + 3, 0, "sandstone");
    world.put(40, FLOOR + 2, 0, "sandstone");
    run(sim, 60);
    expect(Math.floor(d.x) === 40 && Math.floor(d.z) === 0).toBe(false);
    expect(d.y).toBeCloseTo(FLOOR + 1, 2);
  });

  it("lie on top of the land again if they ever fall out of the world", () => {
    const world = new FakeWorld(), sim = newSim(world), d = lay(sim, "raw_iron", 2);
    d.y = -7.9; d.vy = -20;
    for (let y = 0; y < 3; y++) world.setBlock(40, y, 0, 0);
    run(sim, 90);
    expect(sim.drops).toContain(d);
    expect(d.y).toBeCloseTo(FLOOR + 1, 2);
  });
});

describe("an arrow somebody paid for", () => {
  const arrow = { item: "arrow", y: FLOOR + 5, z: 0.5, vx: 40, vy: 4, vz: 0, damage: 2, light: false, weight: 12, keep: true }, lying = (sim: Sim) => sim.drops.filter((d) => d.item === "arrow").reduce((n, d) => n + d.count, 0);
  it("shows the velocity of a shot and clears it when the same view is reused for a loose arrow", () => {
    const sim = newSim(new FakeWorld());
    sim.addShot({ ...arrow, x: 12, from: sim.player.id });
    expect(sim.view(0).drops[0].flight).toEqual([40, 4, 0]);
    run(sim, 3);
    const s = sim.shots[0];
    expect(sim.view(.5).drops[0].flight).toEqual([s.vx, s.vy, s.vz]);
    sim.shots.length = 0;
    lay(sim, "arrow");
    expect(sim.view(0).drops[0].flight).toBeUndefined();
  });

  it("lies where it leaves the land that is there, and falls once somebody comes for it", () => {
    const world = new FakeWorld(), sim = newSim(world); world.loaded = (x) => x < 32;
    sim.addShot({ ...arrow, x: 20.5, from: sim.player.id }); sim.addShot({ ...arrow, x: 20.5, keep: undefined, from: sim.player.id }); sim.addShot({ ...arrow, x: 20.5, item: "glow_arrow", light: true, from: sim.player.id });
    run(sim, 120); expect([sim.shots.length, sim.drops.map((d) => d.item)]).toEqual([0, ["arrow"]]);
    world.loaded = () => true; run(sim, 120); expect(sim.drops[0].y).toBeLessThan(FLOOR + 1.1);
  });
  it("is still there when whoever shot it has gone, or when the room ends while it flies", () => {
    const sim = new SharedSim(new Land(42), "journey"), m = loadMember(0, "1", "Ann", { x: 0.5, y: 100, z: 0.5 }, null), shoot = (from: number) => sim.addShot({ ...arrow, x: 0.5, y: 100, from });
    sim.lively = false; m.present = true; sim.members.add(m); sim.land.ground(0, 0);
    for (let i = 0; i < 3; i++) shoot(m.id); sim.addShot({ ...arrow, x: 0.5, y: 100, item: "glow_arrow", light: true, from: m.id });
    expect(sim.drops).toEqual([]);
    const next = new SharedSim(new Land(42), "journey"); restoreWorld(next, { regions: [], state: JSON.parse(JSON.stringify(stateOf(sim))) } as never);
    expect([lying(next), lying(sim), next.drops.every((d) => d.item === "arrow")]).toEqual([3, 0, true]);
    const bo = loadMember(1, "2", "Bo", { x: 6.5, y: 100, z: 6.5 }, null); bo.present = true; sim.members.add(bo);
    sim.members.delete(m); sim.advance(); expect([sim.shots.length, lying(sim)]).toEqual([0, 3]);
  });
});

describe("a chest", () => {
  /** A chest the maker set down at x 4, with three things in it. */
  const filled = () => {
    const world = new FakeWorld(), sim = newSim(world);
    sim.setBlock(4, FLOOR + 1, 0, makeState(BLOCK.chest), sim.player.id);
    const box = sim.containerAt(4, FLOOR + 1, 0);
    addItem(box, "wayspark", 1); addItem(box, "umbrite", 7); addItem(box, "dirt", 60);
    return { world, sim };
  };
  const all = (sim: Sim) => { const n: Record<string, number> = {}; for (const d of sim.drops) n[d.item] = (n[d.item] ?? 0) + d.count; return n; };

  it("leaves what it held on the ground, whoever clears its cell", () => {
    for (const state of [0, makeState(BLOCK.sandstone)]) {
      const { sim } = filled();
      expect(sim.setBlock(4, FLOOR + 1, 0, state, 0)).toBe(true);
      expect(all(sim)).toEqual({ wayspark: 1, umbrite: 7, dirt: 60 });
      expect(sim.containers.size).toBe(0);
    }
  });

  it("gives everything back once, and itself, when it is broken by hand", () => {
    const { sim } = filled();
    sim.breakBlock(4, FLOOR + 1, 0, sim.player.id, itemDef("iron_axe")!.tool!);
    expect(all(sim)).toEqual({ wayspark: 1, umbrite: 7, dirt: 60, chest: 1 });
    // One that nobody ever opened holds its find, and gives that once too.
    const other = newSim(), { cells } = other.world as FakeWorld;
    cells.set(`9,${FLOOR + 1},0`, makeState(BLOCK.chest));
    other.breakBlock(9, FLOOR + 1, 0, other.player.id, FIST);
    const once = all(other);
    expect(once.bread).toBeGreaterThan(0); expect(once.bread).toBeLessThan(4); expect(once.chest).toBe(1);
    // Somebody who still looks into it finds nothing new.
    expect(other.containerAt(9, FLOOR + 1, 0).every((s) => s === null)).toBe(true);
    expect(other.containers.size).toBe(0);
  });
});

describe("a crowded ground", () => {
  let id = 100;
  const pile = (item: string, by = 0, age = 1, x = id * 3, count = 1): Drop => ({ id: id++, item, count, x, y: 0, z: 0, px: x, py: 0, pz: 0, vx: 0, vy: 0, vz: 0, age, hold: 0, ground: true, ...(by ? { by } : {}) });
  const total = (l: readonly Drop[], item: string) => l.reduce((n, d) => n + (d.item === item ? d.count : 0), 0);

  it("joins far piles of one kind before anything goes", () => {
    const sim = newSim();
    lay(sim, "wayspark", 1, 40.5); lay(sim, "diamond_pickaxe", 1, 44.5);
    for (let i = 0; i < 300; i++) lay(sim, i % 2 ? "dirt" : "limestone", 2, 50.5 + i * 2);
    run(sim, 3);
    expect(sim.drops).toHaveLength(DROP.cap);
    expect(["dirt", "limestone", "wayspark", "diamond_pickaxe"].map((k) => total(sim.drops, k))).toEqual([300, 300, 1, 1]);
  });

  it("lets go of loose goods, then of tools, and never of what the story needs", () => {
    const kinds = ITEMS.map((i) => i.key), loose = ITEMS.filter((i) => i.group === "block").slice(0, 6).map((i) => i.key);
    const list = ["wayspark", "umbrite", ...loose, "wood_pickaxe", "stone_pickaxe"].map((k, i) => pile(k, 0, 200 - i));
    expect(kinds).toEqual(expect.arrayContaining(list.map((d) => d.item)));
    expect(trimDrops(list, 7).map((d) => d.item)).toEqual(["wayspark", "umbrite", ...loose.slice(3), "wood_pickaxe", "stone_pickaxe"]);
    expect(trimDrops(list, 3).map((d) => d.item)).toEqual(["wayspark", "umbrite", "stone_pickaxe"]);
    expect(trimDrops(list, 1).map((d) => d.item)).toEqual(["wayspark", "umbrite"]);
    expect(trimDrops(list, 99)).toBe(list);
  });

  it("takes from whoever has most lying about, and leaves the others alone", () => {
    const kinds = ITEMS.filter((i) => i.group === "block").map((i) => i.key);
    const ann = [pile("wayspark", 5, 299), pile("dirt", 5, 298), pile("wood_pickaxe", 5, 297)], bo = kinds.slice(0, 40).map((k, i) => pile(k, 6, i));
    const left = trimDrops([...ann, ...bo], 20);
    expect(left).toHaveLength(20);
    expect(left).toEqual(expect.arrayContaining(ann));
    // Bo's youngest stay.
    expect(left.filter((d) => d.by === 6).map((d) => d.item)).toEqual(kinds.slice(0, 17));
    // Piles of one kind join their nearest twin of the same owner, never a friend's.
    const some = [pile("dirt", 5, 1, 0), pile("dirt", 6, 9, 1), pile("dirt", 6, 5, 50), pile("dirt", 6, 3, 9)];
    expect(trimDrops(some, 3).map((d) => [d.by, d.count, d.x])).toEqual([[5, 1, 0], [6, 1, 50], [6, 2, 9]]);
  });

  it("knows who dropped a thing", () => {
    class Two extends Sim { who = 0; override dropper(): number { return this.who; } }
    const sim = new Two({ world: new FakeWorld(), spawn: { x: 0.5, y: FLOOR + 1, z: 0.5 } });
    expect("by" in lay(sim, "dirt")).toBe(false);
    sim.drops = []; sim.who = 5; lay(sim, "stick", 2, 30.5); sim.who = 6; lay(sim, "stick", 1, 34.5);
    expect(sim.drops.map((o) => [o.item, o.count, o.by])).toEqual([["stick", 2, 5], ["stick", 1, 6]]);
  });
});

describe("things thrown away", () => {
  const thrown = (pitch: number, vz = 0) => {
    const sim = newSim(), p = sim.player; run(sim, 60);
    p.slots = emptySlots(p.slots.length); p.slots[0] = { item: "dirt", count: 9 }; p.yaw = 0.4; p.pitch = pitch; p.vz = vz;
    sim.step({ ...NO_INPUT, yaw: 0.4, pitch }, [{ type: "dropStack", slot: 0, count: 5 }]);
    return { sim, p, d: sim.drops[0] };
  };
  it("stay where they fall and do not come back, wherever the maker looks", () => {
    for (const pitch of [-1.5, -1, -0.5, 0, 0.4, 1.2]) {
      const { sim, p, d } = thrown(pitch); run(sim, 60 * 3);
      const at = [d.x, d.z]; run(sim, 60 * 20);
      expect(sim.drops, `${pitch}`).toHaveLength(1); expect(countOf(p.slots, "dirt")).toBe(4);
      expect(Math.hypot(d.x - at[0], d.z - at[1])).toBeLessThan(0.05);
    }
  });
  it("are picked up again by stepping onto them, or by coming back after a walk", () => {
    const near = thrown(0); run(near.sim, 180);
    const { d } = near; expect(Math.hypot(d.x - near.p.x, d.z - near.p.z)).toBeGreaterThan(1.3);
    near.p.x = d.x; near.p.z = d.z + 0.8; run(near.sim, 30); expect(countOf(near.p.slots, "dirt")).toBe(9); expect(near.sim.drops).toEqual([]);
    // Dropped at one's own feet: it lies there until one has gone away and come back into reach.
    const feet = thrown(-1.5); run(feet.sim, 300); expect(countOf(feet.p.slots, "dirt")).toBe(4);
    const [x, z] = [feet.p.x, feet.p.z]; feet.p.x = x + 6; run(feet.sim, 30); expect(countOf(feet.p.slots, "dirt")).toBe(4);
    feet.p.x = x + 1.6; feet.p.z = z; run(feet.sim, 60); expect(countOf(feet.p.slots, "dirt")).toBe(9);
  });
  it("do not mix with things that are still wanted, and are the same after a save", () => {
    const { sim, p, d } = thrown(-1.5); run(sim, 120);
    sim.toss("dirt", 1, d.x, d.y + 0.3, d.z, false); run(sim, 120);
    expect(countOf(p.slots, "dirt")).toBe(5); expect(sim.drops.map((o) => o.count)).toEqual([5]);
    const again = newSim(); again.restore(JSON.parse(JSON.stringify(sim.snapshot()))); run(sim, 300); run(again, 300);
    expect(again.hash()).toBe(sim.hash()); expect(again.drops).toHaveLength(1);
  });
});

describe("waking at home", () => {
  /** A home at x 60, whose land may be missing, with blocks where the bed hung. */
  const built = (tall: number) => {
    const world = new FakeWorld(), sim = newSim(world);
    sim.player.home = { x: 60.5, y: FLOOR + 1, z: 0.5 };
    for (let y = 1; y <= tall; y++) for (let x = 59; x <= 61; x++) for (let z = -1; z <= 1; z++) world.put(x, FLOOR + y, z, "stone_bricks");
    return { world, sim };
  };
  const stuck = (sim: Sim) => blocked(sim.world, sim.player.x, sim.player.y, sim.player.z, BODY.half, BODY.height);

  it("never happens inside blocks, also when the land there comes in later", () => {
    const { world, sim } = built(6);
    world.loaded = (x) => x < 30;
    harm(sim, sim.player, 99);
    run(sim, 30);
    expect([sim.player.x, sim.player.y]).toEqual([60.5, FLOOR + 1]);
    // The land comes in from one side, as it does while it streams.
    world.loaded = (x) => x < 70;
    run(sim, 30);
    world.loaded = () => true;
    run(sim, 30);
    expect(stuck(sim)).toBe(false);
    expect(Math.hypot(sim.player.x - 60.5, sim.player.z - 0.5)).toBeLessThan(9);
  });

  it("never happens inside a tower higher than anybody looks", () => {
    const { sim } = built(60);
    harm(sim, sim.player, 99);
    run(sim, 30);
    expect(stuck(sim)).toBe(false);
  });
});

describe("a maker nobody steers", () => {
  /** Deep water around a maker who is well under it. */
  const pond = () => {
    const world = new FakeWorld();
    for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (let y = FLOOR - 20; y <= FLOOR; y++) world.put(x, y, z, "water");
    const sim = newSim(world);
    Object.assign(sim.player, { x: 0.5, y: FLOOR - 8, z: 0.5, vy: 0, peak: FLOOR - 8, home: { x: 30.5, y: FLOOR + 1, z: 0.5 }, camp: { x: 30.5, y: FLOOR + 1, z: 0.5 } });
    return sim;
  };

  it("keeps their breath and floats up while the room shields them, for as long as it takes", () => {
    const sim = pond(), p = sim.player;
    // A room plays three empty ticks a step for them, and then renews the shield.
    for (let i = 0; i < 20 * 90; i++) { p.shield = Math.max(p.shield, 60); run(sim, 3); }
    expect([sim.stats.faints, p.health, p.air]).toEqual([0, 20, 1]);
    expect(p.y).toBeGreaterThan(FLOOR - 1.5); expect(p.under).toBe(false);
  });

  it("comes back unharmed to a shared world, however long they were away", () => {
    const land = new Land(42), sim = new SharedSim(land, "journey"), F = 90;
    sim.lively = false;
    const m = loadMember(0, "1", "Ann", { x: 0.5, y: F + 2, z: 0.5 }, null);
    sim.members.add(m); land.ground(0.5, 0.5);
    for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (let y = F - 1; y <= F + 12; y++) land.setBlock(x, y, z, makeState(y === F - 1 || Math.max(Math.abs(x), Math.abs(z)) === 3 ? BLOCK.stone_bricks : BLOCK.water));
    Object.assign(m.maker, { x: 0.5, y: F + 2, z: 0.5, vy: 0 });
    // What the room does for somebody who is away, twenty times a second.
    m.present = false;
    for (let i = 0; i < 20 * 120; i++) { for (let k = 0; k < 3; k++) sim.idle(m, k); m.maker.shield = Math.max(m.maker.shield, 60); sim.advance(); }
    expect([m.stats.faints, m.maker.health, m.maker.air]).toEqual([0, 20, 1]);
    expect(m.maker.y).toBeGreaterThan(F + 10);
  });

  it("sinks and drowns as ever without that, and right after a blow", () => {
    const sim = pond(), p = sim.player;
    harm(sim, p, 1);
    expect(guarded(p)).toBe(false);
    const { y } = p;
    run(sim, 60);
    expect(p.y).toBeLessThan(y - 1);
    expect(p.air).toBeLessThan(0.97);
    run(sim, 60 * 60);
    expect(sim.stats.faints).toBe(1);
  });
});

describe("what a frame shows of a moving body", () => {
  /** Largest change from one picture to the next, at four pictures a tick. */
  const jumps = (sim: Sim, ticks: number, id: number, read: (a: ReturnType<Sim["view"]>["actors"][number]) => number, each: () => void = () => sim.step()) => {
    let last = NaN, most = 0;
    for (let i = 0; i < ticks; i++) {
      each();
      for (const a of [0.25, 0.5, 0.75, 1]) { const now = read(sim.view(a).actors.find((o) => o.id === id)!); if (!Number.isNaN(last)) most = Math.max(most, Math.abs(now - last)); last = now; }
    }
    return most;
  };
  const still = () => { const sim = newSim(); Object.assign(sim.waylamps[0], { state: "awake", raised: false, x: 9e5 }); return sim; };

  it("blends the speed and the steps of a creature over its slow tick", () => {
    const sim = still(), c = sim.addCreature("sheep", 12, FLOOR + 1, 0.5), pace = () => Math.hypot(c.vx, c.vz);
    run(sim, 30);
    Object.assign(c, { mood: "scared", clock: 1.5, tx: 11, tz: 0.5 });          // it takes fright and runs
    let last = pace(), raw = 0;
    const each = () => { sim.step(); raw = Math.max(raw, Math.abs(pace() - last)); last = pace(); };
    const shown = jumps(sim, 75, c.id, (a) => Math.hypot(a.vx, a.vz), each);
    expect(raw).toBeGreaterThan(1);
    // Twelve pictures share what one slow tick changes.
    expect(shown).toBeLessThan(raw / 8);
    c.clock = 1.5;
    const walked = c.stride;
    expect(jumps(sim, 60, c.id, (a) => a.stride)).toBeLessThan(0.06);
    expect(c.stride).toBeGreaterThan(walked + 1);
  });

  it("ends on the tick exactly where the body is", () => {
    const sim = still(), c = sim.addCreature("sheep", 8, FLOOR + 1, 0.5);
    sim.strike(c, 0.1, 6, 0.5, false);
    for (let i = 0; i < 60; i++) {
      sim.step(press({ moveZ: 1, sprint: true }));
      const me = sim.view(1).actors[0], p = sim.player;
      expect([me.vx - p.vx, me.vz - p.vz, me.stride - p.stride]).toEqual([0, 0, 0]);
      if (sim.tick % 3 === 2) { const a = sim.view(1).actors[1]; expect([a.vx - c.vx, a.vy - c.vy, a.vz - c.vz, a.stride - c.stride]).toEqual([0, 0, 0, 0]); }
    }
  });

  it("lets a fall end at once, because picture and sound know a landing by that", () => {
    for (const kind of ["maker", "sheep"] as const) {
      const sim = still(), seen: number[] = [], body = kind === "maker" ? sim.player : sim.addCreature(kind, 8, FLOOR + 1, 0.5);
      body.y += 8;
      for (let i = 0; i < 120; i++) { sim.step(); for (const a of [0.2, 0.6]) seen.push(sim.view(a).actors.find((o) => o.id === body.id)!.vy); }
      const at = seen.findIndex((v, i) => i > 0 && seen[i - 1] < -5 && v > -1.5);
      expect(at, kind).toBeGreaterThan(0);
      expect(seen[at - 1]).toBeLessThan(-10);
    }
  });

  it("starts from where the body is after a save, and leaves the state alone", () => {
    const sim = still(), c = sim.addCreature("sheep", 8, FLOOR + 1, 0.5);
    sim.strike(c, 0.1, 6, 0.5, false);
    run(sim, 10);
    const before = sim.hash();
    sim.view(0.5);
    expect(sim.hash()).toBe(before);
    const again = new Sim({ world: sim.world }); again.restore(sim.snapshot());
    const a = again.view(0.3).actors[1];
    expect([a.vx - c.vx, a.vz - c.vz]).toEqual([0, 0]);
  });
});
