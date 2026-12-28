/** This module is also used in the worker. Keep it independent of WebGPU and the browser. */
import { paintedByToon } from "../../../art/styles/toon-own";
import { paintMarkLayer } from "./marks";

export type PaintLayer =
  | { size: 128 | 256; layer: number; picture?: undefined }
  | { size: 64 | 128; layer: number; picture: string };

export function paintLayer(job: PaintLayer): Uint8Array {
  if (job.picture === undefined) return paintMarkLayer(job.size, job.layer);
  const picture = paintedByToon(job.picture, job.size);
  if (!picture) throw new Error(`Missing Toon painting for ${job.picture}`);
  return picture;
}
