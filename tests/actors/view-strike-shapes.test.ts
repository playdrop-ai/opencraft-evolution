/** What is no weapon but has a haft is swung like one: a torch, a stick, a rod. Some drawn part of it lies on the sight at the contact, in every look. */
import * as THREE from "three/webgpu";
import { expect, it } from "vitest";
import { DIG_AT, STRIKE_AT, type StyleId } from "../../src/contract";
import { HandFeel } from "../../src/actors/draw/stage";
import { itemModel } from "../../src/actors/items";
import { buildLook } from "../../src/actors/mesh/build";
import { LEVEL } from "../../src/actors/people/cast";
import { placeIn } from "../../src/actors/people/hold";
import { handleOf } from "../../src/actors/people/motion";
import { OwnArms } from "../../src/actors/people/own";
import { modelFor, moves, someone } from "./people-kit";

const THINGS = ["torch", "stick", "fishing_rod"].filter((key) => handleOf(key) === "handle"), kit = moves(), still = new HandFeel().now;

for (const style of ["pixel", "voxel", "toon", "real"] as StyleId[]) it(`a torch and a stick reach the sight in ${style}, wide and upright`, async () => {
  expect(THINGS.length).toBeGreaterThan(1);
  const model = await modelFor("player", LEVEL[style]);
  for (const key of THINGS) for (const [aspect, touch] of [[16 / 9, false], [412 / 876, true]] as const) for (const [action, at] of [["strike", STRIKE_AT], ["dig", DIG_AT]] as const) {
    const arms = new OwnArms(model, kit), fov = 72 + (aspect < 1 ? (1 - aspect) * 26 : 0), camera = new THREE.PerspectiveCamera(fov, aspect, 0.05, 400), eye = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, fov }, view = { dt: 1 / 60, aspect, touch, calm: true };
    camera.updateMatrixWorld(); arms.pose(someone("idle", { actionTime: 1, held: key }), eye, key, still, view);
    const h = arms.pose(someone(action, { actionTime: at, held: key }), eye, key, still, view).R!, { place, spin, zoom } = placeIn(h, itemModel(key), "R"), { position: p, index } = buildLook(itemModel(key).sculpt, style, 0).solid;
    const flat = (i: number): THREE.Vector3 => { const q = new THREE.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]).multiplyScalar(zoom).applyQuaternion(new THREE.Quaternion(...spin)).add(new THREE.Vector3(...place)).project(camera); return q.set(q.x * aspect, q.y, 0); }, sight = new THREE.Vector3(), near = new THREE.Vector3();
    let least = Infinity; for (let i = 0; i < index.length; i += 3) { const t = new THREE.Triangle(flat(index[i]), flat(index[i + 1]), flat(index[i + 2])); if (t.getArea() > 1e-10) least = Math.min(least, t.closestPointToPoint(sight, near).length()); }
    expect(least, `${key} ${action} ${aspect.toFixed(2)}`).toBeLessThan(0.04);
  }
}, 60000);
