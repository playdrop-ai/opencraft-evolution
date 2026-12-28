/** A finger that rests on a block digs that block, wherever it lies on the glass. Measured with the real rules, the real rays and a pretend phone. */
import { afterEach, describe, expect, it } from "vitest";
import "../server/testing/quiet";
import { MemoryStore } from "../server/store/memory";
import { until } from "../server/testing/bots";
import { openHost, type Host } from "../server/testing/host";
import { Friends } from "../src/app/friends";
import { CREATURES } from "../src/content/creatures";
import type { ActorView } from "../src/contract";
import { InputHub, surroundings, type Glass, type HubEvent } from "../src/input";
import { inAir, sets } from "../src/app/why";
import { BLOCK, blockDef } from "../src/content/blocks";
import { through, toward, underFinger, type Lens } from "../src/input/finger";
import { localConnector } from "../src/net/local";
import { lookVector } from "../src/sim/hands";
import type { Sim } from "../src/sim";
import { REACH } from "../src/sim/tuning";
import { World } from "../src/world";
import { FLOOR, FakeWorld, give, newSim } from "./sim-fake-world";

const FOE = Object.entries(CREATURES).find(([, c]) => c.hostile)![0];
const WIDE = { width: 844, height: 390 }, TALL = { width: 390, height: 844 }, FRAME = 1000 / 60;
type Rays = { get(x: number, y: number, z: number): number; raycast(x: number, y: number, z: number, dx: number, dy: number, dz: number, reach: number): { x: number; y: number; z: number; face: number; distance: number } | null };

/** A phone in front of a running world: a frame reads the fingers, runs a tick and shows the picture, as the game does. */
function phone(sim: Sim, world: Rays, glass = TALL, back = 0, hand: Pick<Glass, "sets" | "taps" | "foe"> = {}) {
  let time = 0;
  const doc = Object.assign(new EventTarget(), { pointerLockElement: null, hidden: false, exitPointerLock() {} });
  const win = Object.assign(new EventTarget(), { document: doc, setTimeout, clearTimeout }) as unknown as Window;
  const lit = new Set<string>(), box = { left: 0, top: 0, right: glass.width, bottom: glass.height, ...glass };
  const node = () => Object.assign(new EventTarget(), { style: { setProperty() {} }, classList: { toggle: (n: string, on: boolean) => { if (on) lit.add(n); else lit.delete(n); }, add() {}, remove() {} }, ownerDocument: doc, setPointerCapture() {}, getBoundingClientRect: () => box }) as unknown as HTMLElement;
  const hub = new InputHub({ surface: node(), win, pads: () => null, now: () => time }), area = node(), events: HubEvent[] = [];
  hub.attachTouch({ area, stick: node(), knob: node(), ring: node(), buttons: [] }); hub.on((e) => events.push(e)); hub.setMode("play");
  hub.yaw = sim.player.yaw; hub.pitch = sim.player.pitch;
  const extra: ActorView[] = [], digs: { x: number; y: number; z: number }[] = [];
  let lens: Lens;
  const see = () => {
    const view = sim.view(1), { eye } = view, d = lookVector(hub.yaw, hub.pitch);
    lens = { x: eye.x - d[0] * back, y: eye.y - d[1] * back, z: eye.z - d[2] * back, yaw: hub.yaw, pitch: hub.pitch, fov: 70 };
    hub.guide(surroundings(sim.player, { eye, actors: [...view.actors, ...extra] }, world, { box: () => box, lens, reach: sim.mode === "workshop" ? REACH.workshop : REACH.dig, aim: sim.aim, ...hand }));
  };
  const frame = (ms = FRAME) => { time += ms; hub.update(ms / 1000); const i = hub.sample(sim.tick + 1); sim.step(i); if (i.primary && sim.aim) digs.push({ x: sim.aim.x, y: sim.aim.y, z: sim.aim.z }); see(); return i; };
  const finger = (type: string, id: number, x: number, y: number) => { area.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { pointerId: id, clientX: x, clientY: y, pointerType: "touch" })); };
  /** Where a point of the world is on the glass now. */
  const onGlass = (x: number, y: number, z: number) => {
    const tall = Math.tan((lens.fov * Math.PI) / 360), sy = Math.sin(lens.yaw), cy = Math.cos(lens.yaw), sp = Math.sin(lens.pitch), cp = Math.cos(lens.pitch), dx = x - lens.x, dy = y - lens.y, dz = z - lens.z;
    const depth = -sy * cp * dx + sp * dy - cy * cp * dz, right = cy * dx - sy * dz, up = sy * sp * dx + cp * dy + cy * sp * dz;
    return { x: (right / depth / tall / (glass.width / glass.height) + 1) * glass.width / 2, y: (1 - up / depth / tall) * glass.height / 2 };
  };
  const frames = (n: number) => { for (let i = 0; i < n; i++) frame(); };
  see(); frames(3);
  return { hub, events, digs, extra, lit, frame, frames, finger, onGlass, get lens() { return lens; } };
}
/** A wall of earth three blocks ahead, seven wide and four high. */
function wall(mode: "journey" | "workshop" = "journey") {
  const w = new FakeWorld(); for (let x = -3; x <= 3; x++) for (let y = 1; y <= 4; y++) w.put(x, FLOOR + y, -3, "dirt");
  const sim = newSim(w, mode); return { w, sim };
}

