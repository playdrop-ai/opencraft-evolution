/** The scenes the clock looks at: every hour, every kind of creature, and the moments in which a rule has much to do at once. */
import { DAY_TICKS, MOST, type CreatureKind, type PlayerInput } from "../../src/contract";
import { BLOCK, blockDef } from "../../src/content/blocks";
import { makeState, stateId } from "../../src/contract";
import { NO_INPUT, Sim, type WorldPort } from "../../src/sim";
import type { Maker } from "../../src/sim/maker";
import { deepLamp, goldFlames, isGold } from "../../src/sim/ring";
import { lightKeg } from "../../src/sim/blast";
import { gild } from "../../src/sim/deep";
import { V_DOOR_TOP, V_UPPER, WATER, isDimmed, setDimmed } from "../../src/sim/variants";
import { World } from "../../src/world";
import type { Chunk } from "../../src/world/chunks";
import { Land } from "../../server/land";
import { Member } from "../../server/member";
import { SharedSim } from "../../server/shared-sim";

export interface Stage {
  sim: Sim;
  /** Between two steps, and not counted: land comes in, the scene moves on. */
  before?(tick: number): void;
  step(tick: number): void;
  /** What became of it, so that a scene that shows nothing is noticed. */
  note?(): string;
}
export interface Scene { ticks: number; open(seed: number, room: boolean): Stage }

/** Land once made is kept, so that only the first round pays for it. */
const made = new Map<string, Uint16Array>();
function keep(w: World): void {
  const own = w.generator.chunk.bind(w.generator);
  w.generator.chunk = (cx, cz) => {
    const k = `${w.seed},${cx},${cz}`; let b = made.get(k);
    if (!b) made.set(k, (b = own(cx, cz)));
    return b.slice();
  };
}
/** The world as the page has it: a change shows at once and goes to the world thread as a message, and light comes back later. */
class PageWorld extends World {
  private readonly sent: [Chunk, number, number, number][] = [];
  override setBlock(x: number, y: number, z: number, state: number): boolean {
    const c = y >= 0 && y < 128 ? this.store.at(x >> 4, z >> 4) : null;
    if (!c) return false;
    const index = (y << 8) | ((z & 15) << 4) | (x & 15), before = c.blocks[index];
    if (before === state) return true;
    this.store.write(c, index, state);
    this.edits.record((c.cx + 32768) * 65536 + c.cz + 32768, index, before, state);
    this.sent.push([c, index, before, state]);
    structuredClone({ t: "edit", x, y, z, state });
    return true;
  }
  /** What the world thread does meanwhile. */
  settle(): void { for (const [c, i, before, after] of this.sent.splice(0)) this["lights"].change(c, i, before, after); }
}

