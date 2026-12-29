/**
 * What people do with their hands, written in the kit's own language: goals for palms in arm lengths from the shoulder, as
 * [out, up, forward]; `grip` moves the held thing from where it is carried, `item` is where its far end points. The kit bends elbows,
 * wrists and back to it, on any body. Digging and blows are ours, because this game strikes three times a second.
 */
import { DIG_SWING, KINDLE_SECONDS, STRIKE_AT, STRIKE_SECONDS } from "../../contract";
import type { ActionDef, KeyPose } from "./kit-types";

type P = [number, number, number];
const deed = (id: string, group: string, more: Partial<ActionDef>, ...keys: KeyPose[]): ActionDef => ({ id, label: id, group, face: "neutral", duration: 1, ...more, keys } as unknown as ActionDef);
const DOWN: P = [0.36, -0.82, 0.14];

/** One stroke of digging takes this long, whatever the block. */
export const STROKE = DIG_SWING;
export const ACTS = {
  /** Pick, axe, shovel: over the shoulder and down in front. */
  mine: deed("mine", "work", { duration: STROKE, loop: true, needs: "one" },
    { t: 0, grip: [0.1, 0.62, -0.02], item: [0.18, 0.96, -0.1], spine: [-3, -9, 0], hips: [0, 0, 0] },
    { t: 0.46, grip: [-0.16, 0.3, 0.44], item: [-0.06, -0.3, 0.95], spine: [12, 12, 0], hips: [0, -0.03, 0.03] },
    { t: 0.6, grip: [-0.14, 0.34, 0.4], item: [-0.04, -0.12, 0.98], spine: [10, 10, 0], hips: [0, -0.03, 0.03] },
    { t: 1, grip: [0.1, 0.62, -0.02], item: [0.18, 0.96, -0.1], spine: [-3, -9, 0], hips: [0, 0, 0] }),
  /** With nothing in hand: the fist. */
  knock: deed("knock", "fight", { duration: STROKE, loop: true },
    { t: 0, handR: [0.16, -0.12, 0.42], wristR: [-1, 0, 0], spine: [0, -12, 0] },
    { t: 0.42, handR: [-0.12, -0.04, 0.96], wristR: [-0.2, -1, 0], spine: [7, 14, 0] },
    { t: 1, handR: [0.16, -0.12, 0.42], wristR: [-1, 0, 0], spine: [0, -12, 0] }),
  cut: deed("cut", "fight", { duration: STRIKE_SECONDS, needs: "one" },
    { t: 0, grip: [0.25, 0.73, 0.08], item: [0.55, 0.8, 0.1], spine: [-4, -19, 0], hips: [0, 0, 0] },
    { t: STRIKE_AT / STRIKE_SECONDS, grip: [-0.2, 0.5, 0.65], item: [-0.12, 0.09, 1], spine: [12, 18, 0], hips: [0, -0.04, 0.09] },
    { t: 0.32, grip: [-0.23, 0.48, 0.64], item: [-0.17, 0.03, 1], spine: [12, 20, 0], hips: [0, -0.04, 0.09] },
    { t: 0.55, grip: [-0.42, 0.24, 0.36], item: [-0.75, -0.42, 0.5], spine: [12, 26, 0], hips: [0, -0.04, 0.05] },
    { t: 1, grip: [0, 0, 0], item: [0.12, 0.42, 0.9], spine: [0, 0, 0], hips: [0, 0, 0] }),
  punch: deed("punch", "fight", { duration: STRIKE_SECONDS },
    { t: 0, handR: [0.24, -0.14, 0.32], wristR: [-1, 0, 0], spine: [0, -20, 0] },
    { t: STRIKE_AT / STRIKE_SECONDS, handR: [-0.16, 0.02, 0.97], wristR: [0, -1, 0], spine: [8, 24, 0], hips: [0, -0.03, 0.06] },
    { t: 1, handR: [0.3, -0.6, 0.3], wristR: [-1, 0, 0], spine: [0, 0, 0] }),
  place: deed("place", "work", { duration: 0.34 },
    { t: 0, handR: [0.16, -0.4, 0.5], wristR: [-0.4, -1, 0], spine: [2, 0, 0] },
    { t: 0.4, handR: [-0.02, -0.12, 0.96], wristR: [0, -1, 0.1], spine: [10, 10, 0] },
    { t: 1, handR: [0.22, -0.55, 0.42], wristR: [-0.6, -1, 0], spine: [0, 0, 0] }),
  // A long hold follows ordinary placement. Bring the torch up to the cup,
  // then lean in and commit the last few inches as it catches.
  kindle: deed("kindle", "work", { duration: KINDLE_SECONDS },
    { t: 0, handR: [0.22, -0.55, 0.42], wristR: [-0.6, -1, 0], spine: [0, 0, 0] },
    { t: 0.37, handR: [0.35, 0.36, 0.64], wristR: [-0.15, -1, 0.1], spine: [-4, -8, 0] },
    { t: 0.76, handR: [0.27, 0.68, 0.52], wristR: [-0.12, -1, 0.05], spine: [-9, -12, 0] },
    { t: 1, handR: [-0.02, 0.36, 0.94], wristR: [-0.15, -1, 0.18], spine: [9, 15, 2] }),
  chew: deed("chew", "work", { duration: 0.42, loop: true },
    { t: 0, handR: [-0.2, 0.24, 0.5], wristR: [-0.24, 0.2, -1], head: [8, -4, 0] },
    { t: 0.5, handR: [-0.2, 0.14, 0.56], wristR: [-0.3, 0.2, -1], head: [3, -2, 0] },
    { t: 1, handR: [-0.2, 0.24, 0.5], wristR: [-0.24, 0.2, -1], head: [8, -4, 0] }),
  /** The dead walk with their arms out. The left one hangs a little lower, and both sway (see `sway`). */
  grope: deed("grope", "fight", { duration: 2.6, loop: true },
    { t: 0, handR: [0.02, -0.04, 0.95], handL: [0.06, -0.2, 0.9], wristR: [0, -1, 0.25], wristL: [0, -1, 0.35], spine: [9, -3, 3], head: [-4, 5, -9] },
    { t: 0.5, handR: [0.05, -0.12, 0.92], handL: [0.02, -0.12, 0.93], wristR: [0, -1, 0.35], wristL: [0, -1, 0.2], spine: [11, 3, -2], head: [-6, -4, -5] },
    { t: 1, handR: [0.02, -0.04, 0.95], handL: [0.06, -0.2, 0.9], wristR: [0, -1, 0.25], wristL: [0, -1, 0.35], spine: [9, -3, 3], head: [-4, 5, -9] }),
  maul: deed("maul", "fight", { duration: 0.5 },
    { t: 0, handR: [0.12, 0.4, 0.75], handL: [0.12, 0.35, 0.7], wristR: [0, -0.6, 1], wristL: [0, -0.6, 1], spine: [-8, 0, 0], head: [-10, 0, 0] },
    { t: 0.4, handR: [-0.08, -0.28, 0.85], handL: [-0.04, -0.3, 0.82], wristR: [0, -1, 0], wristL: [0, -1, 0], spine: [24, 0, 0], head: [-16, 0, 0], hips: [0, -0.06, 0.1] },
    { t: 1, handR: [0.02, -0.04, 0.95], handL: [0.06, -0.2, 0.9], spine: [9, 0, 0], head: [-4, 0, 0], hips: [0, 0, 0] }),
  /** A block or a handful on the open palm, before the hip. */
  carry: deed("carry", "work", { duration: 1, loop: true }, { t: 0, handR: [0.1, -0.52, 0.52], wristR: [-0.25, 1, 0.1], spine: [0, 0, 0] }),
  /** A torch goes ahead of its owner, flame up. */
  light: deed("light", "work", { duration: 1, loop: true, needs: "one" }, { t: 0, grip: [0.04, 0.16, 0.1], item: [0.12, 0.93, 0.34], spine: [0, 0, 0] }),
  /** A bow at rest: the left fist holds it upright, a little aslant. */
  sling: deed("sling", "work", { duration: 1, loop: true }, { t: 0, handL: [0.16, -0.62, 0.42], wristL: [-1, -0.15, 0.1], spine: [0, 0, 0] }),
  glide: deed("glide", "work", { duration: 1, loop: true }, { t: 0, handR: [0.12, 0.93, 0.16], handL: [0.12, 0.93, 0.16], wristR: [0, 0, 1], wristL: [0, 0, 1], spine: [10, 0, 0], head: [-14, 0, 0] }),
  ride: deed("ride", "work", { duration: 1, loop: true }, { t: 0, handR: [-0.08, -0.42, 0.52], handL: [-0.08, -0.42, 0.52], wristR: [-1, -0.2, 0], wristL: [-1, -0.2, 0], spine: [5, 0, 0] }),
  /** Riding with something in the right hand: only the left one keeps the rein. */
  rein: deed("rein", "work", { duration: 1, loop: true }, { t: 0, handL: [-0.08, -0.42, 0.52], wristL: [-1, -0.2, 0], spine: [5, 0, 0] }),
  rest: deed("rest", "work", { duration: 1, loop: true }, { t: 0, handR: [0.22, -0.92, 0.1], handL: [0.22, -0.92, 0.1], spine: [0, 0, 0], head: [6, 0, 0] }),
  /** On the chest, arms thrown up beside the head: "ahead" is the ground then. */
  fallen: deed("fallen", "work", { duration: 1, loop: true }, { t: 0, handR: [0.45, 0.8, 0.06], handL: [0.72, 0.6, 0.06], spine: [0, 0, 0], head: [-4, 0, 0] }),
} as const satisfies Record<string, ActionDef>;
export type ActName = keyof typeof ACTS;

