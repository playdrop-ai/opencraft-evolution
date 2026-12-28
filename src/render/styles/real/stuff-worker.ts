/** Unpacks photo layers beside the game. */
import { makeLayer, type LayerJob } from "./stuff-work";

const port = self as unknown as { onmessage: ((e: MessageEvent<LayerJob>) => void) | null; postMessage(m: unknown, move?: Transferable[]): void };
port.onmessage = (e) => {
  makeLayer(e.data).then(
    (d) => port.postMessage(d, [...d.colour, ...d.surface].map((p) => p.buffer)),
    (error: unknown) => port.postMessage({ id: e.data.id, error: String(error) }),
  );
};
