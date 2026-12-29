import { describe, expect, it, vi } from "vitest";
import * as THREE from "three/webgpu";
import { GloveTips, ProfileRig } from "../src/actors/people/profile/rig";
import { distant } from "../src/actors/people/profile/fit";
import { Profiles } from "../src/actors/people/profile/profiles";
import type { EquippedCharacter } from "../src/actors/people/profile/kit";
import type { KitModule, Moves } from "../src/actors/people/kit";
import { sheets } from "./sheet";

const { open, there } = await sheets();

it("fits a Real wrist and its fingertips in the same pose, even if the resting arm was lowered", () => {
  const object = new THREE.Group(), elbow = new THREE.Bone(), wrist = new THREE.Bone(), finger = new THREE.Bone();
  elbow.name = "mixamorigRightForeArm";
  wrist.name = "mixamorig:RightHand";
  finger.name = "mixamorigRightHandIndex1";
  elbow.position.set(-0.4, 1.4, 0);
  wrist.position.x = -0.3;
  finger.position.x = -0.08;
  object.add(elbow);
  elbow.add(wrist);
  wrist.add(finger);
  const JOINTS = ["head", "forearmR", "handR"];
  const restPos = [new THREE.Vector3(0, 1.6, 0), new THREE.Vector3(-0.4, 1.3, 0), new THREE.Vector3(-0.6, 1.27, 0)];
  const avatar = { object, height: 1.8, motion: { skeleton: { restPos }, sockets: { eye: new THREE.Vector3(), handL: new THREE.Vector3() } } };
  const rigAt = (level: number) => new ProfileRig({ ...avatar, level } as unknown as EquippedCharacter, { JOINTS, J: { head: 0 } } as unknown as KitModule);
  const rig = rigAt(5);
  expect(rig.bones[1].at).toEqual([-0.4, 1.4, 0]);
  expect(rig.bones[2].at).toEqual([-0.7, 1.4, 0]);
  expect(rig.bones[3].parent).toBe(2);
  expect(rig.bones[3].at[0] - rig.bones[2].at[0]).toBeCloseTo(-0.08);
  expect(rigAt(4).bones[2].at).toEqual(restPos[2].toArray());
  expect(restPos[2].y).toBe(1.27);
});

it("bends a glove with unused fingertip joints without taking weight from other bones", () => {
  const tips = new GloveTips([1, 2, 3].map((n) => ({
    name: "RightHandIndex" + n, at: [0, -n * 0.02, 0], parent: n - 2, turn: [0, 0, 0, 1],
  })));
  const positions = Float32Array.from([0, -0.04, 0, 0, -0.06, 0, 0, -0.08, 0]);
  const joints = Uint8Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
  const weights = Uint8Array.from([245, 10, 0, 0, 245, 10, 0, 0, 245, 10, 0, 0]);
  for (const i of [0, 4, 8]) tips.add(joints, i);
  tips.fit(joints, weights, positions);
  const share = (v: number, bone: number) => [0, 1, 2, 3].reduce((sum, i) => sum + (joints[4 * v + i] === bone ? weights[4 * v + i] : 0), 0);
  expect(share(0, 2)).toBe(0);
  expect(share(1, 2)).toBeGreaterThan(115);
  expect(share(1, 2)).toBeLessThan(130);
  expect(share(2, 2)).toBe(245);
  for (const v of [0, 1, 2]) {
    expect(share(v, 0)).toBe(10);
    expect(share(v, 1) + share(v, 2)).toBe(245);
  }
});

it("maps rigid and fully articulated pieces to the same game joints", () => {
  const object = new THREE.Group(), neck = new THREE.Bone(), head = new THREE.Bone(), hat = new THREE.Object3D();
  neck.name = "mixamorigNeck"; head.name = "mixamorigHead"; hat.name = "hood";
  neck.add(head); head.add(hat); object.add(neck);
  const JOINTS = ["spine2", "head", "armR", "armL", "upLegR", "upLegL", "neck"];
  const reference = new THREE.Vector3(0, 1.5, 0);
  const rig = new ProfileRig({
    object, height: 1.9184, level: 4,
    motion: { skeleton: { restPos: JOINTS.map(() => reference) }, sockets: { handL: reference, eye: reference } },
  } as unknown as EquippedCharacter, { JOINTS, J: { head: 1 } } as unknown as KitModule);
  expect(rig.index(hat)).toBe(1);
  for (const [name, expected] of [["body", 0], ["rightArm", 2], ["mixamorig:LeftArm", 3], ["rightLeg", 4], ["mixamorigLeftUpLeg", 5]] as const) {
    const part = new THREE.Bone(); part.name = name;
    expect(rig.index(part)).toBe(expected);
  }
  expect(rig.bones[0].at[1]).toBeCloseTo(1.5 * 1.8 / 1.9184);
  expect(reference.y).toBe(1.5);
});

