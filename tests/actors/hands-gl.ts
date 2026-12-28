/**
 * A stand-in for a WebGL 2 context that remembers what each vertex array points at, so a test can ask three's own
 * WebGL backend which numbers a draw would really read, without a browser. A deleted buffer keeps its last content for
 * the vertex arrays that still hold it, as real drivers do.
 */
import * as THREE from "three/webgpu";

export interface GlBuffer { data: ArrayLike<number> | null; dead: boolean }
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function mockRenderer(): Promise<{ renderer: THREE.WebGPURenderer; draws: GlBuffer[][]; uploads: () => number; /** Width and height of every texture upload. */ pictures: [number, number][]; /** Text of every shader. */ shaders: string[] }> {
  const world = globalThis as Any;
  for (const name of ["ImageBitmap", "HTMLImageElement", "HTMLCanvasElement", "OffscreenCanvas", "VideoFrame"]) world[name] ??= class {};
  world.self ??= world; world.requestAnimationFrame ??= () => 0; world.cancelAnimationFrame ??= () => 0;
  const ids: Record<string, number> = {}, bind: Record<number, GlBuffer> = {}, draws: GlBuffer[][] = [], pictures: [number, number][] = [], shaders: string[] = [];
  let next = 1000, bound: { slots: GlBuffer[] } = { slots: [] }, uploads = 0;
  const point = (i: number) => { bound.slots[i] = bind[gl.ARRAY_BUFFER]; }, drawn = () => { draws.push([...bound.slots]); };
  const real: Any = {
    getExtension: () => null, getSupportedExtensions: () => [], getContextAttributes: () => ({}),
    getParameter: (p: number) => (p === gl.VIEWPORT || p === gl.SCISSOR_BOX ? new Int32Array([0, 0, 64, 64]) : p === gl.VERSION ? "WebGL 2.0" : 16),
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getProgramParameter: () => true, getShaderParameter: () => true, getProgramInfoLog: () => "", getShaderInfoLog: () => "", getError: () => 0,
    getUniformBlockIndex: () => 0, getUniformLocation: () => ({}), getAttribLocation: () => 0, checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE, isContextLost: () => false,
    shaderSource: (_: unknown, text: string) => { shaders.push(text); },
    createBuffer: () => ({ data: null, dead: false }), deleteBuffer: (b: GlBuffer | null) => { if (b) b.dead = true; },
    createVertexArray: () => ({ slots: [] }), bindVertexArray: (v: { slots: GlBuffer[] } | null) => { bound = v ?? { slots: [] }; }, bindBuffer: (t: number, b: GlBuffer) => { bind[t] = b; },
    bufferData: (t: number, d: Any) => { bind[t].data = d.slice ? d.slice() : null; }, bufferSubData: (t: number, _: number, d: Any) => { if (t === gl.ARRAY_BUFFER) uploads++; if (d?.slice) bind[t].data = d.slice(); },
    texSubImage2D: (_t: number, _l: number, _x: number, _y: number, w: number, h: number) => { pictures.push([w, h]); }, vertexAttribPointer: point, vertexAttribIPointer: point, drawElements: drawn, drawElementsInstanced: drawn, drawArrays: () => undefined, drawArraysInstanced: () => undefined,
  };
  const gl: Any = new Proxy(real, { get: (t, k) => (k in t ? t[k] : typeof k !== "string" ? undefined : /^[A-Z0-9_]+$/.test(k) ? (ids[k] ??= next++) : k.startsWith("create") ? () => ({}) : () => undefined) });
  const canvas: Any = { width: 64, height: 64, style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => gl, getRootNode: () => ({}) };
  const renderer = new THREE.WebGPURenderer({ canvas, forceWebGL: true } as Any);
  await renderer.init(); renderer.setSize(64, 64, false);
  return { renderer, draws, uploads: () => uploads, pictures, shaders };
}
