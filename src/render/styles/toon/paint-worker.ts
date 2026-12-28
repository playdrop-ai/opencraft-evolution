/** Return one finished layer at a time so a busy thread never holds up the rest of a sheet. */
import { paintLayer, type PaintLayer } from "./paint-layer";

self.onmessage = (e: MessageEvent<PaintLayer>) => {
  const data = paintLayer(e.data);
  self.postMessage(data, { transfer: [data.buffer] });
};
