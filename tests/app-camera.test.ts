import { describe, expect, it } from "vitest";
import { CameraRig } from "../src/app/camera";
import { BLOCK } from "../src/content/blocks";
import { through } from "../src/input/finger";
import type { SimView } from "../src/sim";
import { projectAim } from "../src/ui/from-sim";
import { readSettings } from "../src/ui/model";

const eye = { x: 0.5, y: 1.62, z: 0.5, yaw: 0, pitch: 0 };
const view = { eye, actors: [] } as unknown as SimView;
const open = { get: () => 0 };
describe("camera preference and over-the-shoulder play", () => {
  it("defaults old and malformed settings to first person and accepts an explicit choice", () => {
    expect(new CameraRig().firstPerson).toBe(true);
    for (const v of [null, {}, { thirdPerson: "false" }]) expect(readSettings(v).thirdPerson).toBe(false);
    expect(readSettings({ thirdPerson: true }).thirdPerson).toBe(true);
  });

  it("preserves the exact hit point across zoom, aspect, pitch, yaw and reach", () => {
    const rig = new CameraRig();
    rig.toggle(); rig.calm = true;
    for (const yaw of [-1.5, 0, 2]) for (const pitch of [-1.4, 0, 0.9]) for (const distance of [0.5, 3, 8]) {
      const shot = rig.play(view, { yaw, pitch }, 90, 1 / 60, open);
      for (const aspect of [0.55, 1, 2.1]) for (const fov of [55, 72, 95]) {
        const camera = { ...shot, fov }, p = projectAim(eye, camera, aspect, distance);
        const [x, y, z] = through(camera, aspect, p.x, p.y);
        const [a, b, c] = through(camera, aspect, 0, 0);
        const dx = eye.x + a * distance - camera.x, dy = eye.y + b * distance - camera.y, dz = eye.z + c * distance - camera.z;
        const length = Math.hypot(dx, dy, dz);
        expect((x * dx + y * dy + z * dz) / length).toBeCloseTo(1, 8);
      }
    }
  });

  it("keeps the camera clear of walls without losing the selected view", () => {
    const rig = new CameraRig();
    rig.setBehind(true);
    for (let i = 0; i < 60; i++) rig.play(view, eye, 72, 1 / 60, open);
    expect(rig.atEyes).toBe(false);
    const against = { get: (_x: number, _y: number, z: number) => z >= 1 ? BLOCK.stone : 0 };
    expect(rig.play(view, eye, 72, 1 / 60, against)).toMatchObject(eye);
    expect(rig.atEyes).toBe(true); expect(rig.firstPerson).toBe(false);
    const corner = { get: (x: number, _y: number, z: number) => x >= 1 && z >= 3 ? BLOCK.stone : 0 };
    for (let i = 0; i < 60; i++) rig.play(view, eye, 72, 1 / 60, corner);
    const near = rig.play(view, eye, 72, 1 / 60, corner);
    expect(rig.atEyes).toBe(false);
    expect(near.z).toBeLessThan(2.85);
    rig.setBehind(false);
    expect(rig.play(view, eye, 72, 1 / 60, open)).toMatchObject(eye);
    expect(rig.atEyes).toBe(true);
  });
});
