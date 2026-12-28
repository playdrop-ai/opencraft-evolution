/** Landings against the whole simulation: whoever comes down hard is heard, once, and nobody else is, whatever they do on the way down. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makeState, type PlayerInput } from "../src/contract";
import { feltAs } from "../src/audio/materials";
import { dice } from "../src/audio/synth";
import { BLOCKS, blockDef } from "../src/content/blocks";
import { Track, blank } from "../src/net/playout";
import { NO_INPUT, Sim } from "../src/sim";
import type { Maker } from "../src/sim/maker";
import type { WorldPort } from "../src/sim/world-port";
import { World } from "../src/world";
import { FakeBuffer, QuickWorker } from "../tools/listen/fake";
import { Stand, maker } from "../tools/listen/stand";
import { FLOOR, FakeWorld } from "./sim-fake-world";

beforeEach(() => { vi.stubGlobal("AudioBuffer", FakeBuffer); vi.stubGlobal("Worker", QuickWorker); });
afterEach(() => { vi.unstubAllGlobals(); });
vi.setConfig({ testTimeout: 120_000 });

type Actor = ReturnType<typeof maker>;
interface Touch { t: number; speed: number }
/** Writes down every touch of the ground with the speed it had, as the rules know it. */
class Told extends Sim { readonly touches: Touch[] = []; time = 0; override landed(p: Maker, height: number): void { if (!p.liquid) this.touches.push({ t: this.time, speed: -p.vy }); super.landed(p, height); } }
type Hand = (n: number, sim: Told) => Partial<PlayerInput> | void;
interface Start { x: number; y: number; z: number; vy?: number; fly?: boolean }
const FPS = [144, 60, 47, 30, 20], TOP = FLOOR + 1;

/** One stand for many falls: `fps` pictures a second, never quite even, of a game that runs at sixty steps. */
class Falls {
  private constructor(readonly s: Stand, readonly world: WorldPort) {}
  static async on(world: WorldPort, air = ""): Promise<Falls> {
    const s = new Stand((x, y, z) => { const v = world.get(x, y, z); return v ? feltAs(blockDef(v)) : air; }, dice(5), (x, y, z) => ["rail", "wall", "gate"].includes(blockDef(world.get(x, y, z)).shape)); await s.idle(); for (let i = 0; i < 4; i++) s.frame(0.05, [maker({ y: 120 })]); await s.idle(); return new Falls(s, world);
  }
  /** `friend`: it is somebody else who falls, and you stand four blocks away and see what the network shows of them. */
  run(from: Start, fps: number, secs: number, hand: Hand = () => ({}), shake: () => number = () => 0.5, friend = false) {
    const { s } = this, sim = new Told({ world: this.world, mode: "workshop", spawn: { x: 0.5, y: TOP, z: 0.5 }, waylamps: [0, 1, 2, 3].map((i) => ({ x: 900 + i * 50, y: 43, z: 900 })) }), p = sim.player; (sim as unknown as { placed: boolean }).placed = true; sim.creatures = [];
    Object.assign(p, { x: from.x, y: from.y, z: from.z, px: from.x, py: from.y, pz: from.z, vy: from.vy ?? 0, peak: from.y, flying: !!from.fly, ground: false });
    // Somebody new: what the last one did is forgotten.
    for (let i = 0; i < 3; i++) s.frame(0.1, []); s.said.length = 0; const zero = s.t; let n = 0, t = 0, track: Track | null = null;
    while (t < secs) {
      const dt = (1 / fps) * (0.6 + shake() * 0.8); t += dt;
      while (n < Math.floor(t * 60)) {
        n++; sim.time = n / 60; sim.step({ ...NO_INPUT, tick: sim.tick + 1, ...hand(n, sim) } as PlayerInput, []); sim.creatures = [];
        // Whoever takes off within a finger's breadth of the ground has touched it, as far as anybody can hear.
        if (p.flying && p.y - Math.floor(p.y) < 0.012 && blockDef(this.world.get(Math.floor(p.x), Math.floor(p.y) - 1, Math.floor(p.z))).solid) sim.touches.push({ t: sim.time, speed: 3 });
        if (friend && n % 6 === 0) { const a = sim.view(1).actors[0], r = (v: number) => Math.round(v * 128) / 128, state = { ...a, id: 12, x: r(a.x), y: r(a.y), z: r(a.z) } as never; if (track) track.add(n, state); else track = new Track(n, state); }
      }
      const cues = sim.drainCues(), events = sim.drain(), v = sim.view(t * 60 - n); let actors = v.actors.slice(0, 1).map((a) => ({ ...a }) as Actor), at = { x: p.x, y: p.y + 1.6, z: p.z };
      if (!friend) { for (const c of cues) s.director.sign(c); for (const e of events) s.director.event(e); }
      else {
        const me = maker({ x: from.x + 4, y: TOP, z: from.z }); at = { x: me.x, y: me.y + 1.6, z: me.z }; actors = [me];
        if (track && t * 60 - 9 >= track.from) { const o = track.sample(t * 60 - 9, blank(track.last), n - (n % 6)); actors.push({ ...(o.state as unknown as Actor), id: 12, x: o.x, y: o.y, z: o.z, vx: o.vx, vy: o.vy, vz: o.vz }); }
      }
      s.frame(dt, actors, { camera: { ...at, yaw: 0 }, ...(friend ? {} : { grapple: v.grapple, target: v.target }) });
    }
    const heard = s.said.filter((x) => (friend ? x.at : !x.at) && /^m\.\w+\.place/.test(x.id)).map((x) => ({ t: x.t - zero, gain: x.gain, id: x.id, ok: x.ok }));
    return { sim, heard, touches: sim.touches, end: t };
  }
}
/** Hard touches that nobody heard, and landings that nobody made. A soft one may go either way: it is as good as silent. */
function compare({ heard, touches, end }: { heard: { t: number; ok: boolean }[]; touches: Touch[]; end: number }, late = 0) {
  const near = (h: { t: number }, x: Touch) => h.t - x.t > -0.08 && h.t - x.t < 0.12 + late;
  // What happens as the last picture is drawn is still under way.
  const over = (x: { t: number }) => x.t < end - 0.15;
  return { missed: touches.filter((x) => over(x) && x.speed > 6.5 && !heard.some((h) => h.ok && near(h, x))), made: heard.filter((h) => over(h) && !touches.some((x) => x.speed > 2.5 && near(h, x))) };
}
const none = { missed: [], made: [] };

