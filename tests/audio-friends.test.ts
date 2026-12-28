import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeState, type ActionId, type SimEvent } from "../src/contract";
import { Crowd, UNDER } from "../src/audio/friends";
import { BLOCK } from "../src/content/blocks";
import { V_DIMMED, isOpen } from "../src/world/variants";
import type { SharedCue } from "../src/net";
import { dice, loudness } from "../src/audio/synth";
import { FakeBuffer, QuickWorker } from "../tools/listen/fake";
import { GROUND, SCENES, Scene, familyAt } from "../tools/listen/scene";
import { Stand, bare, maker } from "../tools/listen/stand";

beforeEach(() => { vi.stubGlobal("AudioBuffer", FakeBuffer); vi.stubGlobal("Worker", QuickWorker); });
afterEach(() => { vi.unstubAllGlobals(); });
vi.setConfig({ testTimeout: 600_000 });

const sign = (type: "footfall" | "digStroke" | "warmAir" | "befriended", x: number, z: number, by?: number, more: object = {}) =>
  ({ type, x, y: GROUND, z, ...(by === undefined ? {} : { by }), ...(type === "footfall" ? { block: "stone" } : type === "digStroke" ? { block: "stone", amount: 0.5 } : type === "warmAir" ? { speed: 20 } : { id: 9, kind: "sheep" }), ...more }) as SharedCue;
const ready = async (random?: () => number) => { const s = new Stand(familyAt, random); await s.idle(); s.frame(0.05); await s.idle(); s.said.length = 0; return s; };

describe("signs that carry the id of a friend", () => {
  it("sound where the friend is, softer with distance, and never as loud as the same thing of your own", async () => {
    for (const type of ["footfall", "warmAir", "befriended"] as const) {
      // The dice are thrown their worst: the softest of your own against the loudest of a friend.
      const s = await ready(), get = async (c: SharedCue, random: number) => { s.said.length = 0; (s.director as unknown as { random: () => number }).random = () => random; for (let i = 0; i < 70; i++) s.frame(0.05); s.said.length = 0; s.director.sign(c); await s.idle(); expect(s.said.length, type).toBe(1); return s.said[0]; };
      const own = await get(sign(type, 0.5, 0.5), 0.999); expect(own.at).toBeNull();
      const near = await get(sign(type, 1.2, 0.5, 7), 0), right = await get(sign(type, 6.5, 0.5, 7), 0), left = await get(sign(type, -5.5, 0.5, 7), 0), far = await get(sign(type, 14.5, 0.5, 7), 0);
      expect(near.gain, type).toBeLessThan(own.gain * 0.85); expect(right.gain).toBeLessThan(near.gain * 0.7); expect(far.gain).toBeLessThan(right.gain * 0.6); expect(far.gain).toBeGreaterThan(0);
      for (const f of [near, right, left, far]) expect(f.at).not.toBeNull(); expect(right.pan).toBeGreaterThan(0.6); expect(left.pan).toBeLessThan(-0.6); expect(right.at).toMatchObject({ x: 6.5, z: 0.5 }); s.end();
    }
  });
  it("take nothing from your own: not the next step, not the warm air, not the thanks of an animal", async () => {
    const s = await ready(); s.director.sign(sign("footfall", 3, 1, 7)); s.director.sign(sign("footfall", 0.5, 0.5)); s.director.sign(sign("warmAir", 3, 1, 7)); s.director.sign(sign("warmAir", 0.5, 0.5)); s.director.sign(sign("befriended", 3, 1, 7)); s.director.sign(sign("befriended", 0.5, 0.5)); await s.idle();
    expect(s.said.filter((x) => !x.at).map((x) => bare(x.id)).sort()).toEqual(["friend", "m.rock.step", "updraft"]); expect(s.said.filter((x) => x.at).length).toBe(3); s.end();
  });
});

