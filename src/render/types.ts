/**
 * The seam between the renderer core and the four graphics styles.
 *
 * Core owns: the device, the canvas, region geometry, frame uniforms, resolution, the wipe, particles and overlays.
 * A style owns: its THREE.Scene, its materials, its lights and shadows, its sky, its own post passes.
 *
 * Life of a style:   create() -> resize() -> warm() -> render() every frame -> dispose()
 *
 * Rules that keep a switch under 300 ms and play free of hitches:
 *  - After warm() resolves, render() must never create a pipeline. Vary looks through uniforms.
 *  - Never touch region geometry. Ask `ctx.terrain.createView()` for meshes that share it.
 *  - Write linear colour that you have already tone mapped: 0..1 is SDR white. Core encodes and presents it.
 */
import type * as THREE from "three/webgpu";
import type { FrameView, RegionMesh, StyleId, Tier, Vec3, WorldView } from "../contract";
import type { Tones } from "./core/far-tile";

/** A TSL node. three's node typings are too narrow for chained maths, so styles pass nodes around as this. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type N = any;

export interface RenderCaps {
  backend: "webgpu" | "webgl2";
  /** Compute shaders and storage textures. False on the WebGL 2 fallback, so nothing may depend on it. */
  compute: boolean;
  /** True when the canvas really runs in extended range. Only the Real style should write above 1. */
  hdr: boolean;
  /** Live display range for an extended canvas moved between screens. */
  hdrDisplay?: Pick<MediaQueryList, "matches">;
  mobile: boolean;
  maxTextureSize: number;
  /** When available, the device can sample compressed character maps at their original resolution. */
  actorPacking?: "bc7" | "astc";
}

/** Numbers behind a quality tier. Core picks the tier; styles read this and must not invent their own caps. */
export interface QualityProfile {
  tier: Tier;
  mobile: boolean;
  /** Output cap in pixels, longest side first. 1920x1080 on desktop, 1280x720 on phones. */
  maxWidth: number; maxHeight: number;
  /** Dynamic resolution never goes below this share of the output size. */
  minScale: number;
  fpsCap: number;
  /** Fog end and region culling distance, in blocks. */
  viewDistance: number;
  shadowMapSize: number;               // 0 turns shadow maps off
  shadowDistance: number;              // half width of the area the sun shadow covers, in blocks
  msaa: 1 | 4;
  /** Screen-space extras such as ambient occlusion or bloom. */
  post: boolean;
  /** How far, in blocks, per-pixel relief is worth its cost. */
  reliefDistance: number;
  maxParticles: number;
}

/**
 * Uniform nodes refreshed by core once a frame, before any style renders. Use these instead of making your own,
 * so that all styles agree on time, sun and fog and a wipe lines up on both sides.
 */
export interface FrameNodes {
  time: N;            // float, seconds
  dayPhase: N;        // float, 0 dawn, .25 noon, .5 dusk, .75 midnight
  daylight: N;        // float, 0..1
  hush: N;            // float, 0..1
  underwater: N;      // float, 0 or 1
  sunDir: N;          // vec3, unit, toward the sun or moon
  /** float, above 0 while `sunDir` is the sun, below 0 while it is the moon. It goes through 0 where they change, and its size is the strength of the light: core/evening.ts. */
  sunSide: N;
  sunAt: N;           // vec3, unit, toward the true sun, also when it is below the horizon. It never jumps
  cameraPos: N;       // vec3, world
  viewDistance: N;    // float, blocks
  resolution: N;      // vec2, pixels of the style's render size
  /** vec3 linear radiance from a Waylamp or post lamp wave. Styles can add it to ambient light. */
  pulse: N;
  /** vec4: the block being dug (world cell x, y, z) and its dig progress 0..1. Progress 0 means none. */
  dig: N;
  /** vec4: the block the player points at (world cell x, y, z), and 1 while there is one. */
  aim: N;
}

/**
 * Objects that should throw a shadow must be on this layer as well as layer 0. Point your shadow camera at layer 1
 * only: `light.shadow.camera.layers.set(SHADOW_LAYER)`. Core puts nearby regions on it in `TerrainView.cull`.
 */
export const SHADOW_LAYER = 1;

