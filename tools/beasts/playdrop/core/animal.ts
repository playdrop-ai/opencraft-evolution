/** The animal a game holds: one mesh, its bones, its actions and the points where a rider or a hand goes. */
import { Bone, Group, Matrix4, Object3D, Skeleton, SkinnedMesh, Sphere, Vector3, type BufferGeometry, type Material } from 'three';
import { Action } from './actions';
import { buildModel, prepare, type Model } from './build';
import { ballName, lidName, RISE } from './eyes';
import { clamp, lerp, random, type V3 } from './math';
import { finish } from './materials';
import { mixPose, Rig, type Pose } from './rig';
import type { AnimalSpec, Colors, Level } from './types';
import type { Mover } from './walker';

export interface AnimalOptions {
  /** 1 classic blocks, 2 fine voxels, 3 clean facets, 4 toon, 5 lifelike. */
  level?: Level;
  /** One of the names in `coats`, such as "black" for a panther. */
  coat?: string;
  /** Single colours of that coat, `#rrggbb`. */
  colors?: Colors;
  /** 1 is life size, except for the largest animals: see `body`. */
  scale?: number;
  /** The same number always gives the same animal: its size and its markings. */
  seed?: number;
  /** 0.25 to 2: points of the smooth levels 4 and 5. Use 0.4 for a herd or a phone. */
  detail?: number;
  shadows?: boolean;
}
export interface Motion { /** Metres per second forward. */ speed?: number; /** Radians per second to the left. */ turn?: number; /** Metres per second upward, for flying and swimming. */ climb?: number; /** Birds: in the air or on the ground. Left out, a bird flies as soon as it goes faster than a walk. */ air?: boolean }
export interface PlayOptions { fade?: number; onStrike?: () => void; onEnd?: () => void }

interface Kept { model: Model; users: number }
const models = new Map<string, Kept>();

export interface AnimalKind {
  readonly spec: AnimalSpec;
  readonly id: string; readonly label: string; readonly coats: string[]; readonly actions: string[];
  create(options?: AnimalOptions): Animal;
}
/** Each animal file calls this once with its description and the way its body moves. */
export function defineAnimal(spec: AnimalSpec, mover: Mover): AnimalKind {
  return { spec, id: spec.id, label: spec.label, coats: Object.keys(spec.coats), actions: Object.keys(spec.motion.clips), create: options => new Animal(spec, mover, options) };
}

export class Animal {
  /** Add this to the scene and move it. It faces +Z and stands on its own Y 0. */
  readonly object = new Group();
  /** Named places on the body: mouth, back, saddle, feed... They follow the animation. */
  readonly sockets: Record<string, Object3D> = {};
  readonly level: Level; readonly scale: number; readonly triangles: number;
  readonly spec: AnimalSpec;
  /** What it is doing: an action name, or idle, walk and run. */
  doing = 'idle';
  private readonly rig: Rig; private readonly bones: Bone[]; private readonly meshes: SkinnedMesh[] = [];
  private readonly lids: { bone: Bone; axis: Vector3; close: number; ball?: Bone; sink?: Vector3; rest: Vector3 }[] = [];
  private readonly key: string; private readonly kinds = new Map<string, Action>();
  private action?: { name: string; time: number; options: PlayOptions; struck: boolean };
  private from?: Pose; private fade = 0; private fadeFor = 0; private last: Pose;
  private phase: number; private time: number; private pace = 0; private bend = 0; private air = 0; private climb = 0;
  private gaze: [number, number] = [0, 0]; private gazeNow: [number, number] = [0, 0];
  private floor?: (x: number, z: number) => number;
  private was?: Vector3; private wasYaw = 0; private gone = false;

