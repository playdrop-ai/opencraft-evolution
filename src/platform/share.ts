/** Sharing a world and inviting friends. Both open something the player finishes, so nothing is sent on their behalf. */
import { HASH_KEY, writeLaunch, type Launch } from "./launch";
import type { Page } from "./page";
import type { PlaydropSdk } from "./sdk";
import { codeOf } from "./signal";

/** "shared" means the share window took over, not that a message was sent. Never reward it. */
export type ShareResult = "shared" | "copied" | "cancelled" | "failed";
const INVITE_TEXT = 80;
const IMAGE_LIMIT = 8 * 1024 * 1024;

export class Sharing {
  constructor(private readonly page: Page, private readonly sdk: () => PlaydropSdk | null) {}

  /** Call straight from a tap, with the picture already prepared: browsers drop the right to share after a wait. */
  world(o: { text: string; seed: number; mode: "journey" | "workshop"; image?: Blob }): Promise<ShareResult> {
    return this.send({ kind: "world", seed: o.seed, mode: o.mode }, o.text, o.image);
  }
  /** In a live room, share only the game. The room and its seed belong to the host. */
  picture(o: { text: string; image: Blob }): Promise<ShareResult> {
    return this.send(null, o.text, o.image);
  }
  /** Invites friends to a running room. `text` is one short line, in the player's language. */
  room(o: { text: string; room: string }): Promise<ShareResult> { return this.send({ kind: "room", room: o.room }, o.text, undefined, true); }

  private async send(launch: Launch | null, text: string, image?: Blob, invite = false): Promise<ShareResult> {
    const payload = launch && writeLaunch(launch), sdk = this.sdk();
    const photo = image && image.size <= IMAGE_LIMIT ? { image } : {};
    if (!sdk) return this.page.share({ text, ...photo, url: this.page.href + (payload ? `#${HASH_KEY}${payload}` : "") });
    try {
      if (invite && payload) {
        try { await sdk.host.share({ text: [...text].slice(0, INVITE_TEXT).join(""), payload, invite: true }); return "shared"; }
        catch (error) { if (codeOf(error) !== "host_share_invite_unsupported") throw error; }   // older host: a plain link does the same job
      }
      await sdk.host.share({ text, ...(payload ? { payload } : {}), ...photo });
      return "shared";
    } catch (error) {
      return /cancel|authentication_required|session_closed|in_progress/.test(codeOf(error)) ? "cancelled" : "failed";
    }
  }
}
