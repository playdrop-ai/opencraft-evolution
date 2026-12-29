/**
 * How the two common dead carry themselves in the Real look: a crooked reach, an archer who stands side-on, and what a blow does to them.
 * The pose is one key of the avatar kit's own language (see `acts.ts`), written afresh each frame. The kit solves the legs after the hips
 * have moved, so whatever happens above, both feet stay on the ground. Other looks and other people keep the shared deeds.
 *
 * The rules do not say where a blow came from, but they show it: whoever is struck is shoved, and the jump in speed has a direction. Fire and
 * thorns hurt without a shove, and only make them wince.
 */
import type { ActionId, ActorView } from "../../contract";
import type { ActionDef, KeyPose } from "./kit-types";
import { falls, LANDS, STEP } from "./maul";
import { recoverPace, slidingBack } from "./recoil";

type P = [number, number, number];
const FIELDS = ["handR", "handL", "elbowR", "elbowL", "wristR", "wristL", "spine", "head", "hips", "footR", "footL"] as const;
type Goal = Record<(typeof FIELDS)[number], P> & { hipsYaw: number };
type Mood = "prowl" | "maul" | "aim";
const goal = (): Goal => ({ handR: [0.2, -0.8, 0.1], handL: [0.2, -0.8, 0.1], elbowR: [0.6, -1, -0.45], elbowL: [0.6, -1, -0.45], wristR: [-1, 0, 0], wristL: [-1, 0, 0], spine: [0, 0, 0], head: [0, 0, 0], hips: [0, 0, 0], footR: [0, 0, 0], footL: [0, 0, 0], hipsYaw: 0 });
const set = (p: P, x: number, y: number, z: number): void => { p[0] = x; p[1] = y; p[2] = z; };
const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x)), ease = (x: number): number => { const t = clamp(x); return t * t * (3 - 2 * t); }, RAD = Math.PI / 180, TURN = Math.PI * 2;

/** Deeds that are not ours: dying, lying, swimming and whatever else the shared ones do as well. */
const THEIRS: ReadonlySet<ActionId> = new Set<ActionId>(["die", "rest", "swim", "climb", "ride", "glide", "sit", "dig", "place", "eat", "block"]);
/** Seconds from one bearing into another. A blow has to come at once, calm may take its time. */
const INTO: Record<Mood, number> = { maul: 0.09, aim: 0.18, prowl: 0.26 };
/** How far an archer turns away from what he aims at, hips and back together, in degrees. */
const ASIDE = { hips: -34, back: -28 };
/** Metres a second of a shove that is felt in full. */
const SHOVE = 2.6;
/** Metres a second that legs can win or lose in a second: a little more than the rules let them. */
const LEGS = 30;

/** A weight on a spring. `push` is what else pulls at it. Returns how hard it was pulled in all. */
export class Sway {
  x = 0; v = 0;
  constructor(private readonly pace: number, private readonly loss: number) {}
  step(dt: number, push = 0): number { const a = push - this.pace * this.pace * this.x - 2 * this.loss * this.pace * this.v; this.v += a * dt; this.x += this.v * dt; return a; }
  still(): void { this.x = this.v = 0; }
}
/** Degrees a second that a blow gives to the chest, how much of it the head misses because it is heavy, and how loose the joints are. Bones without flesh are lighter and rattle longer. */
const BODY = { zombie: { hit: 430, late: 0.8, back: [15.5, 0.5], neck: [20, 0.36], knees: [13.5, 0.62], drop: 1.45 }, skeleton: { hit: 470, late: 0.7, back: [20, 0.33], neck: [26, 0.26], knees: [16, 0.5], drop: 1.2 } } as const;

