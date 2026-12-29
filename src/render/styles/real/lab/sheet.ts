/**
 * Page to set the light of Real by: tools/light-sheet.html. Known cards and balls under a known sky, and what the
 * camera makes of them. `?hour=noon|autumn|dusk|night|overcast|cave`, `?view=` one of VIEWS, or `time`, `look` and `pos` as everywhere.
 * `__light.read()` gives for each card the light it sends (scene units) and the colour on the screen.
 */
import * as THREE from "three/webgpu";
import type { FrameView } from "../../../../contract";
import type { SceneLayer } from "../../../types";
import { RenderCore, installCapture, readCaptureParams, skyAt } from "../../../core/index";
import { rgbaStride } from "../../../core/rows";
import { cell } from "../cell";
import { useCell } from "../surface";
import { Fn, cameraViewMatrix, normalLocal, normalize, transformNormalToView, vec3, vec4, type N } from "../tsl";
import { FLOOR, VIEWS, stage, type ViewName } from "./stage";

/** Phase of the day for each named hour, and how much cloud covers it. The arc of the sun leans: noon stands 51 degrees high, 17:00 in autumn 14. */
export const HOURS = { noon: [0.25, 0], autumn: [0.459, 0], dusk: [0.497, 0], blue: [0.53, 0], night: [0.75, 0], overcast: [0.25, 1], cave: [0.25, 0] } as const;

const row = (i: number): N => vec3(cameraViewMatrix.element(0).element(i), cameraViewMatrix.element(1).element(i), cameraViewMatrix.element(2).element(i));
/** Matter with exactly this albedo, without the unevenness that skin and cloth of the game get. */
function exact(name: string, color: readonly number[], rough: number, metal: number, nodes: Parameters<typeof useCell>[1], light: THREE.Vector4): THREE.Material {
  const m = new THREE.MeshStandardNodeMaterial(); m.name = `lab-${name}`; m.fog = false;
  m.colorNode = Fn(() => {
    const v = normalize(transformNormalToView(normalLocal)), n = normalize(v.x.mul(row(0)).add(v.y.mul(row(1))).add(v.z.mul(row(2)))).toVar();
    cell.sky.assign(light.x); cell.lamp.assign(vec3(light.y, light.z, light.w)); cell.open.assign(1); cell.thin.assign(0); cell.relief.assign(1); cell.normal.assign(n); cell.face.assign(n); cell.rough.assign(rough); cell.metal.assign(metal); cell.glow.assign(vec3(0));
    return vec4(vec3(...(color as [number, number, number])), 1);
  })();
  useCell(m, nodes);
  return m;
}
const grey = (v: number): number[] => [v, v, v];
/** name, albedo, roughness, metal, place, shape. Cards lie flat (`flat`) or stand upright and look to the south (`up`). */
const THINGS: readonly [string, readonly number[], number, number, readonly [number, number, number], "flat" | "up" | "ball"][] = [
  ["grey18", grey(0.18), 1, 0, [-2.6, 1.02, 1.2], "flat"], ["white80", grey(0.8), 1, 0, [-1.7, 1.02, 1.2], "flat"], ["black4", grey(0.04), 1, 0, [-0.8, 1.02, 1.2], "flat"],
  ["grey18up", grey(0.18), 1, 0, [-2.6, 1.45, 0.4], "up"], ["white80up", grey(0.8), 1, 0, [-1.7, 1.45, 0.4], "up"], ["black4up", grey(0.04), 1, 0, [-0.8, 1.45, 0.4], "up"],
  ["chrome", [0.55, 0.55, 0.55], 0.04, 1, [0.35, 1.4, 0.7], "ball"], ["matt18", grey(0.18), 1, 0, [1.35, 1.4, 0.7], "ball"], ["skin", [0.38, 0.215, 0.145], 0.48, 0, [2.35, 1.4, 0.7], "ball"], ["skinDark", [0.105, 0.055, 0.035], 0.45, 0, [3.35, 1.4, 0.7], "ball"], ["plastic", [0.25, 0.02, 0.015], 0.25, 0, [4.3, 1.4, 0.7], "ball"],
];
/** The same cards on the floor of the dark room. */
const INSIDE: typeof THINGS = [["grey18in", grey(0.18), 1, 0, [18.6, 1.02, -15.6], "flat"], ["white80in", grey(0.8), 1, 0, [19.5, 1.02, -15.6], "flat"], ["matt18in", grey(0.18), 1, 0, [20.6, 1.4, -15.6], "ball"]];
/** Places on the land that are read as well: name, point, and the way its face looks. */
const LAND: readonly [string, readonly [number, number, number]][] = [["dirt side", [-5.5, 1.5, -0.99]], ["dirt top", [-5.5, 2, -1.5]], ["turf top", [-4.5, 2, -1.5]], ["stone side", [-3.5, 1.5, -0.99]], ["limestone side", [-2.5, 1.5, -0.99]], ["sand top", [-3.5, 1, 3.5]], ["grass", [-1.5, 1.02, 4.6]]];

const params = readCaptureParams(), query = new URLSearchParams(location.search), hour = (query.get("hour") ?? "noon") as keyof typeof HOURS;
const name = (query.get("view") ?? (hour === "cave" ? "cave" : "cards")) as ViewName, view = VIEWS[name], rad = Math.PI / 180;
const [phaseOf, cover] = HOURS[hour], phase = params.time ?? phaseOf;
const cam = { x: params.x ?? view.at[0], y: params.y ?? view.at[1], z: params.z ?? view.at[2], yaw: params.yaw ?? view.look[0] * rad, pitch: params.pitch ?? view.look[1] * rad, fov: params.fov ?? 55 };
const world = stage(hour === "cave"), canvas = document.querySelector<HTMLCanvasElement>("#game")!, note = document.querySelector<HTMLElement>("#note")!;

