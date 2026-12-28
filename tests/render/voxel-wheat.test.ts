import { describe, expect, it } from "vitest";
import * as THREE from "three/webgpu";
import { uniform } from "../../src/render/core/tsl";
import { profileFor } from "../../src/render/core/quality";
import { Crops } from "../../src/render/styles/toon/crops";
import type { ToonKit } from "../../src/render/styles/toon/terrain";
import { Vegetation } from "../../src/render/styles/voxel/vegetation";
import type { Stage } from "../../src/render/styles/voxel/materials";
import { voxelFitting } from "../../src/art/styles/voxel-props";
import { paintedByToon } from "../../src/art/styles/toon-own";
import { nearCrop, cropBudget } from "../../src/render/core/crops";
import type { LandRegion, RenderContext } from "../../src/render/types";
import { PLANT_KINDS, type PlantKind } from "../../src/world/matter";

function farm(x: number, z: number, plants: [number, number, number, PlantKind][]): LandRegion {
  const empty = new Uint32Array();
  const data = plants.flatMap(([a, b, c, kind]) => {
    const id = PLANT_KINDS.indexOf(kind);
    return [a | (c << 5) | (b << 10) | ((id & 15) << 18) | ((id >> 4) << 29), 0x20fa23];
  });
  return { x, z, minY: 0, maxY: 100, key: `${x}:${z}`, version: 1,
    skin: { ground: empty, leaves: empty, plants: new Uint32Array(data), built: 0, cut: 0, open: 0 } };
}

describe("wheat at a distance", () => {
  it("keeps all eight heights of the crop, with air between the ears", () => {
    let voxel = 0, toon = 0;
    for (let stage = 0; stage < 8; stage++) {
      const name = "wheat_" + stage, { alpha } = voxelFitting(name)!.tile;
      const paint = paintedByToon(name, 64)!.filter((_, i) => i % 4 === 3);
      const h = 16 - Math.floor(alpha.findIndex(a => a !== 0) / 16);
      const ht = 64 - Math.floor(paint.findIndex(a => a !== 0) / 64);
      expect(h).toBeGreaterThan(voxel); expect(ht).toBeGreaterThan(toon);
      expect(alpha.filter(a => a !== 0).length).toBeLessThan(64);
      expect(paint.filter(a => a !== 0).length).toBeLessThan(2048);
      voxel = h; toon = ht;
    }
  });
  it.each([true, false])("changes detail in a stationary field on tier changes (mobile=%s)", (mobile) => {
    const field = farm(0, 0, Array.from({ length: 900 }, (_, i) => [i % 30, 44, Math.floor(i / 30), "wheat"]));
    const terrain = { stamp: 1, land: () => [field] }, quality = profileFor("high", mobile);
    const nodes = { time: uniform(0) }, camera = { position: new THREE.Vector3(15, 45, 15) };
    const ctx = { terrain, quality, nodes, camera, caps: { mobile } } as unknown as RenderContext;
    const voxel = new THREE.Scene(), toon = new THREE.Scene(), shadow = { scene: new THREE.Scene() };
    const plots = new Vegetation(ctx, { shadow } as unknown as Stage, voxel), range = uniform(new THREE.Vector4());
    const beds = new Crops({ nodes } as unknown as ToonKit, toon, ctx, range);
    const stats = (scene: THREE.Scene) => {
      let instances = 0, triangles = 0;
      for (const mesh of scene.children as THREE.Mesh<THREE.InstancedBufferGeometry>[]) {
        const { geometry: g } = mesh;
        expect(mesh.visible).toBe(g.instanceCount > 0);
        if (scene === toon) expect(mesh.castShadow).toBe(false);
        instances += g.instanceCount; triangles += g.instanceCount * g.index!.count / 3;
      }
      return { instances, triangles };
    };
    let last = 0;
    for (const tier of ["low", "medium", "high", "low"] as const) {
      quality.tier = tier;
      plots.update(); beds.update();
      const v = stats(voxel), t = stats(toon), limit = cropBudget(quality).limit;
      expect(plots.range.value.toArray()).toEqual(range.value.toArray());
      expect(v.instances / 9).toBe(t.instances / 16);
      expect(v.instances / 9).toBeLessThanOrEqual(limit);
      if (tier !== "low") expect(v.instances).toBeGreaterThan(last);
      if (mobile && tier === "low") {
        expect(v.triangles).toBeLessThan(120000);
        expect(t.triangles).toBeLessThan(90000);
      }
      last = v.instances;
    }
    plots.dispose(); beds.dispose();
    for (const scene of [voxel, toon, shadow.scene]) expect(scene.children).toHaveLength(0);
  });
});

describe("voxel wheat", () => {
  it("matches the growth stage and the planted cell across the edge of the region", () => {
    const left = farm(-32, 0, [[31, 40, 0, "wheat_green"], [30, 40, 0, "wheat_short"]]);
    const right = farm(0, 0, [[0, 40, 0, "wheat"], [1, 40, 1, "berry_small"], [0, 60, 1, "wheat"]]);
    const { cells, radius2 } = nearCrop([left, right], 0, 40, 0, 14, 200);
    expect(cells.map((s) => [s.x, s.y, s.z, s.stage, s.light])).toEqual([[-1, 40, 0, 1, 0xfa23], [-2, 40, 0, 0, 0xfa23], [0, 40, 0, 2, 0xfa23]]);
    expect(radius2).toBe(196);
  });

  it("never drops a plant between the card and the instance when the draw limit cuts through a row", () => {
    const field = farm(0, 0, Array.from({ length: 900 }, (_, i) => [i % 30, 44, Math.floor(i / 30), "wheat"]));
    const all = nearCrop([field], 16, 45, 10, 28, 1000).cells;
    expect(all).toHaveLength(900);
    for (const limit of [0, 1, 3, 5, 10, 96, 239, 240, 900]) {
      const { cells, radius2 } = nearCrop([field], 16, 45, 10, 28, limit);
      const draw = new Set(cells.map(({ x, z }) => x + z * 32));
      expect(draw.size).toBeLessThanOrEqual(limit);
      expect(cells.length).toBe(draw.size);
      for (const p of all) {
        const d2 = (p.x + 0.5 - 16) ** 2 + (p.y + 0.5 - 45) ** 2 + (p.z + 0.5 - 10) ** 2;
        if (draw.has(p.x + p.z * 32) !== (d2 < radius2)) throw new Error("missing or overlapping wheat at " + p.x + "," + p.z);
      }
    }
  });
});
