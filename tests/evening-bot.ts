/**
 * A maker who only has what a person has: the inputs of a tick and the orders of the pack. It looks at blocks to find its way, digs
 * through what is in it, and does the first evening of the classic in the order the guide tells it. The clock of the simulation says how long
 * a person of its kind takes at least: it never hesitates and never looks for anything.
 */
import { SLOT, stateId, type Command, type PlayerInput } from "../src/contract";
import { BLOCK, WOODS, blockDef } from "../src/content/blocks";
import { TIERS, itemDef } from "../src/content/items";
import { NO_INPUT, Sim } from "../src/sim";
import { atan2, len2, yawTo } from "../src/sim/num";
import { countOf } from "../src/sim/inventory";
import { BODY } from "../src/sim/tuning";
import { World } from "../src/world";

export type Cell = readonly [x: number, y: number, z: number];
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
/** Steps to each side in which it looks for a way, and cells it looks at before it gives up. */
const FAR = 44, MOST = 30_000;
export class Stuck extends Error {}

export class Bot {
  readonly w: World; readonly sim: Sim;
  /** Ticks at which something was done, by name. */
  readonly marks: Record<string, number> = {};
  private orders: Command[] = [];
  /** Runs before every tick: what a careful person never forgets, such as striking back. */
  guard: ((b: Bot) => Partial<PlayerInput> | null) | null = null;

  constructor(readonly seed: number, w = new World(seed)) {
    this.w = w; w.load(w.spawn.x, w.spawn.z, 3);
    this.sim = new Sim({ world: w, spawn: w.spawn, waylamps: w.waylamps });
    for (let i = 0; i < 30; i++) this.tick();
  }
  toJSON() { return "bot"; }
  get p() { return this.sim.player; }
  get at(): Cell { const { p } = this; return [Math.floor(p.x), Math.floor(p.y + 0.01), Math.floor(p.z)]; }
  mark(name: string): void { this.marks[name] = this.sim.tick; this.told?.(name); }
  told: ((name: string) => void) | null = null;
  tick(input: Partial<PlayerInput> = {}): void {
    const { p, sim, w } = this;
    if (sim.tick % 40 === 0) w.load(p.x, p.z, 3);
    const danger = this.guard?.(this);
    sim.step({ ...NO_INPUT, yaw: p.yaw, pitch: p.pitch, slot: p.slot, ...input, ...danger }, this.orders.splice(0, 4));
    if (sim.stats.faints) throw new Stuck("fainted");
  }
  order(...c: Command[]): void { this.orders.push(...c); while (this.orders.length) this.tick(); this.tick(); }
  has(item: string): number { return countOf(this.p.slots, item) ; }
  hasAny(...items: string[]): number { return items.reduce((n, i) => n + this.has(i), 0); }
  /** Puts a thing into the bar, if it is in the pack, and says where. */
  bar(item: string): number {
    const { slots } = this.p, at = slots.findIndex((s, i) => i < SLOT.armor && s?.item === item);
    if (at < 0) return -1;
    if (at < SLOT.pack) return at;
    let to = slots.findIndex((s, i) => i < SLOT.pack && !s); if (to < 0) to = SLOT.pack - 1;
    this.order({ type: "moveStack", from: at, to, count: 64 });
    return to;
  }
  look(x: number, y: number, z: number): { yaw: number; pitch: number } { const { p } = this, dx = x - p.x, dz = z - p.z; return { yaw: yawTo(dx, dz), pitch: atan2(y - p.y - BODY.eye, Math.max(0.001, len2(dx, dz))) }; }

