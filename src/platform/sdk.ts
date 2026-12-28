/**
 * The small part of the PlayDrop SDK this game uses, written from the public SDK reference. Keeping our own narrow type
 * means a test double has to satisfy only what we really call, and a new SDK release cannot break our build.
 */
export interface Corner { readonly width: number; readonly height: number }
export interface Corners { readonly topLeft: Corner; readonly topRight: Corner }
export type Phase = "preview" | "play" | "editor";
export type LoginReason = "save" | "score" | "friends" | "party" | "challenge" | "multiplayer" | "purchase";
type Off = () => void;

export interface SdkHost {
  readonly phase: Phase; readonly isPaused: boolean; readonly audioAllowed: boolean;
  readonly reservedCorners: Corners | null;
  /** Both may throw `host_locale_unavailable` on very old hosts. */
  readonly language: string; readonly locale: string;
  readonly launchPayload: string | null;
  readonly platform?: "web" | "native";
  ready(): void;
  error(message?: string): void;
  onPause(cb: (reason: string) => void): Off;
  onResume(cb: (reason: string) => void): Off;
  onPhaseChange(cb: (phase: Phase) => void): Off;
  onAudioAllowedChange(cb: (allowed: boolean) => void): Off;
  onReservedCornersChange(cb: (corners: Corners | null) => void): Off;
  share(options?: { text?: string; payload?: string; image?: Blob; invite?: boolean }): Promise<void>;
  requestReview?(): Promise<void>;
}
export interface SdkMe {
  readonly isLoggedIn: boolean; readonly userId: number | null; readonly username: string | null;
  readonly selectedProfileAssetRef?: string | null;
  readonly appData: { data: Record<string, unknown>; revision?: string; seq?: number } | null;
  /** Missing on older hosts. */
  readonly saveCapabilities?: { readonly storage: "memory" | "device" | "session"; readonly retryAfterMs: number; readonly needsRead: boolean };
  login(): Promise<void>;
  promptLogin(options?: { reason?: LoginReason }): Promise<void>;
  onAuthChange(cb: (state: { isLoggedIn: boolean; userId: number | null; username: string | null; selectedProfileAssetRef?: string | null }) => void): Off;
  updateAppData(data: Record<string, unknown>): Promise<unknown>;
}
export interface SdkPad { readonly axes: readonly number[]; readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[]; readonly id: string }
export interface SdkMember { readonly userId: number; readonly username?: string | null; readonly displayName?: string | null }
/**
 * What `onPartyChange` hands over: the whole party, first as it is and then after every change. `revision` grows with each
 * of them. A party that is starting this game has a `launch`, whose members meet in one room; being in the party alone
 * does not mean that anybody shares a room. Guests get null. Older hosts leave out `participants`.
 */
export interface SdkParty {
  readonly partyId?: string; readonly leaderUserId: number | null; readonly revision?: number;
  readonly members?: readonly SdkMember[];
  readonly participants?: readonly (SdkMember & { readonly state: "invited" | "inParty" | "joining" | "inGame" | "disconnected" | (string & {}) })[];
  readonly launch?: { readonly status: "joining" | "ready" | (string & {}); readonly revision?: number; readonly roomId?: string } | null;
}
export interface PlaydropSdk {
  libs?: { avatarKit?: import("../actors/people/profile/kit").KitLibrary };
  host: SdkHost;
  me: SdkMe;
  achievements: { unlock(key: string): Promise<unknown>; setProgressAtLeast(key: string, total: number): Promise<unknown> };
  /** The next three are missing where the host has no shared worlds or parties. */
  multiplayer?: { join(room: string, options?: Record<string, unknown>): Promise<unknown>; reconnect(room: string, token: string): Promise<unknown> };
  social?: { openParty?(options?: { mode: "online" }): Promise<void>; onPartyChange?(cb: (party: SdkParty | null) => void): Off };
  app?: { readonly id: number | null; readonly version: string | null };
  /** Small pulses in the hand, also on an iPhone. Missing on older hosts. */
  haptics?: { readonly supported: boolean; selection(): void; impact(style?: "light" | "medium" | "heavy"): void; notification(type: "success" | "warning" | "error"): void };
  device?: { enableControllerInput(): Promise<void>; gamepad(player: number): SdkPad | null };
}
export interface SdkGlobal { init(): Promise<PlaydropSdk> }
