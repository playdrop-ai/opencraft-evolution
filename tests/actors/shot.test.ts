/** What somebody shoots with points at the mark: the line from the hand at the string to the hand at the bow. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { LEVEL } from "../../src/actors/people/cast";
import { Mover } from "../../src/actors/people/motion";
import { modelFor, moves, someone } from "./people-kit";

const DEG = 180 / Math.PI;

describe("a shot from the bow", () => {
  it.each([0, 0.5, -0.4])("points at the mark while the string is held, at a pitch of %f, in every look", async (pitch) => {
    const kit = moves(), { J } = kit.module;
    for (const level of new Set(Object.values(LEVEL))) {
      const mover = new Mover(kit, await modelFor("player", level), null, 3), a = someone("shoot", { held: "bow", pitch, draw: 1 });
      for (let i = 0; i < 60; i++) { a.actionTime = i / 60; mover.step(a, 1 / 60); }
      const line = mover.fk.pos[J.handL]!.clone().sub(mover.fk.pos[J.handR]!).normalize();
      // Models look along +Z.
      expect(line.angleTo(new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch))) * DEG, `level ${level}`).toBeLessThan(25);
    }
  });
});
