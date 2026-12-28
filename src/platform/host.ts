/**
 * What surrounds the game: pause, sound permission, covered corners, language and who is playing. It works the same with
 * and without PlayDrop. Until an SDK is attached the page itself answers; afterwards the host does.
 */
import { profileSkin, type Skin } from "../content/avatars";
import type { Page } from "./page";
import type { Corners, PlaydropSdk, Phase } from "./sdk";
import { Signal } from "./signal";

export interface Who { signedIn: boolean; userId: number | null; name: string | null; skin?: Skin }
const NOBODY: Who = { signedIn: false, userId: null, name: null };

export class Host {
  phase: Phase = "play";
  paused = false;
  /** Why the game is paused, for wording only. Never decide saving or sound from it. */
  pauseReason = "";
  audioAllowed: boolean;
  /** Null on hosts that do not report them: keep the normal layout with safe areas. */
  corners: Corners | null = null;
  /** Tag such as "fr" or "pt-BR". */
  language: string;
  who: Who = NOBODY;

  readonly onPause = new Signal<string>();
  readonly onResume = new Signal<string>();
  readonly onPhase = new Signal<Phase>();
  readonly onAudio = new Signal<boolean>();
  readonly onCorners = new Signal<Corners | null>();
  readonly onLanguage = new Signal<string>();
  /** Somebody else plays now. */
  readonly onWho = new Signal<Who>();
  /** Any news about the session, also when the same player got a new one. Saving starts afresh with each. */
  readonly onSession = new Signal<Who>();
  private sdk: PlaydropSdk | null = null;

  /** `expectHost`: a host is on its way, so stay silent until it says otherwise. */
  constructor(private readonly page: Page, expectHost: boolean) {
    this.audioAllowed = !expectHost;
    this.language = page.language || "en";
    // Script code, such as the canvas, can read the notch from here. The interface unions these with the corners by maximum.
    for (const side of ["top", "right", "bottom", "left"]) page.setVar(`--safe-${side}`, `env(safe-area-inset-${side}, 0px)`);
    this.showCorners(null);
    page.onVisibility(() => { if (!this.sdk) this.setPaused(page.hidden, "tab_hidden"); });
    if (page.hidden) this.setPaused(true, "tab_hidden");
  }

  /** No host will answer: play as a normal web page. */
  standAlone(): void { if (!this.sdk) this.setAudio(true); }

  /** Hands over to the host. Every state is read once and followed, which PlayDrop expects before `ready()`. */
  attach(sdk: PlaydropSdk): void {
    this.sdk = sdk;
    const h = sdk.host;
    // One by one: a host that lacks a single one of these must not cost the player the others.
    attempt(() => h.onPhaseChange((p) => this.setPhase(p)));
    attempt(() => h.onPause((reason) => this.setPaused(true, reason)));
    attempt(() => h.onResume((reason) => this.setPaused(false, reason)));
    attempt(() => h.onAudioAllowedChange((on) => this.setAudio(on)));
    attempt(() => h.onReservedCornersChange((c) => this.showCorners(c)));
    attempt(() => sdk.me.onAuthChange((s) => { this.setWho({ signedIn: s.isLoggedIn, userId: s.userId, name: s.username, skin: s.isLoggedIn ? profileSkin(s.selectedProfileAssetRef) : undefined }); this.onSession.emit(this.who); }));

    this.setPhase(h.phase ?? "play");
    this.setPaused(h.isPaused, "host_overlay");
    this.setAudio(h.audioAllowed);
    this.showCorners(attempt(() => h.reservedCorners) ?? null);
    // Both throw on old hosts. The browser's language, set at the start, then stays.
    const tag = attempt(() => h.language) || attempt(() => h.locale);
    if (tag && tag !== this.language) { this.language = tag; this.onLanguage.emit(tag); }
    this.setWho({ signedIn: sdk.me.isLoggedIn, userId: sdk.me.userId, name: sdk.me.username, skin: sdk.me.isLoggedIn ? profileSkin(sdk.me.selectedProfileAssetRef) : undefined });
  }

  private setPhase(p: Phase): void { if (p !== this.phase) { this.phase = p; this.onPhase.emit(p); } }
  private setPaused(on: boolean, reason: string): void {
    if (on === this.paused) return;
    this.paused = on; this.pauseReason = on ? reason : "";
    (on ? this.onPause : this.onResume).emit(reason);
  }
  private setAudio(on: boolean): void { if (on !== this.audioAllowed) { this.audioAllowed = on; this.onAudio.emit(on); } }
  private setWho(who: Who): void {
    const old = this.who;
    if (old.signedIn === who.signedIn && old.userId === who.userId && old.name === who.name && old.skin === who.skin) return;
    this.who = who; this.onWho.emit(who);
  }
  private showCorners(c: Corners | null): void {
    this.corners = c;
    const px = (n: number | undefined) => `${Math.max(0, Math.ceil(Number.isFinite(n) ? n! : 0))}px`;
    this.page.setVar("--pd-tl-w", px(c?.topLeft.width)); this.page.setVar("--pd-tl-h", px(c?.topLeft.height));
    this.page.setVar("--pd-tr-w", px(c?.topRight.width)); this.page.setVar("--pd-tr-h", px(c?.topRight.height));
    this.onCorners.emit(c);
  }
}

function attempt<T>(fn: () => T): T | undefined { try { return fn(); } catch { return undefined; } }