it("never contacts the host for an unknown skin and shares failures across draws", async () => {
  const wardrobe = new Profiles(() => false, false), moves = {} as Moves;
  const load = vi.fn().mockRejectedValue(new Error("offline"));
  wardrobe.library = { load };
  expect(wardrobe.show("asset:private", 1, moves)).toBeNull();
  expect(load).not.toHaveBeenCalled();
  for (let i = 0; i < 30; i++) expect(wardrobe.show("astro", 1, moves)).toBeNull();
  await Promise.resolve(); await Promise.resolve();
  expect(wardrobe.show("astro", 1, moves)).toBeNull();
  expect(load).toHaveBeenCalledTimes(1);
  wardrobe.dispose();
});

it("doesn't merge vertices across separate pieces at a distant level of detail", async () => {
  const index = new Uint32Array(40_002);
  index.set([0, 1, 2, 3, 1, 2, 4, 1, 2]);
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]);
  const far = await distant(index, positions, new Uint8Array(20), new Uint16Array([0, 0, 0, 64, 0]), 40);
  expect(Array.from(far)).toEqual([0, 1, 2, 3, 1, 2, 0, 1, 2]);
});

it("retries an incorrect kit level and releases both attempts", async () => {
  const wardrobe = new Profiles(() => false, false), moves = {} as Moves;
  const dispose = vi.fn(), createCharacter = vi.fn().mockResolvedValue({ level: 1, dispose });
  wardrobe.library = { load: async () => ({ createAvatarKit: async () => ({ createCharacter, dispose: () => {} }) }) };
  const now = vi.spyOn(performance, "now").mockReturnValue(100);
  try {
    wardrobe.show("astro", 4, moves);
    await vi.waitFor(() => expect(dispose).toHaveBeenCalledTimes(1));
    now.mockReturnValue(61_000);
    wardrobe.show("astro", 4, moves);
    await vi.waitFor(() => expect(dispose).toHaveBeenCalledTimes(2));
  } finally { now.mockRestore(); wardrobe.dispose(); }
});

describe.skipIf(!there)("profile images", () => {
  it("keeps material properties separate for two surfaces using the same colour", async () => {
    const page = await open("");
    try {
      await page.addScriptTag({ type: "module", content: `
        import { Atlas } from "/src/actors/people/profile/atlas.ts";
        const map = { image: { width: 1, height: 1, data: new Uint8Array([128, 128, 128, 255]) } };
        const face = { map, name: "pd:l5:skin", roughness: 1 };
        const shirt = { ...face, name: "pd:l5:cloth" };
        const steel = { ...shirt, metalness: 1 };
        const atlas = new Atlas([face, shirt, steel], 5, false);
        const { surface } = await atlas.pictures();
        const c = document.createElement("canvas"), ctx = c.getContext("2d");
        const image = await createImageBitmap(surface);
        ctx.drawImage(image, 0, 0);
        window.detail = [face, shirt, steel].map(m=>{
          const {x,y,w,h} = atlas.colorOf(m);
          return ctx.getImageData(Math.round(x*image.width),Math.round(y*image.height),1,1).data[2];
        });
        image.close();
      ` });
      await page.waitForFunction(() => "detail" in window, undefined, { timeout: 8000 });
      const [face, shirt, steel] = await page.evaluate(() => Reflect.get(window, "detail")) as number[];
      expect(face).toBeLessThan(178);
      expect(shirt).toBeGreaterThan(204);
      expect(steel).toBeLessThan(178);
    } finally { await page.close(); }
  }, 30_000);

  it("makes packed opaque maps visible without filling the transparent part of a Classic skin", async () => {
    const page = await open("");
    try {
      await page.addScriptTag({ type: "module", content: `
        import { Atlas } from "/src/actors/people/profile/atlas.ts";
        const read = async (cutout) => {
          const map = { image: { width: 1, height: 1, data: new Uint8Array([204, 55, 28, 0]) } };
          const material = { map, alphaTest: cutout ? 1 / 255 : 0 };
          const atlas = new Atlas([material], 1, false);
          const { paint } = await atlas.pictures();
          const c = document.createElement("canvas"), ctx = c.getContext("2d");
          const image = await createImageBitmap(paint);
          ctx.drawImage(image, 0, 0); image.close();
          return Array.from(ctx.getImageData(4, 4, 1, 1).data);
        };
        window.atlas = await Promise.all([read(false), read(true)]);
      ` });
      await page.waitForFunction(() => "atlas" in window, undefined, { timeout: 8000 });
      expect(await page.evaluate(() => Reflect.get(window, "atlas"))).toEqual([[204, 55, 28, 255], [0, 0, 0, 0]]);
    } finally { await page.close(); }
  }, 30_000);
});
