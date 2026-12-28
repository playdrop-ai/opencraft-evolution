/** A short run of the counting in sim-ledger.ts. The long one is a million ticks; tools like esbuild can bundle that file and call audit(). */
import { describe, expect, it } from "vitest";
import { audit } from "./sim-ledger";

describe("nothing appears and nothing vanishes", () => {
  it.each([1, 2, 3])("whatever happens to a maker and their things (seed %i)", (seed) => {
    const l = audit(seed, 24000);
    expect(l.wrong).toBeNull();
    // Every danger came up, or the run proves nothing.
    for (const k of ["things of the night", "chests used", "chests set down", "recipes laid out", "crowds", "nights slept", "faints", "journeys", "land lost", "homes built over", "rooms closed", "worlds closed", "chests lost", "things built over", "ground dug away", "arrivals"]) expect(l.met[k], k).toBeGreaterThan(0);
  }, 300_000);
});