describe("the way through the glass", () => {
  it("is the camera's own: the middle looks ahead, and every point comes back to where it was seen", () => {
    const { w, sim } = wall();
    for (const glass of [WIDE, TALL]) for (const [yaw, pitch] of [[0, 0], [2.4, -0.9], [-1.2, 0.7]]) {
      sim.player.yaw = yaw; sim.player.pitch = pitch; const p = phone(sim, w, glass), { lens } = p, d = lookVector(yaw, pitch);
      through(lens, glass.width / glass.height, 0, 0).forEach((n, i) => expect(n).toBeCloseTo(d[i], 6));
      for (const [u, v] of [[0.9, 0.8], [-0.7, 0.3], [0.2, -0.95]]) {
        const r = through(lens, glass.width / glass.height, u, v), at = p.onGlass(lens.x + r[0] * 4, lens.y + r[1] * 4, lens.z + r[2] * 4);
        expect(at.x).toBeCloseTo((u + 1) * glass.width / 2, 3); expect(at.y).toBeCloseTo((1 - v) * glass.height / 2, 3);
      }
    }
  });
  it("finds the block, not the one beside it, and a spot on it that a step to the side does not lose", () => {
    const { w, sim } = wall(), eye = sim.view(1).eye, lens = { ...eye, yaw: 0, pitch: 0, fov: 70 };
    const look = (x: number, y: number, z: number) => { const { yaw, pitch } = toward(eye, { x, y, z }), tall = Math.tan((70 * Math.PI) / 360); return underFinger({ lens, aspect: 1, eye, reach: 5, world: w, bodies: [], aim: null }, -Math.tan(yaw) / tall, Math.tan(pitch) / Math.cos(yaw) / tall); };
    const at = look(1.03, FLOOR + 2.97, -2);                 // the very corner of the block at 1, 2
    expect(at).toMatchObject({ aimed: false }); if (!at || at === "body") return;
    expect(at.x).toBeGreaterThan(1.15); expect(at.y).toBeLessThan(FLOOR + 2.85); expect(at.z).toBeCloseTo(-2, 5);
    expect(look(3.5, FLOOR + 40, -2)).toBeNull();
  });
});

