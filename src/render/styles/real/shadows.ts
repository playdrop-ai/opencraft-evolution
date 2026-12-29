/**
 * Sun shadow maps around the camera. Two follow it closely; each is redrawn only when its view moved by a texel step, the
 * sun turned, the ground changed or something that moves can throw its shadow into it. A third holds the whole land in
 * view, coarser: it is drawn a few pieces a frame into a spare map, which takes the place of the old one when it is full.
 */
import * as THREE from "three/webgpu";
import type { FrameView } from "../../../contract";
import { SHADOW_LAYER, type QualityProfile, type RenderContext, type TerrainVertex, type TerrainView } from "../../types";
import { bodiesCast, ownBody } from "../../core/shadow-beat";
import { REGION_SIZE } from "../../core/terrain";
import { LampShadow } from "./lamp-shadow";
import type { Lamp } from "./occupancy";
import { HandShadow } from "./hand-shadow";
import { DEPTH, DEPTH_STEP, seat, shade, turnOf, type SunMap } from "./shadow-filter";
import { Fn, If, clamp, float, ivec2, length, max, mix, select, smoothstep, step, texture, textureLoad, uniform, vec2, vec3, vec4, type N } from "./tsl";
export { seedOf } from "./shadow-filter";

/** Metres from the light's near plane to the middle of a map. Taller than any cliff, so nothing is cut off. */
const BACK = DEPTH / 2;
/** Places asked for the light itself in the near and in the wide map. */
const NEAR_TAPS = 16, WIDE_TAPS = 9;
/**
 * Some things are drawn otherwise than they are cast: worn ground has small lumps that only its drawn nets know, a body is cast with fewer
 * triangles, a hung lantern swings. Whoever does so is cast a little deeper, in steps of the depth and in shares of its slope.
 * What receives a shadow then needs no wide berth, which would take the foot of every rail and torch.
 */
const GROUND_PUSH = { units: 6, factor: 1 }, BODY_PUSH = { units: 8, factor: 2 }, SWING = 0.1;
const pushed = (m: THREE.Material, { units, factor }: typeof GROUND_PUSH): void => { m.polygonOffset = true; m.polygonOffsetUnits = units; m.polygonOffsetFactor = factor; };

/**
 * Each shadow pass writes depth alone, but a render target needs a colour attachment.
 * Equal-sized maps can take turns with one. Three asks each target to update its colour
 * on first use. A second upload would free the first target's view. This attachment
 * has no source pixels and never changes in place. All its owners retire it together.
 */
class ShadowColour extends THREE.Texture {
  override set needsUpdate(on: boolean) { if (on && !this.version) super.needsUpdate = true; }
}

