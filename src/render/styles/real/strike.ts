/**
 * Where the tool bites into the block that is being dug, how far the block has come apart, and what it is made of: all that
 * `cracks.ts` has to know beyond the cell. One for the whole look, three small uniforms, no picture.
 *
 * Left alone it asks the camera: the side under the middle of the picture is the one that is struck, and every block breaks
 * like stone, as fast as it is dug. That is right through one's own eyes with a mouse, and a guess for a finger on glass or a
 * camera over the shoulder. So whoever has the frame calls `tell` once for each. Then the side is the one the rules know, a
 * trunk splits along its grain, soil crumbles, and the block gives way at the blows and not between them.
 */
import * as THREE from "three/webgpu";
import { digBlows, stateId, stateVariant, type BlockState, type FrameView, type Vec3, type WorldView } from "../../../contract";
import { BLOCKS } from "../../../content/blocks";
import type { FrameNodes } from "../../types";
import { TILES, type TileName } from "./stuff-table";
import { uniform, type N } from "./tsl";
import { fractureOffset } from "../../core/impact";

/** Seconds from blow to blow, and from the start of a swing until the tool lands: the arm of `actors/people/hand-poses.ts`. */
export { DIG_SWING as BEAT, DIG_AT as CONTACT } from "../../../contract";
/** How fast matter gives way under a blow. */
const GIVES = 45;

/** How a block comes apart. `grain`: how close together its breaks lie along x, y and z, and 1 for what crumbles. `fresh`: linear colour of what lies under its skin, and how much of it shows; 0 where it is the same matter. */
export interface Break { grain: readonly [number, number, number, number]; fresh: readonly [number, number, number, number] }
const STONE: Break = { grain: [1, 1, 1, 0], fresh: [0, 0, 0, 0] };
/** What is under bark and under turf. */
const UNDER: Readonly<Record<string, TileName>> = { oak_log: "oak_end", birch_log: "birch_end", spruce_log: "spruce_end", grass_block: "dirt", forest_floor: "dirt", snowy_grass: "dirt", farmland: "dirt" };
/** Breaks lie close together across the grain and far apart along it. */
const ACROSS = 1.35, ALONG = 0.3;
export function breakOf(state: BlockState, face: number): Break {
  const b = BLOCKS[stateId(state)], under = b && UNDER[b.key], fresh: Break["fresh"] = under ? [...TILES[under].mean, 0.92] : STONE.fresh;
  if (b?.family === "wood") {
    // A trunk knows how it lies. Boards run level along the side one looks at.
    const way = b.turn === "axis" ? [1, 0, 2][stateVariant(state) & 3] ?? 1 : face >> 1 === 0 ? 2 : 0, at = (axis: number): number => (axis === way ? ALONG : ACROSS);
    return { grain: [at(0), at(1), at(2), 0], fresh };
  }
  return b?.family === "earth" || b?.family === "sand" ? { grain: [1.15, 1.15, 1.15, 1], fresh } : STONE;
}

export class Strike {
  /** vec4: the bite, seen from the middle of its block, and how far the block has come apart, 0 to 1. It lies on the struck side, or in the middle while nobody knows that side. */
  readonly at: N;
  readonly grain: N;
  readonly fresh: N;
  private readonly bite = new THREE.Vector4();
  private readonly cell = new THREE.Vector3(NaN, NaN, NaN);
  private side = -1;
  private last = 0;
  private goal = 0;
  private finalFrame = 0;
  private blow = 0;
  private told = false;

  constructor(private readonly nodes: FrameNodes) {
    this.at = (uniform(this.bite) as N).onRenderUpdate(({ camera }: { camera?: THREE.Camera | null }) => { if (!this.told && (camera as THREE.PerspectiveCamera | null)?.isPerspectiveCamera) this.ask(camera!); });
    this.grain = uniform(new THREE.Vector4(...STONE.grain)); this.fresh = uniform(new THREE.Vector4(...STONE.fresh));
  }