interface Play extends Stage { world: World; me: Maker; put(x: number, y: number, z: number, key: string, variant?: number): void }
const DUSK = Math.floor(DAY_TICKS * 0.4395);
interface Setup { x?: number; z?: number; phase?: number; makers?: number; mode?: "journey" | "workshop"; input?: (tick: number, p: Maker) => Partial<PlayerInput>; before?: (p: Play, tick: number) => void; reach?: number; still?: boolean }
/** One maker in a page, or some of them in a room, with land around them. */
function begin(seed: number, room: boolean, o: Setup = {}): Play {
  const world = room ? new Land(seed) : new PageWorld(seed), reach = o.reach ?? 4;
  keep(world);
  const { spawn } = world, x = o.x ?? spawn.x, z = o.z ?? spawn.z;
  world.load(x, z, reach);
  const ground = () => { let y = world.top(Math.floor(x), Math.floor(z)); while (y > 1 && !blockDef(world.get(x, y, z)).solid) y--; return y + 1; };
  const at = { x, y: o.x === undefined ? spawn.y : ground(), z };
  const shared = room ? new SharedSim(world as Land, o.mode ?? "journey") : null, sim = shared ?? new Sim({ world: world as WorldPort, spawn: at, waylamps: world.waylamps, mode: o.mode });
  const members: Member[] = [];
  if (shared) for (let i = 0; i < (o.makers ?? 4); i++) {
    const m = new Member(i, `u${i}`, `Maker ${i}`, shared.newMaker({ x: at.x + (i % 3), y: at.y, z: at.z + Math.floor(i / 3) }));
    m.present = true; shared.members.add(m); members.push(m);
  }
  sim.dayTick = Math.floor(DAY_TICKS * (o.phase ?? 0.05));
  const inputOf = (tick: number, p: Maker): PlayerInput => ({ ...NO_INPUT, tick, yaw: p.yaw, pitch: p.pitch, slot: p.slot, ...o.input?.(tick, p) });
  const play: Play = {
    sim, world, get me() { return members[0]?.maker ?? sim.player; },
    put(px, y, pz, key, v = 0) { sim.setBlock(px, y, pz, makeState(BLOCK[key], v), 1); },
    before(tick) {
      if (world instanceof PageWorld) world.settle();
      const makers = members.length ? members.map((m) => m.maker) : [sim.player];
      if (tick % 30 === 0) for (const p of makers) world.load(p.x, p.z, reach);
      if (!o.still) for (const p of makers) { p.health = MOST.health; p.food = MOST.food; }
      o.before?.(play, tick);
    },
    step(tick) {
      if (!shared) { sim.step(inputOf(tick, sim.player)); return; }
      for (const m of members) shared.play(m, inputOf(tick, m.maker), [], tick % 3, sim.tick);
      if (tick % 3 === 2) { shared.advance(); shared.told = []; shared.said = []; shared.signs = []; (world as Land).take(); }
    },
    note: () => `${sim.creatures.length} creatures, ${sim.lamps.size} lamps`,
  };
  return play;
}
const flat = (w: World, x: number, z: number) => { let y = w.top(x, z); while (y > 1 && (!blockDef(w.get(x, y, z)).solid || ["leaf", "wood"].includes(blockDef(w.get(x, y, z)).family))) y--; return y + 1; };
/** A room of five by five with a door, two panes and a lamp under its ceiling. */
function house(p: Play, cx: number, cz: number, o: { door?: boolean; floor?: number; half?: number } = {}): void {
  const h = o.half ?? 3, floor = o.floor ?? flat(p.world, cx, cz);
  for (let x = -h; x <= h; x++) for (let z = -h; z <= h; z++) {
    p.put(cx + x, floor + 3, cz + z, "oak_planks"); p.put(cx + x, floor - 1, cz + z, "oak_planks");
    for (let y = 0; y < 3; y++) p.put(cx + x, floor + y, cz + z, Math.abs(x) === h || Math.abs(z) === h ? "oak_planks" : "air");
  }
  if (o.door !== false) { p.put(cx + h, floor, cz, "oak_door"); p.put(cx + h, floor + 1, cz, "oak_door", V_DOOR_TOP); }
  p.put(cx - 1, floor + 1, cz + h, "glass_pane"); p.put(cx + 1, floor + 1, cz + h, "glass_pane");
  p.put(cx, floor + 2, cz, "lantern", V_UPPER);
}
function crowd(p: Play, kinds: Partial<Record<CreatureKind, number>>, tame = false): void {
  let i = 0;
  for (const [k, n] of Object.entries(kinds)) for (let j = 0; j < n; j++, i++) {
    const x = Math.floor(p.me.x + Math.cos(i * 2.4) * (8 + i % 13)), z = Math.floor(p.me.z + Math.sin(i * 2.4) * (8 + i % 13));
    const c = p.sim.addCreature(k as CreatureKind, x + 0.5, flat(p.world, x, z) + 0.1, z + 0.5);
    c.friend = tame; c.herd = 500 + (i >> 2);
  }
}
/** Goes about in wide bends, hops and looks around. */
const roam = (tick: number): Partial<PlayerInput> => ({ moveZ: 1, yaw: Math.floor(tick / 400) * 1.3, pitch: -0.2, sprint: tick % 500 < 300, jump: tick % 45 < 3 });
/** Walks to and fro near one place. */
const linger = (tick: number): Partial<PlayerInput> => ({ moveZ: tick % 200 < 60 ? 1 : 0, yaw: Math.floor(tick / 200) * 1.5708, pitch: -0.3 });
/** Something is built beside a maker who walks to and fro there, and `then` looks after it before every step. */
const calm = (ticks: number, build: (p: Play, x: number, z: number) => void, then?: (p: Play, tick: number, x: number, z: number) => void): Scene => ({
  ticks, open(seed, room) {
    let x = 0, z = 0;
    const p = begin(seed, room, { input: linger, mode: "workshop", before: (q, tick) => then?.(q, tick, x, z) });
    x = Math.floor(p.me.x); z = Math.floor(p.me.z); build(p, x, z);
    return p;
  },
});

