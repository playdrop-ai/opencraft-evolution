/** Armor for one body: one mesh with all four pieces, of which the pose says which are worn and of what. */
import * as THREE from "three/webgpu";
import type { PersonModel } from "../people/model";
import { blockSuit } from "./blocks";
import { ownBracers } from "./bracer";
import { classicSuit } from "./classic";
import type { Figure } from "./measure";
import { CUTS, plateSuit } from "./plates";
import { packed, Suit, type V3 } from "./smith";
export { wornCode } from "./worn";

export interface SuitMesh { index: THREE.BufferAttribute; far: THREE.BufferAttribute; /** What of it hangs on the arms, for one's own eyes. */ arm: THREE.BufferAttribute; attributes: Record<string, THREE.BufferAttribute> }

/** Bends the armor for a body at rest, once for each body, in steps of a few milliseconds. `light` is for phones. `own`: its arms as their owner sees them, if they are others. */
function* forging(level: number, b: Figure, light: boolean, own?: Figure): Generator<void, Suit> {
  const suit = new Suit((bone) => b.names.indexOf(bone)); suit.light = light; suit.real = level === 5;
  if (level === 1) { classicSuit(suit); return suit; }
  for (const coarse of [false, true]) { suit.coarse = coarse; if (level === 3) yield* blockSuit(suit, b); else yield* plateSuit(suit, b, CUTS[level as 4 | 5]); }
  if (own && level === 5) yield* ownBracers(suit, b, own, CUTS[5]);
  return suit;
}
export function forgeSuit(level: number, b: Figure, light = false, own?: Figure): Suit {
  const steps = forging(level, b, light, own);
  for (;;) { const s = steps.next(); if (s.done) return s.value; }
}
/** Longest a step may hold up the picture, in milliseconds. */
const TURN = 4;
/** The measures of a body that is ready to be drawn. */
export function figureOf(m: PersonModel): Figure {
  const { position, bones, pull } = m.mesh.attributes, by = new Map(m.bones.map((b) => [b.name, b.at as V3])), eye = m.sockets.eye, head = by.get("head")!;
  return { spots: position.array, stride: position.itemSize, bones: bones.array, pull: pull.array, names: m.bones.map((b) => b.name), at: (bone) => { const p = by.get(bone); if (!p) throw new Error(`a body without ${bone}`); return p; }, eye: [head[0] + eye.x, head[1] + eye.y, head[2] + eye.z], thin: false };
}
/** The same for the arms that the owner of a body sees. A body from the host has none of its own. */
export function ownFigureOf(m: PersonModel): Figure | undefined {
  const own = m.mesh.own?.attributes; return own && { ...figureOf(m), spots: own.position.array, stride: own.position.itemSize, bones: own.bones.array, pull: own.pull.array };
}
export async function suitMesh(m: PersonModel, light: boolean): Promise<SuitMesh> {
  const steps = forging(m.level, figureOf(m), light, ownFigureOf(m)); let from = performance.now(), at = steps.next();
  while (!at.done) { if (performance.now() - from > TURN) { await new Promise((go) => setTimeout(go, 0)); from = performance.now(); } at = steps.next(); }
  const s = at.value, bytes = (from: readonly number[]): Uint8Array => Uint8Array.from(from, (x) => Math.max(0, Math.min(255, Math.round(x)))), look = new Int8Array(s.corners * 4);
  for (let i = 0; i < s.corners; i++) for (let k = 0; k < 3; k++) look[i * 4 + k] = Math.round(s.look[i * 3 + k] * 127);
  // Shares of a corner must add up to one whole to the last digit: a thousand metres from the middle of the world the rest would be metres.
  const pull = new Uint8Array(s.corners * 4);
  for (let i = 0; i < s.corners; i++) { let left = 255, most = 0; for (let k = 0; k < 4; k++) { left -= pull[i * 4 + k] = Math.round(s.pull[i * 4 + k] * 255); if (s.pull[i * 4 + k] > s.pull[i * 4 + most]) most = k; } pull[i * 4 + most] += left; }
  // The matter of the Real look has to know its place on the sheet. That travels in the same four numbers.
  const kind = new Float32Array(s.kind); if (s.real) for (let i = 0; i < s.corners; i++) { const k = i * 4; kind.set(packed(s.kind[k], s.kind[k + 1], s.kind[k + 2], [s.lay[k], s.lay[k + 1]], s.lay[k + 2], s.lay[k + 3]), k); }
  const arms = new Set(m.bones.flatMap((b, i) => (/^(arm|forearm|hand)[LR]$/.test(b.name) ? [i] : []))), arm: number[] = [], hidden = (t: number): boolean => s.mine.length > 0 && s.instead.some(([a, b]) => t >= a && t < b);
  for (let t = 0; t < s.near.length; t += 3) if (arms.has(s.bones[s.near[t] * 4]) && !hidden(t)) arm.push(s.near[t], s.near[t + 1], s.near[t + 2]);
  for (const i of s.mine) arm.push(i);
  const index = (from: readonly number[]) => new THREE.BufferAttribute(new Uint16Array(from), 1);
  return { index: index(s.near), far: index(s.far), arm: index(arm), attributes: {
    position: new THREE.BufferAttribute(new Float32Array(s.spot), 3), normal: new THREE.BufferAttribute(look, 4, true), bones: new THREE.BufferAttribute(bytes(s.bones), 4, true), pull: new THREE.BufferAttribute(pull, 4, true), kind: new THREE.BufferAttribute(kind, 4),
  } };
}
