import type { PlaydropSdk, SdkParty } from "../platform";

type Social = PlaydropSdk["social"];

/** Only the leader can start a party. An invitation alone does not count as an accepted seat. */
export function inviteState(p: SdkParty | null, userId: number): "alone" | "connecting" | "ready" | null {
  if (!p?.partyId || p.leaderUserId !== userId || p.launch || !p.members?.some((m) => m.userId === userId)) return null;
  if (p.members.length === 1) return "alone";
  const { members, participants } = p;
  if (members.length > 4 || participants?.some((m) => m.state === "joining")) return null;
  if (participants && !participants.some((a) => a.userId !== userId && a.state === "inParty" && members.some((m) => m.userId === a.userId))) return "connecting";
  return "ready";
}

/**
 * The host can discard all party listeners when an account or runtime session changes. Reconnect
 * before opening the picker and on resume too, since the same account may get a new session.
 */
export class PartyWatch {
  private stop: (() => void) | null = null;
  available = false;
  constructor(private readonly receive: (party: SdkParty | null) => void) {}

  bind(social: Social): void {
    this.clear();
    if (!social?.onPartyChange) return;
    try {
      this.stop = social.onPartyChange(this.receive);
      this.available = !!social.openParty;
    } catch { /* This host has no party access for the current player. */ }
  }
  clear(): void {
    this.available = false;
    try { this.stop?.(); } catch { /* The old session may be gone already. */ }
    this.stop = null;
  }
  /** True only when the host acknowledges that its invitation window closed. */
  async open(social: Social): Promise<boolean> {
    this.bind(social);
    if (!this.available || !social?.openParty) throw new Error("party_unavailable");
    try { await social.openParty({ mode: "online" }); return true; }
    catch (error) {
      // The social picker may stay open longer than the host request. A launch still arrives via the subscription.
      const e = error as { message?: unknown; code?: unknown } | null;
      if (![error, e?.message, e?.code].includes("social_host_request_timeout")) throw error;
      return false;
    }
  }
}
