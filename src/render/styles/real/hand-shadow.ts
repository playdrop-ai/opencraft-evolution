/**
 * The shadow that one's own hands and what they hold throw on each other. A point of the sun's own maps is as large as a finger here, so
 * there is a small map for this alone, laid closely around what shows of them. Nothing else is drawn into it and nothing else asks it.
 *
 * It lives in the axes of the eye. The same corner then has the same numbers in the map and in the picture, and a surface can be told from
 * what lies a fraction of a millimetre before it.
 */
import * as THREE from "three/webgpu";
import type { FrameView } from "../../../contract";
import type { QualityProfile, RenderContext } from "../../types";
import { distinctDrawables } from "../../core/warmup";
import { cell } from "./cell";
import { If, Loop, bool, clamp, cross, dFdx, dFdy, dot, exp, float, floor, frontFacing, int, ivec2, max, min, mix, normalize, positionLocal, positionView, select, sqrt, textureLoad, uniform, vec2, vec3, vec4, type N } from "./tsl";

/**
 * Goes through the pieces of a posed mesh: corners around each of them, x, y and z in the world, and how far wind may blow it from there.
 * False while they are still being looked for.
 */
export type Pieces = (each: (corners: readonly number[], sway: number) => void) => boolean;

// A 768² map on High gives the fingers 20% more samples along each axis.
// Widen the closest filter to match, keeping the same penumbra and tap count.
const ACROSS = 6, HARD = 2.4, SOFT = ACROSS / 2;
/** Points around the hands that stay empty, so that a look over the edge finds light. */
const BORDER = ACROSS / 2 + 1;
/** Radius of the soft edge for each metre between a thing and its shadow, as in the maps of the land. */
const SPREAD = 0.0065;
/**
 * Metres that something has to lie before a surface to shade it: always, as much again as a flat facet lies under the round shape it
 * stands for, seen along the light, and for each step that a facet leans past the edge of the light, where the round shape is still lit.
 */
const SLACK = { least: 0.00006, round: 0.00008, past: 0.008 } as const;
/** What a metre between the eye and the middle of the world adds: the last digits of its numbers. Far out the finest contacts open a little. */
const DIGITS = 4.6e-7;
/** Metres of flesh or wood, as small as they are drawn, that let a third of the light through. */
const FLESH = 0.0025;
/** Metres of a point at the least, and steps in which it doubles: a map that breathes with the hand would let every edge crawl. */
const FINEST = 0.0002, STEPS = 8;
/** What the picture may show beyond the edges of the camera: it is shifted by parts of a pixel from frame to frame. */
const WIDER = 1.03;

/** Points along one side. A tier without soft pictures goes without, and so does a phone. */
export const handPoints = (q: Pick<QualityProfile, "tier" | "mobile" | "shadowMapSize">): number => (q.mobile || q.tier === "low" ? 1 : Math.max(1, Math.ceil(q.shadowMapSize * (q.tier === "high" ? 3 / 8 : 1 / 4))));

/** True when it and all it hangs on may be seen. A layer that is still being built hides its root, and nothing of it may be drawn. */
const shows = (o: THREE.Object3D | null): boolean => { for (; o; o = o.parent) if (!o.visible) return false; return true; };

interface Caster { mesh: THREE.Mesh; pieces: Pieces; /** The same thing as the map draws it. */ twin: THREE.Mesh<THREE.BufferGeometry, THREE.NodeMaterial>; /** What the picture has already drawn of it. */ known: THREE.BufferGeometry | null }

export class HandShadow {
  /** 1 while the map holds this frame's hands. What stands in for it elsewhere listens to this. */
  readonly on = uniform(0);
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly target: THREE.RenderTarget;
  private size: number;
  private drawn = false; private asleep = false;
  private casters: Caster[] = [];
  /** Where a corner lands in the map, and the colour that is never written. All share these two: three takes shaders for the same by the nodes they are made of. */
  private readonly spot: N; private readonly nothing: N = vec4(0, 0, 0, 1);
  /** From the world to the eye. */
  private readonly eye = uniform(new THREE.Matrix4());
  /** The map in the axes of the eye: one step to the right, one down, one away from the light, and where it begins. */
  private readonly right = uniform(new THREE.Vector3(1, 0, 0)); private readonly down = uniform(new THREE.Vector3(0, -1, 0)); private readonly away = uniform(new THREE.Vector3(0, 0, -1)); private readonly start = uniform(new THREE.Vector3());
  private readonly points = uniform(1); private readonly texel = uniform(FINEST); private readonly deep = uniform(1); private readonly digits = uniform(0);

