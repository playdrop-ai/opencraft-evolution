/**
 * WebGL 2: land that streams away has to leave the graphics card. The renderer is the real one; only the context is a
 * stand-in, which keeps books the way a driver does: a deleted buffer stays as long as a vertex array points to it.
 */
import { beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three/webgpu";
import type { MeshBucket, RegionMesh } from "../../src/contract";
import { createArrayTexture } from "../../src/art/textures";
import { openDevice, type Device } from "../../src/render/core/device";
import { TerrainStore } from "../../src/render/core/terrain";

interface Buf { data: ArrayBufferView | null; dead: boolean }
interface Vao { slots: (Buf | null)[]; element: Buf | null; dead: boolean }

function context() {
  const names: Record<string, number> = {}; let next = 1000;
  const buffers = new Set<Buf>(), vaos = new Set<Vao>(), faults: string[] = [], draws: Buf[][] = [], bound: Record<number, Buf | null> = {}, textures: Record<number, object | null> = {};
  const plain: Vao = { slots: [], element: null, dead: false }; let vao: Vao = plain, renderbuffer: object | null = null;
  const drawn = (): void => {
    if (!vao.element?.data) faults.push("an indexed draw without an index");
    for (const b of vao.slots) if (b?.dead) faults.push("a draw from a buffer that was deleted");
    draws.push(vao.slots.map((b) => b!));
  };
  const at = (target: number): Buf | null => (target === gl.ELEMENT_ARRAY_BUFFER ? vao.element : bound[target] ?? null);
  const point = (i: number): void => { vao.slots[i] = bound[gl.ARRAY_BUFFER] ?? null; };
  const real: Record<string, unknown> = {
    getExtension: () => null, getSupportedExtensions: () => [], getContextAttributes: () => ({}), isContextLost: () => false, getError: () => 0,
    getParameter: (p: number) => p === gl.VIEWPORT || p === gl.SCISSOR_BOX ? new Int32Array([0, 0, 64, 64]) : p === gl.VERSION ? "WebGL 2.0" : p === gl.ARRAY_BUFFER_BINDING ? at(gl.ARRAY_BUFFER) : p === gl.ELEMENT_ARRAY_BUFFER_BINDING ? at(gl.ELEMENT_ARRAY_BUFFER)
      : p === gl.UNIFORM_BUFFER_BINDING ? at(gl.UNIFORM_BUFFER) : p === gl.RENDERBUFFER_BINDING ? renderbuffer : p === gl.TEXTURE_BINDING_2D ? textures[gl.TEXTURE_2D] ?? null : p === gl.TEXTURE_BINDING_3D ? textures[gl.TEXTURE_3D] ?? null : p === gl.TEXTURE_BINDING_2D_ARRAY ? textures[gl.TEXTURE_2D_ARRAY] ?? null : 16,
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }), getProgramParameter: () => true, getShaderParameter: () => true, getProgramInfoLog: () => "", getShaderInfoLog: () => "",
    getUniformBlockIndex: () => 0, getUniformLocation: () => ({}), getAttribLocation: () => 0, checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE,
    createBuffer: () => { const b: Buf = { data: null, dead: false }; buffers.add(b); return b; }, deleteBuffer: (b: Buf | null) => { if (!b) return; b.dead = true; if (vao.element === b) vao.element = null; vao.slots = vao.slots.map((s) => (s === b ? null : s)); },
    createVertexArray: () => { const v: Vao = { slots: [], element: null, dead: false }; vaos.add(v); return v; }, deleteVertexArray: (v: Vao | null) => { if (!v) return; v.dead = true; vaos.delete(v); if (vao === v) vao = plain; },
    bindVertexArray: (v: Vao | null) => { if (v?.dead) faults.push("a deleted vertex array was bound"); vao = v ?? plain; },
    bindBuffer: (t: number, b: Buf | null) => { if (t === gl.ELEMENT_ARRAY_BUFFER) vao.element = b; else bound[t] = b; },
    bufferData: (t: number, d: ArrayBufferView | number) => { const b = at(t); if (b) b.data = typeof d === "number" ? new Uint8Array(d) : (d as Uint8Array).slice(); },
    bufferSubData: (t: number, offset: number, d: Uint32Array, from = 0, count = d.length) => { const b = at(t); if (!b?.data) { faults.push("an update of nothing"); return; } (b.data as Uint32Array).set(d.subarray(from, from + count), offset / d.BYTES_PER_ELEMENT); },
    vertexAttribPointer: point, vertexAttribIPointer: point, drawElements: drawn, drawElementsInstanced: drawn,
    bindTexture: (t: number, x: object | null) => { textures[t] = x; }, bindRenderbuffer: (_: number, r: object | null) => { renderbuffer = r; },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const gl: any = new Proxy(real, { get: (t, k) => (typeof k !== "string" ? undefined : k in t ? t[k] : /^[A-Z0-9_]+$/.test(k) ? (names[k] ??= next++) : k.startsWith("create") ? () => ({ k }) : () => undefined) });
  const held = (): Buf[] => [...buffers].filter((b) => !b.dead || [...vaos].some((v) => v.element === b || v.slots.includes(b)));
  return { gl, faults, draws, vaos, held };
}

beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  for (const name of ["ImageBitmap", "HTMLImageElement", "HTMLCanvasElement", "OffscreenCanvas", "VideoFrame", "HTMLVideoElement"]) g[name] ??= class {};
  g.self ??= g; g.requestAnimationFrame ??= () => 0; g.cancelAnimationFrame ??= () => 0; g.window ??= g;
});
it.each([null, { isContextLost: () => true }])("reports a refused or lost WebGL 2 context before Three reads its extensions (%#)", async (gl) => {
  const requests: string[] = [];
  const canvas = { getContext(kind: string) { requests.push(kind); return gl; } } as unknown as HTMLCanvasElement;
  await expect(openDevice({ canvas, forceWebGL: true })).rejects.toMatchObject({ name: "NotSupportedError" });
  expect(requests).toEqual(["webgl2"]);
});

async function open(): Promise<ReturnType<typeof context> & { device: Device; canvas: HTMLCanvasElement }> {
  const c = context(), canvas = { width: 64, height: 64, style: {}, addEventListener() {}, removeEventListener() {}, getContext: () => c.gl, getRootNode: () => ({}) } as unknown as HTMLCanvasElement;
  const device = await openDevice({ canvas, forceWebGL: true });
  device.renderer.setSize(64, 64, false);
  return { ...c, device, canvas };
}
const eye = (): THREE.PerspectiveCamera => { const c = new THREE.PerspectiveCamera(170, 1, 0.05, 400); c.position.set(16, 120, 16); c.lookAt(16, 0, 16.01); c.updateMatrixWorld(); return c; };
const empty = (): MeshBucket => ({ data: new Uint32Array(0), index: new Uint32Array(0), quads: 0 });
function land(version: number, seed: number, size = 60): RegionMesh {
  const data = new Uint32Array(size * 16), index = new Uint32Array(size * 6);
  for (let i = 0; i < size; i++) {
    for (let c = 0; c < 4; c++) data.set([(((i % 30) + (c === 1 || c === 2 ? 1 : 0)) * 16) | (((i % 7) + (c > 1 ? 1 : 0)) * 16 << 10) | ((40 * 16) << 20), 1 | (2 << 16), i === 5 ? seed : 0xf000, i], i * 16 + c * 4);
    index.set([0, 1, 2, 0, 2, 3].map((k) => k + i * 4), i * 6);
  }
  return { rx: 0, rz: 0, version, minY: 0, maxY: 64, opaque: { data, index, quads: size }, cutout: empty(), glass: empty(), liquid: empty() };
}