export class Stalk {
  /** How far each hand is closed, and how much of that its knuckles do. A claw bends in the outer joints. */
  readonly grip = { L: 0.5, R: 0.5 }; readonly claw = { L: 0.2, R: 0.2 };
  /** Metres a second at which the legs walk. A shove is not a step: while one reels they stand. */
  pace = 0;
  /** Metres that the body is drawn lower than it is. The rules make whoever is struck hop, so that the shove is not stopped by the ground; a heavy body does not leave it. */
  sink = 0;
  private readonly key: Goal & { t: number } = { t: 0, ...goal() };
  private readonly def: ActionDef;
  private readonly want = goal(); private readonly was = goal(); private readonly now = goal();
  /** Back and forth, to its left and right, about itself, the head after the chest, and down. */
  private readonly back: Sway; private readonly tilt: Sway; private readonly twist: Sway; private readonly neck: Sway; private readonly knees: Sway;
  private mood: Mood = "prowl"; private since = 9; private clock: number; private side: 1 | -1; private stun = 0; private age = 9;
  /** How hurt it was a frame ago. Nobody who comes into view has just been struck. */
  private hurt = 1; private rising = false;
  /** How fast it would be if nobody had pushed it, and for how long it has not been that. */
  private vx = 0; private vz = 0; private odd = 0;
  /** How high it stood before a blow, how high a frame ago, for how long it has stayed level, and whether it was thrown off the ground. */
  private y = 0; private last = 0; private calm = 0; private hop = false;
  /** The blow of the moment: for how long more of it may come, how much it hurt, how much of that has been given, and whether its shove was seen. */
  private open = 0; private weight = 0; private given = 0; private shoved = false;
  /** The way of the last shove in its own axes. */
  private readonly way = { back: 1, left: 0 };

  constructor(private readonly kind: "zombie" | "skeleton", seed: number) {
    const b = BODY[kind], back = (k = 1): Sway => new Sway(b.back[0] * k, b.back[1]); this.clock = (seed * 1.37) % 60; this.side = seed % 2 ? 1 : -1;
    this.back = back(); this.tilt = back(); this.twist = back(0.9); this.neck = new Sway(b.neck[0], b.neck[1]); this.knees = new Sway(b.knees[0], b.knees[1]);
    this.def = { id: "stalk", label: "stalk", group: "fight", face: "neutral", duration: 1, loop: true, keys: [this.key as unknown as KeyPose] } as unknown as ActionDef;
  }
  /** Whether a blow still has hold of it. */
  get reels(): boolean { return this.stun > 0; }

  /**
   * The deed of this frame, or null when it does something that everybody does the same way. `phase`: 0 to 1 through two steps of its walk.
   */
  step(a: ActorView, dt: number, speed: number, phase: number): ActionDef | null {
    // A long step is somebody who comes into view: they are in the middle of it and nothing swings.
    const fresh = dt > 0.25; this.clock += dt; this.blow(a, fresh ? 0 : dt); if (fresh) { for (const s of [this.back, this.tilt, this.twist, this.neck, this.knees]) s.still(); this.stun = this.open = 0; }
    this.stun = Math.max(!fresh && slidingBack(a, this.age) ? dt : 0, this.stun - dt);
    this.pace = fresh ? speed : this.age < .8 ? recoverPace(this.pace, speed, dt, this.reels, 30) : this.pace + (speed - this.pace) * (1 - Math.exp(-30 * dt));
    if (THEIRS.has(a.action)) { this.sink = 0; return null; }
    const mood: Mood = a.action === "strike" ? "maul" : a.action === "shoot" || (a.draw ?? 0) > 0 ? "aim" : "prowl";
    if (mood !== this.mood) { this.mood = mood; this.since = 0; for (const f of FIELDS) set(this.was[f], ...this.now[f]); this.was.hipsYaw = this.now.hipsYaw; }
    this.since = fresh ? 9 : this.since + dt;
    const { want, was, now, key } = this, k = ease(this.since / INTO[mood]);
    if (mood === "maul") this.maul(a.actionTime); else if (mood === "aim") this.aim(a.draw ?? clamp(a.actionTime / 0.9), a.pitch); else if (this.kind === "zombie") this.shamble(phase); else this.creep(phase, a.held !== null);
    for (const f of FIELDS) { for (let i = 0; i < 3; i++) now[f][i] = was[f][i] + (want[f][i] - was[f][i]) * k; set((key[f] ??= [0, 0, 0]), ...now[f]); }
    key.hipsYaw = now.hipsYaw = was.hipsYaw + (want.hipsYaw - was.hipsYaw) * k;
    this.give();
    return this.def;
  }