  constructor(source: AnimalSpec, private readonly mover: Mover, options: AnimalOptions = {}) {
    const level = this.level = options.level ?? 3, seed = options.seed ?? 0, coat = options.coat ?? Object.keys(source.coats)[0];
    if (![1, 2, 3, 4, 5].includes(level)) throw new RangeError('level must be 1 to 5');
    if (!source.coats[coat]) throw new RangeError(source.id + ' has no coat "' + coat + '". Choose ' + Object.keys(source.coats).join(', '));
    const ready = prepare(source, level), spec = this.spec = ready, colors = { ...source.coats[coat], ...options.colors }, share = clamp(options.detail ?? 1, 0.25, 2);
    this.key = [source.id, level, JSON.stringify(colors), seed % 4, level > 3 ? share : 1].join('|');
    let kept = models.get(this.key);
    if (!kept) models.set(this.key, kept = { model: buildModel(source, ready, { level, colors, seed: seed % 4, share }), users: 0 });
    kept.users++;
    const model = kept.model, roll = random(seed + 5), set = finish(source, level);
    this.scale = (options.scale ?? 1) * (seed ? 0.95 + roll() * 0.1 : 1); this.triangles = model.triangles;
    this.phase = seed ? roll() : 0; this.time = seed ? roll() * 40 : 0;
    this.rig = new Rig(spec); this.rig.support = model.support; this.last = this.rig.neutral();
    const { names, parent, offset, rest } = this.rig, inner = new Group();
    inner.scale.setScalar(this.scale); this.object.add(inner); this.object.name = source.id;
    this.bones = names.map(n => { const b = new Bone(); b.name = n; return b; });
    this.bones.forEach((b, i) => { b.position.set(...offset[i]); if (i) this.bones[parent[i]].add(b); else inner.add(b); });
    const skeleton = new Skeleton(this.bones, rest.map(r => new Matrix4().makeTranslation(-r[0], -r[1], -r[2])));
    const mesh = (geometry: BufferGeometry | undefined, material: Material | undefined, shadow: boolean, cast = shadow): void => {
      if (!geometry || !material) return;
      const m = new SkinnedMesh(geometry, material);
      m.castShadow = cast && options.shadows !== false; m.receiveShadow = shadow && options.shadows !== false && level !== 4;
      m.bind(skeleton, new Matrix4());
      m.boundingSphere = new Sphere(new Vector3(0, spec.body.height * 0.5, 0), Math.max(spec.body.length, spec.body.height) * 1.1);
      inner.add(m); this.meshes.push(m);
    };
    mesh(model.body, set.body, true); mesh(model.hard, set.hard, true); mesh(model.fur, set.fur, true); mesh(model.coat, set.fur, true, false); mesh(model.shine, set.shine, false); mesh(model.ink, set.ink, false);
    for (const [name, p] of Object.entries(spec.points)) if (p) {
      const o = new Object3D(), i = this.rig.bone(p.bone);
      o.name = name; o.position.set(p.at[0] - rest[i][0], p.at[1] - rest[i][1], p.at[2] - rest[i][2]);
      this.bones[i].add(o); this.sockets[name] = o;
    }
    ready.lids.forEach((l, i) => { const bone = this.bones[this.rig.bone(lidName(i))]; this.lids.push({ bone, axis: new Vector3(...l.axis), close: l.close, rest: bone.position.clone(), ...(l.sink && { ball: this.bones[this.rig.bone(ballName(i))], sink: new Vector3(...l.sink) }) }); });
    this.apply(this.mover.pose(this.rig, { speed: 0, turn: 0, phase: this.phase, time: this.time, air: 0, climb: 0 }));
  }

  get actions(): string[] { return Object.keys(this.spec.motion.clips); }
  /** Metres per second at which each gait looks right for this animal's size. */
  get walkSpeed(): number { return this.spec.motion.walk.speed * this.scale; }
  get runSpeed(): number { return this.spec.motion.run.speed * this.scale; }
  get resting(): boolean { return !!this.action && !!this.clip(this.action.name).clip.hold; }

  /** Moves the animation on by `dt` seconds. Without `motion` the speed is read from how the object moved. */
  update(dt: number, motion?: Motion): void {
    if (dt <= 0 || this.gone) return;
    let speed = motion?.speed, turn = motion?.turn, climb = motion?.climb;
    if (speed === undefined) [speed, turn, climb] = this.watch(dt);
    speed /= this.scale;
    const quick = 1 - Math.exp(-dt * 9);
    this.pace = Math.abs(speed - this.pace) < 0.01 ? speed : lerp(this.pace, speed, quick);
    this.bend = lerp(this.bend, clamp(turn ?? 0, -3, 3), quick);
    const { kind, walk, run } = this.spec.motion, fly = kind === 'flyer' && (motion?.air ?? speed > lerp(walk.speed, run.speed, 0.25));
    this.air = clamp(this.air + (fly ? 3 : -2.5) * dt); this.climb = lerp(this.climb, (climb ?? 0) / this.scale, 1 - Math.exp(-dt * 5));
    this.time += dt; this.phase = (this.phase + this.mover.step(this.rig, this.pace, dt, this.air)) % 1;
    for (const k of [0, 1] as const) this.gazeNow[k] = lerp(this.gazeNow[k], this.gaze[k], 1 - Math.exp(-dt * 6));
    // Walking on ends a rest. A fallen animal stays down until `stop`.
    if (this.action && speed > 0.25 && this.clip(this.action.name).clip.hold && this.action.name !== 'fall') this.stop(0.5);
    if (this.action) {
      const a = this.action, clip = this.clip(a.name).clip;
      a.time += dt;
      if (!a.struck && clip.strike !== undefined && a.time >= clip.strike * clip.seconds) { a.struck = true; a.options.onStrike?.(); }
      if (!clip.hold && clip.loop === undefined && a.time >= clip.seconds) { this.stop(0.18); a.options.onEnd?.(); }
    }
    this.fade = Math.max(0, this.fade - dt);
    this.draw();
  }

