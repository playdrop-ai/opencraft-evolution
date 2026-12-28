/** The memory report has to give the sums that one gets by hand from the calls that make and free textures and buffers. */
import { describe, expect, it } from "vitest";
import { Ledger } from "../../src/render/core/ledger";

describe("the memory report on WebGPU", () => {
  const card = () => {
    let gone = 0;
    const device = { createTexture: () => ({ destroy: () => { gone++; } }), createBuffer: () => ({ destroy: () => { gone++; } }) } as unknown as GPUDevice;
    return { device, ledger: Ledger.ofWebGPU(device), gone: () => gone };
  };
  it("adds up mip levels, layers, samples and depth", () => {
    const { device, ledger } = card(), make = (d: object) => device.createTexture(d as GPUTextureDescriptor);
    make({ size: [1000, 1000], format: "rgba8unorm" });                                  // 4.0
    expect(ledger.report().totalMB).toBe(4);
    make({ size: { width: 1000, height: 500 }, format: "rgba16float", sampleCount: 4 }); // 16.0
    expect(ledger.report().totalMB).toBe(20);
    make({ size: [1024, 1024, 10], format: "r8unorm", mipLevelCount: 11 });              // 10 x 1398101
    expect(ledger.report().totalMB).toBe(34);
    make({ size: [128, 128, 128], format: "rgba16float", dimension: "3d", mipLevelCount: 2 }); // 16777216 + 2097152
    expect(ledger.report()).toMatchObject({ totalMB: 52.9, texturesMB: 52.9, buffersMB: 0, textures: 4 });
  });
  it("takes away what is freed, once, and remembers the most there was", () => {
    const { device, ledger, gone } = card(), b = device.createBuffer({ size: 3e6, usage: 0 }), t = device.createTexture({ size: [1000, 1000], format: "bgra8unorm", usage: 0 });
    b.destroy(); b.destroy();
    expect(gone()).toBe(2);
    expect(ledger.report()).toMatchObject({ totalMB: 4, buffersMB: 0, buffers: 0, textures: 1, peakMB: 7 });
    ledger.restart();
    expect(ledger.report().peakMB).toBe(4);
    t.destroy();
    expect(ledger.report()).toMatchObject({ totalMB: 0, textures: 0, peakMB: 4 });
  });
});

describe("the memory report on WebGL 2", () => {
  const context = () => {
    const names: Record<string, number> = {}, bound: Record<string, object | null> = {}; let next = 1;
    const bind = (kind: string) => (target: number, thing: object | null) => { bound[`${kind}${target}`] = thing; };
    const real: Record<string, unknown> = {
      bindTexture: bind("t"), bindBuffer: bind("b"), bindRenderbuffer: bind("r"),
      getParameter: (p: number) => ({ [gl.TEXTURE_BINDING_2D]: bound[`t${gl.TEXTURE_2D}`], [gl.TEXTURE_BINDING_2D_ARRAY]: bound[`t${gl.TEXTURE_2D_ARRAY}`], [gl.TEXTURE_BINDING_3D]: bound[`t${gl.TEXTURE_3D}`], [gl.RENDERBUFFER_BINDING]: bound[`r${gl.RENDERBUFFER}`],
        [gl.ARRAY_BUFFER_BINDING]: bound[`b${gl.ARRAY_BUFFER}`], [gl.ELEMENT_ARRAY_BUFFER_BINDING]: bound[`b${gl.ELEMENT_ARRAY_BUFFER}`], [gl.UNIFORM_BUFFER_BINDING]: bound[`b${gl.UNIFORM_BUFFER}`] })[p] ?? null,
    };
    const gl = new Proxy(real, { get: (t, k: string) => (k in t ? t[k] : /^[A-Z0-9_]+$/.test(k) ? (names[k] ??= next++) : () => undefined) }) as unknown as WebGL2RenderingContext;
    return gl;
  };
  // The calls that three uses; a stand-in answers them, so that they can be followed.
  const open = () => { const gl = context(), any = gl as unknown as Record<string, unknown>; for (const n of ["texStorage2D", "texStorage3D", "renderbufferStorage", "renderbufferStorageMultisample", "bufferData", "deleteBuffer", "deleteTexture", "deleteRenderbuffer"]) any[n] = () => undefined; return { gl, ledger: Ledger.ofWebGL(gl) }; };

  it("counts BC7 and ASTC ground photos at one byte per texel including their small mips", () => {
    const { gl, ledger } = open();
    for (const format of [0x8e8c, 0x8e8d, 0x93b0, 0x93d0]) {
      const t = {};
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 11, format, 1024, 1024, 30);
      expect(ledger.report().texturesMB).toBe(41.9);
      gl.deleteTexture(t);
    }
  });

  it("counts textures, render buffers and buffers from the calls that size them", () => {
    const { gl, ledger } = open(), t = {}, r = {}, v = {}, i = {}, u = {};
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, 1000, 1000, 2);
    gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, gl.DEPTH_COMPONENT24, 1000, 500);
    gl.bindBuffer(gl.ARRAY_BUFFER, v); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(2e6), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(5e5), gl.STATIC_DRAW);
    gl.bindBuffer(gl.UNIFORM_BUFFER, u); gl.bufferData(gl.UNIFORM_BUFFER, 1e6, gl.DYNAMIC_DRAW);
    expect(ledger.report()).toMatchObject({ texturesMB: 16, buffersMB: 4, totalMB: 20, textures: 2, buffers: 3 });
    gl.bindBuffer(gl.ARRAY_BUFFER, v); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(1e6), gl.STATIC_DRAW);      // sized anew, not a second one
    expect(ledger.report()).toMatchObject({ buffersMB: 3, buffers: 3 });
    gl.deleteTexture(t); gl.deleteRenderbuffer(r); gl.deleteBuffer(v); gl.deleteBuffer(v); gl.deleteBuffer(null);
    expect(ledger.report()).toMatchObject({ texturesMB: 0, buffersMB: 2, textures: 0, buffers: 2, peakMB: 20 });
  });
  it("starts at nothing when a new renderer takes over the context, and counts each call once", () => {
    const { gl } = open(), t = {};
    gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1000, 1000);
    const next = Ledger.ofWebGL(gl);
    expect(next.report()).toMatchObject({ totalMB: 0, textures: 0, peakMB: 0 });
    gl.bindTexture(gl.TEXTURE_2D, {}); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, 1000, 1000);
    expect(next.report()).toMatchObject({ totalMB: 8, textures: 1 });
  });
});
