/** What the picture shows with weight is heard with the same weight: blocks set down, landings, plunges, light. src/render/moments is the other half. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeState, type ActionId, type SimEvent } from "../src/contract";
import { BLOCK } from "../src/content/blocks";
import type { SharedCue } from "../src/net";
import { Sim } from "../src/sim";
import { World } from "../src/world";
import { blockDef } from "../src/content/blocks";
import { FakeBuffer, QuickWorker } from "../tools/listen/fake";
import { GROUND, familyAt as named } from "../tools/listen/scene";
import { Stand, bare, maker } from "../tools/listen/stand";

beforeEach(() => { vi.stubGlobal("AudioBuffer", FakeBuffer); vi.stubGlobal("Worker", QuickWorker); });
afterEach(() => { vi.unstubAllGlobals(); });
vi.setConfig({ testTimeout: 600_000 });
/** The world of the scenes, which here also tells air from water, as src/app is asked to. */
const world = (x: number, y: number, z: number) => (y >= GROUND ? "" : named(x, y, z));
const G = 26;
/** Falls from `height` blocks, in frames of `dt`, and stands. The simulation has 60 ticks a second, a frame shows the last one. */
function fall(s: Stand, height: number, fps: number, who: Partial<ReturnType<typeof maker>> = {}, floor = GROUND) {
  const me = maker(), body = maker({ ...who, y: floor + height }), own = who.id === undefined || who.id === 1, secs = Math.sqrt((2 * height) / G);
  const show = (t: number): ReturnType<typeof maker> => { const tick = Math.floor(t * 60) / 60, down = tick < secs; return { ...body, y: down ? floor + height - (G * tick * tick) / 2 : floor, vy: down ? -G * tick : 0, action: (down ? "fall" : "idle") as ActionId, actionTime: down ? t : t - secs }; };
  for (let t = 0; t < secs + 0.6; t += 1 / fps) { const b = show(t); s.frame(1 / fps, own ? [b] : [me, b], own ? { camera: { x: b.x, y: b.y + 1.6, z: b.z, yaw: 0 } } : {}); }
}
const ready = async () => { const s = new Stand(world); await s.idle(); for (let i = 0; i < 8; i++) s.frame(0.05); await s.idle(); s.said.length = 0; return s; };
const db = (gain: number) => 20 * Math.log10(gain);

describe("a landing", () => {
  it("is heard from the height at which dust is seen, and grows with it up to a hard one", async () => {
    const heard: Record<number, string[]> = {}; let last = -99;
    for (const height of [0.3, 1.28, 2.5, 5, 12]) { const s = await ready(); fall(s, height, 60); heard[height] = s.names(); const sum = db(s.said.reduce((a, x) => a + x.gain, 0)); if (height > 0.3) { expect(sum, `${height}`).toBeGreaterThan(last + 1); last = sum; } expect(s.said.every((x) => !x.at)).toBe(true); s.end(); }
    expect(heard).toEqual({ 0.3: [], 1.28: ["m.turf.place"], 2.5: ["m.turf.place", "thump"], 5: ["m.turf.place", "thump"], 12: ["m.turf.place", "thump"] });
  });
  it("is the same in every style, because it is the same at every frame rate", async () => {
    const line = async (fps: number) => { const s = await ready(); for (const h of [1.28, 4, 9]) fall(s, h, fps); const out = s.said.map((x) => [bare(x.id), db(x.gain)] as const); s.end(); return out; }, full = await line(60);
    expect(full.map((x) => x[0])).toEqual(["m.turf.place", "m.turf.place", "thump", "m.turf.place", "thump"]);
    // A slow phone sees the last tick before the ground a little earlier. That is worth a decibel or two, and never a sound.
    for (const fps of [30, 20]) { const slow = await line(fps); expect(slow.map((x) => x[0])).toEqual(full.map((x) => x[0])); slow.forEach((x, i) => expect(Math.abs(x[1] - full[i][1]), `${fps} ${x[0]}`).toBeLessThan(2.5)); }
  });
  it("of somebody else comes from there, softer, and none is made up for makers who fly or for small hops of small things", async () => {
    const at = async (who: Partial<ReturnType<typeof maker>>, h: number) => { const s = await ready(); fall(s, h, 60, who); const out = [...s.said]; s.end(); return out; };
    const own = await at({}, 5), friend = await at({ id: 7, x: 3.5 }, 5), ox = await at({ id: 9, kind: "cow", x: 5.5 }, 5), bird = await at({ id: 9, kind: "pig", x: 5.5 }, 0.6);
    expect(friend.map((x) => bare(x.id))).toEqual(["m.turf.place", "thump"]); expect(friend.every((x) => x.at)).toBe(true); friend.forEach((x, i) => expect(x.gain).toBeLessThan(own[i].gain * 0.65)); expect(ox.map((x) => bare(x.id))).toEqual(["m.turf.place", "thump"]); expect(bird).toEqual([]);
    const s = await ready(); for (let i = 0; i < 10; i++) s.frame(1 / 60, [maker({ y: GROUND + 20, vy: -12, action: "idle" })]); s.frame(1 / 60, [maker({ y: GROUND + 20, vy: 0, action: "idle" })]); expect(s.said).toEqual([]); s.end();
  });
});

