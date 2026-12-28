/** What the sheet can show: which actors stand where, and which small view looks at which of them. */
import type { ActionId, ActorView, DropView, FrameView, StyleId } from "../../contract";
import { ITEMS } from "../../content/items";
import type { BeastModel } from "../beasts/beast";
import { boxMesh } from "../beasts/pixel/box";
import { ACTORS, ACTOR_KINDS, bodyKey, type ActorKind, isBaked } from "../models";
import { buildLook } from "../mesh/build";

export interface Shot { look: StyleId; at: [number, number, number]; span: number; yaw: number; pitch: number; label: string; eye?: boolean }
export interface Sheet { columns: number; shots: Shot[]; actors: ActorView[]; drops: DropView[]; held: string | null; firstPerson: boolean }
export interface Wish { view: string; kinds: ActorKind[]; looks: StyleId[]; act: ActionId; t: number; stride: number; speed: number; yaw: number; tilt: number; held: string | null; tint: number; hurt: number; zoom: number; count: number; up: number; rider: boolean; shorn: boolean; tame: boolean }

export const ACTIONS: readonly ActionId[] = ["idle", "walk", "run", "jump", "fall", "swim", "strike", "hurt", "eat", "sit", "rest", "die", "special"];
const GAP = 60;
const actor = (i: number, kind: ActorKind, w: Wish, more: Partial<ActorView> = {}): ActorView => {
  const speed = ["walk", "run", "swim", "glide", "jump", "fall"].includes(more.action ?? w.act) ? w.speed : 0;
  return { id: i + 1, kind, x: i * GAP, y: 0, z: 0, yaw: Math.PI, pitch: 0, vx: 0, vy: 0, vz: speed, action: w.act, actionTime: w.t, stride: w.stride, held: w.held, hurt: w.hurt, tint: w.tint, shorn: w.shorn, tame: w.tame, ...more };
};
/** Real extents of a sculpt, so that every actor fills its view. */
const frames = new Map<ActorKind, { span: number; mid: [number, number, number] }>();
function extent(kind: ActorKind) {
  let f = frames.get(kind);
  if (f) return f;
  const p = (isBaked(kind) ? boxMesh((ACTORS[kind] as BeastModel).boxes, ACTORS[kind].fit!.zoom, 0) : buildLook(ACTORS[kind].sculpt, "pixel").solid).position, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], fit = ACTORS[kind].fit ?? { zoom: 1, lift: 0 };
  for (let i = 0; i < p.length; i++) { lo[i % 3] = Math.min(lo[i % 3], p[i]); hi[i % 3] = Math.max(hi[i % 3], p[i]); }
  const size = hi.map((v, i) => v - lo[i]);
  f = { span: Math.max(size[1] * 1.08, Math.hypot(size[0], size[2]) * 0.86) * fit.zoom, mid: [((lo[0] + hi[0]) / 2) * fit.zoom, ((lo[1] + hi[1]) / 2) * fit.zoom + fit.lift, ((lo[2] + hi[2]) / 2) * fit.zoom] };
  frames.set(kind, f);
  return f;
}
const spanOf = (kind: ActorKind) => extent(kind).span;
const at = (i: number, kind: ActorKind): [number, number, number] => { const m = extent(kind).mid; return [i * GAP + m[0], m[1], m[2]]; };

