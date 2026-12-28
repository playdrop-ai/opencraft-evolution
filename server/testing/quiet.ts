/**
 * Colyseus starts a process monitor that reports over the parent's channel, and the test runner cannot read those
 * reports. Import this before anything from Colyseus.
 */
const send = process.send;
if (send) process.send = ((message: { type?: unknown } | null, ...more: unknown[]) =>
  typeof message?.type === "string" && message.type.startsWith("axm:") ? true : (send as (...a: unknown[]) => boolean).call(process, message, ...more)) as typeof process.send;
export {};