/** Loss while preparing the first surface can be retried on another backend. */
export class GraphicsLostError extends Error {}

/** One geometry bucket of the shared region mesh. */
export type BucketName = "opaque" | "cutout" | "glass" | "liquid";

export interface TerrainViewOptions {
  scene: THREE.Object3D;
  /** One material per bucket. Omit a bucket to leave it out. All must read `ctx.terrain.vertex`. */
  materials: Partial<Record<BucketName, THREE.Material>>;
  /** Buckets that throw shadows. Default: none. */
  castShadow?: Partial<Record<BucketName, boolean>>;
  receiveShadow?: boolean;
  /** Leave out regions in which a bucket holds nothing but natural ground, leaves and plants: the look draws those itself. */
  madeOnly?: boolean | "opaque";
  /** Draw order for translucent buckets. Default glass 2, liquid 1, others 0. */
  renderOrder?: Partial<Record<BucketName, number>>;
}

/** One region as `TerrainSource.land` lists it: its corner in the world, its height and the records of src/world/skin.ts. */
export interface LandRegion { readonly key: string; readonly x: number; readonly z: number; readonly minY: number; readonly maxY: number; readonly version: number; readonly skin?: RegionMesh["skin"] }

/** Meshes of one style over the shared geometry. Core adds, updates and removes them as regions stream. */
export interface TerrainView {
  /**
   * Cull regions for this camera by their boxes. Call it right before each render of the view, because it also decides
   * how much of the shared geometry is drawn. When `shadow` is given, regions outside the camera but inside the shadow
   * box stay available to shadow passes only (layer 1). `castersOnly` drops everything else: use it with a second view
   * when the style draws its own shadow map.
   */
  cull(camera: THREE.PerspectiveCamera, shadow?: { center: Vec3; radius: number; direction: Vec3; castersOnly?: boolean } | null): void;
  setVisible(on: boolean): void;
  /** A small mesh of one bucket, for warming pipelines before any region has arrived. */
  warmObjects(): THREE.Mesh[];
  dispose(): void;
}

/**
 * The packed vertex, decoded. Every entry is a TSL node. Vertex-stage values that are constant over a quad are flat
 * varyings, so block ids stay exact in the fragment stage. World position equals region origin plus `position`.
 */
export interface TerrainVertex {
  /** vec3 for `material.positionNode`: region-local position. */
  position: N;
  /** vec3 for `material.normalNode` users: world normal of the face (plant cards point up). */
  normal: N;
  worldPosition: N;     // vec3 varying
  block: N;             // int, flat: block id 0-1023
  variant: N;           // int, flat: 0-63
  face: N;              // int, flat: 0-6
  /** float varying, 0 dark to 1 open. */
  ao: N;
  sway: N;              // float, 1 when wind may move this vertex
  sky: N;               // float varying, 0..1
  blockLight: N;        // vec3 varying, 0..1 per channel
  /** vec4 flat, 1 where the quad border is an exposed block edge: x = -u, y = +u, z = -v, w = +v. */
  edges: N;
  /** vec4 flat, 1 where the neighbour across the border is another material. Same order. */
  seams: N;
  /** vec2 varying in blocks, world anchored: fract(uv) is the place inside one block face. */
  uv: N;
  /** vec3 tangent (+u) and bitangent (+v) of the face, world space. */
  tangent: N; bitangent: N;
}

export interface TerrainSource {
  readonly vertex: TerrainVertex;
  createView(options: TerrainViewOptions): TerrainView;
  /** Bounds of everything loaded, for shadow fitting. */
  readonly minY: number; readonly maxY: number;
  readonly regionCount: number;
  /** Everything loaded, region by region, for looks that shape the natural surfaces themselves. `stamp` changes whenever a region comes, changes or goes. */
  land(): Iterable<LandRegion>;
  readonly stamp: number;
}

