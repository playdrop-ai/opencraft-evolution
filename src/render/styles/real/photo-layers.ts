/** Streaming of one complete set of ground photographs. See stuff.ts for shader bindings. */
import * as THREE from "three/webgpu";
import { isMobile } from "../../core/quality";
import { CARDS, TILES, type CardName, type TileName } from "./stuff-table";
import { sizeOf, type Blocks } from "../../texture-blocks";
import { makeLayer, type LayerData, type LayerJob } from "./stuff-work";
export interface StuffOptions {
  /** Use a small set of 1K layers for nearby surfaces in addition to all 512 maps. */
  streamDetail?: boolean;
  /** Texels along a layer. Left out: 512 on phones, else 1024. */
  size?: 512 | 1024;
  anisotropy?: number;
  /** Address of the folder `stuff`. Left out: beside the page. */
  from?: string;
  /** Left out: the best that the graphics card can read. */
  blocks?: Blocks;
}
export interface LoadOptions {
  /** These come before all others, in this order. */
  first?: readonly (TileName | CardName)[];
  /** Share of all layers that are there, 0..1. */
  progress?: (share: number) => void;
}

export const TILE_NAMES = Object.keys(TILES) as TileName[], CARD_NAMES = Object.keys(CARDS) as CardName[];
/** Bytes of one picture with all its smaller sizes. */
const weigh = (n: number, blocks: Blocks): number => { let sum = 0; for (; n >= 1; n >>= 1) sum += sizeOf(n, blocks); return sum; };

/** What the graphics card can read. Desktops get BC7, which is finer; phones have ASTC. */
function readable(renderer: THREE.WebGPURenderer): Blocks {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { device, gl } = renderer.backend as any as { device?: GPUDevice; gl?: WebGL2RenderingContext };
  if (device) return device.features.has("texture-compression-bc") ? "bc7" : device.features.has("texture-compression-astc") ? "astc" : "none";
  // The plain and the sRGB blocks both have to be there.
  if (gl) return gl.getExtension("EXT_texture_compression_bptc") ? "bc7" : gl.getExtension("WEBGL_compressed_texture_astc") ? "astc" : "none";
  return "none";
}
const FORMAT = { none: THREE.RGBAFormat, bc7: THREE.RGBA_BPTC_Format, astc: THREE.RGBA_ASTC_4x4_Format } as const;

/** Without block compression, a texel costs four bytes. Skip the largest 512px mip on upload
 * to keep the same memory budget as the compressed base set. */
export function texturePlan(request: 512 | 1024, blocks: Blocks): { file: 512 | 1024; size: 256 | 512 | 1024 } {
  return blocks === "none" ? { file: 512, size: 256 } : { file: request, size: request };
}

/** Once a write starts a failed upload may leave a mismatched colour and surface pair. */
export class PhotoUploadError extends Error {}

export class PhotoLayers {
  readonly size: 256 | 512 | 1024;
  private readonly sourceSize: 512 | 1024;
  readonly blocks: Blocks;
  /** Colour in rgb (sRGB) and height in alpha; normal x, normal y, roughness, occlusion. */
  readonly colour: THREE.CompressedArrayTexture;
  readonly surface: THREE.CompressedArrayTexture;
  /** Colour in rgb (sRGB) and coverage in alpha; normal x, normal y, light let through, occlusion. */
  readonly cardColour: THREE.CompressedArrayTexture;
  readonly cardSurface: THREE.CompressedArrayTexture;

  // On desktop, retain the packed base levels (about 38 MB) in CPU memory. After trimming GPU
  // arrays, a style switch can restore every loaded material even if the network dropped.
  private readonly small = new Map<string, Pick<LayerData, "colour" | "surface">>();
  private dormant = false;
  private readonly arrived = new Set<string>();
  private readonly failed = new Set<string>();
  private readonly from: string;
  private readonly waiting = new Map<string, ((ok: boolean) => void)[]>();
  private readonly workers: Worker[] = [];
  private closed = false;
  private readonly cancelled = new AbortController();
  private loading: Promise<string[]> | null = null;

  private fetchOne?: (job: LayerJob) => Promise<LayerData>;

