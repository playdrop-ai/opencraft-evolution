/** Moves fake time forward while real background work, such as compression, still gets its turn between the steps. */
export interface FakeTime { advanceTimersByTimeAsync(ms: number): Promise<unknown> }
export const FAKED = ["setTimeout", "clearTimeout", "Date"] as const;
const turn = () => new Promise<void>((r) => { setImmediate(r); });

// Packing a save runs on real threads. How many turns that takes depends on how busy the machine is, so it is counted.
let packing = 0;
const real = Response.prototype.arrayBuffer;
Response.prototype.arrayBuffer = function (this: Response) { packing++; return real.call(this).finally(() => { packing--; }); };

/** Until nothing real is under way and what came of it has been dealt with. */
async function calm(): Promise<void> {
  do { while (packing) await turn(); for (let i = 0; i < 6; i++) await turn(); } while (packing);
}
export async function pass(time: FakeTime, ms: number, step = 250): Promise<void> {
  for (let left = ms; ; left -= step) {
    await calm();
    if (left <= 0) return;
    await time.advanceTimersByTimeAsync(Math.min(step, left));
  }
}
