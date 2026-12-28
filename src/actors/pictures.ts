/**
 * The pictures of a body or of the coats of the animals. Whole ones lie on the graphics card only while somebody stands close by in the look
 * on screen; at all other times a small copy does. Four looks with everything whole took 170 MB there, most of it for looks nobody saw.
 */
import * as THREE from "three/webgpu";
import type { PackedMap, Packing, PackRequest } from "./picture-blocks";
export type { Packing };

function compressed(file: PictureFile, mips: PackedMap[], packing: Packing): THREE.CompressedTexture {
  const t = new THREE.CompressedTexture(mips, mips[0].width, mips[0].height, packing === "bc7" ? THREE.RGBA_BPTC_Format : THREE.RGBA_ASTC_4x4_Format);
  t.name = file.color ? "actor-paint" : "actor-surface";
  t.colorSpace = file.color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = file.anisotropy ?? 4;
  t.needsUpdate = true;
  return t;
}

export interface PictureFile { blob: Blob; color: boolean; /** Squares with sharp edges. They are small as they are. */ crisp?: boolean; anisotropy?: number }
/** Side of the small copy as a share of the whole one, and the least it may have. */
const SHARE = 1 / 4, LEAST = 256;
const PLAIN = { premultiplyAlpha: "none", colorSpaceConversion: "none" } as const;

/** Decoded off the main thread, clear texels with their colour. */
async function open({ blob, color, crisp = false, anisotropy = 4 }: PictureFile, share: number): Promise<THREE.Texture> {
  let bitmap = await createImageBitmap(blob, PLAIN); const side = Math.max(bitmap.width, bitmap.height);
  if (share < 1 && !crisp && side > LEAST) {
    const all = bitmap, k = Math.max(share, LEAST / side);
    bitmap = await createImageBitmap(all, { ...PLAIN, resizeWidth: Math.round(all.width * k), resizeHeight: Math.round(all.height * k), resizeQuality: "medium" }); all.close();
  }
  const t = new THREE.Texture(bitmap as unknown as HTMLImageElement);
  t.flipY = false; t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.generateMipmaps = !crisp;
  t.minFilter = crisp ? THREE.NearestFilter : THREE.LinearMipmapLinearFilter; t.magFilter = crisp ? THREE.NearestFilter : THREE.LinearFilter; t.anisotropy = crisp ? 1 : anisotropy;
  t.premultiplyAlpha = false; t.needsUpdate = true;
  return t;
}
/**
 * Gone from the card and from the page. three keeps the first picture a shader was built with, and hands it to every body that is drawn with this
 * shader for the first time, before it looks which one is worn now. With version 0 that costs one shared grey dot and not the picture once more.
 */
const close = (t: THREE.Texture): void => {
  t.dispose(); t.version = 0;
  // A retired shader binding can be asked for a default texture. Three's 1×1 renderable
  // placeholder must have an ordinary format even when the original used 4×4 blocks.
  if (t instanceof THREE.CompressedTexture) Object.assign(t, { format: THREE.RGBAFormat, mipmaps: [] });
  else (t.image as Partial<ImageBitmap>).close?.();
};

export class Pictures {
  /** In the order of the files. */
  textures: readonly THREE.Texture[] = [];
  whole = false;
  /** Nothing here has a small copy. */
  readonly fixed: boolean;
  private gone = false;
  private packing?: Packing;
  private packed: PackedMap[][] | null = null;
  private misses = 0;
  private retryAt = Infinity;
  /** The player’s own hands may never leave the camera. Only a slow first attempt gets this second try. */
  retryDue(packing?: Packing): boolean {
    return !this.gone && this.whole && this.packing === packing && this.retryAt !== Infinity && performance.now() >= this.retryAt;
  }
  private cancel?: () => void;

  private prepare(packing: Packing): Promise<PackedMap[][] | null> {
    return new Promise((resolve) => {
      this.retryAt = Infinity;
      let worker: Worker | undefined, finished = false;
      const done = (v: PackedMap[][] | null) => {
        if (finished) return;
        finished = true;
        clearTimeout(stop); worker?.terminate(); this.cancel = undefined; resolve(v);
      };
      this.cancel = () => done(null);
      const stop = setTimeout(() => {
        if (!this.misses) this.retryAt = performance.now() + 4000;
        done(null);
      }, this.misses ? 5000 : 2500);
      try {
        worker = new Worker(new URL("./picture-worker.ts", import.meta.url), { type: "module" });
        worker.onmessage = (e) => done(e.data);
        worker.onerror = (e) => { e.preventDefault(); done(null); };
        worker.onmessageerror = this.cancel;
        worker.postMessage({ packing, files: this.files } satisfies PackRequest);
      } catch { done(null); }
    });
  }

