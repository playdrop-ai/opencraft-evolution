/**
 * The pictures of a body or of the coats of the animals. Whole ones lie on the graphics card only while somebody stands close by in the look
 * on screen; at all other times a small copy does. Four looks with everything whole took 170 MB there, most of it for looks nobody saw.
 */
import * as THREE from "three/webgpu";

export interface PictureFile { blob: Blob; color: boolean; /** Squares with sharp edges. They are small as they are. */ crisp?: boolean; anisotropy?: number }
/** Side of the small copy as a share of the whole one, and the least it may have. */
const SHARE = 1 / 4, LEAST = 256;
const PLAIN = { premultiplyAlpha: "none", colorSpaceConversion: "none" } as const;

/** Decoded off the main thread, clear texels with their colour. */
async function open({ blob, color, crisp = false, anisotropy = 4 }: PictureFile, whole: boolean): Promise<THREE.Texture> {
  let bitmap = await createImageBitmap(blob, PLAIN); const side = Math.max(bitmap.width, bitmap.height);
  if (!whole && !crisp && side > LEAST) {
    const all = bitmap, k = Math.max(SHARE, LEAST / side);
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
const close = (t: THREE.Texture): void => { t.dispose(); t.version = 0; (t.image as Partial<ImageBitmap>).close?.(); };

export class Pictures {
  /** In the order of the files. */
  textures: readonly THREE.Texture[] = [];
  whole = false;
  /** Nothing here has a small copy. */
  readonly fixed: boolean;
  private gone = false;
  private constructor(private readonly files: readonly PictureFile[]) { this.fixed = files.every((f) => f.crisp); }
  static async of(files: readonly PictureFile[], whole = false): Promise<Pictures> { const p = new Pictures(files); p.whole = whole; p.textures = await p.all(whole); return p; }
  private async all(whole: boolean): Promise<THREE.Texture[]> {
    const got = await Promise.allSettled(this.files.map((f) => open(f, whole))), bad = got.find((g) => g.status === "rejected"), good = got.flatMap((g) => (g.status === "fulfilled" ? [g.value] : []));
    if (bad) { good.forEach(close); throw bad.reason; }
    return good;
  }
  /** Changes between the whole pictures and the small copies. `shown` puts the new ones where the old ones are worn; the old ones go right after it. */
  async turn(whole: boolean, shown: () => void): Promise<void> {
    if (whole === this.whole || this.gone) return;
    // Also when it fails: then what is there stays, and nobody asks for the same thing in every frame.
    this.whole = whole;
    let next: THREE.Texture[];
    try { next = await this.all(whole); } catch (e) { console.error("a picture could not be opened again", e); return; }
    if (this.gone) { next.forEach(close); return; }
    const before = this.textures; this.textures = next;
    shown(); before.forEach(close);
  }
  dispose(): void { this.gone = true; this.textures.forEach(close); }
}

/** Frames without anybody close by after which the small copies do. */
const LINGER = 300;
/** Decides which pictures are whole, one pair at a time, so that no frame has to send more than that. */
export class Closeness {
  private readonly last = new WeakMap<Pictures, number>();
  private tick = 0; private busy = false;
  near(p: Pictures): void { this.last.set(p, this.tick); }
  /** Once a frame. `shown` is told whose pictures are new. */
  tend(all: Iterable<Pictures>, shown: (p: Pictures) => void): void {
    this.tick++;
    if (this.busy) return;
    let next: Pictures | null = null;
    // Room is made first.
    for (const p of all) { const want = this.tick - (this.last.get(p) ?? -LINGER) < LINGER; if (!p.fixed && p.whole !== want && (!next || !want)) next = p; }
    if (!next) return;
    const p = next; this.busy = true;
    void p.turn(!p.whole, () => shown(p)).finally(() => { this.busy = false; });
  }
}
