/** What a block looks like on its picture: a few boxes seen from a corner, or its flat drawing. */
import { BLOCK, type BlockDef } from "../../content/blocks";
import { V_HEAD } from "../../world/variants";
import { shownOn, type Shown } from "../shown";
import { thingOf } from "../styles/toon-things";

/** Corners in sixteenths of a block. */
export type Corners = readonly [number, number, number, number, number, number];
export interface Box { at: Corners; /** The state whose drawings it wears, and by how many blocks it stands beside the first one along Z. */ variant: number; along: number }
export type Form = { boxes: readonly Box[] } | { card: readonly Shown[] };

const of = (variant: number, list: readonly Corners[]): Form => ({ boxes: list.map((at) => ({ at, variant, along: 0 })) });
/** Blocks whose drawing says more than their few boxes would. */
const FLAT = new Set(["plant", "crop", "ladder", "flat", "torch", "pane"]);

/** The eye looks from +X, +Y, +Z: what has a front turns it to the left side of the picture, and a stair climbs away. */
export function formOf(b: BlockDef): Form {
  const v = b.fresh ?? (b.stages ? b.stages - 1 : 0);
  if (FLAT.has(b.shape)) return { card: [shownOn(b, v, b.shape === "flat" ? 2 : 4)] };
  switch (b.shape) {
    case "door": return { card: [shownOn(b, 8 + 3, 4), shownOn(b, 3, 4)] };
    case "half": return of(v, [[0, 0, 0, 16, 8, 16]]);
    case "stair": return of(v, [[0, 0, 0, 16, 8, 16], [0, 8, 0, 16, 16, 8]]);
    case "gate": return of(v, [[0, 3, 7, 2, 16, 9], [14, 3, 7, 16, 16, 9], [2, 12, 7, 14, 15, 9], [2, 6, 7, 14, 9, 9], [4, 9, 7, 6, 12, 9], [10, 9, 7, 12, 12, 9]]);
    case "hatch": return of(3, [[0, 0, 0, 16, 3, 16]]);
    case "rail": return of(v, [[0, 0, 6, 4, 16, 10], [12, 0, 6, 16, 16, 10], [4, 12, 7, 12, 15, 9], [4, 6, 7, 12, 9, 9]]);
    case "wall": return of(v, [[4, 0, 4, 12, 16, 12], [0, 0, 5, 4, 14, 11], [12, 0, 5, 16, 14, 11]]);
    case "layer": return of(v, [[0, 0, 0, 16, 2, 16]]);
    case "chest": return of(2, [[1, 0, 1, 15, 14, 15]]);
    case "bed": return { boxes: [
      { at: [0, 3, 0, 16, 9, 16], variant: 3, along: 0 }, { at: [0, 0, 13, 3, 3, 16], variant: 3, along: 0 }, { at: [13, 0, 13, 16, 3, 16], variant: 3, along: 0 },
      { at: [0, 3, 0, 16, 9, 16], variant: 3 | V_HEAD, along: -1 }, { at: [13, 0, 0, 16, 3, 3], variant: 3 | V_HEAD, along: -1 },
    ] };
    case "lamp":
      if (b.id === BLOCK.lantern) return of(v, [[5, 0, 5, 11, 7, 11], [6, 7, 6, 10, 9, 10]]);
      if (b.id === BLOCK.signal_flag) return of(v, [[4, 0, 7, 6, 16, 9], [6, 7, 7.5, 15, 15, 8.5]]);
      if (b.id === BLOCK.brazier) return of(v, [[6, 0, 6, 10, 6, 10], [2, 6, 2, 14, 12, 14]]);
      return of(v, [[2, 0, 2, 14, 3, 14], [5, 3, 5, 11, 10, 11], [3, 10, 3, 13, 16, 13]]);
    case "station":
      return b.id === BLOCK.cactus ? of(v, [[1, 0, 1, 15, 16, 15]]) : of(v, [[0, 0, 1, 16, 4, 5], [0, 0, 11, 16, 4, 15], [1, 3, 0, 5, 7, 16], [11, 3, 0, 15, 7, 16]]);
    default: return of(b.turn === "front" ? 2 : v, [[0, 0, 0, 16, 16, 16]]);
  }
}
/** Toon: the name under which it has painted what one carries (../styles/toon-things.ts). Plants have more than one drawing, and the one that is shown on a picture is the thing of that name. */
export function nameOfThing(key: string, block: BlockDef | null | undefined): string {
  const form = !thingOf(key) && block?.id ? formOf(block) : null;
  return form && "card" in form ? form.card[form.card.length - 1].tile : key;
}
