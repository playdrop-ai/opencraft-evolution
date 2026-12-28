/** Rows: place stays held, the view moves on, and the blocks follow it. */
import { describe, expect, it } from "vitest";
import { DAY_TICKS, makeState, stateId, stateVariant, type PlayerInput } from "../src/contract";
import { BLOCK, blockDef } from "../src/content/blocks";
import { ITEMS } from "../src/content/items";
import type { Sim } from "../src/sim";
import { eyeHeight } from "../src/sim/maker";
import { REACH, ROW, seconds } from "../src/sim/tuning";
import { harm } from "../src/sim/vitals";
import { V_DOOR_TOP, V_HEAD } from "../src/sim/variants";
import { FLOOR, FakeWorld, newSim, press } from "./sim-fake-world";

type P3 = readonly [number, number, number];
const G = FLOOR + 1;
/** A hand that points at a spot, holds place and turns to another spot at an even pace. */
class Hand {
  readonly world = new FakeWorld(); readonly sim: Sim;
  input: PlayerInput = press({}); ticks = 0;
  constructor(item: string, count = 60, mode: "workshop" | "journey" = "workshop", at: P3 = [0.5, G, 0.5]) {
    this.sim = newSim(this.world, mode); const p = this.sim.player;
    p.slots[0] = { item, count }; p.slots[1] = { item: "stone", count: 9 };
    [p.x, p.y, p.z] = at;
  }
  tick(o: Partial<PlayerInput> = {}): void { this.input = { ...this.input, ...o }; this.sim.creatures = this.sim.creatures.filter((c) => c.tint === -1); this.sim.step(this.input); this.ticks++; }
  to(at: P3): { yaw: number; pitch: number } {
    const p = this.sim.player, x = at[0] - p.x, y = at[1] - p.y - eyeHeight(p), z = at[2] - p.z;
    return { yaw: Math.atan2(-x, -z), pitch: Math.atan2(y, Math.hypot(x, z)) };
  }
  aim(at: P3): void { this.tick({ ...this.to(at), secondary: false }); }
  turn(at: P3, secs: number, o: Partial<PlayerInput> = {}): void {
    const from = { yaw: this.input.yaw, pitch: this.input.pitch }, n = Math.round(secs * 60);
    for (let i = 1; i <= n; i++) { const to = this.to(at); let d = to.yaw - from.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.tick({ yaw: from.yaw + d * i / n, pitch: from.pitch + (to.pitch - from.pitch) * i / n, ...o }); }
  }
  hold(secs: number, o: Partial<PlayerInput> = {}): void { for (let i = 0; i < Math.round(secs * 60); i++) this.tick(o); }
  /** Presses at one spot, sweeps to another, rests there and lets go. */
  draw(from: P3, to: P3, secs = 0.8, rest = 0.9): void { this.aim(from); this.tick({ secondary: true }); this.turn(to, secs); this.hold(rest); this.tick({ secondary: false }); }
  /** Cells that hold `key` now, in order. */
  cells(key: string): string[] { return [...this.world.cells].filter(([, s]) => stateId(s) === BLOCK[key]).map(([k]) => k).sort(); }
}
const line = (a: P3, b: P3): string[] => {
  const n = Math.max(...a.map((v, i) => Math.abs(b[i] - v))), out: string[] = [];
  for (let k = 0; k <= n; k++) out.push(a.map((v, i) => v + Math.sign(b[i] - v) * k).join(","));
  return out.sort();
};

