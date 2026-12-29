/**
 * How one person moves. The rules say where they are, how fast and what they do; the avatar kit turns that into a pose of 20 joints for
 * the body of the look. Swimming, sleeping, riding and climbing are laid over it here, because the kit does not know them.
 */
import * as THREE from "three/webgpu";
import type { ActorView } from "../../contract";
import { itemDef } from "../../content/items";
import { ACTS, LiveActs } from "./acts";
import type { ActionDef, Animator, AnimInput, FK, Pose } from "./kit-types";
import type { Moves } from "./kit";
import type { PersonModel } from "./model";
import { sunk, type Stand } from "./skin";
import { Stalk } from "./stalk";
import { Fall } from "./fall";
import { Striker } from "./strike-body";
import { applyRiding } from "./rider";
import { fitRun, fitSpeed } from "./pace";
import { MAUL, maulTime } from "./maul";
import { Recoil, settlePace } from "./recoil";

export type Hold = NonNullable<AnimInput["hold"]> | null;
/** How a thing is carried: by its haft, as a bow or shield, hanging from its own handle, or lying on the palm. */
export const handleOf = (key: string | null | undefined): "handle" | "bow" | "shield" | "hang" | "thing" | null => {
  if (!key) return null;
  const kind = itemDef(key)?.tool?.kind;
  if (kind === "bow" || kind === "shield") return kind;
  return kind && kind !== "flint_and_steel" ? "handle" : key.includes("torch") || key === "stick" || key === "bone" || key === "carrot" || key === "roast_carrot" || key.endsWith("arrow") ? "handle" : key.endsWith("bucket") || key === "lantern" ? "hang" : "thing";
};

