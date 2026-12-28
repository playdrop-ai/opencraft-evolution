// Cut out of index.d.ts of the package: the types of what index.mjs hands on.
import { Quaternion, Vector3 } from "three";

type ExpressionId = string;
type Deep<T> = T extends (...a: never[]) => unknown ? T : T extends object ? { readonly [K in keyof T]: Deep<T[K]> } : T;
/** Rest skeleton of one body: where each joint sits relative to its parent, in metres, in the T-pose. */
declare class RestSkeleton {
    readonly offset: Vector3[];
    readonly restPos: Vector3[];
    readonly armLen: number;
    readonly legLen: number;
    readonly hipHeight: number;
    readonly ankleHeight: number;
    readonly height: number;
    /**
     * The ground one cycle of the walk and of the run covers on this body, against the lab's standard for its leg
     * length. 1 unless a body says otherwise: one whose planted feet slip forward (too high) or back (too low) sets
     * them, and the cadence of the shared gait follows (a longer stride turns over more slowly at the same speed).
     */
    readonly stride: {
        walk: number;
        run: number;
    };
    constructor(offsets: readonly Vector3[], height: number);
}
declare class Pose {
    readonly rot: Quaternion[];
    /** Hips offset from the rest position, model space, metres. */
    readonly root: Vector3;
    constructor();
    identity(): this;
    copy(other: Pose): this;
    /** Blend towards `other` by `weight`, optionally per joint through `mask` (0..1 each). */
    blend(other: Pose, weight: number, mask?: Float32Array, rootWeight?: number): this;
}
/** Forward kinematics in model space: positions and normalised world rotations of all joints. */
declare class FK {
    readonly pos: Vector3[];
    readonly rot: Quaternion[];
    constructor();
    compute(skel: RestSkeleton, pose: Pose): this;
}
/**
 * Analytic two-bone IK on a limb (upper, upper+1, upper+2 are the three joints).
 * `target` is where the end joint should go, model space. `poleHint` is the
 * direction the middle joint (elbow or knee) should point, model space.
 * Never throws: an out-of-reach target is clamped. Requires `fk` to be current
 * and leaves it stale; recompute FK afterwards.
 */
declare function solveLimb(skel: RestSkeleton, pose: Pose, fk: FK, upper: number, target: Vector3, poleHint: Vector3, weight?: number): void;
/** Attach points, each relative to its joint's rest position, model frame, metres. */
interface BodySockets {
    /** Palm centres (joints handR / handL). */
    handR: Vector3;
    handL: Vector3;
    /** Top of the head (joint head). */
    headTop: Vector3;
    /** Eye point for the first-person camera (joint head). */
    eye: Vector3;
    /** Between the shoulder blades (joint spine2). */
    back: Vector3;
}
/**
 * Actions. Two kinds, both body-shape independent:
 *
 * - `clip`: one of the official mocap clips from the shared clip bank.
 * - `keys`: a few key poses written as goals ("right hand here, lean this much").
 *   Limbs reach the goals through IK, so the same data fits a tall hero, an
 *   ogre with long arms or a waist-high imp.
 *
 * Units: hand goals are [out, up, forward] in arm lengths from the shoulder
 * (out = away from the body, so the same numbers work for both sides).
 * Hips and feet are in leg lengths. Spine and head are degrees
 * [pitch (+ forward), yaw (+ left), roll (+ right)].
 */
type V3 = readonly [number, number, number];
interface KeyPose {
    t: number;
    handR?: V3;
    handL?: V3;
    elbowR?: V3;
    elbowL?: V3;
    /** Direction the palm faces [out, up, forward], in the chest frame. */
    wristR?: V3;
    wristL?: V3;
    spine?: V3;
    head?: V3;
    hips?: V3;
    hipsYaw?: number;
    footR?: V3;
    footL?: V3;
    /** Held item: offset of the grip from its resting carry position, arm lengths. */
    grip?: V3;
    /** Held item: direction of its working end [out, up, forward]. */
    item?: V3;
}
interface ActionDef {
    id: string;
    label: string;
    group: "social" | "fight" | "work" | "body";
    duration: number;
    loop?: boolean;
    /** Stay on the last frame until another action or movement cancels it. */
    hold?: boolean;
    /**
     * The stretch of the action [from, to] (0..1) that repeats while it is sustained (Animator.sustain): a held wave keeps
     * the hand up and waving instead of lowering it. The keys at both ends must match so the repeat has no seam.
     */
    sustain?: readonly [number, number];
    clip?: string;
    clipRange?: readonly [number, number];
    reverse?: boolean;
    /** Clip actions: "upper" lets the legs keep walking. */
    mask?: "full" | "upper";
    keys?: readonly KeyPose[];
    /** Staves have their own grip path when the action also works bare-handed. */
    staffKeys?: readonly KeyPose[];
    face?: ExpressionId;
    talk?: boolean;
    /** Stops the character from walking while it plays. */
    rooted?: boolean;
    /** Needs a held item of this kind to make sense (still playable without). */
    needs?: "one" | "two";
    events?: readonly {
        t: number;
        name: string;
    }[];
}
/**
 * The official avatar animations we use, converted once into the lab's normalised
 * pose format. After baking they no longer depend on the official rig: the same
 * data plays on the classic avatar and on any new body shape.
 */