class Cascade {
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, DEPTH);
  readonly target: THREE.RenderTarget;
  readonly matrix = uniform(new THREE.Matrix4());
  readonly texel = uniform(0.02);
  readonly extent = uniform(20);
  /** Points along one side, for shaders that count in them. */
  readonly points = uniform(1);
  private readonly place = new THREE.Vector3(1e9, 0, 0);
  private readonly facing = new THREE.Vector3();
  /** A corner between points, in the middle of the map. The next map is laid so that it has a corner there too. */
  private readonly anchor = new THREE.Vector3();
  dirty = true;
  /** Holds a picture. */
  drawn = false;
  /** Draws it took last time, and frames it has been put off since. */
  cost = 0;
  late = 0;

  /** `compares`: the GPU compares depths while filtering. three turns that off on Android, where a filtered read is then not allowed. */
  constructor(readonly name: string, public size: number, public radius: number, coordinates: THREE.CoordinateSystem, compares: boolean) {
    // Sixteen bits step by less than five millimetres over this depth, at half the memory. The filter forgives two steps.
    const depth = new THREE.DepthTexture(size, size, THREE.UnsignedShortType); depth.name = `real-shadow-${name}`; depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = compares ? THREE.LinearFilter : THREE.NearestFilter;
    // The colour side is never written; one byte a texel is the least three allows.
    this.target = new THREE.RenderTarget(size, size, { depthTexture: depth, format: THREE.RedFormat, type: THREE.UnsignedByteType, generateMipmaps: false });
    this.target.texture.name = `real-shadow-${name}-unused`;
    this.camera.layers.set(SHADOW_LAYER); this.camera.coordinateSystem = coordinates;
    this.camera.matrixAutoUpdate = true;
    this.fit(radius, size);
  }

  /** Another reach or another size. A map that gets another size is empty until it is drawn. */
  fit(radius: number, size: number): void {
    if (size !== this.size) { this.size = size; this.target.setSize(size, size); this.drawn = false; }
    this.points.value = size;
    this.radius = radius; const c = this.camera;
    c.left = c.bottom = -radius; c.right = c.top = radius; c.updateProjectionMatrix();
    this.texel.value = (radius * 2) / this.size; this.extent.value = radius; this.dirty = true;
  }

  /** True while the old map still covers what is seen, so that a redraw can wait for an easier frame. */
  canWait(center: THREE.Vector3, light: THREE.Vector3): boolean { return this.drawn && this.late < 45 && this.facing.dot(light) > 0.9998 && this.place.distanceTo(center) < this.radius * 0.26; }

  /** True when the map was drawn for another place or another light. */
  farFrom(center: THREE.Vector3, light: THREE.Vector3, slack: number, turn: number): boolean { return this.facing.dot(light) < Math.cos(turn) || Math.hypot(center.x - this.place.x, center.z - this.place.z) > slack || Math.abs(center.y - this.place.y) > slack; }
  middle(out: THREE.Vector3): THREE.Vector3 { return out.copy(this.place); }

  /** Goes on with the points of another map, which this one is to replace. */
  follow(other: Cascade): void { this.anchor.copy(other.anchor); }

  /**
   * Moves the map in whole points, and in whole steps of the depth, so that edges do not swim. They are counted from the middle of the last
   * map and not from the middle of the world: the sun turns all the time, and a thousand metres out the least turn would shift every
   * edge by some other part of a point. Around the middle of the last map a turn moves next to nothing. Returns true when it has to be redrawn.
   */
  aim(center: THREE.Vector3, light: THREE.Vector3, slack: number, turn: number): boolean {
    const c = this.camera, step = (this.radius * 2) / this.size;
    if (!this.dirty && this.facing.dot(light) > Math.cos(turn) && Math.abs(center.x - this.place.x) < slack && Math.abs(center.y - this.place.y) < slack && Math.abs(center.z - this.place.z) < slack) return false;
    this.place.copy(center); this.facing.copy(light);
    c.position.set(0, 0, 0); c.up.set(0, 1, 0); c.lookAt(-light.x, -light.y, -light.z);
    const e = c.matrix.makeRotationFromQuaternion(c.quaternion).elements, right = new THREE.Vector3(e[0], e[1], e[2]), up = new THREE.Vector3(e[4], e[5], e[6]);
    const a = this.anchor, way = new THREE.Vector3().subVectors(center, a), whole = (axis: THREE.Vector3, one: number): number => Math.round(way.dot(axis) / one) * one;
    a.addScaledVector(right, whole(right, step)).addScaledVector(up, whole(up, step)).addScaledVector(light, whole(light, DEPTH_STEP));
    c.position.copy(a).addScaledVector(light, BACK);
    c.updateMatrixWorld();
    this.matrix.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    this.dirty = false;
    return true;
  }
  dispose(): void { this.target.dispose(); this.target.depthTexture?.dispose(); }
}

/**
 * Metres covered by the map of the land, its points, and pieces of land that go into it in one frame: a `few` where less `room` than this is left. A frame
 * that has just drawn another map and has no such room leaves the land alone, but no more than `waits` times in a row: whoever turns on the spot or digs
 * without a pause would never see it finished.
 */