const open = (id: string, group: string): { def: ActionDef; key: KeyPose } => { const key: KeyPose = { t: 0 }; return { def: deed(id, group, { duration: 1, loop: true }, key), key }; };

/** Arms that follow a number from the rules instead of a clock. Each person has a set of their own. */
export class LiveActs {
  private readonly bow = open("bow", "fight"); private readonly crawl = open("crawl", "work"); private readonly ladder = open("ladder", "work");
  /** Left arm to the target, right hand from the string to the cheek. */
  draw(k: number, pitch: number): ActionDef {
    const { key } = this.bow, up = Math.sin(pitch), on = Math.cos(pitch);
    key.handL = [0.16, 0.02 + up * 0.94, 0.96 * on]; key.wristL = [-1, 0.1, 0.1];
    key.handR = [-0.3 + 0.16 * k, 0.04 + up * (0.8 - 0.5 * k), (0.84 - 0.56 * k) * on]; key.elbowR = [0.9, 0.25, -0.3]; key.wristR = [-0.5, -0.5, 0.2];
    key.hipsYaw = -34; key.spine = [2 - pitch * 8, -28, 0]; key.head = [-pitch * 30, 58, 0];
    return this.bow.def;
  }
  swim(t: number, going: number): ActionDef {
    const { key } = this.crawl, arm = (p: number): P => { const a = p * Math.PI * 2; return [0.2 + 0.12 * Math.sin(a), 0.62 * Math.cos(a) * going - 0.25 * (1 - going), 0.35 + 0.55 * Math.sin(a) * going]; };
    key.handR = arm(t); key.handL = arm(t + 0.5); key.wristR = [0, -1, 0]; key.wristL = [0, -1, 0]; key.spine = [0, 14 * Math.sin(t * Math.PI * 2) * going, 0]; key.head = [-26 * going, 0, 0];
    return this.crawl.def;
  }
  climb(way: number): ActionDef {
    const { key } = this.ladder, s = Math.sin(way * Math.PI * 2) * 0.5;
    key.handR = [-0.02, 0.38 + 0.3 * s, 0.62]; key.handL = [-0.02, 0.38 - 0.3 * s, 0.62]; key.wristR = [0, 0, 1]; key.wristL = [0, 0, 1]; key.spine = [4, 0, 0]; key.head = [-16, 0, 0];
    return this.ladder.def;
  }
}