  constructor(private readonly ctx: RenderContext) {
    this.size = handPoints(ctx.quality);
    const depth = new THREE.DepthTexture(this.size, this.size, THREE.UnsignedShortType); depth.name = "real-hand-shadow"; depth.minFilter = depth.magFilter = THREE.NearestFilter;
    // Formats as in the maps of the land: three takes targets for one another by these. The colour side is never written.
    this.target = new THREE.RenderTarget(this.size, this.size, { depthTexture: depth, format: THREE.RedFormat, type: THREE.UnsignedByteType, generateMipmaps: false }); this.target.texture.name = "real-hand-shadow-unused";
    this.camera.coordinateSystem = ctx.renderer.coordinateSystem; this.camera.updateProjectionMatrix();
    // Each thing brings its own pose; only where that lands is decided here.
    const at = this.seat(this.eye.mul(vec4(positionLocal, 1)).xyz), side = float(2).div(this.points.mul(this.texel));
    this.spot = vec4(at.x.mul(side).sub(1), at.y.mul(side).oneMinus(), at.z.div(this.deep), 1); this.scene.matrixWorldAutoUpdate = false;
  }

  /** Metres from the beginning of the map: to the right, down, and away from the light. */
  private seat(place: N): N { const from = place.sub(this.start); return vec3(dot(from, this.right), dot(from, this.down), dot(from, this.away)); }
  /** Toward the light, in the axes of the eye. */
  get toward(): N { return this.away.negate(); }

  /** Something solid that shows right before the eye. It keeps its material for good, and leaves when it is taken from its parent. */
  cast(mesh: THREE.Mesh, pieces: Pieces): void {
    // three holds on to all it has drawn for as long as the material lives. With one material for everything, bodies that are long gone would stay in memory.
    const m = new THREE.NodeMaterial(), twin = new THREE.Mesh(mesh.geometry, m), caster: Caster = { mesh, pieces, twin, known: null };
    m.name = "real-hand-shadow"; m.lights = m.fog = false; m.side = THREE.DoubleSide; m.forceSinglePass = true; m.colorWrite = false; m.colorNode = this.nothing;
    m.positionNode = (mesh.material as THREE.NodeMaterial).positionNode; m.vertexNode = this.spot;
    twin.name = mesh.name; twin.visible = twin.frustumCulled = twin.matrixAutoUpdate = false;
    this.scene.add(twin); this.casters.push(caster);
    mesh.addEventListener("removed", () => { this.casters = this.casters.filter((c) => c !== caster); twin.removeFromParent(); m.dispose(); });
  }

  /** Builds what the map is drawn with, once for each kind of mesh. */
  async warm(): Promise<void> {
    const kinds = new Set(distinctDrawables(this.casters.map((c) => c.mesh)));
    await this.ctx.compile(this.casters.filter((c) => kinds.has(c.mesh)).map(({ mesh, twin }) => { twin.geometry = mesh.geometry; return twin; }), this.scene, this.target, this.camera);
  }

  retune(q: QualityProfile): void { const size = handPoints(q); if (size === this.size) return; this.size = size; if (!this.asleep) this.resize(size); }
  sleep(): void { this.asleep = true; this.on.value = 0; this.resize(1); }
  private resize(size: number): void { this.target.setSize(size, size); this.drawn = false; }

  /** Draws the map for this frame, unless no light reaches the hands. Returns the draws it took. */
  update(light: THREE.Vector3, strength: number, frame: FrameView): number {
    const { renderer, camera } = this.ctx, eye = frame.camera, seen = this.seen();
    if (this.asleep) { this.asleep = false; this.resize(this.size); }
    (this.away.value as THREE.Vector3).copy(light).transformDirection(camera.matrixWorldInverse).negate();
    // Where the flood fill finds no sky before the eye, the light node keeps sun and moon from the hands altogether.
    const on = this.size > 1 && strength > 0.002 && seen.length > 0 && this.ctx.lightAt(eye.x, eye.y, eye.z).x > 0 && this.fit(seen);
    this.on.value = on ? 1 : 0;
    if (!on && this.drawn) return 0;
    // Shaders keep the map bound, and a new one must be written before it exists.
    renderer.setRenderTarget(this.target); this.drawn = true;
    if (!on) { renderer.clear(); return 0; }
    renderer.autoClear = true; renderer.render(this.scene, this.camera);
    return seen.length;
  }

