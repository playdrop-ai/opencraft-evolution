/** The exposure of Real while frames are busy: a playing picture never steps, a new place still settles quickly. */
import { describe, expect, it } from "vitest";
import { Post, haste } from "../../src/render/styles/real/post";

/** Plays `finish` on a post chain without a graphics device, with the meter's own arithmetic behind it. */
function play(frames: readonly { dt: number; busy: boolean; wish: number }[], seen: number): number[] {
  let exposure = seen, wish = seen; const out: number[] = [], quad = (name: string) => name, target = { width: 1, height: 1, texture: null };
  const post = Object.assign(Object.create(Post.prototype), {
    ctx: { renderer: null }, view: { cut: false }, steady: true, fresh: { value: 0 }, dt: { value: 0 }, age: 60, flip: 0, meterFlip: 0,
    glowSize: { value: { set: () => {} } }, history: [target, target], meter: [target, target], glow: Array(9).fill(target), rise: Array(9).fill(target), scene: target,
    tex: new Proxy({}, { get: () => ({ value: null }) }), q: new Proxy({}, { get: (_, k) => quad(String(k)) }),
    run(q: string) { if (q === "meter") exposure = Math.exp(Math.log(exposure) + (Math.log(wish) - Math.log(exposure)) * Math.min(1, this.dt.value * (wish < exposure ? 2.6 : 1.1))); },
  }) as unknown as Post;
  for (const f of frames) { wish = f.wish; post.finish({ target: {}, clip: null } as never, f.dt, f.busy); out.push(exposure); }
  return out;
}
const steps = (list: number[]): number => Math.max(...list.slice(1).map((v, i) => Math.abs(v / list[i] - 1)));

describe("exposure", () => {
  it("does not step after busy frames, however many come in a row", () => {
    for (const run of [1, 3, 12, 40]) {
      // The light falls to half while `run` frames of every fifty are busy.
      const list = (busy: boolean) => Array.from({ length: 300 }, (_, i) => ({ dt: 1 / 60, busy: busy && i % 50 < run, wish: i < 20 ? 1 : 0.5 }));
      const busy = play(list(true), 1), calm = play(list(false), 1);
      expect(steps(busy), `${run} busy frames`).toBeLessThan(0.035);
      busy.forEach((v, i) => expect(v).toBeCloseTo(calm[i], 6));
    }
  });
  it("does not step after a stutter either, however long one frame took", () => {
    const list = Array.from({ length: 200 }, (_, i) => ({ dt: i % 40 === 21 ? 0.1 : 1 / 60, busy: i % 40 < 3, wish: i < 20 ? 1 : 0.5 }));
    expect(steps(play(list, 1))).toBeLessThan(0.065);
  });
  it("hurries in a new place and slows down smoothly", () => {
    expect(haste(0)).toBe(9); expect(haste(2.5)).toBe(1); expect(haste(60)).toBe(1);
    for (let t = 0; t < 3; t += 1 / 60) expect(haste(t) - haste(t + 1 / 60)).toBeLessThan(0.12);
  });
});