describe("drawing a row", () => {
  it("lays a floor's edge up to where the view comes to rest, and not one block more", () => {
    const h = new Hand("bricks");
    h.draw([-2.5, G, -2.5], [3.5, G + 0.5, -2]);
    expect(h.cells("bricks")).toEqual(line([-3, G, -3], [3, G, -3]));
  });
  it("puts one course on another, seen from the front", () => {
    const h = new Hand("bricks");
    h.draw([-2.5, G, -2.5], [3.5, G + 0.5, -2]);
    h.draw([-2.5, G + 1, -2.5], [3.5, G + 1.5, -2]);
    expect(h.cells("bricks")).toEqual([...line([-3, G, -3], [3, G, -3]), ...line([-3, G + 1, -3], [3, G + 1, -3])].sort());
  });
  it("goes away from the maker, and comes back toward them", () => {
    const away = new Hand("bricks"); away.draw([0.5, G, -1.5], [0.5, G + 1, -3.7]);
    expect(away.cells("bricks")).toEqual(line([0, G, -2], [0, G, -4]));
    const back = new Hand("bricks"); back.draw([0.5, G, -4.5], [0.5, G + 0.5, -1.2]);
    expect(back.cells("bricks")).toEqual(line([0, G, -5], [0, G, -2]));
  });
  it("raises a column when the view goes up", () => {
    const h = new Hand("oak_log");
    h.draw([0.5, G, -2.5], [0.5, G + 3.5, -2.1]);
    expect(h.cells("oak_log")).toEqual(line([0, G, -3], [0, G + 3, -3]));
  });
  it("gives every stair of a roof the facing of the first, however far the view turns", () => {
    const h = new Hand("brick_stairs", 60, "workshop", [0.5, G, 2.5]);
    h.draw([-3.5, G, -0.5], [4.5, G + 0.5, 0]);
    const states = line([-4, G, -1], [4, G, -1]).map((k) => h.world.cells.get(k));
    expect(new Set(states).size).toBe(1);
    expect(stateId(states[0]!)).toBe(BLOCK.brick_stairs);
    expect(h.cells("brick_stairs")).toHaveLength(9);
  });
  it("makes an edge and no saw of stairs begun at a corner, turned the way the maker stood to it", () => {
    // From the inside of each corner, a little nearer to the way of the row than to the side.
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const h = new Hand("brick_stairs", 60, "journey", [0.5, G, 0.5]), from: P3 = [0.5 + sx * 2.9, G, 0.5 + sz * 2.7];
      // The first stair looks along x, and the row then goes along x.
      h.draw(from, [0.5 - sx * 2, G + 0.5, from[2]]);
      const cells = h.cells("brick_stairs"), states = cells.map((k) => h.world.cells.get(k)!), [x, y, z] = cells[0].split(",");
      expect(cells.length, `${sx} ${sz}`).toBeGreaterThan(3); expect(cells.every((c) => c.endsWith(`,${y},${z}`)), `${sx} ${sz} ${x}`).toBe(true);
      expect(new Set(states).size).toBe(1); expect(stateVariant(states[0]) & 3, `${sx} ${sz}`).toBe(sz > 0 ? 2 : 3);
      expect(h.sim.player.slots[0]!.count).toBe(60 - cells.length); expect(h.sim.stats.placed).toBe(cells.length);
    }
    // Straight away from the maker the stairs stay as they were meant.
    const h = new Hand("brick_stairs"); h.draw([0.5, G, -1.5], [0.5, G + 1, -3.7]); const states = h.cells("brick_stairs").map((k) => stateVariant(h.world.cells.get(k)!));
    expect(states.length).toBeGreaterThan(1); expect(new Set(states)).toEqual(new Set([3]));
  });
  it("adds nothing while somebody holds the button and looks at one block", () => {
    for (const at of [[0.5, G, -1.5], [-2.5, G, -2.5], [0.5, G, -4.5]] as P3[]) {
      const h = new Hand("bricks"); h.aim(at); h.hold(2.5, { secondary: true });
      expect(h.cells("bricks")).toHaveLength(1);
    }
  });
  it("is unhurried for two blocks and then quick", () => {
    const h = new Hand("bricks"), at: number[] = [];
    h.aim([-2.5, G, -2.5]);
    let have = 0;
    const look = () => { const n = h.cells("bricks").length; if (n !== have) { have = n; at.push(h.ticks); } };
    h.tick({ secondary: true }); look();
    const end = h.to([3.5, G + 0.5, -2]);
    for (let i = 0; i < 90; i++) { h.tick(end); look(); }
    expect(at.slice(1).map((t, i) => t - at[i])).toEqual([seconds(ROW.beat), seconds(ROW.beat), ...Array(4).fill(seconds(ROW.quick))]);
  });
  it("ends when the button is let go", () => {
    const h = new Hand("bricks");
    h.aim([-2.5, G, -2.5]); h.tick({ secondary: true }); h.turn([-0.5, G, -2.5], 0.6); h.tick({ secondary: false });
    const n = h.cells("bricks").length;
    h.turn([3.5, G + 0.5, -2], 0.5); h.hold(0.5);
    expect(n).toBeGreaterThan(1); expect(h.cells("bricks")).toHaveLength(n); expect(h.sim.player.row).toBeNull();
  });
  it("ends when another block comes to hand, and the held button does not start a new one", () => {
    const h = new Hand("bricks");
    h.aim([-2.5, G, -2.5]); h.tick({ secondary: true }); h.turn([-0.5, G, -2.5], 0.6);
    const n = h.cells("bricks").length;
    h.turn([3.5, G + 0.5, -2], 0.6, { slot: 1 }); h.hold(1);
    expect(h.cells("bricks")).toHaveLength(n); expect(h.cells("stone")).toEqual([]);
  });
});

