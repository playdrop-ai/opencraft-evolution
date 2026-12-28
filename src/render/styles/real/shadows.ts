/**
 * Sun shadow maps around the camera. Two follow it closely; each is redrawn only when its view moved by a texel step, the
 * sun turned, the ground changed or something that moves can throw its shadow into it. A third holds the whole land in
 * view, coarser: it is drawn a few pieces a frame into a spare map, which takes the place of the old one when it is full.
 */
import * as THREE from "three/webgpu";
import type { FrameView } from "../../../contract";
import { SHADOW_LAYER, type QualityProfile, type RenderContext, type TerrainVertex, type TerrainView } from "../../types";
import { bodiesCast } from "../../core/shadow-beat";
import { REGION_SIZE } from "../../core/terrain";
import { Fn, If, cos, float, ivec2, max, min, mix, select, sin, smoothstep, texture, textureLoad, uniform, vec2, vec3, vec4, type N } from "./tsl";

/** Metres from the light's near plane to the middle of a map. Taller than any cliff, so nothing is cut off. */
const BACK = 150, DEPTH = 300;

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
  dirty = true;
  /** Holds a picture. */
  drawn = false;
  /** Draws it took last time, and frames it has been put off since. */
  cost = 0;
  late = 0;

  /** `compares`: the GPU compares depths while filtering. three turns that off on Android, where a filtered read is then not allowed. */
  constructor(readonly name: string, public size: number, public radius: number, coordinates: THREE.CoordinateSystem, compares: boolean) {
    // Sixteen bits step by a few millimetres over this depth, far less than the bias, at half the memory.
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

  /** Moves the map in whole texels so that edges do not swim. Returns true when it has to be redrawn. */
  aim(center: THREE.Vector3, light: THREE.Vector3, slack: number, turn: number): boolean {
    const c = this.camera, step = (this.radius * 2) / this.size;
    if (!this.dirty && this.facing.dot(light) > Math.cos(turn) && Math.abs(center.x - this.place.x) < slack && Math.abs(center.y - this.place.y) < slack && Math.abs(center.z - this.place.z) < slack) return false;
    this.place.copy(center); this.facing.copy(light);
    c.position.set(0, 0, 0); c.up.set(0, 1, 0); c.lookAt(-light.x, -light.y, -light.z);
    const e = c.matrix.makeRotationFromQuaternion(c.quaternion).elements, right = new THREE.Vector3(e[0], e[1], e[2]), up = new THREE.Vector3(e[4], e[5], e[6]);
    const x = Math.round(center.dot(right) / step) * step, y = Math.round(center.dot(up) / step) * step, z = Math.round(center.dot(light)) + BACK;
    c.position.set(0, 0, 0).addScaledVector(right, x).addScaledVector(up, y).addScaledVector(light, z);
    c.updateMatrixWorld();
    this.matrix.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    this.dirty = false;
    return true;
  }
  dispose(): void { this.target.dispose(); this.target.depthTexture?.dispose(); }
}