describe("ordinary play over real land", () => {
  let land: World; beforeAll(() => { land = new World(2127); land.load(100, -120, 6); });
  it("is heard each time feet come down hard, whoever jumps again at once, opens the coat late, runs on over the next edge or flies, on any phone", async () => {
    const r = dice(77), f = await Falls.on(land), hands: Record<string, () => Hand> = {
      "falls": () => () => ({}),
      "runs": () => { const yaw = r() * 6.28; return () => ({ moveZ: 1, sprint: true, yaw }); },
      "jumps": () => { const at = 1 + Math.floor(r() * 60); return (n) => ({ jump: n >= at && n < at + 5, moveZ: 1 }); },
      "hops all the way": () => { const every = 6 + Math.floor(r() * 30); return (n) => ({ jump: n % every < 3, moveZ: 1, sprint: true }); },
      "sails": () => { const at = 1 + Math.floor(r() * 20), off = at + 20 + Math.floor(r() * 60); return (n) => ({ jump: n >= at && n < off, moveZ: 1, yaw: 1 }); },
      "flies down": () => { const at = 1 + Math.floor(r() * 30); return (n) => ({ flyToggle: n === at, crouch: n > at + 9 }); },
    };
    let hard = 0;
    for (const [name, make] of Object.entries(hands)) for (const fps of FPS) for (let i = 0; i < 20; i++) {
      const x = 60 + r() * 80, z = -160 + r() * 80, high = 0.5 + r() * 14, y = Math.max(...[-0.4, 0.4].flatMap((a) => [-0.4, 0.4].map((b) => land.top(x + a, z + b)))) + 1 + high, out = f.run({ x, y, z }, fps, 2.4, make(), r);
      expect(compare(out), `${name}, ${fps} pictures, number ${i}, from ${high.toFixed(2)}`).toEqual(none); expect(out.heard.length).toBeLessThanOrEqual(out.touches.length + 1); hard += out.touches.filter((q) => q.speed > 6.5).length;
    }
    expect(hard).toBeGreaterThan(500); f.s.end();
  });
  it("is silent when the fall ends in the air, over grass, water and treetops alike", async () => {
    const r = dice(78), f = await Falls.on(land), kinds: string[] = [];
    for (const fps of FPS) for (let i = 0; i < 60; i++) {
      const x = 60 + r() * 80, z = -160 + r() * 80, top = Math.max(...[-0.4, 0.4].flatMap((a) => [-0.4, 0.4].map((b) => land.top(x + a, z + b)))) + 1, gap = 0.03 + r() * 0.6; let on = false;
      // They begin to fly in the last step above that gap, however close that is.
      const out = f.run({ x, y: top + 1 + r() * 12, z }, fps, 2, (_, sim) => { const p = sim.player, next = p.y + (p.vy - 26 / 60) / 60; if (!on && next < top + gap) { on = true; return { flyToggle: true }; } }, r);
      expect(out.sim.player.flying).toBe(true); if (out.sim.player.y - top < 0.013) continue; expect(out.heard, `${fps} pictures, number ${i}, ${(out.sim.player.y - top).toFixed(3)} above`).toEqual([]); kinds.push(blockDef(land.get(Math.floor(x), top - 1, Math.floor(z))).family);
    }
    expect(kinds.length).toBeGreaterThan(250); expect(new Set(kinds).size).toBeGreaterThan(3); f.s.end();
  });
});

