/** The flame in the hand between sunset and night, when the camera is nearly as open as by night and the sky is still bright. */
import * as THREE from "three/webgpu";
import { afterEach, describe, expect, it } from "vitest";
import { TORCH, torchPixel } from "../../src/actors/draw/torch";
import type { FrameView } from "../../src/contract";
import { burning, turn } from "../../src/render/styles/real/flame";
import { Fires, burningFor, skylit } from "../../src/render/styles/real/ground/fires";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { Fn, float, instanceIndex, int, positionGeometry, screenCoordinate, storage, uniform, vec2, vec3, vec4, type N } from "../../src/render/styles/real/tsl";
import { sunDirection } from "../../src/sim/clock";
import { ask, luma, rays, shown, type V3 } from "./fire-rig";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { CpuCompute } from "./wgsl-run";

const sky = skyOn(buildNoiseTexture()), fires = new Fires({ time: uniform(0) });
/** The hour as the game has it once the sky has settled. Returns what the camera is set to. */
const hour = (phase: number, openness = 1): number => {
  for (let i = 0; i < 40; i++) sky.update({ time: 3, dt: 1, dayPhase: phase, sunDir: sunDirection(phase), hush: 0, camera: { x: 12, y: 70, z: -7 } } as unknown as FrameView);
  const set = sky.exposure.value as number; fires.setLight(set, openness, 0, sky.up.value as THREE.Vector3); return set;
};
/** Exposed light of the clear sky a quarter turn aside of the sun, a little over the land. */
const behindAt = (set: number): V3 => { const s = sky.sunDir.value as THREE.Vector3, a = Math.atan2(s.x, s.z) + 1.6, c = ask(1, [Float32Array.of(Math.sin(a) * 0.95, 0.3, Math.cos(a) * 0.95, 0)], (d) => vec4(sky.clear(d.xyz), 1)); return [c[0] * set, c[1] * set, c[2] * set]; };

const W = 40, H = 96, GRAIN = 0.0029, EYE: V3 = [0, 0.3, 1.6], MANY = 16;
const flame = (() => {
  const out = new Float32Array(W * H * 4), to = storage(new THREE.StorageBufferAttribute(out, 4), "vec4", W * H), dirs = storage(new THREE.StorageBufferAttribute(rays({ eye: EYE, at: [0, TORCH.high / 2, 0], fov: 9.9, w: W, h: H }), 4), "vec4", W * H).toReadOnly(), cpu = new CpuCompute();
  const node = (Fn(() => { const i = int(instanceIndex), eye = vec3(...EYE).toVar(), m = torchPixel({ eye, at: eye.add(dirs.element(instanceIndex).xyz), own: float(0.3), spot: vec2(float(i.mod(int(W))), float(i.div(int(W)))).add(0.5).toVar(), beat: vec2(3, 0), grain: float(GRAIN) }).toVar(); to.element(instanceIndex).assign(vec4(m.element(int(0)), m.element(int(1)).x)); })() as N).compute(W * H);
  return (picture: number): Float32Array => { turn.value = picture; cpu.compute(node); return out; };
})();
/**
 * Pictures of one moment before an even sky, pressed and averaged as `post.ts` does, all as shares of the gas. `dots`: left out here and there, and darker than the sky where it is drawn.
 * `dark`: darker than the sky on the screen. `mauve`: less green than red and blue there.
 */
function before(behind: V3, set: number): { dots: number; dark: number; mauve: number } {
  const sum = new Float32Array(W * H * 3), times = new Int32Array(W * H), light = new Float32Array(W * H);
  for (let n = 0; n < MANY; n++) { const p = flame(n); for (let i = 0; i < W * H; i++) { const on = p[i * 4 + 3] > 0.5, c = [0, 1, 2].map((k) => (on ? p[i * 4 + k] * set : behind[k])), y = luma(c); if (on) { times[i]++; light[i] = y; } c.forEach((v, k) => { sum[i * 3 + k] += v / (1 + y) / MANY; }); } }
  const gas = [...times.keys()].filter((i) => times[i] > 0), rgb = new Float32Array(gas.length * 3); expect(gas.length).toBeGreaterThan(500);
  gas.forEach((i, j) => { const c = [0, 1, 2].map((k) => sum[i * 3 + k]), y = 1 - luma(c); c.forEach((v, k) => { rgb[j * 3 + k] = v / y; }); });
  const screen = shown(rgb, 1), all = gas.map((_, j) => screen(j)), back = luma(shown(behind, 1)(0)), part = (n: number): number => n / gas.length;
  return { dots: part(gas.filter((i) => times[i] < MANY && light[i] < luma(behind)).length), dark: part(all.filter((c) => back - luma(c) > 0.03).length), mauve: part(all.filter(([r, g, b]) => Math.min(r, b) - g > 0.03).length) };
}
afterEach(() => { turn.value = -1; burning.value = 1; skylit.value = 0; });

describe("the flame in the hand after sunset", () => {
  it("is told of the sky until that is dark, and of none by night, in a cave or behind a door", () => {
    const at = (phase: number, openness = 1): number => { const set = hour(phase, openness); expect(burning.value, "what other fires go by").toBe(burningFor(set, openness)); return skylit.value as number; };
    for (const phase of [0.5, 0.505, 0.51]) expect(at(phase), `${phase}`).toBeGreaterThan(0.95);
    let last = 1; for (let phase = 0.51; phase < 0.56; phase += 0.0025) { const now = at(phase); expect(now, `${phase}`).toBeLessThanOrEqual(last + 1e-6); expect(last - now, `no jump at ${phase}`).toBeLessThan(0.25); last = now; }
    for (const phase of [0.55, 0.56, 0.615, 0.71, 0.75]) expect(at(phase), `${phase}`).toBe(0);
    for (const phase of [0.25, 0.485, 0.505, 0.75]) for (const openness of [0, 0.05, 0.12]) expect(at(phase, openness), `${phase} ${openness}`).toBe(0);
    hour(0.505); fires.setLight(1, 1, 0); expect(skylit.value).toBe(0);
  });
  it("is no longer dark dots before a sky that outshines them, and nowhere mauve", () => {
    for (const phase of [0.5, 0.505, 0.51]) {
      const set = hour(phase), behind = behindAt(set), now = before(behind, set); skylit.value = 0; const was = before(behind, set);
      expect(was.dots, `${phase} as by night`).toBeGreaterThan(0.2); expect(was.mauve, `${phase} as by night`).toBeGreaterThan(0.1);
      expect(now.dots, `${phase}`).toBeLessThan(0.03); expect(now.mauve, `${phase}`).toBeLessThan(0.02); expect(now.dark, `${phase}`).toBeLessThan(was.dark * 0.5);
    }
  });
  it("asks for the sky on both kinds of graphics card", () => {
    for (const webgl of [false, true]) {
      const m = new THREE.NodeMaterial(); m.fragmentNode = Fn(() => { const p = torchPixel({ eye: vec3(...EYE), at: positionGeometry, own: float(0.3), spot: screenCoordinate.xy, beat: vec2(3, 0), grain: float(GRAIN) }).toVar(); return vec4(p.element(int(0)), p.element(int(1)).x); })();
      const t = shaderText(m, webgl, new THREE.PlaneGeometry()), name = webgl ? "GLSL" : "WGSL"; expect(t.reads(skylit), name).toBe(true); expect(readUnset(t.fragment), name).toEqual([]); m.dispose();
    }
  });
});