const LAND = { radius: 132, size: 2048, pieces: 9, few: 3, room: 24, waits: 3 } as const;
/** Metres covered by the wide map. Every metre more adds casters to the busiest frame. */
const FAR_REACH = 32;
/** The near map covers less on a phone: every square of land in it is drawn a second time, and its shadows get sharper. */
export const NEAR_REACH = { desktop: 20, phone: 14 } as const;

/** Metres and points of the two maps in a tier. One without shadows keeps a map of one point, so that it can be raised later. */
export function mapsOf(q: Pick<QualityProfile, "shadowMapSize" | "shadowDistance" | "mobile">): { near: { radius: number; size: number }; far: { radius: number; size: number }; use: boolean } {
  const use = q.shadowMapSize > 0 && q.shadowDistance > 0, size = use ? q.shadowMapSize : 1, reach = use ? q.shadowDistance : 1;
  return { near: { radius: Math.min(q.mobile ? NEAR_REACH.phone : NEAR_REACH.desktop, reach), size }, far: { radius: Math.min(FAR_REACH, reach), size: Math.max(1, size * 0.75) }, use };
}

export class SunShadows {
  readonly scene = new THREE.Scene();
  /** The tier has shadows. */
  enabled = false;
  /** The same for shaders: without shadows, what stands in beyond the last map stands in everywhere. */
  private readonly use = uniform(0);
  /** 1 while a light is strong enough to throw shadows. */
  readonly on = uniform(1);
  draws = 0;
  /** Triangles of the last map that was drawn. */
  triangles = 0;
  private readonly cascades: Cascade[] = [];
  private readonly nearColour: THREE.Texture;
  private readonly view: TerrainView;
  private readonly materials: THREE.NodeMaterial[] = [];
  private readonly movers: THREE.NodeMaterial;
  private readonly center = new THREE.Vector3();
  /** A body was in the near map when it was last drawn. */
  private movingBefore = false;
  /** Frames since the near map was last drawn, and how many bodies wait: thirty pictures a second look alive. */
  /** On one's own the near map can rest between breaths until the
   * viewpoint, pose or held item changes. Feet stay attached when walking. */
  private readonly lastEye = new THREE.Vector3();
  private readonly exposure = new THREE.Vector4();
  private pitch = NaN; private yaw = NaN;
  private carried?: string | null; private otherHand?: string | null;
  private age = 1e9; private readonly every: number;
  private stamp = 0;
  private readonly level = new THREE.Vector3();
  /** Toward the light, for casters that are set back from it. */
  private readonly toward = uniform(new THREE.Vector3(0, 1, 0));
  private farDue = 0;
  /** The map of the land on show and the one that is being drawn. */
  private readonly land: [Cascade, Cascade] | null = null;
  private readonly done = new Set<THREE.Object3D>();
  private building = false; private landStale = 0; private landWaited = 0;
  /** What shaders read of the land's map: its picture, its matrix, and 1 once it holds something. */
  private readonly landMap: N | null = null; private readonly landMatrix = uniform(new THREE.Matrix4()); private readonly landReady = uniform(0);
  /** For pages that show things without life: whatever casts stands in the near map at all times. */
  still = false;
  private asleep = false;
  /** One's own hands have a map of their own, where a graphics card can spare it. They are in none of the others. */
  readonly hands: HandShadow | null;
  readonly lamp: LampShadow | null;