/** `n` friends in a ring of `radius` blocks walk with you for `seconds` of a scene, each with a pace of their own. */
async function walk(n: number, radius: number, speed: number, seconds: number, scene: string | null) {
  const s = await ready(scene ? () => 0.5 : dice(3)), script = scene ? new Scene(SCENES[scene]) : null, stride = (speed > 5.4 ? 2.3 : 1.7) / speed, next = Array.from({ length: n }, (_, i) => 0.3 + i * 0.047), dt = 1 / 30; let own = 0.2, busy = 0;
  s.director.sign(sign("befriended", 900, 0, 5)); s.said.length = 0; s.t = 0;
  for (let k = 0; k < seconds / dt; k++) {
    const t = k * dt, p = script?.pose ?? { x: 0.5, z: 0.5 };
    if (script) { script.play(s.director, t, dt); s.context.run(dt); s.t += dt; } else { if (t >= own) { own += 0.37; s.director.sign(sign("footfall", 0.5, 0.5)); } s.frame(dt); }
    for (let i = 0; i < n; i++) if (t >= next[i]) { next[i] += stride * (1 + 0.03 * Math.sin(i * 7 + t)); const a = i * 0.785 + (t * speed) / Math.max(2, radius); s.tag = "friend"; s.director.sign(sign("footfall", p.x + Math.cos(a) * radius, p.z + Math.sin(a) * radius, 100 + i, { block: ["grass_block", "stone", "oak_planks"][i % 3] })); s.tag = ""; }
    busy = Math.max(busy, s.director.stats().busy); if (s.director.stats().waiting) await s.idle();
  }
  const { refused } = s.director.stats(); s.end(); return { s, friends: s.said.filter((x) => x.tag && x.ok), own: s.said.filter((x) => !x.tag), refused, busy };
}
describe("eight friends on foot", () => {
  it("stay under your own feet, however near and fast they are", async () => {
    for (const [radius, speed] of [[2, 4.6], [2, 7.1], [6, 7.1]] as const) {
      const { s, friends } = await walk(8, radius, speed, 12, null), own = s.mix((x) => !x.tag), crowd = s.mix((x) => !!x.tag);
      // They set down 22 to 25 feet a second. Fewer than eleven are heard, from few at a time.
      expect(friends.length / 12).toBeLessThan(11); expect(friends.length / 12).toBeGreaterThan(2); expect(new Set(friends.map((x) => x.id.split(".")[1])).size).toBeGreaterThan(1);
      expect(loudness(crowd, 24000, true), `${radius} blocks`).toBeLessThan(loudness(own, 24000, true) - 3); expect(loudness(crowd, 24000)).toBeLessThan(loudness(own, 24000) - 3);
      expect(s.said.filter((x) => !x.tag && x.ok).length).toBeGreaterThan(30);
    }
  });
  it("push nothing out: with them every other sound is played as without them, also when much is going on", async () => {
    for (const scene of ["worst", "storm", "daywork"]) {
      const alone = await walk(0, 2, 7.1, 26, scene), together = await walk(8, 2, 7.1, 26, scene), line = (x: { t: number; id: string; ok: boolean }) => `${x.t.toFixed(2)} ${bare(x.id)} ${x.ok}`;
      expect(together.own.map(line), scene).toEqual(alone.own.map(line)); expect(together.friends.length).toBeGreaterThan(60); expect(together.refused).toBe(alone.refused); expect(together.busy - alone.busy).toBeLessThanOrEqual(5);
    }
  });
});