describe("a long walk on WebGL 2", () => {
  it("frees the buffers and vertex arrays of land that has streamed away", async () => {
    const { device, vaos, held, faults } = await open(), store = new TerrainStore(), camera = eye();
    // Two styles share the land, as in the game.
    const scenes = [new THREE.Scene(), new THREE.Scene()], views = scenes.map((scene) => store.createView({ scene, materials: { opaque: new THREE.MeshBasicNodeMaterial() } }));
    const step = (i: number): void => { store.setRegion({ ...land(1, i), rx: 0, rz: i % 2 }); if (i) store.removeRegion(0, (i + 1) % 2); views.forEach((v, k) => { v.cull(camera); device.renderer.render(scenes[k], camera); }); store.removeRegion(0, i % 2); };
    for (let i = 0; i < 6; i++) step(i);
    const before = { vaos: vaos.size, buffers: held().length, bytes: device.memory.report().buffersMB };
    for (let i = 6; i < 206; i++) step(i);
    expect({ vaos: vaos.size, buffers: held().length, bytes: device.memory.report().buffersMB }).toEqual(before);
    expect(device.memory.report().vertexArrays).toBe(vaos.size);
    expect(faults).toEqual([]);
  });

  it("sends a dug block without a new vertex array", async () => {
    const { device, faults, draws, vaos } = await open(), store = new TerrainStore(), camera = eye(), scene = new THREE.Scene(), view = store.createView({ scene, materials: { opaque: new THREE.MeshBasicNodeMaterial() } });
    const frame = (): void => { view.cull(camera); device.renderer.render(scene, camera); };
    store.setRegion(land(1, 1)); frame();
    store.setRegion(land(2, 2, 61)); frame();          // makes room
    const arrays = vaos.size;
    for (let i = 3; i < 20; i++) { store.setRegion(land(i, i, 61 + (i % 5))); frame(); expect(((draws[draws.length - 1][0].data as Uint32Array))).toContain(i); }
    expect(vaos.size).toBe(arrays);
    expect(faults).toEqual([]);
  });

  // Binding an index writes into the vertex array that is bound. A mesh that changes but shows nothing yet has its index
  // sent between two draws of one other geometry, and the second of those would then have no index left.
  for (const [what, late] of [["changes", false], ["is new", true]] as const) it(`keeps the index of the mesh before when one with no copies to draw ${what}`, async () => {
    const { device, faults, draws } = await open(), scene = new THREE.Scene(), camera = eye(), material = new THREE.MeshBasicNodeMaterial();
    const geometry = (): THREE.BufferGeometry => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Uint32Array(16).fill(7), 4)); g.setIndex([0, 1, 2]); return g; };
    const add = (g: THREE.BufferGeometry, order: number): THREE.Mesh => { const m = new THREE.Mesh(g, material); m.frustumCulled = false; m.renderOrder = order; scene.add(m); return m; };
    const twice = geometry(), quiet = geometry();
    add(twice, 0); const between = add(quiet, 1); add(twice, 2); between.count = 0;
    between.visible = !late;
    device.renderer.render(scene, camera); device.renderer.render(scene, camera);
    const before = draws.length;
    between.visible = true; quiet.index!.needsUpdate = true;
    device.renderer.render(scene, camera);
    expect(draws.length).toBe(before + 2);
    expect(faults).toEqual([]);
  });

  it("gives a mesh a new vertex array when another owner freed a buffer that both use", async () => {
    const { device, faults, draws } = await open(), camera = eye(), scene = new THREE.Scene();
    const shared = new THREE.BufferAttribute(new Uint32Array(16).fill(7), 4), make = (): THREE.Mesh => { const g = new THREE.BufferGeometry(); g.setAttribute("position", shared); g.setIndex([0, 1, 2]); const m = new THREE.Mesh(g, new THREE.MeshBasicNodeMaterial()); m.frustumCulled = false; scene.add(m); return m; };
    const a = make(), b = make();
    device.renderer.render(scene, camera);
    scene.remove(b); b.geometry.dispose();                // three deletes the shared buffer with it
    device.renderer.render(scene, camera);
    expect(a.geometry.getAttribute("position")).toBe(shared);
    expect(draws[draws.length - 1][0].dead).toBe(false);
    expect(faults).toEqual([]);
  });
});

