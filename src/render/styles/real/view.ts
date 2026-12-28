/** The style's own camera: core's camera plus a sub-pixel shift, and the numbers full-screen passes need from it. */
import * as THREE from "three/webgpu";
import { screenUV, select, uniform, vec2, vec3, vec4, type N } from "./tsl";

const halton = (i: number, base: number): number => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / base)) { f /= base; r += f * (i % base); } return r; };

/** Camera of the last picture. Materials ask it too, for the way a body has gone since. */
const before = uniform(new THREE.Matrix4());
/** Where a world point was in the last picture, or far outside of it for what lay behind that camera. */
const placeBefore = (world: N): N => { const p = (before as N).mul(vec4(world, 1)).toVar(); return select(p.w.greaterThan(1e-3), vec2(p.x.div(p.w).mul(0.5).add(0.5), p.y.div(p.w).mul(-0.5).add(0.5)), vec2(-9)); };
/**
 * What a body adds to the movement of the camera, in shares of the picture. The land writes 0. A body never does, not even
 * one that stands still, so the average can tell the two apart.
 */
const BODY = 1 / 8192;
export const ownWay = (was: N, is: N): N => placeBefore(was).sub(placeBefore(is)).add(BODY);
/** What the bent land writes there: farther than anything can go within one picture. The short shadows ask for it. */
export const LAND = 8;
export const readWay = (stored: N): { body: N; way: N } => { const body = stored.x.notEqual(0).or(stored.y.notEqual(0)).and(stored.x.lessThan(LAND / 2)).toVar(); return { body, way: select(body, stored.xy.sub(BODY), vec2(0)) }; };

export class View {
  readonly camera = new THREE.PerspectiveCamera();
  readonly eye = uniform(new THREE.Vector3());
  readonly toWorld = uniform(new THREE.Matrix4());
  readonly now = uniform(new THREE.Matrix4());
  readonly before = before;
  /** Half the picture's width and height one metre ahead. */
  readonly spread = uniform(new THREE.Vector2(1, 1));
  readonly shift = uniform(new THREE.Vector2());
  readonly planes = uniform(new THREE.Vector2(0.05, 200));
  readonly size = uniform(new THREE.Vector2(1, 1));
  readonly frame = uniform(0);
  private readonly last = new THREE.Vector3(1e9, 0, 0);
  /** True when the picture has nothing to do with the last one. */
  cut = true;

  /** After a sleep the last picture and the last place mean nothing: the next one counts as a cut, wherever it is taken. */
  forget(): void { this.last.set(1e9, 0, 0); }

  update(source: THREE.PerspectiveCamera, width: number, height: number, jitter: boolean): void {
    const c = this.camera, n = (this.frame.value as number) + 1;
    // Noise that changes from picture to picture is for pictures that are averaged. Where they are not, every soft shadow would boil.
    this.frame.value = jitter ? n % 64 : 0;
    c.fov = source.fov; c.aspect = source.aspect; c.near = source.near; c.far = source.far; c.layers.mask = source.layers.mask;
    c.coordinateSystem = source.coordinateSystem; c.matrixAutoUpdate = false;
    c.position.copy(source.position); c.quaternion.copy(source.quaternion); c.matrix.copy(source.matrixWorld); c.matrixWorld.copy(source.matrixWorld); c.matrixWorldInverse.copy(source.matrixWorldInverse);
    this.before.value.copy(this.now.value);
    c.clearViewOffset(); c.updateProjectionMatrix();
    this.now.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    const x = jitter ? halton((n % 8) + 1, 2) - 0.5 : 0, y = jitter ? halton((n % 8) + 1, 3) - 0.5 : 0;
    if (jitter) c.setViewOffset(width, height, x, y, width, height);
    const tan = Math.tan((c.fov * Math.PI) / 360);
    this.spread.value.set(tan * c.aspect, tan); this.shift.value.set(x / width, y / height); this.planes.value.set(c.near, c.far); this.size.value.set(width, height);
    this.eye.value.copy(c.position); this.toWorld.value.copy(c.matrixWorld);
    this.cut = this.last.distanceToSquared(c.position) > 64; this.last.copy(c.position);
    if (this.cut) this.before.value.copy(this.now.value);
  }

  /** Metres along the view axis for a stored depth. */
  metres(depth: N): N { const { x: near, y: far } = this.planes as N; return near.mul(far).div(far.sub(far.sub(near).mul(depth))); }
  /** View ray through a point of the picture, one metre deep. */
  ray(at: N = screenUV): N { const p = at.add(this.shift).mul(2).sub(1); return vec3(p.x.mul((this.spread as N).x), p.y.mul((this.spread as N).y).negate(), -1); }
  place(at: N, metres: N): N { return this.ray(at).mul(metres); }
  /** World direction, not normalised: one metre along the view axis. */
  worldRay(at: N = screenUV): N { return (this.toWorld as N).mul(vec4(this.ray(at), 0)).xyz; }
  old(world: N): N { return placeBefore(world); }
}
