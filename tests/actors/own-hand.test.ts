/** One's own hand in pictures of every shape: the fist, a tool, a torch and a block lie in the picture and not beside it, and the arm comes from beyond its edge. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import type { FrameView, StyleId } from "../../src/contract";
import { HandFeel, itemModel } from "../../src/actors/draw/stage";
import { buildLook } from "../../src/actors/mesh/build";
import { sculptOf } from "../../src/actors/mesh/make";
import { LEVEL } from "../../src/actors/people/cast";
import { placeIn } from "../../src/actors/people/hold";
import { OwnArms } from "../../src/actors/people/own";
import { modelFor, moves, someone } from "./people-kit";

const kit = moves();
/** As `App` sees it: what the player has set, and more where the picture is narrow. */
const eye = (aspect: number, set: number): FrameView["camera"] => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, fov: set + (aspect < 1 ? (1 - aspect) * 26 : 0) });
/** Share of the points between the left and the right edge of the picture. What sinks below its lower edge is as it should be. */
function inside(points: THREE.Vector3[], aspect: number, fov: number): number {
  const half = Math.tan((fov * Math.PI) / 360) * aspect;
  return points.filter((p) => p.z < -0.02 && Math.abs(p.x / -p.z) <= half && p.y / -p.z < half / aspect).length / points.length;
}
async function shown(look: StyleId, held: string | null, aspect: number, touch: boolean, set = 72, act = someone("idle")): Promise<number> {
  const { fov } = eye(aspect, set), model = await modelFor("player", LEVEL[look]), arms = new OwnArms(model, kit), feel = new HandFeel().now, hand = arms.pose(act, eye(aspect, set), held, feel, { aspect, touch, calm: true }).R!;
  if (held) {
    const { place, spin, zoom } = placeIn(hand, itemModel(held), "R"), at = buildLook(sculptOf(`item:${held}`), look === "pixel" ? "pixel" : "voxel", 0).solid.position, turn = new THREE.Quaternion(...spin);
    const all = Array.from({ length: at.length / 3 }, (_, i) => new THREE.Vector3().fromArray(at, i * 3).multiplyScalar(zoom).applyQuaternion(turn).add(new THREE.Vector3(...place)));
    // A handle comes from below the edge. Under a thumb it stands higher, clear of the buttons.
    if (!touch && held !== "oak_planks") expect(Math.min(...all.map((p) => p.y / -p.z)) / Math.tan((fov * Math.PI) / 360), `the end of ${held}`).toBeLessThan(-1);
    return inside(all, aspect, fov);
  }
  // The end of the arm where the hand is: the half of its one box that is further from the shoulder. The other end is a cut that nobody may see.
  const m = new Float32Array(model.bones.length * 12), { position: p, bones: b } = model.mesh.attributes, n = model.bones.findIndex((o) => o.name === "armR"), out: THREE.Vector3[] = [], shoulder = model.bones[n].at[0]; arms.write(m, 0);
  const box = Array.from({ length: p.count }, (_, i) => i).filter((i) => b.array[i * b.itemSize] === n).map((i) => new THREE.Vector3().fromBufferAttribute(p as THREE.BufferAttribute, i)), long = Math.max(...box.map((v) => Math.abs(v.x - shoulder))), cut = Math.min(...box.map((v) => Math.abs(v.x))) + 0.02, tall = Math.tan((fov * Math.PI) / 360);
  for (const v of box) {
    const row = (k: number): number => m[n * 12 + k] * v.x + m[n * 12 + k + 1] * v.y + m[n * 12 + k + 2] * v.z + m[n * 12 + k + 3];
    const at = new THREE.Vector3(row(0), row(4), row(8));
    if (Math.abs(v.x - shoulder) > long / 2) out.push(at);
    if (Math.abs(v.x) < cut) expect(Math.max(at.x / -at.z / (tall * aspect), -at.y / -at.z / tall), `the cut end, ${set} degrees`).toBeGreaterThan(1);
  }
  expect(out.length).toBeGreaterThan(7);
  return inside(out, aspect, fov);
}

describe("one's own hand and what it holds", () => {
  it.each([["a phone held upright", 0.46, true], ["a window held upright", 0.56, false], ["a tablet held upright", 0.75, true], ["a wide window", 1.78, false], ["a phone on its side", 2.16, true]] as const)("lie in the picture of %s", async (_name, aspect, touch) => {
    const seen: Record<string, number> = {};
    for (const held of [null, "iron_pickaxe", "iron_sword", "torch", "oak_planks"]) seen[String(held)] = await shown("pixel", held, aspect, touch);
    for (const [held, share] of Object.entries(seen)) expect(share, `${held}: ${JSON.stringify(seen)}`).toBeGreaterThan(0.72);
    // In the middle of a blow the arm lies highest.
    for (const actionTime of [0.1, 0.17, 0.23, 0.3]) expect(await shown("pixel", null, aspect, touch, 72, { ...someone("dig"), actionTime }), `${actionTime} s into a blow`).toBeGreaterThan(0.72);
    // Whoever sets a narrower or a wider view keeps the hand, and still sees no cut end.
    for (const set of [55, 90]) expect(await shown("pixel", null, aspect, touch, set), `${set} degrees`).toBeGreaterThan(0.72);
  });
});
