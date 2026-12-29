/** Streaming of one complete set of ground photographs. See stuff.ts for shader bindings. */
import * as THREE from "three/webgpu";
import { isMobile } from "../../core/quality";
import { CARDS, TILES, type CardName, type TileName } from "./stuff-table";
import { sizeOf, type Blocks } from "../../texture-blocks";
import { PhotoCrew, PhotoStall, type PhotoHand } from "./photo-crew";
import type { LayerData, LayerJob } from "./stuff-work";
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

/** Milliseconds before each round of retries while none of them brings a layer. After the last, only the network or the player coming back starts anew. */
const PAUSES = [1000, 3000, 9000, 27000, 60000];
/** Retries for one layer, and how many misses in a row mean that the line is down and not just these layers. */
const RETRIES = 5, LINE_DOWN = 3;
/** Milliseconds for one layer: at the most, at the least, and for a close-up, which has the smaller map to fall back on. */
const LONGEST = 30000, SHORTEST = 10000, CLOSE_UP = 8000;
/** The server knows of no such file, or will not give it. Busy (429) and slow (408, 425) answers are worth another try. */
const REFUSED = /: 4(?!08|25|29)\d\d$/;
const offline = (): boolean => typeof navigator !== "undefined" && navigator.onLine === false;
type Told = Map<string, ((ok: boolean) => void)[]>;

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
  private keep: boolean;
  private dormant = false;
  private readonly arrived = new Set<string>();
  /** These can never come. */
  private readonly failed = new Set<string>();
  /** These did not come yet, with the retries each has used; whoever failed last stands last. */
  private readonly missing = new Map<string, number>();
  private readonly from: string;
  /** Told once a layer is there, however late, or can never come. */
  private readonly waiting: Told = new Map();
  /** Told after the first try. The start of the game waits here. */
  private readonly starting: Told = new Map();
  private readonly crew = new PhotoCrew();
  private closed = false;
  private loading: Promise<string[]> | null = null;
  /** The longest that a layer took to come, in milliseconds. */
  private slowest = 0;
  /** Rounds of retries in a row that brought nothing. */
  private round = 0;
  private mending = false;
  private watching = false;
  private timer?: ReturnType<typeof setTimeout>;

  /** Brings the close-ups. */
  private filler?: PhotoHand;

  constructor(private readonly renderer: THREE.WebGPURenderer, private readonly options: StuffOptions,
    private readonly ready?: (layer: number) => void,
    private readonly capacity = { tiles: TILE_NAMES.length, cards: CARD_NAMES.length }) {
    this.blocks = options.blocks ?? readable(renderer);
    const plan = texturePlan(options.size ?? (isMobile() ? 512 : 1024), this.blocks);
    this.size = plan.size; this.sourceSize = plan.file;
    this.keep = this.size === 1024 || (!!options.streamDetail && this.blocks !== "none");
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
    const data = await (this.filler ??= this.crew.hand(false)).ask(this.job(name, slot), CLOSE_UP);
    await breath();
    if (this.closed) return;
    try {
      for (const map of card ? [this.cardColour, this.cardSurface] : [this.colour, this.surface]) this.renderer.initTexture(map);
      this.writeLayer(name, data, slot);
    } catch (cause) { throw new PhotoUploadError("Failed to upload a nearby material", { cause }); }
  }

  /** The single nearby worker holds large decoded images. Let it go once the queue settles. */
  idle(): void { this.filler?.quit(); }

  /**
   * True as soon as the named layers are there, false if one of them cannot come. Who asks before `load` starts, as the tables of
   * the shaders do, hears of a layer however late it comes. Who asks later may be holding up the game, so that answer is false
   * as soon as the first try has failed, although the layer may still follow.
   */
  async when(...names: (TileName | CardName)[]): Promise<boolean> {
    const late = this.loading !== null, list = late ? this.starting : this.waiting;
    const all = await Promise.all(names.map((n) => this.arrived.has(n) || (!this.closed && !this.failed.has(n) && !(late && this.missing.has(n))
      && new Promise<boolean>((done) => list.set(n, [...(list.get(n) ?? []), done])))));
    return all.every(Boolean);
  }
  private tell(list: Told, name: string, ok: boolean): void { for (const tell of list.get(name) ?? []) tell(ok); list.delete(name); }

  /**
   * One pass over all layers, cut short if the line is dead. Resolves with the names of those that are not there; they keep
   * their mean colour. What may still come is tried again later, beside the game.
   */
  load(options: LoadOptions = {}): Promise<string[]> { return (this.loading ??= this.bring(options)); }

  private async bring({ first = [], progress }: LoadOptions): Promise<string[]> {
    for (const t of [this.colour, this.surface, this.cardColour, this.cardSurface]) this.renderer.initTexture(t);
    const names = [...new Set<string>([...first, ...TILE_NAMES, ...CARD_NAMES])], total = names.length, lanes = Math.min(total, most()), refused: string[] = [], urgent = new Set(first).size;
    let next = 0, done = 0, stalls = 0, silent = false, hasty = false;
    await Promise.all(Array.from({ length: lanes }, async () => {
      const hand = this.crew.hand(true);
      while (next < names.length && !silent && !this.closed) {
        const name = names[next++], anew = this.missing.has(name);
        const limit = !this.slowest ? (stalls ? SHORTEST : LONGEST) : hasty ? LONGEST : this.patience(SHORTEST), short = this.slowest > 0 && limit < LONGEST;
        const error = await this.take(name, hand, limit);
        if (this.closed) break;
        // A layer that comes shows that the line works. Those that failed before it get their first retry in this pass, but
        // behind the layers that the start of the game waits for.
        if (!error) { stalls = 0; names.splice(Math.max(next, urgent), 0, ...refused.splice(0)); }
        else if (error instanceof PhotoStall && !short) {
          // Errors come at once, and a cached layer may follow. Silence costs time: once every lane has met it, let the game start.
          if (++stalls >= lanes) { silent = true; for (const n of [...this.starting.keys()]) this.tell(this.starting, n, false); }
        } else {
          // The first layers may have come from the cache, and the line may be far slower than they were.
          if (error instanceof PhotoStall) hasty = true;
          if (!anew && this.missing.has(name)) refused.push(name);
        }
        if (anew) continue;
        this.tell(this.starting, name, !error);
        progress?.(++done / total);
      }
      hand.quit();
    }));
    const absent = [...new Set(names)].filter((n) => !this.arrived.has(n));
    if (this.closed || !absent.length) return absent;
    for (const n of absent) {
      if (!this.failed.has(n) && !this.missing.has(n)) this.missing.set(n, 0);
      this.tell(this.starting, n, false);
    }
    if (done < total) progress?.(1);
    if (this.missing.size) {
      console.warn(`Photo layers that did not come yet: ${[...this.missing.keys()].join(", ")}`);
      this.recover();
    }
    return absent;
  }

  private job(name: string, id: number): LayerJob {
    return { id, colour: `${this.from}${name}.c.webp`, surface: `${this.from}${name}.s.webp`, size: this.sourceSize, card: name in CARDS, blocks: this.blocks };
  }

  /** How long to wait for a layer: `least`, or longer where the line has shown that it is slow. */
  private patience(least: number): number { return Math.min(LONGEST, Math.max(least, this.slowest * 6)); }

  /** Asks for one layer and puts it in place. Resolves with what went wrong, if anything did. */
  private async take(name: string, hand: PhotoHand, limit: number): Promise<Error | null> {
    const card = name in CARDS, began = performance.now();
    try {
      const data = await hand.ask(this.job(name, 0), limit);
      this.slowest = Math.max(this.slowest, performance.now() - began);
      await breath();
      if (this.closed) return new Error("photo load cancelled");
      let layer: number;
      try { layer = this.writeLayer(name, data); } catch (cause) { throw new PhotoUploadError(`Failed to upload ${name}`, { cause }); }
      if (this.keep) {
        const skip = this.size === 1024 ? 1 : 0;
        this.small.set(name, { colour: data.colour.slice(skip), surface: data.surface.slice(skip) });
      }
      this.ready?.(card ? TILE_NAMES.length + layer : layer);
      this.missing.delete(name); this.arrived.add(name); this.tell(this.waiting, name, true);
      return null;
    } catch (cause) {
      const error = cause instanceof Error ? cause : new Error(String(cause)), used = this.missing.get(name);
      if (this.closed) return error;
      this.missing.delete(name);
      if (error instanceof PhotoUploadError || REFUSED.test(error.message)) {
        this.failed.add(name); this.tell(this.waiting, name, false); console.warn(`Photo layer ${name} is missing:`, error);
      } else this.missing.set(name, used === undefined ? 0 : used + 1);
      return error;
    }
  }

  /** From now on, layers that did not come get more chances, and all of them anew when the network comes back. */
  private recover(): void {
    if (!this.watching && typeof addEventListener === "function") addEventListener("online", this.again, { signal: this.crew.signal });
    this.watching = true; this.plan();
  }
  private readonly again = (): void => {
    this.round = 0;
    for (const name of this.missing.keys()) this.missing.set(name, 0);
    this.plan();
  };

  private plan(): void {
    clearTimeout(this.timer);
    if (this.closed || this.mending || !this.missing.size) return;
    const pause = PAUSES[this.round];
    if (pause === undefined || ![...this.missing.values()].some((used) => used < RETRIES)) {
      console.warn(`Photo layers still missing: ${[...this.missing.keys()].join(", ")}`); return;
    }
    // A little uneven, or every player would knock at once after an outage. Without a network, `online` plans the next round.
    this.timer = setTimeout(() => { if (!offline()) void this.mend(); }, pause * (0.8 + Math.random() * 0.4));
  }

  /** One round over what is missing. A single worker tries the line, and the others join once it has brought a layer fast enough for all. */
  private async mend(): Promise<void> {
    this.mending = true;
    this.crew.renew();
    const names = [...this.missing].filter(([, used]) => used < RETRIES).map(([name]) => name), helpers: Promise<void>[] = [];
    let next = 0, misses = 0, came = false, joined = false;
    const lane = async (): Promise<void> => {
      const hand = this.crew.hand(true);
      while (next < names.length && misses < LINE_DOWN && !this.closed) {
        const name = names[next++], began = performance.now();
        // Each round without a layer is more patient, whichever layers it asks for. On a slow line none would ever come otherwise.
        if (await this.take(name, hand, this.patience(SHORTEST * 2 ** Math.max(this.round, this.missing.get(name) ?? 0)))) { misses++; continue; }
        misses = 0; came = true;
        if (joined || (performance.now() - began) * most() > SHORTEST) continue;
        joined = true;
        for (let i = Math.min(most() - 1, names.length - next); i > 0; i--) helpers.push(lane());
      }
      hand.quit();
    };
    await lane(); await Promise.all(helpers);
    this.mending = false;
    this.round = came ? 0 : this.round + 1;
    this.plan();
  }

  private writeLayer(name: string, data: Pick<LayerData, "colour" | "surface">, slot?: number): number {
    const card = name in CARDS, layer = slot ?? (card ? CARDS[name as CardName].layer : TILES[name as TileName].layer);
    this.put(card ? this.cardColour : this.colour, layer, data.colour);
    this.put(card ? this.cardSurface : this.surface, layer, data.surface);
    return layer;
  }

  /**
   * Build a smaller set without allocating any textures on the device. Called only after loading finishes. What is missing goes
   * over to it, with everyone who still waits, and is asked for again once it wakes. This set is to be disposed of then.
   */
  standby(): PhotoLayers | null {
    if (this.dormant || this.closed || !this.small.size || this.small.size !== this.arrived.size) return null;
    const next = new PhotoLayers(this.renderer, { ...this.options, size: 512, blocks: this.blocks }, this.ready, this.capacity);
    for (const [name, data] of this.small) { next.small.set(name, data); next.arrived.add(name); }
    for (const name of this.failed) next.failed.add(name);
    for (const name of this.missing.keys()) next.missing.set(name, 0);
    for (const [name, tells] of this.waiting) next.waiting.set(name, tells);
    this.waiting.clear();
    next.loading = Promise.resolve([...next.failed, ...next.missing.keys()]);
    next.dormant = next.keep = true;
    return next;
  }
  wake(): void {
    if (!this.dormant) return;
    for (const t of [this.colour, this.surface, this.cardColour, this.cardSurface]) this.renderer.initTexture(t);
    for (const [name, data] of this.small) this.writeLayer(name, data);
    this.dormant = false;
    if (this.missing.size) this.recover();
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

  dispose(): void {
    this.closed = true; clearTimeout(this.timer); this.crew.dispose();
    for (const list of [this.waiting, this.starting]) for (const name of [...list.keys()]) this.tell(list, name, false);
    this.missing.clear(); this.small.clear();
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

/** Layers that are unpacked at a time. */
const most = (): number => isMobile() ? 2 : 3;

/** The next frame, or a moment where the page is hidden and draws none. */
const breath = (): Promise<void> => new Promise((done) => {
  const late = setTimeout(done, 120);
  requestAnimationFrame(() => { clearTimeout(late); done(); });
});