  constructor(private readonly ctx: RenderContext, surface: { coverage(): N }, private readonly soft: boolean, private readonly place: { naturalSolids?: boolean; solid(v: TerrainVertex): N; cut(v: TerrainVertex): N } = { solid: (v) => v.position, cut: (v) => v.position }) {
    const q = ctx.quality, { near, far, use } = mapsOf(q);
    this.enabled = use; this.use.value = use ? 1 : 0; this.every = q.fpsCap > 30 ? 2 : 1;
    const cs = ctx.renderer.coordinateSystem, compares = ctx.renderer.hasCompatibility(THREE.Compatibility.TEXTURE_COMPARE);
    this.cascades.push(new Cascade("near", near.size, near.radius, cs, compares));
    this.nearColour = this.cascades[0].target.texture;
    this.hands = ctx.caps.backend === "webgpu" && !q.mobile ? new HandShadow(ctx) : null;
    this.lamp = use && compares && ctx.caps.backend === "webgpu" && !q.mobile && q.tier === "high" ? new LampShadow() : null;
    if (q.shadowDistance > 30) this.cascades.push(new Cascade("far", far.size, far.radius, cs, compares));
    if (use && !q.mobile && q.tier !== "low" && ctx.caps.backend === "webgpu") {
      this.land = [new Cascade("land-0", LAND.size, LAND.radius, cs, compares), new Cascade("land-1", LAND.size, LAND.radius, cs, compares)];
      const colour = new ShadowColour().copy(this.land[0].target.texture);
      colour.name = "real-shadow-shared";
      for (const c of this.land) c.target.texture = colour;
      if (near.size === LAND.size) this.cascades[0].target.texture = colour;
      this.landMap = texture(this.land[0].target.depthTexture!);
    }
    const v = ctx.terrain.vertex, make = (name: string) => {
      const m = new THREE.NodeMaterial(); m.name = name; m.lights = m.fog = false; m.positionNode = v.position; m.colorNode = vec4(0, 0, 0, 1); m.colorWrite = false;
      this.materials.push(m); return m;
    };
    const solid = make("real-shadow-solid"); solid.positionNode = this.place.solid(v);
    const cut = make("real-shadow-cut"); cut.positionNode = this.place.cut(v).sub(this.toward.mul(v.sway.mul(SWING))); cut.maskNode = surface.coverage(); cut.side = THREE.DoubleSide;
    const movers = this.movers = make("real-shadow-movers"); movers.positionNode = null; (movers as unknown as { isShadowPassMaterial: boolean }).isShadowPassMaterial = true; pushed(movers, BODY_PUSH);
    // Far leaf faces and close foliage have their own casters in the ground pass.
    this.view = ctx.terrain.createView({ scene: this.scene, materials: { opaque: solid, cutout: cut }, castShadow: { opaque: true, cutout: true }, madeOnly: this.place.naturalSolids });
  }

