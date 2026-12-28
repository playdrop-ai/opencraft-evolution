/**
 * Why a block would not go down. The simulation says it with the sign `cantPlace`, which comes with the refused press, alone
 * and in a shared world; this only picks the sentence for it. Nothing is guessed here.
 */
import { BLOCK, blockDef } from "../content/blocks";
import { digSeconds, itemDef, placedBlock } from "../content/items";
import type { BlockState } from "../contract";
import type { SimCue } from "../sim";

/** Each has its sentence in the texts as "no.<why>". `room` is the room of a shared world that took a block back. */
export type Why = "far" | "air" | "finger" | "taken" | "self" | "ground" | "earth" | "field" | "sand" | "water" | "pond" | "wall" | "torch" | "hang" | "door" | "bed" | "edge" | "room" | "pickaxe" | "harder" | "side";

/** `by` is on the signs of friends. What does not fit for them is their own affair. */
export type CantPlace = Extract<SimCue, { type: "cantPlace" }> & { by?: number };
export const refusalIn = (cues: readonly SimCue[], me: number): CantPlace | null =>
  (cues as readonly (SimCue & { by?: number })[]).find((c): c is CantPlace => c.type === "cantPlace" && (c.by === undefined || c.by === me)) ?? null;

/** Plants that want something else than earth. */
const WANTS: Readonly<Record<string, Why>> = { cactus: "sand", dead_bush: "sand", sugar_cane: "water", lily_pad: "pond" };
/** The sentence for a sign. What a block needs to stand on is a matter of what it is, so there the block has its say. */
export function whyOf({ why, block }: Pick<CantPlace, "why" | "block">): Why {
  const { shape, key } = blockDef(BLOCK[block] ?? 0);
  if (why === "self") return "self";
  if (why === "height") return "edge";
  if (why === "room") return shape === "door" || shape === "bed" ? shape : "taken";
  return WANTS[key] ?? (shape === "plant" ? "earth" : shape === "crop" ? "field" : shape === "ladder" ? "wall" : shape === "torch" ? "torch" : shape === "lamp" && key !== "signal_flag" ? "hang" : "ground");
}
/** Digging goes on, but what is dug will leave nothing: it wants a pickaxe, or a harder one than this. Null while all is well. */
export function wasted(state: BlockState, held: string | null): "pickaxe" | "harder" | null {
  const def = blockDef(state), tool = held ? itemDef(held)?.tool : undefined;
  if (def.tool !== "pickaxe" || def.toughness === Infinity || digSeconds(state, tool).yields) return null;
  return tool?.kind === "pickaxe" ? "harder" : "pickaxe";
}
/** Whether a press with this in hand is meant to set something down. */
export const sets = (item: string | null): boolean => !!item && placedBlock(item) > 0 && !itemDef(item)?.meal;

/** Used wherever one stands and looks: something to eat, a bow, a line, a shield. */
export const inAir = (item: string | null): boolean => { const def = item ? itemDef(item) : undefined, kind = def?.tool?.kind; return !!def?.meal || kind === "bow" || kind === "rod" || kind === "grapple" || kind === "shield"; };

/** Once may be a slip, so the marks only shake. Only when it happens again at once does the game say why. */
export class Refusals {
  private last = -Infinity;
  constructor(private readonly within = 4000) {}
  /** True when this is the second in a row, or a later one. */
  again(now: number): boolean { const twice = now - this.last < this.within; this.last = now; return twice; }
  /** Something went down: whatever was wrong is over. */
  clear(): void { this.last = -Infinity; }
}
