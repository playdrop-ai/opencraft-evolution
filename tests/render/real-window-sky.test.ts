/**
 * The sky through a window of Real. Behind the last land stands a bowl from eye level down (`core/backdrop.ts`), and the air has to turn it into the sky that it hides. The air also knows how
 * little sky there is around an eye in a room. Where that dimmed the end of the land as well, a dark strip with an edge like a ruler lay under the horizon of every window.
 * The last pass of the solid world runs here as the graphics card gets it.
 */
import * as THREE from "three/webgpu";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FrameView, WorldView } from "../../src/contract";
import { Backdrop } from "../../src/render/core/backdrop";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { landEndAt } from "../../src/render/core/hush";
import { profileFor } from "../../src/render/core/quality";
import { skyAt } from "../../src/render/core/sky-clock";
import { skyRule } from "../../src/render/core/sky-rule";
import { Surroundings, cameraOpen, landReach } from "../../src/render/core/surroundings";
import { Air } from "../../src/render/styles/real/air";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { Post } from "../../src/render/styles/real/post";
import { float } from "../../src/render/styles/real/tsl";
import { View } from "../../src/render/styles/real/view";
import type { RenderContext, StyleRenderer } from "../../src/render/types";
import { cameraFor, luma, type V3 } from "./fire-rig";
import { skyOn } from "./real-sky";
import { Stages } from "./stage-run";

/* eslint-disable @typescript-eslint/no-explicit-any */
const W = 16, H = 26, EYE: V3 = [328.5, 85.62, 108.5], REACH = profileFor("high", false).viewDistance, NOON = 0.25;
const nodes = new FrameUniforms().nodes, sky = skyOn(buildNoiseTexture()), before = { open: cameraOpen.value as number, reach: landReach.value as number };
const hour = (dayPhase: number): void => { const now = { time: 3, dt: 1, dayPhase, ...skyAt(dayPhase), hush: 0, camera: { x: EYE[0], y: EYE[1], z: EYE[2] } } as unknown as FrameView; skyRule.update(now); sky.update(now); nodes.dayPhase.value = dayPhase; };
beforeAll(() => { nodes.viewDistance.value = REACH; landReach.value = REACH; hour(NOON); });
afterAll(() => { cameraOpen.value = before.open; landReach.value = before.reach; });

/** How far the bowl stands from an eye under a roof high over the land. */
function bowl(): number {
  const around = new Surroundings(), drop = new Backdrop(around), root = new THREE.Group(), style = { id: "real", objectMaterial: () => new THREE.MeshBasicNodeMaterial() } as unknown as StyleRenderer;
  drop.attach(style, root, { quality: { viewDistance: REACH }, world: { top: () => 50, isLoaded: () => true } as unknown as WorldView } as unknown as RenderContext);
  around.inside = true; drop.update("real", { camera: { x: EYE[0], y: EYE[1], z: EYE[2] } } as unknown as FrameView);
  const { scale } = root.children[0]; drop.dispose(); return scale.x;
}

