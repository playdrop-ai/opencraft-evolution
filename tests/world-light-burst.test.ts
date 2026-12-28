/** Count emitted light payloads, separately from mesh or block messages. The assertion is a proposed batching target.
 * This is a deterministic message-volume probe. It does not measure browser stalls, network bytes or frame time.
 */
import { expect, it } from "vitest";
import { BLOCK, blockDef } from "../src/content/blocks";
import { Sim } from "../src/sim";
import { lightKeg, tendKegs } from "../src/sim/blast";
import { World } from "../src/world";
import { Streamer } from "../src/world/streamer";

for (const seed of [7, 42, 101]) {
  it(
    "coalesces lighting within a single burst of world edits in seed " + seed,
    () => {
      const x = 15,
        z = 15,
        w = new World(seed);
      w.load(0, 0, 3);
      const sim = new Sim({ world: w, spawn: w.spawn, waylamps: w.waylamps });
      const chunks = new Map<string, Uint16Array>();
      let count = 0,
        bytes = 0;
      const stream = new Streamer((m) => {
        if (m.t !== "light") return;
        count++;
        bytes += m.light.byteLength;
        chunks.set(m.cx + "." + m.cz, m.light);
      });
      stream.handle({ t: "start", seed, edits: null });
      stream.handle({ t: "focus", x, z, radius: 24, keep: 48, dx: 0, dz: 0 });
      while (stream.step()) {
        /* wait for the starting surface */
      }
      const y = w.top(x, z) + 1;
      const ground = blockDef(w.get(x, y - 1, z)).key;
      w.setBlock(x, y, z, BLOCK.powder_keg);
      stream.handle({ t: "edit", x, y, z, state: BLOCK.powder_keg });
      while (stream.step()) {
        /* clear placement work */
      }
      chunks.clear();
      count = bytes = 0;
      sim.drain();
      expect(lightKeg(sim, x, y, z, sim.player.id, 1)).toBe(true);
      sim.tick += 60;
      tendKegs(sim);
      let edits = 0;
      for (const e of sim.drain()) {
        if (e.type !== "blockChanged") continue;
        const { x, y, z, state } = e.edit;
        stream.handle({ t: "edit", x, y, z, state });
        edits++;
      }
      while (stream.step()) {
        /* flush all messages */
      }
      expect(edits).toBeGreaterThan(0);
      expect(bytes).toBeGreaterThan(0);
      for (const [key, light] of chunks) {
        const [cx, cz] = key.split(".").map(Number);
        expect(light.every((n, i) => w.store.at(cx, cz)!.light[i] === n)).toBe(true);
      }
      if (chunks.size) expect(count).toBe(chunks.size);
    },
    30_000,
  );
}
