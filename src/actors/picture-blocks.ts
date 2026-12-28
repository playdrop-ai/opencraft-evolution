/** Large character and coat maps. Downsample the straight alpha mask separately from the pigment. */
import { compress, type Blocks } from "../render/texture-blocks";
import type { PictureFile } from "./pictures";

export type Packing = Exclude<Blocks, "none">;
export interface PackRequest { files: readonly PictureFile[]; packing: Packing }
export interface PackedMap { width: number; height: number; data: Uint8Array<ArrayBuffer> }

/** Colour under a zero alpha texel can be visible in our shaders. Keep it when converting native decoder output. */
export function rgba(bytes: Uint8Array<ArrayBuffer>, format: VideoPixelFormat | null): void {
  if (format !== "RGBA" && format !== "BGRA" && format !== "RGBX" && format !== "BGRX") throw new Error("Unpacked colour is unavailable");
  const swap = format.startsWith("B"), opaque = format.endsWith("X");
  let mask = false, straight = false;
  for (let i = 0; i < bytes.length; i += 4) {
    if (swap) { const red = bytes[i + 2]; bytes[i + 2] = bytes[i]; bytes[i] = red; }
    if (opaque) bytes[i + 3] = 255;
    else if (bytes[i + 3] !== 255) {
      mask = true;
      if (bytes[i + 3] === 0 && (bytes[i] || bytes[i + 1] || bytes[i + 2])) straight = true;
    }
  }
  // Our mask maps store pigment even at zero alpha. On a decoder which premultiplies
  // the output, or a new mask with no such witness, fall back to createImageBitmap.
  if (mask && !straight) throw new Error("Cannot verify straight alpha");
}

const linear = Uint16Array.from({ length: 256 }, (_, i) => Math.round(65535 * (i < 11 ? i / (255 * 12.92) : ((i / 255 + .055) / 1.055) ** 2.4)));
const srgb = Uint8Array.from({ length: 65536 }, (_, i) => Math.round(255 * (i <= 205 ? i * 12.92 / 65535 : 1.055 * (i / 65535) ** (1 / 2.4) - .055)));

export function smaller(p: Uint8Array<ArrayBuffer>, n: number, color: boolean): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(n * n), row = 4 * n;
  for (let y = 0, to = 0; y < n; y += 2) for (let x = 0; x < n; x += 2) {
    let j = y * row + x * 4;
    for (let c = 0; c < 4; c++, j++) {
      const a = p[j], b = p[j + 4], d = p[j + row], e = p[j + row + 4];
      out[to++] = color && c < 3 ? srgb[(linear[a] + linear[b] + linear[d] + linear[e] + 2) >> 2] : (a + b + d + e + 2) >> 2;
    }
  }
  return out;
}

export async function packMap(file: PictureFile, packing: Packing): Promise<PackedMap[]> {
  const decoder = new ImageDecoder({ type: file.blob.type, data: await file.blob.arrayBuffer(), colorSpaceConversion: "none" });
  let pixels: Uint8Array<ArrayBuffer>, size: number;
  try {
    const { image } = await decoder.decode();
    try {
      size = image.codedWidth;
      if (size !== image.codedHeight || size < 256 || size > 2048 || (size & (size - 1))) throw new Error("Keep this map uncompressed");
      pixels = new Uint8Array(size * size * 4);
      // A planar opaque frame needs conversion. For alpha maps copy native bytes so a mask
      // never premultiplies the colour data (including completely transparent pixels).
      const planar = image.format === "I420";
      const planes = await image.copyTo(pixels, planar ? { format: "RGBA" } : {});
      if (planes.length !== 1 || planes[0].stride !== size * 4 || planes[0].offset) throw new Error("Unsupported decoder layout");
      if (!planar) rgba(pixels, image.format);
    } finally { image.close(); }
  } finally { decoder.close(); }
  const levels: PackedMap[] = [];
  for (let n = size; n; n >>= 1) {
    levels.push({ width: n, height: n, data: compress(pixels, n, packing, file.color ? "colour" : "surface") });
    if (n > 1) pixels = smaller(pixels, n, file.color);
  }
  return levels;
}