describe("a finger that rests on a block", () => {
  it.each([["upright", TALL], ["lying", WIDE]] as const)("turns the view softly until the marks lie on it, and digs it and nothing else: %s", (_name, glass) => {
    for (const [x, y] of glass === TALL ? [[1, 3], [0, 4], [1, 2]] : [[2, 3], [3, 2], [-1, 3]]) {
      const { w, sim } = wall(), p = phone(sim, w, glass), at = p.onGlass(x + 0.4, FLOOR + y + 0.4, -2);
      p.finger("pointerdown", 1, at.x, at.y);
      let before = p.hub.yaw, tilt = p.hub.pitch, most = 0, turned = 0, first = -1;
      for (let i = 0; i < 60 && first < 0; i++) {
        const input = p.frame(), step = Math.hypot(p.hub.yaw - before, p.hub.pitch - tilt); before = p.hub.yaw; tilt = p.hub.pitch;
        if (step > 0) turned++; most = Math.max(most, step);
        if (input.primary) first = i;
      }
      expect(first, `block ${x},${y}`).toBeGreaterThan(20); expect(first).toBeLessThan(36);      // the ring needs 0.26 s, the view about 0.2 s
      expect(turned).toBeGreaterThan(8); expect(turned).toBeLessThan(17); expect(most, "no leap").toBeLessThan(0.16);
      expect(p.lit.has("is-on"), "the ring stands at the finger").toBe(true);
      for (let i = 0; i < 200 && w.get(x, FLOOR + y, -3); i++) p.frame();
      expect(w.get(x, FLOOR + y, -3), "dug").toBe(0);
      expect(new Set(p.digs.map((d) => `${d.x},${d.y - FLOOR},${d.z}`))).toEqual(new Set([`${x},${y},-3`]));
    }
  });
  it("digs at once what the marks rest on already, without moving the view by a hair", () => {
    const { w, sim } = wall(), p = phone(sim, w), at = p.onGlass(0.7, FLOOR + 2.3, -2);
    p.finger("pointerdown", 1, at.x, at.y); let n = 0; while (!p.frame().primary && n < 60) n++;
    expect(n).toBeLessThan(18); expect([p.hub.yaw, p.hub.pitch]).toEqual([0, 0]);
  });
  it("still looks around when it moves, before the ring closes, during the turn and while it digs", () => {
    const { w, sim } = wall(), p = phone(sim, w), at = p.onGlass(1.5, FLOOR + 3.5, -2);
    p.finger("pointerdown", 1, at.x, at.y); p.frames(4);
    for (let i = 1; i <= 10; i++) { p.finger("pointermove", 1, at.x - i * 9, at.y); p.frame(); }
    expect(Math.abs(p.hub.yaw)).toBeGreaterThan(0.2); p.frames(40); expect(p.digs, "a finger that has moved off looks and never digs").toEqual([]);
    p.finger("pointerup", 1, at.x - 90, at.y); p.hub.yaw = p.hub.pitch = 0; p.frames(20);
    // During the turn: the finger wins, and from then on the marks count, as they always did for a hand that sweeps.
    p.finger("pointerdown", 2, at.x, at.y); p.frames(19); expect(p.hub.turning).toBe(true);
    p.finger("pointermove", 2, at.x - 60, at.y); expect(p.frame().primary).toBe(true); expect(p.hub.turning).toBe(false);
    const yaw = p.hub.yaw; for (let i = 1; i <= 6; i++) { p.finger("pointermove", 2, at.x - 60 - i * 8, at.y); expect(p.frame().primary).toBe(true); }
    expect(p.hub.yaw).not.toBeCloseTo(yaw, 2);
  });
  it("lets go of the view when it lifts, and when a page opens", () => {
    for (const end of ["lift", "page"] as const) {
      const { w, sim } = wall(), p = phone(sim, w), at = p.onGlass(1.5, FLOOR + 3.5, -2);
      p.finger("pointerdown", 1, at.x, at.y); p.frames(20); expect(p.hub.turning).toBe(true);
      if (end === "lift") p.finger("pointerup", 1, at.x, at.y); else p.hub.setMode("menu");
      const { yaw } = p.hub; p.frames(30); expect(p.hub.yaw).toBe(yaw); expect(p.digs).toEqual([]);
    }
  });
  it("follows the block while the other thumb walks", () => {
    const { w, sim } = wall(), p = phone(sim, w, WIDE), at = p.onGlass(2.5, FLOOR + 2.5, -2);
    p.finger("pointerdown", 7, 80, 300); p.finger("pointermove", 7, 20, 300);
    p.finger("pointerdown", 1, at.x, at.y); let under: unknown = null, from = 0;
    for (let i = 0; i < 60 && !p.digs.length; i++) {
      const d = through(p.lens, 844 / 390, at.x / 422 - 1, 1 - at.y / 195), hit = w.raycast(p.lens.x, p.lens.y, p.lens.z, d[0], d[1], d[2], 5)!; p.frame();
      if (p.hub.turning && !under) { under = { x: hit.x, y: hit.y, z: hit.z }; from = sim.player.x; }
    }
    expect(from - sim.player.x, "walking to the left during the turn").toBeGreaterThan(0.3); expect(p.digs[0]).toEqual(under);
  });
  it("answers when nothing is within reach, does not dig at the air, and tries again where it rests next", () => {
    const { w, sim } = wall(); sim.player.pitch = 0.45; const p = phone(sim, w), sky = 60, at = p.onGlass(1.5, FLOOR + 2.5, -2), beyond = () => p.events.filter((e) => e.type === "beyond").length;
    p.finger("pointerdown", 1, 260, sky); p.frames(60);
    expect(beyond()).toBe(1); expect(p.digs).toEqual([]); expect(p.lit.has("is-on"), "no closed ring over nothing").toBe(false); expect(p.hub.sample(0).primary).toBe(false);
    for (let i = 1; i <= 20; i++) { p.finger("pointermove", 1, 260, sky + (at.y - sky) * i / 20); p.frame(); }
    for (let i = 0; i < 200 && !p.digs.length; i++) p.frame();
    expect(p.digs.length, "it slid onto the wall and rests there").toBeGreaterThan(0); expect(beyond()).toBe(1);
  });
  it("reaches as far as the arms do: further in Creative, and not further when the camera stands behind the maker", () => {
    const far = (mode: "journey" | "workshop", z: number, back = 0) => {
      const w = new FakeWorld(); for (let x = -3; x <= 3; x++) for (let y = 1; y <= 4; y++) w.put(x, FLOOR + y, z, "dirt");
      const sim = newSim(w, mode), p = phone(sim, w, WIDE, back), at = p.onGlass(1.5, FLOOR + 2.5, z + 1); p.finger("pointerdown", 1, at.x, at.y); p.frames(40); return p.digs.length > 0 || w.get(1, FLOOR + 2, z) === 0;
    };
    expect([far("journey", -4), far("journey", -7), far("workshop", -7), far("workshop", -10)]).toEqual([true, false, true, false]);
    expect([far("journey", -4, 3.9), far("journey", -7, 3.9)]).toEqual([true, false]);
  });
  it("lets a thumb place a block even when a zombie is right behind the wall", () => {
    const { w, sim } = wall();
    w.put(0, FLOOR + 2, -2, "stone");
    give(sim, 0, "dirt", 4);
    const p = phone(sim, w, TALL, 0, { sets: true });
    p.extra.push({ id: 99, kind: "zombie", x: .5, y: FLOOR + 1, z: -2.4 } as ActorView);
    p.frames(3);
    p.finger("pointerdown", 1, 195, 422); p.frames(2);
    p.finger("pointerup", 1, 195, 422); p.frames(12);
    expect(p.digs).toEqual([]);
    expect(w.get(0, FLOOR + 2, -1)).toBe(BLOCK.dirt);
  });
  it("turns toward a held block when the foe ahead is behind stone", () => {
    const { w, sim } = wall();
    w.put(0, FLOOR + 2, -2, "stone");
    const p = phone(sim, w), at = p.onGlass(1.5, FLOOR + 3.5, -2);
    p.extra.push({ id: 99, kind: "zombie", x: .5, y: FLOOR + 1, z: -2.45 } as ActorView);
    p.frames(2);
    p.finger("pointerdown", 1, at.x, at.y); p.frames(35);
    expect(p.hub.yaw).toBeLessThan(-.1);
  });
  it.each(["tap", "hold"])("keeps a direct hit on the exposed side of a hostile during a %s", (kind) => {
    const { w, sim } = wall();
    w.put(1, FLOOR + 1, -1, "stone"); w.put(1, FLOOR + 2, -1, "stone");
    sim.player.yaw = -.29;
    const p = phone(sim, w, TALL, 0, { foe: true, taps: () => true });
    p.extra.push({ id: 99, kind: "zombie", x: 1.25, y: FLOOR + 1, z: -1.5 } as ActorView);
    p.frames(2); p.hub.tapAction = "dig";
    const at = p.onGlass(1.5, FLOOR + 3.5, -2);
    p.finger("pointerdown", 1, at.x, at.y); p.frames(3);
    if (kind === "tap") p.finger("pointerup", 1, at.x, at.y);
    const inputs = Array.from({ length: 35 }, () => p.frame());
    expect(inputs.some(i => i.primary)).toBe(true);
    expect(inputs.some(i => i.secondary)).toBe(false);
    expect(p.hub.yaw).toBeCloseTo(-.29);
  });
  it("holds a side block with an axe even while a sheep is under the crosshair", () => {
    const { w, sim } = wall();
    give(sim, 0, "iron_axe");
    const p = phone(sim, w), at = p.onGlass(1.5, FLOOR + 3.5, -2);
    p.extra.push({ id: 99, kind: "sheep", x: .5, y: FLOOR + 1, z: -1.6 } as ActorView);
    p.frames(2); p.hub.tapAction = "dig";
    p.finger("pointerdown", 1, at.x, at.y); p.frames(40);
    expect(p.hub.yaw).toBeLessThan(-.1);
    expect(p.digs[0]).toEqual({ x: 1, y: FLOOR + 3, z: -3 });
  });
  it("honours a tap on a usable block beside livestock with a sword and still attacks on a body tap", () => {
    for (const side of [true, false]) {
      const { w, sim } = wall();
      give(sim, 0, "iron_sword");
      const p = phone(sim, w, TALL, 0, { taps: ({ x }) => x === 1 });
      p.extra.push({ id: 99, kind: "sheep", x: .5, y: FLOOR + 1, z: -1.6 } as ActorView);
      p.frames(2); p.hub.tapAction = "dig";
      const at = side ? p.onGlass(1.5, FLOOR + 3.5, -2) : p.onGlass(.5, FLOOR + 1.9, -1.6);
      p.finger("pointerdown", 1, at.x, at.y); p.frames(3); p.finger("pointerup", 1, at.x, at.y);
      const inputs = Array.from({ length: 20 }, () => p.frame());
      expect(inputs.some(i => i.primary)).toBe(!side);
      expect(inputs.some(i => i.secondary)).toBe(side);
    }
  });
  it("leaves the view alone in a fight, and leaves a creature under the finger in peace", () => {
    const { w, sim } = wall(), p = phone(sim, w), at = p.onGlass(1.5, FLOOR + 3.5, -2);
    const body = (kind: string, x: number, z: number) => { p.extra.splice(0, 1, { id: 99, kind, x, y: FLOOR + 1, z } as unknown as ActorView); };
    body(FOE, -1.5, -1.8); p.frames(2);
    p.finger("pointerdown", 1, at.x, at.y); p.frames(30); expect(p.hub.yaw).toBe(0); expect(p.hub.sample(0).primary, "a held thumb strikes").toBe(true); p.finger("pointerup", 1, at.x, at.y);
    body("sheep", 0.8, -1.2); p.frames(3); p.digs.length = 0;
    const on = p.onGlass(0.8, FLOOR + 1.5, -1.2); p.finger("pointerdown", 2, on.x, on.y); p.frames(40);
    expect(p.hub.sample(0).primary).toBe(false); expect(p.digs).toEqual([]);
  });
  it("lays a row where the marks are, and turns nothing, while the row switch is lit", () => {
    const { w, sim } = wall(); sim.player.slots[0] = { item: "dirt", count: 20 };
    const p = phone(sim, w), at = p.onGlass(1.5, FLOOR + 3.5, -2); p.hub.laying = true;
    p.finger("pointerdown", 1, at.x, at.y); p.frames(30);
    expect([p.hub.yaw, p.digs.length, sim.stats.placed]).toEqual([0, 0, 1]); expect(sim.player.row, "a row has begun").toBeTruthy();
  });
  it("lets the row follow the finger that slides on, past every rest, until it lifts", () => {
    const w = new FakeWorld(), sim = newSim(w, "journey"); sim.player.slots[0] = { item: "dirt", count: 20 }; sim.player.pitch = -0.45;
    const p = phone(sim, w); p.hub.laying = true; p.frames(3); let x = 370; const slide = (n: number) => { for (let i = 0; i < n; i++) { p.finger("pointermove", 1, (x -= 4), 300); p.frame(); } };
    p.finger("pointerdown", 1, x, 300); p.frames(24); expect(sim.stats.placed).toBe(1); const from = sim.player.row!;
    slide(38); p.frames(40); const half = sim.stats.placed; expect(half, "it went on").toBeGreaterThan(1);
    slide(38); p.frames(40); expect(sim.stats.placed, "and on, after a rest").toBeGreaterThan(half);
    const line = Array.from({ length: 9 }, (_, i) => i - 4).filter((i) => w.get(from.x + i, FLOOR + 1, from.z) > 0); expect(line, "one straight line, without a gap").toHaveLength(sim.stats.placed); expect(Math.max(...line) - Math.min(...line)).toBe(line.length - 1);
    p.finger("pointerup", 1, x, 300); p.frames(3); expect(sim.player.row).toBeNull(); expect(p.digs).toEqual([]);
  });
});

