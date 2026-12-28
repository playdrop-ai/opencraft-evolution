/**
 * The ground of the Real look: natural blocks drawn as shaped sheets with photo materials on them (`sheets`, `shape`, `shade`).
 *
 * All playable terrain is cut inside its blocks. The local art lab can still compare it to the old smoothed study.
 */
import * as THREE from "three/webgpu";
import type { FrameView } from "../../../../contract";
import { BLOCK } from "../../../../content/blocks";
import { LEAVES, MATTER, PLANTS } from "../../../../world/matter";
import { V_ON_LAND } from "../../../../world/skin";
import { largeMaps } from "../../../core/quality";
import { ownerCell, swayPosition } from "../../../core/decode";
import type { QualityProfile, RenderContext, TerrainVertex } from "../../../types";
import type { Sky } from "../sky";
import { Stuff } from "../stuff";
import { drawCracks } from "../cracks";
import { paintLamps } from "../lamp-paint";
import type { LookTables } from "../looks";
import { useCell } from "../surface";
import { attribute, int, ivec2, positionWorld, select, textureLoad, uint, uniform, vec3, vec4, type N } from "../tsl";
import { Crowns } from "./crowns";
import { Made } from "./made";
import { MatterTable, groundTiles } from "./maps";
import { Meadow } from "./meadow";
import { Plants } from "./plants";
import { shadeGround } from "./shade";
import { Footing } from "./footing";
import { GroundSheets, groundUniforms, sheetVertex } from "./sheets";

export type GroundForm = "a" | "b";
/** The shipping world always has block steps. Only the local comparison tool can ask for the old hillside study. */
export function firstForm(): GroundForm {
  if (import.meta.env.DEV && typeof location !== "undefined" && new URLSearchParams(location.search).get("ground") === "b") return "b";
  return "a";
}

/** One byte a block, for the shared mesh, which leaves out what is drawn here: its matter in five bits, 64 for leaves, 128 for plants. */
const byBlock = new THREE.DataTexture(Uint8Array.from({ length: 1024 }, (_, i) => (MATTER[i] ?? 0) | (LEAVES[i] ? 64 : 0) | (PLANTS[i] ? 128 : 0)), 1024, 1, THREE.RedFormat, THREE.UnsignedByteType);
byBlock.name = "real-natural"; byBlock.minFilter = byBlock.magFilter = THREE.NearestFilter; byBlock.unpackAlignment = 1; byBlock.needsUpdate = true;
/** Vertex stage of the shared mesh without its natural blocks and leaves, and without the snow that lies on them: their quads shrink to a point. */
export function withoutNatural(v: TerrainVertex, position: N = v.position): N {
  const word = attribute("position", "uvec4").y, block = int(word.bitAnd(uint(1023))), snow = word.bitAnd(uint(1023 | (V_ON_LAND << 10))).equal(uint(BLOCK.snow_layer | (V_ON_LAND << 10)));
  return select(textureLoad(byBlock, ivec2(block, int(0))).x.greaterThan(0).or(snow), vec3(0, -4000, 0), position);
}
/** 1 while leaf cubes stand in for the sprays in the map of far shadows. */
const cubes: N = uniform(0);
/** The same for shadows of the cutout bucket. */
export function leavesByNeed(v: TerrainVertex): N {
  const block = int(attribute("position", "uvec4").y.bitAnd(uint(1023)));
  const what = textureLoad(byBlock, ivec2(block, int(0))).x;
  return select(what.greaterThan(0.4).or(what.greaterThan(0.2).and(cubes.lessThan(0.5))), vec3(0, -4000, 0), v.position);
}

