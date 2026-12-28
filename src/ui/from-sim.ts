import type { FrameView, FurnaceView, Vitals, WorldView } from "../contract";
import { blockDef, canPick, swings } from "../content/blocks";
import { CREATURES } from "../content/creatures";
import { BROOD } from "../sim/tuning";
import type { BoostKind } from "../content/items";
import { isDimmed, isLamp } from "../sim/variants";
import { projectGoal, type Aim, type GameMode, type HudState, type OpenStation, type OpenView, type Slot } from "./model";

/** The parts of the simulation the interface reads. Written as shapes, so tests and remote rooms can stand in for it. */
export interface SimHud extends Vitals {
  mode: GameMode; resting: boolean; day: number; slot: number; waylampsLit: number; kindle: number;
  /** The slots that are carried, by their numbers in the contract, and the nine cells of the grid. */
  slots: readonly Slot[]; grid: readonly Slot[];
  /** What this player has open, by its block key. A chest brings its slots, a furnace its three things and the fire. */
  open: { station: string } | null; container?: readonly Slot[] | null; furnace?: FurnaceView | null;
  boosts: readonly { kind: BoostKind; left: number }[];
  /** The goal. The words here are English; the HUD looks the id up in the player's language. */
  guide: { id: string; title: string; hint: string; have: number; need: number; marker: { x: number; y: number; z: number } | null } | null;
  deepLit?: boolean; title?: { id: string } | null;
  /** Where the things of the last faint lie, and the minutes they stay. */
  fallen?: { x: number; y: number; z: number; minutes: number } | null;
}
export interface HudSource {
  hud: SimHud;
  view: Pick<FrameView, "dayPhase" | "hush" | "region" | "actors" | "target">;
  camera: FrameView["camera"];
  /** Block and creature interactions originate at the player even when the lens follows behind. */
  shoulder?: { eye: { x: number; y: number; z: number }; distance?: number };
  aspect: number;
  /** Ids of the recipes that this player has come upon. */
  known: ReadonlySet<string>;
  world: Pick<WorldView, "get">;
  /** The brazier that a touch on this cell belongs to: its own, or that of the plinth it stands on. */
  brazier: (x: number, y: number, z: number) => readonly [number, number, number] | null;
  flying?: boolean;
  online?: boolean;
}

/** One call per frame turns simulation state into HudState. */
export function hudFromSim({ hud, view, camera, shoulder, aspect, known, world, brazier, flying, online }: HudSource): HudState {
  const m = hud.guide?.marker, { fallen: f } = hud;
  const focus = shoulder && { distance: shoulder.distance ?? REACH };
  const aim = aimOf(view, shoulder ? { ...camera, ...shoulder.eye, yaw: camera.yaw, pitch: camera.pitch } : camera, world, brazier, hud.kindle > 0, focus);
  return {
    mode: hud.mode, health: hud.health, food: hud.food, air: hud.air, armor: hud.armor, resting: hud.resting, hush: view.hush, eye: camera, flying: flying ?? false,
    day: hud.day, dayPhase: view.dayPhase, region: view.region, slots: hud.slots, grid: hud.grid, slot: hud.slot, known, open: openView(hud),
    dig: Math.max(view.target?.dig ?? 0, hud.kindle), aim,
    reticle: shoulder && focus ? projectAim(shoulder.eye, camera, aspect, focus.distance) : undefined,
    goal: hud.guide && { id: hud.guide.id, title: hud.guide.title, hint: hud.guide.hint, done: hud.guide.have, need: hud.guide.need, marker: m ? projectGoal({ x: m.x, y: m.y + 2, z: m.z }, camera, aspect) : null },
    lost: f ? { marker: projectGoal({ x: f.x, y: f.y + 1.2, z: f.z }, camera, aspect), minutes: f.minutes } : null,
    boosts: hud.boosts.map((b) => ({ kind: b.kind, seconds: b.left / 60 })),
    waylampsLit: hud.waylampsLit, deepLit: hud.deepLit ?? false, title: hud.title?.id ?? null, online: online ?? false,
  };
}

const STATIONS: ReadonlySet<string> = new Set<OpenStation>(["crafting_table", "furnace", "chest"]);
function openView({ open, container, furnace: f }: SimHud): OpenView | null {
  if (!open || !STATIONS.has(open.station)) return null;
  return { station: open.station as OpenStation, slots: container ?? (f ? [f.input, f.fuel, f.output] : []), burn: f?.burn, cook: f?.cook };
}

const REACH = 4.5;

/** The crosshair follows the true hit point. Re-aiming the camera at it would cause a jump each time the target distance changes. */
export function projectAim(eye: { x: number; y: number; z: number }, camera: FrameView["camera"], aspect: number, distance: number): { x: number; y: number } {
  const flat = Math.cos(camera.pitch) * distance;
  const hit = { x: eye.x - Math.sin(camera.yaw) * flat, y: eye.y + Math.sin(camera.pitch) * distance, z: eye.z - Math.cos(camera.yaw) * flat };
  const p = projectGoal(hit, camera, aspect), roll = camera.roll || 0, c = Math.cos(roll), s = Math.sin(roll);
  return { x: c * p.x + s * p.y / aspect, y: c * p.y - s * p.x * aspect };
}
/** Blocks that a touch opens or uses, beside doors. A hand that holds still digs them like any other. */
const USED = new Set(["crafting_table", "furnace", "chest", "bed"]);
function aimOf(view: HudSource["view"], camera: FrameView["camera"], world: HudSource["world"], brazier: HudSource["brazier"], kindling: boolean, focus?: { distance: number }): Aim {
  if (kindling) return "kindle";
  const cp = Math.cos(camera.pitch), d = [-Math.sin(camera.yaw) * cp, Math.sin(camera.pitch), -Math.cos(camera.yaw) * cp];
  const t = view.target, wall = t ? Math.hypot(t.x + 0.5 - camera.x, t.y + 0.5 - camera.y, t.z + 0.5 - camera.z) : REACH;
  for (const a of view.actors) {
    if (a.kind === "maker") continue;
    // Closest point of the view line to the middle of the body, against a generous radius.
    const def = CREATURES[a.kind], tall = def.height * (a.young ? BROOD.size : 1), mx = a.x - camera.x, my = a.y + tall / 2 - camera.y, mz = a.z - camera.z, along = mx * d[0] + my * d[1] + mz * d[2];
    if (along <= 0 || along > Math.min(REACH, wall + 0.5)) continue;
    if (Math.hypot(mx - d[0] * along, my - d[1] * along, mz - d[2] * along) < Math.max(def.half, tall / 2) + 0.1) {
      if (focus) focus.distance = along;
      return def.hostile ? "creature" : "friend";
    }
  }
  if (!t) return "none";
  // The plinth answers for its brazier, as it does in the simulation, or a finger held on it would dig it away.
  const out = (state: number) => isLamp(state) && isDimmed(state), flame = brazier(t.x, t.y, t.z), state = world.get(t.x, t.y, t.z), def = blockDef(state);
  if (out(state) || (flame && out(world.get(...flame)))) return "kindle";
  return swings(def) || def.key.startsWith("waylamp") || USED.has(def.key) || canPick(state) ? "use" : "block";
}
