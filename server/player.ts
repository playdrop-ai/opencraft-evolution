/**
 * Who sits at the other end of a connection. PlayDrop checks every player before a room hears of them and leaves the
 * result in `client.auth`. The shape follows the public declarations of @playdrop/server (guide
 * "server-sdk-types", read 2026-12-23), because that package exists only on the host.
 */
export interface PlayDropPlayer {
  readonly roomVoice?: boolean;
  readonly conversationMatch?: string;
  /** True for somebody the host brings along with a party. Absent in ordinary games. */
  readonly partyPlay?: boolean;
  readonly partyCapable?: boolean;
  /** A number. Everything in this game that names a person uses accountOf() instead. */
  userId: number;
  username: string;
  selectedProfileAssetRef: string | null;
  readonly avatarUrl?: string | null;
  /** The host's own play session, not the room's. */
  sessionId: string;
  appId: number;
  /** 0 for a draft that was never published. */
  appVersionId: number;
  appRole: "OWNER" | "PLAYER";
  isTestPlayer: boolean;
  testSlot: number | null;
  /** The four grants are credentials of the host. This game neither reads nor forwards them. */
  readonly assetOwnerGrant: string | null;
  readonly socialGrant: string;
  readonly deliveryGrant?: string;
  readonly iapGrant?: string;
}

/** The person's id as text, the one form used for owners, seats, bans and stored makers. Null when nobody is signed in. */
export function accountOf(player: Pick<PlayDropPlayer, "userId"> | null | undefined): string | null {
  const id: unknown = player?.userId;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? String(id) : null;
}