  /** Once a frame, by whoever has it. From then on the camera is only asked for the place on the side. */
  tell(frame: FrameView, camera: THREE.Camera, world: WorldView | null): void {
    this.told = true; const t = frame.target, { dt } = frame;
    if (!t || t.dig <= 0) {
      // The simulation removes a block before the replacement mesh arrives.
      // Finish the crack on the OLD face instead of showing an intact block
      // for one more picture. A cancelled dig or a new block clears it at once.
      if (this.last > 0 && dt > 0 && this.finalFrame < 0.08 && frame.actors[0]?.action === "dig"
        && world?.get(this.cell.x, this.cell.y, this.cell.z) === 0) {
        this.bite.w = 1;
        this.finalFrame += dt;
        return;
      }
      this.rest();
      return;
    }
    this.finalFrame = 0;
    const begun = this.begins(t.x, t.y, t.z, t.dig), held = this.hold(camera, t.x, t.y, t.z, t.face < 6 ? t.face : -1, frame.firstPerson, t.point);
    if (begun || held) { const by = breakOf(world?.get(t.x, t.y, t.z) ?? 0, t.face); this.grain.value.set(...by.grain); this.fresh.value.set(...by.fresh); }
    // The rules wear a block down evenly. It shows when the tool lands, so between two blows nothing moves.
    const me = frame.actors[0], timed = me?.kind === "maker" && me.action === "dig";
    const blow = timed ? digBlows(me.actionTime) : 0;
    if (begun) this.goal = 0;
    if (!timed || dt <= 0 || blow > (begun ? 0 : this.blow)) this.goal = t.dig;
    this.blow = blow; this.bite.w = dt > 0 ? this.bite.w + (this.goal - this.bite.w) * (1 - Math.exp(-dt * GIVES)) : this.goal;
  }

  private ask(camera: THREE.Camera): void {
    const { x, y, z, w } = this.nodes.dig.value as THREE.Vector4;
    if (w <= 0.001) { this.rest(); return; }
    this.begins(x, y, z, w); this.hold(camera, x, y, z, -1); this.bite.w = w;
  }
  private rest(): void { this.cell.x = NaN; this.side = -1; this.last = this.goal = this.bite.w = 0; }
  /** Whether this is another block than a moment ago, or the same one from the start. */
  private begins(x: number, y: number, z: number, w: number): boolean {
    const same = this.cell.x === x && this.cell.y === y && this.cell.z === z && w >= this.last - 1e-3; this.last = w;
    if (same) return false;
    this.cell.set(x, y, z); this.side = -1; this.bite.set(0, 0, 0, 0); return true;
  }
  /** The first blow decides: the mark stays where it is while its side can be seen, however the hand wanders. `face` -1: whichever side the eye looks at. `aims`: whether the eye is the one that aims; a camera over the shoulder does not, so there it is the middle of the side. True when there is a new place. */
  private hold(camera: THREE.Camera, x: number, y: number, z: number, face: number, aims = true, point?: Vec3): boolean {
    const e = camera.matrixWorld.elements, eye = [e[12] - x - 0.5, e[13] - y - 0.5, e[14] - z - 0.5], ahead = [-e[8], -e[9], -e[10]], out = (f: number): number => (f & 1 ? -1 : 1);
    if (point ? this.side === face && face >= 0 : this.side >= 0 && eye[this.side >> 1] * out(this.side) > 0.5) return false;
    /** Where the middle of the picture meets the plane of a side that faces the eye. */
    const meet = (f: number): number[] | null => { const a = f >> 1, far = ahead[a] * out(f) < -1e-3 ? (out(f) * 0.5 - eye[a]) / ahead[a] : 0; return far > 0 ? eye.map((v, i) => v + ahead[i] * far) : null; };
    const inside = (p: number[] | null, f: number): boolean => !!p && p.every((v, i) => i === f >> 1 || Math.abs(v) <= 0.5);
    const f = face >= 0 ? face : [0, 1, 2, 3, 4, 5].find((k) => inside(meet(k), k)) ?? -1; if (f < 0) return false;
    // Use the ray the player actually hit with, including touches far from the crosshair.
    const hit = point ? [point.x - x - 0.5, point.y - y - 0.5, point.z - z - 0.5] : aims ? meet(f) : null;
    const p = (hit ?? [0, 0, 0]).map((v, i) => (i === f >> 1 ? out(f) * 0.5 : fractureOffset(v)));
    this.side = f; this.bite.set(p[0], p[1], p[2], this.bite.w); return true;
  }
}

const all = new WeakMap<FrameNodes, Strike>();
/** The one that goes with these uniforms. */
export function strikeAt(nodes: FrameNodes): Strike { let s = all.get(nodes); if (!s) all.set(nodes, (s = new Strike(nodes))); return s; }
