/** The arithmetic of the film of Real (`film.ts`), worked out by the shader itself: how light becomes a colour on an ordinary screen and on one with room above white. */
import { describe, expect, it } from "vitest";
import { develop, nightSight, placed, shine, stepAt, tone, within } from "../../src/render/styles/real/film";
import { vec3, vec4, type N } from "../../src/render/styles/real/tsl";
import { ask, luma } from "./fire-rig";

type V3 = [number, number, number];
const PEAK = 3.2, SCREENS = [1, PEAK] as const, stops = (from: number, to: number, step: number): number[] => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => 0.18 * 2 ** (from + i * step));
const each = (list: readonly number[], f: (x: N) => N): number[] => { const r = ask(list.length, [Float32Array.from(list.flatMap((x) => [x, 0, 0, 0]))], (v) => vec4(f(v.x), 0, 0, 0)); return list.map((_, i) => r[i * 4]); };
const colours = (list: readonly V3[], f: (c: N) => N): V3[] => { const r = ask(list.length, [Float32Array.from(list.flatMap((c) => [...c, 0]))], (v) => vec4(f(v.xyz), 0)); return list.map((_, i) => [r[i * 4], r[i * 4 + 1], r[i * 4 + 2]]); };
/** The number an ordinary screen is sent, 0 to 255. */
const code = (v: number): number => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
/** Hue in degrees as eyes see it, and how strong the colour is: 30 red, 55 orange, 100 yellow. A second copy of the published numbers, on purpose. */
function hue([r, g, b]: V3): { at: number; strong: number } {
  const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt);
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s; return { at: (Math.atan2(y, x) * 180) / Math.PI, strong: Math.hypot(x, y) };
}
/** The curve as it was, for what must not move. */
const before = (x: number): number => { const p = x ** 1.34, y = (p * 1.6) / (p + 0.18 ** 1.34 * (1.6 / 0.18 - 1)); return y < 0.72 ? y : 0.72 + 0.28 * (1 - Math.exp((y - 0.72) / -0.28)); };

describe("seeing at night", () => {
  it("opens up moonlit ground, keeps real black and leaves daylight, caves and lamp brightness alone", () => {
    const values = [0, ...stops(-16, 9, 0.125)];
    const response = (open: number) => each(values, (x) => nightSight(vec3(x), x.mul(0).add(open)).x);
    const moon = response(1), day = response(0), dusk = response(0.5);
    expect(moon[0]).toBe(0);
    for (let i = 1; i < moon.length; i++) {
      expect(day[i]).toBe(Math.fround(values[i]));
      expect(moon[i]).toBeGreaterThan(moon[i - 1]);
      expect(dusk[i]).toBeCloseTo((day[i] + moon[i]) * 0.5, 5);
      if (values[i] < 0.01) expect(moon[i]).toBeGreaterThan(values[i] * 2);
      if (values[i] >= 0.18) expect(moon[i]).toBeLessThan(values[i] * 1.01);
    }
  });
  it("keeps the colour of a dim surface", () => {
    const brown: V3 = [0.025, 0.012, 0.007];
    const [seen] = colours([brown], (c) => nightSight(c, c.x.mul(0).add(1)));
    for (let k = 1; k < 3; k++) expect(seen[k] / seen[0]).toBeCloseTo(brown[k] / brown[0], 6);
  });
});

describe("the curve", () => {
  it("leaves grey, shade and paper where they were and goes on telling lights apart for three stops more", () => {
    const at = stops(-5, 2.6, 0.2), now = each(at, tone);
    at.forEach((x, i) => expect(Math.abs(code(now[i]) - code(before(x))), `${x}`).toBeLessThan(5));
    const [grey, card] = each([0.18, 1.14], tone); expect(grey).toBeCloseTo(0.18, 4); expect(code(card)).toBeGreaterThan(225); expect(code(card)).toBeLessThan(240);
    // From three stops over grey to six: a cloud before the sun, a wall behind a torch.
    const [three, six] = each([1.44, 11.52], tone); expect(code(six) - code(three)).toBeGreaterThan(1.5 * (code(before(11.52)) - code(before(1.44))));
  });
  it("rises everywhere, without a corner, and never gets to the end of the screen", () => {
    const at = stops(-9, 9, 0.02);
    for (const peak of SCREENS) {
      const y = each(at, (x) => tone(x).add(shine(x, peak))), steep = y.slice(1).map((v, i) => Math.log2(v / y[i]) / 0.02);
      expect(Math.min(...steep)).toBeGreaterThan(0); expect(Math.max(...y)).toBeLessThan(peak + 1e-6); expect(Math.max(...steep.slice(1).map((v, i) => Math.abs(v - steep[i])))).toBeLessThan(0.05);
    }
  });
  it("shows both kinds of screen the same picture up to a white card, and one with room the sun three times as bright as paper", () => {
    // The card at noon is 1.14 of exposed light.
    const at = [...stops(-9, 2.6, 0.1), 1.14], plain = colours(at.map((x) => [x, x * 0.8, x * 0.5]), (c) => develop(c, 1)), wide = colours(at.map((x) => [x, x * 0.8, x * 0.5]), (c) => develop(c, PEAK));
    plain.forEach((c, i) => c.forEach((v, k) => expect(wide[i][k], `${at[i]}`).toBeCloseTo(v, 5)));
    const [[flame], [sun]] = colours([[3, 3, 3], [29, 29, 29]], (c) => develop(c, PEAK)); expect(flame).toBeGreaterThan(1.2); expect(flame).toBeLessThan(2.4); expect(sun).toBeGreaterThan(3);
  });
});