  /** Starts an action: attack, rest, fall, eat, call... `onStrike` is the moment a blow lands. */
  play(name: string, options: PlayOptions = {}): void {
    this.clip(name);
    this.blend(options.fade ?? (name === 'attack' || name === 'hurt' ? 0.08 : 0.25));
    this.action = { name, time: 0, options, struck: false };
    this.doing = name;
  }
  /** Ends the action. The animal stands up, or carries on walking. */
  stop(fade = 0.3): void { if (this.action) { this.blend(fade); this.action = undefined; } }
  /** Turns the head: degrees to the left and up. Up to 60 and 40. */
  look(left: number, up = 0): void { this.gaze = [clamp(left, -60, 60), clamp(up, -40, 40)]; }
  /** Lets the feet follow the ground: height in world metres at a world place. */
  standOn(height?: (x: number, z: number) => number): void {
    if (!height) { this.floor = undefined; return; }
    const o = this.object, v = new Vector3();
    this.floor = (x, z) => { v.set(x * this.scale, 0, z * this.scale).applyQuaternion(o.quaternion).add(o.position); return clamp((height(v.x, v.z) - o.position.y) / this.scale, -0.3 * this.spec.body.height, 0.3 * this.spec.body.height); };
  }
  /** Shows one exact moment: idle, walk, run (for a bird: fly) or an action, `seconds` in. For pictures and tests. */
  setPose(name: string, seconds = 0): void {
    this.action = undefined; this.fade = 0; this.time = seconds;
    const m = this.spec.motion, speed = name === 'walk' ? m.walk.speed : name === 'run' || name === 'fly' ? m.run.speed : 0;
    this.pace = speed; this.bend = 0; this.gazeNow = [0, 0]; this.gaze = [0, 0]; this.air = m.kind === 'flyer' && speed > m.walk.speed ? 1 : 0; this.climb = 0; this.phase = this.mover.step(this.rig, speed, seconds, this.air) % 1;
    if (!speed && name !== 'idle') this.action = { name, time: seconds, options: {}, struck: true };
    this.draw();
  }
  /** Lowest points of the feet above the animal's own ground, and where they are, in metres at scale 1. */
  footing(): { id: string; at: V3; held: boolean }[] {
    return this.rig.limbs.map((l, i) => ({ id: l.leg.id, at: [...this.rig.at[l.ids[3]]] as V3, held: this.last.feet[i][1] < 0.001 }));
  }
  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    this.object.removeFromParent();
    this.meshes[0]?.skeleton.dispose();
    const kept = models.get(this.key);
    if (kept && --kept.users === 0) { for (const g of [kept.model.body, kept.model.hard, kept.model.shine, kept.model.ink, kept.model.fur, kept.model.coat]) g?.dispose(); models.delete(this.key); }
    this.object.clear();
  }

  private clip(name: string): Action {
    let a = this.kinds.get(name);
    if (!a) {
      const clip = this.spec.motion.clips[name];
      if (!clip) throw new RangeError(this.spec.id + ' has no action "' + name + '". Choose ' + this.actions.join(', '));
      this.kinds.set(name, a = new Action(this.rig, clip));
    }
    return a;
  }
  private blend(seconds: number): void { this.from = this.last; this.fade = this.fadeFor = seconds; }
  private watch(dt: number): [number, number, number] {
    const p = this.object.position, yaw = Math.atan2(2 * (this.object.quaternion.w * this.object.quaternion.y + this.object.quaternion.x * this.object.quaternion.z), 1 - 2 * (this.object.quaternion.y ** 2 + this.object.quaternion.x ** 2));
    let speed = 0, turn = 0, climb = 0;
    if (this.was) {
      const dx = p.x - this.was.x, dz = p.z - this.was.z;
      speed = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / dt;
      if (Math.abs(speed) > this.runSpeed * 3) speed = 0; else climb = (p.y - this.was.y) / dt;
      turn = Math.atan2(Math.sin(yaw - this.wasYaw), Math.cos(yaw - this.wasYaw)) / dt;
    }
    this.was = (this.was ?? new Vector3()).copy(p); this.wasYaw = yaw;
    return [speed, turn, climb];
  }
  private draw(): void {
    const { rig } = this, m = this.spec.motion;
    let pose = this.mover.pose(rig, { speed: this.pace, turn: this.bend, phase: this.phase, time: this.time, air: this.air, climb: this.climb });
    if (this.action) {
      const a = this.action, act = this.clip(a.name), now = act.at(a.time), clip = act.clip;
      // A blow struck on the run uses the head and body; the legs keep running, a tail or a long body keeps swimming.
      const flying = m.kind === 'flyer' && this.air > 0 && !clip.air, moving = clip.hold && !flying ? 0 : flying ? this.air : clamp(Math.abs(this.pace) / m.walk.speed), keep = pose;
      pose = mixPose(keep, now.pose, 1, 1 - moving);
      if (moving > 0) {
        if (m.legs.length) { for (const l of rig.limbs) for (const i of l.ids) pose.turn[i] = keep.turn[i]; }
        else for (const i of rig.waves) for (const k of [0, 1, 2] as const) pose.turn[i][k] = lerp(now.pose.turn[i][k], keep.turn[i][k] + now.pose.turn[i][k] * 0.5, moving);
        if (flying) for (let i = 0; i < pose.turn.length; i++) for (const k of [0, 1, 2] as const) pose.turn[i][k] = lerp(now.pose.turn[i][k], keep.turn[i][k] + (rig.face[i] ? now.pose.turn[i][k] - act.first.turn[i][k] : 0), moving);
      }
      if (clip.hold && a.name !== 'fall') { const i = rig.names.indexOf(m.chest ?? ''), b = Math.sin(this.time * 1.7); if (i >= 0) pose.turn[i][0] += b * 0.8; }
    } else this.doing = this.air > 0.5 ? 'fly' : Math.abs(this.pace) < 0.08 ? 'idle' : this.pace < lerp(m.walk.speed, m.run.speed, 0.45) ? 'walk' : 'run';
    if (this.fade > 0 && this.from) { const t = 1 - this.fade / this.fadeFor; pose = mixPose(this.from, pose, t * t * (3 - 2 * t)); }
    this.last = pose;
    const [yaw, pitch] = this.gazeNow;
    if (Math.abs(yaw) + Math.abs(pitch) > 0.1 && this.action?.name !== 'fall') {
      pose = { ...pose, turn: pose.turn.map(t => [...t] as V3) };
      const neck = [...(m.neck ?? []), ...(m.head ? [m.head] : [])];
      for (const n of neck) { const t = pose.turn[rig.bone(n)]; t[1] += yaw / neck.length; t[0] -= pitch / neck.length; }
    }
    this.apply(pose);
  }
  private apply(pose: Pose): void {
    const { rig, bones } = this;
    this.last = pose; rig.solve(pose, this.floor);
    for (let i = 0; i < bones.length; i++) bones[i].quaternion.set(...rig.local[i]);
    bones[0].position.set(...rig.at[0]);
    // The painted lids of the block levels are open or shut, nothing between.
    const shut = this.level < 3 ? +(pose.eyes > 0.5) : pose.eyes;
    for (const l of this.lids) {
      l.bone.quaternion.setFromAxisAngle(l.axis, shut * l.close);
      if (this.level < 3) l.bone.scale.setScalar(shut || 1e-3); // open, it is too small to show through a narrow head
      if (l.ball && l.sink) { l.ball.quaternion.setFromAxisAngle(l.axis, -shut * RISE); l.ball.position.copy(l.rest).addScaledVector(l.sink, shut); l.bone.position.copy(l.ball.position); }
    }
  }
}
