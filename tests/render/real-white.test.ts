/** What Real takes for white beside a flame, asked of the shader of the last pass itself on the processor. All colours are light of the land, as that pass gets them. */
import { describe, expect, it } from "vitest";
import { vec3, vec4 } from "../../src/render/styles/real/tsl";
import { FLAME, flameWhite, flamesRule, lightOfAll } from "../../src/render/styles/real/white";
import { CAVE, NIGHT, ask, luma, type V3 } from "./fire-rig";

/** A place, the soft picture around it, and the hour and the depth it is at: under the ground with light followed through the world, if nothing else is said. */
interface Place { own: V3; light: V3; set?: number; night?: number; outside?: number; ground?: number; followed?: number }
const times = (c: V3, k: number): V3 => [c[0] * k, c[1] * k, c[2] * k], grey = (v: number): V3 => [v, v, v];
/** What each of them is multiplied with. */
function gains(...places: Place[]): V3[] {
  const list = (of: (p: Place) => number[]): Float32Array => new Float32Array(places.flatMap(of));
  const out = ask(places.length, [list((p) => [...p.own, p.night ?? 0]), list((p) => [...p.light, p.outside ?? 0]), list((p) => [p.ground ?? 10, p.followed ?? 1, Math.log2(p.set ?? CAVE), 0])],
    (own, light, at) => vec4(flameWhite(own.xyz, light.xyz, at.z, lightOfAll(at.y, vec3(at.x), light.w), flamesRule(own.w, light.w)), 1));
  return places.map((_, i) => [out[i * 4], out[i * 4 + 1], out[i * 4 + 2]]);
}
const after = (...places: Place[]): V3[] => gains(...places).map((g, i) => [g[0] * places[i].own[0], g[1] * places[i].own[1], g[2] * places[i].own[2]]);
const untouched = (g: V3, what: string): void => g.forEach((v) => expect(v, what).toBeCloseTo(1, 4));
/** The wall of a cave a few steps from a torch. */
const LIT = times(FLAME, 0.3);

describe("the white of a place beside a flame", () => {
  it("knows the light of the torch in the game", () => { expect(FLAME[0]).toBe(1); expect(FLAME[1]).toBeCloseTo(0.657, 2); expect(FLAME[2]).toBeCloseTo(0.255, 2); });
  it("takes half of the gold from white wool, in stops, and leaves it as bright as it was", () => {
    for (const bright of [0.05, 0.5, 2]) {
      const own = times(FLAME, bright), [c] = after({ own, light: LIT }); expect(luma(c) / luma(own), `${bright}`).toBeCloseTo(1, 3);
      // Still warm, but by a stop of blue and not by two.
      expect(c[1] / c[0], `${bright}`).toBeCloseTo(Math.sqrt(FLAME[1]), 2); expect(c[2] / c[0], `${bright}`).toBeCloseTo(Math.sqrt(FLAME[2]), 2);
    }
  });
  it("leaves alone what a flame does not light, however close to one it is in the picture", () => {
    for (const [what, own] of [["rock in the dark", grey(0.01)], ["rock in daylight from a shaft", grey(0.4)], ["a moonlit path", [0.02, 0.026, 0.04]], ["a glowing spring", [0.07, 1.54, 1.33]], ["an amethyst", [0.5, 0.2, 1.1]]] as [string, V3][]) untouched(gains({ own, light: LIT })[0], what);
  });
  it("keeps colour bounced off a painted wall distinct from firelight", () => {
    // The same warm neutral surface in three pools of comparable brightness.
    // A red wall returns little blue or green. Yellow paint returns both red
    // and green. Only the torch has both steps of the amber spectrum.
    const own: V3 = [0.25, 0.15, 0.1];
    const [red, yellow, flame] = gains({ own, light: [0.39, 0.13, 0.115] },
      { own, light: [0.23, 0.21, 0.055] }, { own, light: LIT });
    untouched(red, "red wall"); untouched(yellow, "yellow wall");
    expect(flame[2] / flame[0]).toBeGreaterThan(1.5);
  });
  it("leaves brown things alone where no lamp shines, with light followed through the world and without", () => {
    // Dirt and dark wood sent back the little light that is everywhere: as gold as a grey wall beside a torch, but far darker.
    for (const [followed, rest] of [[1, 0.024], [0, 0.058]]) for (const paint of [[0.13, 0.085, 0.05], [0.25, 0.16, 0.08]] as V3[]) { const c = times(paint, rest / Math.PI); untouched(gains({ own: c, light: c, followed })[0], `${paint} ${followed}`); }
  });
  it("leaves fire as it burns, and not a cloth of the same colour", () => {
    const fire: V3 = [14, 6, 0.5]; const [flame, cloth] = gains({ own: fire, light: LIT }, { own: times(fire, 0.01), light: LIT }); untouched(flame, "fire"); expect(cloth[2] / cloth[0]).toBeGreaterThan(1.5);
  });
  it("has no say about a low sun in the open, and by night only a part of it", () => {
    for (const night of [0, 0.2, 0.35]) untouched(gains({ own: times(FLAME, 4), light: times(FLAME, 3), night, outside: 1, ground: 3, set: 0.1 })[0], `${night}`);
    const [camp, cave] = after({ own: times(FLAME, 0.5), light: LIT, night: 1, outside: 1, ground: 0.03, set: NIGHT }, { own: times(FLAME, 0.5), light: LIT });
    expect(camp[2] / camp[0]).toBeGreaterThan(FLAME[2] * 1.3); expect(camp[2] / camp[0]).toBeLessThan((cave[2] / cave[0]) * 0.85);
  });
  it("never lets two colours change places: what was more golden still is", () => {
    // From bluer than grey to deeper than lava, dim and as bright as fire.
    for (const bright of [0.2, 8]) {
      const steps = Array.from({ length: 61 }, (_, i) => -0.5 + i * 0.05), all = after(...steps.map((t): Place => ({ own: times([1, FLAME[1] ** t, FLAME[2] ** t], bright), light: LIT }))).map((c) => c[2] / c[0]);
      all.slice(1).forEach((v, i) => expect(v, `${bright}, ${steps[i + 1]}`).toBeLessThan(all[i]));
    }
  });
  it("comes in little by little as a wall goes from the dark into the light", () => {
    // Forty steps of a sixth of a stop. Nowhere does blue jump by more than an eye passes over.
    const all = gains(...Array.from({ length: 40 }, (_, i): Place => { const c = times(FLAME, 0.001 * 2 ** (i / 6)); return { own: c, light: c }; })).map((g) => g[2]);
    untouched(gains({ own: times(FLAME, 0.001), light: times(FLAME, 0.001) })[0], "in the dark"); all.slice(1).forEach((v, i) => { expect(v).toBeGreaterThanOrEqual(all[i] - 1e-5); expect(v / all[i]).toBeLessThan(1.12); }); expect(all[39]).toBeGreaterThan(1.6);
  });
});