  /** What there is to draw. three frees no more of a shape than its first picture has used, and this one uses the least, so a new shape waits a frame. */
  private seen(): Caster[] {
    return this.casters.filter((c) => {
      const g = c.mesh.geometry as THREE.InstancedBufferGeometry, there = g.instanceCount > 0 && shows(c.mesh), old = c.known === g;
      if (there) c.known = g; c.twin.geometry = g; return (c.twin.visible = there && old);
    });
  }

  /** Lays the map around all that shows. What lies outside of the picture throws its shadow into it and asks for no room. False when nothing shows. */
  private fit(things: readonly Caster[]): boolean {
    const { camera } = this.ctx, e = camera.matrixWorldInverse.elements, tall = Math.tan((camera.fov * Math.PI) / 360) * WIDER, wide = tall * camera.aspect, away = this.away.value as THREE.Vector3, right = this.right.value as THREE.Vector3, down = this.down.value as THREE.Vector3;
    // Two sides that turn smoothly with the light wherever it stands, but for right below the eye's own feet, where no sun gets to.
    const { x, y, z } = away, k = 1 / Math.max(1e-4, 1 - y); right.set(1 - x * x * k, x, -x * z * k); down.set(-x * z * k, z, 1 - z * z * k);
    const axes = [right, down, away], low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity], a = [0, 0, 0], b = [0, 0, 0], hold = [0, 0]; let first = true;
    for (const { pieces } of things) if (!pieces((corners, sway) => {
      let out = 15; a.fill(Infinity); b.fill(-Infinity);
      for (let i = 0; i < corners.length; i += 3) {
        const X = corners[i], Y = corners[i + 1], Z = corners[i + 2], u = e[0] * X + e[4] * Y + e[8] * Z + e[12], v = e[1] * X + e[5] * Y + e[9] * Z + e[13], w = e[2] * X + e[6] * Y + e[10] * Z + e[14];
        if (u > w * wide - sway) out &= ~1; if (u < -w * wide + sway) out &= ~2; if (v > w * tall - sway) out &= ~4; if (v < -w * tall + sway) out &= ~8;
        for (let n = 0; n < 3; n++) { const d = axes[n].x * u + axes[n].y * v + axes[n].z * w; a[n] = Math.min(a[n], d); b[n] = Math.max(b[n], d); if (first && n < 2) hold[n] = d; }
        first = false;
      }
      for (let n = out ? 2 : 0; n < 3; n++) { low[n] = Math.min(low[n], a[n] - sway); high[n] = Math.max(high[n], b[n] + sway); }
    })) return false;
    if (!(high[0] > low[0])) return false;
    // It grows and shrinks in steps, and shrinks late.
    const room = this.size - 2 * BORDER, need = Math.max(FINEST, Math.max(high[0] - low[0], high[1] - low[1]) / room), was = this.texel.value as number, step = 2 ** (1 / STEPS);
    const texel = need <= was && need * step * step > was ? was : FINEST * step ** Math.ceil(Math.log2(need / FINEST) * STEPS - 1e-6);
    // Its points are counted from a corner of the hand. Counted from the eye they would crawl over the fingers with every breath.
    const from = [0, 1].map((n) => hold[n] - texel * Math.floor((hold[n] - low[n]) / texel + BORDER + (room - (high[n] - low[n]) / texel) / 2)), near = low[2] - 0.005;
    (this.start.value as THREE.Vector3).set(0, 0, 0).addScaledVector(right, from[0]).addScaledVector(down, from[1]).addScaledVector(away, near);
    this.points.value = this.size; this.texel.value = texel; this.deep.value = high[2] + 0.005 - near;
    this.digits.value = camera.position.length() * DIGITS; (this.eye.value as THREE.Matrix4).copy(camera.matrixWorldInverse);
    return true;
  }

  /** For the colour step of a material, after all else that fills the light cell. `own`: 1 on one's own hands and what they hold, 0 on all others, who pay nothing. */
  lay(own: N): void {
    // How a facet lies is seen from pixel to pixel, and that has to be asked before any branch.
    const facet = cross(dFdx(positionView), dFdy(positionView)).toVar(); cell.stopped.assign(0);
    If(own.greaterThan(0.5).and(this.on.greaterThan(0.5)), () => { const s = this.share(positionView, facet, frontFacing).toVar(); cell.relief.mulAssign(s.x); cell.stopped.assign(s.y); });
  }

  /**
   * What the hands keep from a place on them, in the axes of the eye: the share of the light that gets there, and the share of the light from behind that
   * is lost in the matter on the way. `facet` stands square on the triangle, however long, and `front` is false on the back of a sheet. Nothing turns from
   * pixel to pixel here: a map as fine as this has no steps to hide.
   */
  share(place: N, facet: N, front: N = bool(true), held: (point: N) => N = (point) => textureLoad(this.target.depthTexture!, point).x): N {
    const s = this.seat(place).toVar(), at = s.xy.div(this.texel).toVar(), face = normalize(facet).mul(select(dot(facet, place).greaterThan(0), float(-1), float(1))).toVar(), lit = dot(face, this.away).negate().toVar();
    // Metres that the plane of the facet gets deeper from one point to the next. Asked where the points really are, it is exact, so flat things cannot shade themselves.
    // A facet just past the edge of the light stands for a round shape that is still in it, so it is followed as if it leaned the other way.
    const lean = vec2(dot(face, this.right), dot(face, this.down)).div(select(lit.greaterThan(0), max(lit, 0.03), max(lit.negate(), 0.16))).mul(this.texel).toVar();
    const square = max(lit, 0.3).toVar(), give = float(SLACK.round).div(max(lit, 0.05)).add(SLACK.least).add(clamp(lit.negate(), 0, 0.25).mul(SLACK.past)).add(this.digits.div(square)).toVar(), aside = min(float(0.35).div(square.mul(square)), 3).mul(this.texel).toVar(), ramp = this.digits.add(0.0001).toVar();
    // Matter is counted from the skin on. What is forgiven past the edge of the light is half a finger, so here only the flatness of a facet is.
    const skin = float(SLACK.round).div(max(lit.abs(), 0.05)).add(SLACK.least).toVar();
    const first = clamp(floor(at.sub(0.5)).sub(ACROSS / 2 - 1), 0, this.points.sub(ACROSS)).toVar(), all = vec2(0).toVar(), hidden = vec2(0).toVar(), gaps = float(0).toVar(), lost = float(0).toVar();
    Loop({ start: int(0), end: int(ACROSS), name: "row" }, { start: int(0), end: int(ACROSS), name: "col" }, ({ row, col }: { row: N; col: N }) => {
      const point = first.add(vec2(float(col), float(row))).toVar(), step = point.add(0.5).sub(at).toVar(), far = dot(step, step).toVar(), over = s.z.sub(held(ivec2(point)).mul(this.deep)).toVar();
      // The plane is followed toward the light alone. The other way it runs under whatever comes next, and a lit fold would lay a seam on the lit fold beside it.
      // What stands aside has to stand higher to count, for the same reason.
      const gap = over.add(min(dot(lean, step), 0)).toVar(), hides = clamp(gap.sub(give).sub(sqrt(far).mul(aside)).div(ramp), 0, 1).toVar();
      const w = max(vec2(1).sub(vec2(far).div(vec2(HARD * HARD, SOFT * SOFT))), 0).toVar(), k = w.mul(w).toVar();
      all.addAssign(k); hidden.addAssign(k.mul(hides)); gaps.addAssign(k.y.mul(hides).mul(gap)); lost.addAssign(k.y.mul(exp(max(gap.sub(skin), 0).div(-FLESH)).oneMinus()));
    });
    // The edge grows soft with the distance to what throws it. Here that is a point or two of the map at the most.
    const part = hidden.div(max(all, 1e-4)).toVar(), radius = gaps.div(max(hidden.y, 1e-5)).mul(SPREAD).div(this.texel), open = mix(part.x, part.y, clamp(radius.sub(HARD).div(SOFT - HARD), 0, 1)).oneMinus();
    // The back of a sheet whose front is lit lies in the shadow of the sheet itself, which is thinner than all that is forgiven here.
    return vec2(select(front.not().and(lit.lessThan(0)), float(0), open), lost.div(max(all.y, 1e-4)));
  }

  /** Depth, plus the byte a point of colour that is never written. */
  get bytes(): number { return this.size * this.size * 3; }
  dispose(): void { for (const c of this.casters) c.twin.material.dispose(); this.scene.clear(); this.casters = []; this.on.value = 0; this.target.dispose(); this.target.depthTexture?.dispose(); }
}
