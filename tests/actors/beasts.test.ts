/** The animals: sound meshes out of small files, the size the rules give them, sixteen texels to the metre, and legs that carry them. */
import { readdirSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STYLES, type ActionId, type CreatureKind } from "../../src/contract";
import { CREATURES } from "../../src/content/creatures";
import type { BeastModel } from "../../src/actors/beasts/beast";
import { BEASTS, type BeastKey } from "../../src/actors/beasts";
import type { Detail } from "../../src/actors/mesh/build";
import type { MeshData } from "../../src/actors/mesh/sink";
import { beatOf, newBody, poseBody } from "../../src/actors/draw/stage";
import { ACTORS, BODY_KEYS, bodyKey } from "../../src/actors/models";
import type { Quat } from "../../src/actors/rig/pose";
import { BAKED, bodyMesh, bodyOf, HERD, play, skinned, span, triangles, view } from "./herd";

const KEYS = Object.keys(BEASTS) as BeastKey[], DETAILS: Detail[] = [0, 1, 2];
const kindOf = (key: BeastKey): CreatureKind => (key === "shorn" ? "sheep" : key);
const zoomOf = (key: keyof typeof ACTORS): number => ACTORS[key].fit?.zoom ?? 1;
const apart = (a: Quat, b: Quat): number => (2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) * 180) / Math.PI;

describe("the packed files", () => {
  it("stay small enough for a phone to fetch one look of them", () => {
    const kb = Object.fromEntries(readdirSync(HERD).map((f) => [f, statSync(new URL(f, HERD)).size / 1024]));
    expect(kb["herd-real.bin"] + kb["herd-paint-small.webp"] + kb["herd-lean-small.webp"]).toBeLessThan(5.2 * 1024);
    expect(kb["herd-toon.bin"]).toBeLessThan(1.7 * 1024); expect(kb["herd-voxel.bin"]).toBeLessThan(720);
    expect(Object.values(kb).reduce((a, b) => a + b, 0)).toBeLessThan(9 * 1024);
  });
  it.each(BAKED)("%s is sound in every look and level", (key) => {
    const bones = ACTORS[key].bones.length;
    for (const look of STYLES) for (const detail of DETAILS) {
      const m = bodyMesh(key, look, detail), at = `${look} ${detail}`;
      for (const d of [m.solid, ...(m.veil ? [m.veil] : [])] as MeshData[]) {
        const n = d.position.length / 3; let past = 0, loose = 0, short = 0;
        expect(n, at).toBeGreaterThan(3); expect(d.position.every(Number.isFinite), at).toBe(true);
        for (const i of d.index) if (i >= n) past++;
        for (let i = 0; i < n; i++) {
          for (let k = 0; k < (d.share ? 4 : 2); k++) if (d.bind[i * 4 + k] >= bones) loose++;
          // Shares that do not add up would shrink a body toward the ground.
          if (d.share && Math.abs(d.share[i * 4] + d.share[i * 4 + 1] + d.share[i * 4 + 2] + d.share[i * 4 + 3] - 255) > 2) short++;
        }
        expect([past, loose, short], at).toEqual([0, 0, 0]);
      }
    }
  });
  it.each(BAKED)("%s gets lighter with distance and stays inside the budget", (key) => {
    // The boss is 4.2 metres high and always alone, everybody else comes in herds.
    const most = key === "dimming" ? { pixel: [15000, 15000, 6000], voxel: [30000, 30000, 7000], toon: [18000, 7500, 2500], real: [37000, 12500, 4000] }
      : { pixel: [4200, 4200, 1700], voxel: [14000, 14000, 3600], toon: [9000, 4000, 3800], real: [21000, 6700, 2700] };
    for (const look of STYLES) {
      const n = DETAILS.map((d) => triangles(bodyMesh(key, look, d)));
      for (const d of DETAILS) expect(n[d], `${look} ${d}`).toBeLessThanOrEqual(most[look][d]);
      expect(n[2], `${look} far`).toBeLessThan(n[0] * (look === "pixel" ? 1 : 0.62));
    }
  });
});