interface BakedClip {
    id: string;
    duration: number;
    loop: boolean;
    frames: number;
    /** frames * NJ * 4 */
    rot: Float32Array;
    /** frames * 3, hips offset divided by the donor's hip height */
    root: Float32Array;
}
declare class ClipBank {
    readonly clips: Map<string, BakedClip>;
    /** Phase shift per locomotion clip so walk and run put the same foot forward at the same phase. */
    readonly phaseOffset: Map<string, number>;
    get(id: string): BakedClip;
    /** Sample a clip at `time` seconds into `out`, fitted to the target skeleton's size. */
    sample(id: string, time: number, skel: RestSkeleton, out: Pose, forceLoop?: boolean): Pose;
}
/**
 * Turns "what the character is doing" into a pose, every frame:
 *
 *   1. locomotion from the shared mocap clips (idle, walk, run), blended by speed
 *   2. airborne pose, landing dip, crouch
 *   3. the current action (mocap clip or key poses)
 *   4. how a held item is carried (one hand, two hands, first person)
 *   5. smart limbs: head look-at, feet on the ground, hands on the item
 *
 * No allocation per frame, no scene graph: cheap enough to run for a crowd.
 */
type HoldStyle = "one" | "two" | "staff";
interface AnimInput {
    dt: number;
    /** Planar speed in m/s and its direction in the body frame (x = left, z = forward). */
    speed: number;
    moveX: number;
    moveZ: number;
    grounded: boolean;
    /** Impact speed on the frame the character lands, else 0. */
    landed: number;
    crouch: boolean;
    /** Aim pitch in radians, + up. */
    aimPitch: number;
    firstPerson: boolean;
    hold: HoldStyle | null;
    /** Where the second hand goes on a two-handed item, in the item's own frame (already scaled). */
    support: Vector3 | null;
    twoHandCarry?: {
        grip: readonly [number, number, number];
        dir: readonly [number, number, number];
    };
    shield: boolean;
    /** Point to look at, model space, or null. */
    lookTarget: Vector3 | null;
    /** Ground height under a model-space point, relative to the ground under the feet origin. */
    ground: ((x: number, z: number) => number) | null;
    feetIK: boolean;
    lookIK: boolean;
    handIK: boolean;
}
declare class Animator {
    private readonly bank;
    private skel;
    private sockets;
    private readonly armSwingClearance;
    readonly pose: Pose;
    readonly fk: FK;
    /** Events fired this frame by the current action ("hit", "fire", "cast", "throw"). */
    readonly events: string[];
    feet: {
        left: number;
        right: number;
    };
    private readonly a;
    private readonly b;
    private readonly keys;
    private phase;
    private idleTime;
    private moving;
    private running;
    private air;
    private landDip;
    private landVel;
    private crouch;
    private strafe;
    private lookYaw;
    private lookPitch;
    private holdWeight;
    private shieldWeight;
    private groundL;
    private groundR;
    private action;
    private actionTime;
    private actionWeight;
    private fading;
    private sustained;
    constructor(bank: ClipBank, skel: RestSkeleton, sockets: BodySockets, armSwingClearance?: number);
    setBody(skel: RestSkeleton, sockets: BodySockets): void;
    /** Set the idle clock and, for a synchronized lineup, its normalized walk/run stride phase. */
    setIdleTime(seconds: number, stridePhase?: number): void;
    get stridePhase(): number;
    /** Move the walk/run stride to another point of its cycle (footwork starts a walk on the foot that should step first). */
    setStridePhase(phase: number): void;
    /** How much of the pose is the walk/run stride (0 standing, 1 moving), and how much of that is the run. */
    get strideWeight(): number;
    get crouchWeight(): number;
    get runWeight(): number;
    get currentAction(): string | null;
    /** The action still contributing to the displayed pose, including its exit blend. */
    get performanceAction(): ActionDef | null;
    get actionPhase(): number;
    get actionBlend(): number;
    /** True while an action that pins the character in place is playing. */
    get rooted(): boolean;
    play(id: string): boolean;
    stop(): void;
    /**
     * Keep the current action going on its `sustain` stretch (a held wave keeps waving) until play(), stop() or
     * sustain(false). Without a `sustain` stretch, or after sustain(false), the action plays out and ends as usual.
     */
    sustain(on?: boolean): void;
    update(input: AnimInput): Pose;
    /** Blend in an action's clip (or authored recovery for getup), if it has one. `t` is 0..1 through the action. */
    private applyAction;
    /** Move one hand to a goal given as [out, up, forward] in arm lengths from the shoulder. */
    private reach;
}
declare const J: Readonly<Record<"hips" | "spine" | "spine1" | "spine2" | "neck" | "head" | "shoulderL" | "armL" | "forearmL" | "handL" | "shoulderR" | "armR" | "forearmR" | "handR" | "upLegL" | "legL" | "footL" | "upLegR" | "legR" | "footR", number>>;
declare const JOINTS: readonly ["hips", "spine", "spine1", "spine2", "neck", "head", "shoulderL", "armL", "forearmL", "handL", "shoulderR", "armR", "forearmR", "handR", "upLegL", "legL", "footL", "upLegR", "legR", "footR"];
declare const ACTIONS: readonly Deep<ActionDef>[];
/** Ours: turns the bytes of motions.bin into a bank for `Animator`. */
declare function readMotions(bytes: ArrayBuffer): ClipBank;
export { ACTIONS, Animator, ClipBank, FK, J, JOINTS, Pose, RestSkeleton, readMotions, solveLimb };
export type { ActionDef, AnimInput, BodySockets, KeyPose };