export class Ground {
  readonly sheets: GroundSheets;
  readonly meadow: Meadow;
  readonly crowns: Crowns;
  readonly plants: Plants;
  readonly made: Made;
  /** What throws the shadows of all this, for the scene of the shadow maps. */
  readonly shadows = new THREE.Group();
  changed = true;
  readonly stuff: Stuff;
  private readonly table: MatterTable;
  private readonly feet: Footing;
  private readonly uniforms = groundUniforms();
  private readonly reach: N = uniform(12);
  private readonly materials: THREE.Material[] = [];
  form: GroundForm;
  /** Holes in the leaf cubes of the far map: the crowns' own gaps, so that shadows of a far wood are as broken as those close by. */
  readonly torn = (coverage: N): N => coverage.and(cubes.lessThan(0.5).or(this.crowns.gap(positionWorld, true).not()));

  constructor(private readonly ctx: RenderContext, scene: THREE.Scene, noise: THREE.Texture, sky: Sky, looks: LookTables, shadow: boolean, frame: N | null = null) {
    const q = ctx.quality, steps = q.reliefDistance <= 0 ? 0 : q.mobile || q.tier === "low" ? 6 : q.tier === "high" ? 12 : 9;
    this.form = firstForm(); this.uniforms.form.value = this.form === "b" ? 1 : 0;
    // Keep 1K photo maps for large screens in High. The 512 set saves 124 MB on a 720p canvas.
    const large = largeMaps(q, ctx.renderer.domElement);
    this.stuff = new Stuff(ctx.renderer, { size: large ? 1024 : 512, anisotropy: q.mobile ? 2 : 8 });
    this.table = new MatterTable(this.stuff);
    this.meadow = new Meadow({ nodes: ctx.nodes, noise, terrain: ctx.terrain, ground: this.uniforms }, q);
    this.crowns = new Crowns({ sun: sky.lightDir, nodes: ctx.nodes, noise, terrain: ctx.terrain, ground: this.uniforms, stuff: this.stuff, frame }, q);
    this.plants = new Plants({ nodes: ctx.nodes, terrain: ctx.terrain, ground: this.uniforms, stuff: this.stuff }, q);
    const marks = { nodes: ctx.nodes, noise };
    this.made = new Made({
      vertex: ctx.terrain.vertex, nodes: ctx.nodes, noise, sky, stuff: this.stuff, reach: this.reach,
      dig: (color, open, normal, rough, ...at) => drawCracks(marks, ownerCell(ctx.terrain.vertex), color, open, normal, rough, ...at), lamps: (...what) => paintLamps(ctx.terrain.vertex, ...what),
    }, steps === 0 ? 0 : Math.max(5, steps - 3));
    this.made.table.paint(looks.mean); this.feet = new Footing(ctx.terrain);
    const make = (kind: "near" | "far"): THREE.Material => {
      const m = new THREE.MeshStandardNodeMaterial(), v = sheetVertex(kind, this.uniforms); m.name = `real-ground-${kind}`; m.fog = false;
      m.positionNode = v.local; m.vertexNode = v.clip;
      m.colorNode = shadeGround({ maps: this.stuff, table: this.table.texture, noise, sky, nodes: ctx.nodes, ground: this.uniforms, reach: this.reach, blades: this.meadow.reach, dig: kind === "near" ? (color, open, normal, rough, face, wp, patch, fine, own, share) => drawCracks(marks, own, color, open, normal, rough, face, wp, patch, fine, share) : undefined }, v.pixel, kind === "near", kind === "near" ? steps : 0);
      useCell(m, ctx.nodes, true, undefined, true); this.materials.push(m); return m;
    };
    const cast = (): THREE.Material => {
      const m = new THREE.NodeMaterial(), v = sheetVertex("shadow", this.uniforms); m.name = "real-ground-shadow"; m.lights = m.fog = false; m.positionNode = v.local; m.vertexNode = v.clip; m.colorNode = vec4(0, 0, 0, 1); m.colorWrite = false;
      this.materials.push(m); return m;
    };
    this.sheets = new GroundSheets(ctx.terrain, q, { near: make("near"), far: make("far") }, this.uniforms, shadow ? cast() : null);
    scene.add(this.sheets.group, ...this.meadow.meshes, ...this.crowns.meshes, ...this.plants.meshes); this.shadows.add(this.sheets.shadows, this.crowns.cast, this.plants.cast); this.tune(q);
  }