describe("a fall that ends in the air", () => {
  /** The whole simulation: somebody falls from high above the land, and `input` says what they do about it. */
  const run = async (tells: boolean, fps: number, high: number, input: (n: number) => object, tick?: (sim: Sim, n: number) => void) => {
    const land = (x: number, y: number, z: number) => { const s = world.get(x, y, z); return s || !tells ? blockDef(s).family : ""; }, x = 100.5, z = -120.5;
    const sim = new Sim({ world, mode: "workshop", spawn: world.spawn, waylamps: world.waylamps }), s = new Stand(land), p = sim.player, y = world.top(Math.floor(x), Math.floor(z)) + 1 + high; (sim as unknown as { placed: boolean }).placed = true; await s.idle();
    Object.assign(p, { x, y, z, px: x, py: y, pz: z, vy: 0, peak: y, flying: false, ground: false }); let n = 0;
    for (let t = 0; t < 1.6; t += 1 / fps) {
      while (n < Math.floor(t * 60)) { n++; sim.step({ tick: sim.tick + 1, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, jump: false, sprint: false, crouch: false, primary: false, secondary: false, slot: 0, flyToggle: false, ...input(n) }, []); tick?.(sim, n); } sim.drain(); sim.drainCues();
      s.frame(1 / fps, sim.view(t * 60 - Math.floor(t * 60)).actors.slice(0, 1) as never, { camera: { x: p.x, y: p.y + 1.6, z: p.z, yaw: 0 } });
    }
    const out = s.names(); s.end(); return { out, up: p.y - world.top(Math.floor(x), Math.floor(z)) - 1 };
  };
  let world: World; const load = () => { world ??= new World(2127); world.load(100, -120, 3); };
  it("is silent, whoever flies on or hangs on a rope, at every frame rate, whether the world tells air from water or not", async () => {
    load();
    for (const tells of [false, true]) for (const fps of [60, 30, 20]) {
      for (const at of [14, 40]) { const { out, up } = await run(tells, fps, 40, (n) => ({ flyToggle: n === at })); expect(up).toBeGreaterThan(20); expect(out, `flies after ${at} ticks, ${fps}`).toEqual([]); }
      const rope = await run(tells, fps, 40, () => ({}), (sim, n) => { if (n === 40) Object.assign(sim.player, { vy: -1 }); if (n > 40) Object.assign(sim.player, { vy: -1 }); }); expect(rope.out, `rope, ${fps}`).toEqual([]);
      // And one that ends on the ground is heard as before, once.
      const { out, up } = await run(tells, fps, 5, () => ({})); expect(up).toBeCloseTo(0, 1); expect(out.map((x) => x.replace(/^m\.\w+/, "m"))).toEqual(["m.place", "thump"]);
    }
  });
  it("is heard on the last corner of a block and on the back of an animal, but not beside a wall", async () => {
    const drop = async (at: (x: number, y: number, z: number) => string, x: number, more: ReturnType<typeof maker>[] = [], who = 1) => { const s = new Stand(at); await s.idle(); s.frame(0.05); await s.idle(); s.said.length = 0; const me = maker({ x: 0.5, y: 90 }), show = (vy: number) => { const b = maker({ id: who, x, y: 80, vy, action: vy ? "fall" : "idle" }); s.frame(1 / 60, who === 1 ? [b, ...more] : [me, b, ...more], { camera: { x: 0.5, y: 81.6, z: 0.5, yaw: 0 } }); }; for (let i = 0; i < 5; i++) show(-12); show(0); const out = s.names(); s.end(); return out; };
    const post = (x: number, y: number) => (x === 0 && y < 80 ? "wood" : ""), wall = (x: number) => (x === 0 ? "rock" : ""), fence = (x: number, y: number) => (x === 0 && y < 81 ? "wood" : "");
    expect(await drop(post, 1.25)).toEqual(["m.wood.place", "thump"]); expect(await drop(fence, 1.25)).toEqual(["m.wood.place", "thump"]); expect(await drop(post, 1.6)).toEqual([]); expect(await drop(wall, 1.32)).toEqual([]);
    const ray = maker({ id: 9, kind: "horse", x: 3, y: 79.4, action: "glide" }), none = () => ""; expect(await drop(none, 2.4, [ray], 7)).toEqual(["m.cloth.place", "thump"]); expect(await drop(none, 6, [ray], 7)).toEqual([]);
  });
});

