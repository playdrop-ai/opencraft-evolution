import * as THREE from "three/webgpu";
import { expect, it } from "vitest";
import { Mover } from "../../src/actors/people/motion";
import { modelFor, moves, someone } from "./people-kit";

const kit = moves(), { J } = kit.module;

it.each([4.317, 5.6])("holds both soles on the same ground throughout support at %s m/s", async (speed) => {
  const phases: number[] = [];
  for (const body of ["player", "second"] as const) for (const level of [3, 4, 5]) {
    const model = await modelFor(body, level), mover = new Mover(kit, model, null, 1);
    const rest = model.skeleton.restPos, fk = mover.fk, action = speed > 5 ? "run" : "walk";
    const last = new Map<number, number>(), counts = new Map<number, number>();
    let wrist = 0, highest = 0, clearance = 0, slide = 0, swing = 0;
    for (let i = 0; i < 160; i++) {
      const z = i * speed / 60;
      mover.step(someone(action, { actionTime: i / 60, held: "iron_pickaxe", stride: z, z, vz: speed }), 1 / 60);
      if (i < 60) continue;
      const phase = mover.animator.stridePhase;
      for (const foot of [J.footL, J.footR]) {
        const stance = Math.abs(phase - (foot === J.footL ? .145 : .645)) < .056, shoe = fk.pos[foot]!;
        const height = shoe.y + mover.lift - rest[foot]!.y;
        // Measure the whole recovery, including the moment the heel passes the hip.
        swing = Math.max(swing, Math.abs(fk.pos[foot - 1]!.x - fk.pos[foot - 2]!.x));
        highest = Math.max(highest, height);
        if (!stance) { last.delete(foot); continue; }
        const world = z + shoe.z;
        if (last.has(foot)) slide = Math.max(slide, Math.abs(world - last.get(foot)!));
        else last.set(foot, world);
        clearance = Math.max(clearance, Math.abs(height));
        counts.set(foot, (counts.get(foot) ?? 0) + 1);
      }
      const fist = new THREE.Vector3(-1, 0, 0).applyQuaternion(fk.rot[J.handR]!);
      const forearm = fk.pos[J.handR]!.clone().sub(fk.pos[J.forearmR]!);
      wrist = Math.max(wrist, forearm.angleTo(fist));
    }
    for (const foot of [J.footL, J.footR]) expect(counts.get(foot)).toBeGreaterThan(5);
    expect(phaseSpread(mover.animator.stridePhase, phases)).toBeLessThan(.025);
    expect(wrist * 180 / Math.PI).toBeLessThan(35);
    expect(clearance).toBeLessThan(.018);
    expect(slide).toBeLessThan(.015);
    expect(highest).toBeGreaterThan(.19);
    expect(swing).toBeLessThan(.105);
  }
});

function phaseSpread(phase: number, previous: number[]): number {
  previous.push(phase);
  const delta = Math.abs(phase - previous[0]);
  return Math.min(delta, 1 - delta);
}
