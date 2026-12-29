/**
 * Pixel: blocks with drawings of 16 x 16 texels, square corners, soft light in the corners and one fixed shade for every
 * way a side looks. It is drawn at the full size of the screen, straight into the picture, in one pass: land, sky, clouds,
 * then glass and water. There is no shadow map and nothing is worked over afterwards.
 */
import * as THREE from "three/webgpu";
import type { FrameView } from "../../../contract";
import type { BlockPaint, BlockPlace, ObjectLook, OutputSpec, RenderContext, StyleOutput, StyleRenderer, TerrainView } from "../../types";
import { scissor } from "../../core/scissor";
import { cachedMaterials } from "../../core/style-manager";
import { viewCounts } from "../../core/terrain";
import { distinctDrawables } from "../../core/warmup";
import { WaterMap } from "../../core/water-map";
import { float, vec2 } from "../../core/tsl";
import { pixelClouds } from "./clouds";
import { objectMaterial, terrainMaterials } from "./materials";
import { moonDrawing, pixelSky } from "./sky";
import { carriedTexel, tileSet, type TileSet } from "./tiles";

class PixelStyle implements StyleRenderer {
  readonly id = "pixel" as const;
  readonly output: OutputSpec = { depth: true, samples: 4, hdr: false };
  readonly scene = new THREE.Scene();

  private ctx!: RenderContext;
  private set!: TileSet;
  private view!: TerrainView;
  private water!: WaterMap;
  private clouds!: ReturnType<typeof pixelClouds>;
  private readonly owned: { dispose(): void }[] = [];
  private readonly materials = cachedMaterials((look: ObjectLook) => objectMaterial(this.ctx, look));

  create(ctx: RenderContext): void {
    this.ctx = ctx;
    this.scene.name = "pixel";
    this.set = tileSet(ctx.renderer, ctx.caps.mobile);
    this.water = new WaterMap(ctx.quality.viewDistance, "pixel-water-depth");
    const land = terrainMaterials(ctx, this.set, this.water), moon = moonDrawing(), sky = pixelSky(ctx.nodes, moon.texture);
    this.clouds = pixelClouds(ctx.nodes, moon.texture, ctx.caps.backend === "webgpu");
    this.view = ctx.terrain.createView({ scene: this.scene, materials: land });
    this.scene.add(sky.mesh, this.clouds.mesh);
    this.owned.push(this.set, this.water, moon, sky, this.clouds, ...Object.values(land));
  }

  /** The picture is drawn straight into core's own target, so there is nothing of this style to size. */
  resize(): void {}

  async warm(progress: (done: number) => void): Promise<void> {
    const out = this.stage();
    try { await this.ctx.compileScene(this.scene, out, progress); }
    finally { out.dispose(); }
  }
  async join(layer: THREE.Object3D): Promise<void> {
    const out = this.stage();
    await this.ctx.compile(distinctDrawables(layer), this.scene, out);
    out.dispose();
  }
  /** A target of the same kind as the one core hands over, to build pipelines for. */
  private stage(): THREE.RenderTarget {
    return new THREE.RenderTarget(4, 4, { depthBuffer: true, samples: this.output.samples, generateMipmaps: false, type: THREE.UnsignedByteType, colorSpace: THREE.SRGBColorSpace });
  }

  render(frame: FrameView, out: StyleOutput): void {
    const { renderer, camera, world, quality } = this.ctx;
    this.clouds.drift(frame.time);
    if (world) this.water.follow(world, camera.position.x, camera.position.z, quality.mobile ? 0.2 : 0.3);
    this.view.cull(camera);
    scissor(out.target, out.clip);
    renderer.setRenderTarget(out.target);
    renderer.render(this.scene, camera);
    scissor(out.target, null);
    renderer.setRenderTarget(null);
  }

  objectMaterial(look: ObjectLook): THREE.Material { return this.materials.get(look); }
  /** A block in the hand or on the ground wears the drawings of the land. */
  blockPaint(at: BlockPlace): BlockPaint {
    const t = carriedTexel(this.set, this.ctx.nodes, at);
    return { color: t.color, rough: float(1), metal: float(0), open: float(1), glow: t.glow, tilt: vec2(0) };
  }
  stats(): Record<string, number | string> { return { terrainDraws: viewCounts(this.view).draws, tiles: this.set.pack.layers }; }

  trim(): void { this.water.trim(); }
  dispose(): void {
    this.view.dispose(); this.materials.dispose();
    for (const o of this.owned) o.dispose();
  }
}

export const createPixelStyle = (): StyleRenderer => new PixelStyle();
