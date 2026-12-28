/** A single transferable volume, made once when the Real sky is requested. */
import { cloudData } from "./billows";

const data = cloudData();
self.postMessage(data, { transfer: [data.buffer] });