  // ---- what is there ------------------------------------------------------------------------------------------------------------------
  def(x: number, y: number, z: number) { return blockDef(this.w.get(x, y, z)); }
  free(x: number, y: number, z: number): boolean { return this.w.boxesAt(x, y, z).length === 0 && this.def(x, y, z).shape !== "liquid"; }
  wet(x: number, y: number, z: number): boolean { return this.def(x, y, z).shape === "liquid"; }
  /** What it costs to have this cell free, or Infinity where nobody digs: next to water and lava, and what never breaks. */
  cost(x: number, y: number, z: number): number {
    if (this.free(x, y, z)) return 0;
    const d = this.def(x, y, z);
    if (d.shape === "liquid" || d.toughness === Infinity || ["crafting_table", "furnace", "chest"].includes(d.key)) return Infinity;
    for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1]]) if (this.wet(x + a, y + b, z + c)) return Infinity;
    const pick = d.tool === "pickaxe" && !TIERS.some((t) => this.has(`${t}_pickaxe`));
    return pick ? 60 : 1 + d.toughness * 3;
  }
  stands(x: number, y: number, z: number): boolean { const top = this.w.boxesAt(x, y - 1, z).reduce((m, b) => Math.max(m, b.y1), 0); return top >= 0.9 && this.def(x, y - 1, z).key !== "cactus"; }
  /** The nearest block of some kinds, as the crow flies. */
  nearest(keys: readonly string[], r = 40, ok: (c: Cell) => boolean = () => true): Cell | null {
    const ids = new Set(keys.map((k) => BLOCK[k])), [x, y, z] = this.at; let best: Cell | null = null, at = Infinity;
    for (let c = -r; c <= r; c++) for (let a = -r; a <= r; a++) for (let b = Math.max(1, y - r); b <= y + r; b++) {
      const d = a * a + c * c + (b - y) * (b - y) * 2;
      if (d < at && ids.has(stateId(this.w.get(x + a, b, z + c))) && ok([x + a, b, z + c])) { at = d; best = [x + a, b, z + c]; }
    }
    return best;
  }

  // ---- getting there -----------------------------------------------------------------------------------------------------------------
  /** A way to a cell that will do, digging where that is shorter. */
  way(there: (x: number, y: number, z: number) => boolean, dig = true, most = MOST): Cell[] {
    const start = this.at, from = new Map<string, Cell | null>([[start.join(), null]]), costs = new Map<string, number>([[start.join(), 0]]), waiting: Cell[][] = [[start]];
    let seen = 0;
    for (let n = 0; n < waiting.length; n++) for (let c = waiting[n]?.pop(); c; c = waiting[n]?.pop()) {
      const [x, y, z] = c, key = c.join();
      if (costs.get(key)! < n || seen > most) continue;
      seen++;
      if (there(x, y, z)) { const out: Cell[] = []; for (let k: Cell | null = c; k; k = from.get(k.join()) ?? null) out.push(k); return out.reverse(); }
      for (const [a, b] of SIDES) for (const up of [0, 1, -1, -2, -3]) {
        const nx = x + a, ny = y + up, nz = z + b;
        if (Math.abs(nx - start[0]) > FAR || Math.abs(nz - start[2]) > FAR || ny < 2 || !this.stands(nx, ny, nz)) continue;
        let cost = 1 + Math.abs(up);
        for (const [cx, cy, cz] of this.clears(c, [nx, ny, nz])) { const d = this.cost(cx, cy, cz); if (d && (!dig || up < -1)) { cost = Infinity; break; } cost += d; }
        if (cost === Infinity || this.wet(nx, ny, nz) || this.wet(nx, ny - 1, nz)) continue;
        const total = n + Math.ceil(cost), k = `${nx},${ny},${nz}`;
        if (total >= (costs.get(k) ?? Infinity)) continue;
        costs.set(k, total); from.set(k, c); (waiting[total] ??= []).push([nx, ny, nz]);
      }
    }
    throw new Stuck(`no way from ${start}`);
  }
  /** The cells that have to be free for one step. */
  private clears([x, y, z]: Cell, [nx, ny, nz]: Cell): Cell[] {
    const out: Cell[] = [];
    if (ny > y) out.push([x, y + 2, z]);
    for (let b = Math.max(ny, y) + 1; b >= ny; b--) out.push([nx, b, nz]);
    return out;
  }
  go(there: (x: number, y: number, z: number) => boolean, dig = true, most = MOST): void {
    for (let tries = 0; ; tries++) {
      const path = this.way(there, dig, most);
      if (path.length < 2 || this.follow(path, dig)) return;
      if (tries > 5) throw new Stuck(`never got to ${path.at(-1)}`);
    }
  }
  /** Walks a way. False when something came between and a new one is needed. */
  private follow(path: readonly Cell[], dig: boolean): boolean {
    for (let i = 1; i < path.length; i++) {
      const to = path[i];
      for (const c of this.clears(path[i - 1], to)) if (!this.free(...c)) { if (!dig) return false; this.dig(c); }
      let t = 0;
      for (; t < 150; t++) {
        const { p } = this, dx = to[0] + 0.5 - p.x, dz = to[2] + 0.5 - p.z, d = len2(dx, dz);
        if (d < 0.25 && Math.abs(p.y - to[1]) < 0.6 && p.ground) break;
        const run = i + 2 < path.length && path[i + 1][1] === to[1] && d > 0.4;
        this.tick({ yaw: yawTo(dx, dz), pitch: 0, moveZ: Math.min(1, Math.max(0.3, d * 2)), jump: to[1] > p.y + 0.6 && d < 1.3 || t > 60 && t % 40 < 3, sprint: run && t < 60 });
      }
      if (t === 150) return false;
    }
    return true;
  }
  /** Goes to where a cell can be worked on. */
  near([x, y, z]: Cell, dig = true): void { this.go((a, b, c) => len2(a - x, c - z) < 2.6 && Math.abs(b + 1 - y) <= 2.6 && !(a === x && c === z && b >= y), dig); }

  // ---- work -------------------------------------------------------------------------------------------------------------------------
  /** Holds the button down on a cell until it is empty, and on whatever is in front of it. */
  dig([x, y, z]: Cell, clear = false): boolean {
    if (this.free(x, y, z)) return true;
    const was = stateId(this.w.get(x, y, z));
    for (let t = 0; t < 60 * 40; t++) {
      if (stateId(this.w.get(x, y, z)) !== was) { this.tick(); return true; }
      const { p } = this, to = this.look(x + 0.5, y + 0.5, z + 0.5), ex = p.x, ey = p.y + BODY.eye, ez = p.z, dx = x + 0.5 - ex, dy = y + 0.5 - ey, dz = z + 0.5 - ez, d = Math.hypot(dx, dy, dz);
      const hit = this.w.raycast(ex, ey, ez, dx / d, dy / d, dz / d, d + 1); if (!hit) return false;
      if (d > 5 || (clear && hit.x === x && hit.y === y && hit.z === z)) return false;          // `clear` stops before the cell itself
      const def = this.def(hit.x, hit.y, hit.z), best = def.tool ? [...TIERS].reverse().map((k) => this.bar(`${k}_${def.tool}`)).find((s) => s >= 0) : undefined;
      this.tick({ ...to, slot: best ?? p.slot, primary: true });
    }
    return false;
  }
  /** Walks over what lies about. */
  sweep(r = 7): void {
    for (let i = 0; i < 8; i++) {
      const { p, sim } = this, d = sim.drops.filter((o) => len2(o.x - p.x, o.z - p.z) < r && Math.abs(o.y - p.y) < 2.5).sort((a, b) => len2(a.x - p.x, a.z - p.z) - len2(b.x - p.x, b.z - p.z))[0];
      if (!d) return;
      const at: Cell = [Math.floor(d.x), Math.floor(d.y + 0.1), Math.floor(d.z)];
      try { this.go((a, b, c) => len2(a - at[0], c - at[2]) <= 1 && Math.abs(b - at[1]) <= 1, true, 1500); } catch { return; }
      for (let t = 0; t < 40 && sim.drops.includes(d); t++) { const dx = d.x - p.x, dz = d.z - p.z; this.tick({ yaw: yawTo(dx, dz), moveZ: len2(dx, dz) > 0.3 ? 0.6 : 0 }); }
      if (sim.drops.includes(d)) return;
    }
  }
  /** Digs blocks of some kinds until so many of an item are in the pack. */
  gather(blocks: readonly string[], item: (b: Bot) => number, n: number, r = 40): void {
    const left = new Set<string>();
    for (let i = 0; i < 80 && item(this) < n; i++) {
      const at = this.nearest(blocks, r, (c) => !left.has(c.join()));
      if (!at) throw new Stuck(`no ${blocks[0]} near ${this.at}`);
      try { this.near(at); if (!this.dig(at)) left.add(at.join()); } catch (e) { if (!(e instanceof Stuck) || e.message === "fainted") throw e; left.add(at.join()); continue; }
      this.sweep();
    }
    if (item(this) < n) throw new Stuck(`only ${item(this)} of ${n} ${blocks[0]}`);
  }
  /** Sets a block down on the floor beside it, and returns where. */
  place(item: string, tries = 4): Cell {
    const slot = this.bar(item), id = BLOCK[item], [x, y, z] = this.at;
    for (const r of [2, 1]) for (const [a, b] of [...SIDES, [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const c: Cell = [x + a * r, y, z + b * r];
      if (!this.free(...c) || !this.free(x + a, y, z + b) || !this.stands(...c) || !this.free(x + a, y + 1, z + b)) continue;
      const to = this.look(c[0] + 0.5, y, c[2] + 0.5);
      this.tick({ ...to, slot }); this.tick({ ...to, slot, secondary: true }); this.tick({ ...to, slot });
      // The click can meet a table instead of the floor. Then its page is open, and a person closes it.
      if (this.sim.open) this.shut();
      for (const [q, k] of [[0, 0], ...SIDES]) if (stateId(this.w.get(c[0] + q, y, c[2] + k)) === id) return [c[0] + q, y, c[2] + k];
    }
    // No room: it makes some, and if that does not help it goes where there is some.
    for (const [a, b] of SIDES) if (tries > 2 && !this.free(x + a, y, z + b) && Number.isFinite(this.cost(x + a, y, z + b)) && this.stands(x + a, y, z + b)) { this.dig([x + a, y + 1, z + b]); this.dig([x + a, y, z + b]); return this.place(item, tries - 1); }
    if (tries) { this.go((q, h, k) => Math.abs(q - x) + Math.abs(k - z) > 0 && SIDES.some(([a, b]) => this.free(q + a, h, k + b) && this.free(q + a, h + 1, k + b) && this.stands(q + a, h, k + b))); return this.place(item, Math.min(2, tries - 1)); }
    throw new Stuck(`no place for ${item}`);
  }
  /** Touches a table or a furnace. */
  open(at: Cell): void {
    if (this.sim.open) return;
    this.near(at);
    for (let i = 0; i < 20 && !this.sim.open; i++) { const to = this.look(at[0] + 0.5, at[1] + 0.5, at[2] + 0.5); this.tick({ ...to, secondary: i % 4 === 1 }); if (i === 10) this.dig(at, true); }
    if (!this.sim.open) throw new Stuck(`cannot open ${this.def(...at).key}`);
  }
  shut(): void { this.order({ type: "closeContainer" }); }
  make(recipe: string, times = 1): void { for (let i = 0; i < times; i++) this.order({ type: "layRecipe", recipe, all: false }, { type: "craft", all: false }); this.order({ type: "clearGrid" }); }
  /** Logs of any wood. */
  logs(): number { return this.hasAny(...WOODS.map((w) => `${w}_log`)); }
  planks(): number { return this.hasAny(...WOODS.map((w) => `${w}_planks`)); }
  saw(n: number): void { for (const w of WOODS) while (this.planks() < n && this.has(`${w}_log`)) this.make(`${w}_planks`); }
  /** Waits, and does nothing but turn its head. */
  wait(ticks: number, until: () => boolean = () => false): void { for (let i = 0; i < ticks && !until(); i++) this.tick(); }
  fuel(item: string): number { return itemDef(item)?.fuel ?? 0; }
}

/** From an empty pack to the second morning: tools, stone, a furnace, charcoal and torches, a hole for the night, iron. */
export function evening(b: Bot): void {
  const stone = (n: number) => { b.gather(["stone", "cobblestone"], (o) => o.has("cobblestone"), n, 24); };
  b.gather(WOODS.map((w) => `${w}_log`), (o) => o.logs(), 6); b.mark("wood");
  b.saw(16); b.make("crafting_table"); let table = b.place("crafting_table"); b.mark("table");
  b.make("stick", 2); b.open(table); b.make("wood_pickaxe"); b.shut(); b.mark("wood_pickaxe");
  // The table comes along: it costs a second with bare hands.
  b.dig(table); b.sweep();
  stone(4); table = b.place("crafting_table"); b.open(table); b.make("stone_pickaxe"); b.shut(); b.mark("stone_pickaxe"); b.dig(table); b.sweep(); stone(12);
  table = b.place("crafting_table"); b.open(table); b.make("furnace"); b.shut(); const oven = b.place("furnace"); b.mark("furnace");
  // Charcoal: planks burn as well, so nobody needs to have found coal.
  b.open(oven);
  const put = (what: string, to: number, count: number) => { const from = b.p.slots.findIndex((s, i) => i < SLOT.armor && s?.item === what); if (from >= 0) b.order({ type: "moveStack", from, to, count }); };
  put(WOODS.map((w) => `${w}_log`).find((k) => b.has(k))!, SLOT.box, 2); put(WOODS.map((w) => `${w}_planks`).find((k) => b.has(k))!, SLOT.box + 1, 2);
  b.wait(60 * 30, () => (b.sim.hud().furnace?.output?.count ?? 0) >= 2); b.order({ type: "sendStack", from: SLOT.box + 2 }); b.shut();
  if (!b.has("stick")) b.make("stick");
  b.make("torch", 2); b.mark("torches");
}
/** Down into the rock, closed behind it, with a torch: it waits there for the morning. */
export function night(b: Bot): void {
  const y = b.at[1], sky = (x: number, z: number) => b.w.top?.(x, z) ?? 0;
  b.go((x, h, z) => h <= y - 3 && h < sky(x, z) - 3);
  const slot = b.bar("cobblestone") >= 0 ? b.bar("cobblestone") : b.bar("dirt"), [x, h, z] = b.at;
  for (const [a, c] of SIDES) for (const up of [0, 1]) if (b.free(x + a, h + up, z + c)) wall(b, [x + a, h + up, z + c], slot);
  b.mark("closed in");
  const day = b.sim.days; b.wait(75_000, () => b.sim.days > day); b.wait(60 * 5); b.mark("morning");
}
/** Fills one cell beside it with what is in hand. */
function wall(b: Bot, [x, y, z]: Cell, slot: number): void {
  for (const [a, up, c] of [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]] as const) {
    if (b.free(x + a, y + up, z + c)) continue;
    const to = b.look(x + 0.5 + a * 0.45, y + 0.5 + up * 0.45, z + 0.5 + c * 0.45);
    b.tick({ ...to, slot }); b.tick({ ...to, slot, secondary: true }); b.tick({ ...to, slot });
    if (!b.free(x, y, z)) return;
  }
}
export function iron(b: Bot): void {
  b.gather(["iron_ore"], (o) => o.has("raw_iron"), 3, 40); b.mark("iron ore");
}
