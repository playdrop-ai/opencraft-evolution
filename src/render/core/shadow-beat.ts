/**
 * Decides when a sun shadow map has to be drawn again, for every style that keeps one.
 *
 * A map stands still while nothing that throws a shadow into it has changed: it is drawn again when the view has moved
 * on by a stride, when the light jumped, when land arrived or was dug, while a body can throw its shadow into it, and
 * otherwise on a slow beat, for leaves that sway and for the sun that creeps on. So that nobody sees the map move in
 * strides, it covers a little more than it shows, and its rim is faded around the place the view asks for, which moves
 * smoothly, and not around the middle of the map.
 */
import * as THREE from "three/webgpu";
import type { FrameView, Vec3 } from "../../contract";
import type { N } from "../types";
import { gust } from "./decode";
import { max, step, uniform } from "./tsl";

/** Blocks the view may move, across the light, before its map follows. A map covers this much more than it shows. */
export const STRIDE = 2.5;
/** Frames from one picture to the next while something moves, and at most. Bodies at 30 pictures a second look alive. */
const BUSY = 2;
/** Seconds between two pictures while only leaves move. In that time a leaf goes a third of a texel; a gust wants it faster. */
const IDLE = 0.2, IDLE_GUST = 0.1;
/** A light that turned by more than this did not creep, it jumped: someone slept, or the moon took over. */
const JUMP = Math.cos(0.006);
/** A ball around anything alive: its middle above the feet, and its radius. The Dimming, four blocks tall, just fits. */
const BODY_UP = 1.5, BODY = 3;

/** The player's own body, which first person hides. The same rule as the layer that draws the bodies. */
export function ownBody(frame: FrameView): number {
  let id = NaN, least = 1.4;
  if (frame.firstPerson) for (const a of frame.actors) if (a.kind === "maker") { const d = Math.hypot(a.x - frame.camera.x, a.z - frame.camera.z); if (d < least) { least = d; id = a.id; } }
  return id;
}

const right = new THREE.Vector3(), up = new THREE.Vector3(), way = new THREE.Vector3();
/** The two directions across a light, as a camera that looks along it has them. */
function across(light: Vec3): void { way.set(light.x, light.y, light.z).normalize(); right.set(0, 1, 0).cross(way).normalize(); up.crossVectors(way, right); }

/**
 * True when a body that can be seen by the sun may throw its shadow into the square column a map covers. Measured across
 * the light, not as a distance: under a low sun a creature far outside still reaches in. Things on the ground cast nothing.
 */
export function bodiesCast(frame: FrameView, center: Vec3, radius: number, light: Vec3, shadowDistance: number): boolean {
  if (!frame.actors.length) return false;
  const own = ownBody(frame), c = frame.camera, reach = radius + BODY;
  across(light);
  for (const a of frame.actors) {
    // Bodies further from the eye than the shadows of a tier are drawn without one.
    if (a.id === own || Math.hypot(a.x - c.x, a.y - c.y, a.z - c.z) > shadowDistance + 10) continue;
    const x = a.x - center.x, y = a.y + BODY_UP - center.y, z = a.z - center.z;
    if (Math.abs(x * right.x + y * right.y + z * right.z) < reach && Math.abs(x * up.x + y * up.y + z * up.z) < reach) return true;
  }
  return false;
}

/** A number that changes when a region of land arrives, leaves or is built again: core then swaps the geometry of its meshes. */
export function landStamp(root: THREE.Object3D): number {
  let stamp = 0;
  for (const o of root.children) {
    const g = (o as THREE.Mesh).geometry;
    if (g) stamp = (Math.imul(stamp, 31) + g.id) | 0; else if (o.children.length) stamp = (Math.imul(stamp, 31) + landStamp(o)) | 0;
  }
  return stamp;
}

