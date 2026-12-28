/** A lost graphics device: whatever happens on the way back, the game either gets its picture again or says so. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three/webgpu";
import type { FrameView, StyleId } from "../../src/contract";
import type { DeviceOptions } from "../../src/render/core/device";
import { GraphicsLostError, type StyleLoader } from "../../src/render/types";

const card = vi.hoisted(() => ({ open: null as unknown as (o: unknown) => Promise<unknown> }));
vi.mock("../../src/render/core/device", () => ({ openDevice: (o: unknown) => card.open(o) }));
vi.mock("../../src/render/core/warmup", async (real) => ({ ...(await real<object>()), compileObjects: async () => undefined }));
const { RenderCore } = await import("../../src/render/core/core");

const page = { hidden: false, addEventListener() {}, removeEventListener() {}, querySelector: () => null };
beforeEach(() => {
  page.hidden = false;
  vi.useFakeTimers();
  vi.stubGlobal("document", page); vi.stubGlobal("window", { devicePixelRatio: 1 }); vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(console, "warn").mockImplementation(() => undefined); vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

type Opened = DeviceOptions & { disposed: boolean[] };
function setup(backend: "webgpu" | "webgl2" = "webgpu") {
  const opened: Opened[] = [], said: string[] = [], gl = { lost: false }, state = { refuse: 0, stuck: 0, broken: new Set<StyleId>(), drawn: [] as StyleId[] };
  card.open = async (o) => {
    if (state.refuse-- > 0) throw new Error("no adapter");
    const device = Object.assign(o as DeviceOptions, { disposed: [] as boolean[] }); opened.push(device);
    const info = { reset() {}, render: { drawCalls: 1, triangles: 1 }, memory: { textures: 0, geometries: 0 } };
    const renderer = new Proxy({ info, coordinateSystem: THREE.WebGPUCoordinateSystem } as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : () => null) });
    return { renderer, caps: { backend, compute: false, hdr: false, mobile: false, maxTextureSize: 8192 }, memory: { report: () => ({}) }, pipelines: () => 0, dispose: (again = false) => { device.disposed.push(again); } };
  };
  const loader = (id: StyleId): StyleLoader => async () => () => ({
    id, output: { depth: false, samples: 1, hdr: false }, scene: new THREE.Scene(), warm: async () => undefined, resize: () => undefined, dispose: () => undefined,
    // On a device that is gone the promises of the graphics card never end.
    create: () => (state.broken.has(id) ? Promise.reject(new Error("broken")) : state.stuck-- > 0 ? new Promise<void>(() => undefined) : Promise.resolve()),
    render: () => { state.drawn.push(id); }, objectMaterial: () => new THREE.MeshBasicNodeMaterial(),
  }) as never;
  const canvas = { clientWidth: 320, clientHeight: 180, width: 0, height: 0, getContext: () => ({ isContextLost: () => gl.lost }) } as unknown as HTMLCanvasElement;
  const forced: boolean[] = [];
  const open = (style: StyleId = "voxel", conservativeStart = false) => RenderCore.open({ canvas, style, conservativeStart, loaders: { pixel: loader("pixel"), voxel: loader("voxel"), toon: loader("toon") }, onLost: () => said.push("lost"), onShow: (id, fallback) => { said.push(id); forced.push(fallback); }, onFatal: () => said.push("fatal") });
  const start = async (style?: StyleId) => { state.stuck = 0; const wait = open(style); await vi.advanceTimersByTimeAsync(1000); return wait; };
  return { opened, said, gl, state, forced, open, start, lose: (n = opened.length - 1) => { opened[n].onLost?.("test"); } };
}
const frame: FrameView = {
  time: 0, dt: 1 / 60, dayPhase: 0.25, sunDir: { x: 0, y: 1, z: 0 }, daylight: 1, hush: 0, underwater: false, region: "", camera: { x: 0, y: 60, z: 0, yaw: 0, pitch: 0, fov: 70 },
  actors: [], drops: [], target: null, held: null, firstPerson: true,
};
const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);

describe("a lost graphics device", () => {
  it("waits for a WebGL context that the browser restores late", async () => {
    const { opened, said, gl, start, lose } = setup("webgl2"), core = await start();
    gl.lost = true; lose();
    await seconds(18);
    expect(opened.length).toBe(1);                         // nothing can be opened on a context that is gone
    expect(core.running).toBe(false);
    gl.lost = false;
    await seconds(1);
    expect(said).toEqual(["voxel", "lost", "voxel"]);
    expect(opened[0].disposed).toEqual([true]);            // the context stays for the one that follows
    expect(opened[1].forceWebGL).toBe(true);
    expect(core.running).toBe(true);
  });

  it("starts over when the new device is lost while the first style is being built", async () => {
    const { opened, said, state, start, lose } = setup(), core = await start();
    state.stuck = 1; lose();
    await seconds(1);
    expect(opened.length).toBe(2);
    lose();
    await seconds(3);
    expect(opened.length).toBe(3);
    expect(opened.map((d) => d.disposed)).toEqual([[true], [true], []]);
    expect(said).toEqual(["voxel", "lost", "voxel"]);
    expect(core.running).toBe(true);
    lose(1);                                               // an old device has nothing more to say
    await seconds(1);
    expect(opened.length).toBe(3);
  });

  it("lets the app try a fresh canvas immediately on a loss during the initial compile", async () => {
    const { opened, said, state, open, lose } = setup();
    state.stuck = 1;
    const failed = expect(open("voxel", true)).rejects.toBeInstanceOf(GraphicsLostError);
    await seconds(0.1); lose(); await seconds(0.1); await failed;
    expect([opened.length, said, opened[0].disposed]).toEqual([1, [], [false]]);
  });

  it("starts over when the very first device is lost before anything was on screen", async () => {
    const { opened, said, state, open, lose } = setup();
    state.stuck = 1;
    const wait = open();
    await seconds(0.1); lose(); await seconds(3);
    expect((await wait).running).toBe(true);
    expect([opened.length, said]).toEqual([2, ["voxel"]]);
  });

  it("asks again for an adapter that is not there yet, and stays on WebGPU", async () => {
    const { opened, said, state, start, lose } = setup();
    await start();
    state.refuse = 5; lose();
    await seconds(20);
    expect(said).toEqual(["voxel", "lost", "voxel"]);
    expect([opened.length, opened[1].webgpuOnly]).toEqual([2, true]);
  });

  it("comes back with the style that was picked in the meantime", async () => {
    const { said, state, start, lose } = setup(), core = await start();
    state.refuse = 2; lose();
    await seconds(0.3);
    expect(core.switchStyle("toon")).toBe(false);
    await seconds(5);
    expect(said).toEqual(["voxel", "lost", "toon"]);
    core.render(frame);
    expect(state.drawn[state.drawn.length - 1]).toBe("toon");
  });

  it("waits as long as it takes while nobody looks", async () => {
    const { said, opened, start, lose } = setup();
    await start();
    page.hidden = true; lose();
    await seconds(3600);
    expect([opened.length, said]).toEqual([1, ["voxel", "lost"]]);
    page.hidden = false;
    await seconds(1);
    expect(said).toEqual(["voxel", "lost", "voxel"]);
  });

  it("says so once when nothing comes back within twenty seconds, and can still be asked things", async () => {
    const { said, state, start, lose } = setup(), core = await start();
    state.refuse = 1e6; lose();
    await seconds(18);
    expect(said).toEqual(["voxel", "lost"]);
    await seconds(4);
    expect(said).toEqual(["voxel", "lost", "fatal"]);
    await seconds(60);
    expect(said).toEqual(["voxel", "lost", "fatal"]);
    core.render(frame); core.setTier("low"); await core.warmOthers();
    expect(core.switchStyle("pixel")).toBe(false);
    expect(core.stats().style).toBe("voxel");
  });

  it("falls back to the cheapest style when devices keep getting lost, and gives up in the end", async () => {
    const { said, start, lose, forced } = setup();
    await start();
    for (let i = 0; i < 3; i++) { lose(); await seconds(3); }
    expect(said).toEqual(["voxel", "lost", "voxel", "lost", "voxel", "lost", "pixel"]);
    expect(forced).toEqual([false, false, false, true]);
    for (let i = 0; i < 3; i++) { lose(); await seconds(3); }
    expect(said[said.length - 1]).toBe("fatal");
  });
});

describe("the first start", () => {
  it("fails at once when there is no graphics device at all", async () => {
    const { state, open } = setup();
    state.refuse = 1e6;
    const failed = vi.fn(); void open().catch(failed);
    await seconds(0.1);
    expect(failed).toHaveBeenCalledOnce();
  });
  it("shows another style when the wanted one cannot be built, and says which", async () => {
    const { said, state, start } = setup();
    state.broken.add("voxel");
    const core = await start();
    expect([said, core.styles.active, core.running]).toEqual([["pixel"], "pixel", true]);
  });
  it("fails when no style can be built", async () => {
    const { state, open, opened } = setup();
    for (const id of ["pixel", "voxel", "toon"] as const) state.broken.add(id);
    const failed = vi.fn(); void open().catch(failed);
    await seconds(1);
    expect(failed).toHaveBeenCalledOnce();
    expect(opened[0].disposed).toEqual([false]);
  });
});
