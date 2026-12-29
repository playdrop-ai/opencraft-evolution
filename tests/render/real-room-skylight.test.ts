/** A room with a hole in its roof while the quality is changed in play, and the open land around it: see real-room-standby.test.ts. */
import { describe, expect, it } from "vitest";
import type { BounceVolume } from "../../src/render/styles/real/bounce";
import { RoomLight, SIZES } from "../../src/render/styles/real/room-light";
import { colours } from "./light-rig";
import { Eyes, Followed, ROOM, mean, what, type Spot } from "./room-rig";

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Directions that make a round. */
const ROUND = SIZES.few.bands * SIZES.few.round * 8;
describe("a room with a hole in its roof", () => {
  const one = new Followed(0), { volume, eyes } = one, followed = eyes.see(), fresh = (volume.room as any).picture;

  it("is the same to the last digit while light is followed, whether anybody stands by or not", () => {
    // Nothing was made for low settings that nobody has asked for.
    expect(fresh).toBeUndefined(); expect(volume.share.value).toBe(1); const bare = Object.create(volume, { room: { value: undefined } }) as BounceVolume, without = new Eyes(one.site, { ...one.deps, bounce: bare }, one.rig.cpu);
    for (const metal of [0, 1]) expect(eyes.colour(ROOM, metal)).toEqual(without.colour(ROOM, metal));
  }, 60_000);

  it("keeps its daylight on low settings from the first frame on, without a flash and without a dark moment", () => {
    volume.enabled = false;
    volume.update(one.rig.eye, 1 / 60);
    const flood = eyes.see();
    one.frame();
    const { sweeps } = volume.room, seen = [eyes.see()];
    // Run the shader interpreter on six surfaces for all of the first 40
    // frames and every fifth frame after that. Keep the samples even on
    // machines sharing CPU time with the other rendering suites.
    for (let i = 1; i <= 240; i++) {
      one.frame();
      if (i <= 40 || i % 5 === 0) seen.push(eyes.see());
    }
    const first = seen[0], last = seen[seen.length - 1], told = what({ followed, flood, first, last }), stops = (a: number[], b: number[]): number => Math.log2(mean(a) / mean(b)), three = (a: number[]): number[] => a.slice(0, 3);
    expect(stops(three(flood), three(followed)), told).toBeGreaterThan(2); expect(Math.abs(stops(three(first), three(followed))), told).toBeLessThan(1.5); expect(Math.abs(stops(three(last), three(followed))), told).toBeLessThan(1.2);
    first.forEach((v, k) => { expect(v, told).toBeGreaterThan(0.45 * last[k]); expect(v, told).toBeLessThan(1.4 * last[k]); });
    for (let i = 1; i < seen.length; i++) seen[i].forEach((v, k) => expect(Math.abs(v - seen[i - 1][k]), `picture ${i}, place ${k}`).toBeLessThan(0.12 * last[k]));
    // Two rounds in the frame of the change, for the walls hand on most of what is seen in there, and in all others what each may do.
    expect(sweeps).toBe(2 * ROUND + SIZES.few.haste); expect(volume.room.sweeps).toBeLessThanOrEqual(SIZES.few.haste);
  }, 180_000);

  it("takes a single round in the frame of the change for an eye on open land", () => {
    const room = new RoomLight(one.rig.sky, colours(), true), [x, z] = [328, 116], y = one.site.world.top(x, z) + 2.6; expect(one.site.level([x, y, z])).toBe(1); room.update(one.site.view, { x: x + 0.5, y, z: z + 0.5 }, 1 / 60, false, true);
    expect(room.share.value).toBe(1); expect(room.sweeps).toBeLessThanOrEqual(ROUND + SIZES.few.haste); room.dispose();
  });

  it("leaves open land as bright as it was", () => {
    // Also run in isolation, without depending on the earlier transition.
    if (volume.room.share.value !== 1) { volume.enabled = false; one.frame(241); }
    const { world } = one.site, open: Spot[] = []; for (const [x, z] of [[320, 112], [336, 110], [328, 116]]) { const y = world.top(x, z) + 1; if (one.site.level([x, y, z]) === 1) open.push([[x + 0.5, y, z + 0.5], [0, 1, 0]]); } expect(open.length).toBeGreaterThan(0);
    const now = eyes.see(open), { room } = volume as any; expect(room.share.value).toBe(1); room.share.value = 0; const flood = eyes.see(open); room.share.value = 1; now.forEach((v, i) => { expect(v / flood[i], what({ now, flood })).toBeGreaterThan(0.9); expect(v / flood[i]).toBeLessThan(1.01); });
  }, 60_000);
});
