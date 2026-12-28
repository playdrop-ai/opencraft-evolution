/**
 * Lamps that stand together are one light to the eye: a camp. Still water draws it as one warm road. Which camps the
 * water shows is chosen here, on the processor: a shader cannot see that a hill stands between a lamp and the player.
 * Every style that cannot mirror the picture itself asks here, and paints the road in its own way.
 */
import * as THREE from "three/webgpu";
import { CHUNK, HEIGHT, stateId, stateVariant, type Vec3, type WorldView } from "../../contract";
import { BLOCK, blockDef } from "../../content/blocks";
import { pickBoxes } from "../../world/shapes";
import { isUpper, V_DIMMED, V_WALL } from "../../world/variants";

/** A burning lamp: the middle of its flame, its colour, and how large its glow is. */
export interface Lamp { x: number; y: number; z: number; r: number; g: number; b: number; size: number; /** Block it belongs to. */ id: number }
/** Middle of the flame above the cell floor and size of the glow, for the blocks that have one. */
export const FLAMES = new Map<number, readonly [number, number]>([
  [BLOCK.torch, [0.58, 1.25]], [BLOCK.lantern, [0.25, 1.3]], [BLOCK.campfire, [0.5, 2]], [BLOCK.brazier, [0.8, 1.9]], [BLOCK.waylamp_lit, [0.6, 3.2]],
]);
/** How far the flame of a hanging lantern, or of a torch on a wall, lies above that of a standing one. */
const HUNG = 2 / 16, ON_WALL = 3 / 16;
/** Middles of the cubes of three cells that cover a chunk. The last one laps over the one before it. */
const MIDDLES = [1, 4, 7, 10, 13, 15];
const SIDES = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]] as const;
const lampShare = (l: number): number => ((l >> 8) & 15) + ((l >> 4) & 15) + (l & 15);

/**
 * Light tells where lamps are: only around a lit cell of a coarse grid is every cell looked at. Calls back with every
 * block that shines, some of them twice; what lies in the next chunk belongs to that one.
 */
export function brightPlaces(world: WorldView, x0: number, z0: number, found: (x: number, y: number, z: number, state: number) => void): void {
  // Column heights are cached. Four samples can miss a one-block-wide tower entirely.
  let top = 0;
  for (let z = z0; z < z0 + CHUNK; z++) for (let x = x0; x < x0 + CHUNK; x++) {
    const y = world.top(x, z);
    top = Math.max(top, y + 2);
    if (y === HEIGHT - 1) {
      const s = world.get(x, y, z);
      if (s && blockDef(s).glow[0] > 0) found(x, y, z, s);
    }
  }
  top = Math.min(top, HEIGHT - 2);
  for (let y = 2; y <= top; y += 3) for (const mz of MIDDLES) for (const mx of MIDDLES) {
    const l = world.light(x0 + mx, y, z0 + mz);
    // No light at all: the cell is solid, and a lamp may stand right on it.
    if (l ? lampShare(l) < 9 : !SIDES.some(([i, j, k]) => lampShare(world.light(x0 + mx + i, y + j, z0 + mz + k)) >= 9)) continue;
    for (let j = -1; j < 2; j++) for (let k = -1; k < 2 && mz + k < CHUNK; k++) for (let i = -1; i < 2 && mx + i < CHUNK; i++) {
      const s = world.get(x0 + mx + i, y + j, z0 + mz + k);
      if (s && blockDef(s).glow[0] > 0) found(x0 + mx + i, y + j, z0 + mz + k, s);
    }
  }
}
/** The lamp that burns at a place, or null. One that was put out may stand in the light of another. */
export function lampAt(x: number, y: number, z: number, state: number): Lamp | null {
  const flame = FLAMES.get(stateId(state));
  if (!flame || stateVariant(state) & V_DIMMED) return null;
  const id = stateId(state), [r, g, b] = blockDef(state).glow, wall = id === BLOCK.torch && (stateVariant(state) & V_WALL) !== 0, hangs = id === BLOCK.lantern && isUpper(state);
  // A torch on a wall stands beside the middle of its cell: where one points at it, there it is.
  const box = wall ? pickBoxes(state)[0] : null, dx = box ? (box.x0 + box.x1) / 2 : 0.5, dz = box ? (box.z0 + box.z1) / 2 : 0.5;
  return { x: x + dx, y: y + flame[0] + (wall ? ON_WALL : hangs ? HUNG : 0), z: z + dz, r: r / 15, g: g / 15, b: b / 15, size: flame[1], id };
}

