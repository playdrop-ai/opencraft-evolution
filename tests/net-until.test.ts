/** How the tests of the rooms wait for a state, also on a machine that has no time for them. */
import { connect, createServer, type AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { Line, sleep, stopwatch, until } from "../server/testing/bots";

/** A machine that has no time for us. */
const held = (ms: number) => { for (const end = performance.now() + ms; performance.now() < end;); };

describe("waiting for a state", () => {
  it("goes on while the machine was late, and not the game", async () => {
    let looks = 0;
    await until("the eighth look", () => { held(60); return ++looks === 8; }, 300);
    expect(looks).toBe(8);
  });
  it("ends when nothing comes", async () => {
    const from = performance.now();
    await expect(until("what never comes", () => false, 300)).rejects.toThrow("waited too long: what never comes");
    expect(performance.now() - from).toBeGreaterThanOrEqual(300);
  });
  it("a pause gives what else runs here its time, however late the machine is", async () => {
    let turns = 0; const busy = setInterval(() => { turns++; held(100); }, 1);
    try { await sleep(300); } finally { clearInterval(busy); }
    expect(turns).toBeGreaterThanOrEqual(9);
    const from = performance.now(); await sleep(0); await sleep(120);
    expect(performance.now() - from).toBeGreaterThanOrEqual(120);
  });
  it("is measured in the same way", async () => {
    const watch = stopwatch();
    await sleep(100); held(1000); await sleep(100);
    const ms = watch.stop();
    expect(ms).toBeGreaterThan(100); expect(ms).toBeLessThan(1000);
  });
});

it("a slow line is as slow as it says, also when the machine is late", async () => {
  const far = createServer((s) => { s.on("error", () => undefined).resume(); });
  await new Promise<void>((done) => far.listen(0, "127.0.0.1", done));
  const line = await Line.open(`ws://127.0.0.1:${(far.address() as AddressInfo).port}`), near = connect(Number(new URL(line.url).port), "127.0.0.1");
  line.pace = 30_000;
  try {
    near.on("error", () => undefined).write(new Uint8Array(120_000));
    await until("the first of it", () => line.carried.up > 0);
    const from = performance.now(), had = line.carried.up;
    for (let i = 0; i < 12; i++) { held(130); await sleep(25); }
    const fits = Math.min(120_000 - had, 30 * (performance.now() - from));
    expect(line.carried.up - had).toBeGreaterThan(fits * 0.7); expect(line.carried.up - had).toBeLessThan(fits + 3000 + 30 * 200);
  } finally { near.destroy(); line.close(); far.close(); }
});