  private constructor(private readonly files: readonly PictureFile[]) { this.fixed = files.every((f) => f.crisp); }
  static async of(files: readonly PictureFile[], whole = false): Promise<Pictures> { const p = new Pictures(files); p.whole = whole; p.textures = await p.all(whole); return p; }
  private async all(whole: boolean, packing?: Packing, retry = false): Promise<THREE.Texture[]> {
    // On the way out, the small copy is already in the compressed mip chain.
    if (!whole && packing && packing === this.packing && this.packed) {
      const maps = this.packed;
      return this.files.map((file, i) => {
        const levels = maps[i], side = Math.max(LEAST, levels[0].width * SHARE);
        return compressed(file, levels.slice(levels.findIndex((m) => m.width <= side)), packing);
      });
    }
    const packable = whole && packing && this.files.every((f) => !f.crisp && f.blob.type === "image/webp");
    if (packable && packing && typeof Worker === "function" && typeof ImageDecoder === "function") {
      // An overloaded worker can recover on the next close visit. Stop after two failures
      // so an unsupported decoder never holds up other characters on every visit.
      if (this.packing !== packing) this.misses = 0;
      if (this.packing !== packing || (!this.packed && this.misses < 2)) {
        const maps = await this.prepare(packing);
        if (this.gone) return [];
        this.packing = packing; this.packed = maps;
        this.misses = maps ? 0 : this.misses + 1;
      }
      if (this.packed) return this.files.map((file, i) => compressed(file, this.packed![i], packing));
    }
    if (retry) return []; // Keep wearing the existing bitmap. There is no second upload for a missed retry.
    // An unpacked pixel costs four times as much as a packed one. Fit the same budget
    // even with the worker blocked or the decoder unavailable on a WebGPU desktop.
    const share = !whole ? SHARE : packable ? 0.5 : 1;
    const got = await Promise.allSettled(this.files.map((f) => open(f, share))), bad = got.find((g) => g.status === "rejected"), good = got.flatMap((g) => (g.status === "fulfilled" ? [g.value] : []));
    if (bad) { good.forEach(close); throw bad.reason; }
    return good;
  }
  /** Changes between the whole pictures and the small copies. `shown` puts the new ones where the old ones are worn; the old ones go right after it. */
  async turn(whole: boolean, shown: () => void, packing?: Packing): Promise<void> {
    const retry = whole && this.whole && this.retryDue(packing);
    if (this.gone || (whole === this.whole && !retry)) return;
    this.retryAt = Infinity;
    // Also when it fails: then what is there stays, and nobody asks for the same thing in every frame.
    this.whole = whole;
    let next: THREE.Texture[];
    try { next = await this.all(whole, packing, retry); } catch (e) { console.error("a picture could not be opened again", e); return; }
    if (this.gone || !next.length) { next.forEach(close); return; }
    const before = this.textures; this.textures = next;
    shown(); before.forEach(close);
  }
  dispose(): void { this.gone = true; this.cancel?.(); this.packed = null; this.textures.forEach(close); }
}

/** Frames without anybody close by after which the small copies do. */
const LINGER = 300;
/** Decides which pictures are whole, one pair at a time, so that no frame has to send more than that. */
export class Closeness {
  private readonly last = new WeakMap<Pictures, number>();
  private tick = 0; private busy = false;
  near(p: Pictures): void { this.last.set(p, this.tick); }
  /** Once a frame. `shown` is told whose pictures are new. */
  tend(all: Iterable<Pictures>, shown: (p: Pictures) => void, packing?: Packing): void {
    this.tick++;
    if (this.busy) return;
    let next: Pictures | null = null, retry: Pictures | null = null;
    // Make room first, then dress newly visible characters before revisiting a slow picture.
    for (const p of all) {
      if (p.fixed) continue;
      const ago = this.tick - (this.last.get(p) ?? -LINGER), want = ago < LINGER;
      if (p.whole !== want && (!next || !want)) next = p;
      else if (ago === 1 && !next && !retry && p.retryDue(packing)) retry = p;
    }
    const p = next ?? retry;
    if (!p) return;
    this.busy = true;
    void p.turn(next ? !p.whole : true, () => shown(p), packing).finally(() => { this.busy = false; });
  }
}