describe("a context that outlives its renderer", () => {
  it("is not thrown away while another device follows, which starts to count at nothing", async () => {
    const { device, canvas } = await open(), calls: string[] = [], lose = () => calls.push("lost for good");
    (device.renderer.backend as unknown as { extensions: { extensions: Record<string, unknown> } }).extensions.extensions.WEBGL_lose_context = { loseContext: lose };
    const store = new TerrainStore(), scene = new THREE.Scene(), view = store.createView({ scene, materials: { opaque: new THREE.MeshBasicNodeMaterial() } }), camera = eye();
    store.setRegion(land(1, 1)); view.cull(camera); device.renderer.render(scene, camera);
    device.dispose(true);
    expect(calls).toEqual([]);
    const next = await openDevice({ canvas, forceWebGL: true });
    expect(next.memory.report().totalMB).toBe(0);
    // For good means for good: without another device the context goes, or its memory would stay.
    (next.renderer.backend as unknown as { extensions: { extensions: Record<string, unknown> } }).extensions.extensions.WEBGL_lose_context = { loseContext: lose };
    next.dispose();
    expect(calls).toEqual(["lost for good"]);
  });

  it("is left alone by a look that was still being built for the device before", async () => {
    const c = context(), calls: string[] = [], gl = new Proxy(c.gl, { get: (t, k) => { const v = t[k]; return typeof v === "function" ? (...a: unknown[]) => { calls.push(String(k)); return v(...a); } : v; } });
    const canvas = { width: 64, height: 64, style: {}, addEventListener() {}, removeEventListener() {}, getContext: () => gl, getRootNode: () => ({}) } as unknown as HTMLCanvasElement;
    const picture = { name: "late", size: 4, layers: 2, srgb: true, filter: "nearest" as const, levels: [4, 2, 1].map((n) => new Uint8Array(n * n * 4 * 2)) };
    const first = await openDevice({ canvas, forceWebGL: true });
    createArrayTexture(picture, first.renderer);
    expect(calls).toContain("bindTexture");
    first.dispose(true); await openDevice({ canvas, forceWebGL: true });
    calls.length = 0; createArrayTexture(picture, first.renderer);
    expect(calls).toEqual([]);
  });

  it("is asked back when it is lost between two devices, or no browser would restore it", async () => {
    const page = new EventTarget(), c = context(), goes = (): boolean => { const e = new Event("webglcontextlost", { cancelable: true }); page.dispatchEvent(e); return e.defaultPrevented; };
    const canvas = Object.assign(page, { width: 64, height: 64, style: {}, getContext: () => c.gl, getRootNode: () => ({}) }) as unknown as HTMLCanvasElement;
    const first = await openDevice({ canvas, forceWebGL: true });
    first.dispose(true);
    expect(goes()).toBe(true);
    const next = await openDevice({ canvas, forceWebGL: true });
    next.dispose();
    expect(goes()).toBe(false);                           // nobody wants it any more
  });
});

describe("the shadow map that three makes", () => {
  it("spends one byte a texel on the colour nobody looks at, and keeps its depth", async () => {
    const { device, faults } = await open(), scene = new THREE.Scene(), camera = eye(), sun = new THREE.DirectionalLight();
    sun.castShadow = true; sun.shadow.mapSize.set(512, 512);
    const box = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4), new THREE.MeshLambertNodeMaterial()); box.castShadow = box.receiveShadow = true; box.position.set(16, 0, 16);
    scene.add(sun, box);
    device.renderer.render(scene, camera);
    const map = sun.shadow.map as unknown as THREE.RenderTarget;
    expect([map.width, map.texture.format, map.depthTexture?.image.width]).toEqual([512, THREE.RedFormat, 512]);
    expect(faults).toEqual([]);
  });
});
