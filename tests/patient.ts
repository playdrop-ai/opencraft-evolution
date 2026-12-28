/**
 * Vitest's worker reports to the main process and gives up after a minute without an answer. While a test does nothing but calculate, the
 * answer lies in the letterbox and nobody opens it, so after a minute of that the run ended red with every test passed. The limit is
 * not a setting. So whoever gives up asks once more: messages keep their order, and an answer to the second proves that the first arrived.
 */
export interface Line { onTaskUpdate(...a: unknown[]): Promise<unknown>; getCountOfFailedTests(): Promise<number> }
const GAVE_UP = /Timeout calling/, TRIES = 10;

async function arrived(line: Line, why: unknown): Promise<void> {
  for (let i = 0; i < TRIES; i++) try { await line.getCountOfFailedTests(); return; } catch (e) { if (!GAVE_UP.test(String(e))) throw e; }
  throw why;                                                                 // nobody is there: that is worth a red end
}
/** Tells a line with patience from one without. */
export const PATIENT = Symbol.for("patient");
/** The same line, only that a report which took too long is asked after. Everything else that goes wrong still goes wrong. */
export const patient = <T extends Line>(line: T): T => new Proxy(line, {
  get: (to, name) => {
    if (name === PATIENT) return true;
    if (name !== "onTaskUpdate") return Reflect.get(to, name) as unknown;
    return (...a: unknown[]) => to.onTaskUpdate(...a).catch((e: unknown) => { if (!GAVE_UP.test(String(e))) throw e; return arrived(to, e); });
  },
});
/** Where Vitest 3 keeps the line of this worker. */
export const worker = (globalThis as unknown as { __vitest_worker__: { rpc: Line } }).__vitest_worker__;
