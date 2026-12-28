/**
 * The one door between the game and wherever it runs. The game talks to this object in the same way on PlayDrop, on any
 * other web page and when PlayDrop fails: `startPlatform()` returns at once, `settled` resolves within 10 seconds, and
 * nothing here ever throws at the game because of the host.
 */
import type { SimEvent } from "../contract";
import { browserPads, type PadState } from "../input/gamepad";
import { sdkBackend } from "./cloud/backend";
import { Mirror } from "./cloud/mirror";
import { CloudSaves } from "./cloud/store";
import { Goals, type Progress } from "./goals";
import { Host } from "./host";
import { launchFromHash, readLaunch, type Launch } from "./launch";
import { isHosted, loadSdk } from "./loader";
import { browserPage, type Page } from "./page";
import { Milestones } from "./milestones";
import { Review } from "./review";
import type { LoginReason, PlaydropSdk } from "./sdk";
import { Sharing } from "./share";
import { Signal, codeOf, within } from "./signal";

/** PlayDrop shows an error when `ready()` takes longer than 15 s after `init()`. We never wait for either beyond this. */
export const CUT_OFF = 10_000;

export interface PlatformOptions {
  /** True when nothing would be interrupted: no open screen, no danger. Used before asking for a review. */
  calm?: () => boolean;
  /** For tests and the mock host. */
  page?: Page;
  cutOff?: number;
}

export class Platform {
  readonly hosted: boolean;
  readonly host: Host;
  readonly saves: CloudSaves;
  readonly goals: Goals;
  readonly review: Review;
  readonly share: Sharing;
  readonly milestones: Milestones;
  /** The SDK script has run, will not come or is taking too long. Create the renderer after this. */
  readonly scriptReady: Promise<void>;
  /** Host, page or neither: from here on the answers above are the real ones. Later news arrives through the signals. */
  readonly settled: Promise<void>;
  /** The link that opened the game. On a slow host it may arrive after `settled`, with `onSdk`. */
  launch: Launch | null;
  /** The raw SDK for the network module. Null without a host. */
  sdk: PlaydropSdk | null = null;
  /** A late host takes ownership of navigation even if its init never answers. */
  readonly onInit = new Signal<void>();
  readonly onSdk = new Signal<PlaydropSdk>();
  /** Nobody looks at the page any more, and a phone may end it without another word. What must not be lost goes out now. */
  readonly onAway = new Signal<void>();

  private initAt: number | null = null;
  private leaving = false;
  private shown = false; private told: "ready" | "error" | null = null; private failure: string | null = null; private pads = false;
  private lookedAt = 0;
  /** Shared worlds in which a Waylamp was lit while this player was there. */
  private readonly shone = new WeakSet<Progress>();
  private player: number | null | undefined;

  constructor(private readonly page: Page, o: PlatformOptions) {
    const cutOff = o.cutOff ?? CUT_OFF;
    this.hosted = isHosted(page);
    this.milestones = new Milestones(page.milestone);
    this.host = new Host(page, this.hosted);
    this.saves = new CloudSaves({ mirror: new Mirror(page.storage) });
    this.goals = new Goals(this.saves, this.host);
    this.review = new Review(this.saves, this.host, () => this.sdk, o.calm ?? (() => true));
    this.share = new Sharing(page, () => this.sdk);
    this.launch = launchFromHash(page.hash);

    const away = () => { this.saves.park(); this.onAway.emit(); };
    this.host.onPause.on(away);
    this.host.onResume.on(() => this.saves.online());
    this.host.onPhase.on((p) => this.saves.setPlaying(p === "play"));
    page.onVisibility(() => { if (page.hidden) away(); });
    page.onLeave(away);
    page.onOnline(() => this.saves.online());

    if (!this.hosted) {
      this.scriptReady = Promise.resolve();
      this.settled = this.alone();
      return;
    }
    const load = loadSdk(page, () => {
      if (this.leaving) throw new Error("sdk_page_leaving");
      this.initAt = Date.now();
      this.onInit.emit();
    });
    const attached = load.sdk.then((sdk) => this.attach(sdk, cutOff));
    this.scriptReady = within(load.script, cutOff, "sdk_script_slow").catch(() => undefined);
    this.settled = within(attached, cutOff, "sdk_slow").catch((error: unknown) => {
      if (this.leaving) return;
      console.warn("[platform] playing without PlayDrop for now", codeOf(error));
      return this.alone();
      // A late answer is still welcome: `attach` then runs and brings this session's worlds into the cloud save.
    });
  }

  private async alone(): Promise<void> {
    if (this.sdk) return;
    this.host.standAlone();
    await this.saves.connect(null, null);
  }

