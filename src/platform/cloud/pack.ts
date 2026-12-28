/** Shrinks the state of a world before it is saved. JSON full of repeated field names packs to about a tenth. */
import { fromBase64, toBase64 } from "../../world";
import type { Packed } from "./doc";
import { inflate } from "./inflate";

const TAG = "z1:";
/** Below this the text is not worth the work. */
const SMALL = 1024;

export async function packState(state: Packed): Promise<Packed> {
  if (typeof state === "string" || typeof CompressionStream === "undefined") return state;
  const json = JSON.stringify(state);
  if (json.length < SMALL) return state;
  const small = new Blob([json]).stream().pipeThrough(new CompressionStream("deflate"));
  const text = TAG + toBase64(new Uint8Array(await new Response(small).arrayBuffer()));
  return text.length < json.length ? text : state;
}
/** At once, because two versions may have to be joined while the page is closing. Throws on damaged text. */
export function unpackState(state: Packed | null): unknown {
  if (typeof state !== "string") return state;
  if (!state.startsWith(TAG)) throw new Error("save_state_unknown_format");
  return JSON.parse(new TextDecoder().decode(inflate(fromBase64(state.slice(TAG.length))))) as unknown;
}
