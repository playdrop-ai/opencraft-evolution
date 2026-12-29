/**
 * The nets of sunlight under water, in the pass that lays light, shade and air together, run as the graphics card gets it (`stage-run.ts`). A diver looks at a wall. Whatever
 * is not the sun's light on it, of a lamp, of the shade or of what glows, has to come out as it would in air.
 */
import * as THREE from "three/webgpu";
import { afterAll, describe, expect, it } from "vitest";
import type { FrameView } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { Post } from "../../src/render/styles/real/post";
import { Submerged } from "../../src/render/styles/real/submerged";
import { float, vec4, type N } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import { sunDirection } from "../../src/sim/clock";
import { cameraFor, type V3 } from "./fire-rig";
import { skyOn } from "./real-sky";
import { Stages } from "./stage-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
const W = 48, H = 27, NEAR = 0.05, FAR = 300, EYE: V3 = [0.5, 80, 0.5];
const nodes = new FrameUniforms().nodes, sky = Object.assign(skyOn(buildNoiseTexture()), { cloudShade: () => float(1), clouds: () => vec4(0), cloudsPlain: () => vec4(0) });
sky.update({ time: 3, dt: 1, dayPhase: 0.25, sunDir: sunDirection(0.25), hush: 0, camera: { x: 0, y: 80, z: 0 } } as unknown as FrameView);
const flat = (...v: number[]): THREE.DataTexture => { const data = new Float32Array(W * H * 4); for (let i = 0; i < W * H; i++) data.set(v, i * 4); const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; };

/** The pass over a wall so many metres before the eye, all of one colour. `soft`: its soft light. `sun`: the share of the sun in the rest. */
class Wall {
  private readonly post: any; private readonly pixel: any; private readonly water = new Submerged(sky, nodes, float(1));
  constructor(readonly steady: boolean) {
    const view = new View(), camera = cameraFor({ eye: EYE, at: [0.5, 80, -9], w: W, h: H }), air = { outside: float(1), openness: float(1), water: this.water, mist: null, see: (c: N) => c, behind: (c: N) => c, between: () => vec4(0) };
    this.post = new Post({ quality: { ...profileFor("high", false), tier: "low", post: steady }, caps: { backend: "webgpu", hdr: false }, nodes, renderer: { hasFeature: () => false } } as never, view, sky, air as never, {} as never, null); view.update(camera, W, H, steady);
    this.water.follow({ get: (_x, y) => (y < 84 ? BLOCK.water : 0) }, { x: EYE[0], y: EYE[1], z: EYE[2] }, true, new THREE.Vector3(0, 0, -1), NEAR); this.fill(4, [1, 1, 1], [0, 0, 0], 1);
    const m = new THREE.NodeMaterial(); m.lights = m.fog = false; m.transparent = true; m.colorNode = this.post.q.lit.material.fragmentNode; this.pixel = new Stages(m, new THREE.PlaneGeometry(), camera).pixel;
    Object.assign(this.pixel.cpu.clock.renderer, { getRenderTarget: () => null, getDrawingBufferSize: (s: THREE.Vector2) => s.set(W, H), getPixelRatio: () => 1 });
  }
  private fill(far: number, color: V3, soft: V3, sun: number): void {
    const maps = { depth: flat((FAR - (NEAR * FAR) / far) / (FAR - NEAR), 0, 0, 1), color: flat(...color, 1), soft: flat(...soft, 1), aoSoft: flat(1, 1, 0, 1), way: flat(8, sun, 0, 1) }; for (const [name, map] of Object.entries(maps)) if (this.post.tex[name]) this.post.tex[name].value = map;
  }
  /** What the pass makes of it in water, over what it makes of it in air: three numbers a pixel. */
  change(far: number, color: V3, soft: V3, sun: number): number[][] {
    this.fill(far, color, soft, sun); const [air, water] = [0, 1].map((under) => {
      nodes.underwater.value = under; const given = Object.fromEntries(this.pixel.inputs.map((s: { name: string; size: number }) => [s.name, new Float32Array(W * H * s.size)])) as Record<string, Float32Array>; for (let i = 0; i < W * H; i++) given.fragCoord.set([(i % W) + 0.5, Math.floor(i / W) + 0.5, 0.5, 1], i * 4);
      return this.pixel.run(given, W * H).color.slice(0, W * H * 4) as Float32Array;
    });
    return Array.from({ length: W * H }, (_, i) => [0, 1, 2].map((c) => water[i * 4 + c] / air[i * 4 + c]));
  }
  dispose(): void { this.post.dispose(); }
}
const mean = (all: number[][], c: number): number => all.reduce((s, v) => s + v[c] / all.length, 0), still = (all: number[][]): void => { for (const v of all.flat()) expect(v).toBeCloseTo(1, 5); };

describe.each([["with steadying", true], ["without steadying", false]] as const)("nets of sunlight on a wall under water, %s", (_, steady) => {
  const wall = new Wall(steady); afterAll(() => { wall.dispose(); nodes.underwater.value = 0; });
  it("run over what the sun lights, and red goes first with the depth", () => {
    // Along one row of the picture the depth is the same, so only the nets can differ there.
    const all = wall.change(4, [30, 28, 24], [3, 3.4, 4], 1), rows = Array.from({ length: H }, (_, y) => all.slice(y * W, (y + 1) * W).map((v) => v[1])); expect(Math.max(...rows.map((r) => Math.max(...r) - Math.min(...r)))).toBeGreaterThan(0.05); expect(Math.min(...all.flat())).toBeGreaterThan(0.3); expect(mean(all, 0)).toBeLessThan(mean(all, 1));
  });
  it("leave shade alone", () => { still(wall.change(4, [3, 3.4, 4], [3, 3.4, 4], 0)); });
  // Without steadying lamps are part of the soft light already, which the test before this one asks for.
  if (steady) it("leave a lamp and what glows alone, beside no sun at all", () => { still(wall.change(4, [30, 19, 8], [3, 3.4, 4], 0)); });
  it("leave what a diver holds alone", () => { still(wall.change(0.6, [30, 28, 24], [3, 3.4, 4], 1)); });
});