  private async attach(sdk: PlaydropSdk, cutOff: number): Promise<void> {
    this.sdk = sdk;
    this.host.attach(sdk);                                // reads and follows every state before `ready()`
    try { this.launch = readLaunch(sdk.host.launchPayload) ?? this.launch; } catch { /* no payload */ }
    this.host.onSession.on((who) => { void this.meet(who.signedIn ? who.userId : null); });
    this.saves.setPlaying(this.host.phase === "play");
    this.saves.onWorlds.on(() => this.goals.kick());
    // The host gives up on us 5 seconds after this. A loading screen is better than its error page.
    const left = cutOff - (Date.now() - (this.initAt ?? Date.now()));
    if (this.shown || this.failure || left <= 0) this.tell(); else setTimeout(() => { this.shown = true; this.tell(); }, left);
    // Asked for once. Until it is granted there is simply no controller.
    sdk.device?.enableControllerInput().then(() => { this.pads = true; }, () => undefined);
    void this.meet(this.host.who.signedIn ? this.host.who.userId : null);
    this.onSdk.emit(sdk);
  }
  /** Also when the same player got a new session: the old one may have ended in the middle of a save. */
  private meet(userId: number | null): Promise<void> {
    const done = this.saves.connect(userId, sdkBackend(this.sdk!, userId));
    if (userId !== this.player) { this.player = userId; this.goals.start(this.sdk!); }
    return done;
  }

  /** Reloading a frame after init has started would send the host a second client:init, even before ready. */
  get canReloadPage(): boolean { return this.initAt === null && !this.leaving; }
  /** Decide and act in the same task. A script may arrive during the save or after navigation begins. */
  restart(code: string): void {
    if (this.leaving) return;
    if (!this.canReloadPage) { this.fail(code); return; }
    this.leaving = true;
    this.page.reload();
  }

  /** The first designed screen is on the display. Safe to call at any time and more than once. */
  ready(): void { this.shown = true; this.tell(); }
  /** The game cannot start at all, for example without any 3D support. The host then shows its own message. */
  fail(code: string): void {
    if (this.failure) return;
    // After ready the SDK accepts only fatal boot or rendering errors. A title may already be up
    // when the renderer's module fails to arrive. Let PlayDrop offer Retry with a fresh document.
    this.failure = this.told === "ready" && code === "game_asset_download_failed" ? "game_boot_failed: asset_download" : code;
    this.tell();
  }
  private tell(): void {
    const status = this.failure ? "error" : "ready";
    if (!this.sdk || this.told === status || this.told === "error") return;
    this.told = status;
    try { if (this.failure) this.sdk.host.error(this.failure); else this.sdk.host.ready(); } catch (error) { console.warn("[platform] host did not listen", codeOf(error)); }
  }

  /** For `src/input`: the host owns controllers on PlayDrop, so `navigator.getGamepads()` is only read elsewhere. */
  readonly pad = (): PadState | null => {
    if (!this.hosted) return browserPads() ?? null;
    try { return this.pads ? this.sdk?.device?.gamepad(0) ?? null : null; } catch { return null; }
  };

  get canSignIn(): boolean { return !!this.sdk && !this.host.who.signedIn; }
  /** Opens the host's sign-in. The worlds played so far come along, whether the page stays or reloads. */
  async signIn(reason: LoginReason = "save"): Promise<boolean> {
    if (!this.sdk) return false;
    this.saves.park();
    try { await this.sdk.me.promptLogin({ reason }); return true; } catch { return false; }
  }

  /** Call after each simulation step with its events. Achievements, the review moment and the save rhythm follow from it. `stirred`: the maker moved or looked around. */
  watch(events: readonly SimEvent[], sim: Progress, stirred = true): void {
    let soon = false;
    for (const e of events) {
      // A background crop or flowing stream must not promote an idle tab over a maker playing elsewhere.
      if ((e.type === "blockChanged" && (e.by !== 0 || stirred)) || e.type === "crafted" || e.type === "pickup") soon = true;
      else if (e.type === "waylampLit" || e.type === "dawn" || e.type === "cardFound") { soon ||= e.type !== "dawn" || stirred; this.lookedAt = 0; }
      if (e.type === "waylampLit") this.review.highPoint();
    }
    const now = Date.now();
    if (soon) this.saves.touch();
    if (now - this.lookedAt < 1000) return;
    this.lookedAt = now;
    this.goals.look(sim);
    if (!soon && stirred) this.saves.touch("later");      // walking is worth a save now and then, and the time of day comes with it
  }
  /**
   * The same for a shared world. PlayDrop counts achievements there like anywhere else. The room keeps the world and each
   * maker's own totals, so there is nothing to save here but the achievements, and no moment to ask for a review.
   */
  watchShared(events: readonly SimEvent[], sim: Progress): void {
    for (const e of events) if (e.type === "waylampLit") { this.shone.add(sim); this.lookedAt = 0; } else if (e.type === "dawn" || e.type === "cardFound") this.lookedAt = 0;
    const now = Date.now();
    if (now - this.lookedAt < 1000) return;
    this.lookedAt = now;
    this.goals.look(sim, this.shone.has(sim));
  }
}

export const startPlatform = (options: PlatformOptions = {}): Platform => new Platform(options.page ?? browserPage(), options);
