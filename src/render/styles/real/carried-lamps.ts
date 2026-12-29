/** A flame follows the posed item, including the bow of a lantern and the
 * hand that carries it. The light belongs to the picture only. Nothing
 * changes in the saved world, block lighting, spawning or game rules. */
import * as THREE from "three/webgpu";
import { BLOCK, blockDef } from "../../../content/blocks";
import type { Vec3, WorldView } from "../../../contract";
import { raycast } from "../../../world/raycast";
import { lampAt, type Lamp } from "./occupancy";
import { LAMP_CORE } from "./relight";
import { If, dot, max, uniform, vec3, type N } from "./tsl";

interface ItemPose {
  readonly place: readonly [number, number, number];
  readonly spin: readonly [number, number, number, number];
  readonly zoom: number;
}
interface Carrier extends Lamp { holder: number }

/** At arm's length a flame is smaller than one planted in the ground. The
 * near light shares its hue and shading. It doesn't reach nearly as far. */
export class CarriedLamps {
  private readonly tip = new THREE.Vector3();
  private readonly spin = new THREE.Quaternion();
  private here: Carrier[] = [];
  private next: Carrier[] = [];
  private changed = false;
  version = 0;
  get current(): readonly Lamp[] { return this.here; }

  clear(): void { this.begin(); this.finish(); this.next.length = 0; }
  begin(): void { this.next.length = 0; this.changed = false; }
  /** Called with the actual item transform, after collision and animation.
   * The flame on the haft starts at .287; a lantern hangs by its top ring. */
  show(holder: number, key: string, item: ItemPose, world?: WorldView | null, eye?: Vec3): void {
    if (key !== "torch" && key !== "lantern") return;
    const state = BLOCK[key];
    const p = this.tip.set(0, (key === "torch" ? 0.35 : 0.09) * item.zoom, 0);
    p.applyQuaternion(this.spin.set(...item.spin));
    p.x += item.place[0]; p.y += item.place[1]; p.z += item.place[2];
    if (world) {
      // Stop at the first solid surface between a shoulder and the flame. A swinging torch
      // can cross a thin pane in a single frame, or pass through the opening beside a door.
      const from = eye ?? p, dx = p.x - from.x, dy = p.y - from.y, dz = p.z - from.z;
      const length = Math.hypot(dx, dy, dz);
      const hit = raycast((x, y, z) => {
        const cell = world.get(x, y, z);
        return cell && blockDef(cell).solid ? cell : 0;
      }, from.x, from.y, from.z, length ? dx : 1, dy, dz, length);
      if (hit) {
        if (hit.distance <= 0) return;
        p.lerp(from, 1 - Math.max(0, hit.distance - 0.045) / length);
      }
    }
    let l = this.here.find((a) => a.holder === holder && a.state === state);
    if (!l) {
      l = { ...lampAt(0, 0, 0, state), holder };
      const power = key === "torch" ? 0.17 : 0.24;
      // The shadow at the foot of a placed upright torch is wrong here.
      // The hand tilts the shaft and the flame can swing out to either side.
      l.foot = 0;
      l.r *= power; l.g *= power; l.b *= power;
      this.changed = true;
    }
    l.x = p.x; l.y = p.y; l.z = p.z;
    this.next.push(l);
  }
  finish(): void {
    if (this.changed || this.here.length !== this.next.length) this.version++;
    const old = this.here; this.here = this.next; this.next = old;
  }
}

/** Phones and WebGL 2 don't follow lamp rays in a volume. Use a single
 * nearby flame in direct sight, including a friend's through an open door.
 * Two uniforms, no shadow pass, no sampler. Placed lamps still use the
 * light stored in the world. */
export class HandLight {
  readonly carried = new CarriedLamps();
  readonly point = uniform(new THREE.Vector4(0, 0, 0, 1));
  readonly light = uniform(new THREE.Vector3());

  update(world: WorldView | null, eye: Vec3): void {
    let pick: Lamp | undefined, nearest = 8;
    this.light.value.setScalar(0);
    if (!world) return;
    for (const lamp of this.carried.current) {
      const dx = lamp.x - eye.x, dy = lamp.y - eye.y, dz = lamp.z - eye.z, distance = Math.hypot(dx, dy, dz);
      if (distance >= nearest) continue;
      // Sample the actual block shapes. Glass transmits light, a closed door does not.
      if (distance > 0.01 && raycast((x, y, z) => {
        const state = world.get(x, y, z), def = blockDef(state);
        return def.solid && def.bucket !== "glass" ? state : 0;
      }, eye.x, eye.y, eye.z, dx, dy, dz, distance - 0.01)) continue;
      pick = lamp;
      nearest = distance;
    }
    if (!pick) return;
    const range = 1 + 15 * Math.max(pick.r, pick.g, pick.b) ** (1 / 2.2);
    this.point.value.set(pick.x, pick.y, pick.z, range * range);
    this.light.value.set(pick.r, pick.g, pick.b).multiplyScalar(LAMP_CORE * Math.min(1, (8 - nearest) * 0.5));
  }

  /** Diffuse response with a dim fill representing nearby reflected light. */
  at(world: N, normal: N): N {
    const out = vec3(0).toVar();
    If(this.light.x.greaterThan(0), () => {
      const to = this.point.xyz.sub(world).toVar(), d2 = dot(to, to).toVar();
      const cosine = dot(normal, to.div(max(d2.sqrt(), 0.04))).max(0);
      const falloff = d2.div(this.point.w).oneMinus().max(0).div(d2.add(1));
      out.assign(this.light.mul(falloff).mul(cosine.add(0.16)));
    });
    return out;
  }
}
