/** The hands, wood, string and arrow must agree in camera space through the draw. */
import * as THREE from "three/webgpu";
import { expect, it } from "vitest";
import { itemModel } from "../../src/actors/items";
import { BOW_BONES, NOCKS, STRING_AT } from "../../src/actors/items/tools";
import { drawBow, idleItem, placeIn } from "../../src/actors/people/hold";
import { HandFeel } from "../../src/actors/draw/stage";
import { OwnArms } from "../../src/actors/people/own";
import { armOf, EYE } from "./arms-kit";
import { modelFor, moves, someone } from "./people-kit";

function point(m: Float32Array, bone: number, [x, y, z]: readonly number[]): THREE.Vector3 {
  const row = (i: number) => m[i] * x + m[i + 1] * y + m[i + 2] * z + m[i + 3];
  const i = bone * 12;
  return new THREE.Vector3(row(i), row(i + 4), row(i + 8));
}

it.each([16 / 9, 412 / 876])("keeps the string on both tips and the arrow in the fingers at aspect %f", async (aspect) => {
  let length = 0, tipDepth = 0;
  for (const draw of [0.035, 0.14, 0.38, 0.69, 1]) {
    // A held shot repeats its action clock. Resetting it must not pull the arrow back.
    const act = someone("shoot", { actionTime: 0, draw });
    const { hands } = await armOf("bow", { act, aspect, small: aspect < 1 });
    const bow = placeIn(hands.L!, itemModel("bow"), "L");
    const pose = drawBow(bow, hands.R);
    const m = new Float32Array(pose.n * 12);
    pose.write(m, 0, bow.place, bow.spin, bow.zoom);
    const notch = [0, 0, STRING_AT], nock = point(m, 2, notch);
    const distance = nock.distanceTo(new THREE.Vector3(...bow.place)) / bow.zoom;
    expect(distance).toBeGreaterThan(length);
    length = distance;
    expect(nock.distanceTo(hands.R!.place) / hands.R!.zoom).toBeLessThan(0.02);
    for (const [i, end] of NOCKS.entries()) {
      expect(point(m, 3 + i, notch).distanceTo(nock)).toBeLessThan(1e-6);
      expect(point(m, 3 + i, end).distanceTo(point(m, 5 + i, end))).toBeLessThan(1e-6);
    }
    const depth = pose.global(3).p[2];
    expect(depth).toBeLessThan(tipDepth);
    tipDepth = depth;
    if (draw === 1) {
      // Project the actual shaft. Its line should pass by the sight, with the tip still below it.
      const screen = (v: THREE.Vector3) => new THREE.Vector2(v.x / -v.z, v.y / -v.z);
      const tip = screen(point(m, 2, [0, 0, STRING_AT + 0.745]));
      const line = screen(nock).sub(tip).normalize();
      expect(tip.y).toBeLessThan(0);
      expect(Math.abs(line.cross(tip))).toBeLessThan(0.024);
      expect(Math.abs(screen(hands.R!.place).x)).toBeLessThan(0.68 * aspect);
    }
  }
});

it.each([16 / 9, 412 / 876])("releases from the actual draw at aspect %f, even on a very short shot", async (aspect) => {
  const arms = new OwnArms(await modelFor("player", 5), moves()), feel = new HandFeel().now;
  const pose = (draw: number, actionTime: number) => arms.pose(someone("shoot", { draw, actionTime }), EYE, "bow", feel, { aspect, touch: aspect < 1, calm: true });
  for (const draw of [1, 0.12, 0.6]) {
    const start = pose(draw, .13), release = pose(0, 0);
    for (const side of ["R", "L"] as const) {
      expect(release[side]!.place.distanceTo(start[side]!.place)).toBeLessThan(1e-5);
      expect(release[side]!.spin.angleTo(start[side]!.spin)).toBeLessThan(1e-5);
    }
    const falling = pose(0, 0.12);
    expect(falling.R!.place.y).toBeLessThan(release.R!.place.y);
    expect(pose(0, 0.21).R).toBeNull();
  }
});

it.each([16 / 9, 412 / 876])("times the release of a short tap from its end, whatever the clock of the action says, at aspect %f", async (aspect) => {
  // Such a tap shoots nothing, so the rules let the clock of the draw run on.
  const arms = new OwnArms(await modelFor("player", 5), moves()), feel = new HandFeel().now, dt = 1 / 75;
  const pose = (draw: number, actionTime: number) => arms.pose(someone("shoot", { draw, actionTime }), EYE, "bow", feel, { dt, aspect, touch: aspect < 1, calm: true });
  let was = pose(0.09, 0.12), most = 0; const first = pose(0, 0.12 + dt);
  for (const side of ["R", "L"] as const) expect(first[side]!.place.distanceTo(was[side]!.place) / first[side]!.zoom, side).toBeLessThan(0.02);
  was = first; let n = 2; for (; n < 40; n++) { const now = pose(0, 0.12 + n * dt); if (!now.R) break; most = Math.max(most, now.R.place.distanceTo(was.R!.place) / now.R.zoom); was = now; }
  // It takes the time of any other release, and is gone.
  expect(most).toBeLessThan(0.08); expect(n * dt).toBeGreaterThan(0.18); expect(n * dt).toBeLessThan(0.26);
});

it("keeps the loose bow intact in a drop and hides the arrow after release", () => {
  const bow = idleItem("bow");
  expect(bow.n).toBe(BOW_BONES.length);
  expect(bow.size[2][0]).toBeLessThan(0.001);
  for (const [i, tip] of NOCKS.entries()) expect(bow.global(3 + i).p).toEqual(tip);
  expect(idleItem("apple").n).toBe(1);
});
