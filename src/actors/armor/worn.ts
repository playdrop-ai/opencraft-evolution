/** What somebody wears, as one small number that travels with their pose: four digits of base five, one for each piece. */
import { itemDef, PIECES } from "../../content/items";

/** 0 is bare. */
export const MADE = ["leather", "iron", "gold", "diamond"] as const;
export type Made = (typeof MADE)[number];
/** Number for `worn`, from the head down as in `Worn`. */
export function wornCode(worn: readonly (string | null)[] | undefined): number {
  let code = 0;
  worn?.forEach((key, n) => {
    const armor = key ? itemDef(key)?.armor : undefined;
    // Something that does not belong there is not shown.
    if (armor && armor.piece === PIECES[n]) code += (MADE.indexOf(armor.made as Made) + 1) * 5 ** n;
  });
  return code;
}
/** What a digit of the number says: 0 for bare, else 1 + the place in `MADE`. */
export const madeAt = (code: number, piece: number): number => Math.floor(code / 5 ** piece) % 5;
