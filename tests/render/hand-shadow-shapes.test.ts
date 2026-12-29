/** The shadow of the hands on plain shapes as large as a haft and a finger, where every answer is known beforehand. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { HandRig, type Seen } from "./hand-rig";

type Way = readonly [number, number, number];
const HOME: Way = [0, 0, 0], FAR: Way = [1000, 70, -1000], SIDE: Way = [-0.8, 0.3, 0.3];
const haft = (): THREE.BufferGeometry => new THREE.CylinderGeometry(0.006, 0.006, 0.16, 14).rotateZ(Math.PI / 2).translate(0, -0.05, -0.4);
/** A finger before the haft, so many metres from it. */
const finger = (gap: number): THREE.BufferGeometry => new THREE.CylinderGeometry(0.0033, 0.0033, 0.04, 12).translate(0, -0.05, -0.4 + 0.006 + 0.0033 + gap);
/** Two sheets that meet in a line and lean toward each other by so many degrees. */
function fold(degrees: number): THREE.BufferGeometry { const g = new THREE.PlaneGeometry(0.08, 0.04, 16, 1), p = g.getAttribute("position"), t = Math.tan((degrees * Math.PI) / 360); for (let i = 0; i < p.count; i++) p.setZ(i, Math.abs(p.getX(i)) * t); return g.translate(0, 0, -0.35); }
function shaded(shapes: THREE.BufferGeometry[], sun: Way, eye: Way): { rig: HandRig; seen: Seen; share: Float32Array; gap: Float32Array; lit: (i: number) => number } {
  const rig = new HandRig(), casts = rig.put(shapes, sun, eye), seen = rig.look(casts, 2), n = new THREE.Vector3(), away = rig.map.away.value;
  const out = { rig, seen, share: rig.share(rig.fill(casts), seen), gap: rig.truth(casts, seen, [[0, 0]], 0.0001), lit: (i: number) => -n.fromArray(seen.facet, i * 4).dot(away) }; rig.close(); return out;
}

describe.each([["at home", HOME], ["a thousand metres out", FAR]] as const)("plain shapes, %s", (_, eye) => {
  it.each([[[0.2, 0.9, 0.4]], [[0.5, 0.4, 0.7]], [SIDE], [[0.6, 0.7, -0.3]]] as [Way][])("a haft of fourteen sides turns out of the light %o as a round one", (sun) => {
    const { seen, share } = shaded([haft()], sun, eye), long = Math.hypot(...sun); let asked = 0;
    for (let i = 0; i < seen.count; i++) { const y = seen.place[i * 4 + 1] + 0.05, z = seen.place[i * 4 + 2] + 0.4; if (Math.abs(seen.place[i * 4]) > 0.079 || (y * sun[1] + z * sun[2]) / Math.hypot(y, z) / long < 0.03) continue; asked++; expect(share[i * 2]).toBeGreaterThan(0.95); }
    expect(asked).toBeGreaterThan(200);
  });
  it.each([5, 15, 30, 60, 90])("a fold of %i degrees has no seam", (degrees) => {
    for (const sun of [[0.2, 0.9, 0.4], [0.5, 0.4, 0.7]] as Way[]) { const { seen, share, gap, lit } = shaded([fold(degrees)], sun, eye); let asked = 0; for (let i = 0; i < seen.count; i++) if (!gap[i] && lit(i) > 0.05) { asked++; expect(share[i * 2]).toBeGreaterThan(0.95); } expect(asked).toBeGreaterThan(1000); }
  });
  it.each([-0.0003, 0.0002, 0.001, 0.004])("a finger %f metres from a haft shades it, and nothing beside it", (gapOf) => {
    const { seen, share, gap, lit } = shaded([haft(), finger(gapOf)], SIDE, eye), dark = [0, 0, 0], light = [0, 0, 0];
    for (let i = 0; i < seen.count; i++) { if (seen.mesh[i] || lit(i) < 0.12) continue; const to = gap[i] ? dark : light; to[0]++; to[1] += share[i * 2]; to[2] += share[i * 2 + 1]; }
    expect(dark[0]).toBeGreaterThan(30); expect(dark[1] / dark[0]).toBeLessThan(0.06); expect(light[1] / light[0]).toBeGreaterThan(0.99);
    // The second number is what the finger takes from light that would go through: most of it behind the finger, none where the way is free.
    expect(dark[2] / dark[0]).toBeGreaterThan(0.7); expect(light[2] / light[0]).toBeLessThan(0.02);
  });
  it("light goes through a finger as deep as the finger is thick", () => {
    const sun = new THREE.Vector3(0.25, 0.3, -0.9).normalize(), { seen, share } = shaded([finger(0)], sun.toArray(), eye); let asked = 0, off = 0, sum = 0;
    for (let i = 0; i < seen.count; i++) {
      const x = seen.place[i * 4], z = seen.place[i * 4 + 2] + 0.4 - 0.0093, r = Math.hypot(x, z), against = -(x * sun.x + z * sun.z) / r; if (against < 0.3 || Math.abs(seen.place[i * 4 + 1] + 0.05) > 0.015) continue;
      // A third is left after two and a half millimetres.
      const want = 1 - Math.exp((-2 * 0.0033 * against) / (1 - sun.y * sun.y) / 0.0025); asked++; off += Math.abs(share[i * 2 + 1] - want); sum += share[i * 2 + 1] - want;
    }
    expect(asked).toBeGreaterThan(100); expect(off / asked).toBeLessThan(0.08); expect(Math.abs(sum / asked)).toBeLessThan(0.06);
  });
  it("what lies outside of the picture still throws its shadow into it", () => {
    const { seen, share, lit } = shaded([finger(0), new THREE.BoxGeometry(0.02, 0.08, 0.08).translate(0.6, -0.05, -0.27)], [1, 0, 0.2], eye); let asked = 0;
    for (let i = 0; i < seen.count; i++) { expect(seen.mesh[i]).toBe(0); if (lit(i) > 0.12) { asked++; expect(share[i * 2]).toBeLessThan(0.05); } } expect(asked).toBeGreaterThan(50);
  });
  it("the map stands where the picture stands, also in the frame in which the head turns", () => {
    const rig = new HandRig(); rig.put([haft()], SIDE, eye); const c = rig.kit.camera, before = c.matrixWorldInverse.clone(), p = new THREE.Vector3(), far = eye === FAR; c.rotation.set(0.1, 0.95, 0, "YXZ"); c.updateMatrixWorld();
    expect(rig.kit.hands.update(rig.sun, 1, { camera: { x: eye[0], y: eye[1], z: eye[2] } } as never)).toBe(1); const [cast] = rig.casts(), at = rig.kit.drawn.at(-1)![0].geometry.getAttribute("position"); let worst = 0, late = 0;
    for (let i = 0; i < at.count; i++) { const now = rig.back(cast.at[i * 3], cast.at[i * 3 + 1], cast.at[i * 3 + 2]); worst = Math.max(worst, now.distanceTo(p.fromBufferAttribute(at, i).applyMatrix4(c.matrixWorldInverse))); late = Math.max(late, now.distanceTo(p.fromBufferAttribute(at, i).applyMatrix4(before))); }
    expect(worst).toBeLessThan(far ? 3e-4 : 2e-6); expect(late).toBeGreaterThan(0.05); rig.close();
  });
});
