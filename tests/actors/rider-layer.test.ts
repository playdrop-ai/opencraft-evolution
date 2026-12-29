/** A rider all the way through the layer of the actors: what `rider.test.ts` asks of the pose has to arrive in the game as well. */
import * as THREE from "three/webgpu";
import { uniform } from "three/tsl";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActorView, FrameView, StyleId } from "../../src/contract";
import { ActorLayer } from "../../src/actors/draw/layer";
import type { Stand as HorseStand } from "../../src/actors/draw/stage";
import { Forge } from "../../src/actors/mesh/forge";
import { ACTORS } from "../../src/actors/models";
import type { Mover } from "../../src/actors/people/motion";
import { worldOf, type Stand } from "../../src/actors/people/skin";
import { view } from "./herd";
import { serve } from "./people-kit";

const horse = ACTORS.horse, SADDLE = horse.seat!.at[1] * horse.fit!.zoom;
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

interface Seen { t: number; mover: Mover; stand: Stand; mount: HorseStand }
/** A race of some seconds on this horse, 60 frames a second. */
async function race(look: StyleId, id: number, seconds: number, seen: (s: Seen) => void): Promise<void> {
  serve(); vi.spyOn(Forge.prototype, "build").mockImplementation(() => new Promise(() => {}));
  const layer = new ActorLayer({ worker: false }), context = { nodes: { time: uniform(0) } as never, lightAt: (_x: number, _y: number, _z: number, out?: THREE.Vector4) => out ?? new THREE.Vector4(1, 0, 0, 0), quality: { tier: "high" as const, mobile: false, viewDistance: 96, shadowDistance: 36 } };
  layer.attach({ id: look, objectMaterial: () => new THREE.MeshBasicNodeMaterial() }, new THREE.Group(), context);
  const how = vi.spyOn(layer.people, "add"), mounts = (layer as unknown as { bodies: Map<number, { stand: HorseStand }> }).bodies;
  const c = view("horse", { id, action: "run", y: 20, rider: 1 } as Partial<ActorView>), a = view("maker", { id: 1, action: "ride" });
  const frame = (t: number): Seen | null => {
    const speed = Math.min(9.5, 5 * Math.max(0, t)); c.vz = -speed; c.z -= speed / 60; c.stride += speed / 60; c.actionTime += 1 / 60; a.actionTime += 1 / 60;
    Object.assign(a, { x: c.x, y: c.y + SADDLE, z: c.z, yaw: c.yaw, vx: c.vx, vz: c.vz }); how.mockClear();
    layer.update(look, { time: 9 + t, dt: 1 / 60, dayPhase: 0.25, daylight: 1, hush: 0, camera: { x: a.x, y: 22, z: a.z + 6, yaw: 0, pitch: 0, fov: 70 }, actors: [a, c], drops: [], held: null, firstPerson: false } as unknown as FrameView);
    const hands = how.mock.results[0]?.value as { mover: Mover; stand: Stand } | null | undefined; return hands ? { t, mover: hands.mover, stand: hands.stand, mount: mounts.get(id)!.stand } : null;
  };
  // Bodies come from their files a little later than the first frame.
  for (let i = -300; i < 0 && !frame(i / 60); i++) await new Promise((r) => setTimeout(r, 5));
  for (let i = 0; i < seconds * 60; i++) { const s = frame(i / 60); expect(s, `nobody there at ${i}`).not.toBeNull(); seen(s!); }
  layer.dispose();
}

describe("a rider in the layer", () => {
  it.each([["real", 7], ["real", 12], ["toon", 8]] as const)("in %s folds and rises with the steps of horse %i as it is drawn", async (look, id) => {
    const nose: number[] = [], torso: number[] = [], hips: number[] = [], back: number[] = [];
    await race(look, id, 5, ({ t, mover, stand, mount }) => {
      if (t < 3) return;
      const { J } = mover.moves.module, a = worldOf(mover, stand, J.hips, new THREE.Vector3(), new THREE.Vector3()), b = worldOf(mover, stand, J.neck, new THREE.Vector3(), new THREE.Vector3()), [x, , , w] = mount.pose.global(horse.seat!.bone).q;
      nose.push(-2 * Math.atan2(x, w)); torso.push(Math.atan2(a.z - b.z, b.y - a.y) * 180 / Math.PI); hips.push(a.y); back.push(stand.y);
    });
    const mean = (n: number[]): number => n.reduce((p, v) => p + v, 0) / n.length, spread = (n: number[]): number => Math.max(...n) - Math.min(...n), a = mean(nose), b = mean(torso);
    expect(b).toBeGreaterThan(19); expect(b).toBeLessThan(34); expect(spread(torso)).toBeGreaterThan(3); expect(spread(hips)).toBeLessThan(spread(back) * 0.75);
    expect(nose.reduce((n, v, i) => n + (v - a) * (torso[i] - b), 0) / Math.sqrt(nose.reduce((n, v) => n + (v - a) ** 2, 0) * torso.reduce((n, v) => n + (v - b) ** 2, 0))).toBeGreaterThan(0.6);
  });
});