const spots = [...THINGS.map(([n, , , , p, shape]) => [n, [p[0], p[1] + FLOOR, p[2] + (shape === "ball" ? 0.28 : 0.01)]] as const), ...INSIDE.map(([n, , , , p, shape]) => [n, [p[0], p[1] + FLOOR, p[2] + (shape === "ball" ? 0.28 : 0)]] as const), ...LAND.map(([n, p]) => [n, [p[0], p[1] + FLOOR, p[2]]] as const)];
const things: SceneLayer = {
  attach(_style, root, ctx): void {
    const flat = new THREE.BoxGeometry(0.78, 0.03, 0.62), up = new THREE.BoxGeometry(0.78, 0.7, 0.03), ball = new THREE.SphereGeometry(0.4, 64, 40);
    for (const [n, color, rough, metal, p, shape] of [...THINGS, ...INSIDE]) {
      // Like the game's actors these samples receive the actual sky and
      // block light at their position, including on the fallback renderer.
      const pos = new THREE.Vector3(p[0], p[1] + FLOOR, p[2]);
      const light = ctx.lightAt(pos.x, pos.y, pos.z);
      const o = new THREE.Mesh(shape === "ball" ? ball : shape === "up" ? up : flat, exact(n, color, rough, metal, ctx.nodes, light));
      o.position.copy(pos); o.name = n; o.castShadow = true; o.layers.enable(1); root.add(o);
    }
  },
  update(): void { /* nothing moves */ },
};

function frame(dt: number, clock: number): FrameView {
  return { time: clock, dt, dayPhase: phase, ...skyAt(phase), hush: 0, underwater: false, region: "Mossfold", camera: cam, actors: [], drops: [], target: null, held: null, firstPerson: true };
}
const core = await RenderCore.open({ canvas, style: params.style ?? "real", tier: params.tier ?? "high", forceWebGL: params.backend === "webgl", onFatal: (m) => { note.textContent = m; } });
core.setWorld(world); core.addLayer(things);
for (const [rx, rz] of world.all()) core.setRegion(world.mesh(rx, rz));
core.hold({ clock: params.clock ?? 12 });
let shown: () => void; const ready = new Promise<void>((done) => { shown = done; });
installCapture(core, ready);

/* eslint-disable @typescript-eslint/no-explicit-any */
const inner = core as any, real = (): any => core.styles.get("real");
let drawn = 0, last = performance.now(), clock = 0;
function tick(now: number): void {
  requestAnimationFrame(tick);
  if (!core.due(now)) return;
  const dt = Math.min(0.05, (now - last) / 1000); last = now; clock += dt;
  if (real()?.sky) { real().sky.overcastWish = cover; real().shadows.still = true; }
  core.render(frame(dt, clock));
  if (++drawn === 8) shown();
}
requestAnimationFrame(tick);

export interface Reading { name: string; at: [number, number]; light: number[]; screen: number[] }
Object.assign(window, { __light: {
  core, real,
  /** Light in scene units before the camera, and the finished picture (sRGB 0..255), at each named place that is in view. */
  async read(): Promise<{ exposure: number; readings: Reading[] }> {
    const { post } = real(), r = inner.device.renderer, t: THREE.RenderTarget = post.steady ? post.history[post.flip] : post.scene, picture = (await core.readPicture())!;
    // A copy as plain floats: small and packed kinds of texture cannot all be read back.
    const light = post.steady ? new Uint16Array((await r.readRenderTargetPixelsAsync(t, 0, 0, t.width, t.height)).buffer) : null, wide = light ? rgbaStride(light, t.width, t.height) : 0, eye = inner.camera as THREE.PerspectiveCamera;
    const m = new Float32Array(4); const meter = new Uint16Array((await r.readRenderTargetPixelsAsync(post.meter[post.meterFlip], 0, 0, 1, 1)).buffer); m[0] = THREE.DataUtils.fromHalfFloat(meter[0]);
    const readings = spots.flatMap(([n, p]) => {
      const v = new THREE.Vector3(...(p as [number, number, number])).project(eye); if (v.z > 1 || v.z < -1 || !Number.isFinite(v.z) || Math.abs(v.x) >= 1 || Math.abs(v.y) >= 1) return [];
      const u = v.x * 0.5 + 0.5, w = v.y * -0.5 + 0.5, sum = [0, 0, 0], show = [0, 0, 0]; let k = 0;
      const px = Math.floor(u * t.width), py = Math.floor(w * t.height);
      const sx = picture.width / t.width, sy = picture.height / t.height, half = 3;
      if (px < half || py < half || px + half >= t.width || py + half >= t.height) return [];
      for (let y = -half; y <= half; y++) for (let x = -half; x <= half; x++) {
        // readPicture is always upright. Raw WebGL readbacks start at the bottom.
        if (light) {
          const row = core.caps.backend === "webgl2" ? t.height - 1 - (py + y) : py + y;
          const i = row * wide + (px + x) * 4;
          for (let c = 0; c < 3; c++) sum[c] += THREE.DataUtils.fromHalfFloat(light[i + c]);
        }
        const line = picture.data.length / picture.height;
        const j = Math.floor((py + y + 0.5) * sy) * line + Math.floor((px + x + 0.5) * sx) * 4;
        for (let c = 0; c < 3; c++) show[c] += picture.data[j + c];
        k++;
      }
      return [{ name: n as string, at: [px, py] as [number, number], light: sum.map((s) => s / k), screen: show.map((s) => Math.round(s / k)) }];
    });
    return { exposure: m[0], readings };
  },
} });
