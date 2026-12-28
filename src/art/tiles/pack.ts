/**
 * The drawings as the graphics card wants them: every one a layer of 16 x 16 texels with its smaller levels, and a table
 * that says which layer a block shows on which side. Plain arrays, so tests and node tools read them as well.
 */
import { BLOCKS, type BlockDef } from "../../content/blocks";
import { facesOf, FACE_STRIDE, namesInUse, VARIANTS } from "../shown";
import { DRAWING_NAMES, DRAWINGS, tileOf } from ".";
import { chain, shrinkColor, shrinkData } from "../mips";
import type { ArrayMap } from "../maps";
import { SIDE, type Tile } from "./tile";

/** Where a drawing starts in an array, how many pictures it has and how many of them pass in a second. */
export interface Place { layer: number; frames: number; pace: number }
export type Places = ReadonlyMap<string, Place>;

const AREA = SIDE * SIDE, CRACK = /^crack_/;
/** Drawings that something shows: a block, the hand of somebody who digs, or fire. */
export const landNames = (): string[] => { const used = namesInUse(); return DRAWING_NAMES.filter((n) => used.has(n) || CRACK.test(n) || n === "flames"); };

/** Lays drawings one behind the other, with all their frames or with the first one only. */
export function placesOf(names: readonly string[], moving: boolean): { places: Places; layers: number } {
  const places = new Map<string, Place>();
  let layer = 0;
  for (const name of names) { const { frames, pace } = DRAWINGS[name], n = moving ? frames : 1; places.set(name, { layer, frames: n, pace: n > 1 ? pace : 0 }); layer += n; }
  return { places, layers: layer };
}

/** Which drawings have holes that must keep their share when they shrink. Panes and water are thin, not cut. */
export function cutNames(): Set<string> {
  const out = new Set<string>();
  for (const b of BLOCKS) if (b.bucket === "cutout" && b.id) for (let v = 0; v < VARIANTS; v++) for (const s of facesOf(b, v)) out.add(s.tile);
  return out;
}

/**
 * Colour under a hole. Nobody sees it, but a smooth edge mixes a little of it in, and black would draw a dark hair around
 * every leaf. So it takes the tone of the nearest texels that are there.
 */
export function bled(t: Tile): Uint8Array {
  const out = new Uint8Array(AREA * 4), known = new Uint8Array(AREA);
  for (let i = 0; i < AREA; i++) { out.set(t.rgb.subarray(i * 3, i * 3 + 3), i * 4); out[i * 4 + 3] = t.alpha[i]; known[i] = t.alpha[i] ? 1 : 0; }
  if (!known.includes(1)) return out;
  while (known.includes(0)) {
    const now = known.slice();
    for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
      const i = y * SIDE + x; if (now[i]) continue;
      let n = 0; const sum = [0, 0, 0];
      for (const [a, b] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (a < 0 || b < 0 || a >= SIDE || b >= SIDE || !now[b * SIDE + a]) continue;
        n++; for (let c = 0; c < 3; c++) sum[c] += out[(b * SIDE + a) * 4 + c];
      }
      if (n) { for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round(sum[c] / n); known[i] = 1; }
    }
  }
  return out;
}

function levels(name: string, srgb: boolean, pictures: readonly Uint8Array[], holes: readonly boolean[]): ArrayMap {
  const chains = pictures.map((p, i) => chain(p, SIDE, srgb ? shrinkColor : shrinkData, holes[i]));
  return {
    name, size: SIDE, layers: pictures.length, srgb, filter: "linear", clamp: true,
    levels: chains[0].map((_, k) => { const size = chains[0][k].length, out = new Uint8Array(size * pictures.length); chains.forEach((c, i) => out.set(c[k], i * size)); return out; }),
  };
}

export interface TilePack { places: Places; layers: number; /** sRGB and coverage. */ color: ArrayMap; /** Shines, living green, height; four bytes a texel. */ marks: ArrayMap }
export function packTiles(names: readonly string[] = landNames(), moving = true): TilePack {
  const { places, layers } = placesOf(names, moving), cut = cutNames(), color: Uint8Array[] = [], marks: Uint8Array[] = [], holes: boolean[] = [];
  for (const [name, { frames }] of places) for (let f = 0; f < frames; f++) {
    const t = tileOf(name, f), m = new Uint8Array(AREA * 4);
    for (let i = 0; i < AREA; i++) m.set([t.glow[i], t.green[i], t.high[i], 255], i * 4);
    color.push(bled(t)); marks.push(m); holes.push(cut.has(name) || CRACK.test(name));
  }
  return { places, layers, color: levels("tiles-color", true, color, holes), marks: levels("tiles-marks", false, marks, holes.map(() => false)) };
}

export const FAMILIES: readonly BlockDef["family"][] = ["earth", "sand", "rock", "wood", "leaf", "plant", "seam", "glass", "cloth", "metal", "liquid"];
export const TABLE_WIDE = VARIANTS * FACE_STRIDE;
/** Column of a block's row that no face uses. It holds the variant in which the block is carried and lies on the ground. */
export const CARRIED = FACE_STRIDE - 1;
/** Four bytes for every side of every state: [layer][frames as a power of two, pace * 16][turn, mirror * 4, loose * 8][own light, family * 16]. */
export function shownTable(places: Places): Uint8Array {
  const out = new Uint8Array(TABLE_WIDE * BLOCKS.length * 4), missing = places.get("dirt") ?? { layer: 0, frames: 1, pace: 0 };
  for (const b of BLOCKS) {
    const last = Math.max(...b.glow) + FAMILIES.indexOf(b.family) * 16;
    if (b.id) for (let v = 0; v < VARIANTS; v++) facesOf(b, v).forEach((s, f) => {
      const p = places.get(s.tile) ?? missing;
      out.set([p.layer, Math.round(Math.log2(p.frames)) + p.pace * 16, s.turn + (s.mirror ? 4 : 0) + s.loose * 8, last], (b.id * TABLE_WIDE + v * FACE_STRIDE + f) * 4);
    });
    out[(b.id * TABLE_WIDE + CARRIED) * 4] = b.fresh ?? 0;
  }
  return out;
}