  constructor(private readonly renderer: THREE.WebGPURenderer, private readonly options: StuffOptions,
    private readonly ready?: (layer: number) => void,
    private readonly capacity = { tiles: TILE_NAMES.length, cards: CARD_NAMES.length }) {
    this.blocks = options.blocks ?? readable(renderer);
    const plan = texturePlan(options.size ?? (isMobile() ? 512 : 1024), this.blocks);
    this.size = plan.size; this.sourceSize = plan.file;
    this.from = new URL(`${options.from ?? "stuff"}/${this.sourceSize}/`, document.baseURI).href;
    const make = (name: string, layers: number, srgb: boolean, wrap: THREE.Wrapping): THREE.CompressedArrayTexture => {
      const levels = Array.from({ length: Math.log2(this.size) + 1 }, (_, i) => ({ data: new Uint8Array(0), width: this.size >> i, height: this.size >> i }));
      const t = new THREE.CompressedArrayTexture(levels as unknown as THREE.CompressedTextureMipmap[], this.size, this.size, layers, FORMAT[this.blocks] as unknown as THREE.CompressedPixelFormat, THREE.UnsignedByteType);
      t.name = `stuff-${name}`; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = wrap; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = options.anisotropy ?? 8; t.generateMipmaps = false;
      // three makes the empty array; the layers are written one by one in `put`, because three only knows how to send all of them at once.
      t.source.dataReady = false; t.needsUpdate = true;
      return t;
    };
    this.colour = make("colour", capacity.tiles, true, THREE.RepeatWrapping); this.surface = make("surface", capacity.tiles, false, THREE.RepeatWrapping);
    this.cardColour = make("card-colour", capacity.cards, true, THREE.ClampToEdgeWrapping); this.cardSurface = make("card-surface", capacity.cards, false, THREE.ClampToEdgeWrapping);
  }

  has(name: TileName | CardName): boolean { return this.arrived.has(name); }
  get bytes(): number { return this.dormant ? 0 : weigh(this.size, this.blocks) * 2 * (this.capacity.tiles + this.capacity.cards); }

  /** Load just one nearby material. The owner publishes the new slot only once both arrays are written. */
  async fill(name: TileName | CardName, slot: number): Promise<void> {
    const card = name in CARDS;
    if (this.closed || slot < 0 || slot >= (card ? this.capacity.cards : this.capacity.tiles)) throw new Error("Invalid photo slot");
    const ask = this.fetchOne ??= this.unpacker();
    if (ask === makeLayer) throw new Error("No photo worker");
    let data: LayerData;
    try {
      data = await ask({ id: slot, colour: `${this.from}${name}.c.webp`, surface: `${this.from}${name}.s.webp`, size: this.sourceSize, card, blocks: this.blocks });
    } catch (error) {
      this.idle();
      throw error;
    }
    await breath();
    if (this.closed) return;
    try {
      for (const map of card ? [this.cardColour, this.cardSurface] : [this.colour, this.surface]) this.renderer.initTexture(map);
      this.writeLayer(name, data, slot);
    } catch (cause) { throw new PhotoUploadError("Failed to upload a nearby material", { cause }); }
  }

  /** The single nearby worker holds large decoded images. Let it go once the queue settles. */
  idle(): void {
    if (!this.fetchOne) return;
    this.fetchOne = undefined;
    this.rest();
  }

  /** Resolves as soon as the named layers are there: true, or false if one of them cannot come. */
  async when(...names: (TileName | CardName)[]): Promise<boolean> {
    const all = await Promise.all(names.map((n) => this.arrived.has(n) || (!this.closed && !this.failed.has(n) && new Promise<boolean>((done) => this.waiting.set(n, [...(this.waiting.get(n) ?? []), done])))));
    return all.every(Boolean);
  }

  /** Brings all layers. Resolves with the names of those that could not be had; they keep their mean colour. */
  load(options: LoadOptions = {}): Promise<string[]> { return (this.loading ??= this.bring(options)); }

  private async bring({ first = [], progress }: LoadOptions): Promise<string[]> {
    for (const t of [this.colour, this.surface, this.cardColour, this.cardSurface]) this.renderer.initTexture(t);
    const names = [...new Set<string>([...first, ...TILE_NAMES, ...CARD_NAMES])], missing: string[] = [];
    let next = 0, done = 0;
    const lanes = Math.min(names.length, isMobile() ? 2 : 3);
    await Promise.all(Array.from({ length: lanes }, async () => {
      const ask = this.unpacker();
      while (next < names.length && !this.closed) {
        const id = next++, name = names[id], card = name in CARDS;
        try {
          const data = await ask({ id, colour: `${this.from}${name}.c.webp`, surface: `${this.from}${name}.s.webp`, size: this.sourceSize, card, blocks: this.blocks });
          await breath();
          if (this.closed) return;
          const layer = this.writeLayer(name, data);
          if (this.size === 1024 || (this.options.streamDetail && this.blocks !== "none")) {
            const skip = this.size === 1024 ? 1 : 0;
            this.small.set(name, { colour: data.colour.slice(skip), surface: data.surface.slice(skip) });
          }
          this.ready?.(card ? TILE_NAMES.length + layer : layer);
          this.arrived.add(name);
        } catch (error) {
          if (this.closed) return;
          missing.push(name); this.failed.add(name); console.warn(`Photo layer ${name} is missing:`, error);
        }
        for (const tell of this.waiting.get(name) ?? []) tell(this.arrived.has(name));
        this.waiting.delete(name);
        progress?.(++done / names.length);
      }
    }));
    this.rest();
    return missing;
  }

