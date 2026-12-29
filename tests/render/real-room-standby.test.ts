/**
 * A shut room while the quality is changed in play. High and medium settings follow light through the blocks. On low ones that is switched off, and the flood fill, to which a roof of slabs is no
 * roof, made full day of such a room. The daylight of `room-light.ts` stands in from the very next frame, and until followed light is back (`BounceVolume.stand`). A room with a hole in its roof is in
 * real-room-skylight.test.ts, the style itself in real-room-detail.test.ts, and what shaders bind for it in real-room-binds.test.ts.
 */
import { describe, expect, it } from "vitest";
import { SIZES } from "../../src/render/styles/real/room-light";
import { Followed, MEASURED, ROOM, eye, mean, most, what } from "./room-rig";

/* eslint-disable @typescript-eslint/no-explicit-any */
describe.each([["high", true], ["medium", false]] as const)("the room under its roof of slabs, from %s settings to low ones and back", (_, high) => {
  const one = new Followed("stone_brick_slab", high), { volume, eyes } = one, followed = eyes.see();

  it("has no daylight on low settings from the first frame on, no more than on a device that started there", () => {
    // Without anybody who stands in: the day that was measured.
    volume.enabled = false; volume.update(one.rig.eye, 1 / 60); const flood = eyes.see(), measured = eyes.see(MEASURED); one.frame(); const first = eyes.see(), told = what({ followed, flood, first });
    expect(mean(measured), told).toBeGreaterThan(50 * mean(first)); expect(most(first), told).toBeLessThan(0.05); expect(volume.share.value).toBe(0); expect(volume.room.share.value).toBe(1);
    // It is dark after a single round, and that frame need not be longer.
    const { bands, round, haste } = SIZES.few; expect(volume.room.sweeps).toBe(bands * round * 8 + haste);
    const direct = one.born(), born = direct.see(); first.forEach((v, i) => expect(Math.abs(v - born[i]), what({ first, born })).toBeLessThan(0.002)); expect(most(eyes.see(ROOM, 1))).toBeLessThan(0.05);
    // Placed torches need the same direct light approximation after a downgrade as on a Low start.
    // Include cool and lava colours, where an approximation for a warm torch alone would overexpose the wall.
    for (const lamp of [[11 / 15, 8 / 15, 4 / 15], [0.22, 0.48, 0.78], [1, 0.41, 0.1]] as const) {
      const dimmed = eyes.see(ROOM, 0, lamp), plain = direct.see(ROOM, 0, lamp);
      expect(mean(plain)).toBeGreaterThan(0.05);
      dimmed.forEach((v, i) => expect(Math.abs(v - plain[i]), what({ lamp, dimmed, plain })).toBeLessThan(0.02 * plain[i] + 0.002));
    }
    for (let i = 0; i < 12; i++) { one.frame(10); eyes.see().forEach((v, k) => expect(v, `frame ${i * 10}`).toBeLessThan(first[k] + 0.002)); }
  }, 60_000);

  it("stays dark in every frame of the way back, and then is what it was", () => {
    // The earlier check normally leaves the room on Low. A filtered run
    // needs the same starting state before checking the return to High.
    if (volume.room.share.value !== 1) { volume.enabled = false; one.frame(121); }
    const low = eyes.see(), top = low.map((v, i) => Math.max(v, followed[i])); volume.enabled = true; let frames = 0;
    for (; frames < 160 && volume.share.value !== 1; frames++) { one.frame(); eyes.see().forEach((v, k) => expect(v, `frame ${frames}, share ${volume.share.value}, place ${k}`).toBeLessThan(1.3 * top[k] + 0.003)); }
    expect(frames).toBeGreaterThan(5); expect(volume.share.value).toBe(1); expect(volume.room.share.value).toBe(0); one.frame(20); const now = eyes.see(); now.forEach((v, k) => expect(Math.abs(v - followed[k]), what({ followed, now })).toBeLessThan(0.15 * followed[k] + 0.003));
  }, 60_000);

  it("costs nothing while light is followed: no look at the world, no light that is carried, and the picture of the volume in its place", () => {
    if (volume.share.value !== 1) { volume.enabled = true; one.frame(160); }
    let asked = 0; const { view } = one.site, ctx = (volume as any).ctx, was = ctx.world; ctx.world = new Proxy(view, { get: (t, k) => { asked++; return (t as any)[k]; } }); expect(volume.stand(eye, 1 / 60, true)).toBeNull(); ctx.world = was;
    expect(asked).toBe(0); expect(volume.room.sweeps + volume.room.looks).toBe(0); expect((volume as any).picture.value).toBe((volume as any).relight.light);
  });
});