let host: Host | null = null; const friends: Friends[] = [];
afterEach(async () => { for (const f of friends.splice(0)) await f.leave().catch(() => undefined); await host?.stop(); host = null; });
describe("a quick tap", () => {
  /** A phone that knows what is in hand, as the page does. */
  const tapper = (item: string | null, glass = TALL) => {
    const { w, sim } = wall(); if (item) give(sim, 0, item, 9);
    const p = phone(sim, w, glass, 0, { sets: sets(item), taps: () => sets(item) || !inAir(item) });
    return { w, sim, p, tap: (x: number, y: number, id = 1) => { p.finger("pointerdown", id, x, y); p.frames(3); p.finger("pointerup", id, x, y); } };
  };
  it.each([["upright", TALL], ["lying", WIDE]] as const)("sets the block down where the finger was, not where the marks were: %s", (_name, glass) => {
    for (const [x, y] of glass === TALL ? [[1, 3], [0, 4], [1, 2]] : [[2, 3], [3, 2], [-1, 3]]) {
      const { w, p, tap } = tapper("oak_planks", glass), at = p.onGlass(x + 0.4, FLOOR + y + 0.4, -2); tap(at.x, at.y); p.frames(20);
      expect(blockDef(w.get(x, FLOOR + y, -2)).key, `at ${x},${y}`).toBe("oak_planks"); expect(p.digs).toEqual([]);
    }
  });
  it("on the side of a block that the marks rest on goes to that side", () => {
    const { w, sim } = wall(); w.put(0, FLOOR + 1, -2, "stone"); give(sim, 0, "oak_planks", 9); sim.player.pitch = -0.5;
    const p = phone(sim, w, TALL, 0, { sets: true, taps: () => true }); expect(sim.aim).toMatchObject({ x: 0, y: FLOOR + 1, z: -2 });
    const top = sim.aim!.face === 2, at = top ? p.onGlass(0.5, FLOOR + 1.4, -1) : p.onGlass(0.5, FLOOR + 2, -1.4); p.finger("pointerdown", 1, at.x, at.y); p.frames(3); p.finger("pointerup", 1, at.x, at.y); p.frames(20);
    expect(blockDef(top ? w.get(0, FLOOR + 1, -1) : w.get(0, FLOOR + 2, -2)).key).toBe("oak_planks");
  });
  it("after a tap sets both down, also when the second comes before the view is there", () => {
    const { w, p, tap } = tapper("oak_planks", WIDE), a = p.onGlass(0.5, FLOOR + 3.5, -2), b = p.onGlass(2.5, FLOOR + 2.5, -2); tap(a.x, a.y); tap(b.x, b.y, 2); p.frames(40);
    expect([w.get(0, FLOOR + 3, -2), w.get(2, FLOOR + 2, -2)].map((s) => blockDef(s).key)).toEqual(["oak_planks", "oak_planks"]);
  });
  it("at nothing within reach says so, and leaves the view alone with something to eat in hand", () => {
    const far = tapper("oak_planks"); far.p.hub.pitch = 0.6; far.p.frames(2); far.tap(200, 40); far.p.frames(20); expect(far.p.events.filter((e) => e.type === "beyond")).toHaveLength(1);
    const eats = tapper("bread"), at = eats.p.onGlass(1.5, FLOOR + 3.5, -2); eats.tap(at.x, at.y); expect(eats.p.frame().secondary).toBe(true); eats.p.frames(20);
    expect([eats.p.hub.yaw, eats.p.hub.pitch]).toEqual([0, 0]);
  });
});

