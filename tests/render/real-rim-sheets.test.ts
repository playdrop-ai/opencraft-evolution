/** The sheets of `rims.ts` through their own vertex stage: they only take away, and on phones they lie flat on the plain blocks. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { HEIGHT, makeState, type FrameView, type WorldView } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { profileFor } from "../../src/render/core/quality";
import { TerrainStore } from "../../src/render/core/terrain";
import type { FrameNodes } from "../../src/render/types";
import { Growth } from "../../src/render/styles/real/growth";
import { RIM_CUT } from "../../src/render/styles/real/rim-cuts";
import { Rims, type RimDeps, type ShapedVertex } from "../../src/render/styles/real/rims";
import { float, vec4, type N } from "../../src/render/styles/real/tsl";
import { World } from "../../src/world/world";
import { Stages } from "./stage-run";

const TOP = HEIGHT - 8, EYE = [0.5, TOP + 7, 0.5], world = new World(7); for (const [rx, rz] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) world.meshRegion(rx, rz);
/** Steps and pits of every matter over the corner of four squares, with inner corners of all kinds. */
for (let z = -8; z < 8; z++) for (let x = -8; x < 8; x++) for (let h = 0; h < 3; h++) if (h === 0 || (Math.imul(x * 7 + h, 73856093) ^ Math.imul(z, 19349663)) % 3 === 0) world.setBlock(x, TOP + h, z, makeState([BLOCK.stone, BLOCK.dirt, BLOCK.sand, BLOCK.sandstone][(x + 8) >> 2]));
/** And a smooth wall of rock that faces the eye, high enough for a row that touches neither its top nor the floor, low enough to stay in the picture. */
for (let x = -3; x <= 3; x++) for (let h = 1; h < 5; h++) { world.setBlock(x, TOP + h, -3, h < 4 ? makeState(BLOCK.stone) : 0); for (const z of [-2, -1]) world.setBlock(x, TOP + h, z, 0); }

type V3 =[number, number, number];
function sheets(phone: boolean): { each: number; flat: Float32Array; cell: Float32Array; place: Float32Array; worn: Float32Array; count: number }[] {
  const scene = new THREE.Scene(), plain = new THREE.MeshBasicNodeMaterial(), store = new TerrainStore(), growth = new Growth(scene), view = { get: (x: number, y: number, z: number) => world.get(x, y, z), light: () => 0xf000, isLoaded: () => true, top: (x: number, z: number) => world.top(x, z) } as unknown as WorldView; store.createView({ scene, materials: { opaque: plain, cutout: plain } });
  const surface = { rims: (v: ShapedVertex, lit: N, clip: N) => { const m = new THREE.NodeMaterial(); m.positionNode = lit; m.vertexNode = clip; m.colorNode = vec4(v.worldPosition.add(v.shape).add(v.cell), v.worn.add(v.filled).add(float(v.face))); return m; } } as unknown as RimDeps["surface"];
  const rims = new Rims({ nodes: {} as FrameNodes, noise: new THREE.DataTexture(new Uint8Array(4), 1, 1), growth, surface, cut: !phone }, profileFor("high", phone)), camera = new THREE.PerspectiveCamera(80, 1.6, 0.05, 200), at = { x: 0.5, y: TOP + 7, z: 0.5, yaw: 0, pitch: -Math.PI / 2, fov: 80 };
  camera.coordinateSystem = THREE.WebGPUCoordinateSystem; camera.updateProjectionMatrix(); camera.position.set(at.x, at.y, at.z); camera.rotation.set(at.pitch, 0, 0, "YXZ"); camera.updateMatrixWorld(true);
  for (const s of [[0, 0], [-1, 0], [0, -1], [-1, -1]] as const) store.setRegion(world.meshRegion(s[0], s[1])); growth.update(view, at.x, at.z, 40, 1); rims.update({ camera: at } as FrameView, camera, view);
  return [rims.mesh, rims.farMesh].filter((m) => (m.geometry as THREE.InstancedBufferGeometry).instanceCount).map((m) => {
    const g = m.geometry as THREE.InstancedBufferGeometry, st = new Stages(m.material as THREE.Material, g, camera); st.mesh.position.copy(m.position); st.mesh.updateMatrixWorld(true);
    const v = st.vertex.geometry(g), each = g.getAttribute("position").count, count = each * g.instanceCount; return { each, flat: v.vRimFlat.slice(0, count * 3), cell: v.vRimCell.slice(0, count * 3), place: v.vRimPlace.slice(0, count * 3), worn: v.vRimShape.slice(0, count * 4), count };
  });
}

