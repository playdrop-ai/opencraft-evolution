/** The style's own camera: core's camera plus a sub-pixel shift, and the numbers full-screen passes need from it. */
import * as THREE from "three/webgpu";
import { clamp, float, max, min, packHalf2x16, screenUV, select, uint, uniform, unpackHalf2x16, vec2, vec3, vec4, type N } from "./tsl";

const halton = (i: number, base: number): number => { let f = 1, r = 0; for (; i > 0; i = Math.floor(i / base)) { f /= base; r += f * (i % base); } return r; };

/** Camera of the last picture. Materials ask it too, for the way a body has gone since. */
const before = uniform(new THREE.Matrix4());
/** Where a world point was in the last picture, or far outside of it for what lay behind that camera. */
const placeBefore = (world: N): N => { const p = (before as N).mul(vec4(world, 1)).toVar(); return select(p.w.greaterThan(1e-3), vec2(p.x.div(p.w).mul(0.5).add(0.5), p.y.div(p.w).mul(-0.5).add(0.5)), vec2(-9)); };
/**
 * Beside its colour the solid world leaves two half floats a pixel, for two readers. Steadying asks how far a body has gone by itself. The short shadows ask which
 * share of the light that is not soft comes from the sun or the moon, for they may take that and nothing else: a torch shines on in the shade of a pebble.
 *
 * The sky leaves 0 and 0. What stands still leaves a mark, farther than anything can go within one picture, and the share. A body needs both numbers for its
 * way, which it never leaves at 0, not even when it stands. Of the ten binary digits that a half float has, it gives the last three of each to the share.
 */
const BODY = 1 / 8192, STILL = 8, LAND = 16, FURTHEST = 3;
/** The digits that hold the share, and half of what they are worth, which rounds the way. */
const DIGITS = 0x00070007, ROUND = 0x00040004;
/** Smaller numbers than this a graphics card may take for 0, and the digits would go with them. */
const LEAST = 1 / 16384, apart = (x: N): N => select(x.lessThan(0), min(x, -LEAST), max(x, LEAST));

/** What a still surface leaves. `land`: the bent land, which the short shadows treat in a way of its own. */
export const stillWay = (sun: N, land: boolean): N => vec2(land ? LAND : STILL, sun);
/** What a body leaves: its way on top of that of the camera, in shares of the picture. More than a whole picture is all the same, for nothing of it was seen before. */
export const ownWay = (was: N, is: N, sun: N): N => {
  const way = clamp(placeBefore(was).sub(placeBefore(is)), -FURTHEST, FURTHEST).add(BODY).toVar(), share = uint(clamp(sun, 0, 1).mul(63).add(0.5)).toVar();
  return unpackHalf2x16(packHalf2x16(vec2(apart(way.x), apart(way.y))).add(uint(ROUND)).bitAnd(uint(~DIGITS >>> 0)).bitOr(share.bitAnd(uint(7))).bitOr(share.shiftRight(uint(3)).shiftLeft(uint(16))));
};
export const readWay = (stored: N): { body: N; way: N } => { const body = stored.x.notEqual(0).or(stored.y.notEqual(0)).and(stored.x.lessThan(STILL / 2)).toVar(); return { body, way: select(body, unpackHalf2x16(packHalf2x16(stored.xy).bitAnd(uint(~DIGITS >>> 0))).sub(BODY), vec2(0)) }; };
/** Share of the sun or the moon in the light of a pixel that is not soft light, 0 to 1. */
export const sunIn = (stored: N): N => { const held = packHalf2x16(stored.xy).bitAnd(uint(DIGITS)).toVar(); return select(stored.x.lessThan(STILL / 2), float(held.bitOr(held.shiftRight(uint(13))).bitAnd(uint(63))).div(63), stored.y); };
export const isLand = (stored: N): N => stored.x.greaterThan((STILL + LAND) / 2);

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
  /** The other way round: the depth that is stored for so many metres. Over the picture of a plane it changes evenly, which metres do not. */
  depth(metres: N): N { const { x: near, y: far } = this.planes as N; return far.mul(metres.sub(near)).div(far.sub(near).mul(metres)); }
  /** View ray through a point of the picture, one metre deep. */
  ray(at: N = screenUV): N { const p = at.add(this.shift).mul(2).sub(1); return vec3(p.x.mul((this.spread as N).x), p.y.mul((this.spread as N).y).negate(), -1); }
  place(at: N, metres: N): N { return this.ray(at).mul(metres); }
  /** World direction, not normalised: one metre along the view axis. */
  worldRay(at: N = screenUV): N { return (this.toWorld as N).mul(vec4(this.ray(at), 0)).xyz; }
  old(world: N): N { return placeBefore(world); }
}
