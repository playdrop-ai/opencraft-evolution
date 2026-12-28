/**
 * Counts things. A maker without a plan walks, digs, builds, throws things about, sleeps, faints and travels, while holes, water, missing
 * land, creatures of the night and closing worlds do their worst. A few kinds of things that nothing in this world makes or uses up are counted all the way:
 * what the maker carries, wears and has lying in the crafting grid, and what lies in chests and on the ground must always add up.
 */
import { CHEST, DAY_TICKS, SLOT, makeState, type Command } from "../src/contract";
import { BLOCK, blockDef } from "../src/content/blocks";
import { FIST, isStory, itemDef } from "../src/content/items";
import { RECIPES } from "../src/content/recipes";
import { Sim } from "../src/sim";
import { blocked } from "../src/sim/body";
import { addItem } from "../src/sim/inventory";
import { Rng } from "../src/sim/num";
import { OWN } from "../src/sim/maker";
import { BODY, DROP, SDT } from "../src/sim/tuning";
import { harm } from "../src/sim/vitals";
import { FAR, FLOOR, FakeWorld, press } from "./sim-fake-world";

/** No recipe takes any of these, so a grid with one of them in it makes nothing. A worn thing counts as long as it is whole. */
export const COUNTED = ["wayspark", "umbrite", "storm_veil", "raw_iron", "iron_helmet", "diamond_pickaxe"] as const;
export interface Ledger {
  ticks: number; /** First thing that did not add up, or null. */ wrong: string | null;
  /** What wore away on the ground, as the rules want it. */ worn: number;
  /** How often each of the dangers came up, so nobody trusts a run in which nothing happened. */ met: Record<string, number>;
}

export function count(sim: Sim): Record<string, number> {
  const n: Record<string, number> = Object.fromEntries(COUNTED.map((k) => [k, 0]));
  const add = (item: string, c: number) => { if (item in n) n[item] += c; };
  for (const s of sim.player.slots) if (s) add(s.item, s.count);
  for (const box of sim.containers.values()) for (const s of box) if (s) add(s.item, s.count);
  for (const d of sim.drops) add(d.item, d.count);
  return n;
}