const X = new THREE.Vector3(1, 0, 0), q = new THREE.Quaternion(), e = new THREE.Euler(), RAD = Math.PI / 180;
/** From the middle of the hips to the ground for somebody on the chest: the classic heads are deep. */
const FRONT: Readonly<Record<number, number>> = { 1: 0.25, 3: 0.21, 4: 0.18, 5: 0.16 };
const damp = (now: number, to: number, rate: number, dt: number): number => to + (now - to) * Math.exp(-rate * dt);
const smooth = (a: number, b: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Fields of the kit's animator that it keeps for itself in its types. Our own deeds go in there; `play` only knows the kit's. */
interface Inside { action: ActionDef | null; fading: ActionDef | null; actionTime: number }
/** Legs that no walk gives: [thigh forward, thigh out, knee] in degrees. */
type Legs = readonly [left: readonly [number, number, number], right: readonly [number, number, number]];

export class Mover {
  readonly animator: Animator;
  readonly pose: Pose; readonly fk: FK;
  /** The whole body leaning, lying or swimming: about the hips, before it is turned and placed. */
  readonly tilt = new THREE.Quaternion();
  /** How far the feet stand above the actor's place. */
  lift = 0;
  /** Radians the head is turned from straight ahead, to the left. Only riders need it: everybody else turns the whole body. */
  aside = 0;
  /** 0 an open hand, 1 a closed one. */
  readonly grip = { L: 0.25, R: 0.25 };
  /** How much of that the knuckles do, below 1 for a claw. */
  readonly knuckle = { L: 1, R: 1 };
  /** The bearing of the two common dead in the Real look. Everybody else has none. */
  private readonly stalk: Stalk | null;
  /** How those two stagger and die, in every look. */
  private readonly fall: Fall | null;
  /** Whether it is the Real look that shows this body, and not another one that borrows it until its own has come. */
  real = true;
  /** Where the body is drawn, when that is not where the rules have the actor: on a mount, or on the way there. Only a blow at a point of the world asks. */
  stand: Stand | null = null;
  /** Keeping the seat while a hand gesture temporarily replaces the riding action. */
  mounted = false;
  private readonly spot: Stand = { x: 0, y: 0, z: 0, yaw: 0, zoom: 1 };
  /** Blows of a living maker with anything that has a haft. They land on `contact`; the dead swing as they always did. */
  readonly striker: Striker | null;
  /** How the legs of a living maker take a shove. */
  private readonly recoil: Recoil | null;
  private readonly live = new LiveActs();
  private readonly look = new THREE.Vector3();
  private running = 0;
  private legs = 0; private legsNow: Legs | null = null; private lean = 0; private lying = 0; private deed = ""; private fell = 0; private flying = false;
  private readonly input: AnimInput;
  constructor(readonly moves: Moves, readonly model: PersonModel, private readonly dead: "zombie" | "skeleton" | null, seed: number) {
    const { module: kit, bank } = moves;
    this.animator = new kit.Animator(bank, model.skeleton, model.sockets);
    this.pose = this.animator.pose; this.fk = this.animator.fk;
    this.stalk = dead && model.level === 5 ? new Stalk(dead, seed) : null;
    this.fall = dead ? new Fall(this, dead, seed) : null;
    this.striker = dead ? null : new Striker(this);
    this.recoil = dead ? null : new Recoil();
    this.animator.setIdleTime((seed * 1.37) % 9, (seed * 0.31) % 1);
    this.input = { dt: 0, speed: 0, moveX: 0, moveZ: 1, grounded: true, landed: 0, crouch: false, aimPitch: 0, firstPerson: false, hold: null, support: null, shield: false, lookTarget: null, ground: null, feetIK: false, lookIK: true, handIK: false };
  }
  /** Goes on where another body of the same person was, so that a new look changes the clothes and not the step. */
  follow(other: Mover): void { this.animator.setIdleTime((other.animator as unknown as { idleTime: number }).idleTime, other.animator.stridePhase); }

  private act(name: string, def: ActionDef | null, time: number, kit?: string): void {
    const a = this.animator, inside = a as unknown as Inside;
    if (!def && !kit) { if (this.deed) { a.stop(); this.deed = ""; } return; }
    if (this.deed !== name) { if (kit) a.play(kit); else a.play("swing"); this.deed = name; }
    if (def) inside.action = def;
    // The rules hold the clock, so that every friend sees the blow at the same moment. The kit adds its own step to it.
    if (inside.action && def) inside.actionTime = Math.max(0, time - this.input.dt);
  }

  step(a: ActorView, dt: number): void {
    const i = this.input, previous = i.speed, lastX = i.moveX, lastZ = i.moveZ;
    const speed = Math.hypot(a.vx, a.vz), fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw), act = a.action, t = a.actionTime;
    const held = handleOf(a.held), swims = act === "swim", wet = swims ? smooth(0.4, 1.8, speed) : 0, lies = act === "rest" || act === "die", rides = act === "ride" || (this.mounted && !lies), climbs = act === "climb", hangs = act === "glide";
    const air = act === "jump" || act === "fall";
    i.dt = dt; i.landed = !air && this.flying ? this.fell : 0; this.flying = air; this.fell = air ? Math.max(0, -a.vy) : 0;
    i.speed = swims || rides || lies || climbs || hangs || act === "sit" ? 0 : speed;
    i.moveZ = speed > 0.05 ? (a.vx * fx + a.vz * fz) / speed : 1; i.moveX = speed > 0.05 ? (a.vx * fz - a.vz * fx) / speed : 0;
    i.grounded = !air; i.crouch = act === "sneak"; i.aimPitch = a.pitch;
    i.hold = held === "handle" && act !== "eat" && act !== "shoot" ? "one" : null; i.shield = handleOf(a.offhand) === "shield" && act !== "shoot"; i.handIK = i.shield;
    // Heads follow the eyes: up and down here, left and right by the body.
    i.lookTarget = lies ? null : this.look.set(Math.sin(this.aside) * Math.cos(a.pitch) * 4, this.model.skeleton.restPos[5].y + Math.sin(a.pitch) * 4, Math.cos(this.aside) * Math.cos(a.pitch) * 4);

    const armed = i.hold === "one", bow = handleOf(a.held) === "bow", swing = this.striker && armed && (act === "dig" || act === "strike") ? act : null;
    const stalk = this.real ? this.stalk : null, own = stalk?.step(a, dt, i.speed, this.animator.stridePhase) ?? null, dies = act === "die";
    // In the other looks, too, a shove is no step.
    const felt = this.fall?.feel(a, dt, i.speed); if (felt && !own && !dies) { i.speed = felt.pace; if (felt.stun > 0) { i.moveZ = 1; i.moveX = 0; } }
    if (this.recoil) {
      i.speed = this.recoil.step(a, dt, i.speed);
      if (this.recoil.stands) { i.moveZ = 1; i.moveX = 0; }
      else if (dt > 0 && !air && !rides && !lies && !swims && !climbs && !hangs && act !== "sit") {
        i.speed = settlePace(previous, i.speed, dt);
        // A backpedal or sidestep must finish in the same direction.
        if (speed <= .05 && i.speed > .05) { i.moveX = lastX; i.moveZ = lastZ; }
      }
    }
    if (stalk && own) { if (!dies) { i.speed = stalk.pace; if (stalk.reels) { i.moveZ = 1; i.moveX = 0; } } this.act("stalk", own, 0); }
    // The kit eases every deed in, which let the blow land late. It only carries the tool here; the blow itself is laid over it below.
    else if (swing) this.act("", null, 0);
    else if (act === "dig") this.act("dig", armed ? ACTS.mine : ACTS.knock, t);
    else if (act === "strike" && this.dead === "zombie" && !armed) this.act("strike", MAUL, maulTime(t));
    else if (act === "strike") this.act(`strike`, armed ? ACTS.cut : ACTS.punch, Math.min(t, 0.419));
    else if (act === "place" && t < ACTS.place.duration) this.act("place", ACTS.place, t);
    else if (act === "place" && a.held === "torch") {
      const duration = ACTS.kindle.duration;
      const charge = (t - ACTS.place.duration) / (duration - ACTS.place.duration);
      this.act("kindle", ACTS.kindle, Math.min(0.999, charge) * duration);
    }
    else if (act === "eat") this.act("eat", ACTS.chew, t);
    else if (act === "shoot" || (bow && (a.draw ?? 0) > 0)) this.act("shoot", this.live.draw(a.draw ?? Math.min(1, t / 0.9), a.pitch), 0);
    else if (act === "block") this.act("block", null, t, "block");
    else if (act === "hurt" && t < 0.6 && !this.dead) this.act("hurt", null, t, "hit");
    else if (swims) this.act("swim", this.live.swim(t * (0.5 + 0.5 * wet), wet), 0);
    else if (climbs) this.act("climb", this.live.climb(a.stride * 0.6 + a.y * 0.55), 0);
    else if (hangs) this.act("glide", ACTS.glide, 0);
    else if (rides) this.act("ride", armed ? ACTS.rein : ACTS.ride, 0);
    else if (act === "rest") this.act("rest", ACTS.rest, 0);
    else if (act === "die") this.act("die", ACTS.fallen, 0);
    else if (this.dead === "zombie") this.act("grope", ACTS.grope, t % 2.6 + (a.id % 7) * 0.3);
    else if (act === "special" && a.kind === "maker") this.act("wave", null, t, "wave");
    else if (held === "handle" && a.held === "torch") this.act("light", ACTS.light, 0);
    else if (held === "thing") this.act("carry", ACTS.carry, 0);
    else if (bow) this.act("sling", ACTS.sling, 0);
    else this.act("", null, 0);
    const pace = !this.dead && this.model.level >= 3 && (act === "walk" || act === "run")
      ? smooth(2.85, 4.19, i.speed) * smooth(.72, .975, i.moveZ) : 0;
    this.running = damp(this.running, pace, pace ? 13 : 28, dt);
    const running = this.running > .005 ? this.running : 0;
    i.speed = fitSpeed(this, i.speed, pace);
    this.animator.update(i);
    fitRun(this, speed, running, armed && a.held !== "torch");

    // Legs of a rider, a sleeper, a climber, a swimmer.
    const beat = Math.sin(t * (4 + 5 * wet)), way = Math.sin((a.stride * 0.6 + a.y * 0.55) * Math.PI * 2);
    const legs: Legs | null = rides ? [[72, 34, 78], [72, 34, 78]] : act === "sit" ? [[84, 9, 80], [84, 9, 80]] : swims ? [[6 + 22 * beat * wet + 14 * (1 - wet), 5, 16 + 18 * (1 - wet)], [6 - 22 * beat * wet, 5, 16 + 30 * (1 - wet)]]
      : climbs ? [[42 + 26 * way, 8, 62 + 30 * way], [42 - 26 * way, 8, 62 - 30 * way]] : hangs ? [[-14, 4, 26], [-6, 4, 14]] : lies ? [[2, 4, 3], [0, 4, 2]] : null;
    if (legs) this.legsNow = legs;
    this.legs = damp(this.legs, legs ? 1 : 0, 12, dt);
    if (this.legs > 0.01 && this.legsNow) this.pull(this.legsNow, this.legs);
    if (rides) applyRiding(this, a, speed);

    this.lean = damp(this.lean, swims ? 12 + 62 * wet : hangs ? 16 : 0, 7, dt);
    this.lying = act === "die" ? smooth(0, 0.62, t) : damp(this.lying, act === "rest" ? 1 : 0, 9, dt);
    if (act !== "die" && !lies && this.lying < 0.02) this.lying = 0;
    const hip = this.model.skeleton.hipHeight, deg = this.lean - (act === "die" ? -88 : 90) * this.lying;
    this.tilt.setFromAxisAngle(X, deg * RAD);
    this.fk.compute(this.model.skeleton, this.pose);
    // Whoever lies has the back on the bed, whoever falls the chest and face on the ground.
    this.lift = (-hip + (act === "die" ? FRONT[this.model.level] ?? 0.17 : 0.17)) * this.lying + (swims ? 0.1 * wet : 0);
    if (stalk) this.lift -= stalk.sink * (1 - this.lying);
    if (this.model.level === 1 && !legs && !air) this.lift += sunk(this) * (1 - this.lying);
    // Zombies and skeletons: the blow that hurts and the one that kills, over all of the above.
    this.fall?.step(a, dt, !own, !legs && !air, stalk?.sink ?? 0);
    if (this.striker) {
      const { spot } = this; spot.x = a.x; spot.y = a.y; spot.z = a.z; spot.yaw = a.yaw + Math.PI;
      this.striker.step(a, dt, swing, !legs && !air && this.legs < 0.05 && this.lying === 0 && Math.abs(a.vy) < 0.6, this.stand ?? spot);
    }
    const closed = (side: "L" | "R", v: number): void => { this.grip[side] = damp(this.grip[side], v, 16, dt); };
    const bears = dies ? null : own && stalk;
    closed("R", bears ? bears.grip.R : held === "handle" || held === "hang" ? 1 : held || act === "eat" ? 0.5 : act === "strike" || act === "dig" ? 1 : rides || climbs || hangs ? 0.9 : this.dead ? 0.42 : 0.3);
    closed("L", bears ? bears.grip.L : a.offhand || act === "shoot" || rides || climbs || hangs ? 0.95 : this.dead ? 0.42 : 0.3);
    for (const side of ["R", "L"] as const) { const to = bears?.claw[side] ?? 1, k = damp(this.knuckle[side], to, 16, dt); this.knuckle[side] = Math.abs(k - to) < 0.01 ? to : k; }
  }

  private pull(legs: Legs, weight: number): void {
    const { J } = this.moves.module, rot = this.pose.rot;
    legs.forEach(([up, out, knee], n) => {
      const s = n === 0 ? 1 : -1, [thigh, shin, foot] = n === 0 ? [J.upLegL, J.legL, J.footL] : [J.upLegR, J.legR, J.footR];
      rot[thigh]!.slerp(q.setFromEuler(e.set(-up * RAD, 0, s * out * RAD, "ZXY")), weight);
      rot[shin]!.slerp(q.setFromAxisAngle(X, knee * RAD), weight);
      rot[foot]!.slerp(q.identity(), weight);
    });
  }
}