describe("friends at work", () => {
  const digging = (id: number, x: number, held: string | null) => maker({ id, x, held, action: "dig" as ActionId });
  it("leave your own strokes and your own tool alone, with a name on their signs or without", async () => {
    for (const by of [undefined, 7]) {
      const s = await ready(), actors = [digging(1, 0.5, "stone_pickaxe"), digging(7, 12.5, "stone_axe")];
      for (let i = 0; i < 60; i++) { if (i % 4 === 0) { s.director.sign(sign("digStroke", 14, 0.5, by)); s.director.event({ type: "digProgress", x: 13, y: GROUND, z: 0, amount: 0.5 } as SimEvent); } if (i % 4 === 2) s.director.sign(sign("digStroke", 1.5, 0.5)); s.frame(0.05, actors); }
      const mine = s.said.filter((x) => x.at && x.at.x < 5), theirs = s.said.filter((x) => x.at && x.at.x > 5); expect(mine.filter((x) => /^m\.rock\.dig/.test(x.id)).length).toBe(15); expect(mine.filter((x) => /^t\.pickaxe/.test(x.id)).length).toBe(15);
      expect(theirs.every((x) => /^m\.rock\.dig/.test(x.id))).toBe(true); expect(theirs.length).toBe(15); expect(Math.max(...theirs.map((x) => x.gain))).toBeLessThan(Math.min(...mine.map((x) => x.gain)) * 0.5); s.end();
    }
  });
  it("are not heard as a splash when warm air catches them, whether the world tells air from water or not", async () => {
    for (const air of ["liquid", ""]) {
      const s = new Stand((x, y, z) => { const f = familyAt(x, y, z); return f === "liquid" && y >= GROUND ? air : f; }); await s.idle(); const friend = maker({ id: 7, x: 4.5, y: GROUND + 9, action: "fall", vy: -22 }); s.frame(0.05, [maker(), friend]); s.frame(0.05, [maker(), friend]); s.said.length = 0;
      // The event of the room comes first, the sign a moment later, with the picture.
      s.director.event({ type: "splash", x: 4.5, y: GROUND + 7, z: 0.5, strength: 0.2 } as SimEvent); for (let i = 0; i < 4; i++) s.frame(0.05, [maker(), friend]); s.director.sign(sign("warmAir", 4.5, 0.5, 7)); await s.idle(); expect(s.names(), air).toEqual(["updraft"]);
      // One who falls into the lake at that speed is heard as such.
      s.said.length = 0; const lake = { x: 0.5, y: GROUND + 1, z: 38, yaw: 0 }, diver = maker({ id: 7, x: 0.5, y: GROUND + 1, z: 42.5, action: "fall", vy: -14 }); s.frame(0.3, [maker({ z: 38 }), diver], { camera: lake }); s.said.length = 0; s.director.event({ type: "splash", x: 0.5, y: GROUND - 0.5, z: 42.5, strength: 1 } as SimEvent); expect(s.names(), air).toEqual(["splash"]); s.end();
    }
  });
});

describe("the crowd", () => {
  it("gives no turn to anybody out of earshot, and lets a nearer friend pass a farther one", () => {
    // Three out of earshot are nobody: whoever is heard is heard as if they were alone.
    const c = new Crowd(); for (let i = 0; i < 3; i++) expect(c.hears(20 + i, 0.01, 1)).toBeNull(); expect(c.hears(7, 0.5, 1)).toBeCloseTo(-UNDER, 9);
    // In step, the nearest last: it goes ahead, and those behind it wait their turn.
    const step = new Crowd(); let near = 0, far = 0; for (let t = 0; t < 10; t += 0.4) { if (step.hears(1, 0.3, t) !== null) far++; if (step.hears(2, 0.9, t) !== null) near++; expect(step.hears(3, 0.5, t)).toBeNull(); } expect(near).toBe(25); expect(far).toBeLessThanOrEqual(25);
    // Side by side they share.
    const pair = new Crowd(); expect(pair.hears(1, 1, 0)).not.toBeNull(); expect(pair.hears(2, 1.02, 0.03)).toBeNull(); expect(pair.hears(2, 1.02, 0.12)).toBeCloseTo(-UNDER - 3, 0);
  });
  it("leaves the steps of a friend beside you whole, however many walk far away or dig behind the hill", async () => {
    for (const [others, far, what] of [[1, 18, "footfall"], [7, 18, "footfall"], [7, 43.5, "digStroke"], [7, 43.5, "footfall"]] as const) {
      let all = 0, heard = 0, loud = 0, alone = 0;
      for (const n of [0, others]) {
        const s = await ready(dice(11)), r = dice(5), next = Array.from({ length: n + 1 }, () => 0.1 + r() * 0.3); for (let k = 0; k < 600; k++) { const t = k / 30; for (let i = n; i >= 0; i--) if (t >= next[i]) { next[i] += i ? 0.33 + i * 0.004 : 0.37; const from = s.said.length; s.director.sign(sign(i ? what : "footfall", 0.5 + (i ? far : 1.5), 0.5, 100 + i)); if (i || !n) { if (!i) alone += s.said.at(-1)!.gain ** 2; continue; } all++; if (s.said.length > from) { heard++; loud += s.said.at(-1)!.gain ** 2; } } s.frame(1 / 30); } s.end();
      }
      expect(heard, `${others} at ${far}`).toBe(all); expect(all).toBeGreaterThan(50); expect(Math.abs(10 * Math.log10(loud / alone))).toBeLessThan(0.5);
    }
  });
});