/** Metres covered by the map of the land, its points, and pieces of land that go into it in one frame. */
const LAND = { radius: 132, size: 2048, pieces: 9 } as const;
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
  private readonly view: TerrainView;
  private readonly materials: THREE.NodeMaterial[] = [];
  private readonly movers: THREE.NodeMaterial;
  private readonly center = new THREE.Vector3();
  /** A body was in the near map when it was last drawn. */
  private movingBefore = false;
  /** Frames since the near map was last drawn, and how many bodies wait: thirty pictures a second look alive. */
  private age = 1e9; private readonly every: number;
  private stamp = 0;
  private readonly known = new WeakMap<THREE.Object3D, number>();
  /** Told about every square of ground whose mesh is new. */
  rebuilt: ((x: number, z: number, size: number) => void) | null = null;
  private readonly level = new THREE.Vector3();
  private farDue = 0;
  /** The map of the land on show and the one that is being drawn. */
  private readonly land: [Cascade, Cascade] | null = null;
  private readonly done = new Set<THREE.Object3D>();
  private building = false; private landStale = 0;
  /** What shaders read of the land's map: its picture, its matrix, and 1 once it holds something. */
  private readonly landMap: N | null = null; private readonly landMatrix = uniform(new THREE.Matrix4()); private readonly landReady = uniform(0);
  /** For pages that show things without life: whatever casts stands in the near map at all times. */
  still = false;
  private asleep = false;

  constructor(private readonly ctx: RenderContext, surface: { coverage(): N }, private readonly soft: boolean, private readonly place: { solid(v: TerrainVertex): N; cut(v: TerrainVertex): N; /** Leaves holes in what stands in for leaves. */ torn?(coverage: N): N } = { solid: (v) => v.position, cut: (v) => v.position }) {
    const q = ctx.quality, { near, far, use } = mapsOf(q);
    this.enabled = use; this.use.value = use ? 1 : 0; this.every = q.fpsCap > 30 ? 2 : 1;
    const cs = ctx.renderer.coordinateSystem, compares = ctx.renderer.hasCompatibility(THREE.Compatibility.TEXTURE_COMPARE);
    this.cascades.push(new Cascade("near", near.size, near.radius, cs, compares));
    if (q.shadowDistance > 30) this.cascades.push(new Cascade("far", far.size, far.radius, cs, compares));
    if (use && !q.mobile && q.tier !== "low" && ctx.caps.backend === "webgpu") {
      this.land = [new Cascade("land-0", LAND.size, LAND.radius, cs, compares), new Cascade("land-1", LAND.size, LAND.radius, cs, compares)];
      this.landMap = texture(this.land[0].target.depthTexture!);
    }
    const v = ctx.terrain.vertex, make = (name: string) => {
      const m = new THREE.NodeMaterial(); m.name = name; m.lights = m.fog = false; m.positionNode = v.position; m.colorNode = vec4(0, 0, 0, 1); m.colorWrite = false;
      this.materials.push(m); return m;
    };
    const solid = make("real-shadow-solid"); solid.positionNode = this.place.solid(v);
    const cut = make("real-shadow-cut"); cut.positionNode = this.place.cut(v); cut.maskNode = this.place.torn?.(surface.coverage()) ?? surface.coverage(); cut.side = THREE.DoubleSide;
    const movers = this.movers = make("real-shadow-movers"); movers.positionNode = null; (movers as unknown as { isShadowPassMaterial: boolean }).isShadowPassMaterial = true;
    this.view = ctx.terrain.createView({ scene: this.scene, materials: { opaque: solid, cutout: cut }, castShadow: { opaque: true, cutout: true } });
  }

  /** Ground that is drawn as sheets: it brings its own shapes for the maps and says which of them fall into one. */
  sheets: { shadows: THREE.Object3D; changed: boolean; castInto(center: THREE.Vector3, radius: number, light: THREE.Vector3, coarse?: boolean): number } | null = null;
  useSheets(s: NonNullable<SunShadows["sheets"]>): void { this.sheets = s; this.scene.add(s.shadows); }

  /** Takes over another tier, also one without shadows. A second map that was not built stays away. */
  retune(q: QualityProfile = this.ctx.quality): void {
    const { near, far, use } = mapsOf(q);
    this.enabled = use; this.use.value = use ? 1 : 0;
    [near, far].forEach((m, i) => {
      const c = this.cascades[i];
      if (!c) return;
      c.fit(m.radius, m.size);
      if (this.asleep) c.target.setSize(1, 1);
    });
  }
  /** Gives the maps back while another style is on screen. */
  sleep(): void { this.asleep = true; this.building = false; this.landReady.value = 0; for (const c of [...this.cascades, ...(this.land ?? [])]) { c.target.setSize(1, 1); c.drawn = false; } }

  /** Something solid changed. */
  invalidate(): void { for (const c of this.cascades) c.dirty = true; }

  /**
   * Nothing tells a style that a region arrived or a block was dug, but core then swaps the region's geometry. A sum over
   * the ids notices that. The near map follows at once; the far one waits a few frames, so streaming stays cheap.
   * Call it once a frame, before the light that bounces and before the maps.
   */
  watchTerrain(): void {
    let stamp = 0;
    this.scene.traverse((o) => {
      const g = (o as THREE.Mesh).geometry;
      if (!g || o.userData.sheet) return;
      stamp = (stamp * 31 + g.id) | 0;
      if (this.known.get(o) !== g.id) { this.known.set(o, g.id); this.rebuilt?.(o.position.x, o.position.z, REGION_SIZE); }
    });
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
  update(light: THREE.Vector3, strength: number, objects: THREE.Scene, frame: FrameView, room: number): void {
    this.draws = 0; this.on.value = strength > 0.002 ? 1 : 0;
    if (this.asleep) { this.asleep = false; for (const c of [...this.cascades, ...(this.land ?? [])]) { c.target.setSize(c.size, c.size); c.dirty = true; } }
    if (strength <= 0.002 || !this.enabled) {
      // No light to draw them by, or a tier without shadows, but the shaders keep the maps bound, and a resized one must be written before it exists.
      for (const c of [...this.cascades, ...(this.land ?? [])]) if (!c.drawn) { this.ctx.renderer.setRenderTarget(c.target); this.ctx.renderer.clear(); c.drawn = c.dirty = true; }
      return;
    }
    const { renderer, camera } = this.ctx, ahead = this.center, fresh = this.cascades.every((c) => c.drawn);
    // Only a body whose shadow can fall into the near map keeps it busy; the player's own is hidden and throws none.
    const moving = this.still || bodiesCast(frame, this.ahead(0, ahead), this.cascades[0].radius, light, this.ctx.quality.shadowDistance);
    // A frame with a stand-in only exists to build what bodies need. The picture after it takes its shadow away again.
    const standIn = frame.actors[0]?.id === -1;
    if ((moving || this.movingBefore) && ++this.age >= this.every || standIn) this.cascades[0].dirty = true;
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
      this.sheets?.castInto(level, c.radius * 1.05, light); this.thin(level, light);
      renderer.setRenderTarget(c.target); renderer.autoClear = true;
      renderer.render(this.scene, c.camera);
      // One more picture follows the last body out, or its shadow would stay behind.
      if (i === 0) { this.movingBefore = moving; this.age = 0; }
      if (i === 0 && moving) {
        const plain = objects.overrideMaterial; objects.overrideMaterial = this.movers; renderer.autoClear = false;
        renderer.render(objects, c.camera);
        objects.overrideMaterial = plain; renderer.autoClear = true;
      }
      c.cost = renderer.info.render.drawCalls - before; this.triangles = renderer.info.render.triangles - tris;
    }
    if (standIn) this.cascades[0].dirty = true;
    if (this.land) this.drawLand(light, room);
  }

  /** A few more pieces of the land into the spare map. */
  private drawLand(light: THREE.Vector3, room: number): void {
    const { renderer, camera } = this.ctx, [shown, spare] = this.land!, first = !shown.drawn;
    if (!spare.drawn) { renderer.setRenderTarget(spare.target); renderer.clear(); spare.drawn = true; }
    if (first) { renderer.setRenderTarget(shown.target); renderer.clear(); shown.drawn = true; }
    // Ahead of the eye, for behind it nobody sees anything.
    camera.getWorldDirection(this.center); this.center.y = 0; this.center.normalize().multiplyScalar(LAND.radius * 0.5).add(camera.position);
    if (!this.building) {
      // New land and dug ground wait until a map is through; the sun and the walker are followed in steps.
      if (this.landReady.value && this.landStale === 0 && !shown.farFrom(this.center, light, 24, 0.006)) return;
      spare.dirty = true; spare.aim(this.center, light, 0, 0); this.done.clear(); this.building = true; this.landStale = 0;
      renderer.setRenderTarget(spare.target); renderer.autoClear = true; renderer.clear();
    }
    // While nothing is on show yet the whole land is drawn at once; a new place may take one long frame.
    let left = first || !this.landReady.value ? 1e9 : room < 24 ? 3 : LAND.pieces;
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
   * Share of direct light that reaches a point: 0 in shadow, 1 lit. `far` is used beyond the last map. `loose`: a step that is
   * taken before the map of the land is asked, for boughs that stand inside the leaf cubes drawn there: they would shade themselves.
   */
  readonly visible = (world: N, face: N, noise: N, far: N, loose: N | null = null): N => {
    const [near, wide] = this.cascades;
    return Fn(() => {
      const seen = float(far).toVar();
      const coords = (c: Cascade, spread: number): N => {
        const p = c.matrix.mul(vec4(world.add(face.mul(c.texel.mul(spread))), 1)).xyz;
        return vec3(p.x.mul(0.5).add(0.5), p.y.mul(-0.5).add(0.5), this.ctx.caps.backend === "webgpu" ? p.z : p.z.mul(0.5).add(0.5));
      };
      const edge = (p: N): N => max(p.x.sub(0.5).abs(), p.y.sub(0.5).abs()).mul(2);
      // The land behind both maps: one soft look, a few hand's widths wide.
      const beyond = (): N => {
        if (!this.landMap) return far;
        const p = this.landMatrix.mul(vec4(world.add(face.mul(0.22)).add(loose ?? vec3(0)), 1)).xyz.toVar(), at = vec3(p.x.mul(0.5).add(0.5), p.y.mul(-0.5).add(0.5), p.z).toVar(), dl = edge(at).toVar(), out = float(far).toVar();
        If(dl.lessThan(0.99).and(this.landReady.greaterThan(0.5)), () => {
          const sum = float(0).toVar(), spin = this.ctx.quality.post ? noise.mul(Math.PI * 2) : float(0.4), turn = vec2(cos(spin), sin(spin)).toVar();
          for (let i = 0; i < 4; i++) { const [x, y] = seedOf(i, 4); sum.addAssign(this.landMap!.sample(at.xy.add(vec2(turn.x.mul(x).sub(turn.y.mul(y)), turn.y.mul(x).add(turn.x.mul(y))).mul(1.5 / LAND.size))).compare(at.z.sub(0.0004))); }
          out.assign(mix(sum.mul(0.25), far, smoothstep(0.9, 0.99, dl)));
        });
        return out;
      };
      const a = coords(near, 1.6).toVar(), da = edge(a).toVar(), taken = float(0).toVar();
      If(this.use.greaterThan(0.5).and(da.lessThan(wide ? noise.mul(0.08).add(0.9) : 0.96)), () => { seen.assign(this.tap(near, a, noise, NEAR_TAPS)); taken.assign(1); });
      // A phone has this map alone. The shadow of a tall tree that is cut off at its end would be a dark bar on the meadow, so all of them pale toward it.
      if (!wide) seen.assign(mix(seen, float(far), smoothstep(0.55, 0.92, da)));
      if (wide) {
        If(this.use.greaterThan(0.5).and(taken.lessThan(0.5)), () => {
          const b = coords(wide, 1.5).toVar(), db = edge(b).toVar();
          // One map fades into the next over some metres. A hard end, however well strewn, walks along the ground with the player.
          If(db.lessThan(0.97), () => { seen.assign(this.tap(wide, b, noise, WIDE_TAPS)); });
          If(db.greaterThan(0.68), () => { seen.assign(mix(seen, beyond(), smoothstep(0.68, 0.96, db))); });
        });
      }
      return mix(float(1), seen, this.on);
    })();
  };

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

  /**
   * Share of the light at one point of a map. The places asked lie on a fixed sunflower that only turns from pixel to
   * pixel: were their distances to change as well, the soft edge would break up into a hatching that steadying never
   * quite removes. What throws the shadow is looked for without any turning, for the same reason. Where that finds nothing
   * there is no shadow, and where it finds something everywhere four places tell whether the others are needed.
   * Where no pictures are averaged the sunflower does not turn at all: every pixel would keep its own turn, and the soft edge would be a band of dots.
   */
  private tap(c: Cascade, p: N, noise: N, taps: number): N {
    const map = c.target.depthTexture!, bias = 0.00016, spin = this.ctx.quality.post ? noise.mul(Math.PI * 2).toVar() : float(0.4), turn = vec2(cos(spin), sin(spin)).toVar(), metre = float(0.5).div(c.extent);
    const ring = (i: number, count: number): N => { const [x, y] = seedOf(i, count); return vec2(turn.x.mul(x).sub(turn.y.mul(y)), turn.y.mul(x).add(turn.x.mul(y))); };
    const radius = c.texel.mul(1.8).toVar(), lit = float(0).toVar(), open = float(0).toVar(), partly = float(0).toVar(), clear = float(0).toVar();
    if (this.soft) {
      // Shadows grow softer with the distance to whatever throws them.
      const blockers = float(0).toVar(), sum = float(0).toVar(), reach = metre.mul(0.13);
      for (let i = 0; i < BLOCKERS; i++) {
        const at = p.xy.add(vec2(...seedOf(i, BLOCKERS)).mul(reach)).mul(c.points), z: N = textureLoad(map, ivec2(at)).x;
        const hit = select(z.lessThan(p.z.sub(bias * 3)), float(1), float(0)); blockers.addAssign(hit); sum.addAssign(z.mul(hit));
      }
      const gap = p.z.sub(sum.div(max(blockers, 1))).mul(DEPTH);
      radius.assign(mix(radius, clampTo(gap.mul(0.0065), c.texel.mul(1.5), float(0.13)), min(blockers, 1)));
      clear.assign(select(blockers.lessThan(0.5), float(1), float(0))); partly.assign(select(blockers.lessThan(BLOCKERS - 0.5), float(1), float(0)));
    }
    const ask = (i: number): N => texture(map, p.xy.add(ring(i, taps).mul(radius).mul(metre))).compare(p.z.sub(bias));
    const first = Math.min(4, taps);
    If(clear.greaterThan(0.5), () => { open.assign(1); }).Else(() => {
      for (let i = taps - first; i < taps; i++) lit.addAssign(ask(i));
      open.assign(lit.div(first));
      If(partly.greaterThan(0.5).or(open.greaterThan(0.001).and(open.lessThan(0.999))), () => { for (let i = 0; i < taps - first; i++) lit.addAssign(ask(i)); open.assign(lit.div(taps)); });
    });
    return open;
  }

  /** Depth, plus the byte a texel of colour that is never written. */
  get bytes(): number { return [...this.cascades, ...(this.land ?? [])].reduce((sum, c) => sum + c.size * c.size * 3, 0); }
  dispose(): void { for (const c of [...this.cascades, ...(this.land ?? [])]) c.dispose(); for (const m of this.materials) m.dispose(); this.view.dispose(); }
}
/** Places asked for what throws a shadow, and for the light itself in the near and in the wide map. */
const BLOCKERS = 9, NEAR_TAPS = 16, WIDE_TAPS = 9;
/** A place of a sunflower with `count` seeds: spread evenly over the disc, the last ones at its rim. */
export const seedOf = (i: number, count: number): readonly [number, number] => { const r = Math.sqrt((i + 0.5) / count), a = i * 2.39996323; return [Math.cos(a) * r, Math.sin(a) * r]; };
const clampTo = (x: N, a: N, b: N): N => min(max(x, a), b);