describe("in a shared world", () => {
  it("the room digs the same block and takes nothing back", async () => {
    host = await openHost(0, async () => new MemoryStore(), { farewellMs: 300 });
    const join = (name: string) => {
      const prefs = new Map<string, unknown>(), f = new Friends({ pref: (k) => prefs.get(k), setPref: (k, v) => { prefs.set(k, v); }, say() {}, announce() {}, now: () => 0, changed() {}, ended() {}, makeWorld: (seed, edits) => { const w = new World(seed); if (edits.length) w.importEdits(edits); w.load(w.spawn.x, w.spawn.z, 2); worlds.push(w); return w; } });
      f.door = localConnector(host!.url, name, name); friends.push(f); return f;
    }, worlds: World[] = [];
    const ann = join("Ann"), ben = join("Ben"), play = await ann.enter({ create: { seed: 7, mode: "journey", name: "Finger" }, anew: false }), other = await ben.enter({ code: play.code, anew: false });
    const { sim } = play, [w, w2] = worlds, p = phone(sim, w, WIDE);
    p.hub.pitch = -0.7; const run = async (n: number) => { for (let i = 0; i < n; i++) { p.frame(); other.sim.step(); await new Promise((r) => setTimeout(r, 12)); } };
    await run(40);
    // Some block of the ground, well off the middle of the glass.
    const hit = [[640, 300], [600, 330], [520, 340], [500, 90]].map(([x, y]) => ({ x, y, on: underFinger({ lens: p.lens, aspect: 844 / 390, eye: sim.view(1).eye, reach: REACH.dig, world: w, bodies: [], aim: sim.aim }, x / 422 - 1, 1 - y / 195) })).find(({ on }) => on && on !== "body" && !on.aimed)!;
    expect(hit, "something to dig beside the middle").toBeTruthy();
    p.finger("pointerdown", 1, hit.x, hit.y); for (let i = 0; i < 60 && !p.digs.length; i++) await run(1);
    const { x, y, z } = p.digs[0]; expect(w.get(x, y, z)).not.toBe(0);
    for (let i = 0; i < 30 && w.get(x, y, z); i++) await run(10);
    p.finger("pointerup", 1, hit.x, hit.y); await run(20);
    expect(w.get(x, y, z)).toBe(0); await until("the friend sees it too", () => w2.get(x, y, z) === 0, 3000);
    expect(sim.corrections.refused).toBe(0);
  }, 300_000);
});

