/**
 * Where a tool bites, in the axes of its sculpt: the fist is the origin, the haft runs up +Y and the edge looks along +Z. Each look
 * draws its tools at a size of its own, so each has numbers of its own, by the level of the body. They are measured on the meshes
 * that are drawn; tests/actors/edge-tools.test.ts holds them to those.
 */
import { itemDef } from "../../content/items";

/** The part of the edge that may land: from `low` to `high` along the haft, `out` in front of it. A tooth or a tip is one point. */
export interface Edge { low: number; high: number; out: number; /** How far the swing leans over to the right, in degrees: a pick comes straight down, a sword slantwise. */ slant: number }
type Row = Readonly<Record<number, readonly [low: number, high: number, out: number]>>;

const EDGES: Readonly<Record<string, { slant: number; at: Row }>> = {
  sword: { slant: 40, at: { 1: [0.36, 0.84, 0.095], 3: [0.3, 0.73, 0.042], 4: [0.26, 0.49, 0.053], 5: [0.3, 0.72, 0.034] } },
  pickaxe: { slant: 16, at: { 1: [0.428, 0.428, 0.382], 3: [0.375, 0.375, 0.292], 4: [0.2, 0.2, 0.214], 5: [0.358, 0.358, 0.291] } },
  axe: { slant: 28, at: { 1: [0.32, 0.32, 0.413], 3: [0.45, 0.45, 0.194], 4: [0.24, 0.24, 0.23], 5: [0.44, 0.44, 0.19] } },
  hoe: { slant: 9, at: { 1: [0.451, 0.451, 0.344], 3: [0.5, 0.5, 0.139], 4: [0.24, 0.24, 0.22], 5: [0.493, 0.493, 0.129] } },
  shovel: { slant: 9, at: { 1: [0.73, 0.73, 0.01], 3: [0.7, 0.7, 0.01], 4: [0.39, 0.39, 0.02], 5: [0.712, 0.712, 0.008] } },
};
/** Anything else with a haft, like a torch or a bone, touches with its far end. */
const TIP = { slant: 20, at: [0.34, 0.34, 0.01] } as const;

/** The Toon painting is a small inventory cutout. Give it the same working
 * length as forged steel in another player's hand. The close-up camera has
 * independent sizing and fitting. Scale around the grip, never the wrist. */
export function heldScale(key: string, level?: number): number {
  if (level !== 4) return 1;
  switch (itemDef(key)?.tool?.kind) {
    case "sword": return 1.52;
    case "axe": return 1.34;
    case "pickaxe": case "hoe": case "shovel": return 1.64;
    default: return 1;
  }
}

const cache = new Map<string, Edge>();
export function edgeOf(key: string, level: number): Edge {
  const id = `${key}|${level}`; let e = cache.get(id);
  if (!e) {
    const row = EDGES[itemDef(key)?.tool?.kind ?? ""], [low, high, out] = row?.at[level] ?? TIP.at;
    cache.set(id, (e = { low, high, out, slant: row?.slant ?? TIP.slant }));
  }
  return e;
}

/** Edge in metres in the whole-body view. The contact solver and the
 * renderer take the same scale, including while a stroke is in progress. */
export function heldEdge(key: string, level: number): Edge {
  const size = heldScale(key, level);
  if (size === 1) return edgeOf(key, level);
  const id = `held|${key}|${level}`;
  let edge = cache.get(id);
  if (!edge) {
    const { low, high, out, slant } = edgeOf(key, level);
    edge = { low: low * size, high: high * size, out: out * size, slant };
    cache.set(id, edge);
  }
  return edge;
}
