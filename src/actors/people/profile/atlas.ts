/** Fit the equipped skin's materials into one draw. Both the atlas and the source kit instance live in memory only. */
import type * as THREE from "three/webgpu";

export interface Swatch {
  readonly map: THREE.Texture | null;
  readonly x: number; readonly y: number; readonly w: number; readonly h: number;
}

const canvas = (width: number, height = width): HTMLCanvasElement => {
  const c = document.createElement("canvas"); c.width = width; c.height = height; return c;
};

const image = (c: HTMLCanvasElement): Promise<Blob> => new Promise((resolve, reject) => {
  c.toBlob((blob) => { if (blob) resolve(blob); else reject(new Error("profile_atlas_unavailable")); });
});

/** Some of the kit's face maps are data textures. Other maps already have a drawable source. */
function source(map: THREE.Texture, cutout: boolean, w: number, h: number): CanvasImageSource {
  const pixels = map.image as { width: number; height: number; data?: Uint8Array };
  if (!pixels.data && cutout) return map.image as CanvasImageSource;
  // Read browser images at the scaled size. A full 4K image could occupy 64 MB for this step alone.
  const c = pixels.data ? canvas(pixels.width, pixels.height) : canvas(w, h);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  let data: ImageData;
  if (pixels.data) data = new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height);
  else { ctx.drawImage(map.image as CanvasImageSource, 0, 0, w, h); data = ctx.getImageData(0, 0, w, h); }
  // Opaque kit materials sometimes pack unrelated numbers in alpha. Preserve the RGB bytes
  // before the browser premultiplies a data texture, even where the fourth byte is zero.
  if (!cutout) for (let i = 3; i < data.data.length; i += 4) data.data[i] = 255;
  ctx.putImageData(data, 0, 0);
  return c;
}

const dimensions = (map: THREE.Texture | null) => map?.image as { width: number; height: number } | undefined;

type Material = THREE.MeshStandardMaterial;
const cutout = (m: Material): boolean => m.alphaTest > 0 || m.transparent;
const pause = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

/** The skin shader adds a weave above 0.7. Keep faces, hair, metal and glossy leather below that band. */
const cloth = (m: Material): boolean => /(?:cloth|body|fabric|wool)/i.test(m.name)
  && !/(?:hair|skin|metal|face)/i.test(m.name) && !(m.metalness > 0.45 && !m.metalnessMap);

function shared(a: Material, b: Material, real: boolean): boolean {
  return a.map === b.map && cutout(a) === cutout(b) && a.roughness === b.roughness &&
    (!real || (a.normalMap === b.normalMap && a.roughnessMap === b.roughnessMap && a.metalnessMap === b.metalnessMap &&
      a.metalness === b.metalness && cloth(a) === cloth(b)));
}

/** Decode the glTF channels at the destination size. glTF packs roughness into green and metalness into blue. */
function detail(m: Material, w: number, h: number): ImageData {
  const c = canvas(w, h), ctx = c.getContext("2d", { willReadFrequently: true })!;
  const sample = (map: THREE.Texture | null): Uint8ClampedArray | null => {
    if (!map?.image) return null;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(source(map, true, w, h), 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h).data;
  };
  const norm = sample(m.normalMap), rough = sample(m.roughnessMap);
  const metal = m.metalnessMap === m.roughnessMap ? rough : sample(m.metalnessMap);
  const dst = ctx.createImageData(w, h), data = dst.data, fabric = cloth(m);
  for (let i = 0; i < data.length; i += 4) {
    const polish = (m.metalness ?? 0) * (metal ? metal[i + 2] / 255 : 1);
    const r = (m.roughness ?? 0.65) * (rough ? rough[i + 1] / 255 : 1);
    data[i] = norm ? 128 + (norm[i] - 128) * 0.75 : 128;
    data[i + 1] = norm ? 128 + (norm[i + 1] - 128) * 0.75 : 128;
    data[i + 2] = 255 * Math.max(0.18, Math.min(r, fabric && polish < 0.3 ? 0.86 : 0.685));
    data[i + 3] = 255;
  }
  return dst;
}