describe("a thumb on the side that walks", () => {
  const side = (p: ReturnType<typeof phone>) => p.events.filter((e) => e.type === "walkSide").length;
  it("is noticed when it waits on a block within reach, once for each touch, and never when it walks", () => {
    const { w, sim } = wall(), p = phone(sim, w), at = p.onGlass(-0.5, FLOOR + 1.6, -2); expect(at.x).toBeLessThan(TALL.width * 0.42); expect(at.y).toBeGreaterThan(TALL.height * 0.34);
    p.finger("pointerdown", 1, at.x, at.y); p.frames(30); expect(side(p)).toBe(0); p.frames(30); expect(side(p)).toBe(1); p.frames(120); expect(side(p)).toBe(1); expect(p.digs).toEqual([]);
    p.finger("pointerup", 1, at.x, at.y); p.finger("pointerdown", 2, at.x, at.y); p.finger("pointermove", 2, at.x, at.y - 30); p.finger("pointermove", 2, at.x, at.y); p.frames(120); expect(side(p)).toBe(1);
    p.finger("pointerup", 2, at.x, at.y);
    // Where nothing is within reach, a thumb that rests means nothing.
    const open = wall(); for (let x = -3; x <= 3; x++) for (let y = 1; y <= 4; y++) open.w.put(x, FLOOR + y, -3, "air"); open.sim.player.pitch = 0.6;
    const q = phone(open.sim, open.w); q.finger("pointerdown", 1, 60, 500); q.frames(120); expect(side(q)).toBe(0);
  });
});
