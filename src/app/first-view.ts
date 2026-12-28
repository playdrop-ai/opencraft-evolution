/** Choose a starting view once, when the ground has arrived. Only fresh
 * Survival players need a tree. Never rotate a player who has taken control. */
import type { Vec3 } from "../contract";
import { BLOCK, WOODS, blockDef } from "../content/blocks";
import type { WorldPort } from "../sim/world-port";

const LOGS = new Set(WOODS.map((key) => BLOCK[`${key}_log`]));
const REACH = 19;
type Site = Pick<WorldPort, "get" | "raycast">;
type Facing = { x: number; z: number };

/** Keep the lake if it fits, with timber in the left or right third.
 * A narrow screen can show much less of the valley, so frame the trunk first. */
export function firstView(world: Site, eye: Vec3, look: Facing, verticalFov: number, aspect: number) {
  const base = Math.atan2(-look.x, -look.z);
  const horizontal = Math.atan(Math.tan(verticalFov * Math.PI / 360) * aspect);
  const third = Math.atan(Math.tan(horizontal) * (aspect < .85 ? .28 : .54));
  let score = Infinity, yaw = base, wood: Vec3 | null = null;
  const cx = Math.floor(eye.x), cz = Math.floor(eye.z), y = Math.floor(eye.y);
  for (let z = cz - REACH; z <= cz + REACH; z++) for (let x = cx - REACH; x <= cx + REACH; x++) {
    const dx = x + .5 - eye.x, dz = z + .5 - eye.z;
    const rr = dx * dx + dz * dz;
    if (rr > REACH * REACH || rr < 9) continue;
    // A vertical pair beside our elevation. Skip low stumps and overhanging branches.
    let h = y;
    if (!LOGS.has(blockDef(world.get(x, h, z)).id)) {
      if (!LOGS.has(blockDef(world.get(x, --h, z)).id)) continue;
    }
    const bottom = blockDef(world.get(x, h - 1, z)).id, top = blockDef(world.get(x, h + 1, z)).id;
    if (!LOGS.has(bottom) && !LOGS.has(top)) continue;
    const distance = Math.sqrt(rr);
    const angle = Math.atan2(dx * look.z - dz * look.x, dx * look.x + dz * look.z);
    const turn = Math.sign(angle) * Math.max(0, Math.abs(angle) - third);
    const cost = Math.abs(turn) * 5 + Math.max(0, Math.abs(turn) - horizontal * .9) * 10 + Math.abs(distance - 8) * 1.35;
    if (cost >= score) continue;
    const hit = world.raycast(eye.x, eye.y, eye.z, dx, h + .5 - eye.y, dz, distance + 1);
    if (!hit || hit.x !== x || hit.z !== z || !LOGS.has(blockDef(world.get(hit.x, hit.y, hit.z)).id)) continue;
    score = cost; yaw = base + turn; wood = { x: x + .5, y: h + .5, z: z + .5 };
  }
  return { yaw, wood };
}

/** Give a new player time to look around first. Only players who still
 * have no wood need help. A friend can fell the tree while we're walking. */
export class WoodHint {
  private waited = 0;
  private retry = 0;
  private target: Vec3 | null = null;

  point(world: Site, eye: Vec3, yaw: number, dt: number): Vec3 | null {
    this.waited += dt;
    if (this.waited < 9) return null;
    this.retry -= dt;
    if (this.target) {
      const { x, y, z } = this.target;
      if (Math.hypot(x - eye.x, y - eye.y, z - eye.z) > REACH + 3 ||
          !LOGS.has(blockDef(world.get(Math.floor(x), Math.floor(y), Math.floor(z))).id)) this.target = null;
    }
    if (!this.target && this.retry <= 0) {
      this.retry = 2;
      this.target = firstView(world, eye, { x: -Math.sin(yaw), z: -Math.cos(yaw) }, 72, 1.5).wood;
    }
    if (!this.target || Math.hypot(this.target.x - eye.x, this.target.z - eye.z) < 4.5) return null;
    return this.target;
  }
}
