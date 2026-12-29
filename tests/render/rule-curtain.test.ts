/** Real style: the Hush comes up as a dark curtain before the last light, and noon is as sunny with mist and bounce light as without. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import type { FrameView } from "../../src/contract";
import { HUSH_CURTAIN, SETTLE_FROM } from "../../src/render/styles/real/air";
import { NOON_MIST } from "../../src/render/styles/real/post";
import type { Sky } from "../../src/render/styles/real/sky";
import { nightHush, sunDirection } from "../../src/sim/clock";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { ask } from "./fire-rig";
import { vec4 } from "../../src/render/styles/real/tsl";
import { hushCover, hushCoverAt } from "../../src/render/core/hush";
import { skyOn } from "./real-sky";

const source = (f: string): string => readFileSync(resolve(__dirname, "../../src/render/styles/real", f), "utf8");
const at = (phase: number): Sky => {
  const sky = skyOn(new THREE.DataTexture(new Uint8Array(4), 1, 1));
  sky.update({ time: 0, dt: 0.016, dayPhase: phase, sunDir: sunDirection(phase), hush: nightHush(phase), camera: { x: 0, y: 60, z: 0, yaw: 0, pitch: 0, fov: 70 } } as unknown as FrameView);
  return sky;
};

describe("the Hush arriving in Real", () => {
  it("finds the last light still in the sky while it climbs", () => {
    // The hours at which the sky is half closed: the sun is down, the moon not up, the dome alone has to carry the evening.
    const half = [0.507, 0.51, 0.513, 0.516].filter((p) => { const c = hushCoverAt(nightHush(p)); return c > 0.2 && c < 0.8; });
    expect(half.length).toBeGreaterThan(1);
    for (const p of half) expect(at(p).afterglow.value as number, `phase ${p}`).toBeGreaterThan(0.6);
    for (const p of [0.25, 0.4, 0.75]) expect(at(p).afterglow.value as number, `phase ${p}`).toBeLessThan(0.02);
    expect(source("sky.ts")).toMatch(/mul\(this\.afterglow\);[^]*return mix\(ray, grey,[^;]*\.add\(last\)/);
  });
  it("comes after a rose evening, which noon and the night know nothing of", () => {
    for (const p of [0.12, 0.25, 0.38, 0.52, 0.75]) expect(at(p).evening.value as number, `phase ${p}`).toBeLessThan(0.05);
    for (const p of [0.47, 0.48, 0.49]) expect(at(p).evening.value as number, `phase ${p}`).toBeGreaterThan(0.6);
  });
  it("is darker than the evening while it hangs, and the picture goes dark only as the sky closes", () => {
    // Past this share of the Hush its sky is closed for the most part, and night may begin.
    expect(HUSH_CURTAIN).toBeLessThan(0.5); expect(hushCoverAt(SETTLE_FROM)).toBeGreaterThan(0.5);
    expect(source("air.ts")).toMatch(/curtain = \(hush: N\): N => mix\(float\(HUSH_CURTAIN\), float\(1\), hushSettled\(hush\)\)/); expect(source("air.ts")).toMatch(/hushSky\(nodes, dir\)\.mul\(curtain\(nodes\.hush\)/);
    // The camera is set by the light on the land and not by the Hush itself, so it opens as the light goes and not before:
    // from the first breath of the Hush to a closed sky it never stops down, and the setting takes no share of the Hush on its own.
    const setting = [0.47, 0.49, 0.5, 0.507, 0.513].map((p) => at(p).exposure.value as number);
    setting.forEach((v, i) => { if (i) expect(v, `setting ${i}`).toBeGreaterThanOrEqual(setting[i - 1]); });
    expect(source("post.ts").match(/const meter = pass\("meter"[^]*?\}\)\(\)\);/)![0]).not.toMatch(/hush/i);
  });
  it("draws no line along the horizon: where the land ends, the veil over it is as open as the sky behind", () => {
    // The Hush lies over the land from its first breath, but the sky closes much later. In those minutes far land would stand dark before a bright sky.
    expect(nightHush(0.47)).toBeGreaterThan(0.1); expect(hushCoverAt(nightHush(0.47))).toBeLessThan(0.1);
    expect(source("air.ts")).toMatch(/light\.addAssign\(mix\(gloom, open, end\)\.mul\(veil\.oneMinus\(\)\)\)/);
  });
  it("closes across the horizon before the zenith independently of where a ray is stored", () => {
    const { nodes } = new FrameUniforms();
    nodes.hush.value = 0.4;
    nodes.dayPhase.value = 0.51;
    const rays = new Float32Array([-1, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0]);
    const got = ask(3, [rays], r => vec4(hushCover(nodes, r.xyz), 0, 0, 0));
    expect(got[0]).toBeCloseTo(1);
    expect(got[4]).toBeCloseTo(0);
    expect(got[8]).toBe(got[0]);
  });
  it("uses the view ray in both the mist and the shafts, even in the corner of a larger target", () => {
    expect(source("post.ts").match(/hushCover\(nodes, dir\)\.mul\(0\.94\)\.oneMinus\(\)/g)?.length).toBe(2);
  });
});

describe("noon in Real", () => {
  it("lets the sun down into a meadow, or desktops, which have the most blades, would show the darkest land", () => {
    const [, sky, sun] = source("grass.ts").match(/vShade\.assign\(vec4\(deep\.mul\(mix\(float\(1\), float\(([\d.]+)\), vLight\.x\)\).*deep\.mul\(mix\(float\(0\.85\), float\(([\d.]+)\), vLight\.x\)\)\.oneMinus\(\), side, t\)\)/)!.map(Number);
    expect(sun).toBeLessThan(0.5); expect(sky).toBeLessThan(0.9); expect(sky, "some depth has to stay between the blades").toBeGreaterThan(0.5);
  });
  it("has next to no mist in the open under a high sun, and all of it at dusk, in caves and in the Hush", () => {
    // Mist greyed the sunny picture of the devices that have it, and only of those.
    expect(NOON_MIST).toBeLessThan(0.15);
    expect(source("post.ts")).toMatch(/max\(low, max\(inside, nodes\.hush\)\)\.mul\(1 - NOON_MIST\)\.add\(NOON_MIST\)/); expect(source("post.ts")).toMatch(/pool\.add\(0\.0008\)\.mul\(hazy\)/);
  });
});