describe("on the move", () => {
  it("follows a maker who walks along it", () => {
    const h = new Hand("bricks", 60, "workshop", [0.5, G, 2.5]);
    h.aim([0.5, G, -0.5]); h.tick({ secondary: true }); h.hold(3, { moveX: 1 });
    const cells = h.cells("bricks"), end = Math.floor(h.sim.player.x);
    expect(cells.every((k) => k.endsWith(`,${G},-1`))).toBe(true);
    expect(cells.length).toBeGreaterThan(end - 2); expect(end).toBeGreaterThan(9);
  });
  it("keeps up with a maker who flies", () => {
    const h = new Hand("bricks", 99, "workshop", [0.5, G + 2, 2.5]), p = h.sim.player;
    p.flying = true; p.ground = false;
    h.aim([0.5, G, -0.5]); h.tick({ secondary: true }); const from = p.x; h.hold(2.5, { moveX: 1 });
    expect(p.x - from).toBeGreaterThan(20);
    const cells = h.cells("bricks");
    expect(cells.every((k) => k.endsWith(`,${G},-1`))).toBe(true);
    expect(cells.length).toBeGreaterThan((p.x - from) * 0.85);
  });
  it("grows a pillar under somebody who rises on it", () => {
    const h = new Hand("bricks", 20, "workshop", [0.5, G + 1.2, 0.5]), p = h.sim.player;
    p.flying = true; p.ground = false;
    h.aim([0.5, G, 0.45]); h.tick({ secondary: true }); h.hold(0.8, { jump: true });
    const cells = h.cells("bricks");
    expect(cells.length).toBeGreaterThan(2);
    expect(cells).toEqual(line([0, G, 0], [0, G + cells.length - 1, 0]));
  });
});

