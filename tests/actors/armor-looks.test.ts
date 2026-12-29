/** The armor of Pixel, Voxel and Toon is what it was before the Real look got matter of its own: every corner, every triangle, and nothing new in the shader. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import type { StyleId } from "../../src/contract";
import { figureOf, forgeSuit, suitMesh } from "../../src/actors/armor";
import { mailNodes } from "../../src/actors/armor/matter";
import { PosePalette } from "../../src/actors/draw/palette";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { shaderText } from "../render/shader-text";
import { modelFor } from "./people-kit";

/** One number for a list of them, in steps of a hundredth of a millimetre. */
const print = (...lists: ArrayLike<number>[]): string => { let h = 2166136261; for (const l of lists) for (let i = 0; i < l.length; i++) h = Math.imul(h ^ Math.round(l[i] * 1e5), 16777619) >>> 0; return h.toString(16); };
const corner = new THREE.BufferGeometry();
for (const [name, size, whole] of [["position", 3, false], ["normal", 4, true], ["bones", 4, true], ["pull", 4, true], ["kind", 4, false], ["aBase", 1, false]] as const) corner.setAttribute(name, new THREE.BufferAttribute(whole ? new Uint8Array(3 * size) : new Float32Array(3 * size), size, whole));
const text = (look: StyleId): { vertex: string; fragment: string } => { const n = mailNodes(look, new PosePalette(), new FrameUniforms().nodes); return shaderText(Object.assign(new THREE.MeshBasicNodeMaterial(), { positionNode: n.position, colorNode: n.color.add(n.normal).mul(n.open).mul(n.rough).mul(n.metal.add(1)) }), false, corner); };

describe("the armor of the other looks", () => {
  it.each([[1, "f16ee8e1"], [3, "9d47029d"], [4, "ed0f24e0"]] as const)("of level %i has not moved by a hair", async (level, was) => {
    const m = await modelFor("player", level), s = forgeSuit(level, figureOf(m)), mesh = await suitMesh(m, false);
    expect(print(s.spot, s.look, s.kind, s.bones, s.pull, s.near, s.far, ...Object.values(mesh.attributes).map((a) => a.array), mesh.index.array, mesh.far.array, mesh.arm.array)).toBe(was);
  });
  it("knows nothing of the matter of the Real one", () => {
    // Its noise, which side of a sheet one sees, and how it packs two numbers into one.
    const marks = (look: StyleId): boolean[] => { const t = text(look); return [t.fragment.includes("actorGrain"), t.fragment.includes("front_facing"), /fract\(\s*kind/.test(t.vertex)]; };
    expect(marks("real")).toEqual([true, true, true]);
    for (const look of ["pixel", "voxel", "toon"] as const) { const n = mailNodes(look, new PosePalette(), new FrameUniforms().nodes); expect(marks(look), look).toEqual([false, false, false]); expect(n.thin, look).toBeUndefined(); expect(n.face, look).toBeUndefined(); }
  });
});
