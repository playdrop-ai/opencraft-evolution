import { voxelArt, type VoxelArt } from "../../../art/styles/voxel";
import { buildClouds, type CloudData } from "./cloud-data";
import { buildField } from "./soft-data";

export interface VoxelData { maps: VoxelArt; field: Uint8Array<ArrayBuffer>; clouds: CloudData }

export function bake(): VoxelData {
  return { maps: voxelArt(), field: buildField(), clouds: buildClouds() };
}