describe("the ground under a landing", () => {
  it("is whatever one can stand on: each solid block of the game, at whatever height it ends", async () => {
    const world = new FakeWorld(), f = await Falls.on(world), silent: string[] = []; let n = 0;
    for (const b of BLOCKS) {
      if (!b?.solid) continue; world.setBlock(3, TOP, 3, makeState(b.id)); if (!world.boxesAt(3, TOP, 3).length) continue; n++;
      const out = f.run({ x: 3.5, y: TOP + 4, z: 3.5 }, 60, 1.2); if (compare(out).missed.length || out.heard.length !== 1 || out.touches.length !== 1) silent.push(b.key);
    }
    expect(silent).toEqual([]); expect(n).toBeGreaterThan(60); f.s.end();
  });
  it("is told from the air, whether the world has a word for air or calls it liquid", async () => {
    for (const air of ["", "liquid"]) { const f = await Falls.on(new FakeWorld(), air); expect(f.run({ x: 3.5, y: TOP + 5, z: 3.5 }, 60, 1.2).heard.length).toBe(1); let done = false; expect(f.run({ x: 3.5, y: TOP + 5, z: 3.5 }, 60, 1.2, (_, sim) => { if (!done && sim.player.y < TOP + 0.5) { done = true; return { flyToggle: true }; } }).heard).toEqual([]); f.s.end(); }
  });
});

describe("a rope that catches a fall", () => {
  it("makes no landing: a ladder, however near its end is to the ground, and a line that pulls away", async () => {
    const world = new FakeWorld(), f = await Falls.on(world); for (let y = 0; y < 8; y++) { world.put(6, TOP + y, 5, "stone"); world.put(6, TOP + y, 6, "ladder"); }
    for (const fps of FPS) for (let i = 0; i < 12; i++) {
      // Forward holds on to it, crouching slides. Nobody touches the ground before the end.
      const high = 3 + i * 0.37, ladder = f.run({ x: 6.5, y: TOP + high + 6, z: 6.5, vy: -4 - i }, fps, 0.9, () => ({ moveZ: i % 2 })), early = ladder.heard.filter((h) => !ladder.touches.some((x) => Math.abs(h.t - x.t) < 0.13)); expect(early, `ladder, ${fps}, ${i}`).toEqual([]);
      let hung = false; const line = f.run({ x: 3.5, y: TOP + 6, z: 3.5 }, fps, 1.2, (_, sim) => { if (!hung && sim.player.y < TOP + 0.35 + i * 0.1) { hung = true; sim.player.grapple = { x: 3.5, y: TOP + 14, z: 3.5 }; } });
      expect(line.touches.filter((x) => x.speed > 2.5), `line, ${fps}, ${i}`).toEqual([]); expect(line.heard, `line, ${fps}, ${i}`).toEqual([]);
    }
    f.s.end();
  });
});

describe("a friend who falls", () => {
  it("is heard once where they come down, from ten pictures a second, and not when they fly off just above the ground", async () => {
    const r = dice(79), f = await Falls.on(new FakeWorld());
    for (const fps of [60, 30, 20]) for (let i = 0; i < 30; i++) {
      const high = 2 + r() * 10, x = 3 + r(), z = 3 + r(), out = f.run({ x, y: TOP + high, z }, fps, 2.2, (n) => (i % 3 ? { moveZ: i % 3 === 1 ? 0 : 1, sprint: true } : { jump: n % 90 > 80 }), r, true);
      // What they do is seen a sixth of a second after it happened, between two pictures that are a tenth apart.
      expect(compare(out, 0.25).made, `${fps}, ${i}`).toEqual([]); expect(out.heard.filter((h) => h.t < out.touches[0].t + 0.37).length, `${fps}, ${i}, from ${high.toFixed(2)}`).toBe(1);
      let on = false; const gap = 0.7 + r() * 2, flown = f.run({ x, y: TOP + high + 2, z }, fps, 2.2, (_, sim) => { if (!on && sim.player.y < TOP + gap) { on = true; return { flyToggle: true }; } }, r, true); expect(flown.heard, `flies, ${fps}, ${i}`).toEqual([]);
    }
    f.s.end();
  });
});
