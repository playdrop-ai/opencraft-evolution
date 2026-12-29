/**
 * The shadow of one's own body on the land, while one looks out of its eyes and sees nothing of it.
 *
 * One's own hands are drawn small and close before the eye, and light asks the same maps of the sun for them as for the land. A body that is
 * cast as it stands would lay its head, its chest and its true arm on them. But such a map only knows where a thing lies across the
 * light, and how deep. So whatever could come between the hands and the sun is set back along the light until it lies behind them. That moves
 * every point along its own ray: the outline on the land stays what it was, and the feet, which are below the hands, stay where they stand.
 */
import * as THREE from "three/webgpu";
import type { Vec3 } from "../../contract";
import { HEADER } from "../draw/palette";
import type { LookMesh } from "../mesh/build";
import type { PersonModel } from "./model";
import type { Hand } from "./skin";

/** Metres that a thing set back lies behind the hands at the least: they may start to move from one frame to the next. */
const GAP = 0.1;
/** Frames that a map of the sun may be old when the hands ask it: it takes turns with the wide one. And metres in one frame that are no way but a leap. */
const OLD = 2, LEAP = 1.5;
/** Metres around a place in which the maps look for what may shade it: `SEARCH` in `shadow-filter.ts`. */
const SEARCH = 0.13;
/** Metres below that in which setting back fades in, so that no part of the body jumps. */
// Leave retargeted boots on the ground as the ankle rolls forward.
const FADES = 0.13;
/** From the middle of the fist to the elbow, for an arm as large as a real one. */
const ARM = 0.45;

/** Six numbers for each bone: the middle and the half width of a box around all that hangs on it at rest. Nothing hangs on one with a half width below 0. */
export type Boxes = Float32Array;
const known = new WeakMap<object, Boxes>();

function boxes(bones: number, fill: (hang: (bone: number, x: number, y: number, z: number) => void) => void): Boxes {
  const out = new Float32Array(bones * 6), low = new Float32Array(bones * 3).fill(Infinity), high = new Float32Array(bones * 3).fill(-Infinity), at = [0, 0, 0];
  fill((bone, x, y, z) => { at[0] = x; at[1] = y; at[2] = z; for (let n = 0; n < 3; n++) { const i = bone * 3 + n; low[i] = Math.min(low[i], at[n]); high[i] = Math.max(high[i], at[n]); } });
  for (let b = 0; b < bones; b++) for (let n = 0; n < 3; n++) { const i = b * 3 + n, there = high[i] >= low[i]; out[b * 6 + n] = there ? (low[i] + high[i]) / 2 : 0; out[b * 6 + 3 + n] = there ? (high[i] - low[i]) / 2 : -1; }
  return out;
}
/** Of the coarse body, which is the one that is cast. Worked out once for each body. */
export function bodyBoxes(model: PersonModel): Boxes {
  let b = known.get(model);
  if (!b) known.set(model, (b = boxes(model.bones.length, (hang) => {
    const { far, attributes: { position: p, bones, pull } } = model.mesh, at = p.array, joint = bones.array, share = pull.array;
    for (const v of new Set(far.array)) for (let k = v * 4; k < v * 4 + 4; k++) if (share[k]) hang(joint[k], at[v * p.itemSize], at[v * p.itemSize + 1], at[v * p.itemSize + 2]);
  })));
  return b;
}
/** The same for a thing in a hand. */
export function thingBoxes(mesh: LookMesh): Boxes {
  let b = known.get(mesh);
  if (!b) {
    const parts = mesh.veil ? [mesh.solid, mesh.veil] : [mesh.solid];
    let bones = 1; for (const { bind } of parts) for (let i = 0; i < bind.length; i += 4) bones = Math.max(bones, bind[i] + 1, bind[i + 1] + 1);
    known.set(mesh, (b = boxes(bones, (hang) => {
      for (const { position: p, bind } of parts) for (let v = 0, i = 0; i < p.length; v += 4, i += 3) { if (bind[v + 2] < 255) hang(bind[v], p[i], p[i + 1], p[i + 2]); if (bind[v + 2]) hang(bind[v + 1], p[i], p[i + 1], p[i + 2]); }
    })));
  }
  return b;
}