export const SCENES: Record<string, Scene> = {
  walk: { ticks: 9000, open: (seed, room) => begin(seed, room, { input: roam }) },
  nightwalk: { ticks: 6000, open: (seed, room) => begin(seed, room, { input: roam, phase: 0.52 }) },
  day: { ticks: DAY_TICKS, open(seed, room) { const p = begin(seed, room, { input: linger }), x = Math.floor(p.me.x), z = Math.floor(p.me.z); house(p, x + 9, z + 3); p.put(x - 5, flat(p.world, x - 5, z), z, "torch"); return p; } },
  // Everything that a rule does by itself, a lot of it at once.
  blast: calm(1500, (p, x, z) => {
    const y = flat(p.world, x + 14, z);
    for (let i = 0; i < 48; i++) p.put(x + 10 + (i % 8), y + Math.floor(i / 32), z - 2 + (Math.floor(i / 8) % 4), "powder_keg");
  }, (p, tick, x, z) => { if (tick === 60) lightKeg(p.sim, x + 10, flat(p.world, x + 9, z - 2), z - 2, 0); }),
  // A tower of sand loses its foot, and so does a gravel roof.
  sand: calm(1200, (p, x, z) => {
    const y = flat(p.world, x + 12, z);
    for (let a = 0; a < 10; a++) for (let b = 0; b < 10; b++) { p.put(x + 8 + a, y + 7, z + b - 5, "cobblestone"); for (let k = 0; k < 6; k++) p.put(x + 8 + a, y + 8 + k, z + b - 5, k % 2 ? "gravel" : "sand"); }
  }, (p, tick, x, z) => { if (tick === 60) { const y = p.world.top(x + 12, z) - 6; for (let a = 0; a < 10; a++) for (let b = 0; b < 10; b++) p.put(x + 8 + a, y, z + b - 5, "air"); } }),
  // Every log in sight goes at once, and the leaves lose their hold.
  felling: calm(6000, () => {}, (p, tick, x, z) => {
    if (tick !== 60) return;
    let n = 0;
    for (let a = -40; a <= 40; a++) for (let b = -40; b <= 40; b++) for (let y = p.world.top(x + a, z + b); y > 40; y--) if (blockDef(p.world.get(x + a, y, z + b)).key.endsWith("_log")) { p.put(x + a, y, z + b, "air"); n++; }
    p.note = () => `${n} logs felled, ${p.sim.dying.size} leaves still to go`;
  }),
  // Lava comes down a slope and meets a sheet of water.
  lava: calm(5000, (p, x, z) => {
    const y = flat(p.world, x + 12, z);
    for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) { p.put(x + 6 + a, y - 1, z + b - 8, "stone"); for (let k = 0; k < 6; k++) p.put(x + 6 + a, y + k, z + b - 8, "air"); }
  }, (p, tick, x, z) => {
    const y = flat(p.world, x + 6, z);
    if (tick === 60) for (let b = 0; b < 16; b += 3) p.put(x + 7, y + 3, z + b - 8, "lava");
    if (tick === 1500) for (let b = 0; b < 16; b += 3) p.put(x + 20, y + 3, z + b - 8, "water");
  }),
  // Sixty furnaces at work and a field of four hundred plants.
  furnaces: calm(4000, (p, x, z) => {
    for (let i = 0; i < 60; i++) {
      const a = x + 6 + (i % 10), b = z - 10 + Math.floor(i / 10) * 2, y = flat(p.world, a, b); p.put(a, y, b, "furnace");
      const f = p.sim.furnaceAt(a, y, b); if (f) { f.slots[0] = { item: "raw_iron", count: 64 }; f.slots[1] = { item: "coal", count: 64 }; }
    }
  }),
  farm: calm(6000, (p, x, z) => {
    for (let a = 0; a < 20; a++) for (let b = 0; b < 20; b++) { const y = flat(p.world, x - 8 - a, z + b - 10); p.put(x - 8 - a, y - 1, z + b - 10, "farmland"); p.put(x - 8 - a, y, z + b - 10, "wheat"); }
  }),
  night: { ticks: 7000, open(seed, room) {
    const p = begin(seed, room, { input: linger, phase: 0.53 }), x = Math.floor(p.me.x), z = Math.floor(p.me.z);
    for (let i = 0; i < 40; i++) { const a = x + (i % 8) * 5 - 20, b = z + Math.floor(i / 8) * 5 - 12; p.put(a, flat(p.world, a, b), b, "torch"); }
    crowd(p, { zombie: 6, skeleton: 5, spider: 3, hushling: 2, emberwisp: 2 });
    return p;
  } },
  herd: { ticks: 6000, open(seed, room) { const p = begin(seed, room, { input: roam }); crowd(p, { sheep: 12, cow: 6, chicken: 6 }); crowd(p, { wolf: 6, horse: 2 }, true); return p; } },
  things: { ticks: 1500, open(seed, room) { const p = begin(seed, room, { input: linger }), k = ["dirt", "cobblestone", "iron_ingot", "white_wool", "string"]; for (let i = 0; i < 160; i++) p.sim.toss(k[i % 5], 1, p.me.x + (i % 13) * 1.5 - 9, p.me.y + 4, p.me.z + Math.floor(i / 13) * 1.5 + 4); return p; } },
  cave: { ticks: 6000, open(seed, room) {
    const p = begin(seed, room, { input: roam, phase: 0.3 }), w = p.world, m = p.me;
    // The first floor with room above it, deep below and near the start.
    find: for (let r = 0; r < 50; r++) for (let a = -r; a <= r; a++) for (const [x, z] of [[a, -r], [a, r], [-r, a], [r, a]]) for (let y = 34; y > 13; y--) {
      const X = Math.floor(m.x) + x, Z = Math.floor(m.z) + z;
      if (blockDef(w.get(X, y - 1, Z)).solid && [0, 1, 2].every((k) => w.get(X, y + k, Z) === 0) && stateId(w.get(X, y - 1, Z)) !== BLOCK.bedrock) { Object.assign(m, { x: X + 0.5, y, z: Z + 0.5, peak: y }); break find; }
    }
    return p;
  } },
  // The bank of a lake is dug away, and a spring is opened high above the ground.
  water: { ticks: 4000, open(seed, room) {
    let hole: [number, number, number] | null = null;
    const p = begin(seed, room, { input: linger, before(q, tick) {
      if (tick % 40 !== 20 || !hole) return;
      const [x, y, z] = hole, n = Math.floor(tick / 40);
      if (n < 60) for (let k = 0; k < 4; k++) q.put(x + 1 + n % 12, y - k, z + Math.floor(n / 12) - 2, "air");
      if (n === 5) q.put(x + 3, y + 25, z, "water");
      if (n === 70) q.put(x + 3, y + 25, z, "air");
    } }), w = p.world, m = p.me;
    for (let r = 2; r < 60 && !hole; r++) for (let a = -r; a <= r && !hole; a++) for (const [dx, dz] of [[a, -r], [a, r], [-r, a], [r, a]]) {
      const x = Math.floor(m.x) + dx, z = Math.floor(m.z) + dz, y = w.top(x, z);
      if (stateId(w.get(x, y, z)) === WATER && blockDef(w.get(x + 1, y, z)).solid) { hole = [x, y, z]; break; }
    }
    p.note = () => `lake ${hole}, ${p.sim.wet.size} cells still wet`;
    return p;
  } },
  // A whole pit is opened beside a lake at once, and a wide sheet of water hangs in the air over it.
  flood: { ticks: 2500, open(seed, room) {
    const p = begin(seed, room, { input: linger, mode: "workshop", before(q, tick) {
      const x = Math.floor(q.world.spawn.x) + 6, z = Math.floor(q.world.spawn.z) - 6, y = flat(q.world, x + 6, z + 6);
      if (tick === 30) for (let a = 0; a < 14; a++) for (let b = 0; b < 14; b++) for (let k = 1; k < 9; k++) q.put(x + a, y - k, z + b, "air");
      if (tick === 60) for (let a = 0; a < 14; a++) for (let b = 0; b < 14; b++) q.put(x + a, y + 16, z + b, "water");
      if (tick === 1500) for (let a = 0; a < 14; a++) for (let b = 0; b < 14; b++) q.put(x + a, y + 16, z + b, "air");
    } });
    let most = 0; const step = p.step; p.step = (t) => { step(t); most = Math.max(most, p.sim.wet.size); };
    p.note = () => `up to ${most} cells wet`;
    return p;
  } },
  // All four Waylamps, one after another: the site, its storm, the win, the camp on the trail, and the lights home at the end.
  storm: { ticks: 12000, open(seed, room) {
    const p = begin(seed, room, { phase: 0.1, reach: 3, before(q, tick) {
      const k = Math.floor(tick / 2400), t = tick % 2400, w = q.sim.allLamps[k], m = q.me;
      if (!w || k > 3) return;
      if (t === 0) { Object.assign(m, { x: w.x + 0.5, z: w.z + 3.5 }); q.world.load(m.x, m.z, 3); m.y = m.peak = flat(q.world, Math.floor(m.x), Math.floor(m.z)); }
      if (t === 60) { w.sparked = true; m.x = w.x + 0.5; m.z = w.z + 2.5; Object.assign(m, { yaw: 0, pitch: -0.1 }); w.state = "awake"; const c = q.sim.addCreature("dimming", w.x + 0.5, w.y + 6, w.z + 0.5); c.herd = w.index; c.mood = "circle"; c.clock = 3; }
      if (t > 300 && t % 200 === 0) for (const b of w.braziers.slice(0, t > 2000 ? 4 : 2)) q.sim.setBlock(b[0], b[1], b[2], setDimmed(q.world.get(...b), false), 1);
    } });
    p.note = () => `lamps ${p.sim.allLamps.map((w) => w.state).join(",")}`;
    return p;
  } },
  deep: { ticks: 9000, open(seed, room) {
    const p = begin(seed, room, { phase: 0.55, x: 0.5, z: 8.5, before(q, tick) {
      const d = q.world.deep, s = q.sim, m = q.me, w = deepLamp(s);
      if (tick === 5) for (const l of s.allLamps) { l.state = "lit"; l.raised = true; }
      if (tick === 700) Object.assign(m, { x: d.x + 0.5, y: d.y - 1, z: d.z + 4.5, peak: d.y - 1 });
      if (!w || tick < 800) return;
      if (tick === 900) { w.sparked = true; w.state = "awake"; }
      if (tick > 900 && tick % 300 === 0) for (const b of w.braziers) if (isDimmed(q.world.get(...b))) { s.setBlock(b[0], b[1], b[2], setDimmed(q.world.get(...b), false), 1); break; }
      if (tick > 2000 && tick % 1200 === 0 && w.state === "awake" && goldFlames(s, w) < 4) gild(s, w, w.braziers.findIndex((b) => !isGold(s, b)));
    } });
    p.note = () => `deep lamp ${deepLamp(p.sim)?.state}, ${goldFlames(p.sim, deepLamp(p.sim)!)} gold`;
    return p;
  } },
  // Somebody comes back to a chamber that no tool opens.
  chamber: { ticks: 240, open(seed, room) {
    const p = begin(seed, room, { still: true }), m = p.me, [X, Y, Z] = [m.x, m.y, m.z].map(Math.floor);
    for (let x = -11; x <= 11; x++) for (let z = -11; z <= 11; z++) for (let y = -4; y <= 9; y++) p.world.setBlock(X + x, Y + y, Z + z, Math.max(Math.abs(x), Math.abs(z)) === 11 || y === -4 || y === 9 ? BLOCK.bedrock : 0);
    for (const o of room ? [...(p.sim as SharedSim).members] : []) { o.maker.y = Y; o.unsure = true; }
    if (!room) p.sim.restore(JSON.parse(JSON.stringify(p.sim.snapshot())));
    p.note = () => `at ${p.me.x},${p.me.y},${p.me.z}`;
    return p;
  } },
  // Somebody comes back to a place that is solid rock now, and to a home that is no better.
  buried: { ticks: 240, open(seed, room) {
    const p = begin(seed, room, { still: true }), m = p.me;
    for (let x = -12; x <= 12; x++) for (let z = -12; z <= 12; z++) for (let y = -12; y <= 12; y++) p.world.setBlock(Math.floor(m.x) + x, Math.floor(m.y) + y, Math.floor(m.z) + z, BLOCK.bedrock);
    if (room) for (const o of (p.sim as SharedSim).members) o.unsure = true; else p.sim.restore(JSON.parse(JSON.stringify(p.sim.snapshot())));
    p.note = () => `at ${p.me.x},${p.me.y},${p.me.z}`;
    return p;
  } },
};
