/** Asks PlayDrop to offer a review, once per player, after something worth celebrating and never in the middle of it. */
import type { CloudSaves } from "./cloud/store";
import type { Host } from "./host";
import type { PlaydropSdk } from "./sdk";

/** Let the light, the music and the cheer finish first. */
const SAVOUR = 6_000;
const LOOK_AGAIN = 2_000;
/** After this the moment has passed. A later high point may ask instead. */
const GIVE_UP = 90_000;

export class Review {
  private waiting = false; private done = false;
  /** `calm` is false while a screen is open, something attacks or the maker is falling. */
  constructor(private readonly saves: CloudSaves, private readonly host: Host, private readonly sdk: () => PlaydropSdk | null, private readonly calm: () => boolean) {}

  /** A real high point: a Waylamp burns again. Never call it at the start, after a faint or as part of a reward. */
  highPoint(): void {
    if (this.waiting || !this.allowed) return;
    this.waiting = true;
    const player = this.host.who.userId;
    let left = GIVE_UP;
    const step = (wait: number): void => { setTimeout(() => {
      left -= wait;
      if (!this.allowed || this.host.who.userId !== player || left <= 0) { this.waiting = false; return; }
      if (this.host.paused || !this.calm()) { step(LOOK_AGAIN); return; }
      this.waiting = false; this.done = true;
      this.saves.markAsked();
      void this.sdk()!.host.requestReview!().catch(() => undefined);
    }, wait); };
    step(SAVOUR);
  }
  private get allowed(): boolean {
    return !this.done && this.saves.cloudRead && !this.saves.asked && this.host.who.signedIn && this.host.phase === "play" && !!this.sdk()?.host.requestReview;
  }
}