export class SetBack {
  /** Toward the light, as the maps of the Real look have it. */
  readonly light = new THREE.Vector3(0, 1, 0);
  /** How far toward the light the hindmost thing before the eye lies, and the height of the lowest. */
  private behind = 0; private low = 0;
  private readonly eye = new THREE.Vector3();
  /** The same a frame ago, counted from the eye of then: far out in the world the least turn of the light would else look like a way. */
  private readonly last = { eye: new THREE.Vector3(Infinity, 0, 0), behind: 0, low: 0 };

  /** The Real look leans its light a little to the side, the more the higher it stands: `Sky.update`. Along any other line the outline would move. */
  begin(sun: Vec3, eye: Vec3): void {
    const high = Math.max(0, sun.y), l = this.light.set(sun.x + 0.32 * high, sun.y, sun.z + 0.36 * high).normalize();
    this.behind = l.dot(this.eye.set(eye.x, eye.y, eye.z)); this.low = eye.y;
  }
  /** All that shows is told. What it moved away from the light and down since the last frame, it may do again before the map is drawn anew. */
  ahead(): void {
    const { light, eye, last } = this, behind = this.behind - light.dot(eye), low = this.low - eye.y, x = last.eye.x - eye.x, y = last.eye.y - eye.y, z = last.eye.z - eye.z;
    if (Math.hypot(x, y, z) < LEAP) {
      this.behind -= OLD * Math.max(0, last.behind - behind + light.x * x + light.y * y + light.z * z);
      this.low -= OLD * Math.max(0, last.low - low + y);
    }
    last.eye.copy(eye); last.behind = behind; last.low = low;
  }
  /** One of the hands before the eye, with its forearm. */
  hand({ place: p, zoom }: Hand): void {
    const l = this.light, r = ARM * zoom;
    this.behind = Math.min(this.behind, l.x * p.x + l.y * p.y + l.z * p.z - r); this.low = Math.min(this.low, p.y - r);
  }
  /** What such a hand holds, as it stands in the pose texture. */
  thing(m: Float32Array, row: number, b: Boxes): void {
    const { x, y, z } = this.light;
    for (let n = 0, o = (row + HEADER) * 4; n < b.length; n += 6, o += 12) if (b[n + 3] >= 0) {
      this.behind = Math.min(this.behind, middle(m, o, b, n, x, y, z) - spread(m, o, b, n, x, y, z));
      this.low = Math.min(this.low, middle(m, o, b, n, 0, 1, 0) - spread(m, o, b, n, 0, 1, 0));
    }
  }
  /** Sets back a posed body, or what it holds, right in the pose texture. */
  lay(m: Float32Array, row: number, b: Boxes): void {
    const { x, y, z } = this.light, from = this.low - SEARCH - FADES;
    for (let n = 0, o = (row + HEADER) * 4; n < b.length; n += 6, o += 12) {
      if (b[n + 3] < 0) continue;
      const over = middle(m, o, b, n, x, y, z) + spread(m, o, b, n, x, y, z) - this.behind + GAP;
      if (over <= 0) continue;
      // The light comes from above, so what is lower than the hands never stands before it.
      const by = over * Math.min(1, Math.max(0, (middle(m, o, b, n, 0, 1, 0) + spread(m, o, b, n, 0, 1, 0) - from) / FADES));
      m[o + 3] -= x * by; m[o + 7] -= y * by; m[o + 11] -= z * by;
    }
  }
}
/** Where the middle of a posed box lies along a direction, and how far the box reaches from there. */
const middle = (m: Float32Array, o: number, b: Boxes, n: number, x: number, y: number, z: number): number =>
  x * (m[o] * b[n] + m[o + 1] * b[n + 1] + m[o + 2] * b[n + 2] + m[o + 3]) + y * (m[o + 4] * b[n] + m[o + 5] * b[n + 1] + m[o + 6] * b[n + 2] + m[o + 7]) + z * (m[o + 8] * b[n] + m[o + 9] * b[n + 1] + m[o + 10] * b[n + 2] + m[o + 11]);
const spread = (m: Float32Array, o: number, b: Boxes, n: number, x: number, y: number, z: number): number =>
  Math.abs(x * m[o] + y * m[o + 4] + z * m[o + 8]) * b[n + 3] + Math.abs(x * m[o + 1] + y * m[o + 5] + z * m[o + 9]) * b[n + 4] + Math.abs(x * m[o + 2] + y * m[o + 6] + z * m[o + 10]) * b[n + 5];
