/** Messages between the main thread and the world thread. Arrays are transferred, never shared. */
import type { WorldRegionMesh } from "./mesher";

export type ToWorld =
  | { t: "start"; seed: number; edits: Uint8Array | null }
  /** Where to stream. Radii are in blocks; `keep` is how far a region may drift before it is dropped. */
  | { t: "focus"; x: number; z: number; radius: number; keep: number; dx: number; dz: number }
  | { t: "edit"; x: number; y: number; z: number; state: number }
  | { t: "import"; edits: Uint8Array }
  /** Whether the look on screen sees the land as one body (body.ts). Until somebody says no, it does. */
  | { t: "form"; bent: boolean };

export interface WorldCost { generate: number; light: number; mesh: number; chunks: number; regions: number }
export type FromWorld =
  | { t: "ready" }
  /** Final blocks and light of a chunk. `origins` lists the generated states under its edits. */
  | { t: "chunk"; cx: number; cz: number; blocks: Uint16Array; light: Uint16Array; tops: Uint8Array; origins: Uint16Array }
  | { t: "light"; cx: number; cz: number; light: Uint16Array }
  | { t: "region"; mesh: WorldRegionMesh }
  | { t: "gone"; rx: number; rz: number }
  | { t: "drop"; cx: number; cz: number }
  | { t: "progress"; done: number; total: number; cost: WorldCost };

export type Post = (message: FromWorld, transfer: ArrayBuffer[]) => void;
export const meshBuffers = (m: WorldRegionMesh): ArrayBuffer[] =>
  [...[m.opaque, m.cutout, m.glass, m.liquid].flatMap((b) => [b.data.buffer as ArrayBuffer, b.index.buffer as ArrayBuffer]),
    ...[m.skin.ground, m.skin.leaves, m.skin.plants].map((a) => a.buffer as ArrayBuffer),
    ...(m.skin.fixtures ? [m.skin.fixtures.buffer as ArrayBuffer] : [])];