/** Chunks at hand: the player's own and those that touch it. */
const AT_HAND = 9;
/** Keeps a list of the lamps around the player for a style that has no other use for one: a chunk at a time, all of them in a few seconds. */
export class LampWatch {
  lamps: Lamp[] = [];
  /** Goes up whenever the list changed. */
  version = 0;
  private readonly tiles = new Map<string, { lamps: Lamp[]; mark: string }>();
  private readonly ring: [number, number][] = [];
  private cursor = 0; private turn = 0;
  private world?: WeakRef<WorldView>;

  constructor(metres: number) {
    const reach = Math.ceil(metres / CHUNK);
    for (let z = -reach; z <= reach; z++) for (let x = -reach; x <= reach; x++) if (Math.hypot(x, z) <= reach + 0.5) this.ring.push([x, z]);
    this.ring.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  }
  /** Called on world changes, including two sessions that share a seed. A sleeping style must not retain the old map. */
  setWorld(world: WorldView | null): void {
    if (world && world === this.world?.deref()) return;
    this.world = world ? new WeakRef(world) : undefined;
    this.tiles.clear(); this.cursor = this.turn = 0;
    this.lamps = []; this.version++;
  }

  /** Apply nearby placements immediately. The worker can still be calculating the new light. */
  edit(x: number, y: number, z: number, before: number, state: number): void {
    if (!FLAMES.has(stateId(before)) && !FLAMES.has(stateId(state))) return;
    const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`, tile = this.tiles.get(key), added = lampAt(x, y, z, state);
    const lamps = (tile?.lamps ?? []).filter((l) => Math.floor(l.x) !== x || Math.floor(l.y) !== y || Math.floor(l.z) !== z);
    if (added) lamps.push(added);
    else if (!tile || tile.lamps.length === lamps.length) return;
    this.tiles.set(key, { lamps, mark: "changed" });
    this.lamps = [...this.tiles.values()].flatMap((t) => t.lamps); this.version++;
  }

  /** Looks at the next chunk. */
  step(world: WorldView, x: number, z: number): void {
    // Every second look goes to the nine chunks about the player: a fire somebody has just built should not wait for its flame.
    const near = Math.min(AT_HAND, this.ring.length), far = this.ring.length - near, turn = this.turn++;
    const [dx, dz] = this.ring[far && turn % 2 ? near + (this.cursor = (this.cursor + 1) % far) : (far ? turn >> 1 : turn) % near], tx = Math.floor(x / CHUNK) + dx, tz = Math.floor(z / CHUNK) + dz, key = `${tx},${tz}`;
    if (!world.isLoaded(tx * CHUNK + 8, tz * CHUNK + 8)) return;
    const seen = new Set<string>(), lamps: Lamp[] = [];
    const take = (px: number, py: number, pz: number, s: number) => {
      const at = `${px},${py},${pz},${s}`, l = seen.has(at) ? null : lampAt(px, py, pz, s);
      if (l) { seen.add(at); lamps.push(l); }
    };
    brightPlaces(world, tx * CHUNK, tz * CHUNK, take);
    // A delayed lighting update can leave a newly placed torch in darkness for
    // several scans. Check known locations against the block itself until lit.
    for (const l of this.tiles.get(key)?.lamps ?? []) {
      const px = Math.floor(l.x), py = Math.floor(l.y), pz = Math.floor(l.z);
      take(px, py, pz, world.get(px, py, pz));
    }
    const mark = [...seen].join(" ");
    if ((this.tiles.get(key)?.mark ?? "") === mark) return;
    this.tiles.set(key, { lamps, mark });
    for (const k of this.tiles.keys()) { const [a, b] = k.split(",").map(Number); if (Math.hypot(a - tx + dx, b - tz + dz) * CHUNK > 160) this.tiles.delete(k); }
    this.lamps = [...this.tiles.values()].flatMap((t) => t.lamps); this.version++;
  }
}

/** Lamps closer together than this belong to one camp. */
const TOGETHER = 6;
/** How many lights water mirrors at once, and how far off they may stand: past that the Hush has them. */
export const MIRRORED_LIGHTS = 4;
const FAR = 84, BURIED = 6;

/** The middle of a camp, how many lamps burn there, and the strongest of them. */
export interface Camp { x: number; y: number; z: number; n: number; strong: number }

export function campsOf(lamps: readonly Lamp[]): Camp[] {
  const camps: Camp[] = [];
  for (const l of lamps) {
    // Only flames gather: cold light has no hearth.
    if (l.size < 1 || l.r < l.b) continue;
    const strong = Math.max(l.r, l.g, l.b), c = camps.find((o) => Math.hypot(o.x - l.x, (o.y - l.y) * 1.5, o.z - l.z) < TOGETHER);
    if (!c) { camps.push({ x: l.x, y: l.y, z: l.z, n: 1, strong }); continue; }
    c.n++; c.x += (l.x - c.x) / c.n; c.y += (l.y - c.y) / c.n; c.z += (l.z - c.z) / c.n; c.strong = Math.max(c.strong, strong);
  }
  return camps;
}

/** Nothing solid stands between the two. Looks once a block, not into the first and the last one. */
export function clearBetween(world: Pick<WorldView, "get">, a: Vec3, b: Vec3): boolean {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, far = Math.hypot(dx, dy, dz), n = Math.ceil(far);
  for (let i = 2; i < n - 1; i++) {
    const s = world.get(Math.floor(a.x + (dx * i) / n), Math.floor(a.y + (dy * i) / n), Math.floor(a.z + (dz * i) / n));
    if (s && blockDef(s).shape === "cube" && blockDef(s).bucket === "opaque") return false;
  }
  return true;
}

export class LightsOnWater {
  /** Place and strength of each light, ready for the shader. Strength 0 is none. */
  readonly spots = Array.from({ length: MIRRORED_LIGHTS }, () => new THREE.Vector4(0, 0, 0, 0));
  private readonly aim = this.spots.map(() => 0);
  private camps: Camp[] = [];
  private version = -1;
  private tick = 0;

  update(lamps: readonly Lamp[], version: number, eye: Vec3, yaw: number, world: Pick<WorldView, "get" | "top">, dt: number): void {
    if (version !== this.version) { this.version = version; this.camps = campsOf(lamps); this.tick = 0; }
    if (this.tick++ % 12 === 0) this.choose(eye, yaw, world);
    // A light that is found or lost comes and goes softly.
    this.spots.forEach((s, i) => { const step = Math.min(1, dt * 3); s.w += (this.aim[i] - s.w) * step; if (Math.abs(this.aim[i] - s.w) < 0.01) s.w = this.aim[i]; });
  }

  private choose(eye: Vec3, yaw: number, world: Pick<WorldView, "get" | "top">): void {
    const worth = (c: Camp): number => { const dx = c.x - eye.x, dz = c.z - eye.z, d = Math.hypot(dx, dz, c.y - eye.y); return d > FAR || (-dx * Math.sin(yaw) - dz * Math.cos(yaw)) < 0 ? 0 : Math.sqrt(c.n) / (8 + d); };
    const best = this.camps.map((c) => ({ c, at: worth(c) })).filter((x) => x.at > 0).sort((a, b) => b.at - a.at).slice(0, MIRRORED_LIGHTS * 3)
      .filter(({ c }) => world.top(Math.floor(c.x), Math.floor(c.z)) - c.y < BURIED && clearBetween(world, c, eye)).slice(0, MIRRORED_LIGHTS).map((x) => x.c);
    // Each keeps its slot while it is among the chosen, or two would trade places in the picture.
    const left = new Set(best), same = (s: THREE.Vector4, c: Camp): boolean => s.x === c.x && s.z === c.z && s.y === c.y;
    this.spots.forEach((s, i) => { const c = best.find((b) => same(s, b)); if (c) { left.delete(c); this.aim[i] = c.strong * Math.min(1, 0.7 + c.n * 0.1); } else this.aim[i] = 0; });
    for (const c of left) { const i = this.spots.findIndex((s, k) => this.aim[k] === 0 && !best.some((b) => same(s, b))); if (i < 0) break; this.spots[i].set(c.x, c.y, c.z, 0); this.aim[i] = c.strong * Math.min(1, 0.7 + c.n * 0.1); }
  }
}