/** What a movable object looks like, in style-neutral words. Used for actors, held items, drops and particles. */
export interface ObjectLook {
  /** Base colour, sRGB hex. Multiplies vertex colours when both are given. */
  color?: string | number;
  vertexColors?: boolean;
  rough?: number;       // 0..1, default 0.8
  metal?: number;       // 0..1, default 0
  /** 0..n, share of the base colour added as emitted light. */
  glow?: number;
  /** Thin, light-passing parts such as veils. 1 is solid. Below 1 the material is transparent. */
  opacity?: number;
  doubleSided?: boolean;
  skinned?: boolean;
  /** Fleeting particles, distant specks and guides receive diffuse light only. */
  diffuseOnly?: boolean;
  /** Colour from a node instead (instanced drops and particles). */
  colorNode?: N;
  /** View-space normal after skinning and material relief, evaluated in the fragment shader. */
  viewNormalNode?: N;
  positionNode?: N;
  /** Where the same point was one frame ago, for a style that averages its frames. Without it the object counts as part of the land. */
  wasNode?: N;
  /** vec4 (sky, r, g, b) that replaces `userData.light`, for instanced objects. */
  lightNode?: N;
  /** Stable name for the nodes above. Looks with nodes are cached by this key, so it must be unique per node set. */
  key?: string;
}

/**
 * Light at an object. Put a Vector4 (sky, red, green, blue; each 0..1) at `mesh.userData.light` and a 0..1 number at
 * `mesh.userData.hurt`; materials from `objectMaterial` read them per object. Missing light means open sky.
 */
export interface ObjectUserData { light?: THREE.Vector4; hurt?: number }

/** Things that live in every style: actors, held items, weather. Register one with `core.addLayer()`. */
export interface SceneLayer {
  /**
   * Called once per style, right after its create() and before warm(). Add your objects to `root`, hidden ones too,
   * so that their pipelines are built during warm-up.
   */
  attach(style: StyleRenderer, root: THREE.Group, ctx: RenderContext): void;
  /** Called every frame for each style that draws this frame, before it renders. */
  update(style: StyleId, frame: FrameView): void;
  /** Called after the style has stayed off screen. A later update can draw again without attaching. */
  trim?(style: StyleId): void;
  detach?(style: StyleId): void;
}

export interface RenderContext {
  readonly renderer: THREE.WebGPURenderer;
  readonly caps: RenderCaps;
  /** Live: read it again after setQuality(). */
  readonly quality: QualityProfile;
  readonly nodes: FrameNodes;
  readonly terrain: TerrainSource;
  /** Null until a world is attached. */
  readonly world: WorldView | null;
  /** Shared camera, already placed for this frame. near 0.05, far = viewDistance + 64. */
  readonly camera: THREE.PerspectiveCamera;
  /** Smoothed light around a point as (sky, r, g, b), 0..1. For actors, drops and particles. */
  lightAt(x: number, y: number, z: number, out?: THREE.Vector4): THREE.Vector4;
  /** Resolves when the frame has time to spare. Await it between warm-up steps so play keeps its frame rate. */
  breathe(): Promise<void>;
  /** Resolves when the graphics card is through with everything it was given so far. */
  finished?(): Promise<unknown>;
  /** A picture is on screen while this style warms, and must not stand still. */
  readonly live?: boolean;
  /**
   * Compile the pipelines of these objects for the target they will really be drawn to, several at a time, without
   * stalling play. Hidden and off-screen objects are included. `scene` supplies lights and fog. Pass a QuadMesh and
   * its own camera for full-screen passes. three's built-in shadow maps are not covered; draw one frame for those.
   * `worn` is one material for all of them, as movable things wear in a shadow map; the scene may be drawn meanwhile.
   */
  compile(objects: readonly THREE.Object3D[], scene: THREE.Scene | null, target: THREE.RenderTarget | null, camera?: THREE.Camera, worn?: THREE.Material, progress?: (done: number) => void): Promise<void>;
  /** `compile` for one of every kind of drawable in a scene, including overlays, particles and SceneLayers. */
  compileScene(scene: THREE.Scene, target: THREE.RenderTarget | null, progress?: (done: number) => void): Promise<void>;
}

export interface StyleOutput {
  /** Where the finished picture goes. Always core's own target, never the canvas. */
  target: THREE.RenderTarget;
  /** Part of the target that will be seen, in pixels from the top left, or null for all of it. Scissor to save work. */
  clip: { x: number; y: number; width: number; height: number } | null;
}