describe("moving an HDR canvas between screens", () => {
  it("applies the full SDR curve to a bright sky, fire and stone when the display has no headroom", () => {
    const samples: V3[] = [[34, 0.7, 0.06], [6, 7, 10], [0.28, 0.19, 0.15], [0.035, 0.02, 0.04], [1.3, 2, 3]];
    for (const peak of SCREENS) {
      const base = colours(samples, (v) => develop(v, peak));
      const moved = colours(samples, (v) => develop(v, v.x.mul(0).add(peak)));
      for (const [i, c] of moved.entries()) for (let j = 0; j < 3; j++) expect(c[j]).toBeCloseTo(base[i][j], 5);
      expect(Math.max(...moved.flat())).toBeLessThanOrEqual(Math.fround(peak));
    }
  });
});

describe("colour", () => {
  const LIGHTS: Record<string, V3> = { flame: [1, 0.3, 0.06], torchlight: [1, 0.66, 0.25], lava: [1, 0.18, 0.02], "low sun": [1, 0.62, 0.3], glowspring: [0.3, 1, 0.7], "blue sky": [0.25, 0.48, 1], crystal: [0.6, 0.25, 1] };
  it("keeps grey grey, on a card in the shade and in the sun itself", () => {
    const at = stops(-10, 10, 0.5); for (const peak of SCREENS) for (const [r, g, b] of colours(at.map((x) => [x, x, x]), (c) => develop(c, peak))) { expect(Math.abs(r - g)).toBeLessThan(2e-4 * peak); expect(Math.abs(b - g)).toBeLessThan(2e-4 * peak); }
  });
  it("lets strong light pale into white but not turn: a flame stays orange and does not go lemon", () => {
    const scale = [0.5, 1, 2, 4, 8, 16];
    for (const peak of SCREENS) for (const [name, c] of Object.entries(LIGHTS)) {
      const own = hue(c), seen = colours(scale.map((s) => c.map((v) => v * s) as V3), (v) => develop(v, peak)).map(hue);
      seen.forEach((h, i) => { const off = Math.abs(((h.at - own.at + 540) % 360) - 180); if (h.strong > 0.03) expect(off, `${name} x${scale[i]}, screen ${peak}`).toBeLessThan(12); });
      if (peak === 1) expect(seen[5].strong, name).toBeLessThan(0.75 * Math.max(...seen.map((h) => h.strong)));
    }
  });
  it("touches no colour in the middle and in the shade", () => {
    const list = Object.values(LIGHTS).flatMap((c) => [0.02, 0.1, 0.3].map((s) => c.map((v) => v * s) as V3)), now = colours(list, (c) => develop(c, 1));
    list.forEach((c, i) => {
      const g = c[0] * 0.24 + c[1] * 0.6 + c[2] * 0.16, y = each(c.map((v) => v + (g - v) * 0.14), tone), l = (y[0] * 0.24 + y[1] * 0.6 + y[2] * 0.16) * 0.165;
      y.forEach((v, k) => expect(now[i][k], `${c}`).toBeCloseTo(Math.min(1, Math.max(0, (v - l) / 0.835)), 2));
    });
  });
  it("fits every light onto the screen, black, broken and blinding ones too, and more light never makes it darker", () => {
    let seed = 7; const chance = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647, list: V3[] = [[0, 0, 0], [65504, 0, 0], [0, 0, 65504], [65504, 65504, 65504], [-0.01, 0.02, 0], [1e-7, 0, 1e-7]];
    // Strongly saturated colours at either shoulder used to get darker as the light rose.
    list.push([1.245, 0.731, 0.006], [1.28, 0.61, 0.02], [6.73, 0.83, 3.01]);
    for (let i = 0; i < 1500; i++) { const s = 2 ** (chance() * 20 - 11); list.push([chance() ** 2 * s, chance() ** 2 * s, chance() ** 2 * s]); }
    for (const peak of SCREENS) {
      const a = colours(list, (c) => develop(c, peak)), b = colours(list, (c) => develop(c.mul(1.1), peak));
      a.forEach((c, i) => { for (const v of c) { expect(Number.isFinite(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(Math.fround(peak)); } expect(luma(b[i]) - luma(c), `${list[i]}`).toBeGreaterThan(-2e-3 * peak); });
    }
  });
  it("brings a colour that no screen has back without making it brighter or darker", () => {
    const list: V3[] = [[1.4, 0.6, 0.1], [0.4, 1.2, -0.1], [0.2, 0.3, 1.8], [-0.2, 0.5, 0.4], [0.3, 0.2, 0.1]]; colours(list, (c) => within(c, 1)).forEach((c, i) => { expect(luma(c)).toBeCloseTo(luma(list[i]), 4); expect(Math.max(...c)).toBeLessThanOrEqual(1); expect(Math.min(...c)).toBeGreaterThanOrEqual(0); });
    expect(colours([[0.3, 0.2, 0.1]], (c) => within(c, 1))[0][0]).toBeCloseTo(0.3, 5);
  });
});

describe("the exposure of a place", () => {
  const ask2 = (list: readonly (readonly [number, number])[], opened = 1): number[] => { const r = ask(list.length, [Float32Array.from(list.flatMap(([a, b]) => [a, b, 0, 0]))], (v) => vec4(placed(v.x, v.y, vec3(opened).x), 0, 0, 0)); return list.map((_, i) => r[i * 4]); };
  const line = (from: number, to: number, step: number): number[] => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
  it("opens deep shade and holds a glaring sky back, and leaves middle grey and paper alone", () => {
    const [grey, card, shade, sky, night] = [...ask2([[-2.5, -2.5], [0, 0], [-7, -7], [3, 3]]), ...ask2([[-7, -7]], 0)];
    expect(Math.abs(grey)).toBeLessThan(0.01); expect(Math.abs(card)).toBeLessThan(0.03); expect(shade).toBeGreaterThan(1.8); expect(shade).toBeLessThan(2.1); expect(sky).toBeLessThan(-0.8); expect(night).toBe(0);
  });
  it("never turns brighter into darker, neither from area to area nor within one", () => {
    const areas = line(-14, 8, 0.02), a = ask2(areas.map((v) => [v, v])).map((v, i) => v + areas[i]); expect(Math.min(...a.slice(1).map((v, i) => v - a[i]))).toBeGreaterThan(0.3 * 0.02);
    for (const wide of [-9, -5, -2, 0, 2, 4]) { const at = line(-6, 6, 0.02), b = ask2(at.map((v) => [wide + v, wide])).map((v, i) => v + at[i]); expect(Math.min(...b.slice(1).map((v, i) => v - b[i])), `${wide}`).toBeGreaterThan(0.9 * 0.02); }
  });
  it("keeps sunlit surfaces distinct through a doorway without moving shadows", () => {
    const light = line(-12, 10, 0.05), base = ask2(light.map((v) => [v, v]));
    for (const strength of [0, 0.25, 0.5, 0.75, 1]) {
      const area = each(light, (v) => placed(v, v, vec3(1).x, vec3(1).x, vec3(strength).x));
      const slopes = area.slice(1).map((v, i) => 1 + (v - area[i]) / 0.05);
      expect(Math.min(...slopes)).toBeGreaterThan(0.24);
      if (!strength) expect(area).toEqual(base);
      const shade = light.indexOf(-1);
      expect(area.slice(0, shade + 1)).toEqual(base.slice(0, shade + 1));
      if (strength === 1) expect(area[light.indexOf(3)]).toBeCloseTo(-2.49, 2);
    }
  });
  it("helps faint differences by a third or more and strong ones hardly at all", () => {
    for (const [wide, least] of [[-4, 1.25], [-2, 1.25], [2, 1.4]]) { const [lo, hi, low, high] = ask2([[wide - 0.1, wide], [wide + 0.1, wide], [wide - 3, wide], [wide + 3, wide]]); expect((hi - lo + 0.2) / 0.2, `${wide}`).toBeGreaterThan(least); expect((high - low + 6) / 6, `${wide}`).toBeLessThan(1.06); }
  });
});

it("knows how far apart the numbers of a screen lie", () => {
  const light = (n: number): number => { const s = n / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }, at = [1, 5, 20, 60, 118, 200, 254];
  each(at.map(light), (x) => stepAt(vec3(x), 255).x).forEach((v, i) => expect(v / ((light(at[i] + 1) - light(at[i] - 1)) / 2), `${at[i]}`).toBeCloseTo(1, 1));
});
