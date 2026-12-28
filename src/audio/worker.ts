/// <reference lib="webworker" />
// Imports only the synth side: a worker that led back to bank.ts would import itself, which bundlers refuse.
import { empty, pack } from "./pack";
import { render } from "./render";

const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = (e: MessageEvent<string>) => {
  const made = render(e.data), clip = made && pack(made);
  if (made) empty(made.right ? [made.data, made.right] : [made.data]);
  scope.postMessage({ id: e.data, clip }, clip ? clip.channels.map((c) => c.buffer) : []);
};
