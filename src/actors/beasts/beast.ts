/**
 * An animal as an actor model. Its bones, its gait and its short actions come from the sculpture (see tools/beasts); here
 * they are played from what the rules say it does. A second, much smaller set of stiff bones moves the boxes of the pixel look.
 */
import type { ActorModel } from "../models/kit";
import { clamp01, ease, eulerQ, mulQ, rotQ, type Beat, type Pose as BodyPose, type Quat } from "../rig/pose";
import type { BoneDef } from "../sculpt/model";
import type { V3 } from "../sculpt/prims";
import { Action } from "./kit/actions";
import { addTurn, mixPose, Rig, type Pose } from "./kit/rig";
import type { AnimalSpec, Clip, MotionPlan } from "./kit/types";
import { swimmer } from "./kit/swimmer";
import { walker } from "./kit/walker";
import type { Pace } from "./pace";
import type { BoxModel } from "./pixel/box";

/** One entry of data/herd.json. */
export interface Skeleton {
  id: string; bones: Record<string, [string | null, V3]>; motion: MotionPlan; points: Record<string, { bone: string; at: V3 } | undefined>;
  body: { radius: number; height: number; length: number }; voxel: number;
  lids: { close: number; axis: V3 }[]; /** Points of the skin by bone number: what may touch the ground. */ support: [number, V3][];
}
export interface BeastPlan {
  skeleton: Skeleton; boxes: BoxModel;
  /** Size against the sculpture, and the box of the rules at that size, in metres. */
  zoom: number; width: number; height: number;
  /** Clips the sculpture did not bring. */
  extra?: Record<string, Clip>;
  /** Clips for what the rules call by another name. */
  clips?: Partial<Record<Beat["action"], string>>;
  /** Lets a rider up. */
  mount?: boolean;
  /** Degrees the neck turns at most to look at a visitor. */
  look?: number;
}
/** An animal is baked, not sculpted on the player's machine: the layer fetches its meshes by this key. */
export interface BeastModel extends ActorModel { baked: string; boxes: BoxModel }

/** Which clip shows an action, if the animal has it. Everything else is standing, walking and running, by speed. */
const CLIPS: Partial<Record<Beat["action"], readonly string[]>> = {
  strike: ["attack"], shoot: ["attack"], hurt: ["hurt"], eat: ["eat"], rest: ["rest"], sit: ["sit", "rest"], die: ["fall"], special: ["rear", "call", "attack"], fall: ["flutter"], jump: ["flutter"],
};
/** Seconds a passing action takes to come and go over the walk. */
const IN = 0.1, OUT = 0.18;

