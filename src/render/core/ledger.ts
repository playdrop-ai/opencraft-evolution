/**
 * Counts what lives on the graphics card, in bytes, from the call that makes a texture or a buffer to the call that frees
 * it. three only counts pieces. The numbers are those one gets by hand: every mip level, layer and sample of a
 * texture, nothing for the canvas itself and nothing for what a driver adds on top.
 */

/** Megabytes of a million bytes each. */
export interface MemoryReport {
  totalMB: number; texturesMB: number; buffersMB: number;
  /** The most that was alive at once since the device was opened or `restart` was called. */
  peakMB: number;
  textures: number; buffers: number;
  /** WebGL 2 only. A vertex array keeps its buffers alive, so this number has to stand still on a long walk. */
  vertexArrays: number;
}

const BYTES: Record<string, number> = {
  r8unorm: 1, r8snorm: 1, r8uint: 1, r8sint: 1, stencil8: 1,
  r16uint: 2, r16sint: 2, r16float: 2, rg8unorm: 2, rg8snorm: 2, rg8uint: 2, rg8sint: 2, depth16unorm: 2,
  rgba16float: 8, rgba16uint: 8, rgba16sint: 8, rgba16unorm: 8, rg32float: 8, rg32uint: 8, rg32sint: 8, "depth32float-stencil8": 8,
  rgba32float: 16, rgba32uint: 16, rgba32sint: 16,
};
/** Block formats store four by four texels in 8 or 16 bytes. */
const bytesPerTexel = (format: string): number =>
  BYTES[format] ?? (/^(bc[14]|etc2-rgb8|eac-r11)/.test(format) ? 0.5 : /^(bc|etc2|eac|astc-4x4)/.test(format) ? 1 : 4);

/** The same for the sized formats of WebGL 2, by the names on the context. Everything else has four bytes. */
const GL_BYTES: Record<string, number> = {
  R8: 1, R8_SNORM: 1, R8UI: 1, R8I: 1, RG8: 2, RG8_SNORM: 2, RG8UI: 2, RG8I: 2, R16F: 2, R16UI: 2, R16I: 2, DEPTH_COMPONENT16: 2,
  RGBA16F: 8, RGBA16UI: 8, RGBA16I: 8, RG32F: 8, RG32UI: 8, RG32I: 8, DEPTH32F_STENCIL8: 8, RGBA32F: 16, RGBA32UI: 16, RGBA32I: 16,
};

// Linear and sRGB extension enums for BC7 and ASTC 4x4, absent on the context itself.
const GL_BLOCKS = new Set([0x8e8c, 0x8e8d, 0x93b0, 0x93d0]);
const texels = (width: number, height: number, depth: number, levels: number, solid: boolean, block = 1): number => {
  let n = 0;
  // The last mips of a compressed layer still cost one whole block each.
  for (let i = 0; i < levels; i++) {
    const w = Math.max(1, width >> i), h = Math.max(1, height >> i);
    n += Math.ceil(w / block) * Math.ceil(h / block) * block * block * (solid ? Math.max(1, depth >> i) : depth);
  }
  return n;
};
const tenth = (bytes: number): number => Math.round(bytes / 1e5) / 10;

/** A WebGL context outlives a renderer: after a lost device the next one works on the same context. */
const contexts = new WeakMap<WebGL2RenderingContext, Ledger>();

export class Ledger {
  private readonly sizes = new Map<object, number>();
  private textureBytes = 0; private bufferBytes = 0; private peak = 0;
  private textures = 0; private buffers = 0;
  /** Set by whoever looks after the vertex arrays. */
  vertexArrays: () => number = () => 0;

  report(): MemoryReport {
    const { textureBytes, bufferBytes, textures, buffers } = this;
    return { totalMB: tenth(textureBytes + bufferBytes), texturesMB: tenth(textureBytes), buffersMB: tenth(bufferBytes), peakMB: tenth(this.peak), textures, buffers, vertexArrays: this.vertexArrays() };
  }
  /** Starts the peak anew from what is alive now. */
  restart(): void { this.peak = this.textureBytes + this.bufferBytes; }

  private put(kind: "texture" | "buffer", thing: object, bytes: number): void {
    const had = this.sizes.get(thing);
    this.sizes.set(thing, bytes);
    if (kind === "texture") { this.textureBytes += bytes - (had ?? 0); if (had === undefined) this.textures++; }
    else { this.bufferBytes += bytes - (had ?? 0); if (had === undefined) this.buffers++; }
    this.peak = Math.max(this.peak, this.textureBytes + this.bufferBytes);
  }
  private take(kind: "texture" | "buffer", thing: object | null): void {
    const had = thing && this.sizes.get(thing);
    if (!thing || had === undefined || had === null) return;
    this.sizes.delete(thing);
    if (kind === "texture") { this.textureBytes -= had; this.textures--; } else { this.bufferBytes -= had; this.buffers--; }
  }