export class ShadowBeat {
  /** Middle of the map in the world, on whole texels of it and level with the player along the light, and the light it was drawn by. */
  readonly center = new THREE.Vector3();
  readonly light = new THREE.Vector3(0, 1, 0);
  /** Half the width of the map, more than what it shows. */
  radius = STRIDE;
  /** The picture due now has bodies in it. */
  bodies = false;
  /** xy: from the middle of the map to where the view wants it, z: how much more than shown it covers. In half widths. */
  private readonly shift = uniform(new THREE.Vector3(0, 0, 1));
  private age = 1e9; private seconds = 0; private land = NaN; private forced = true; private before = false;

  /** `still`: seconds between two pictures of a map in which nothing sways and nobody walks, only the sun creeps on. */
  constructor(private readonly still: number | null = null) {}

  /** The map is new, was asleep or has another size: whatever is in it is worthless. */
  renew(): void { this.forced = true; }
  /** `shown`: blocks from the middle of the view to the last shadow. */
  fit(shown: number): void { this.radius = shown + STRIDE; this.shift.value.z = this.radius / shown; this.renew(); }

  /**
   * True when the map has to be drawn in this frame; `center` and `light` then say how. `want` is the middle the view asks
   * for, `light` points toward the sun or moon, `texels` is the width of the map in its own points, `land` a `landStamp`.
   */
  due(frame: FrameView, want: Vec3, light: Vec3, texels: number, shadowDistance: number, land: number): boolean {
    this.age++; this.seconds += Math.min(0.1, frame.dt || 1 / 60);
    const bodies = this.still === null && bodiesCast(frame, want, this.radius, light, shadowDistance);
    // A frame with a stand-in only exists to build what bodies need, so it must not be one that is left out. Nobody may see
    // the shadow of the stand-in, so the picture after it is drawn as well.
    const standIn = frame.actors[0]?.id === -1;
    if (standIn) this.forced = true;
    across(this.light);
    const x = want.x * right.x + want.y * right.y + want.z * right.z, y = want.x * up.x + want.y * up.y + want.z * up.z;
    const dx = x - (this.center.x * right.x + this.center.y * right.y + this.center.z * right.z), dy = y - (this.center.x * up.x + this.center.y * up.y + this.center.z * up.z);
    this.shift.value.x = dx / this.radius; this.shift.value.y = dy / this.radius;
    const moved = Math.max(Math.abs(dx), Math.abs(dy)) > STRIDE || way.x * light.x + way.y * light.y + way.z * light.z < JUMP || land !== this.land;
    // One more picture after the last body has left, or its shadow would stay behind.
    const wanted = moved || bodies || this.before || this.seconds >= (this.still ?? ((gust.value as number) > 0.15 ? IDLE_GUST : IDLE));
    if (!this.forced && !(wanted && this.age >= BUSY)) return false;
    this.forced = standIn; this.age = 0; this.seconds = 0; this.land = land; this.before = this.bodies = bodies;
    this.light.set(light.x, light.y, light.z).normalize();
    // Whole texels, or edges crawl while walking.
    across(this.light);
    const cell = (this.radius * 2) / texels, sx = want.x * right.x + want.y * right.y + want.z * right.z, sy = want.x * up.x + want.y * up.y + want.z * up.z;
    const ox = Math.round(sx / cell) * cell - sx, oy = Math.round(sy / cell) * cell - sy;
    // The land leaves out what stands too far up the light, counted from this middle. Swung along with the view, it let the
    // whole shadow of a tall tree come and go while the player only turned. Along the light the map looks the same from anywhere.
    const eye = frame.camera, along = (eye.x - want.x) * way.x + (eye.y - want.y) * way.y + (eye.z - want.z) * way.z;
    this.center.set(want.x, want.y, want.z).addScaledVector(right, ox).addScaledVector(up, oy).addScaledVector(way, along);
    this.shift.value.x = -ox / this.radius; this.shift.value.y = -oy / this.radius;
    return true;
  }

  /** float: 0 in the middle of what is shown, 1 at its rim, more outside. `at` is a place in the map, -1..1, y up. */
  rim(at: N): N {
    const away = at.sub(this.shift.xy).abs(), edge = at.abs();
    // A view that turns faster than its map follows looks past the map for a frame.
    return max(max(away.x, away.y).mul(this.shift.z), step(0.999, max(edge.x, edge.y)).mul(2));
  }
}