/** How core should build the target it hands to render(). Fixed for the life of the style. */
export interface OutputSpec {
  /** Ask for a depth buffer if the scene is drawn straight into the target. */
  depth: boolean;
  samples: 1 | 4;
  /** 16-bit float target. Needed only to go above SDR white. */
  hdr: boolean;
}

/** A place on a block: its id, its face (0..5: +X, -X, +Y, -Y, +Z, -Z) and where on that face, 0..1, with both screen slopes. */
export interface BlockPlace { block: N; face: N; uv: N; dx: N; dy: N }
/** Linear paint as `objectMaterial` takes it. `glow` is its share of light of its own, `tilt` leans the normal along u and v. */
export interface BlockPaint { color: N; rough: N; metal: N; open: N; glow: N; tilt: N }

export interface StyleRenderer {
  readonly id: StyleId;
  readonly output: OutputSpec;
  /** True when cost does not follow output size (the Pixel style). Core then never lowers its resolution. */
  readonly fixedResolution?: boolean;
  /** True when the style also draws the line around an aimed whole block on the block itself, from `nodes.aim`. Core then marks only what is no whole block. */
  readonly ownAimMarks?: boolean;
  /** A material of the style's own for the land beyond the blocks. `tone`: what core/far-land.ts holds for every corner; `light`: vec4 as in ObjectLook. */
  farMaterial?(tone: N, light: N): THREE.Material;
  /** The style's own colours for that land where it is round (core/far-round.ts). Left out, it has those of the drawings. */
  readonly farTones?: Tones;
  /** Scene that core adds overlays, particles, drops and SceneLayers to. */
  readonly scene: THREE.Scene;

  /** Additional draws to split across the invisible WebGL2 warm-up. */
  warmScenes?(): readonly THREE.Object3D[];

  /** Build the scene, materials and targets. Keep each call short; no drawing here. */
  create(ctx: RenderContext): void | Promise<void>;

  /** Size of the style's own render, in pixels, after dynamic resolution. May be called often; reuse targets. */
  resize(width: number, height: number): void;

  /**
   * Build every pipeline this style will use, then report 1. Runs before play for the first style and during play for
   * the rest, so await `ctx.breathe()` between steps.
   */
  warm(progress: (done: number) => void): Promise<void>;

  /**
   * A layer joined `scene` when this style was warm already, as the bodies do with the first one: build what its things
   * need, a few at a time and without drawing. The scene may be on screen meanwhile.
   */
  join?(layer: THREE.Object3D): Promise<void>;

  /** Draw one frame. Must leave renderer state (target, scissor, autoClear) as it found it. */
  render(frame: FrameView, out: StyleOutput): void;

  /** Material for a movable object, lit the way this style lights things. Core caches by look, so call it freely. */
  objectMaterial(look: ObjectLook): THREE.Material;

  /**
   * How the surface of a block looks at one place of it, for blocks that are carried or lie on the ground. Given by styles
   * that keep the pictures of their blocks on the graphics card, so that a block in the hand wears the ones of the land.
   */
  blockPaint?(at: BlockPlace): BlockPaint;

  /**
   * How much higher than its blocks the drawn ground lies under feet at this place, for looks that shape the land. Bodies and
   * dropped things are moved by it before anything draws them.
   */
  footing?(x: number, y: number, z: number): number;

  /** The tier or view distance changed. Rebuild only what has to change. */
  setQuality?(quality: QualityProfile): void;

  /** Another style is on screen: free what resize(1, 1) does not cover, such as shadow maps. render() brings it back. */
  sleep?(): void;
  /** Rested long enough for a rapid style switch to be unlikely. Release expensive, reusable uploads. */
  trim?(): void;

  /** Extra numbers for the capture report. */
  stats?(): Record<string, number | string>;

  dispose(): void;
}

/** Each style folder default-exports nothing and exports one of these from its index.ts, e.g. `createPixelStyle`. */
export type StyleFactory = () => StyleRenderer;
/** Loaded on demand so the first style does not pay for the other three. */
export type StyleLoader = () => Promise<StyleFactory>;

export type StyleState = "unloaded" | "warming" | "ready" | "failed";
export interface StyleStatus { id: StyleId; state: StyleState; progress: number }