/** Repeat the rim into the padding to keep the neighbouring swatch out of the first mip levels. */
function rim(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, pad: number): void {
  for (const d of [-1, 1]) {
    ctx.drawImage(ctx.canvas, x + (d > 0 ? w - 1 : 0), y, 1, h, x + (d > 0 ? w : -pad), y, pad, h);
    ctx.drawImage(ctx.canvas, x - pad, y + (d > 0 ? h - 1 : 0), w + pad * 2, 1, x - pad, y + (d > 0 ? h : -pad), w + pad * 2, pad);
  }
}

export class Atlas {
  private readonly areas = new Map<Material, Swatch>();
  private readonly tiles: { material: Material; area: Swatch }[] = [];
  private readonly color: HTMLCanvasElement;
  private readonly surface: HTMLCanvasElement;
  private readonly real: boolean;
  private readonly smooth: boolean;

  constructor(materials: Material[], level: number, small: boolean) {
    this.smooth = level >= 4;
    this.real = level === 5;
    const unique = [...new Set(materials)], tiles: Material[] = [];
    for (const m of unique) if (!tiles.some((a) => shared(a, m, this.real))) tiles.push(m);
    const limit = !this.smooth ? 2048 : level === 4 ? (small ? 512 : 768) : (small ? 768 : 1152);
    const columns = Math.ceil(Math.sqrt(tiles.length)), rows = Math.ceil(tiles.length / columns);
    const cell = (n: number, direction: "width" | "height") =>
      Math.min(Math.floor(limit / n), 8 + Math.max(4, ...tiles.map((m) => dimensions(m.map)?.[direction] ?? 0)));
    const cw = cell(columns, "width"), ch = cell(rows, "height");
    this.color = canvas(columns * cw, rows * ch);
    const scale = small ? 3 : 2;
    this.surface = this.real ? canvas(Math.ceil(this.color.width / scale), Math.ceil(this.color.height / scale)) : canvas(columns * 8, rows * 8);
    for (const [i, material] of tiles.entries()) {
      const { map } = material, x = i % columns * cw + 4, y = Math.floor(i / columns) * ch + 4;
      const w = Math.min(dimensions(map)?.width || 4, cw - 8), h = Math.min(dimensions(map)?.height || 4, ch - 8);
      const area = { map, x: x / this.color.width, y: y / this.color.height, w: w / this.color.width, h: h / this.color.height };
      this.tiles.push({ material, area });
      for (const m of unique) if (shared(material, m, this.real)) this.areas.set(m, area);
    }
  }

  colorOf(m: Material): Swatch { return this.areas.get(m)!; }

  async pictures(): Promise<Record<string, Blob>> {
    const ink = this.color.getContext("2d")!, surface = this.surface.getContext("2d")!;
    ink.imageSmoothingEnabled = this.smooth;
    let start = performance.now();
    for (const [i, { material, area }] of this.tiles.entries()) {
      const { map } = area, x = Math.round(area.x * this.color.width), y = Math.round(area.y * this.color.height);
      const w = Math.round(area.w * this.color.width), h = Math.round(area.h * this.color.height);
      if (map) ink.drawImage(source(map, cutout(material), w, h), x, y, w, h);
      else { ink.fillStyle = "#fff"; ink.fillRect(x, y, w, h); }
      rim(ink, x, y, w, h, 4);
      if (this.real) {
        const u = Math.round(area.x * this.surface.width), v = Math.round(area.y * this.surface.height);
        const a = Math.max(1, Math.round(area.w * this.surface.width)), b = Math.max(1, Math.round(area.h * this.surface.height));
        surface.putImageData(detail(material, a, b), u, v);
        rim(surface, u, v, a, b, 1);
      } else if (this.smooth) {
        const columns = this.surface.width / 8;
        surface.fillStyle = `rgb(128 128 ${Math.round((material.roughness ?? 0.7) * 255)})`;
        surface.fillRect(i % columns * 8, Math.floor(i / columns) * 8, 8, 8);
      }
      if (performance.now() - start > 5) { await pause(); start = performance.now(); }
    }
    const paint = await image(this.color);
    return this.smooth ? { paint, surface: await image(this.surface) } : { paint };
  }
}