export function audit(seed: number, ticks: number): Ledger {
  const r = new Rng(seed), world = new FakeWorld(seed), met: Record<string, number> = {}, hit = (k: string, n = 1) => { met[k] = (met[k] ?? 0) + n; };
  const near = (span: number) => r.int(-span, span), chance = (p: number) => r.next() < p;
  let sim = new Sim({ world, spawn: { x: 0.5, y: FLOOR + 1, z: 0.5 }, waylamps: FAR });
  // Land comes in squares of sixteen, as far as `sight`, and now and then one of them is missing.
  let sight = 5, holes = 0;
  world.loaded = (x, z) => {
    const p = sim.player, a = x >> 4, b = z >> 4;
    return Math.max(Math.abs(a - (Math.floor(p.x) >> 4)), Math.abs(b - (Math.floor(p.z) >> 4))) <= sight && !(holes && ((a * 7 + b * 13 + holes) & 7) === 0);
  };
  for (let x = 6; x < 14; x++) for (let z = 6; z < 14; z++) for (let y = FLOOR - 5; y <= FLOOR; y++) world.put(x, y, z, "water");
  sim.step();
  for (const k of COUNTED) addItem(sim.player.slots, k, k === "raw_iron" ? 60 : k === "wayspark" || k === "umbrite" ? 9 : 3);
  addItem(sim.player.slots, "chest", 6);
  let had = count(sim), worn = 0, input = press({});
  const boxes = () => [...sim.containers.keys()].map((k) => k.split(",").map(Number) as [number, number, number]);
  const pages = RECIPES.map((c) => c.id);
  const wrong = (what: string): Ledger => ({ ticks: sim.tick, wrong: `seed ${seed}, tick ${sim.tick}: ${what}`, worn, met });

  for (let t = 0; t < ticks; t++) {
    const p = sim.player, px = Math.floor(p.x), py = Math.floor(p.y), pz = Math.floor(p.z), orders: Command[] = [];
    if (t % 20 === 0) input = press({ moveX: near(1), moveZ: near(1), yaw: r.range(-3, 3), pitch: r.range(-1.5, 0.6), jump: chance(0.3), sprint: chance(0.4), crouch: chance(0.1), primary: chance(0.25), secondary: chance(0.15), slot: r.int(0, 8) });
    if (chance(0.03)) orders.push({ type: "dropStack", slot: r.int(0, OWN - 1), count: chance(0.7) ? 1 : 99 });
    if (chance(0.01)) {                                                       // a chest is opened, and a few things go back and forth
      const box = boxes().find(([x, y, z]) => Math.abs(x - px) < 4 && Math.abs(y - py) < 4 && Math.abs(z - pz) < 4);
      if (box && blockDef(world.get(...box)).key === "chest") {
        hit("chests used"); sim.open = { station: "chest", x: box[0], y: box[1], z: box[2] };
        for (let i = 0; i < 4; i++) { const slot = () => (chance(0.4) ? SLOT.box + r.int(0, CHEST - 1) : r.int(0, OWN - 1)); orders.push(chance(0.4) ? { type: "sendStack", from: slot() } : { type: "moveStack", from: slot(), to: slot(), count: r.int(1, 60) }); }
        if (chance(0.5)) orders.push({ type: "closeContainer" });
      }
    }
    if (chance(0.01)) orders.push({ type: "moveStack", from: r.int(0, OWN - 1), to: r.int(0, OWN - 1), count: r.int(1, 60) });
    if (chance(0.01)) { hit("recipes laid out"); orders.push({ type: "layRecipe", recipe: pages[r.int(0, pages.length - 1)], all: chance(0.5) }, { type: "craft", all: chance(0.3), to: chance(0.5) ? r.int(0, 35) : undefined }); if (chance(0.5)) orders.push({ type: "clearGrid" }); }
    if (chance(0.01)) orders.push({ type: "sendStack", from: r.int(0, SLOT.result) });
    if (chance(0.0004)) {                                                     // everything out, piece by piece, all over the place
      hit("crowds");
      for (let i = 0; i < 150; i++) { sim.toss(["dirt", "limestone", "stone"][i % 3], 1, p.x + near(30), FLOOR + r.int(2, 9), p.z + near(30)); }
      for (const [i, s] of p.slots.entries()) if (s && COUNTED.includes(s.item as never)) { const n = Math.min(s.count, 12); s.count -= n; if (!s.count) p.slots[i] = null; for (let k = 0; k < n; k++) sim.toss(s.item, 1, p.x + near(30), FLOOR + 3, p.z + near(30)); }
    }
    if (chance(0.002)) { hit("chests set down"); sim.setBlock(px + near(4), FLOOR + r.int(1, 2), pz + near(4), makeState(BLOCK.chest), p.id); }
    if (chance(0.002)) { const all = boxes(), box = all[r.int(0, Math.max(0, all.length - 1))]; if (box && blockDef(world.get(...box)).key === "chest") { hit("chests lost"); if (chance(0.5)) sim.breakBlock(...box, p.id, chance(0.5) ? itemDef("iron_axe")!.tool! : FIST); else sim.setBlock(...box, chance(0.5) ? 0 : makeState(BLOCK.sandstone), 0); } }
    const d = sim.drops.length ? sim.drops[r.int(0, sim.drops.length - 1)] : null;
    if (d && chance(0.01)) { hit("things built over"); sim.setBlock(Math.floor(d.x), Math.floor(d.y + 0.1), Math.floor(d.z), makeState(chance(0.5) ? BLOCK.sandstone : BLOCK.stone_bricks), 0); }
    if (d && chance(0.005)) { hit("ground dug away"); const x = Math.floor(d.x), z = Math.floor(d.z), down = chance(0.2) ? FLOOR + 1 : 3; for (let i = 0; i < down; i++) sim.setBlock(x, FLOOR - i, z, 0, 0); }
    if (chance(0.002)) { hit("things of the night"); sim.addCreature(chance(0.5) ? "zombie" : "spider", p.x + near(6), FLOOR + 1, p.z + near(6)); }
    if (sim.creatures.length && chance(0.002)) { hit("blows"); const c = sim.creatures[r.int(0, sim.creatures.length - 1)]; sim.strike(c, r.range(0.5, 6), p.x, p.z, chance(0.3)); }
    if (chance(0.0015)) { sim.dayTick = Math.floor(DAY_TICKS * (chance(0.7) ? 0.7 : 0.2)); hit("other hours"); }
    if (chance(0.0004) && p.rest <= 0) { hit("nights slept"); sim.dayTick = Math.floor(DAY_TICKS * 0.7); p.rest = 1; }
    if (chance(0.0004)) { hit("homes built over"); const h = p.camp; for (let y = 0; y < r.int(2, 50); y++) for (let x = -1; x < 2; x++) for (let z = -1; z < 2; z++) if (blockDef(world.get(Math.floor(h.x) + x, Math.floor(h.y) + y, Math.floor(h.z) + z)).key !== "chest") world.setBlock(Math.floor(h.x) + x, Math.floor(h.y) + y, Math.floor(h.z) + z, makeState(BLOCK.stone_bricks)); }
    if (chance(0.0005)) { hit("faints"); p.shield = 0; harm(sim, p, 99); }
    if (chance(0.0006)) { hit("journeys"); p.x += near(180); p.z += near(180); p.y = p.peak = world.top(Math.floor(p.x), Math.floor(p.z)) + 1; }
    if (Math.abs(p.x) + Math.abs(p.z) > 500) { p.x = near(20) + 0.5; p.z = near(20) + 0.5; p.y = p.peak = world.top(Math.floor(p.x), Math.floor(p.z)) + 1; }
    if (chance(0.001)) { hit("land lost"); sight = r.int(0, 6); holes = chance(0.4) ? r.int(1, 50) : 0; }
    if (chance(0.0008)) {
      const s = sim.snapshot(), leaves = chance(0.5);
      // A solo world is saved as it stands. A room keeps no wild creatures.
      hit(leaves ? "rooms closed" : "worlds closed");
      if (leaves) s.creatures = s.creatures.filter((c) => c.friend);
      const next = new Sim({ world, waylamps: FAR }), old = sim;
      next.restore(s); sim = next;
      if (!leaves && next.hash() !== old.hash()) return wrong("a saved world differs");
    }
    const old = sim.drops.reduce((n, o) => (!isStory(o.item) && o.age + SDT > (o.fell ? DROP.fell : DROP.life) ? { ...n, [o.item]: (n[o.item] ?? 0) + o.count } : n), {} as Record<string, number>);
    const unsure = sim["unsure"];
    sim.step(input, orders);
    // Whoever was sent home or came out of a save has been looked at now, and has to stand free.
    if (unsure && !sim["unsure"]) { hit("arrivals"); const q = sim.player; if (blocked(world, q.x, q.y, q.z, BODY.half, BODY.crouchHeight)) return wrong(`the maker woke in blocks at ${[q.x, q.y, q.z]}`); }
    if (sim.tick % 3 === 0 || orders.length) {
      const now = count(sim);
      for (const k of COUNTED) if (now[k] !== had[k]) {
        const gone = had[k] - now[k];
        if (gone < 0 || gone > (old[k] ?? 0)) return wrong(`${k} went from ${had[k]} to ${now[k]}, of which ${old[k] ?? 0} were old`);
        worn += gone;
      }
      had = now;
      // What wore away comes back into the pack, or there would soon be nothing left to lose.
      for (const k of COUNTED) if (had[k] < 4) { const left = addItem(sim.player.slots, k, 5); had[k] += 5 - left; }
      if (sim.tick % 3 === 0 && sim.drops.length > DROP.cap) return wrong(`${sim.drops.length} piles on the ground`);
    }
    if (sim.tick % 60 === 0) for (const o of sim.drops) if (o.y < -9 || o.y > 140) return wrong(`${o.item} at height ${o.y}`);
  }
  return { ticks: sim.tick, wrong: null, worn, met };
}