describe("the sheets of the rims", () => {
  it.each([["a desktop", false], ["a phone", true]] as const)("stay inside of their blocks on %s", (_, phone) => {
    let points = 0, moved = 0, worn = 0, outside = 0, deepest = 0;
    for (const s of sheets(phone)) for (let i = 0; i < s.count; i++) {
      points++; let flat = 1;
      // At least one coordinate of a point of a plain side lies on the side.
      for (let k = 0; k < 3; k++) { const x = s.place[i * 3 + k] - s.cell[i * 3 + k]; if (!(x > -1e-4 && x < 1 + 1e-4)) outside++; flat = Math.min(flat, Math.abs(x), Math.abs(1 - x)); }
      deepest = Math.max(deepest, flat); if (flat > 0.004) moved++; if (s.worn[i * 4 + 3] > 0.3) worn++;
    }
    // Beside a sheet that has moved along an edge there is another one that has moved with it: no plain face, no gap. The net of a neighbour may have fewer rows, so points are held against its line.
    const edges = new Map<string, V3[][]>(), off = (p: V3, line: V3[]): number => Math.min(...line.slice(1).map((b, i) => { const a = line[i], d = b.map((x, k) => x - a[k]), l = d.reduce((s, x) => s + x * x, 0), t = l ? Math.min(1, Math.max(0, d.reduce((s, x, k) => s + x * (p[k] - a[k]), 0) / l)) : 0; return Math.hypot(...d.map((x, k) => a[k] + x * t - p[k])); }));
    for (const s of sheets(phone)) for (let i = 0; i < s.count; i += s.each) {
      const n = Math.sqrt(s.each), face = Math.round(s.flat[i * 3 + 1]), axis = face >> 1, [a, b] = axis === 0 ? [2, 1] : axis === 1 ? [0, 2] : [0, 1], point = (k: number): V3 => [0, 1, 2].map((c) => s.place[(i + k) * 3 + c]) as V3, corner = (u: number, v: number): string => { const c = [0, 1, 2].map((k) => Math.round(s.cell[i * 3 + k])); c[axis] += face & 1 ? 0 : 1; c[a] += [0, 2, 5].includes(face) ? 1 - u : u; /* Half of the sheets run backwards, to show their front. */ c[b] += v; return c.join(); };
      for (const [from, to, id] of [[corner(0, 0), corner(1, 0), (k: number) => k], [corner(0, 1), corner(1, 1), (k: number) => (n - 1) * n + k], [corner(0, 0), corner(0, 1), (k: number) => k * n], [corner(1, 0), corner(1, 1), (k: number) => k * n + n - 1]] as const) { const key = [from, to].sort().join(" "), list = edges.get(key) ?? []; list.push(Array.from({ length: n }, (_, k) => point(id(k)))); edges.set(key, list); }
    }
    // Sheets that turn their back to the eye are left out, and at the border of the picture as well: counted are open sides at an edge that face the eye, near its middle.
    const facing = (from: V3, to: V3): number => { const along = from.findIndex((x, k) => x !== to[k]), low = from.map((x, k) => Math.min(x, to[k])), across = [0, 1, 2].filter((k) => k !== along); let n = 0; for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const cell = [...low] as V3; cell[across[0]] -= u; cell[across[1]] -= v; if (!world.get(...cell)) continue; for (const [k, back] of [[across[0], u], [across[1], v]]) { const sign = back ? 1 : -1, next = [...cell] as V3; next[k] += sign; if (!world.get(...next) && (cell[k] + 0.5 + sign / 2 - EYE[k]) * sign < 0.9) n++; } } return n; };
    let alone = 0, gap = 0, pairs = 0; for (const [key, list] of edges) { const [from, to] = key.split(" ").map((c) => c.split(",").map(Number) as V3), bent = list.some((line) => line.some((p) => off(p, [from, to]) > 0.002)); if (list.length === 1 && bent && Math.max(...[from, to].flatMap((c) => [Math.abs(c[0]), Math.abs(c[2])])) < 5 && facing(from, to) > 1) alone++; for (const line of list.slice(1)) { pairs++; for (const p of line) gap = Math.max(gap, off(p, list[0])); } }
    expect(pairs).toBeGreaterThan(200); expect(alone).toBe(0); expect(gap).toBeLessThan(0.002);
    expect(outside).toBe(0); expect(deepest).toBeLessThanOrEqual(phone ? 1e-4 : RIM_CUT + 1e-4); expect(points).toBeGreaterThan(3000); expect(worn).toBeGreaterThan(200); if (phone) expect(moved).toBe(0); else expect(moved).toBeGreaterThan(100);
  });
});
