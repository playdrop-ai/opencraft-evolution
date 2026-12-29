/** The shader of the painted bodies in the Real look, written out for both kinds of graphics card: what one's own arm adds to it, and that nobody else pays for that. */
import { describe, expect, it } from "vitest";
import * as THREE from "three/webgpu";
import type { StyleId } from "../../src/contract";
import { actorMaterial } from "../../src/actors/draw/materials";
import { PosePalette } from "../../src/actors/draw/palette";
import { blankPictures, skinNodes } from "../../src/actors/people/surface";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { objectMaterial } from "../../src/render/styles/real/objects";
import { shaderText } from "../render/shader-text";
import { readUnset } from "../render/shader-unset";

const nodes = new FrameUniforms().nodes;
/** One triangle with everything that a corner of a body has. */
const corner = new THREE.BufferGeometry();
for (const [name, size, whole] of [["position", 3, false], ["normal", 4, true], ["uv", 2, true], ["color", 4, true], ["bones", 4, true], ["pull", 4, true], ["aBase", 1, false]] as const)
  corner.setAttribute(name, new THREE.BufferAttribute(whole ? new Uint8Array(3 * size) : new Float32Array(3 * size), size, whole));

function written(look: StyleId, webgl: boolean) {
  const pictures = blankPictures(look), n = skinNodes(look, new PosePalette(), nodes, pictures);
  const m = look === "real" ? (actorMaterial({ objectMaterial: (o) => objectMaterial(o, nodes as never) }, n) as THREE.MeshStandardNodeMaterial) : Object.assign(new THREE.MeshBasicNodeMaterial(), { positionNode: n.position, colorNode: n.color.add(n.normal).mul(n.open) });
  m.lights = false; (m as { mrtNode: unknown }).mrtNode = null;
  return { pictures, n, text: shaderText(m, webgl, corner) };
}

describe.each([["WebGPU", false], ["WebGL2", true]] as const)("the skin of the Real look on %s", (_, webgl) => {
  const { pictures, text } = written("real", webgl);
  it("reads nothing that nobody has set", () => { expect(readUnset(text.fragment)).toEqual([]); expect(readUnset(text.vertex)).toEqual([]); });
  it("knows the haft in the fist and where the nails are", () => { for (const u of [pictures.haft.a, pictures.haft.b, pictures.made]) expect(text.reads(u)).toBe(true); });
  it("keeps the sun out of folds and out from under a haft", () => { expect(text.fragment.match(/realRelief\s*=/g)!.length).toBeGreaterThan(1); });
  it("leaves room for light and air: a graphics card takes sixteen values from a corner, and they need four", () => {
    const all = webgl ? text.vertex.match(/^\s*(?:flat |smooth )?out /gm)! : text.vertex.split("struct VaryingsStruct")[1].split("}")[0].match(/@location/g)!;
    expect(all.length).toBeLessThanOrEqual(12);
  });
});

it("tells the other looks nothing of all this", () => {
  for (const look of ["pixel", "voxel", "toon"] as const) { const { pictures, n, text } = written(look, false); expect(n.thin, look).toBeUndefined(); for (const u of [pictures.haft.a, pictures.haft.b, pictures.made]) expect(text.reads(u), look).toBe(false); }
});
