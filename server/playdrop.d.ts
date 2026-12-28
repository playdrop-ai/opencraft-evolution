/** The one call we use from the host-only @playdrop/server package. */
import type { PlayDropPlayer } from "./player";

export interface GameParty {
  leaderUserId: number;
  members: readonly { userId: number }[];
  launch?: { revision: number; status: "joining" | "ready"; roomId?: string };
}
export type PartyReader = (player: PlayDropPlayer) => Promise<GameParty | null>;
export declare const playdrop: { readonly social: { getParty: PartyReader } };
