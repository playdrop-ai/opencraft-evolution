import { Surveyor, type Order } from "./survey";

let sampler: Surveyor | undefined;
self.onmessage = ({ data }: MessageEvent<Order>) => {
  const { seed, x, z, palette } = data;
  // The palette is the same for as long as the page lives.
  if (!sampler || sampler.seed !== seed) sampler = new Surveyor(seed, palette);
  const result = sampler.chart(x, z);
  self.postMessage(result, { transfer: [result.heights.buffer, result.normals.buffer, result.colors.buffer, result.shade.buffer] });
};
