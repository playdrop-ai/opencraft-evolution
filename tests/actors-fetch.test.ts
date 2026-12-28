import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { wolf, WOLF_GRIP } from "../src/actors/beasts";
import { Collars, collarGeometry } from "../src/actors/draw/collars";
import { inMouth, onJoint } from "../src/actors/draw/fetch";
import type { Placed } from "../src/actors/draw/stage";
import { eulerQ, Pose, rotQ } from "../src/actors/rig/pose";

const at: Placed = { place: [-2, 8, 21], spin: eulerQ(0.1, 2, -0.15), zoom: 0.85 };
const styles = ["pixel", "voxel", "toon", "real"] as const;

describe("a wolf and its collar", () => {
  it("builds distinct, closed faces in each style", () => {
    const counts = styles.map((style) => {
      const mesh = collarGeometry(style), points = mesh.getAttribute("position");
      const indices = mesh.getIndex()!;
      expect(indices.count % 6).toBe(0);
      expect(Math.max(...indices.array)).toBe(points.count - 1);
      expect(mesh.getAttribute("color").count).toBe(points.count);
      expect(points.array.every(Number.isFinite)).toBe(true);
      mesh.computeBoundingSphere();
      expect(mesh.boundingSphere!.radius).toBeLessThan(0.5);
      mesh.dispose();
      return points.count;
    });
    expect(new Set(counts).size).toBe(styles.length);
  });

  it.each([true, false])("keeps the grip against a turning muzzle (pixel %s)", (pixel) => {
    const pose = new Pose(wolf.bones), grip = pixel ? WOLF_GRIP.pixel : WOLF_GRIP.sculpt;
    const before = inMouth("diamond_pickaxe", pixel, pose, at);
    pose.turn(grip.bone, 0.2, -0.55, 0.07);
    const mouth = onJoint(grip, pose, at);
    for (const key of ["stick", "diamond_pickaxe"]) {
      const held = inMouth(key, pixel, pose, at);
      expect(held.spin).not.toEqual(before.spin);
      const offset = rotQ(held.spin, [0, (key === "stick" ? 0.075 : 0.12) * held.zoom, 0]);
      offset.forEach((v, i) => expect(v + held.place[i]).toBeCloseTo(mouth.place[i], 6));
    }
  });

  it("shares one draw per active style and releases it on unload", () => {
    const layers = new Collars(), group = new THREE.Group(), pose = new Pose(wolf.bones);
    const light = new THREE.Vector4(1, 0.75, 0.5, 0.25);
    layers.attach("voxel", group, { objectMaterial: () => new THREE.MeshBasicMaterial() });
    layers.begin(); layers.show("voxel");
    expect(group.children).toHaveLength(0);
    layers.add(pose, at, light);
    layers.add(pose, { ...at, place: [2, 4, 6] }, light.setScalar(0.5));
    layers.show("voxel");
    expect(group.children).toHaveLength(1);
    const mesh = group.children[0] as THREE.InstancedMesh;
    expect(mesh.count).toBe(2);
    expect(mesh.geometry.getAttribute("collarLight").getX(0)).toBe(1);
    expect(mesh.geometry.getAttribute("collarLight").getX(1)).toBe(0.5);
    layers.begin(); layers.show("voxel");
    expect(mesh.visible).toBe(false);
    for (let i = 0; i < 30; i++) layers.add(pose, at, light);
    layers.show("voxel");
    expect(mesh.visible).toBe(true);
    expect(mesh.count).toBe(mesh.instanceMatrix.count);
    let disposed = 0;
    mesh.addEventListener("dispose", () => { disposed++; });
    mesh.geometry.addEventListener("dispose", () => { disposed++; });
    layers.detach("voxel"); layers.detach("voxel");
    expect(group.children).toHaveLength(0);
    expect(disposed).toBe(2);
  });
});
