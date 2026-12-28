/** Names of the kit's types, so that nothing here loads the kit itself. */
import type * as Kit from "@playdrop/avatar-kit";
export type RestSkeleton = Kit.RestSkeleton;
export type Pose = Kit.Pose;
export type FK = Kit.FK;
export type Animator = Kit.Animator;
export type AnimInput = Kit.AnimInput;
export type BodySockets = Kit.BodySockets;
export type ActionDef = (typeof Kit.ACTIONS)[number];
type Key = NonNullable<ActionDef["keys"]>[number];
/** One key of a deed; ours change while they are played. */
export type KeyPose = { -readonly [K in keyof Key]: Key[K] };
