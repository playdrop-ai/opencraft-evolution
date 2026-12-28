/** The enamel colours (pours.ts) as the shader reads them, and which drawings keep a picture of their own instead. */
import * as THREE from "three/webgpu";
import { BLOCKS } from "../../../content/blocks";
import { LAND_NAMES, PLACES } from "../../../art/layers";
import { SET, layerOf } from "./marks";
import { CUT, POURS, type Pour } from "./pours";

export * from "./pours";

/** Drawings that nothing in this look asks for: it cracks its glaze in its own way, and paints its own flames. */
const UNSEEN = /^(crack_\d|flames)$/;
/** The drawings that keep their picture, in the order of the picture array. */
export const PICTURES: readonly string[] = LAND_NAMES.filter((n) => !POURS[n] && !UNSEEN.test(n));
/** Pictures without brass at their borders: holes, thin things and small ones. */
const BARE = /sapling|grass|fern|dandelion|poppy|cornflower|mushroom|cane|bush|lily|vines|carrots|wheat|ladder|bars|torch|lantern|flames|flag|campfire/;
const WET = /^(iron|stone_bricks|bricks|cobblestone|chest|furnace)/;

const isSet = (layer: number): boolean => layer >= SET[0] && layer <= SET[1];
const rgb24 = (hex: string) => parseInt(hex.slice(1), 16);
const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));

/** Darker by a share, still as a hex number. */
const dim = (hex: string, k: number) => { const n = rgb24(hex), c = (s: number) => Math.round(((n >> s) & 255) * k); return (c(16) << 16) | (c(8) << 8) | c(0); };

/**
 * Two RGBA32UI texels per drawing, one row for walls and one for tops and undersides. In the first, each channel is an
 * sRGB colour in the low 24 bits and one parameter in the high 8.
 *  r: light + gloss   g: mid + layer of the mark or of the picture   b: deep + cut   a: accent + glow (a picture: 1 where it wears brass)
 * The second, `WASH_ROW` further down, holds the two washes. The last row belongs to blocks: 1 for one that is not a full cube.
 */
export const PALETTE_WIDE = 256, WASH_ROW = 2, SHAPE_ROW = 4;
export function buildPalette(): Uint32Array<ArrayBuffer> {
  const data = new Uint32Array(PALETTE_WIDE * (SHAPE_ROW + 1) * 4);
  for (const [name, { layer }] of PLACES) {
    const pour = POURS[name], picture = PICTURES.indexOf(name);
    for (let flat = 0; flat < 2; flat++) {
      const o = (flat * PALETTE_WIDE + layer) * 4, w = ((flat + WASH_ROW) * PALETTE_WIDE + layer) * 4;
      if (!pour) {
        const white = 0xffffff;
        data.set([(white | (byte(WET.test(name) ? 0.5 : 0.2) << 24)) >>> 0, (white | (Math.max(0, picture) << 24)) >>> 0, (white | (CUT.drawn << 24)) >>> 0, (white | (byte(BARE.test(name) ? 0 : 1) << 24)) >>> 0], o);
        data.set([white, white, 0, 0], w);
        continue;
      }
      const p: Pour = flat ? { ...pour, ...pour.flat } : pour, mark = layerOf(p.mark ?? "plain"), still = isSet(mark) || p.mark === "loam" || p.mark === "sod";
      data[o] = (rgb24(p.light) | (byte(p.gloss ?? 0.3) << 24)) >>> 0;
      data[o + 1] = (rgb24(p.mid) | (mark << 24)) >>> 0;
      data[o + 2] = (rgb24(p.deep) | ((p.cut ?? CUT.solid) << 24)) >>> 0;
      data[o + 3] = (rgb24(p.accent ?? p.light) | (byte(p.glow ?? 0) << 24)) >>> 0;
      data[w] = p.wash ? rgb24(p.wash[0]) : rgb24(still ? p.light : p.accent ?? p.light);
      data[w + 1] = p.wash ? rgb24(p.wash[1]) : still ? rgb24(p.light) : dim(p.light, 0.93);
    }
  }
  for (const b of BLOCKS) data[(SHAPE_ROW * PALETTE_WIDE + b.id) * 4] = b.shape === "cube" ? 0 : 1;
  return data;
}

export function buildPaletteTexture(): THREE.DataTexture {
  const tex = new THREE.DataTexture(buildPalette(), PALETTE_WIDE, SHAPE_ROW + 1, THREE.RGBAIntegerFormat, THREE.UnsignedIntType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.unpackAlignment = 4;
  tex.needsUpdate = true;
  tex.name = "toon-palette";
  return tex;
}