  /** Materials of everything made by hand, for the shared mesh. */
  terrain(bucket: "opaque" | "cutout"): THREE.MeshStandardNodeMaterial { const v = this.ctx.terrain.vertex, m = this.made.terrain(bucket, withoutNatural(v, bucket === "cutout" ? swayPosition(v, this.ctx.nodes.time) : v.position)); this.materials.push(m); return m; }
  /** Local art lab only. A comparison should never change the next game's terrain. */
  setForm(form: GroundForm): void {
    if (!import.meta.env.DEV || form === this.form) return;
    this.form = form; this.uniforms.form.value = form === "b" ? 1 : 0; this.sheets.changed = true;
  }
  /** Brings the photo materials, and is through when those of the ground are there. The others follow while the game runs. */
  async load(progress?: (done: number) => void): Promise<void> { const need = groundTiles(); void this.stuff.load({ first: [...need, "oak_leaves", "oak_boughs", "birch_boughs", "spruce_boughs"], progress }); await this.stuff.when(...need); }
  footing(x: number, y: number, z: number): number { return this.feet.under(x, y, z, this.uniforms.form.value as number); }
  update(frame: FrameView, camera: THREE.PerspectiveCamera, inside: boolean): void { this.sheets.update(frame, camera, this.ctx.quality.viewDistance, inside); this.meadow.update(frame, camera); this.crowns.update(frame, camera, this.ctx.quality.viewDistance); this.plants.update(frame, camera);
    const crowns = this.crowns.listCast(camera.position.x, camera.position.z), plants = this.plants.listCast(camera.position.x, camera.position.z);
    if (crowns || plants || this.sheets.changed) { this.sheets.changed = false; this.changed = true; } }
  /** Points of the picture from top to bottom. Without an average over pictures thin blades need more than one point, or they break into dots. */
  picture(height: number, fov: number, averaged: boolean): void {
    this.stuff.fit(largeMaps(this.ctx.quality, this.ctx.renderer.domElement), performance.now());
    this.uniforms.pixel.value = (Math.tan((fov * Math.PI) / 360) / Math.max(1, height)) * (averaged ? 1 : 1.5);
  }
  /** Shows what falls into one shadow map. `coarse`: the map of the whole land, where leaf cubes do. */
  castInto(center: THREE.Vector3, radius: number, light: THREE.Vector3, coarse = false): number {
    cubes.value = coarse || !this.crowns.casts ? 1 : 0; this.crowns.cast.visible = !coarse && this.crowns.casts; this.plants.cast.visible = !coarse && radius < 40 && this.plants.casts;
    return this.sheets.castInto(center, radius, light, coarse);
  }
  warmShadow(): THREE.Mesh[] { return [...this.sheets.warmShadow(), this.crowns.cast, this.plants.cast]; }
  tune(q: QualityProfile): void { this.reach.value = Math.max(0.01, q.reliefDistance); this.sheets.tune(q); this.meadow.tune(q); this.crowns.tune(q); this.plants.tune(q); }
  /** What this frame draws, for tuning. */
  stats(): Record<string, number> { const c = this.sheets.counts; return { groundTris: c.triangles, groundDraws: c.draws, groundMB: Math.round(c.bytes / 104857.6) / 10, stuffMB: Math.round(this.stuff.bytes / 1048576), bladeTris: this.meadow.triangles, crownTris: this.crowns.triangles, plantTris: this.plants.triangles }; }
  dispose(): void { this.sheets.dispose(); this.meadow.dispose(); this.crowns.dispose(); this.plants.dispose(); this.made.dispose(); this.stuff.dispose(); this.table.dispose(); for (const m of this.materials) m.dispose(); }
}
