/** A hearth of the Real look burns in several tongues: how many an eye sees, from where, and how much still shows through them. */
import { describe, expect, it } from "vitest";
import { fire } from "../../src/render/styles/real/flame";
import { float, vec2, vec4 } from "../../src/render/styles/real/tsl";
import { ask, luma, rays, type V3, type View } from "./fire-rig";

const HEARTH = [0.25, 1] as const, W = 72, H = 90;
/** One fire alone in the air, `spread` as in `fire`: light in xyz and in w what comes through from behind. */
function burn(eye: V3, time: number, { own = 0.3, spread = 1, steps = 22, jump = 0.5 } = {}): Float32Array {
  const view: View = { eye, at: [0, 0.4, 0], fov: 42, w: W, h: H }; return ask(W * H, [rays(view)], (d) => fire(vec4(...eye, 0).xyz, d.xyz, vec2(...HEARTH), float(99), float(time), float(own), float(jump), float(steps), float(spread)));
}
const total = (p: Float32Array): number => { let all = 0; for (let i = 0; i < p.length; i += 4) all += luma(p, i); return all; };
const apart = (a: Float32Array, b: Float32Array): number => { let d = 0; for (let i = 0; i < a.length; i += 4) d += Math.abs(luma(a, i) - luma(b, i)); return d / (total(a) + total(b)); };
/** Bright runs across one line of the picture, with darker air between two of them. */
const runs = (p: Float32Array, y: number): number => { let n = 0, on = false; for (let x = 0; x < W; x++) { const l = luma(p, (y * W + x) * 4), now: boolean = on ? l > 0.08 : l > 0.2; if (now && !on) n++; on = now; } return n; };
const SIDES: V3[] = [[0, 0.6, 2], [2, 0.6, 0], [1.2, 1.4, 1.2]];

describe("a hearth", () => {
  it("burns in more than one tongue, from every side and in most moments", () => {
    const most: number[] = []; for (const own of [0.1, 0.3, 0.5, 0.7, 0.9]) for (const eye of SIDES) { const p = burn(eye, own * 31, { own }); expect(p.every(Number.isFinite)).toBe(true); most.push(Math.max(...Array.from({ length: H }, (_, y) => runs(p, y)))); }
    expect(most.filter((n) => n > 1).length / most.length).toBeGreaterThan(0.6); expect(Math.max(...most)).toBeGreaterThan(2);
  });
  it("lets most of what is behind it through, and is never a wall", () => {
    const through: number[] = []; for (const eye of SIDES) for (const t of [3, 7.7]) { const p = burn(eye, t); for (let i = 3; i < p.length; i += 4) if (p[i] < 0.97) through.push(p[i]); }
    through.sort((a, b) => a - b); expect(through[through.length >> 1]).toBeGreaterThan(0.6); expect(through[through.length >> 1]).toBeLessThan(0.9); expect(through[0]).toBeGreaterThan(0.3);
  });
  it("is gold where it is hottest and red where it is thin", () => {
    const p = burn(SIDES[0], 3), all = [...Array(W * H).keys()].filter((i) => p[i * 4] > 0.01).sort((a, b) => luma(p, a * 4) - luma(p, b * 4)), hue = (from: number, to: number, k: number): number => { const some = all.slice(Math.floor(from * all.length), Math.ceil(to * all.length)); return some.reduce((s, i) => s + p[i * 4 + k], 0) / some.reduce((s, i) => s + p[i * 4], 0); };
    // Green beside red: the thin quarter has little more than half of what the heart has. That is what makes the one red and the other gold.
    expect(hue(0.98, 1, 1)).toBeGreaterThan(0.38); expect(hue(0, 0.25, 1)).toBeLessThan(hue(0.98, 1, 1) * 0.6); expect(hue(0.98, 1, 2)).toBeLessThan(0.12);
  });
  it("is another fire from another side, moves all the time and never jumps", () => {
    const now = burn(SIDES[0], 3), frame = apart(now, burn(SIDES[0], 3 + 1 / 60)); expect(apart(now, burn(SIDES[1], 3))).toBeGreaterThan(0.15); expect(apart(now, burn(SIDES[0], 3, { own: 0.8 }))).toBeGreaterThan(0.2);
    expect(frame).toBeGreaterThan(0.01); expect(frame).toBeLessThan(0.25); expect(apart(now, burn(SIDES[0], 3.25))).toBeGreaterThan(frame * 1.5);
  });
  it("is as bright with the few steps it gets far off as with the many it gets close by", () => {
    const all = (steps: number): number => [0.1, 0.3, 0.5, 0.7, 0.9].reduce((s, jump) => s + total(burn(SIDES[0], 3, { steps, jump })), 0), many = all(48);
    expect(all(22) / many).toBeGreaterThan(0.85); expect(all(22) / many).toBeLessThan(1.15); expect(all(7) / many).toBeGreaterThan(0.7); expect(all(7) / many).toBeLessThan(1.3);
  });
  it("spreads wider over its logs than a torch does over its head", () => {
    const width = (spread: number): number => { const p = burn(SIDES[0], 3, { spread }); let x2 = 0, all = 0; for (let y = 50; y < 72; y++) for (let x = 0; x < W; x++) { const l = luma(p, (y * W + x) * 4); x2 += l * (x - W / 2) ** 2; all += l; } return Math.sqrt(x2 / all); };
    expect(width(1)).toBeGreaterThan(width(0) * 1.1);
  });
});