describe("backing out over a drop", () => {
  const TOP = G + 6;
  /** Somebody who crouches backwards to the edge of a small high floor and looks down at their feet. */
  function edge(pitch: number, item = "bricks", turn = 0): Hand {
    const h = new Hand(item, 99, "journey", [0.5, TOP, 1.5]), p = h.sim.player;
    for (let x = -1; x <= 1; x++) for (let z = 0; z <= 2; z++) h.world.put(x, TOP - 1, z, "stone");
    p.peak = p.y; p.ground = true;
    h.hold(0.2, { crouch: true }); h.hold(2, { crouch: true, moveZ: -1, yaw: Math.PI + turn, pitch });
    expect(p.y).toBeCloseTo(TOP, 3); expect(p.z).toBeLessThan(0);
    return h;
  }
  it("lays a bridge with one hold, block after block, for as long as the maker goes on", () => {
    for (const pitch of [-1.35, -1.38, -1.42]) for (const turn of [0, 0.12]) {
      const h = edge(pitch, "bricks", turn), n = () => h.cells("bricks").length, note = `${pitch} ${turn}`;
      h.hold(10, { secondary: true }); const ten = n(); expect(ten, note).toBeGreaterThan(10);
      expect(h.sim.player.y, note).toBeCloseTo(TOP, 3);
      expect(h.cells("bricks"), note).toEqual(line([0, TOP - 1, -1], [0, TOP - 1, -ten]));
      h.hold(5); expect(n(), note).toBeGreaterThan(ten + 5);
    }
  });
  it("lays no more than the block underfoot while the maker stays where they are", () => {
    const h = edge(-1.38); h.tick({ secondary: true, moveZ: 0 }); h.hold(2); expect(h.cells("bricks")).toEqual(line([0, TOP - 1, -1], [0, TOP - 1, -1]));
    // Onto the middle of the new block and no farther: still one.
    while (h.sim.player.z > -0.5) h.tick({ moveZ: -1 });
    h.hold(1.5, { moveZ: 0 }); expect(h.cells("bricks")).toHaveLength(1);
    // On to the far edge: one more, and then it waits again.
    while (h.sim.player.z > -1.2) h.tick({ moveZ: -1 });
    h.hold(1.5, { moveZ: 0 }); expect(h.cells("bricks")).toEqual(line([0, TOP - 1, -1], [0, TOP - 1, -2]));
  });
});

