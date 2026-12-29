/**
 * Where a body touches the ground, whatever its pose. Looks differ in how thick a chest and how deep a head is, so no number written down fits
 * them all: the skin itself is asked. Of each bone only the corners furthest out count, some hundred of a whole body.
 */
import type { PersonModel } from "./model";
import type { Mover } from "./motion";
import { writeSkin, type Stand } from "./skin";

/** What a corner belongs to: chest and head, the seat, or a limb. A shoulder lies where the chest lies, and the top of a thigh where the seat does. */
export const CHEST = 0, SEAT = 1, LEG = { L: 2, R: 3 } as const, ARM = { L: 4, R: 5 } as const;
/** Metres: above the hips up to which the trunk is still the seat, down a thigh to where it is a leg, along an upper arm to where it is an arm, and half a long bone. */
const WAIST = 0.1, THIGH = 0.2, UPPER = 0.14, HALF = 0.2;
interface Hull { n: number; at: Float32Array; bones: Uint8Array; pull: Float32Array; part: Uint8Array }

const D = Math.sqrt(1 / 3), WAYS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], ...[D, -D].flatMap((x) => [D, -D].flatMap((y) => [D, -D].map((z) => [x, y, z])))];
/** Corners looked at while a hull is made. A body has up to some ten thousand, and neighbours say the same. */
const ENOUGH = 9000;
const hulls = new WeakMap<PersonModel, Hull>();
const HERE: Stand = { x: 0, y: 0, z: 0, yaw: 0, zoom: 1 };
let matrices = new Float32Array(0);

const partOf = (model: PersonModel, bone: number, x: number, y: number, z: number): number => {
  const { name, finger, at } = model.bones[bone], side = finger ? (finger.side > 0 ? "L" : "R") : name.endsWith("L") ? "L" : "R", far = Math.hypot(x - at[0], y - at[1], z - at[2]);
  if (finger || /^(forearm|hand)/.test(name) || (name.startsWith("arm") && (model.level === 1 || far > UPPER))) return ARM[side];
  return /^(leg|foot|toe)/.test(name) || (name.startsWith("upLeg") && y < at[1] - THIGH) ? LEG[side] : y < model.skeleton.hipHeight + WAIST ? SEAT : CHEST;
};

/** The corners of a body that can come to lie on the ground. Made once for each body in each look. */
export function hullOf(model: PersonModel): Hull {
  const known = hulls.get(model); if (known) return known;
  const { position: p, bones: b, pull: w } = model.mesh.attributes, stride = Math.max(1, Math.floor(p.count / ENOUGH)), best = new Float32Array(model.bones.length * 2 * WAYS.length).fill(-Infinity), who = new Int32Array(best.length).fill(-1);
  for (let i = 0; i < p.count; i += stride) {
    let main = 0, most = 0; for (let k = 0; k < 4; k++) { const s = w.array[i * w.itemSize + k]; if (s > most) { most = s; main = b.array[i * b.itemSize + k]; } }
    // Both halves of a long bone by themselves: a wide trouser leg would hide the knee.
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), { at } = model.bones[main], half = Math.hypot(x - at[0], y - at[1], z - at[2]) > HALF ? 1 : 0;
    WAYS.forEach(([a, c, e], n) => { const far = x * a + y * c + z * e, o = (main * 2 + half) * WAYS.length + n; if (far > best[o]) { best[o] = far; who[o] = i; } });
  }
  const chosen = new Map<number, number>(); who.forEach((i, o) => { if (i >= 0) chosen.set(i, partOf(model, Math.floor(o / WAYS.length / 2), p.getX(i), p.getY(i), p.getZ(i))); });
  const n = chosen.size, hull: Hull = { n, at: new Float32Array(n * 3), bones: new Uint8Array(n * 4), pull: new Float32Array(n * 4), part: new Uint8Array(n) }; let j = 0;
  for (const [i, part] of chosen) {
    let all = 0; for (let k = 0; k < 4; k++) all += w.array[i * w.itemSize + k];
    hull.at.set([p.getX(i), p.getY(i), p.getZ(i)], j * 3); hull.part[j] = part;
    for (let k = 0; k < 4; k++) { hull.bones[j * 4 + k] = b.array[i * b.itemSize + k]; hull.pull[j * 4 + k] = w.array[i * w.itemSize + k] / all; }
    j++;
  }
  hulls.set(model, hull);
  return hull;
}

/** The lowest corner of each part in the pose that a mover has now, and where it is, before the body is turned to its bearing. */
export class Touch {
  readonly y = [0, 0, 0, 0, 0, 0]; readonly x = [0, 0, 0, 0, 0, 0]; readonly z = [0, 0, 0, 0, 0, 0];
  constructor(private readonly model: PersonModel) {}
  /** The lowest of what a body can rest on. An arm is laid on the ground, it carries nobody. */
  get low(): number { return Math.min(this.y[CHEST], this.y[SEAT], this.y[LEG.L], this.y[LEG.R]); }
  /** Asks the skin. `mover.fk` has to be that of its pose. */
  ask(mover: Mover): this {
    const { n, at, bones, pull, part } = hullOf(this.model), size = this.model.bones.length * 12; if (matrices.length < size) matrices = new Float32Array(size);
    const m = matrices; writeSkin(m, 0, this.model, mover, HERE); this.y.fill(Infinity);
    for (let i = 0; i < n; i++) {
      const px = at[i * 3], py = at[i * 3 + 1], pz = at[i * 3 + 2]; let x = 0, y = 0, z = 0;
      for (let k = i * 4; k < i * 4 + 4; k++) {
        const s = pull[k]; if (!s) continue; const o = bones[k] * 12;
        x += s * (m[o] * px + m[o + 1] * py + m[o + 2] * pz + m[o + 3]); y += s * (m[o + 4] * px + m[o + 5] * py + m[o + 6] * pz + m[o + 7]); z += s * (m[o + 8] * px + m[o + 9] * py + m[o + 10] * pz + m[o + 11]);
      }
      const w = part[i]; if (y < this.y[w]) { this.y[w] = y; this.x[w] = x; this.z[w] = z; }
    }
    return this;
  }
}