describe("the size of an animal", () => {
  it.each(KEYS)("%s fills the box of the rules in every look", (key) => {
    const c = CREATURES[kindOf(key)], tall: number[] = [];
    for (const look of STYLES) {
      // As it stands at rest: horns, ears and a cocked tail may stand out of the box, a whole head may not.
      const b = span(skinned(bodyMesh(key, look, 0).solid, standing(key), zoomOf(key))), height = b.hi[1] - Math.max(0, b.lo[1]); tall.push(height);
      if (key === "fish") { expect(height).toBeGreaterThan(c.height * 0.7); expect(height).toBeLessThan(c.height * 1.6); tall.pop(); continue; }
      // The hen of the pixel look is a head taller than its box, as in the classics: its head alone is six texels.
      if (key === "chicken" && look === "pixel") { expect(height).toBeLessThan(1.01); tall.pop(); continue; }
      expect(height, `${look} height`).toBeGreaterThan(c.height * 0.72); expect(height, `${look} height`).toBeLessThan(c.height * (key === "horse" ? 1.55 : 1.4));
      expect(Math.abs(b.lo[1]), `${look} stands on the ground`).toBeLessThan(0.05);
    }
    expect(Math.max(...tall, 0.01) / Math.min(...tall, 9), "one size in all looks").toBeLessThan(1.3);
  });
  it("a cow is about 1.4 m high and 2 m long, in boxes and in life", () => {
    for (const look of ["pixel", "real"] as const) {
      const b = span(skinned(bodyMesh("cow", look, 0).solid, standing("cow"), zoomOf("cow"))), size = b.hi.map((v, k) => v - b.lo[k]);
      expect(size[1], look).toBeGreaterThan(1.25); expect(size[1], look).toBeLessThan(1.75); expect(size[2], look).toBeGreaterThan(1.6); expect(size[2], look).toBeLessThan(2.5);
    }
  });
});
/** Standing still, from memory that has had time to settle. */
function standing(key: BeastKey) { const body = bodyOf(key), a = view(kindOf(key), key === "shorn" ? { shorn: true } : {}); play(body, a, 1); return body.pose; }

describe("the boxes of the pixel look", () => {
  it.each(BAKED)("%s has texels of exactly a sixteenth of a metre", (key) => {
    // Sheets of flame and torn hems are flat. Places may be a tenth of a texel off, so that two faces never lie in one plane.
    for (const b of (ACTORS[key] as BeastModel).boxes.boxes) {
      for (const v of b.size) if (v > 0.05) expect(Math.abs(v * 2 - Math.round(v * 2)), `a side of ${v}`).toBeLessThan(1e-6);
      for (const v of b.at) expect(Math.abs(v * 2 - Math.round(v * 2)), `a place at ${v}`).toBeLessThan(0.401);
    }
    const d = bodyMesh(key, "pixel", 0).solid, k = 16 * zoomOf(key), b = span(d.position), whole = (ACTORS[key] as BeastModel).boxes.boxes, tall = Math.max(...whole.map((q) => q.at[1] + q.size[1])); if (key !== "dimming") expect(b.hi[1] * k).toBeCloseTo(tall, 3);
  });
  it.each(BAKED)("%s is built of few boxes", (key) => { expect((ACTORS[key] as BeastModel).boxes.boxes.length).toBeLessThanOrEqual(key === "dimming" ? 48 : 32); });
});

