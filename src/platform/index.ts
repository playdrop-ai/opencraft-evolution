/** Public face of the platform layer. Import from here; everything else in this folder may move. */
export { startPlatform, Platform, CUT_OFF, type PlatformOptions } from "./platform";
export type { Host, Who } from "./host";
export type { Corners, LoginReason, Phase, PlaydropSdk, SdkMember, SdkParty } from "./sdk";
export { readLaunch, writeLaunch, type Launch } from "./launch";
export type { ShareResult, Sharing } from "./share";
export { GOALS, type Goal, type Progress } from "./goals";
export type { CloudSaves, OpenWorld, SaveState, SaveStatus, WorldCard, WorldDraft, WorldsNews } from "./cloud/store";
export type { Unread } from "./cloud/mirror";
export { KNOWN, readKnown, writeKnown, type KnownWorld } from "./cloud/known";
export { MAX_WORLDS, NAME_LENGTH, SAVE_LIMIT, SAVE_WARN } from "./cloud/doc";