  static ofWebGPU(device: Pick<GPUDevice, "createTexture" | "createBuffer">): Ledger {
    const ledger = new Ledger();
    ledger.watchWebGPU(device);
    return ledger;
  }
  /** The ledger of a context, empty again when it had one: what the renderer before this one made is gone. */
  static ofWebGL(gl: WebGL2RenderingContext): Ledger {
    const known = contexts.get(gl), ledger = known ?? new Ledger();
    if (known) { known.sizes.clear(); known.textureBytes = known.bufferBytes = known.peak = known.textures = known.buffers = 0; }
    else { contexts.set(gl, ledger); ledger.watchWebGL(gl); }
    return ledger;
  }

  private watchWebGPU(device: Pick<GPUDevice, "createTexture" | "createBuffer">): void {
    const texture = device.createTexture.bind(device), buffer = device.createBuffer.bind(device);
    const follow = <T extends { destroy(): undefined }>(kind: "texture" | "buffer", thing: T, bytes: number): T => {
      this.put(kind, thing, bytes);
      const destroy = thing.destroy.bind(thing);
      thing.destroy = () => { this.take(kind, thing); return destroy(); };
      return thing;
    };
    device.createTexture = (d) => {
      const s = d.size as GPUExtent3DDict & number[], w = s.width ?? s[0], h = s.height ?? s[1] ?? 1, l = s.depthOrArrayLayers ?? s[2] ?? 1;
      const bpp = bytesPerTexel(d.format), block = /^(bc|etc2|eac|astc-4x4)/.test(d.format) ? 4 : 1;
      return follow("texture", texture(d), texels(w, h, l, d.mipLevelCount ?? 1, d.dimension === "3d", block) * bpp * (d.sampleCount ?? 1));
    };
    device.createBuffer = (d) => follow("buffer", buffer(d), d.size);
  }

  /**
   * Only calls that make or free something are followed. They ask the context what is bound, so the thousands of binds
   * of a frame cost nothing.
   */
  private watchWebGL(gl: WebGL2RenderingContext): void {
    const bytes = new Map<number, number>(Object.entries(GL_BYTES).map(([name, n]) => [gl[name as keyof WebGL2RenderingContext] as number, n]));
    const size = (format: number): number => GL_BLOCKS.has(format) ? 1 : (bytes.get(format) ?? 4);
    const block = (format: number): number => GL_BLOCKS.has(format) ? 4 : 1;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const after = (name: string, then: (a: any[]) => void): void => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const any = gl as any, call = any[name];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if (typeof call === "function") any[name] = (...a: any[]) => { const out = call.apply(gl, a); then(a); return out; };
    };
    const bound = (name: number): object | null => gl.getParameter(name) as object | null;
    const texture = (target: number, n: number): void => {
      const t = bound(target === gl.TEXTURE_2D_ARRAY ? gl.TEXTURE_BINDING_2D_ARRAY : target === gl.TEXTURE_3D ? gl.TEXTURE_BINDING_3D : target === gl.TEXTURE_2D ? gl.TEXTURE_BINDING_2D : gl.TEXTURE_BINDING_CUBE_MAP);
      if (t) this.put("texture", t, n);
    };
    after("texStorage2D", ([target, levels, format, w, h]: number[]) => texture(target, texels(w, h, target === gl.TEXTURE_CUBE_MAP ? 6 : 1, levels, false, block(format)) * size(format)));
    after("texStorage3D", ([target, levels, format, w, h, l]: number[]) => texture(target, texels(w, h, l, levels, target === gl.TEXTURE_3D, block(format)) * size(format)));
    after("renderbufferStorage", ([, format, w, h]: number[]) => { const r = bound(gl.RENDERBUFFER_BINDING); if (r) this.put("texture", r, w * h * size(format)); });
    after("renderbufferStorageMultisample", ([, samples, format, w, h]: number[]) => { const r = bound(gl.RENDERBUFFER_BINDING); if (r) this.put("texture", r, w * h * Math.max(1, samples) * size(format)); });
    after("bufferData", ([target, data]) => {
      // three makes a uniform buffer with a number and then fills it with data of that same size in every frame.
      if (target === gl.UNIFORM_BUFFER && typeof data !== "number") return;
      const b = bound(target === gl.ARRAY_BUFFER ? gl.ARRAY_BUFFER_BINDING : target === gl.ELEMENT_ARRAY_BUFFER ? gl.ELEMENT_ARRAY_BUFFER_BINDING : target === gl.UNIFORM_BUFFER ? gl.UNIFORM_BUFFER_BINDING : target === gl.PIXEL_PACK_BUFFER ? gl.PIXEL_PACK_BUFFER_BINDING : gl.COPY_WRITE_BUFFER_BINDING);
      if (b) this.put("buffer", b, typeof data === "number" ? data : data?.byteLength ?? 0);
    });
    after("deleteBuffer", ([b]) => this.take("buffer", b));
    after("deleteTexture", ([t]) => this.take("texture", t));
    after("deleteRenderbuffer", ([r]) => this.take("texture", r));
  }
}