describe("water and light", () => {
  it("hears a creature plunge into the lake, big ones louder, and a thing that is dropped into it", async () => {
    const plunge = async (kind: "sheep" | "cow") => { const s = await ready(), z = 42.5, cam = { x: 0.5, y: GROUND + 1.6, z: 38, yaw: Math.PI }; for (let i = 0; i < 30; i++) { const y = GROUND + 1 - i * 0.1; s.frame(1 / 60, [maker({ z: 38 }), maker({ id: 9, kind, z, y, vy: -6 })], { camera: cam }); } const out = [...s.said]; s.end(); return out; };
    const small = await plunge("sheep"), big = await plunge("cow"); expect(small.map((x) => x.id)).toEqual(["splash"]); expect(big.map((x) => x.id)).toEqual(["splash"]); expect(big[0].gain).toBeGreaterThan(small[0].gain); expect(small[0].at!.z).toBeCloseTo(42.5, 1);
    const s = await ready(), cam = { x: 0.5, y: GROUND + 1.6, z: 38, yaw: Math.PI }; for (let i = 0; i < 20; i++) s.frame(1 / 60, [maker({ z: 38 })], { camera: cam, drops: [{ id: 3, x: 0.5, y: GROUND + 0.8 - i * 0.1, z: 41.5 }, { id: 4, x: 0.5, y: GROUND + 0.1, z: 36.5 }] });
    expect(s.names()).toEqual(["splash"]); expect(s.said[0].gain).toBeLessThan(small[0].gain); s.end();
  });
  it("hears light, not water, where a Glow Shot bursts, and your own plunge as before", async () => {
    for (const w of [world, named]) {
      const s = new Stand(w); await s.idle(); s.frame(0.05); s.said.length = 0; s.director.event({ type: "splash", x: 3, y: GROUND + 1, z: 0, strength: 0.1 } as SimEvent); s.frame(0.3); expect(s.names()).toEqual(["lamp.on"]);
      s.frame(0.3, [maker({ z: 40.5 })], { camera: { x: 0.5, y: GROUND + 1, z: 40.5, yaw: 0 } }); s.said.length = 0; for (const strength of [0.15, 0.6, 1]) { s.director.event({ type: "splash", x: 0.5, y: GROUND - 0.4, z: 41, strength } as SimEvent); s.frame(0.3, [maker({ z: 40.5 })], { camera: { x: 0.5, y: GROUND + 1, z: 40.5, yaw: 0 } }); } expect(s.names()).toEqual(["splash", "splash", "splash"]); expect(s.said[2].gain).toBeGreaterThan(s.said[1].gain * 1.4); expect(s.said[1].gain).toBeGreaterThan(s.said[0].gain * 1.4); s.end();
    }
  });
});

describe("everything that is shown", () => {
  it("has a sound: each block that is set down, softer where it weighs little, and each sign of the simulation", async () => {
    const s = await ready(), put = (key: string) => { s.said.length = 0; s.director.event({ type: "blockChanged", edit: { x: 2, y: GROUND, z: 0, state: makeState(BLOCK[key]), before: 0 }, by: 1 } as SimEvent); for (let i = 0; i < 4; i++) s.frame(0.05); const p = s.said.find((x) => /\.place/.test(x.id)); expect(p, key).toBeDefined(); return p!; };
    const heavy = put("stone"), light = put("thatch"), stalk = put("sugar_cane"); expect(heavy.speed).toBeLessThan(light.speed); expect(stalk.gain).toBeLessThan(heavy.gain * 0.75);
    for (const key of ["grass_block", "dirt", "sand", "oak_planks", "oak_leaves", "glass", "iron_ore", "lantern", "snowy_grass"]) put(key);
    const at = { x: 2.5, y: GROUND, z: 0.5 }, signs: Record<SharedCue["type"], [object, string]> = {
      flameHolds: [{ lamp: 0, secs: 3 }, "flame.hold"], stormTires: [{ lamp: 0, id: 9, tired: 1, pace: 0.8 }, "storm.tire"], flameGold: [{ lamp: 4, gold: 1 }, "gold"], stormBreath: [{ lamp: 0, id: 9, secs: 1.4 }, "gust.draw"], woken: [{ id: 9, kind: "zombie" }, "c.zombie.special"],
      befriended: [{ id: 9, kind: "sheep" }, "friend"], digStroke: [{ block: "stone", amount: 0.5 }, "m.rock.dig"], footfall: [{ block: "stone" }, "m.rock.step"], warmAir: [{ speed: 20 }, "updraft"], waycampLit: [{ lamp: 1 }, "waycamp"], cantPlace: [{ why: "room", block: "stone" }, "ui.cant"],
    };
    // Whoever lies in the sand has been near for a while, so its voice is there.
    const near = maker({ id: 9, kind: "zombie", x: 12.5, action: "rest" });
    for (const [type, [more, id]] of Object.entries(signs)) { for (let i = 0; i < 70; i++) s.frame(0.05, [maker(), near]); await s.idle(); s.said.length = 0; s.director.sign({ type, ...at, ...more } as SharedCue); await s.idle(); expect(s.names(), type).toContain(id); }
    s.end();
  });
});
