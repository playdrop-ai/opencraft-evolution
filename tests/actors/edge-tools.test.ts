/** The edges that the blows of the makers land with, against the meshes that are drawn. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import type { StyleId } from "../../src/contract";
import { itemModel } from "../../src/actors/items";
import { buildLook } from "../../src/actors/mesh/build";
import { LEVEL } from "../../src/actors/people/cast";
import { edgeOf } from "../../src/actors/people/strike-edge";

const LOOKS: StyleId[] = ["pixel", "voxel", "toon", "real"], tri = new THREE.Triangle(), near = new THREE.Vector3();
/** How far a point is from the skin of a thing, and how far the thing reaches ahead at that height of the haft. */
function skin(key: string, style: StyleId, at: THREE.Vector3): { off: number; front: number } {
  const { position: p, index } = buildLook(itemModel(key).sculpt, style, 0).solid, corner = (i: number, v: THREE.Vector3): THREE.Vector3 => v.fromArray(p, i * 3); let off = Infinity, front = -Infinity;
  for (let k = 0; k < index.length; k += 3) {
    corner(index[k], tri.a); corner(index[k + 1], tri.b); corner(index[k + 2], tri.c); if (tri.getArea() > 1e-10) off = Math.min(off, tri.closestPointToPoint(at, near).distanceTo(at));
    for (const [a, b] of [[tri.a, tri.b], [tri.b, tri.c], [tri.c, tri.a]]) { const u = (at.y - a.y) / (b.y - a.y); if (u >= 0 && u <= 1) front = Math.max(front, a.z + (b.z - a.z) * u); }
  }
  return { off, front };
}

describe("the edge of a tool", () => {
  it.each(LOOKS)("lies on the drawn steel in %s, at its foremost line", (style) => {
    for (const made of ["wood", "iron", "diamond"]) for (const kind of ["sword", "pickaxe", "axe", "hoe", "shovel"]) {
      const key = `${made}_${kind}`, e = edgeOf(key, LEVEL[style]);
      for (const y of [e.low, (e.low + e.high) / 2, e.high]) {
        const { off, front } = skin(key, style, new THREE.Vector3(0, y, e.out)), name = `${style} ${key} at ${y.toFixed(2)}`;
        // A drawing of Pixel is cut in steps of its texels, 5.4 cm each; everything else is smooth.
        expect(off, name).toBeLessThan(0.015);
        if (kind !== "shovel") expect(Math.abs(front - e.out), name).toBeLessThan(style === "pixel" ? 0.027 : 0.012);
      }
    }
  });
  it("is a length of blade on a sword, a point on a pick and an axe, and the far end of anything else", () => {
    for (const style of LOOKS) {
      const level = LEVEL[style], blade = edgeOf("iron_sword", level); expect(blade.high - blade.low).toBeGreaterThan(0.2);
      for (const key of ["iron_pickaxe", "iron_axe"]) { const e = edgeOf(key, level); expect(e.high).toBe(e.low); expect(e.out).toBeGreaterThan(0.18); }
      expect(edgeOf("torch", level).out).toBeLessThan(0.02); expect(edgeOf("stick", level).high).toBeGreaterThan(0.3);
    }
  });
});
