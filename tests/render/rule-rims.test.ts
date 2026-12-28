/** Real's worn edges where two squares of land meet: whichever square arrives first, the ground must end up the same. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { HEIGHT, makeState, type FrameView, type WorldView } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { profileFor } from "../../src/render/core/quality";
import { TerrainStore } from "../../src/render/core/terrain";
import type { FrameNodes } from "../../src/render/types";
import { Growth } from "../../src/render/styles/real/growth";
import { rimTable } from "../../src/render/styles/real/rim-reach";
import { Rims, type RimDeps } from "../../src/render/styles/real/rims";
import { World } from "../../src/world/world";

type Square = readonly [rx: number, rz: number];
const SQUARES: readonly Square[] = [[0, 0], [-1, 0], [0, -1], [-1, -1]], TOP = HEIGHT - 8;

/** A terrace of soft ground over the corner where four squares meet, far above any land, so no change of the land matters. */
const world = new World(7);
for (const [rx, rz] of SQUARES) world.meshRegion(rx, rz);
for (let z = -9; z <= 8; z++) for (let x = -9; x <= 8; x++) {
  world.setBlock(x, TOP - 1, z, makeState(BLOCK.red_sand));
  if (x + z > 0) world.setBlock(x, TOP, z, makeState(BLOCK.grass_block));
}
const meshes = new Map(SQUARES.map((s) => [String(s), world.meshRegion(...s)]));

/** The page as it fills up: blocks and mesh of a square arrive together, and the neighbours come when they come. */
function page(phone = false): { arrive(s: Square): void; look(): { sheets: string[]; left: string } } {
  const here = new Set<string>(), square = (x: number, z: number): string => `${Math.floor(x / 32)},${Math.floor(z / 32)}`;
  const view = { get: (x: number, y: number, z: number) => (here.has(square(x, z)) ? world.get(x, y, z) : 0), light: () => 0xf000, isLoaded: (x: number, z: number) => here.has(square(x, z)), top: (x: number, z: number) => world.top(x, z) } as unknown as WorldView;
  const store = new TerrainStore(), scene = new THREE.Scene(), plain = new THREE.MeshBasicNodeMaterial(), growth = new Growth(scene);
  store.createView({ scene, materials: { opaque: plain, cutout: plain } });
  const noise = new THREE.DataTexture(new Uint8Array(4), 1, 1), rims = new Rims({ nodes: {} as FrameNodes, noise, growth, surface: { rims: () => plain } as unknown as RimDeps["surface"], cut: !phone }, profileFor("high", phone));
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 200), at = { x: 0.5, y: TOP + 7, z: 0.5, yaw: 0, pitch: -Math.PI / 2, fov: 70 };
  camera.position.set(at.x, at.y, at.z); camera.rotation.set(at.pitch, at.yaw, 0, "YXZ"); camera.updateMatrixWorld();
  return {
    arrive(s) { here.add(String(s)); store.setRegion(meshes.get(String(s))!); growth.update(view, at.x, at.z, 40, 1); rims.update({ camera: at } as FrameView, camera, view); },
    look() {
      const sheets = [rims.mesh, rims.farMesh].flatMap((m) => {
        const g = m.geometry as THREE.InstancedBufferGeometry, spot = g.getAttribute("spot").array, more = g.getAttribute("more").array;
        return Array.from({ length: g.instanceCount }, (_, i) => [...spot.slice(i * 4, i * 4 + 4), ...more.slice(i * 4, i * 4 + 4)].join(" "));
      });
      return { sheets: sheets.sort(), left: Buffer.from(rimTable.image.data as unknown as Uint8Array).toString("base64") };
    },
  };
}
function fill(order: readonly Square[], phone = false): { sheets: string[]; left: string } { const p = page(phone); for (const s of order) p.arrive(s); return p.look(); }

describe("real style: worn edges across the border of two squares of land", () => {
  const wanted = fill(SQUARES), all = [[0, 1, 2, 3], [3, 2, 1, 0], [1, 0, 3, 2], [2, 3, 0, 1], [1, 3, 0, 2], [2, 0, 3, 1]].map((o) => o.map((i) => SQUARES[i]));
  it("shapes something there at all", () => { expect(wanted.sheets.length).toBeGreaterThan(80); });
  it("is the same in whatever order the squares arrive", () => {
    for (const order of all) { const got = fill(order); expect(got.sheets, order.join(" ")).toEqual(wanted.sheets); expect(got.left === wanted.left, `faces left out, ${order.join(" ")}`).toBe(true); }
  });
  it("is the same on phones, where the shapes lie over the plain blocks", () => {
    const phone = fill(SQUARES, true).sheets;
    for (const order of all) expect(fill(order, true).sheets, order.join(" ")).toEqual(phone);
  });
  it("bends corners on both sides of a border alike", () => {
    // Each corner of the lattice is described by up to eight blocks. All of them must tell the same blur, or the sheets part.
    const seen = new Map<string, number>();
    for (const line of fill([SQUARES[3], SQUARES[0], SQUARES[2], SQUARES[1]]).sheets) {
      const [w0, , , , blur] = line.split(" ").map(Number), x = (w0 & 1023) - 512, z = ((w0 >>> 10) & 1023) - 512, y = (w0 >>> 20) & 255;
      for (let c = 0; c < 8; c++) {
        const key = `${x + (c & 1)},${y + ((c >> 1) & 1)},${z + (c >> 2)}`, b = Math.floor(blur / 2 ** (c * 4)) & 15;
        expect(seen.get(key) ?? b, `corner ${key}`).toBe(b); seen.set(key, b);
      }
    }
    expect(seen.size).toBeGreaterThan(100);
  });
  it("does not open the ground toward land that has not arrived", () => {
    // With one square alone, the faces along its open side keep their plain corners: nothing slumps into the unknown.
    const p = page(); p.arrive(SQUARES[0]);
    for (const line of p.look().sheets) {
      const [w0, , , , blur] = line.split(" ").map(Number), x = (w0 & 1023) - 512, z = ((w0 >>> 10) & 1023) - 512;
      for (let c = 0; c < 8; c++) if (x + (c & 1) === 0 || z + (c >> 2) === 0) expect(Math.floor(blur / 2 ** (c * 4)) & 15, `block ${x},${z} corner ${c}`).toBe(0);
    }
  });
});