/** The solid world with its air and sky, for an eye that looks level over black land. */
class Window {
  readonly dirs: V3[] = [];
  private readonly view = new View(); private readonly camera = cameraFor({ eye: EYE, at: [EYE[0], EYE[1], EYE[2] - 1], w: W, h: H });
  private readonly air = new Air(sky, nodes); private readonly post: any; private readonly pixel: any; private readonly depth = new THREE.DataTexture(new Float32Array(W * H * 4), W, H, THREE.RGBAFormat, THREE.FloatType);
  constructor() {
    this.post = new Post({ quality: profileFor("high", false), caps: { backend: "webgpu", hdr: false }, nodes, renderer: { hasFeature: () => true } } as never, this.view, sky, this.air, { quick: () => float(1), visible: () => float(1) } as never, null);
    this.view.update(this.camera, W, H, true); const { x, y } = this.view.shift.value as THREE.Vector2, tan = Math.tan((this.camera.fov * Math.PI) / 360);
    for (let i = 0; i < W * H; i++) this.dirs.push(new THREE.Vector3(((((i % W) + 0.5) / W + x) * 2 - 1) * tan * (W / H), (1 - ((Math.floor(i / W) + 0.5) / H + y) * 2) * tan, -1).normalize().toArray() as V3);
    const flat = (...v: number[]): THREE.DataTexture => { const t = new THREE.DataTexture(Float32Array.of(...v), 1, 1, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; };
    for (const [name, map] of Object.entries({ depth: this.depth, color: flat(0, 0, 0, 1), soft: flat(0, 0, 0, 1), way: flat(8, 0, 0, 1), aoSoft: flat(1, 1, 0, 1), mistSoft: flat(0, 0, 0, 1) })) this.post.tex[name].value = map;
    const m = new THREE.NodeMaterial(); m.lights = m.fog = false; m.transparent = true; m.colorNode = this.post.q.lit.material.fragmentNode; this.pixel = new Stages(m, new THREE.PlaneGeometry(), this.camera).pixel;
    Object.assign(this.pixel.cpu.clock.renderer, { getRenderTarget: () => null, getDrawingBufferSize: (s: THREE.Vector2) => s.set(W, H), getPixelRatio: () => 1 });
  }
  /** Brightness of every pixel. `away`: metres to what stands in a direction, null for the bare sky. `open`: sky around the eye by its rays, `lit`: by the light that floods in. */
  draw(away: (dir: V3) => number | null, open: number, lit: number): number[] {
    const { near, far } = this.camera, depth = this.depth.image.data as Float32Array; this.dirs.forEach((d, i) => { const metres = away(d); depth.set([metres === null ? 1 : (far - (near * far) / (metres * -d[2])) / (far - near), 0, 0, 1], i * 4); });
    this.depth.needsUpdate = true; this.air.openness.value = open; cameraOpen.value = lit;
    const given = Object.fromEntries(this.pixel.inputs.map((s: { name: string; size: number }) => [s.name, new Float32Array(W * H * s.size)])); for (let i = 0; i < W * H; i++) given.fragCoord?.set([(i % W) + 0.5, Math.floor(i / W) + 0.5, 0.5, 1], i * 4);
    const { color } = this.pixel.run(given, W * H); return Array.from({ length: W * H }, (_, i) => luma(color, i * 4));
  }
}

describe("the horizon in a window", () => {
  const RADIUS = bowl(), at = new Window(), bare = (): null => null, behind = (d: V3): number | null => (d[1] < 0 ? RADIUS : null), under = at.dirs.flatMap((d, i) => (d[1] < 0 ? [i] : []));
  /** Where the bowl stands past the end of the land. Farther down it bends back under the eye, and there is always ground before it. */
  const past = under.filter((i) => landEndAt(RADIUS * Math.hypot(at.dirs[i][0], at.dirs[i][2]), REACH) === 1);
  /** The row of pixels right above the horizon and the one right below it. */
  const rows = [under[0] - W, under[0]].map((from) => Array.from({ length: W }, (_, i) => from + i));

  it("has no strip below it: the bowl behind the land looks like the sky that it hides, from a dark room to the open", () => {
    expect(RADIUS).toBeGreaterThan(REACH); expect(past.length).toBeGreaterThan(W * 6);
    for (const phase of [NOON, 0.03, 0.75]) {
      hour(phase);
      for (const [open, lit] of [[0, 0.3], [0, 1], [0.02, 0.5], [0.06, 1], [0.12, 1], [1, 1]]) {
        const own = at.draw(bare, open, lit), got = at.draw(behind, open, lit), told = `${phase}, ${open}, ${lit}`;
        for (const i of past) expect(Math.abs(got[i] / own[i] - 1), told).toBeLessThan(2e-3);
        // By day the country at the horizon is as bright as the air over it.
        if (phase === NOON) rows[0].forEach((above, i) => { expect(got[rows[1][i]] / got[above], told).toBeGreaterThan(0.75); expect(got[rows[1][i]] / got[above], told).toBeLessThan(1.25); });
      }
    }
    hour(NOON);
  }, 60000);

  it("gets the whole of its sky wherever land gives way to it, and only the haze before that land is as dim as the room", () => {
    for (const share of [0.84, 0.87, 0.9, 0.93]) {
      const land = (d: V3): number | null => (d[1] < 0 ? (REACH * share) / Math.hypot(d[0], d[2]) : null), end = landEndAt(share, 1), own = at.draw(bare, 0, 1), room = at.draw(land, 0, 1), open = at.draw(land, 1, 1);
      expect(end).toBeGreaterThan(0.1); expect(end).toBeLessThan(0.99);
      for (const i of rows[1]) { expect(room[i] / own[i], `${share}`).toBeGreaterThan(end * 0.98); expect(room[i] / open[i], `${share}`).toBeLessThan(1.001); }
    }
  }, 60000);

  it("lets no day into the ground: where no light comes in at all the end of sight is as dark as ever", () => {
    const day = at.draw(behind, 1, 1), cave = at.draw(behind, 0, 0); for (const i of under) expect(cave[i]).toBeLessThan(0.01 * day[i]);
  }, 60000);
});