describe("what a row never does", () => {
  it("sets no second block on top for whoever lets go late and looks up already", () => {
    for (const ms of [100, 200, 300, 400]) for (const x of [-2.5, -0.5, 1.5]) {
      const h = new Hand("bricks"); h.aim([x, G, -2.6]); h.tick({ secondary: true });
      const end = Math.round(ms * 0.06), from = h.to([x, G, -2.6]), to = h.to([x, G + 1.9, -3]);
      for (let t = 1; t < end; t++) { const k = Math.min(1, Math.max(0, t - 5) / 14); h.tick({ yaw: from.yaw + (to.yaw - from.yaw) * k, pitch: from.pitch + (to.pitch - from.pitch) * k }); }
      h.tick({ secondary: false }); h.hold(0.5); expect(h.cells("bricks"), `${ms} ms at ${x}`).toHaveLength(1);
    }
  });
  it("goes on nowhere else after a faint or a rest, however long the button stays down", () => {
    for (const end of ["faint", "rest"]) {
      const h = new Hand("bricks", 60, "journey"), p = h.sim.player; p.home = { x: 20.5, y: G, z: 0.5 }; p.camp = { ...p.home };
      if (end === "rest") { h.world.put(1, G, 2, "bed", 2); h.world.put(1, G, 3, "bed", 2 | V_HEAD); h.sim.dayTick = DAY_TICKS * 0.6; }
      h.aim([-2.5, G, -2.5]); h.tick({ secondary: true }); h.turn([-0.5, G, -2.5], 0.5); expect(p.row, end).toBeTruthy();
      if (end === "faint") { p.shield = 0; harm(h.sim, p, 99); expect(p.x).toBeCloseTo(20.5); } else { expect(h.sim.beginRest(p, { x: 1, y: G, z: 2 })).toBe(true); p.rest = 2; }
      const n = h.sim.stats.placed; expect(p.row, end).toBeNull();
      h.turn([p.x - 2, G, -2.5], 0.4); h.turn([p.x + 3, G, -2.5], 0.8); h.hold(1); expect(h.sim.stats.placed, end).toBe(n);
      // The next press is a new one. After a faint the pack lies where it happened, so there are new bricks for it.
      h.tick({ secondary: false }); p.slots[0] ??= { item: "bricks", count: 5 }; h.aim([p.x, G, p.z - 2.2]); h.tick({ secondary: true }); expect(h.sim.stats.placed, end).toBe(n + 1);
    }
  });
  it("takes no more than the pack holds, and nothing after that", () => {
    const h = new Hand("bricks", 4, "journey");
    h.draw([-1.5, G, -2.5], [3.5, G + 0.5, -2], 0.8, 1.5);
    expect(h.cells("bricks")).toEqual(line([-2, G, -3], [1, G, -3]));
    expect(h.sim.player.slots[0]).toBeNull();
    expect(h.sim.stats.placed).toBe(4);
  });
  it("stays within reach in both modes", () => {
    for (const mode of ["journey", "workshop"] as const) {
      const h = new Hand("bricks", 60, mode), reach = mode === "journey" ? REACH.dig : REACH.workshop, p = h.sim.player;
      h.aim([-1.5, G, -2.5]); h.tick({ secondary: true }); h.turn([30, G + 0.5, -2.5], 1); h.hold(1.5);
      const cells = h.cells("bricks").map((k) => k.split(",").map(Number));
      expect(cells.length).toBeGreaterThan(3);
      for (const [x, y, z] of cells) {
        const gap = (v: number, lo: number) => Math.max(lo - v, 0, v - lo - 1);
        expect(Math.hypot(gap(p.x, x), gap(p.y + eyeHeight(p), y), gap(p.z, z))).toBeLessThanOrEqual(reach);
      }
    }
  });
  it("stops at a wall and does not jump over it", () => {
    const h = new Hand("bricks"); h.world.put(1, G, -3, "stone");
    h.draw([-2.5, G, -2.5], [3.5, G + 0.5, -2]);
    expect(h.cells("bricks")).toEqual(line([-3, G, -3], [0, G, -3]));
  });
  it("stops at a creature and at the maker's own feet", () => {
    const h = new Hand("bricks"), c = h.sim.addCreature("wolf", 1.5, G, -2.5); c.tint = -1;
    h.aim([-2.5, G, -2.5]); h.tick({ secondary: true });
    const end = h.to([3.5, G + 0.5, -2]);
    for (let i = 0; i < 90; i++) { [c.x, c.y, c.z] = [1.5, G, -2.5]; h.tick(end); }
    expect(h.cells("bricks").every((k) => Number(k.split(",")[0]) < 1)).toBe(true); expect(h.cells("bricks").length).toBeGreaterThan(1);
    const own = new Hand("bricks");
    own.aim([0.5, G, -3.5]); own.tick({ secondary: true }); own.turn([0.5, G, 0.1], 0.8); own.hold(1);
    expect(own.cells("bricks")).toEqual(line([0, G, -4], [0, G, -1]));
  });
  it("leaves land alone that has not come yet", () => {
    const h = new Hand("bricks"); h.world.loaded = (x) => x < 1;
    h.draw([-2.5, G, -2.5], [3.5, G + 0.5, -2]);
    expect(h.cells("bricks")).toEqual(line([-3, G, -3], [0, G, -3]));
  });
  it("carries on over blocks of its own kind that stand there already", () => {
    const h = new Hand("bricks"); h.world.put(-1, G, -3, "bricks"); h.world.put(0, G, -3, "bricks");
    h.draw([-2.5, G, -2.5], [3.5, G + 0.5, -2]);
    expect(h.cells("bricks")).toEqual(line([-3, G, -3], [3, G, -3])); expect(h.sim.stats.placed).toBe(5);
  });
  it("repeats nothing that stands alone", () => {
    const alone = ITEMS.filter((i) => i.places && (["door", "gate", "hatch", "lamp", "torch", "station", "bed", "chest", "liquid"].includes(blockDef(BLOCK[i.places]).shape) || ["crafting_table", "furnace", "powder_keg", "jack_o_lantern"].includes(i.places)));
    expect(alone.map((i) => i.key)).toEqual(expect.arrayContaining(["oak_door", "oak_fence_gate", "oak_trapdoor", "jack_o_lantern", "torch", "signal_flag", "crafting_table", "furnace", "bed", "chest", "powder_keg"]));
    for (const { key, places } of alone) {
      const h = new Hand(key); h.draw([-2.5, G, -2.5], [3.5, G + 0.5, -2], 0.8, 1.2);
      const shape = blockDef(BLOCK[places!]).shape, half = shape === "door" ? V_DOOR_TOP : shape === "bed" ? V_HEAD : 0;
      const whole = shape === "liquid" ? [] : h.cells(places!).filter((k) => !(stateVariant(h.world.cells.get(k)!) & half));
      expect(whole.length, key).toBeLessThanOrEqual(1); expect(h.sim.stats.placed, key).toBeLessThanOrEqual(1); expect(h.sim.player.row, key).toBeNull();
    }
  });
  it("sets nothing for whoever opens a door or a station and holds on", () => {
    for (const key of ["oak_door", "crafting_table"]) {
      const h = new Hand("bricks"); h.world.put(0, G, -2, key, 2);
      if (key === "oak_door") h.world.setBlock(0, G + 1, -2, makeState(BLOCK[key], V_DOOR_TOP | 2));
      const was = h.world.get(0, G, -2);
      h.aim([0.5, G + 0.5, -1.2]); h.tick({ secondary: true }); h.turn([2.5, G, -2.5], 0.5); h.hold(1);
      expect(h.cells("bricks"), key).toEqual([]);
      if (key === "crafting_table") expect(h.sim.hud().open?.station).toBe(key); else expect(h.world.get(0, G, -2)).not.toBe(was);
    }
  });
});