  /** Ground that is drawn as sheets: it brings its own shapes for the maps and says which of them fall into one. */
  sheets: { shadows: THREE.Object3D; changed: boolean; castInto(center: THREE.Vector3, radius: number, light: THREE.Vector3, coarse?: boolean, camera?: THREE.OrthographicCamera): number } | null = null;
  useSheets(s: NonNullable<SunShadows["sheets"]>): void {
    this.sheets = s; this.scene.add(s.shadows);
    // Before anything is compiled: three does not make a new pipeline when only this changes. All pieces of the ground share the one material.
    s.shadows.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m?.name === "real-ground-shadow") pushed(m, GROUND_PUSH); });
  }

  /** Takes over another tier, also one without shadows. A second map that was not built stays away. */
  retune(q: QualityProfile = this.ctx.quality): void {
    const { near, far, use } = mapsOf(q);
    this.enabled = use; this.use.value = use ? 1 : 0; this.hands?.retune(q); if (q.tier !== "high") this.lamp?.sleep();
    const first = this.cascades[0];
    if (this.land && near.size !== first.size) {
      this.sleep();
      first.target.texture = this.nearColour;
      this.nearColour.image = { width: 1, height: 1, depth: 1 };
    }
    [near, far].forEach((m, i) => {
      const c = this.cascades[i];
      if (!c) return;
      c.fit(m.radius, m.size);
      if (this.asleep) c.target.setSize(1, 1);
    });
    if (this.land && near.size === LAND.size) first.target.texture = this.land[0].target.texture;
  }
  /** Gives the maps back while another style is on screen. */
  sleep(): void { this.asleep = true; this.building = false; this.landReady.value = 0; this.hands?.sleep(); this.lamp?.sleep(); for (const c of [...this.cascades, ...(this.land ?? [])]) { c.target.setSize(1, 1); c.drawn = false; } }

  /** Something solid changed. */
  invalidate(): void { for (const c of this.cascades) c.dirty = true; }

  /** The near map follows edits at once. The far map waits a few frames, so streaming stays cheap.
   * Read the world stamp directly. The sun view has no ordinary mesh for a region of bare stone. */
  watchTerrain(): void {
    const stamp = this.ctx.terrain.stamp;
    if (stamp !== this.stamp || this.sheets?.changed) { this.stamp = stamp; if (this.sheets) this.sheets.changed = false; this.cascades[0].dirty = true; this.landStale++; this.farDue = Math.max(this.farDue, 1); }
    if (this.farDue > 0 && ++this.farDue > 6) { this.farDue = 0; if (this.cascades[1]) this.cascades[1].dirty = true; }
  }

  /**
   * Under a low sun a map sees a long strip of land, most of it far along the light. Leaves out there and the
   * ground behind it shade nothing that can be made out through that much air.
   */
  private thin(center: THREE.Vector3, light: THREE.Vector3): void {
    this.scene.traverseVisible((o) => {
      if (!(o as THREE.Mesh).isMesh) return;
      const half = REGION_SIZE / 2;
      const along = (o.position.x + half - center.x) * light.x + (o.position.z + half - center.z) * light.z;
      if (along < -58 || (along > 58 && o.name === "terrain-cutout")) o.visible = false;
    });
  }

  /** Shifts a map ahead of the player: ground behind the back needs little of it. */
  private ahead(i: number, out: THREE.Vector3): THREE.Vector3 {
    this.ctx.camera.getWorldDirection(out); out.y *= 0.4;
    return out.multiplyScalar(this.cascades[i].radius * (i === 0 ? 0.55 : 0.45)).add(this.ctx.camera.position);
  }

  /** `room`: draws left in this frame before it gets too full. */
  update(light: THREE.Vector3, strength: number, objects: THREE.Scene, frame: FrameView, room: number, lights: readonly (Lamp | null)[] = []): void {
    this.draws = 0; this.on.value = strength > 0.002 ? 1 : 0; this.toward.value.copy(light);
    if (this.asleep) { this.asleep = false; for (const c of [...this.cascades, ...(this.land ?? [])]) { c.target.setSize(c.size, c.size); c.dirty = true; } }
    if (this.hands) room -= this.hands.update(light, strength, frame);
    if (this.lamp) room -= this.lamp.draw(this.ctx, objects, this.movers, frame, lights, room);
    if (strength <= 0.002 || !this.enabled) {
      // No light to draw them by, or a tier without shadows, but the shaders keep the maps bound, and a resized one must be written before it exists.
      for (const c of [...this.cascades, ...(this.land ?? [])]) if (!c.drawn) { this.ctx.renderer.setRenderTarget(c.target); this.ctx.renderer.clear(); c.drawn = c.dirty = true; }
      return;
    }
    const { renderer, camera } = this.ctx, ahead = this.center, fresh = this.cascades.every((c) => c.drawn);
    const company = this.still || bodiesCast(frame, this.ahead(0, ahead), this.cascades[0].radius, light, this.ctx.quality.shadowDistance);
    const self = company ? NaN : ownBody(frame), eye = frame.camera;
    // The local avatar in Real is hidden only from the eye. It casts a
    // shadow when standing alone outside, just as it does in a crowd.
    const alone = Number.isFinite(self) && this.ctx.lightAt(eye.x, eye.y, eye.z, this.exposure).x > 0;
    const moving = company || alone;
    const player = alone ? frame.actors.find((a) => a.id === self) : null;
    const idle = player?.action === "idle" && this.lastEye.distanceToSquared(eye) < 1e-6 && eye.pitch === this.pitch && eye.yaw === this.yaw && frame.held === this.carried && player.offhand === this.otherHand;
    // A frame with a stand-in only exists to build what bodies need. The picture after it takes its shadow away again.
    const standIn = frame.actors[0]?.id === -1;
    if ((moving || this.movingBefore) && ++this.age >= this.every * (idle ? 5 : 1) || standIn) this.cascades[0].dirty = true;
    // The wide map first. In a frame that draws it, the near one waits for the next: both at once would be a spike.
    for (let i = this.cascades.length - 1; i >= 0; i--) {
      const c = this.cascades[i];
      if (this.draws && fresh) break;
      this.ahead(i, ahead);
      if (i > 0 && c.cost * 1.08 > room && c.canWait(ahead, light)) { c.late++; continue; }
      if (!c.aim(ahead, light, i === 0 ? 0.6 : 3, i === 0 ? 0.0009 : 0.002)) continue;
      c.drawn = true; c.late = 0;
      this.draws++;
      const before = renderer.info.render.drawCalls, tris = renderer.info.render.triangles;
      // What stands too far up the light is left out, counted from the player and not from a middle that swings with the view:
      // the whole shadow of a tall tree would come and go while the player only turned.
      const along = this.level.subVectors(camera.position, ahead).dot(light), level = this.level.copy(ahead).addScaledVector(light, along);
      this.view.cull(camera, { center: level, radius: c.radius * 1.05, direction: light, castersOnly: true });
      this.sheets?.castInto(level, c.radius * 1.05, light, false, i === 0 ? c.camera : undefined); this.thin(level, light);
      renderer.setRenderTarget(c.target); renderer.autoClear = true;
      renderer.render(this.scene, c.camera);
      // One more picture follows the last body out, or its shadow would stay behind.
      if (i === 0) {
        this.movingBefore = moving; this.age = 0;
        // Compare against the last picture actually drawn. A single step
        // on the frame that drew the far map must be seen on the next one.
        if (alone) {
          this.lastEye.copy(eye); this.pitch = eye.pitch; this.yaw = eye.yaw;
          this.carried = frame.held; this.otherHand = player?.offhand;
        } else this.pitch = NaN;
      }
      if (i === 0 && moving) {
        const plain = objects.overrideMaterial; objects.overrideMaterial = this.movers; renderer.autoClear = false;
        renderer.render(objects, c.camera);
        objects.overrideMaterial = plain; renderer.autoClear = true;
      }
      c.cost = renderer.info.render.drawCalls - before; this.triangles = renderer.info.render.triangles - tris;
      room -= c.cost;
    }
    if (standIn) this.cascades[0].dirty = true;
    if (this.land) this.drawLand(light, room);
  }

  /** A few more pieces of the land into the spare map. `room`: draws that the maps before it have left. */
  private drawLand(light: THREE.Vector3, room: number): void {
    const { renderer, camera } = this.ctx, [shown, spare] = this.land!, first = !shown.drawn;
    if (!spare.drawn) { renderer.setRenderTarget(spare.target); renderer.clear(); spare.drawn = true; }
    if (first) { renderer.setRenderTarget(shown.target); renderer.clear(); shown.drawn = true; }
    // Ahead of the eye, for behind it nobody sees anything.
    camera.getWorldDirection(this.center); this.center.y = 0; this.center.normalize().multiplyScalar(LAND.radius * 0.5).add(camera.position);
    // New land and dug ground wait until a map is through; the sun and the walker are followed in steps.
    if (!this.building && this.landReady.value && this.landStale === 0 && !shown.farFrom(this.center, light, 24, 0.006)) return;
    if (this.landReady.value && this.draws && room < LAND.room && this.landWaited < LAND.waits) { this.landWaited++; return; }
    this.landWaited = 0;
    if (!this.building) {
      spare.dirty = true; spare.follow(shown); spare.aim(this.center, light, 0, 0); this.done.clear(); this.building = true; this.landStale = 0;
      renderer.setRenderTarget(spare.target); renderer.autoClear = true; renderer.clear();
    }
    // While nothing is on show yet the whole land is drawn at once; a new place may take one long frame.
    let left = first || !this.landReady.value ? 1e9 : room < LAND.room ? LAND.few : LAND.pieces;
    // Counted from the player along the light, as with the near maps.
    spare.middle(this.level); this.level.addScaledVector(light, this.center.subVectors(camera.position, this.level).dot(light));
    this.view.cull(camera, { center: this.level, radius: LAND.radius * 1.02, direction: light, castersOnly: true }); this.sheets?.castInto(this.level, LAND.radius * 1.02, light, true);
    let more = false;
    this.scene.traverseVisible((o) => { if (!(o as THREE.Mesh).isMesh) return; if (this.done.has(o)) o.visible = false; else if (left > 0) { left--; this.done.add(o); } else { more = true; o.visible = false; } });
    renderer.setRenderTarget(spare.target); renderer.autoClear = false; renderer.render(this.scene, spare.camera); renderer.autoClear = true;
    if (more) return;
    this.building = false; this.land!.reverse();
    this.landMap!.value = spare.target.depthTexture; this.landMatrix.value.copy(spare.matrix.value); this.landReady.value = 1;
  }

  warmParts(): { objects: THREE.Object3D[]; scene: THREE.Scene; target: THREE.RenderTarget; camera: THREE.Camera; movers: THREE.Material } {
    return { objects: this.view.warmObjects(), scene: this.scene, target: this.cascades[0].target, camera: this.cascades[0].camera, movers: this.movers };
  }

  /**
   * Share of direct light that reaches a point: 0 in shadow, 1 lit. `face`: the way the surface looks, without its fine relief. `far` is used
   * beyond the last map. `loose`: a step toward the light for leaves. It is taken in full before the map of the land is asked, for
   * boughs stand inside the leaf cubes drawn there and would shade themselves. Close by a hand's width of it is enough.
   */
  readonly visible = (world: N, face: N, noise: N, far: N, loose: N | null = null): N => {
    const [near, wide] = this.cascades, halves = this.ctx.caps.backend !== "webgpu";
    // Edges are never harder than the points of a map are wide, or their steps would show.
    const least = this.soft ? 1.25 : 1.8;
    return Fn(() => {
      const seen = float(far).toVar(), at = vec3(world).toVar(), way = vec3(face).toVar(), use = this.use.greaterThan(0.5);
      // Where no pictures are averaged nothing turns: every pixel would keep its own turn, and the soft edge would be a band of dots.
      const turn = turnOf(this.ctx.quality.post ? noise.mul(Math.PI * 2) : float(0.4));
      // Leaves lie every way in what `face` says, so there is no plane to follow. Blades and the foot of plants look straight up: they are lit as the ground they stand on.
      const hung = smoothstep(1, 0.97, way.y).toVar(), plane = loose ? clamp(length(loose), 0, 1).mul(hung).oneMinus().toVar() : null, close = loose ? at.add(loose.mul(hung.mul(0.08))).toVar() : at;
      const edge = (p: N): N => max(p.x.sub(0.5).abs(), p.y.sub(0.5).abs()).mul(2);
      const ask = (c: Cascade, s: ReturnType<typeof seat>, taps: number): N => shade(this.asked(c), s, turn, taps, least, this.soft);
      // The land behind both maps: one soft look, a few hand's widths wide.
      const beyond = (): N => {
        if (!this.landMap) return far;
        const out = float(far).toVar(), from = loose ? at.add(loose.mul(step(way.y, 0.99999))) : at, map = this.askedLand(), s = seat(map, from, way, plane, false), dl = edge(s.at).toVar();
        If(dl.lessThan(0.99).and(this.landReady.greaterThan(0.5)), () => { out.assign(mix(shade(map, s, turn, 4, 1.5, false), far, smoothstep(0.9, 0.99, dl))); });
        return out;
      };
      const a = seat(this.asked(near), close, way, plane, halves), da = edge(a.at).toVar();
      if (!wide) {
        If(use.and(da.lessThan(0.96)), () => { seen.assign(ask(near, a, NEAR_TAPS)); });
        // A phone has this map alone. The shadow of a tall tree that is cut off at its end would be a dark bar on the meadow, so all of them pale toward it.
        seen.assign(mix(seen, float(far), smoothstep(0.55, 0.92, da)));
      } else If(use, () => {
        // One map fades into the next over some metres. A hard end, however well strewn, walks along the ground with the player.
        const fade = smoothstep(0.88, 0.97, da).toVar();
        If(fade.greaterThan(0), () => {
          const b = seat(this.asked(wide), close, way, plane, halves), db = edge(b.at).toVar();
          If(db.lessThan(0.97), () => { seen.assign(ask(wide, b, WIDE_TAPS)); });
          If(db.greaterThan(0.68), () => { seen.assign(mix(seen, beyond(), smoothstep(0.68, 0.96, db))); });
        });
        If(fade.lessThan(1), () => { seen.assign(mix(ask(near, a, NEAR_TAPS), seen, fade)); });
      });
      return mix(float(1), seen, this.on);
    })();
  };
  private asked(c: Cascade): SunMap {
    const map = c.target.depthTexture!;
    return { matrix: c.matrix, extent: c.extent, points: c.points, texel: c.texel, held: (p) => textureLoad(map, p).x, lit: (at, depth) => texture(map, at).compare(depth) };
  }
  /** Far ground is drawn and cast with nets of different fineness, which lie up to a hand's width apart. */
  private askedLand(): SunMap {
    const map = this.landMap!;
    return { matrix: this.landMatrix, extent: float(LAND.radius), points: float(LAND.size), texel: float((LAND.radius * 2) / LAND.size), play: 0.15, thin: 0.9, held: (p) => map.load(p).x, lit: (at, depth) => map.sample(at).compare(depth) };
  }

  /** One hard test, for mist: cheap enough for many points along a ray. */
  quick(world: N, far: N): N {
    if (this.ctx.caps.backend !== "webgpu") return far;
    const out = float(far).toVar();
    if (this.landMap) {
      const p = this.landMatrix.mul(vec4(world, 1)).xyz.toVar(), at = vec2(p.x.mul(0.5).add(0.5), p.y.mul(-0.5).add(0.5));
      If(max(p.x.abs(), p.y.abs()).lessThan(0.98).and(this.landReady.greaterThan(0.5)), () => { out.assign(select(this.landMap!.load(ivec2(at.mul(LAND.size))).x.lessThan(p.z.sub(0.0004)), float(0), float(1))); });
    }
    for (const c of [...this.cascades].reverse()) {
      const p = c.matrix.mul(vec4(world, 1)).xyz.toVar(), at = vec2(p.x.mul(0.5).add(0.5), p.y.mul(-0.5).add(0.5)).toVar(), z: N = textureLoad(c.target.depthTexture!, ivec2(at.mul(c.points))).x;
      out.assign(select(max(p.x.abs(), p.y.abs()).lessThan(0.98).and(this.use.greaterThan(0.5)), select(z.lessThan(p.z.sub(0.0002)), float(0), float(1)), out));
    }
    return mix(float(1), out, this.on);
  }

  /** Depth, plus the byte a texel of colour that is never written. */
  get bytes(): number {
    const colours = new Set<THREE.Texture>();
    let sum = (this.hands?.bytes ?? 0) + (this.lamp?.bytes ?? 0);
    for (const c of [...this.cascades, ...(this.land ?? [])]) {
      sum += c.size * c.size * (colours.has(c.target.texture) ? 2 : 3);
      colours.add(c.target.texture);
    }
    return sum;
  }
  dispose(): void { this.hands?.dispose(); this.lamp?.dispose(); for (const c of [...this.cascades, ...(this.land ?? [])]) c.dispose(); for (const m of this.materials) m.dispose(); this.view.dispose(); }
}
