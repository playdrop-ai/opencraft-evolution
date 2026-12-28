/** A lost graphics device: whatever happens on the way back, the game either gets its picture again or says so. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as THREE from "three/webgpu";
import type { StyleId } from "../../src/contract";
import type { DeviceOptions } from "../../src/render/core/device";
import { type StyleLoader } from "../../src/render/types";

const card = vi.hoisted(() => ({ open: null as unknown as (o: unknown) => Promise<unknown> }));
vi.mock("../../src/render/core/device", () => ({ openDevice: (o: unknown) => card.open(o) }));
vi.mock("../../src/render/core/warmup", async (real) => ({
  ...(await real<object>()),
  compileObjects: async () => undefined,
}));
const { RenderCore } = await import("../../src/render/core/core");

const page = { hidden: false, addEventListener() {}, removeEventListener() {}, querySelector: () => null };
beforeEach(() => {
  page.hidden = false;
  vi.useFakeTimers();
  vi.stubGlobal("document", page);
  vi.stubGlobal("window", { devicePixelRatio: 1 });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Opened = DeviceOptions & { disposed: boolean[] };
function setup(backend: "webgpu" | "webgl2" = "webgpu") {
  const opened: Opened[] = [],
    said: string[] = [],
    gl = { lost: false },
    state = { refuse: 0, stuck: 0, broken: new Set<StyleId>(), drawn: [] as StyleId[] };
  card.open = async (o) => {
    if (state.refuse-- > 0) throw new Error("no adapter");
    const device = Object.assign(o as DeviceOptions, { disposed: [] as boolean[] });
    opened.push(device);
    const info = { reset() {}, render: { drawCalls: 1, triangles: 1 }, memory: { textures: 0, geometries: 0 } };
    const renderer = new Proxy(
      { info, coordinateSystem: THREE.WebGPUCoordinateSystem } as Record<string, unknown>,
      { get: (t, k: string) => (k in t ? t[k] : () => null) },
    );
    return {
      renderer,
      caps: { backend, compute: false, hdr: false, mobile: false, maxTextureSize: 8192 },
      memory: { report: () => ({}) },
      pipelines: () => 0,
      dispose: (again = false) => {
        device.disposed.push(again);
      },
    };
  };
  const loader =
    (id: StyleId): StyleLoader =>
    async () =>
    () =>
      ({
        id,
        output: { depth: false, samples: 1, hdr: false },
        scene: new THREE.Scene(),
        warm: async () => undefined,
        resize: () => undefined,
        dispose: () => undefined,
        // On a device that is gone the promises of the graphics card never end.
        create: () =>
          state.broken.has(id)
            ? Promise.reject(new Error("broken"))
            : state.stuck-- > 0
              ? new Promise<void>(() => undefined)
              : Promise.resolve(),
        render: () => {
          state.drawn.push(id);
        },
        objectMaterial: () => new THREE.MeshBasicNodeMaterial(),
      }) as never;
  const canvas = {
    clientWidth: 320,
    clientHeight: 180,
    width: 0,
    height: 0,
    getContext: () => ({ isContextLost: () => gl.lost }),
  } as unknown as HTMLCanvasElement;
  const open = (style: StyleId = "voxel", conservativeStart = false) =>
    RenderCore.open({
      canvas,
      style,
      conservativeStart,
      loaders: { pixel: loader("pixel"), voxel: loader("voxel"), toon: loader("toon") },
      onLost: () => said.push("lost"),
      onShow: (id) => said.push(id),
      onFatal: () => said.push("fatal"),
    });
  const start = async (style?: StyleId) => {
    state.stuck = 0;
    const wait = open(style);
    await vi.advanceTimersByTimeAsync(1000);
    return wait;
  };
  return {
    opened,
    said,
    gl,
    state,
    open,
    start,
    lose: (n = opened.length - 1) => {
      opened[n].onLost?.("test");
    },
  };
}
const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);
it("keeps the High choice after a WebGL2 context restoration", async () => {
  const { gl, start, lose } = setup("webgl2"),
    core = await start();
  core.setTier("high");
  expect(core.quality.tier).toBe("high");
  gl.lost = true;
  lose();
  await seconds(5);
  gl.lost = false;
  await seconds(2);
  expect(core.running).toBe(true);
  expect(core.quality.tier).toBe("high");
});
