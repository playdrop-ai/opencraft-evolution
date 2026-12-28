/**
 * Eight friends spend an evening in the real room, on a clock that runs fast. A few minutes of it are played with every run of the tests; the
 * long one is `EVENING=180 npx vitest run tests/net-evening.test.ts`, with a line for every leg on the console.
 */
import { Evening, type Leg } from "../server/testing/evening";
import { appendFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import "../server/testing/quiet";
import { CLIENT_RATE, MAX_CLIENT_FRAME } from "../src/net/limits";

const MINUTES = Number(process.env.EVENING ?? 4), LEG = MINUTES > 10 ? 10 : 2, SEED = Number(process.env.EVENING_SEED ?? 7);
let evening: Evening | null = null;
afterEach(async () => { await evening?.close(); evening = null; vi.restoreAllMocks(); });
const tell = (line: string) => { if (process.env.EVENING_LOG) appendFileSync(process.env.EVENING_LOG, `${line}\n`); };

it(`eight friends play for ${MINUTES} minutes, and everybody sees what the room knows`, async () => {
  for (const say of ["info", "log"] as const) vi.spyOn(console, say).mockImplementation(() => undefined);
  const e = evening = new Evening(SEED), wrong: string[] = [];
  await e.open();
  for (let m = 0; m < MINUTES; m += LEG) {
    const leg: Leg = await e.play(LEG);
    tell(JSON.stringify(leg));
    wrong.push(...leg.differences.map((d) => `minute ${leg.minute}, ${d}`));
    // The host drops whoever sends more than thirty messages in a second.
    expect(leg.up.busiest).toBeLessThanOrEqual(CLIENT_RATE + 4);
    expect(leg.up.largest).toBeLessThan(MAX_CLIENT_FRAME);
  }
  tell(JSON.stringify({ trouble: e.trouble, log: e.host.log.filter((l) => /\[world\] (warn|error)|exception/.test(l)), done: e.friends.map((f) => f.done) }));
  expect(wrong).toEqual([]);
  expect(e.trouble).toEqual([]);
  expect(e.host.log.filter((l) => /\[world\] (warn|error)|exception/.test(l))).toEqual([]);
  // Its clock does not wait for anything: these minutes are twenty seconds of computing, and a crowded machine has needed more than four and a half minutes for them.
}, MINUTES > 10 ? 6 * 3600_000 : 1_200_000);
