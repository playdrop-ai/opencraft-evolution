/** One wind, lighting model and shadow pass for all near-field Voxel plants. */
import * as THREE from "three/webgpu";
import { uniform } from "../../core/tsl";
import type { N, RenderContext } from "../../types";
import type { Stage } from "./materials";
import { tuft, scatter } from "./meadow";
import { Plot, leafMaterials } from "./sprigs";
import { GROWTH, nearCrop, cropBudget } from "../../core/crops";
import { culm, plantsPerTile, sow, straw } from "./crops";

export class Vegetation {
  readonly range: N = uniform(new THREE.Vector4(0, 0, 0, 0));
  private readonly plots: Plot[];
  private readonly mats: THREE.NodeMaterial[];
  private readonly crops: Plot[];
  private readonly grass: Plot;
  private readonly daisies: Plot;
  private readonly straw: Plot[];
  private readonly capacity: number;
  private stamp = -1;
  private budget?: ReturnType<typeof cropBudget>;

  constructor(private readonly ctx: RenderContext, stage: Stage, scene: THREE.Scene) {
    const { limit } = cropBudget({ mobile: ctx.caps.mobile, tier: "high" });
    this.capacity = ctx.caps.mobile ? 400 : 1440;
    this.mats = leafMaterials(ctx, stage);
    const plot = (model: THREE.InstancedBufferGeometry, size: number) => new Plot(model, size, this.mats, scene, stage.shadow.scene);
    this.crops = GROWTH.map((g) => plot(culm(g), limit * plantsPerTile(g)));
    this.straw = GROWTH.map((g) => plot(straw(g), limit * plantsPerTile(g)));
    this.grass = plot(tuft(false), this.capacity);
    this.daisies = plot(tuft(true), this.capacity);
    this.plots = [...this.crops, ...this.straw, this.grass, this.daisies];
  }

  update(): void {
    const { terrain, camera, quality } = this.ctx, range = this.range.value;
    const x = Math.round(camera.position.x), y = Math.round(camera.position.y), z = Math.round(camera.position.z);
    const budget = cropBudget(quality);
    const reach = quality.tier === "low" ? 6 : quality.mobile ? 8 : quality.tier === "medium" ? 10 : 13;
    if (this.stamp === terrain.stamp && this.budget === budget && range.x === x && range.y === y && range.z === z) return;
    this.stamp = terrain.stamp; this.budget = budget;
    const { cells, radius2 } = nearCrop(terrain.land(), x, y, z, budget.reach, budget.limit);
    range.set(x, y, z, radius2);
    for (const p of this.plots) p.count = 0;
    for (const cell of cells) {
      const group = cell.distance < budget.detail ** 2 ? this.crops : this.straw;
      sow(group[cell.stage], cell);
    }
    scatter(terrain.land(), x, y, z, reach, this.capacity, this.grass, this.daisies);
    for (const p of this.plots) p.upload();
  }

  casters(): THREE.Mesh[] { return this.plots.map((p) => p.sun); }
  dispose(): void {
    for (const p of this.plots) { p.eyes.removeFromParent(); p.sun.removeFromParent(); p.body.dispose(); }
    for (const m of this.mats) m.dispose();
  }
}