/** With `rider=1` a Maker sits on everyone who has a seat. */
export function layOut(w: Wish): Sheet {
  const sheet = plan(w);
  if (w.rider) for (const a of [...sheet.actors]) if (ACTORS[a.kind as ActorKind].seat) sheet.actors.push({ ...a, id: a.id + 1000, kind: "maker", y: a.y + ACTORS[bodyKey(a)].seat!.at[1] * (ACTORS[bodyKey(a)].fit?.zoom ?? 1), action: "ride", actionTime: 3 + a.actionTime, tint: 0, hurt: 0, held: w.held });
  return sheet;
}
function plan(w: Wish): Sheet {
  const none = { drops: [], held: null, firstPerson: false }, shots: Shot[] = [], actors: ActorView[] = [];
  const raise = (p: [number, number, number]): [number, number, number] => [p[0], p[1] + w.up, p[2]];
  const shot = (look: StyleId, i: number, kind: ActorKind, yaw: number, label: string): Shot => ({ look, at: raise(at(i, kind)), span: spanOf(kind) / w.zoom, yaw, pitch: w.tilt, label });
  if (w.view === "turn") {
    // One body from all around, in every look.
    w.kinds.forEach((kind, k) => { actors.push(actor(k, kind, w)); for (const look of w.looks) for (let i = 0; i < w.count; i++) shots.push(shot(look, k, kind, w.yaw + (i * 360) / w.count, `${kind} ${look}`)); });
    return { columns: w.count, shots, actors, ...none };
  }
  if (w.view === "acts") {
    // Every action at a few moments.
    const kind = w.kinds[0], look = w.looks[0], times = Array.from({ length: w.count }, (_, i) => i * (w.t || 0.15));
    ACTIONS.forEach((action, r) => times.forEach((t, c) => { const i = r * w.count + c; actors.push(actor(i, kind, w, { action, actionTime: t, stride: t * (action === "run" ? w.speed * 1.8 : w.speed) })); shots.push(shot(look, i, kind, w.yaw, `${action} ${t.toFixed(2)}`)); }));
    return { columns: w.count, shots, actors, ...none };
  }
  if (w.view === "items" || w.view === "drops") {
    const filter = w.held?.split("|") ?? [], keys = [...ITEMS.map((d) => d.key), "ember_spark"].filter((k) => !filter.length || filter.some((f) => k.includes(f)));
    const drops = keys.map((item, i): DropView => ({ id: i + 1, item, x: (i % 24) * 6, y: 0, z: Math.floor(i / 24) * 6, age: 5 }));
    for (const d of drops) for (const look of w.looks) {
      const tool = /_(pick|hatchet|spade|sickle|glaive|slingbow|grapple)$/.test(d.item);
      shots.push({ look, at: [d.x, tool ? 0.3 : 0.14, d.z], span: (tool ? (d.item.endsWith("glaive") ? 1.2 : 0.72) : 0.42) / w.zoom, yaw: w.yaw + (tool ? d.id * 137.5 : 0), pitch: w.tilt, label: d.item });
    }
    return { columns: Math.max(w.looks.length, w.count), shots, actors: [], drops, held: null, firstPerson: false };
  }
  if (w.view === "hands") {
    actors.push(actor(0, "maker", w, { y: -1.55, yaw: 0, vz: -w.speed }));
    for (const look of w.looks) shots.push({ look, at: [0, 0, 0], span: 1, yaw: 0, pitch: 0, label: `${look} ${w.held ?? "empty"}`, eye: true });
    return { columns: Math.min(2, w.looks.length), shots, actors, drops: [], held: w.held, firstPerson: true };
  }
  // The line-up: a row per actor, a column per look.
  w.kinds.forEach((kind, k) => { actors.push(actor(k, kind, w)); for (const look of w.looks) shots.push(shot(look, k, kind, w.yaw, `${kind} ${look}`)); });
  return { columns: w.looks.length * Math.max(1, Math.round(w.count / w.looks.length)), shots, actors, ...none };
}
export const frameOf = (s: Sheet, time: number): FrameView => ({
  time, dt: 1 / 60, dayPhase: 0.2, sunDir: { x: 0.5, y: 0.7, z: 0.5 } as never, daylight: 1, hush: 0, underwater: false, region: "sheet",
  camera: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, fov: 70 }, actors: s.actors, drops: s.drops, target: null, held: s.held, firstPerson: s.firstPerson,
});
export { ACTOR_KINDS };