export function beast(plan: BeastPlan): BeastModel {
  const { skeleton: s, zoom, boxes } = plan, names = Object.keys(s.bones), swims = s.motion.kind === "swimmer", mover = swims ? swimmer : walker;
  const rig = new Rig({ id: s.id, bones: s.bones, motion: s.motion, body: s.body } as unknown as AnimalSpec), own = names.length;
  rig.support = s.support.map(([bone, p]) => [bone, [...p]]);
  const clips = Object.fromEntries(Object.entries({ ...s.motion.clips, ...plan.extra }).map(([name, clip]) => [name, new Action(rig, clip)]));
  const bones: BoneDef[] = names.map((name) => ({ name, parent: s.bones[name][0] === null ? -1 : names.indexOf(s.bones[name][0]!), at: s.bones[name][1] }));
  for (const b of boxes.bones) bones.push({ name: `box-${b.name}`, parent: b.parent < 0 ? -1 : own + b.parent, at: b.at.map((v) => v / 16 / zoom) as unknown as V3 });
  const id = (n?: string): number => (n ? names.indexOf(n) : -1), neck = (s.motion.neck ?? []).map(id), head = id(s.motion.head), seat = s.points.saddle;
  const lids = s.lids.map((l, i) => ({ bone: id(`lid${i}`), ...l })).filter((l) => l.bone >= 0);

  const poseOf = (b: Beat): Pose => {
    const go: Pace = b.pace ?? { clock: b.t, phase: b.stride, speed: b.speed, turn: 0, rise: b.rise, air: 0 };
    let p = mover.pose(rig, { speed: go.speed, turn: go.turn, phase: go.phase, time: go.clock, air: go.air, climb: go.rise });
    const name = plan.clips?.[b.action] ?? CLIPS[b.action]?.find((n) => clips[n]), clip = name ? clips[name] : undefined;
    if (clip) {
      const at = clip.at(b.t), stays = clip.clip.hold || clip.clip.loop !== undefined || b.action === "die", k = clamp01(b.t / IN) * (stays ? 1 : clamp01((clip.clip.seconds - b.t) / OUT));
      // A blow on the run leaves the legs to the run.
      p = mixPose(p, at.pose, k, stays ? k : k * (1 - clamp01(go.speed / 1.2) * 0.9));
    } else if (go.air > 0.05 && !swims) {
      // In the air the legs hang and reach for the ground.
      const loose = go.air * 0.85; p = { ...p, loose: Math.max(p.loose, loose), feet: p.feet.map((f, i) => [f[0], f[1] + 0.05 * go.air * s.body.height, f[2] + (i < 2 ? 0.08 : -0.08) * go.air * s.body.height, f[3]]) };
      addTurn(p, 0, -go.rise * 2.2 * go.air);
    }
    if (b.regard) { const most = plan.look ?? 40, yaw = Math.max(-most, Math.min(most, (b.regard.yaw * 180) / Math.PI)) * b.regard.k, nod = ((b.regard.pitch * 180) / Math.PI) * b.regard.k; for (const n of neck) addTurn(p, n, (nod * 0.5) / neck.length, (yaw * 0.7) / neck.length); addTurn(p, head, nod * 0.5, yaw * 0.3); }
    return p;
  };
  return {
    baked: s.id, boxes, bones,
    sculpt: { key: s.id, bones, groups: [], voxel: s.voxel, cell: 0.03, scale: s.body.height / 2 },
    size: { width: plan.width / zoom, height: plan.height / zoom, length: s.body.length }, fit: { zoom, lift: 0 }, folds: 1.7,
    ...(plan.mount && seat ? { seat: { bone: id(seat.bone), at: seat.at } } : {}),
    paces: (speed) => (swims ? mover.step(rig, speed / zoom, 1, 0) : mover.step(rig, speed / zoom, 1, 0)), swims,
    animate(out: BodyPose, b: Beat): void {
      const own1 = b.pace ? { ...b, pace: { ...b.pace, speed: b.pace.speed / zoom, rise: b.pace.rise / zoom } } : { ...b, speed: b.speed / zoom }, p = poseOf(own1);
      rig.solve(p);
      for (let i = 0; i < own; i++) out.rot[i] = [...rig.local[i]] as Quat;
      const at = rig.at[0], rest = rig.rest[0]; out.off[0] = [at[0] - rest[0], at[1] - rest[1], at[2] - rest[2]];
      if (p.eyes > 0) for (const l of lids) { const a = l.close * p.eyes * 0.5, k = Math.sin(a); out.rot[l.bone] = [l.axis[0] * k, l.axis[1] * k, l.axis[2] * k, Math.cos(a)]; }
      boxes.move(boxPose(out, own, zoom), b);
      if (b.action === "climb") upright(out, bones, ease(b.t / 0.22), [0, s.body.length * 0.42, (plan.width / 2) / zoom]);
    },
  };
}
/** Tips the whole body, nose up, against the wall in front of it: its feet go to the wall, half its width ahead. */
function upright(p: BodyPose, bones: readonly BoneDef[], k: number, to: V3): void {
  const tip = eulerQ((-Math.PI / 2) * k, 0, 0);
  bones.forEach((b, i) => { if (b.parent >= 0) return; const at = rotQ(tip, [b.at[0] + p.off[i][0], b.at[1] + p.off[i][1], b.at[2] + p.off[i][2]]); p.rot[i] = mulQ(tip, p.rot[i]); p.off[i] = [at[0] + to[0] * k - b.at[0], at[1] + to[1] * k - b.at[1], at[2] + to[2] * k - b.at[2]]; });
}
/** Moves the stiff bones by name of place: turns in radians, shifts in sixteenths of a metre. */
export interface BoxPose { /** For what stands out sideways: tilted from the level first, then swung round the upright. */ splay(bone: number, tilt: number, yaw: number): void; turn(bone: number, x: number, y?: number, z?: number): void; shift(bone: number, x: number, y: number, z: number): void; stretch(bone: number, x: number, y?: number, z?: number): void }
export const boxPose = (p: BodyPose, from: number, zoom: number): BoxPose => ({
  splay: (b, tilt, yaw) => { p.rot[from + b] = mulQ(eulerQ(0, yaw, 0), eulerQ(0, 0, tilt)); },
  turn: (b, x, y = 0, z = 0) => { p.rot[from + b] = eulerQ(x, y, z); },
  shift: (b, x, y, z) => { p.off[from + b] = [x / 16 / zoom, y / 16 / zoom, z / 16 / zoom]; },
  stretch: (b, x, y = x, z = x) => p.stretch(from + b, x, y, z),
});
