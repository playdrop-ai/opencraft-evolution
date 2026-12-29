/** The points that `contact-point.ts` names must be where the drawn tools really bite: measured on the triangles of every look and every tier. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import type { StyleId } from "../../src/contract";
import { itemModel } from "../../src/actors/items";
import { buildLook } from "../../src/actors/mesh/build";
import { LEVEL } from "../../src/actors/people/cast";
import { BITES, CUTS, workingPoint, type Point } from "../../src/actors/people/contact-point";

const STYLES: readonly StyleId[] = ["pixel", "voxel", "toon", "real"], TIERS = ["wood", "stone", "iron", "gold", "diamond"];
const mesh = (key: string, style: StyleId): THREE.Triangle[] => {
  const { position: p, index } = buildLook(itemModel(key).sculpt, style, 0).solid, at = (i: number): THREE.Vector3 => new THREE.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]), out: THREE.Triangle[] = [];
  for (let i = 0; i < index.length; i += 3) out.push(new THREE.Triangle(at(index[i]), at(index[i + 1]), at(index[i + 2])));
  // The rounded shapes of Real close with a few slivers whose corners coincide. They draw nothing, and have no closest point.
  return out.filter((t) => t.getArea() > 1e-12);
};
const near = new THREE.Vector3();
/** Metres from a point to the closest drawn surface. */
const off = (tris: readonly THREE.Triangle[], p: THREE.Vector3): number => tris.reduce((least, t) => Math.min(least, t.closestPointToPoint(p, near).distanceTo(p)), Infinity);
const furthest = (tris: readonly THREE.Triangle[], axis: "y" | "z"): number => tris.reduce((most, t) => Math.max(most, t.a[axis], t.b[axis], t.c[axis]), -Infinity);
/** How far toward the edge the thing reaches at one height of its haft. */
function edgeAt(tris: readonly THREE.Triangle[], y: number): number {
  let most = -Infinity;
  for (const { a, b, c } of tris) for (const [p, q] of [[a, b], [b, c], [c, a]] as const) if ((p.y - y) * (q.y - y) <= 0 && p.y !== q.y) most = Math.max(most, p.z + ((q.z - p.z) * (y - p.y)) / (q.y - p.y));
  return most;
}
const looks = (table: Readonly<Record<1 | 3 | 4 | 5, Point>>, style: StyleId): THREE.Vector3 => new THREE.Vector3(...table[LEVEL[style] as 1 | 3 | 4 | 5]);

describe("the working end of a tool", () => {
  for (const style of STYLES) {
    it(`lies on the drawn surface in ${style}, at the very end that bites, for every tier`, () => {
      for (const [kind, table] of Object.entries(BITES)) for (const tier of TIERS) {
        const key = `${tier}_${kind}`, tris = mesh(key, style), p = looks(table, style), axis = kind === "sword" || kind === "shovel" ? "y" : "z";
        const end = furthest(tris, axis), last = new Map(tris.flatMap((t) => [t.a, t.b, t.c]).filter((q) => q[axis] > end - 0.01).map((q) => [q.toArray().map((n) => n.toFixed(4)).join(), q])), middle = new THREE.Box3().setFromPoints([...last.values()].filter((q) => style !== "pixel" || Math.hypot(q.y - p.y, q.z - p.z) < 0.02)).getCenter(new THREE.Vector3());
        expect(off(tris, p), `${key}: from the surface`).toBeLessThan(0.008);
        expect(end - p[axis], `${key}: short of the end`).toBeLessThan(0.008);
        // A corner of an edge lies on the surface too, and is not what one aims with. A Pixel card ends in several corners with gaps between them: there it is the middle of one.
        expect(p.distanceTo(middle), `${key}: from the middle of the edge`).toBeLessThan(0.012);
      }
    });
    it(`cuts with the edge of a sword in ${style}, clear of the guard and with blade beyond it`, () => {
      for (const tier of TIERS) {
        const key = `${tier}_sword`, tris = mesh(key, style), p = looks(CUTS, style), top = furthest(tris, "y");
        expect(off(tris, p), `${key}: from the surface`).toBeLessThan(0.01);
        expect(Math.abs(edgeAt(tris, p.y) - p.z), `${key}: from the edge`).toBeLessThan(0.01);
        expect(top - p.y, `${key}: blade beyond`).toBeGreaterThan(0.12);
        // The guard is the widest part. Where it cuts there is only blade.
        expect(p.z, `${key}: not the guard`).toBeLessThan(furthest(tris, "z") - 0.01);
      }
    });
  }
  it("is asked only of what is swung by a haft", () => {
    for (const key of [null, "bow", "shield", "cobblestone", "bread"]) expect(workingPoint(key, 5, "strike"), String(key)).toBeNull();
    for (const key of ["iron_pickaxe", "iron_axe", "iron_hoe", "iron_shovel", "iron_sword", "torch", "stick"]) for (const style of STYLES) for (const action of ["strike", "dig"] as const) expect(workingPoint(key, LEVEL[style], action), `${key} ${style}`).not.toBeNull();
  });
});
