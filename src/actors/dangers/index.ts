/**
 * Our own three dangers. Each is one sculpture (tools/beasts/dangers) that every look shows in its own way: Real as cloth,
 * bone, fire and smoke, Toon as simple painted bodies, Voxel as cubes, and Pixel as boxes of its own with stiff bones.
 */
import type { BeastModel } from "../beasts/beast";
import { boxPose } from "../beasts/beast";
import type { BoxModel } from "../beasts/pixel/box";
import * as boxes from "../beasts/pixel/ours";
import type { ActorModel } from "../models/kit";
import type { Beat, Pose } from "../rig/pose";
import type { BoneDef, Rig } from "../sculpt/model";
import type { V3 } from "../sculpt/prims";
import { burn, haunt, loom } from "./moves";
import { DIM, EMBER, HUSH } from "./rigs";

interface Plan { key: string; rig: Rig; boxes: BoxModel; move(p: Pose, b: Beat): void; voxel: number; scale: number; size: ActorModel["size"]; more?: Partial<ActorModel> }
const danger = (d: Plan): BeastModel => {
  const own = d.rig.bones.length, bones: BoneDef[] = [...d.rig.bones, ...d.boxes.bones.map((b) => ({ name: `box-${b.name}`, parent: b.parent < 0 ? -1 : own + b.parent, at: b.at.map((v) => v / 16) as unknown as V3 }))];
  return {
    baked: d.key, boxes: d.boxes, bones, sculpt: { key: d.key, bones, groups: [], voxel: d.voxel, cell: 0.03, scale: d.scale }, size: d.size, fit: { zoom: 1, lift: 0 }, ...d.more,
    animate(p, b) { d.move(p, b); d.boxes.move(boxPose(p, own, 1), b); },
  };
};
export const emberwisp = danger({ key: "emberwisp", rig: EMBER, boxes: boxes.emberwisp, move: burn, voxel: 0.0375, scale: 0.5, size: { width: 0.6, height: 0.6, length: 0.6 }, more: { folds: 1.1, lamp: { bone: EMBER.b.coal as number, color: "#ff8a3c", strength: 0.9 } } });
export const hushling = danger({ key: "hushling", rig: HUSH, boxes: boxes.hushling, move: haunt, voxel: 1 / 24, scale: 1.2, size: { width: 0.8, height: 1.7, length: 0.8 }, more: { folds: 1.8 } });
export const dimming = danger({ key: "dimming", rig: DIM, boxes: boxes.dimming, move: loom, voxel: 0.075, scale: 3, size: { width: 3.2, height: 4.2, length: 3.2 }, more: { folds: 1.65, drinks: 0.4 } });

export const DANGERS = { emberwisp, hushling, dimming } as const;
export type DangerKey = keyof typeof DANGERS;
export const isDanger = (key: string): key is DangerKey => Object.hasOwn(DANGERS, key);