describe("friends who build and break", () => {
  const change = (x: number, z: number, by: number, block: string, was = 0) => ({ type: "blockChanged", edit: { x, y: GROUND, z, state: block ? makeState(BLOCK[block]) : 0, before: was }, by }) as SimEvent;
  it("are never in the way of your own blocks, and lie under them, eight at once and with the same block in hand", async () => {
    const mine = ["stone_bricks", "oak_planks", "lantern"], theirs = [mine, ["sandstone", "white_wool", "glass"]];
    for (const n of [1, 3, 8]) for (const blocks of theirs) for (const breaks of [false, true]) {
      const s = await ready(dice(n + 2)), r = dice(n * 91), next = Array.from({ length: n }, () => r() * 0.45), stone = makeState(BLOCK.stone_bricks); let own = 0.2, all = 0, turn = 0;
      for (let k = 0; k < 900; k++) {
        const t = k / 60; s.tag = "friend"; for (let i = 0; i < n; i++) if (t >= next[i]) { next[i] += 0.3 + r() * 0.2; const a = 0.785 * i, x = Math.floor(0.5 + Math.cos(a) * 3), z = Math.floor(0.5 + Math.sin(a) * 3); s.director.event(breaks && i % 2 ? change(x, z, 100 + i, "", stone) : change(x, z, 100 + i, blocks[(i + turn++) % 3])); }
        s.tag = "me"; if (t >= own) { own += 0.35 + r() * 0.1; all++; s.director.event(breaks && all % 2 ? change(2, 0, 1, "", stone) : change(2, 0, 1, mine[all % 3])); } s.frame(1 / 60);
      }
      await s.idle(); const what = `${n} friends, ${blocks[0]}${breaks ? ", breaking too" : ""}`, me = s.said.filter((x) => x.tag === "me" && /^m\./.test(x.id)), friends = s.said.filter((x) => x.tag === "friend" && /^m\./.test(x.id));
      expect(me.length, what).toBe(all); expect(me.every((x) => x.ok), what).toBe(true); expect(friends.length / 15, what).toBeGreaterThan(1.5); expect(friends.length / 15, what).toBeLessThan(11);
      expect(loudness(s.mix((x) => x.tag === "friend"), 24000, true), what).toBeLessThan(loudness(s.mix((x) => x.tag === "me"), 24000, true) - 4); s.end();
    }
  });
  it("open doors and light lamps beside you without taking the sound from yours, and a storm still puts out a lamp at full strength", async () => {
    const s = await ready(), lamp = makeState(BLOCK.lantern), dark = makeState(BLOCK.lantern, V_DIMMED), door = makeState(BLOCK.oak_door), open = Array.from({ length: 64 }, (_, v) => makeState(BLOCK.oak_door, v)).find((x) => isOpen(x) && !isOpen(door))!, event = (x: number, state: number, before: number, by: number) => ({ type: "blockChanged", edit: { x, y: GROUND, z: 0, state, before }, by }) as SimEvent;
    for (const [state, before, id] of [[open, door, "door.open"], [lamp, dark, "lamp.on"], [dark, lamp, "lamp.off"]] as const) {
      for (let i = 0; i < 5; i++) s.frame(0.05); await s.idle(); s.said.length = 0; s.director.event(event(-2, state, before, 7)); s.director.event(event(2, state, before, 1)); await s.idle();
      expect(s.said.map((x) => x.id), id).toEqual([id, id]); expect(s.said[0].gain).toBeLessThan(s.said[1].gain * 0.7);
    }
    const blow = async (by: number) => { for (let i = 0; i < 5; i++) s.frame(0.05, [maker(), maker({ id: 9, kind: "dimming", x: 60 })]); s.said.length = 0; s.director.event(event(2, dark, lamp, by)); await s.idle(); return s.said.find((x) => x.id === "lamp.off")!.gain; }; expect(await blow(9)).toBeCloseTo(await blow(1), 6); s.end();
  });
});
