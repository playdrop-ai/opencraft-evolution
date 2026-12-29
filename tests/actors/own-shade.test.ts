/** The shadow of one's own body in first person: cast by the true body in the Real look alone, never on one's own hands, and never without somebody to throw it. */
import * as THREE from "three/webgpu";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActorView, FrameView, StyleId, Vec3 } from "../../src/contract";
import { HEADER } from "../../src/actors/draw/palette";
import { Forge } from "../../src/actors/mesh/forge";
import { makeMesh } from "../../src/actors/mesh/make";
import { Mover } from "../../src/actors/people/motion";
import { SetBack } from "../../src/actors/people/own-shade";
import { SHADOW_LAYER } from "../../src/render/types";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { skyOn } from "../render/real-sky";
import { serve, someone } from "./people-kit";
import { stage, view } from "./stage-kit";

vi.setConfig({ testTimeout: 60_000 });
beforeEach(() => { serve(); vi.spyOn(Forge.prototype, "build").mockImplementation(async (key) => makeMesh(key, "voxel", 2)); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

type Mesh = THREE.Mesh<THREE.InstancedBufferGeometry>;
type Stage = ReturnType<typeof stage>;
const SUN: Vec3 = { x: 0.35, y: 0.8, z: 0.49 };
const EYE = { x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0, fov: 72 };
/** Stands at the eye and looks the way it looks. */
const me = (more: Partial<ActorView> = {}): ActorView => someone(more.action ?? "idle", { id: 1, yaw: 0, ...more });
const eyes = (time: number, actors: ActorView[], more: Partial<FrameView> = {}): FrameView => view(time, actors, { sunDir: SUN, camera: EYE, held: actors.find((a) => a.id === 1)?.held ?? null, ...more } as Partial<FrameView>);
async function real(...others: StyleId[]): Promise<Stage> { const s = stage(); for (const id of ["real", ...others] as const) { s.add(id); await s.layer.people.ready(id); } return s; }

const drawn = (m: THREE.Object3D): m is Mesh => m.visible && ((m as Mesh).geometry as THREE.InstancedBufferGeometry | undefined)?.instanceCount! > 0;
const meshes = (s: Stage, id: StyleId = "real"): Mesh[] => s.roots.get(id)!.children.filter(drawn);
const parts = (s: Stage, id: StyleId = "real"): string[] => meshes(s, id).filter((m) => m.name.startsWith("people-")).map((m) => `${m.name.replace(`people-${id}-`, "")}:${m.geometry.instanceCount}`).sort();
const onlyCast = (m: THREE.Object3D): boolean => m.layers.mask === 1 << SHADOW_LAYER;
/** What casts of a person, and what they hold: seen by the sun alone. */
const casts = (s: Stage): Mesh[] => meshes(s).filter(onlyCast);
const thing = (m: Mesh): boolean => m.name === "actors-real";

const used = new WeakMap<object, Map<string, number[]>>();
/** The corners a mesh draws, each once. */
function list({ drawRange: { start, count }, index }: THREE.InstancedBufferGeometry): number[] {
  let of = used.get(index!.array); if (!of) used.set(index!.array, (of = new Map()));
  let all = of.get(`${start}+${count}`); if (!all) of.set(`${start}+${count}`, (all = [...new Set(index!.array.subarray(start, Math.min(index!.count, start + count)) as Uint32Array)]));
  return all;
}
/** Corners of the first copy as the graphics card puts them. */
function corners(s: Stage, mesh: Mesh): THREE.Vector3[] {
  const g = mesh.geometry, m = s.layer.palette.data, row = g.getAttribute("aBase").getX(0), p = g.getAttribute("position"), out: THREE.Vector3[] = [];
  const bones = g.getAttribute("bones")?.array, pull = g.getAttribute("pull")?.array, bind = g.getAttribute("bind")?.array;
  for (const v of list(g)) {
    const at = new THREE.Vector3(), x = p.getX(v), y = p.getY(v), z = p.getZ(v), k = v * 4;
    const add = (b: number, w: number): void => { if (!w) return; const o = (row + HEADER + b * 3) * 4; at.x += w * (m[o] * x + m[o + 1] * y + m[o + 2] * z + m[o + 3]); at.y += w * (m[o + 4] * x + m[o + 5] * y + m[o + 6] * z + m[o + 7]); at.z += w * (m[o + 8] * x + m[o + 9] * y + m[o + 10] * z + m[o + 11]); };
    if (bones) for (let n = 0; n < 4; n++) add(bones[k + n], pull![k + n] / 255); else { add(bind![k], 1 - bind![k + 2] / 255); add(bind![k + 1], bind![k + 2] / 255); }
    out.push(at);
  }
  return out;
}
/** The light as the maps have it, with the two directions across it. */
function lightOf(sun: Vec3): { l: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3 } {
  const back = new SetBack(); back.begin(sun, EYE); const l = back.light, right = new THREE.Vector3(0, 1, 0).cross(l).normalize();
  return { l, right, up: new THREE.Vector3().crossVectors(l, right) };
}

const CELL = 0.04, NEAR = 4;
/** Points before the eye that something of the body stands before, as seen from the sun: counted as the maps count, over a search of its width. */
function covered(points: THREE.Vector3[], body: THREE.Vector3[], { l, right, up }: ReturnType<typeof lightOf>): number {
  const key = (p: THREE.Vector3): number => Math.round(p.dot(right) / CELL) * 4096 + Math.round(p.dot(up) / CELL), raise = (to: Map<number, number>, k: number, z: number): void => { if (z > (to.get(k) ?? -Infinity)) to.set(k, z); };
  let wide = maps.get(body);
  if (!wide) {
    const top = new Map<number, number>(); maps.set(body, (wide = new Map()));
    for (const b of body) raise(top, key(b), b.dot(l));
    for (const [k, z] of top) for (let i = -NEAR; i <= NEAR; i++) for (let j = -NEAR; j <= NEAR; j++) raise(wide, k + i * 4096 + j, z);
  }
  const map = wide; return points.filter((p) => (map.get(key(p)) ?? -Infinity) > p.dot(l)).length;
}
/** Each body is only ever asked about under one light. */
const maps = new WeakMap<THREE.Vector3[], Map<number, number>>();
/** What shows of one's own hands and what they hold, in a wide window. */
function shown(s: Stage, camera: typeof EYE): THREE.Vector3[] {
  const half = Math.tan((camera.fov * Math.PI) / 360), inverse = new THREE.Quaternion().setFromEuler(new THREE.Euler(camera.pitch, camera.yaw, 0, "YXZ")).invert(), v = new THREE.Vector3();
  return meshes(s).filter((m) => m.name.endsWith("-arm") || (thing(m) && !onlyCast(m))).flatMap((m) => corners(s, m))
    .filter((p) => { v.set(p.x - camera.x, p.y - camera.y, p.z - camera.z).applyQuaternion(inverse); return v.z < 0 && Math.abs(v.y) < -v.z * half && Math.abs(v.x) < -v.z * half * 16 / 9; });
}

describe("the shadow of one's own body", () => {
  it("is cast in the Real look alone, by one coarse body that no eye sees, and nothing else changes", async () => {
    const s = await real("pixel", "voxel", "toon"), worn = ["iron_helmet", "iron_chestplate", null, null] as ActorView["worn"];
    s.layer.update("real", eyes(1, [me({ worn })]));
    expect(parts(s)).toEqual(["player-arm:1", "player-mailArm:1", "player-shade:1"]);
    expect(casts(s).map((m) => [m.name, m.castShadow])).toEqual([["people-real-player-shade", true]]);
    expect(s.layer.people.stats).toMatchObject({ near: 0, far: 0 }); expect(s.layer.stats).toEqual({ actors: 0, items: 0 });
    for (const id of ["pixel", "voxel", "toon"] as const) { s.layer.update(id, eyes(1 + id.length, [me()])); expect(parts(s, id), id).toEqual(["player-arm:1"]); }
    s.layer.dispose();
  });
  it("follows the light of the Real look at every hour", () => {
    const sky = skyOn(buildNoiseTexture());
    for (const sun of [SUN, { x: 0.94, y: 0.05, z: 0.34 }, { x: 0, y: 0.94, z: 0.34 }, { x: -0.7, y: 0.6, z: 0.38 }]) {
      sky.update({ time: 1, dt: 1 / 60, dayPhase: 0.2, sunDir: sun, daylight: 1, hush: 0, camera: EYE } as unknown as FrameView);
      expect(lightOf(sun).l.distanceTo(sky.lightVector)).toBeLessThan(1e-6);
    }
  });
  it("has the outline of the body that friends see, to the point, and stands on its feet", async () => {
    const s = await real(); let moved = 0;
    for (const [n, sun] of [SUN, { x: -0.3, y: 0.12, z: 0.94 }, { x: 0.2, y: 0.95, z: -0.2 }].entries()) for (const a of [me({ action: "walk", vz: -4 }), me({ action: "dig", held: "iron_pickaxe" })]) {
      const { l, right, up } = lightOf(sun), t = 1 + n;
      // The same body from behind: a second stage would step another clock, so the same mover is asked twice without letting time pass.
      s.layer.update("real", eyes(t, [a], { sunDir: sun, dt: 0 })); const cast = corners(s, casts(s).find((m) => !thing(m))!);
      s.layer.update("real", eyes(t + 0.01, [a], { sunDir: sun, dt: 0, firstPerson: false })); const seen = corners(s, meshes(s).find((m) => m.name.endsWith("-shade"))!);
      expect(cast.length).toBe(seen.length);
      cast.forEach((c, i) => {
        const d = c.clone().sub(seen[i]);
        if (Math.abs(d.dot(right)) > 2e-3 || Math.abs(d.dot(up)) > 2e-3) throw Error(`the outline moved by ${d.dot(right)} and ${d.dot(up)}`);
        if (d.dot(l) > 1e-3) throw Error("set toward the light");
        // What touches the ground touches it still, or the shadow would hang in the air beside the feet; and nothing sinks in, where it would cast none.
        if (seen[i].y < 0.35 && d.length() > 2e-3) throw Error(`a foot at ${seen[i].y} moved by ${d.length()}`);
        if (d.length() > 2e-3 && c.y < 0.3) throw Error(`sunk to ${c.y}`);
        moved = Math.max(moved, d.length());
      });
    }
    expect(moved).toBeGreaterThan(0.2);
    s.layer.dispose();
  });
  it("never lies on one's own hands or what they hold, whatever one does and wherever the sun stands", async () => {
    const s = await real();
    const acts: Partial<ActorView>[] = [{}, { held: "iron_pickaxe" }, { held: "torch", offhand: "shield" }, { held: "oak_planks", action: "walk", vz: -4 }, ...[0.05, 0.15, 0.25].map((actionTime) => ({ held: "iron_pickaxe", action: "dig" as const, actionTime })),
      { held: "iron_sword", action: "strike", actionTime: 0.12 }, { held: "iron_sword", offhand: "shield", action: "block" }, { held: "bow", action: "shoot", draw: 1 }, { action: "glide", y: 0 }];
    const suns: Vec3[] = [{ x: 0, y: 0.5, z: 0.86 }, { x: 0, y: 0.98, z: 0.1 }, { x: 0.9, y: 0.3, z: 0.3 }, { x: 0, y: 0.1, z: -0.99 }];
    let t = 1, shaded = 0, looks = 0;
    for (const act of acts) {
      const a = me(act); s.layer.update("real", eyes((t += 1), [a])); await new Promise((r) => setTimeout(r, 0));
      for (const sun of suns) for (const pitch of [-1.4, -0.5, 0.4]) {
        const camera = { ...EYE, pitch }, light = lightOf(sun);
        s.layer.update("real", eyes((t += 0.1), [a], { sunDir: sun, camera }));
        const before = shown(s, camera), cast = casts(s), held = cast.filter(thing).length;
        expect(held, `${JSON.stringify(act)} holds`).toBe(act.action === "glide" ? 1 : act.action === "shoot" ? 1 : (act.held ? 1 : 0) + (act.offhand ? 1 : 0));
        expect(covered(before, cast.flatMap((m) => corners(s, m)), light), `${JSON.stringify(act)}, sun ${JSON.stringify(sun)}, pitch ${pitch}`).toBe(0);
        looks += before.length;
        // The same body as it stands would shade them.
        s.layer.update("real", eyes((t += 0.1), [a], { sunDir: sun, camera, firstPerson: false }));
        shaded += covered(before, meshes(s).filter((m) => m.name.endsWith("-shade")).flatMap((m) => corners(s, m)), light);
      }
    }
    expect(looks).toBeGreaterThan(10_000); expect(shaded).toBeGreaterThan(looks * 0.1);
    s.layer.dispose();
  });
  it("stays off the hands while the map is two frames old, however fast one runs, flies, falls or turns", async () => {
    const s = await real(), DT = 1 / 60, LOW: Vec3 = { x: 0, y: 0.1, z: 0.99 }, HIGH: Vec3 = { x: 0, y: 0.94, z: 0.34 }; let t = 1;
    const ways: [string, Vec3, Partial<ActorView>, { vy?: number; vz?: number; turn?: number }][] = [
      ["runs from a low sun", LOW, { action: "run" }, { vz: -5.6 }], ["flies from a low sun", LOW, { action: "idle" }, { vz: -21 }],
      ["falls under a high one", HIGH, { action: "fall" }, { vy: -18 }], ["turns from a low one", LOW, { action: "idle" }, { turn: 6 }],
    ];
    for (const [name, sun, act, { vy = 0, vz = 0, turn = 0 }] of ways) for (const held of [null, "iron_pickaxe"]) {
      const light = lightOf(sun), old: THREE.Vector3[][] = [], from = turn ? Math.PI * 0.5 : 0; let seen = 0;
      // On a straight way one frame is like the next. A turn is followed through.
      for (let n = 0; n < (turn ? 24 : 9); n++) {
        const y = 40 + vy * n * DT, z = vz * n * DT, yaw = from - turn * n * DT, camera = { ...EYE, y: y + 1.62, z, yaw };
        s.layer.update("real", eyes((t += DT), [me({ ...act, held, y, z, yaw, vy, vz })], { sunDir: sun, camera })); if (!n) await new Promise((r) => setTimeout(r, 0));
        const points = shown(s, camera); if (n > 2) { seen += points.length; for (const [k, body] of old.entries()) expect(covered(points, body, light), `${name} with ${held}, frame ${n}, a map of ${old.length - k} frames ago`).toBe(0); }
        old.push(casts(s).flatMap((m) => corners(s, m))); if (old.length > 2) old.shift();
      }
      expect(seen).toBeGreaterThan(1000); t += 10;
    }
    s.layer.dispose();
  });
  it("steps one mover once a frame, through a wipe and when the view moves behind the body", async () => {
    const s = await real("toon"), step = vi.spyOn(Mover.prototype, "step"), a = me({ action: "walk", vz: -4 });
    const steps = (): [Mover, number][] => step.mock.calls.map(([, dt], i) => [step.mock.contexts[i] as Mover, dt]);
    s.layer.update("real", eyes(1, [a])); expect(steps()).toHaveLength(1); const [[mover]] = steps();
    step.mockClear(); s.layer.update("real", eyes(1.02, [a])); expect(steps()).toEqual([[mover, 1 / 60]]);
    // Either look may come first in a wipe. The new one has no body of ours to cast.
    for (const order of [["real", "toon"], ["toon", "real"]] as const) {
      step.mockClear(); const frame = eyes(order[0] === "real" ? 1.04 : 1.06, [a]); for (const id of order) s.layer.update(id, frame);
      expect(steps(), order[0]).toEqual([[mover, 1 / 60]]); expect(parts(s, "real")).toEqual(["player-arm:1", "player-shade:1"]); expect(parts(s, "toon")).toEqual(["player-arm:1"]);
    }
    // The step goes on, and nothing is smeared: the body that comes to be seen has no frame before this one.
    const skin = vi.spyOn(s.layer.palette, "skin"); step.mockClear(); let ready: boolean | null = null;
    skin.mockImplementationOnce((_at, _bones, last) => { ready = last.ready; });
    s.layer.update("real", eyes(1.08, [a], { firstPerson: false })); expect(steps()).toEqual([[mover, 1 / 60]]); expect(ready).toBe(false);
    expect(parts(s)).toEqual(["player-near:1", "player-shade:1"]); expect(casts(s).filter(thing)).toEqual([]);
    s.layer.dispose();
  });
  it("is thrown by nobody who is not there: from afar, fallen, gone, in the dark, or in a tier without shadows", async () => {
    const s = await real(), own = (): number => casts(s).length, friend = someone("idle", { id: 2, z: -4 }); let t = 1;
    const frame = (actors: ActorView[], more: Partial<FrameView> = {}): number => { s.layer.update("real", eyes((t += 1 / 60), actors, more)); return own(); };
    expect(frame([me()])).toBe(1);
    // The view on its way down to the eyes when a world opens, and one that has left them.
    for (const off of [{ y: 7 }, { y: 4 }, { x: 0.8 }, { z: 1.2 }, { y: -0.5 }]) expect(frame([me()], { camera: { ...EYE, ...off } }), JSON.stringify(off)).toBe(0);
    expect(frame([me({ action: "die" })])).toBe(0); expect(frame([])).toBe(0);
    // A friend keeps their own.
    expect(frame([friend])).toBe(1); expect(frame([me(), friend])).toBe(1); expect(parts(s)).toContain("player-shade:2");
    expect(frame([me({ held: "iron_pickaxe" })])).toBe(1); await new Promise((r) => setTimeout(r, 0)); expect(frame([me({ held: "iron_pickaxe" })])).toBe(2); expect(frame([me()])).toBe(1);
    const ctx = (s.layer as unknown as { ctx: { lightAt: unknown; quality: { shadowDistance: number } } }).ctx, { lightAt } = ctx;
    ctx.lightAt = (_x: number, _y: number, _z: number, out: THREE.Vector4) => out.set(0, 0, 0, 0); expect(frame([me()])).toBe(0); ctx.lightAt = lightAt; (s.layer as unknown as { light: THREE.Vector4 }).light.set(1, 0, 0, 0); expect(frame([me()])).toBe(1);
    const { shadowDistance } = ctx.quality; ctx.quality.shadowDistance = 0; expect(frame([me()])).toBe(0); ctx.quality.shadowDistance = shadowDistance; expect(frame([me()])).toBe(1);
    s.layer.dispose();
  });
  it("sits in the saddle where the body that friends see sits", async () => {
    const s = await real(), horse = { ...someone("walk", { id: 9, vz: -3 }), kind: "horse", yaw: 0, y: 0, rider: 1 } as ActorView, rider = me({ action: "ride", y: 0.9 }), camera = { ...EYE, y: 2.52 };
    const shade = vi.spyOn(s.layer.people, "shade"), add = vi.spyOn(s.layer.people, "add");
    s.layer.update("real", eyes(1, [rider, horse], { camera })); s.layer.update("real", eyes(1.001, [rider, horse], { camera, firstPerson: false, dt: 0 }));
    const [, , , , cast] = shade.mock.calls[0], [, , , , seen] = add.mock.calls[0];
    expect(cast.seat).toBeDefined(); for (const k of ["x", "y", "z", "yaw"] as const) expect(cast.seat![k]).toBeCloseTo(seen!.seat![k], 1);
    s.layer.dispose();
  });
});