  /** A worker that unpacks one layer at a time, or the page itself where that cannot be had. */
  private unpacker(): (job: LayerJob) => Promise<LayerData> {
    if (typeof Worker !== "function" || typeof OffscreenCanvas !== "function") return makeLayer;
    let worker: Worker | null = null;
    try { worker = new Worker(new URL("./stuff-worker.ts", import.meta.url), { type: "module", name: "stuff" }); } catch { return makeLayer; }
    this.workers.push(worker);
    let ended = false;
    return (job) => ended ? makeLayer(job) : new Promise((done, fail) => {
      const signal = this.cancelled.signal;
      const detach = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
        worker.onmessage = worker.onerror = worker.onmessageerror = null;
      };
      const stop = (message: string) => {
        detach(); ended = true;
        worker.terminate();
        fail(new Error(message));
      };
      const cancel = () => stop("photo load cancelled");
      const timer = setTimeout(() => stop("photo load timed out"), this.fetchOne ? 8000 : 30000);
      if (signal.aborted) return cancel();
      signal.addEventListener("abort", cancel, { once: true });
      worker.onmessage = (e: MessageEvent<LayerData & { error?: string }>) => {
        detach();
        if (e.data.error) fail(new Error(e.data.error)); else done(e.data);
      };
      worker.onerror = (e) => stop(e.message || "the worker ended");
      worker.onmessageerror = () => stop("unreadable photo");
      try { worker.postMessage(job); } catch { stop("photo request failed"); }
    });
  }

  private writeLayer(name: string, data: Pick<LayerData, "colour" | "surface">, slot?: number): number {
    const card = name in CARDS, layer = slot ?? (card ? CARDS[name as CardName].layer : TILES[name as TileName].layer);
    this.put(card ? this.cardColour : this.colour, layer, data.colour);
    this.put(card ? this.cardSurface : this.surface, layer, data.surface);
    return layer;
  }

  /** Build a smaller set without allocating any textures on the device. Called only after loading finishes. */
  standby(): PhotoLayers | null {
    if (this.dormant || this.closed || !this.small.size || this.small.size !== this.arrived.size) return null;
    const next = new PhotoLayers(this.renderer, { ...this.options, size: 512, blocks: this.blocks });
    for (const [name, data] of this.small) { next.small.set(name, data); next.arrived.add(name); }
    for (const name of this.failed) next.failed.add(name);
    next.loading = Promise.resolve([...next.failed]);
    next.dormant = true;
    return next;
  }
  wake(): void {
    if (!this.dormant) return;
    for (const t of [this.colour, this.surface, this.cardColour, this.cardSurface]) this.renderer.initTexture(t);
    for (const [name, data] of this.small) this.writeLayer(name, data);
    this.dormant = false;
  }

  /** Writes all sizes of one layer. */
  private put(map: THREE.CompressedArrayTexture, layer: number, levels: Uint8Array<ArrayBuffer>[]): void {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const backend = this.renderer.backend as any, made = backend.get(map);
    const packed = this.blocks !== "none";
    const skip = this.sourceSize === this.size ? 0 : 1;
    levels.slice(skip).forEach((data, level) => {
      const n = this.size >> level, whole = packed ? Math.ceil(n / 4) * 4 : n, rows = packed ? whole / 4 : n;
      if (backend.isWebGPUBackend) {
        (backend.device as GPUDevice).queue.writeTexture({ texture: made.texture as GPUTexture, mipLevel: level, origin: { x: 0, y: 0, z: layer } }, data, { bytesPerRow: data.length / rows, rowsPerImage: rows }, { width: whole, height: whole, depthOrArrayLayers: 1 });
      } else {
        const gl = backend.gl as WebGL2RenderingContext;
        if (level === 0) {
          backend.state.bindTexture(made.glTextureType, made.textureGPU);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        }
        if (packed) gl.compressedTexSubImage3D(gl.TEXTURE_2D_ARRAY, level, 0, 0, layer, n, n, 1, made.glInternalFormat, data);
        else gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, level, 0, 0, layer, n, n, 1, made.glFormat, made.glType, data);
      }
    });
  }

  private rest(): void { for (const w of this.workers.splice(0)) w.terminate(); }

  dispose(): void {
    this.closed = true; this.cancelled.abort(); this.rest();
    for (const tells of this.waiting.values()) for (const tell of tells) tell(false);
    this.waiting.clear(); this.small.clear();
    for (const t of [this.colour, this.surface, this.cardColour, this.cardSurface]) {
      t.dispose();
      // A late pipeline can briefly bind the texture it first compiled against.
      // Keep that binding a valid compressed array without allocating all its layers again.
      if (this.options.streamDetail) {
        t.image = { width: 4, height: 4, depth: 1 };
        t.mipmaps = t.mipmaps?.slice(-3);
      }
    }
  }
}

/** The next frame, or a moment where the page is hidden and draws none. */
const breath = (): Promise<void> => new Promise((done) => {
  const late = setTimeout(done, 120);
  requestAnimationFrame(() => { clearTimeout(late); done(); });
});
