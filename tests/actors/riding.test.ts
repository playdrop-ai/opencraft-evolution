/** Riding as it is seen: a rider who stays in the saddle, and a way up and down without a jump. */
import * as THREE from "three/webgpu";
import { uniform } from "three/tsl";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActionId, ActorView, FrameView } from "../../src/contract";
import { CameraRig } from "../../src/app/camera";
import { ActorLayer } from "../../src/actors/draw/layer";
import { mounts } from "../../src/actors/draw/saddle";
import { modelOf, type Stand } from "../../src/actors/draw/stage";
import { Forge } from "../../src/actors/mesh/forge";
import { ACTORS } from "../../src/actors/models";
import { rotQ } from "../../src/actors/rig/pose";
import type { V3 } from "../../src/actors/sculpt/prims";
import { serve } from "./people-kit";
import { view as still } from "./herd";

const horse = ACTORS.horse, SADDLE = horse.seat!.at[1] * horse.fit!.zoom, HIPS = 0.85;
const view = (kind: ActorView["kind"], more: Partial<ActorView> = {}): ActorView => still(kind, { y: 20, ...more });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** What the layer decides for one frame: where the hips of the rider are, and how the horse stands. */
interface Seen { hips: V3; horse: Stand }
/** A maker walks up, climbs on, is carried round a bend and gets off, all as the simulation would show it: from one tick to the next. */
function outing(fps: number, seen: (i: number, s: Seen, rides: boolean) => void): void {
  serve(); vi.spyOn(Forge.prototype, "build").mockImplementation(() => new Promise(() => {}));
  const layer = new ActorLayer({ worker: false }), context = { nodes: { time: uniform(0) } as never, lightAt: (_x: number, _y: number, _z: number, out?: THREE.Vector4) => out ?? new THREE.Vector4(1, 0, 0, 0), quality: { tier: "high" as const, mobile: false, viewDistance: 96, shadowDistance: 36 } };
  layer.attach({ id: "pixel", objectMaterial: () => new THREE.MeshBasicNodeMaterial() }, new THREE.Group(), context);
  const how = vi.spyOn(layer.people, "add"), stands = (layer as unknown as { bodies: Map<number, { stand: Stand }> }).bodies;
  const a = view("maker"), c = view("horse", { x: 2.6, y: 20 });
  for (let i = 0; i < fps * 5; i++) {
    const t = i / fps, rides = t >= 1 && t < 4;
    const act = (o: ActorView, to: ActionId) => { if (o.action !== to) { o.action = to; o.actionTime = 0; } else o.actionTime += 1 / fps; };
    if (rides) {
      const u = t - 1, speed = Math.min(9, 12 * u);
      c.rider = a.id; c.yaw = -0.6 * u; c.vx = -Math.sin(c.yaw) * speed; c.vz = -Math.cos(c.yaw) * speed; c.x += c.vx / fps; c.z += c.vz / fps;
      Object.assign(a, { x: c.x, y: c.y + SADDLE, z: c.z, vx: c.vx, vy: 0, vz: c.vz, yaw: c.yaw - 0.4 }); act(a, "ride"); act(c, "run");
    } else if (t >= 4) { delete c.rider; const slow = Math.exp(-(t - 4) * 6); if (a.action !== "fall") a.vy = 0; a.vy -= 20 / fps; a.y = Math.max(20, a.y + a.vy / fps); a.x += (a.vx * slow) / fps; a.z += (a.vz * slow) / fps; act(a, "fall"); act(c, "idle"); c.x += (c.vx * slow) / fps; c.z += (c.vz * slow) / fps; }
    else { act(a, "idle"); act(c, "idle"); }
    how.mockClear();
    layer.update("pixel", { time: t, dt: 1 / fps, dayPhase: 0.25, daylight: 1, hush: 0, camera: { x: a.x, y: 22, z: a.z + 6, yaw: 0, pitch: 0, fov: 70 }, actors: [a, c], drops: [], held: null, firstPerson: false } as unknown as FrameView);
    const { seat, off } = how.mock.calls[0][4]!; expect(seat !== undefined, `at ${t.toFixed(2)} s`).toBe(rides);
    const o = off ?? { x: 0, y: 0, z: 0 }, at = seat ?? { x: a.x, y: a.y + HIPS, z: a.z };
    seen(i, { hips: [at.x + o.x, at.y + o.y, at.z + o.z], horse: stands.get(c.id)!.stand }, rides);
  }
  layer.dispose();
}
describe("a ride", () => {
  const back = (s: Stand): V3 => { const { bone, at } = horse.seat!, { q, p } = s.pose.global(bone), rest = horse.bones[bone].at, o = rotQ(q, [at[0] - rest[0], at[1] - rest[1], at[2] - rest[2]]), w = rotQ(s.at.spin, [p[0] + o[0], p[1] + o[1], p[2] + o[2]]); return [0, 1, 2].map((k) => s.at.place[k] + w[k] * s.at.zoom) as unknown as V3; };
  it("begins and ends without a jump, for the rider and for the mount", () => {
    let was: V3[] | null = null, way: V3[] = [], most = 0;
    outing(60, (_, s) => {
      const now = [s.hips, s.horse.at.place];
      const step = was ? now.map((p, i): V3 => [p[0] - was![i][0], p[1] - was![i][1], p[2] - was![i][2]]) : [];
      // What counts is a change of pace from one frame to the next: a gallop is fast, but it is smooth.
      if (way.length) step.forEach((v, i) => { const d = Math.hypot(v[0] - way[i][0], v[1] - way[i][1], v[2] - way[i][2]); most = Math.max(most, d); });
      way = step; was = now;
    });
    // Set down without a slide, it would be a block and a half.
    expect(most).toBeLessThan(0.14);
  });
  it("keeps the rider on the back in a gallop", () => {
    outing(60, (i, s, rides) => {
      if (!rides || i < 60 * 1.6) return;
      const b = back(s.horse); expect(Math.hypot(b[0] - s.hips[0], b[2] - s.hips[2])).toBeLessThan(0.16); expect(Math.abs(b[1] - s.hips[1])).toBeLessThan(0.12);
    });
  });
  it("does not take a maker beside a mount for its rider", () => {
    const c = view("horse");
    // The rules name the rider: whoever else is near stays where they are.
    expect(mounts([view("maker", { x: 1, action: "ride" }), view("maker", { id: 2 }), view("horse", { rider: 2 })], modelOf, new Map())).toEqual(new Map([[2, 7]]));
    expect(mounts([view("maker", { x: 3, action: "rest" }), c], modelOf, new Map()).size).toBe(0);
    expect(mounts([view("maker", { y: 20 + SADDLE, action: "idle" }), c], modelOf, new Map()).size).toBe(0);
  });
  it("carries the eye along, and stays out of it for those who want less movement", () => {
    for (const calm of [false, true]) {
      const rig = new CameraRig(), world = { get: () => 0 }; rig.calm = calm;
      let was = NaN, most = 0;
      for (let i = 0; i < 120; i++) { const y = i < 30 ? 1.6 : 3.1, s = rig.play({ eye: { x: 0, y, z: 0 }, actors: [view("maker")] } as never, { yaw: 0, pitch: 0 }, 70, 1 / 60, world, i >= 30); if (i) most = Math.max(most, Math.abs(s.y - was)); was = s.y; }
      expect(was).toBeCloseTo(3.1); if (calm) expect(most).toBeCloseTo(1.5); else expect(most).toBeLessThan(0.09);
    }
  });
});
