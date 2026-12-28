import { bake } from "./prepare";

const result = bake();
const arrays = [result.field, ...Object.values(result.clouds), ...Object.values(result.maps).flatMap((map) => map.levels)];
self.postMessage(result, { transfer: arrays.map((a) => a.buffer) });
