/** A single-use worker keeps procedural art off the input thread. A restrictive host can refuse workers. */
import { bake, type VoxelData } from "./prepare";

export async function prepareVoxel(): Promise<VoxelData> {
  if (typeof Worker === "undefined") return bake();
  let worker: Worker | undefined, timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<VoxelData>((resolve, reject) => {
      worker = new Worker(new URL("./bake-worker.ts", import.meta.url), { type: "module", name: "voxel-art" });
      worker.onmessage = ({ data }: MessageEvent<VoxelData>) => resolve(data);
      worker.onerror = (event) => { event.preventDefault(); reject(event); };
      worker.onmessageerror = reject;
      timer = setTimeout(reject, 12_000);
    });
  } catch {
    return bake();
  } finally {
    clearTimeout(timer);
    worker?.terminate();
  }
}