  /** The dead one's walk: bent over an uneven back, the head thrust out level under it, one arm far ahead and one hanging wide. It drags one leg. */
  private shamble(phase: number): void {
    const w = this.want, c = this.clock, on = ease(this.pace / 1.1), a = Math.sin(c * 1.9), b = Math.sin(c * 1.27 + 1.3), slow = Math.sin(c * 0.53), step = Math.sin(phase * TURN) * on, lean = 20 + 2 * a + 4 * on;
    set(w.spine, lean, 9 + 3 * b, 5 + 2 * slow + 4 * step); set(w.head, 4 - lean + 1.5 * b, 3 * slow, -13 + 4 * slow - 3 * step);
    set(w.hips, 0.02 * b - 0.02 * step, -0.055 - 0.01 * a - 0.03 * Math.max(0, step), 0.01); set(w.footR, 0.05, 0, -0.1 * (1 - on)); set(w.footL, 0.03, 0, 0.09 * (1 - on)); w.hipsYaw = 0;
    set(w.handR, 0.02 + 0.03 * b, 0.2 + 0.05 * a, 0.85); set(w.handL, 0.3 + 0.04 * a, -0.16 + 0.05 * b, 0.66); set(w.elbowR, 0.8, -0.7, -0.3); set(w.elbowL, 0.95, -0.55, -0.2);
    set(w.wristR, 0, -0.9, 0.38); set(w.wristL, -0.3, -0.85, 0.3); this.fingers(0.5 + 0.1 * a, 0.46 + 0.1 * b, 0.2, 0.2);
  }
  /** Both arms up and wide, then down with the whole back behind them and a long step into it. Hands land at `LANDS`, as in every look. */
  private maul(t: number): void {
    const w = this.want, down = falls(t), past = ease((t - LANDS) / 0.18), at = (p: P, up: P, low: P): void => set(p, up[0] + (low[0] - up[0]) * down, up[1] + (low[1] - up[1]) * down, up[2] + (low[2] - up[2]) * down);
    at(w.handR, [0.2, 0.7, 0.5], [-0.1, 0.28, 0.97]); at(w.handL, [0.26, 0.58, 0.52], [-0.06, 0.2, 0.96]); at(w.wristR, [0, -0.5, 1], [0, -0.7, 0.7]); at(w.wristL, [0, -0.5, 1], [0, -0.7, 0.7]); set(w.elbowR, 0.95, -0.35, -0.2); set(w.elbowL, 0.95, -0.35, -0.2);
    at(w.spine, [-6, -11, 2], [32, 4, 3]); at(w.head, [5, 2, -8], [-24, -2, -6]); at(w.hips, [0, -0.02, -0.06], [0, -STEP.down, STEP.ahead]); at(w.footL, [0.03, 0.03, 0.05], [0.03, 0, STEP.foot]); set(w.footR, 0.05, 0, -0.1); w.hipsYaw = 0;
    w.handR[1] -= 0.12 * past; w.handL[1] -= 0.12 * past; w.spine[0] += 3 * past; this.fingers(0.24 + 0.5 * down, 0.24 + 0.5 * down, 0.15 + 0.3 * down, 0.15 + 0.3 * down);
  }
  /** An archer on the way: low, one shoulder first, the bow held off the ground before him. Now and then a joint of the neck snaps over. */
  private creep(phase: number, bow: boolean): void {
    const w = this.want, c = this.clock, on = ease(this.pace / 1.1), a = Math.sin(c * 2.3), b = Math.sin(c * 1.13 + 0.7), beat = (c * 0.37) % 1, snap = beat < 0.09 ? Math.sin(beat / 0.09 * Math.PI) : 0, step = Math.sin(phase * TURN) * on, lean = 13 + a + 3 * on;
    set(w.spine, lean, -18 + 2 * b, 2 * b + 3 * step); set(w.head, 5 - lean, 3 * snap, -5 + 2 * b + 10 * snap); set(w.hips, 0.012 * b, -0.06 - 0.008 * a, 0); w.hipsYaw = -20 * (1 - 0.5 * on);
    set(w.footL, 0.02, 0, 0.12 * (1 - on)); set(w.footR, 0.06, 0, -0.1 * (1 - on)); set(w.elbowR, 0.9, -0.5, -0.35); set(w.elbowL, 0.7, -0.8, -0.3);
    set(w.handL, 0.34, -0.44 + 0.02 * a, 0.54); set(w.wristL, -0.79, -0.15, 0.6); set(w.handR, -0.08, -0.4 + 0.03 * b, 0.55); set(w.wristR, -0.6, -0.65, 0.3); this.fingers(0.42 + 0.06 * a, bow ? 0.95 : 0.42, 0.3, bow ? 1 : 0.3);
  }
  /** Side-on like a real archer: the bow arm at the mark, the other hand drawn back along the same line to the jaw. `k` is how far. */
  private aim(k: number, pitch: number): void {
    const w = this.want, away = -(ASIDE.hips + ASIDE.back) * RAD, on = Math.cos(pitch), up = Math.sin(pitch), x = Math.sin(away) * on, z = Math.cos(away) * on, pull = 0.5 * (1 - k);
    // In arm lengths from the middle between the shoulders, each of which lies a third of one off it. The jaw is where the string comes to. The bow arm is
    // nearly straight, for the bow follows the forearm: from the jaw along the line until the hand is that far from its shoulder. Its elbow points outward, not down, or the forearm would rise to the mark from below.
    const jaw: P = [0, 0.08, 0.13], sx = jaw[0] - 0.33, along = sx * x + jaw[1] * up + jaw[2] * z, far = Math.sqrt(Math.max(0, along * along - sx * sx - jaw[1] * jaw[1] - jaw[2] * jaw[2] + 0.96 * 0.96)) - along;
    set(w.handL, sx + x * far, jaw[1] + up * far, jaw[2] + z * far); set(w.handR, -(jaw[0] + x * pull + 0.33), jaw[1] + up * pull, jaw[2] + z * pull); set(w.elbowR, 0.9, 0.3, -0.5); set(w.elbowL, 0.5, -0.1, -0.88);
    set(w.wristL, -Math.cos(away), 0, Math.sin(away)); set(w.wristR, -0.5, -0.5, 0.2); set(w.spine, 0, ASIDE.back, 0); set(w.head, 2, 0, 5); w.hipsYaw = ASIDE.hips;
    set(w.hips, 0, -0.035, 0); set(w.footL, 0.02, 0, 0.13); set(w.footR, 0.05, 0, -0.13); this.fingers(0.42, 0.95, 1, 1);
  }
  private fingers(R: number, L: number, clawR: number, clawL: number): void { this.grip.R = R; this.grip.L = L; this.claw.R = clawR; this.claw.L = clawL; }

