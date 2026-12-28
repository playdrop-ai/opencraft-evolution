/**
 * Which land a world stands on. A seed grows another land with every version of the generator, so houses that were built on
 * one version would stand buried or in the air on the next. Such a world stays closed, and nothing in it is touched.
 */
import { isOldSave } from "../sim";
import { GENERATOR_VERSION, decodeEdits, fromBase64 } from "../world";

export type OtherLand = "older" | "newer";
export const landOf = (gen: number, now = GENERATOR_VERSION): OtherLand | null => (gen === now ? null : gen > now ? "newer" : "older");

/** The version written into packed edits. Worlds without a single edit have no house that could be buried, so any land will do. */
export function landOfEdits(edits: string): number {
  if (!edits) return GENERATOR_VERSION;
  const { generator, cells } = decodeEdits(fromBase64(edits));
  return cells.length ? generator : GENERATOR_VERSION;
}
/** The land that 1.x built on. */
const OLD_LAND = 3;
/**
 * The same for a whole world. One of 1.x stays one of 1.x even where nobody has built anything: what its maker carries and has done
 * belongs to another game.
 */
export const landOfWorld = (state: unknown, edits: string): number => (isOldSave(state) ? Math.min(landOfEdits(edits), OLD_LAND) : landOfEdits(edits));
