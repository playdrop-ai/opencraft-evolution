/** The avatar kit of PlayDrop, fetched the first time somebody has to move: skeleton, walk, run, blows. It comes after the first picture. */
import type * as Kit from "@playdrop/avatar-kit";
import { importAvatar } from "../../retry-module";
import motions from "../../../vendor/avatar-kit/motions.bin?url";

export type KitModule = typeof Kit;
export interface Moves { readonly module: KitModule; readonly bank: Kit.ClipBank }

let once: Promise<Moves> | null = null;
/** The kit with its motions. Every caller gets the same one; a failed try may be repeated. */
export function theKit(): Promise<Moves> {
  return (once ??= (async () => {
    const [module, bytes] = await Promise.all([
      importAvatar("avatar-kit", () => import("@playdrop/avatar-kit")),
      fetch(motions).then((r) => { if (!r.ok) throw new Error(`${motions}: ${r.status}`); return r.arrayBuffer(); }),
    ]);
    return { module, bank: module.readMotions(bytes) };
  })().catch((e) => { once = null; throw e; }));
}
