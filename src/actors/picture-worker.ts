import { packMap, type PackRequest, type PackedMap } from "./picture-blocks";

self.onmessage = async ({ data: { files, packing } }: MessageEvent<PackRequest>) => {
  try {
    const maps: PackedMap[][] = [];
    for (const file of files) maps.push(await packMap(file, packing));
    self.postMessage(maps, { transfer: maps.flatMap((m) => m.map((v) => v.data.buffer)) });
  } catch {
    self.postMessage(null);
  }
};
