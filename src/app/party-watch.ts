import type { PlaydropSdk, SdkParty } from "../platform";

type Social = PlaydropSdk["social"];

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
  async open(social: Social): Promise<void> {
    this.bind(social);
    if (!this.available || !social?.openParty) throw new Error("party_unavailable");
    try { await social.openParty({ mode: "online" }); }
    catch (error) {
      // The social picker may stay open longer than the host request. A launch still arrives via the subscription.
      const e = error as { message?: unknown; code?: unknown } | null;
      if (![error, e?.message, e?.code].includes("social_host_request_timeout")) throw error;
    }
  }
}