describe("saves and rooms", () => {
  it("goes on from a save made in the middle", () => {
    const a = new Hand("bricks"); a.aim([-2.5, G, -2.5]); a.tick({ secondary: true }); a.turn([0, G, -2.5], 0.5);
    const saved = JSON.parse(JSON.stringify(a.sim.snapshot())), b = newSim(new FakeWorld(), "workshop");
    for (const [k, s] of a.world.cells) { const [x, y, z] = k.split(",").map(Number); (b.world as FakeWorld).setBlock(x, y, z, s); }
    b.restore(saved);
    const end = { ...a.input, ...a.to([3.5, G + 0.5, -2]) };
    for (let i = 0; i < 80; i++) { a.sim.step(end); b.step(end); }
    expect((b.world as FakeWorld).digest()).toBe(a.world.digest()); expect(b.hash()).toBe(a.sim.hash()); expect(a.cells("bricks")).toHaveLength(7);
  });
  it("counts its beats in the ticks that were played, whatever the clock of the world says", () => {
    // A room plays the inputs of a slow line in bursts, at another tick than the browser had.
    const a = new Hand("bricks"), b = new Hand("bricks"); b.sim.tick += 1;
    for (const h of [a, b]) h.draw([-2.5, G, -2.5], [3.5, G + 0.5, -2], 0.5, 0.35);
    expect(b.world.digest()).toBe(a.world.digest());
  });
});

/** A wall of nine by four, drawn by hands that turn as fast as the three devices let them. */
describe("a wall of nine by four", () => {
  for (const [device, turn, find] of [["mouse", 0.45, 0.3], ["controller", 1.1, 0.7], ["phone", 1.0, 0.8]] as const) it(`takes four holds and less than ten seconds with a ${device}`, () => {
    const h = new Hand("bricks", 60, "workshop", [0.5, G + 1.7, 2.6]), p = h.sim.player; p.flying = true; p.ground = false;
    let holds = 0;
    for (let y = 0; y < 4; y++) {
      const from: P3 = [y % 2 ? 4.5 : -3.5, G + y, -0.5], to: P3 = [y % 2 ? -3.5 : 4.5, G + y + 0.5, 0];
      h.turn(from, find, { secondary: false }); h.tick({ secondary: true }); holds++; h.turn(to, turn);
      for (let i = 0; i < 90 && h.cells("bricks").length < (y + 1) * 9; i++) h.tick();
      h.tick({ secondary: false });
    }
    const want = [0, 1, 2, 3].flatMap((y) => line([-4, G + y, -1], [4, G + y, -1])).sort();
    expect(h.cells("bricks")).toEqual(want); expect(holds).toBe(4); expect(h.ticks / 60).toBeLessThan(10);
  });
});
