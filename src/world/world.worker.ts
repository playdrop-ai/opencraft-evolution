/** World thread. Works in single jobs and lets waiting messages in between, so an edit never queues behind streaming. */
import type { ToWorld } from "./protocol";
import { Streamer } from "./streamer";

const scope = globalThis as unknown as { postMessage(m: unknown, transfer: Transferable[]): void; onmessage: ((e: MessageEvent<ToWorld>) => void) | null };
const streamer = new Streamer((m, transfer) => scope.postMessage(m, transfer));

// A message channel yields to incoming messages without the delay browsers add to nested timers.
const pulse = new MessageChannel();
let running = false;
pulse.port1.onmessage = () => {
  running = streamer.step();
  if (running) pulse.port2.postMessage(0);
};
scope.onmessage = (e) => {
  streamer.handle(e.data);
  if (!running) { running = true; pulse.port2.postMessage(0); }
};
