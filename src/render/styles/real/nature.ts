/** Everything that grows out of the blocks in the Real style: shaped edges, what lies on the ground, grass on turf and leaves around the crowns. */
import * as THREE from "three/webgpu";
import type { FrameView } from "../../../contract";
import type { QualityProfile, RenderContext } from "../../types";
import type { SurfaceAtlas } from "./atlas";
import { Growth } from "./growth";
import { Leaves, leafReach } from "./leaves";
import type { LookTables } from "./looks";
import type { Sky } from "./sky";

export class Nature {
  readonly growth: Growth;
  readonly leaves: Leaves;
  private reach: number;

  constructor(private readonly ctx: RenderContext, scene: THREE.Scene, looks: LookTables, noise: THREE.Texture, atlas: SurfaceAtlas, sky: Sky) {
    this.growth = new Growth(scene);
    this.leaves = new Leaves({ nodes: ctx.nodes, looks, noise, atlas, sky, growth: this.growth }, ctx.quality);
    this.reach = leafReach(ctx.quality);
    scene.add(...this.leaves.meshes);
  }

  update(frame: FrameView, camera: THREE.PerspectiveCamera): void {
    const c = frame.camera;
    this.growth.update(this.ctx.world, c.x, c.z, this.reach, 1);
    this.leaves.update(frame, camera);
  }
  tune(q: QualityProfile): void { this.reach = leafReach(q); this.leaves.tune(q); }
  /** Triangles of this frame, by what grows, for tuning. */
  get triangles(): Record<string, number> {
    const of = (m: THREE.Mesh): number => { const g = m.geometry as THREE.InstancedBufferGeometry; return m.visible ? Math.round(((g.index?.count ?? 0) / 3) * g.instanceCount) : 0; }, all = (list: THREE.Mesh[]): number => list.reduce((n, m) => n + of(m), 0);
    return { leafTris: all(this.leaves.meshes) };
  }
  dispose(): void { this.leaves.dispose(); }
}