  /**
   * A fresh blow pushes, and everything it pushed swings out. That something hurt and where it was pushed to do not always come in the same frame:
   * what an arrow gives is blended in, and a friend's machine shows ways later than wounds. So a blow stays open for a moment, and gives the rest once more of it is seen.
   */
  private blow(a: ActorView, dt: number): void {
    const b = BODY[this.kind], more = a.hurt - this.hurt, rises = dt > 0 && more > 0.02, dx = a.vx - this.vx, dz = a.vz - this.vz, jump = Math.hypot(dx, dz), odd = dt > 0 && jump > LEGS * dt;
    // What legs could have done themselves is no shove. A wall only stops what runs into it: then nothing goes the way of the change.
    const felt = odd && a.vx * dx + a.vz * dz > 0 ? clamp(jump / SHOVE) : 0, pushed = felt > 0.2; this.odd = odd ? this.odd + dt : 0;
    // A shove is there within a tenth of a second. Whatever lasts longer is how it walks now.
    const kept = !odd ? 0 : this.odd < 0.1 ? 1 : 1 - LEGS * dt / jump; this.vx = a.vx - dx * kept; this.vz = a.vz - dz * kept;
    this.open = Math.max(0, this.open - dt);
    if (rises) { if (this.open <= 0 || (this.shoved && !this.rising && this.age > 0.15)) { this.weight = this.given = 0; this.shoved = false; } this.open = 0.4; this.weight = Math.min(1, this.weight + more); }
    const whole = this.weight * (pushed ? felt : 0.2), push = whole - this.given; this.rising = rises;
    if (dt > 0 && this.open > 0 && push > 0.001) {
      if (pushed && !this.shoved) {
        const fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw); this.way.back = -(dx * fx + dz * fz) / jump; this.way.left = (dx * fz - dz * fx) / jump;
        // Whoever is in the air already does not hop: on the way up a ledge it would sink into it.
        this.shoved = true; this.side = this.side === 1 ? -1 : 1; this.hop = (this.hop && this.age < 0.6) || this.calm > 0.05; this.age = 0; this.stun = 0.24;
      }
      const { back, left } = this.way, hit = clamp(b.hit * 1.2 - Math.hypot(this.back.v, this.tilt.v), 0, b.hit * push); this.given = whole;
      this.back.v += hit * back; this.neck.v += hit * b.late * back; this.tilt.v += hit * left * 0.7; this.twist.v += this.side * hit * 0.5; this.knees.v += b.drop * push;
    }
    this.hurt = a.hurt; this.age += dt; this.calm = Math.abs(a.y - this.last) < 0.004 ? this.calm + dt : 0; this.last = a.y;
    // Where it stood before the shove. A rise higher than a hop is a step up, and that is one.
    if (this.age > 0.6 || dt === 0) { this.y = a.y; this.hop = false; }
    const rise = Math.max(0, a.y - this.y); this.sink = this.hop ? Math.max(0, Math.min(rise, 0.5 - rise)) * (1 - ease((this.age - 0.38) / 0.2)) : 0;
    // In steps short enough that a slow machine shows the same swing.
    const n = Math.ceil(dt * 120), h = dt / Math.max(1, n);
    for (let i = 0; i < n; i++) { this.neck.step(h, b.late * this.back.step(h)); this.tilt.step(h); this.twist.step(h); this.knees.step(h); }
  }
  /** Lays the blow over the pose: the chest goes where it was pushed, the head comes after it, the knees give, the arms are thrown wide and one foot catches the rest. */
  private give(): void {
    const { key, way } = this, back = this.back.x, left = this.tilt.x, round = this.twist.x, low = Math.max(0, this.knees.x), aim = this.mood === "aim" ? 0.4 : 1, far = Math.abs(back) + Math.abs(left), s = Math.abs(way.left) > 0.5 ? Math.sign(way.left) : this.side, foot = s > 0 ? key.footL : key.footR;
    key.spine[0] -= back; key.spine[1] += round; key.spine[2] += round * 0.4 - left; key.head[0] += this.neck.x; key.head[1] -= round * 0.5; key.head[2] += left * 0.8 - round * 0.7;
    key.hips[0] += left * 0.004; key.hips[1] -= low; key.hips[2] -= back * 0.0045; foot[0] += low * 1.8 * Math.abs(way.left); foot[2] -= low * 2.2 * way.back; foot[1] += Math.min(0.045, Math.abs(this.knees.v) * 0.03) * clamp(low * 40);
    for (const [hand, o] of [[key.handR, -1], [key.handL, 1]] as const) { hand[0] += far * 0.011 * aim; hand[1] -= (low * 2.4 + round * o * 0.006) * aim; hand[2] -= back * 0.009 * aim; }
  }
}
