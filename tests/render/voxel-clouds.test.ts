/** The clouds of the Voxel style: heaps of cubes on a dome. How much blue they leave, and that nobody ever sees one from behind. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { HEAPS, cloudGeometry, heapCubes, voxelClouds } from "../../src/render/styles/voxel/clouds";
import { shaderText } from "./shader-text";

const rad = Math.PI / 180;
/** Degrees round and up of a grid, one cell a degree, and whether a cloud stands there. Faces are drawn in one by one. */
function dome(): (yaw: number, up: number) => boolean {
  const g = cloudGeometry(), p = g.getAttribute("position"), index = g.getIndex()!, full = new Uint8Array(720 * 180);
  const at = (i: number) => { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); return [((Math.atan2(x, z) / rad) + 360) % 360, Math.atan2(y, Math.hypot(x, z)) / rad]; };
  for (let f = 0; f < index.count; f += 6) {
    const c = [0, 1, 2, 5].map((k) => at(index.getX(f + k)));
    // A cube is smaller than a degree, so the box around a face is the face, give or take half a cell.
    const base = c[0][0], yaws = c.map(([y]) => { const d = y - base; return base + (d > 180 ? d - 360 : d < -180 ? d + 360 : d); });
    for (let a = Math.round(Math.min(...yaws) * 2); a < Math.round(Math.max(...yaws) * 2); a++) for (let b = Math.round(Math.min(...c.map((q) => q[1])) * 2); b < Math.round(Math.max(...c.map((q) => q[1])) * 2); b++) if (b >= 0 && b < 180) full[b * 720 + ((a % 720) + 720) % 720] = 1;
  }
  return (yaw, up) => full[Math.floor(up * 2) * 720 + (Math.floor(yaw * 2) + 720) % 720] === 1;
}
const cloudy = dome();
/** Share of cloud in a piece of sky, weighed as the picture shows it. */
function share(yaw: number, wide: number, low: number, high: number): number {
  let sum = 0, all = 0;
  for (let up = low; up < high; up += 0.5) for (let a = yaw - wide / 2; a < yaw + wide / 2; a += 0.5) { const w = Math.cos(up * rad); all += w; if (cloudy((a + 360) % 360, up)) sum += w; }
  return sum / all;
}

describe("Voxel's clouds", () => {
  it("cover a quarter to a third of the sky one looks at, with something and never too much in every direction", () => {
    const shares = Array.from({ length: 24 }, (_, i) => share(i * 15, 90, 2, 40)), mean = shares.reduce((a, b) => a + b) / 24;
    expect(mean).toBeGreaterThan(0.22); expect(mean).toBeLessThan(0.38);
    expect(Math.min(...shares)).toBeGreaterThan(0.12); expect(Math.max(...shares)).toBeLessThan(0.5);
  });
  it("never close above the player", () => {
    expect(share(180, 360, 55, 89)).toBeLessThan(0.1);
  });
  it("leave the sky open over the landmark, on whichever side of the great bank it stands", () => {
    for (const side of [30, 330]) { expect(share(side, 24, 20, 38), `at ${side}`).toBeLessThan(0.12); expect(share(side, 24, 13, 20), `low at ${side}`).toBeLessThan(0.2); }
    // The great bank itself is there, from the floor of the rule to its crown.
    expect(share(0, 30, 10, 20)).toBeGreaterThan(0.85); expect(HEAPS[0].yaw).toBe(0);
  });
  it("have one big bank within every view", () => {
    const big = HEAPS.filter((h) => h.wide >= 27 && h.base < 15).map((h) => h.yaw).sort((a, b) => a - b);
    big.forEach((y, i) => expect((big[(i + 1) % big.length] - y + 360) % 360).toBeLessThan(75));
  });
  it("are built of faces that look at the middle, so nothing is drawn that nobody can see", () => {
    const g = cloudGeometry(HEAPS.slice(0, 7)), p = g.getAttribute("position"), n = g.getAttribute("facet");
    for (let i = 0; i < p.count; i += 4) {
      const mid = [0, 1, 2, 3].reduce((s, k) => [s[0] + p.getX(i + k) / 4, s[1] + p.getY(i + k) / 4, s[2] + p.getZ(i + k) / 4], [0, 0, 0]);
      expect(mid[0] * n.getX(i) + mid[1] * n.getY(i) + mid[2] * n.getZ(i)).toBeLessThan(0.01);
    }
  });
  it("stay light: two meshes over one shape, and fewer triangles than one region of land", () => {
    const { meshes, dispose } = voxelClouds(new FrameUniforms().nodes, true);
    expect(meshes[0].geometry).toBe(meshes[1].geometry); expect(meshes[0].material).toBe(meshes[1].material);
    expect(meshes[0].geometry.getIndex()!.count / 3).toBeLessThan(16000);
    dispose();
  });
  it("stand on a flat base with a round foot", () => {
    for (const h of HEAPS) {
      const has = heapCubes(h);
      for (let x = 0; x < h.wide; x++) for (let z = 0; z < h.deep; z++) if (has(x, 3, z)) { expect(has(x, 2, z)).toBe(true); expect(has(x, 1, z)).toBe(true); }
    }
  });
  it("are written for both kinds of graphics card without a value that is missing", () => {
    for (const webgpu of [true, false]) {
      const { meshes, dispose } = voxelClouds(new FrameUniforms().nodes, webgpu), g = new THREE.PlaneGeometry();
      g.dispose();
      expect(shaderText(meshes[0].material as THREE.Material, !webgpu, false).fragment.length).toBeGreaterThan(500);
      dispose();
    }
  });
});