describe("walking", () => {
  const still: ActionId[] = ["idle", "eat", "rest", "hurt", "strike", "die"];
  // Hair that hangs may lie on the ground and dip into it: the tail, and the mane of a horse on its side.
  const HAIR = /^(box-)?tail|^nape/;
  it.each(KEYS.filter((k) => k !== "fish"))("%s keeps its feet out of the ground and on it, whatever it does", (key) => {
    const c = CREATURES[kindOf(key)];
    for (const look of ["pixel", "real"] as const) {
      const solid = bodyMesh(key, look, 1).solid, names = ACTORS[key].bones.map((b) => b.name), n = solid.position.length / 3, body: number[] = [];
      for (let i = 0; i < n; i++) { let best = 0; for (let k = 1; k < (solid.share ? 4 : 1); k++) if (solid.share![i * 4 + k] > solid.share![i * 4 + best]) best = k; if (!HAIR.test(names[solid.bind[i * 4 + best]])) body.push(i); }
      feet(key, look, c, (pose) => { const p = skinned(solid, pose, zoomOf(key)); let low = 9; for (const i of body) low = Math.min(low, p[i * 3 + 1]); return low; });
    }
  });
  function feet(key: BeastKey, look: string, c: { walk: number; run: number }, lowest: (pose: Parameters<typeof skinned>[1]) => number): void {
    for (const [action, speed] of [...still.map((a) => [a, 0] as const), ["walk", c.walk] as const, ["run", c.run] as const]) {
      const body = bodyOf(key), a = view(kindOf(key), { action, vz: -speed, shorn: key === "shorn" }); let deep = 0, high = 0;
      play(body, a, 1.6, (t, pose) => { if (t < 0.55 || Math.round(t * 60) % 7) return; const low = lowest(pose); deep = Math.min(deep, low); high = Math.max(high, low); });
      expect(deep, `${look} ${action} sinks`).toBeGreaterThan(-0.09); expect(high, `${look} ${action} floats`).toBeLessThan(action === "run" ? 0.4 : 0.14);
    }
  }
  it("never throws the legs about when the speed changes at once", () => {
    for (const key of ["horse", "cow", "wolf", "chicken"] as const) for (const fps of [144, 60, 30]) {
      const turning = (change: boolean): number => {
        const c = CREATURES[key], body = bodyOf(key), a = view(key, { action: "run", vz: -c.run }), names = ACTORS[key].bones.map((b) => b.name), own = names.findIndex((n) => n.startsWith("box-")); let was: Quat[] | null = null, most = 0;
        play(body, a, 6, (t, pose) => { const now = names.slice(0, own).map((_, b) => [...pose.global(b).q] as unknown as Quat); if (was && t > 0.5) most = Math.max(most, ...now.map((q, b) => apart(q, was![b]))); was = now; },
          (t) => { if (change) { const v = [c.run, c.walk, c.run * 0.6, c.walk * 0.5][Math.floor(t * 2.5) % 4]; a.vz = -v; a.action = v > c.walk ? "run" : "walk"; } }, fps);
        return most * fps;
      };
      // Degrees a second of the fastest joint, against a steady run.
      expect(turning(true), `${key} at ${fps}`).toBeLessThan(turning(false) * 1.75);
    }
  });
  it("carries the back softly at every pace, for there may be a rider on it", () => {
    for (const key of ["horse", "cow", "pig", "sheep", "wolf"] as const) for (const share of [0.3, 0.6, 0.8, 1]) {
      const body = bodyOf(key), v = CREATURES[key].run * share, a = view(key, { action: "run", vz: -v }), y: number[] = [];
      play(body, a, 3, (t, pose) => { if (t > 1.5) y.push(pose.global(0).p[1] * zoomOf(key)); });
      const step = Math.max(...y.slice(1).map((h, i) => Math.abs(h - y[i]))); expect(step, `${key} at ${v.toFixed(1)} m/s, metres a frame`).toBeLessThan(0.07); expect(Math.max(...y) - Math.min(...y)).toBeLessThan(0.18);
    }
  });
  it("a spider goes up a wall nose first, with its feet on the wall", () => {
    for (const look of STYLES) {
      const solid = bodyMesh("spider", look, 1).solid, zoom = zoomOf("spider"), body = bodyOf("spider"), a = view("spider", { action: "climb", vy: 3.4 }); play(body, a, 1);
      const b = span(skinned(solid, body.pose, zoom)); expect(b.hi[1] - b.lo[1], look).toBeGreaterThan(1.3); expect(b.hi[2], look).toBeGreaterThan(CREATURES.spider.half - 0.15); expect(b.hi[2], look).toBeLessThan(CREATURES.spider.half + 0.2); expect(b.lo[1], look).toBeGreaterThan(-0.5);
    }
  });
  it("takes more steps the faster it goes", () => { for (const key of KEYS) { const m = ACTORS[key], c = CREATURES[kindOf(key)]; expect(m.paces!(c.run), key).toBeGreaterThan(m.paces!(c.walk)); expect(m.paces!(c.walk), key).toBeGreaterThan(0); } });
});

it("a shorn sheep is a body of its own, and only a sheep can be shorn", () => {
  expect(bodyKey({ kind: "sheep", shorn: true })).toBe("shorn"); expect(bodyKey({ kind: "sheep" })).toBe("sheep"); expect(bodyKey({ kind: "cow", shorn: true })).toBe("cow");
  const wide = (key: "sheep" | "shorn") => { const b = span(bodyMesh(key, "real", 0).solid.position); return b.hi[0] - b.lo[0]; };
  expect(wide("shorn")).toBeLessThan(wide("sheep") * 0.9);
});
it("a tame wolf sits on its haunches with its head up", () => {
  const wolf = ACTORS.wolf, at = (action: ActionId) => { const body = bodyOf("wolf"), a = view("wolf", { action }); play(body, a, 1.5); const y = (n: string) => body.pose.global(wolf.bones.findIndex((b) => b.name === n)).p[1]; return { head: y("head"), tail: y("tail1") }; };
  const up = at("idle"), down = at("sit"); expect(down.tail).toBeLessThan(up.tail * 0.72); expect(down.head).toBeGreaterThan(up.head * 0.75);
});
it("the same view gives the same pose, and every action stays finite", () => {
  const actions: ActionId[] = ["idle", "walk", "run", "jump", "fall", "swim", "climb", "strike", "hurt", "eat", "rest", "sit", "die", "special"];
  for (const key of BODY_KEYS) for (const action of actions) for (const actionTime of [0, 0.25, 1.5]) {
    const a = view(key === "shorn" ? "sheep" : key, { action, actionTime }), model = ACTORS[key], [p, q] = [0, 1].map(() => { const pose = poseBody(newBody(model), model, beatOf(a)); return JSON.stringify([pose.rot, pose.off, pose.size]); });
    expect(p).toBe(q); expect(p.includes("null"), `${key} ${action} ${actionTime}`).toBe(false);
  }
});
