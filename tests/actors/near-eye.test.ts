/** A body that brushes past the eye must never hide the view, and must not vanish at once. */
import * as THREE from "three/webgpu";
import { uniform } from "three/tsl";
import { describe, expect, it } from "vitest";
import type { StyleId } from "../../src/contract";
import { actorMaterial } from "../../src/actors/draw/materials";
import { EYE_FROM, EYE_FULL, SIEVE, actorNodes, clearOfEye } from "../../src/actors/draw/nodes";
import { PosePalette } from "../../src/actors/draw/palette";
import { ARM } from "../../src/sim/creatures/brain";
import { shaderText } from "../render/shader-text";

describe("a body right before the eye", () => {
  it("dissolves within half a block and is gone before it touches the lens; whoever stands an arm's length away is there in full; one's own hands stay", () => {
    expect(clearOfEye(EYE_FROM)).toBe(0); expect(clearOfEye(0.32)).toBeGreaterThan(0.3); expect(clearOfEye(0.32)).toBeLessThan(0.7); expect(clearOfEye(0.55)).toBe(1);
    expect(clearOfEye(0.2, true)).toBe(1);
    // A runner covers about a tenth of a block a frame, so nothing pops: no step takes half of it.
    for (let d = 0; d < 1.1; d += 0.02) expect(clearOfEye(d + 0.1) - clearOfEye(d)).toBeLessThan(0.5);
    expect(EYE_FULL).toBeLessThan(ARM);
    // The grain is a number from 0 up to 1. A body that is all there keeps every pixel, and one at the lens none.
    expect(clearOfEye(0)).toBeLessThan(SIEVE.from); expect(SIEVE.from + SIEVE.span).toBeLessThan(clearOfEye(2));
  });
  it("is cut from the picture in every look, for both kinds of graphics card", () => {
    for (const id of ["pixel", "voxel", "toon", "real"] as StyleId[]) {
      const nodes = actorNodes(id, "solid", new PosePalette(), { time: uniform(0) } as never);
      const m = actorMaterial({ objectMaterial: (look) => { const b = new THREE.MeshBasicNodeMaterial(); b.positionNode = look.positionNode as never; b.colorNode = look.colorNode as never; return b; } }, nodes);
      expect(shaderText(m, false, false).fragment, id).toContain("discard"); expect(shaderText(m, true, false).fragment, id).toContain("discard");
    }
  }, 60000);
});
